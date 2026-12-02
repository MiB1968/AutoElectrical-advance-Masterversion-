/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { parseElm327Response } from './Elm327Parser';
import { validateOutboundObdCommand } from './Elm327Protocol';
import type { Elm327CommandResult, ObdRawFrameEntry } from './ObdTypes';

export interface ObdCommandTransportEndpoint {
  isConnected: () => boolean;
  write: (data: string) => Promise<void>;
  onData: (listener: (chunk: string) => void) => () => void;
}

export interface QueuedObdCommandRequest {
  command: string;
  timeoutMs?: number;
  allowAuthorizedMode04?: boolean;
  resolve: (result: Elm327CommandResult) => void;
  reject: (error: Error) => void;
}

/**
 * Serialized ELM327 Command Execution Queue.
 * Guarantees:
 * - Commands execute strictly one at a time (never interleaved).
 * - Fragmented BLE GATT notifications or Serial stream chunks are buffered until the '>' prompt arrives.
 * - `SEARCHING...` extends the prompt wait gracefully up to the bounded timeout.
 * - All outbound commands pass `validateOutboundObdCommand`.
 */
export class ObdCommandQueue {
  private readonly queue: QueuedObdCommandRequest[] = [];
  private isProcessing = false;
  private transport: ObdCommandTransportEndpoint | null = null;
  private unsubscribeTransportData: (() => void) | null = null;
  private activeRxBuffer = '';
  private activePromptResolver: ((fullRawResponse: string) => void) | null = null;
  private activeTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
  private frameSeq = 0;
  private readonly frameLogListeners = new Set<(entry: ObdRawFrameEntry) => void>();

  public attachTransport(transport: ObdCommandTransportEndpoint): void {
    this.detachTransport('Re-attaching transport');
    this.transport = transport;
    this.unsubscribeTransportData = transport.onData((chunk: string) => {
      this.handleIncomingChunk(chunk);
    });
  }

  public detachTransport(reason = 'Transport detached'): void {
    if (this.unsubscribeTransportData) {
      this.unsubscribeTransportData();
      this.unsubscribeTransportData = null;
    }
    this.transport = null;
    this.clearActiveWait();
    this.abortAllPending(new Error(`OBD-II command queue aborted: ${reason}`));
  }

  public onFrameLogged(listener: (entry: ObdRawFrameEntry) => void): () => void {
    this.frameLogListeners.add(listener);
    return () => {
      this.frameLogListeners.delete(listener);
    };
  }

  public getPendingDepth(): number {
    return this.queue.length + (this.isProcessing ? 1 : 0);
  }

  public enqueue(
    command: string,
    options?: {
      timeoutMs?: number;
      allowAuthorizedMode04?: boolean;
      allowAuthorizedUdsControl?: boolean;
    }
  ): Promise<Elm327CommandResult> {
    const validation = validateOutboundObdCommand(command, {
      allowAuthorizedMode04: options?.allowAuthorizedMode04,
      allowAuthorizedUdsControl: options?.allowAuthorizedUdsControl,
    });

    if (!validation.allowed) {
      return Promise.reject(
        new Error(validation.rejectionReason || `Blocked OBD-II command: ${command}`)
      );
    }

    if (!this.transport || !this.transport.isConnected()) {
      return Promise.reject(new Error('OBD-II adapter transport is not connected.'));
    }

    return new Promise<Elm327CommandResult>((resolve, reject) => {
      this.queue.push({
        command: validation.normalizedCommand,
        timeoutMs: options?.timeoutMs,
        allowAuthorizedMode04: options?.allowAuthorizedMode04,
        resolve,
        reject,
      });
      void this.processNext();
    });
  }

  private handleIncomingChunk(chunk: string): void {
    if (!chunk) return;
    this.activeRxBuffer += chunk;

    // ELM327 terminates every completed command response with the '>' prompt character
    if (this.activeRxBuffer.includes('>') && this.activePromptResolver) {
      const completeResponse = this.activeRxBuffer;
      this.activeRxBuffer = '';
      const resolver = this.activePromptResolver;
      this.clearActiveWait();
      resolver(completeResponse);
    }
  }

  private clearActiveWait(): void {
    this.activePromptResolver = null;
    if (this.activeTimeoutHandle !== null) {
      clearTimeout(this.activeTimeoutHandle);
      this.activeTimeoutHandle = null;
    }
  }

  private emitFrameLog(direction: 'TX' | 'RX', payload: string): void {
    this.frameSeq += 1;
    const entry: ObdRawFrameEntry = {
      seq: this.frameSeq,
      direction,
      payload,
      timestampMs: Date.now(),
    };
    this.frameLogListeners.forEach((listener) => {
      try {
        listener(entry);
      } catch {
        // Listener error must not interrupt queue
      }
    });
  }

  private async processNext(): Promise<void> {
    if (this.isProcessing) return;
    const nextReq = this.queue.shift();
    if (!nextReq) return;

    if (!this.transport || !this.transport.isConnected()) {
      nextReq.reject(new Error('OBD-II transport disconnected before command execution.'));
      this.abortAllPending(new Error('OBD-II transport disconnected.'));
      return;
    }

    this.isProcessing = true;
    const startMs = Date.now();
    const defaultTimeoutMs =
      nextReq.command === 'ATZ' || nextReq.command === '0100' || nextReq.command === '04'
        ? 6000
        : 3200;
    const timeoutMs = nextReq.timeoutMs ?? defaultTimeoutMs;

    try {
      this.activeRxBuffer = '';
      const responsePromise = new Promise<string>((resolve, reject) => {
        this.activePromptResolver = resolve;
        this.activeTimeoutHandle = setTimeout(() => {
          const partial = this.activeRxBuffer;
          this.activeRxBuffer = '';
          this.clearActiveWait();
          reject(
            new Error(
              `ELM327 command "${nextReq.command}" timed out after ${timeoutMs}ms waiting for ">" prompt${
                partial ? ` (partial buffer: "${partial.replace(/\s+/g, ' ').trim()}")` : ''
              }.`
            )
          );
        }, timeoutMs);
      });

      this.emitFrameLog('TX', nextReq.command);
      await this.transport.write(`${nextReq.command}\r`);

      const rawResponse = await responsePromise;
      this.emitFrameLog('RX', rawResponse);

      const latencyMs = Math.max(1, Date.now() - startMs);
      const parsed = parseElm327Response(nextReq.command, rawResponse, latencyMs);
      nextReq.resolve(parsed);
    } catch (err) {
      this.clearActiveWait();
      nextReq.reject(err instanceof Error ? err : new Error(String(err)));
    } finally {
      this.isProcessing = false;
      if (this.queue.length > 0) {
        void this.processNext();
      }
    }
  }

  public abortAllPending(error: Error): void {
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      item?.reject(error);
    }
  }
}
