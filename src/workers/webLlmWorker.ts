/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Dedicated Web Worker for Local WebGPU / WebLLM Inference (Master Developer Instruction v1.1, Section 9).
 * Runs model loading, normalized progress reporting, and streaming token generation off the main UI
 * thread so bench instruments, oscilloscopes, and MNA circuit simulation never stall.
 */

export interface WebLlmWorkerInitRequest {
  type: 'INIT_MODEL';
  requestId: string;
  modelId: string;
}

export interface WebLlmWorkerGenerateRequest {
  type: 'GENERATE';
  requestId: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
}

export interface WebLlmWorkerGenerateStreamRequest {
  type: 'GENERATE_STREAM';
  requestId: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  chunkSize?: number;
}

export interface WebLlmWorkerAbortRequest {
  type: 'ABORT_GENERATION';
  requestId: string;
  targetRequestId?: string;
}

export interface WebLlmWorkerUnloadRequest {
  type: 'UNLOAD';
  requestId: string;
}

export type WebLlmWorkerRequest =
  | WebLlmWorkerInitRequest
  | WebLlmWorkerGenerateRequest
  | WebLlmWorkerGenerateStreamRequest
  | WebLlmWorkerAbortRequest
  | WebLlmWorkerUnloadRequest;

export interface WebLlmWorkerResponse {
  type:
    | 'PROGRESS'
    | 'READY'
    | 'RESULT'
    | 'STREAM_CHUNK'
    | 'STREAM_DONE'
    | 'STREAM_ABORTED'
    | 'UNLOADED'
    | 'ERROR';
  requestId: string;
  progress?: number;
  progressPercent?: number;
  statusText?: string;
  delta?: string;
  text?: string;
  error?: string;
}

interface StreamingChunkPayload {
  choices?: Array<{
    delta?: { content?: string };
    message?: { content?: string };
  }>;
}

interface NonStreamingCompletionPayload {
  choices?: Array<{ message?: { content?: string } }>;
}

interface DynamicMlcEngine {
  chat: {
    completions: {
      create: (opts: {
        messages: Array<{ role: 'system' | 'user'; content: string }>;
        temperature?: number;
        max_tokens?: number;
        stream?: boolean;
      }) => Promise<NonStreamingCompletionPayload | AsyncIterable<StreamingChunkPayload>>;
    };
  };
  interruptGenerate?: () => void;
  unload?: () => Promise<void>;
}

let activeEngine: DynamicMlcEngine | null = null;
let loadedModelId: string | null = null;
let activeStreamRequestId: string | null = null;
let activeGenerateRequestId: string | null = null;
const abortedRequestIds = new Set<string>();

function postWorkerMessage(msg: WebLlmWorkerResponse): void {
  if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    self.postMessage(msg);
  }
}

function normalizeProgress(raw: unknown): { fraction: number; percent: number } {
  const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
  if (num <= 0) return { fraction: 0, percent: 0 };
  if (num <= 1) {
    return {
      fraction: num,
      percent: Math.min(100, Math.max(0, Math.round(num * 100))),
    };
  }
  const pct = Math.min(100, Math.max(0, Math.round(num)));
  return { fraction: pct / 100, percent: pct };
}

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return (
    value !== null &&
    typeof value === 'object' &&
    Symbol.asyncIterator in (value as Record<PropertyKey, unknown>) &&
    typeof (value as AsyncIterable<T>)[Symbol.asyncIterator] === 'function'
  );
}

async function handleInitModel(req: WebLlmWorkerInitRequest): Promise<void> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: 'WebGPU API (navigator.gpu) is unavailable in this worker environment.',
    });
    return;
  }

  try {
    // Direct ESM dynamic import (no unsafe dynamic code eval; @mlc-ai/web-llm is declared in package.json)
    const webllmModule = (await import('@mlc-ai/web-llm')) as unknown as {
      CreateMLCEngine?: (
        modelId: string,
        opts?: { initProgressCallback?: (report: { progress?: number; text?: string }) => void }
      ) => Promise<DynamicMlcEngine>;
    };
    if (!webllmModule?.CreateMLCEngine) {
      throw new Error('CreateMLCEngine export not available in @mlc-ai/web-llm.');
    }

    const engine = await webllmModule.CreateMLCEngine(req.modelId, {
      initProgressCallback: (report) => {
        const normalized = normalizeProgress(report?.progress);
        postWorkerMessage({
          type: 'PROGRESS',
          requestId: req.requestId,
          progress: normalized.fraction,
          progressPercent: normalized.percent,
          statusText: report?.text || 'Loading local quantized model...',
        });
      },
    });

    postWorkerMessage({
      type: 'PROGRESS',
      requestId: req.requestId,
      progress: 0.96,
      progressPercent: 96,
      statusText: 'Running WebGPU inference self-test...',
    });

    // Detection of WebGPU is not proof inference works: execute a minimal verification turn
    const probe = (await engine.chat.completions.create({
      messages: [
        { role: 'system', content: 'Reply with OK only.' },
        { role: 'user', content: 'Self-test.' },
      ],
      temperature: 0,
      max_tokens: 8,
      stream: false,
    })) as NonStreamingCompletionPayload;
    const probeText = probe?.choices?.[0]?.message?.content?.trim();
    if (!probeText) {
      throw new Error('WebGPU inference self-test returned an empty completion.');
    }

    activeEngine = engine;
    loadedModelId = req.modelId;
    postWorkerMessage({
      type: 'READY',
      requestId: req.requestId,
      progress: 1,
      progressPercent: 100,
      statusText: `Loaded ${req.modelId} and passed WebGPU inference self-test.`,
    });
  } catch (err: unknown) {
    activeEngine = null;
    loadedModelId = null;
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleGenerate(req: WebLlmWorkerGenerateRequest): Promise<void> {
  if (!activeEngine || !loadedModelId) {
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: 'No local WebGPU model is loaded.',
    });
    return;
  }
  if (activeStreamRequestId || activeGenerateRequestId) {
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: 'Another local WebLLM generation request is already in progress.',
    });
    return;
  }

  activeGenerateRequestId = req.requestId;
  try {
    const completion = (await activeEngine.chat.completions.create({
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
      temperature: 0.1,
      max_tokens: req.maxTokens ?? 384,
      stream: false,
    })) as NonStreamingCompletionPayload;
    const text = completion?.choices?.[0]?.message?.content?.trim() || '';
    if (!text) {
      throw new Error('Local WebLLM model returned an empty response.');
    }
    postWorkerMessage({
      type: 'RESULT',
      requestId: req.requestId,
      text,
    });
  } catch (err: unknown) {
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    if (activeGenerateRequestId === req.requestId) {
      activeGenerateRequestId = null;
    }
  }
}

async function handleGenerateStream(req: WebLlmWorkerGenerateStreamRequest): Promise<void> {
  if (!activeEngine || !loadedModelId) {
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: 'No local WebGPU model is loaded.',
    });
    return;
  }
  if (activeStreamRequestId || activeGenerateRequestId) {
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: 'Another local WebLLM streaming request is already in progress.',
    });
    return;
  }

  const flushChunkSize = Math.max(1, Math.min(16, Math.round(req.chunkSize ?? 1)));
  activeStreamRequestId = req.requestId;
  abortedRequestIds.delete(req.requestId);

  let accumulated = '';
  let pendingBuffer = '';
  let bufferedChunks = 0;

  try {
    const response = await activeEngine.chat.completions.create({
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
      temperature: 0.1,
      max_tokens: req.maxTokens ?? 384,
      stream: true,
    });

    if (isAsyncIterable<StreamingChunkPayload>(response)) {
      for await (const part of response) {
        if (abortedRequestIds.has(req.requestId)) {
          break;
        }
        const delta = part?.choices?.[0]?.delta?.content ?? '';
        if (!delta) continue;
        accumulated += delta;
        pendingBuffer += delta;
        bufferedChunks += 1;

        if (bufferedChunks >= flushChunkSize) {
          postWorkerMessage({
            type: 'STREAM_CHUNK',
            requestId: req.requestId,
            delta: pendingBuffer,
            text: accumulated,
          });
          pendingBuffer = '';
          bufferedChunks = 0;
        }
      }

      if (pendingBuffer) {
        postWorkerMessage({
          type: 'STREAM_CHUNK',
          requestId: req.requestId,
          delta: pendingBuffer,
          text: accumulated,
        });
        pendingBuffer = '';
      }
    } else {
      const nonStreamText = response?.choices?.[0]?.message?.content?.trim() || '';
      accumulated = nonStreamText;
      if (accumulated) {
        postWorkerMessage({
          type: 'STREAM_CHUNK',
          requestId: req.requestId,
          delta: accumulated,
          text: accumulated,
        });
      }
    }

    if (abortedRequestIds.has(req.requestId)) {
      postWorkerMessage({
        type: 'STREAM_ABORTED',
        requestId: req.requestId,
        text: accumulated.trim(),
      });
      return;
    }

    const finalText = accumulated.trim();
    if (!finalText) {
      throw new Error('Local WebLLM model returned an empty streaming response.');
    }

    postWorkerMessage({
      type: 'STREAM_DONE',
      requestId: req.requestId,
      text: finalText,
    });
  } catch (err: unknown) {
    if (abortedRequestIds.has(req.requestId)) {
      postWorkerMessage({
        type: 'STREAM_ABORTED',
        requestId: req.requestId,
        text: accumulated.trim(),
      });
      return;
    }
    postWorkerMessage({
      type: 'ERROR',
      requestId: req.requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    if (activeStreamRequestId === req.requestId) {
      activeStreamRequestId = null;
    }
    abortedRequestIds.delete(req.requestId);
  }
}

function handleAbortGeneration(req: WebLlmWorkerAbortRequest): void {
  const targetId = req.targetRequestId || activeStreamRequestId;
  if (targetId) {
    abortedRequestIds.add(targetId);
  }
  try {
    activeEngine?.interruptGenerate?.();
  } catch {
    // Ignore interrupt failures when engine is idle
  }
}

async function handleUnload(req: WebLlmWorkerUnloadRequest): Promise<void> {
  if (activeStreamRequestId) {
    abortedRequestIds.add(activeStreamRequestId);
  }
  try {
    activeEngine?.interruptGenerate?.();
    if (activeEngine?.unload) {
      await activeEngine.unload();
    }
  } finally {
    activeEngine = null;
    loadedModelId = null;
    activeStreamRequestId = null;
    postWorkerMessage({
      type: 'UNLOADED',
      requestId: req.requestId,
    });
  }
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.addEventListener('message', (event: MessageEvent<WebLlmWorkerRequest>) => {
    const req = event.data;
    if (!req || typeof req !== 'object') return;
    if (req.type === 'INIT_MODEL') {
      void handleInitModel(req);
    } else if (req.type === 'GENERATE') {
      void handleGenerate(req);
    } else if (req.type === 'GENERATE_STREAM') {
      void handleGenerateStream(req);
    } else if (req.type === 'ABORT_GENERATION') {
      handleAbortGeneration(req);
    } else if (req.type === 'UNLOAD') {
      void handleUnload(req);
    }
  });
}
