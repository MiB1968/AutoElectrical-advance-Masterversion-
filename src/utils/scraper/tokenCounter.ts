/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  AiScraperTokenStage,
  ScraperTokenLedger,
  TokenAccountingSource,
  TokenLedgerEvent,
  TokenUsageBreakdown,
} from '../../types/scraperPlugin';

export interface GeminiUsageMetadataLike {
  promptTokenCount?: number | null;
  candidatesTokenCount?: number | null;
  totalTokenCount?: number | null;
  thoughtsTokenCount?: number | null;
  toolUsePromptTokenCount?: number | null;
  cachedContentTokenCount?: number | null;
}

const MAX_RECENT_TOKEN_EVENTS = 200;

function toNonNegativeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.trunc(num);
}

/**
 * Deterministic BPE-calibrated fallback token estimator used only when
 * Gemini API countTokens/usageMetadata is unavailable (e.g. offline preview).
 * Splits on whitespace, punctuation, and numeric/technical tokens typical of
 * ECU pinouts, DTC codes, and HTML tables (~3.8 chars/token average).
 */
export function estimateTokensDeterministic(text: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  const wordAndSymbolChunks = clean.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g) ?? [];
  let estimated = 0;
  for (const chunk of wordAndSymbolChunks) {
    if (chunk.length <= 4) {
      estimated += 1;
    } else {
      estimated += Math.ceil(chunk.length / 3.8);
    }
  }
  return Math.max(1, estimated);
}

/**
 * Extracts and reconciles every single token category reported by the
 * `@google/genai` SDK `usageMetadata` (prompt, candidates/output, internal
 * thinking/reasoning, Google Search tool-use prompt, and cached tokens).
 *
 * Guarantees the accounting invariant:
 * `total_tokens >= prompt_tokens + candidates_tokens + thoughts_tokens + tool_use_prompt_tokens`
 * so zero reasoning or search-grounding tokens are ever silently omitted.
 */
export function extractExactUsageFromGeminiResponse(params: {
  usageMetadata?: GeminiUsageMetadataLike | null;
  model: string;
  stage: AiScraperTokenStage;
  latencyMs: number;
  fallbackInputText?: string;
  fallbackOutputText?: string;
  timestamp?: string;
}): TokenUsageBreakdown {
  const meta = params.usageMetadata;
  const nowIso = params.timestamp ?? new Date().toISOString();
  const safeLatency = Math.max(0, Math.round(Number(params.latencyMs) || 0));

  const hasApiUsage =
    Boolean(meta) &&
    (toNonNegativeInt(meta?.promptTokenCount) > 0 ||
      toNonNegativeInt(meta?.candidatesTokenCount) > 0 ||
      toNonNegativeInt(meta?.totalTokenCount) > 0 ||
      toNonNegativeInt(meta?.thoughtsTokenCount) > 0 ||
      toNonNegativeInt(meta?.toolUsePromptTokenCount) > 0);

  if (hasApiUsage && meta) {
    const prompt_tokens = toNonNegativeInt(meta.promptTokenCount);
    const candidates_tokens = toNonNegativeInt(meta.candidatesTokenCount);
    const thoughts_tokens = toNonNegativeInt(meta.thoughtsTokenCount);
    const tool_use_prompt_tokens = toNonNegativeInt(meta.toolUsePromptTokenCount);
    const cached_content_tokens = toNonNegativeInt(meta.cachedContentTokenCount);
    const apiTotal = toNonNegativeInt(meta.totalTokenCount);
    const componentSum =
      prompt_tokens + candidates_tokens + thoughts_tokens + tool_use_prompt_tokens;

    return {
      stage: params.stage,
      model: params.model,
      prompt_tokens,
      candidates_tokens,
      thoughts_tokens,
      tool_use_prompt_tokens,
      cached_content_tokens,
      total_tokens: Math.max(apiTotal, componentSum),
      accounting_source: 'gemini_usage_metadata',
      latency_ms: safeLatency,
      timestamp: nowIso,
    };
  }

  const prompt_tokens = estimateTokensDeterministic(params.fallbackInputText ?? '');
  const candidates_tokens = estimateTokensDeterministic(params.fallbackOutputText ?? '');

  return {
    stage: params.stage,
    model: params.model,
    prompt_tokens,
    candidates_tokens,
    thoughts_tokens: 0,
    tool_use_prompt_tokens: 0,
    cached_content_tokens: 0,
    total_tokens: prompt_tokens + candidates_tokens,
    accounting_source: 'deterministic_bpe_estimate',
    latency_ms: safeLatency,
    timestamp: nowIso,
  };
}

/**
 * Builds a TokenUsageBreakdown for a pre-flight `ai.models.countTokens` call.
 * Note: countTokens does not bill generation output, so total_tokens tracks
 * the exact counted input tokens cleanly when requested, or can be kept
 * separately in preflight estimates.
 */
export function buildPreflightTokenCount(params: {
  totalTokens: number;
  model: string;
  accountingSource: TokenAccountingSource;
  latencyMs: number;
  timestamp?: string;
}): TokenUsageBreakdown {
  const promptTokens = toNonNegativeInt(params.totalTokens);
  return {
    stage: 'preflight_count',
    model: params.model,
    prompt_tokens: promptTokens,
    candidates_tokens: 0,
    thoughts_tokens: 0,
    tool_use_prompt_tokens: 0,
    cached_content_tokens: 0,
    total_tokens: promptTokens,
    accounting_source: params.accountingSource,
    latency_ms: Math.max(0, Math.round(Number(params.latencyMs) || 0)),
    timestamp: params.timestamp ?? new Date().toISOString(),
  };
}

/**
 * Aggregates token breakdowns across all billed generation stages of a run.
 * Excludes `preflight_count` from the billed run total so prompt tokens are
 * never double-counted with Stage 1 generation `usageMetadata`.
 */
export function sumBilledTokenBreakdowns(stages: TokenUsageBreakdown[]): {
  prompt_tokens: number;
  candidates_tokens: number;
  thoughts_tokens: number;
  tool_use_prompt_tokens: number;
  cached_content_tokens: number;
  total_tokens: number;
} {
  const totals = {
    prompt_tokens: 0,
    candidates_tokens: 0,
    thoughts_tokens: 0,
    tool_use_prompt_tokens: 0,
    cached_content_tokens: 0,
    total_tokens: 0,
  };

  for (const s of stages) {
    if (s.stage === 'preflight_count') continue;
    totals.prompt_tokens += toNonNegativeInt(s.prompt_tokens);
    totals.candidates_tokens += toNonNegativeInt(s.candidates_tokens);
    totals.thoughts_tokens += toNonNegativeInt(s.thoughts_tokens);
    totals.tool_use_prompt_tokens += toNonNegativeInt(s.tool_use_prompt_tokens);
    totals.cached_content_tokens += toNonNegativeInt(s.cached_content_tokens);
    totals.total_tokens += toNonNegativeInt(s.total_tokens);
  }

  return totals;
}

export function createEmptyTokenLedger(nowIso = new Date().toISOString()): ScraperTokenLedger {
  return {
    session_started_at: nowIso,
    updated_at: nowIso,
    total_runs: 0,
    total_api_calls: 0,
    prompt_tokens: 0,
    candidates_tokens: 0,
    thoughts_tokens: 0,
    tool_use_prompt_tokens: 0,
    cached_content_tokens: 0,
    grand_total_tokens: 0,
    by_model: {},
    by_stage: {},
    recent_events: [],
  };
}

/**
 * Records a billed AI scraper token breakdown into the cumulative ledger.
 * Ignores non-billed `preflight_count` probes so `grand_total_tokens` reflects
 * exact consumed tokens across every generation call.
 */
export function recordTokenBreakdownInLedger(
  ledger: ScraperTokenLedger,
  params: {
    runId: string;
    query: string;
    breakdown: TokenUsageBreakdown;
    incrementRunCount?: boolean;
  }
): ScraperTokenLedger {
  const b = params.breakdown;
  const nowIso = b.timestamp || new Date().toISOString();

  if (b.stage === 'preflight_count') {
    return ledger;
  }

  const promptTokens = toNonNegativeInt(b.prompt_tokens);
  const candidatesTokens = toNonNegativeInt(b.candidates_tokens);
  const thoughtsTokens = toNonNegativeInt(b.thoughts_tokens);
  const toolTokens = toNonNegativeInt(b.tool_use_prompt_tokens);
  const cachedTokens = toNonNegativeInt(b.cached_content_tokens);
  const totalTokens = Math.max(
    toNonNegativeInt(b.total_tokens),
    promptTokens + candidatesTokens + thoughtsTokens + toolTokens
  );

  const event: TokenLedgerEvent = {
    event_id: `tok-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    run_id: params.runId,
    query: params.query.slice(0, 180),
    stage: b.stage,
    model: b.model,
    prompt_tokens: promptTokens,
    candidates_tokens: candidatesTokens,
    thoughts_tokens: thoughtsTokens,
    tool_use_prompt_tokens: toolTokens,
    cached_content_tokens: cachedTokens,
    total_tokens: totalTokens,
    accounting_source: b.accounting_source,
    latency_ms: Math.max(0, Math.round(b.latency_ms)),
    created_at: nowIso,
  };

  const prevModel = ledger.by_model[b.model] ?? {
    calls: 0,
    prompt_tokens: 0,
    candidates_tokens: 0,
    thoughts_tokens: 0,
    tool_use_prompt_tokens: 0,
    cached_content_tokens: 0,
    total_tokens: 0,
  };

  const prevStage = ledger.by_stage[b.stage] ?? {
    calls: 0,
    total_tokens: 0,
  };

  return {
    ...ledger,
    updated_at: nowIso,
    total_runs: ledger.total_runs + (params.incrementRunCount ? 1 : 0),
    total_api_calls: ledger.total_api_calls + 1,
    prompt_tokens: ledger.prompt_tokens + promptTokens,
    candidates_tokens: ledger.candidates_tokens + candidatesTokens,
    thoughts_tokens: ledger.thoughts_tokens + thoughtsTokens,
    tool_use_prompt_tokens: ledger.tool_use_prompt_tokens + toolTokens,
    cached_content_tokens: ledger.cached_content_tokens + cachedTokens,
    grand_total_tokens: ledger.grand_total_tokens + totalTokens,
    by_model: {
      ...ledger.by_model,
      [b.model]: {
        calls: prevModel.calls + 1,
        prompt_tokens: prevModel.prompt_tokens + promptTokens,
        candidates_tokens: prevModel.candidates_tokens + candidatesTokens,
        thoughts_tokens: prevModel.thoughts_tokens + thoughtsTokens,
        tool_use_prompt_tokens: prevModel.tool_use_prompt_tokens + toolTokens,
        cached_content_tokens: prevModel.cached_content_tokens + cachedTokens,
        total_tokens: prevModel.total_tokens + totalTokens,
      },
    },
    by_stage: {
      ...ledger.by_stage,
      [b.stage]: {
        calls: prevStage.calls + 1,
        total_tokens: prevStage.total_tokens + totalTokens,
      },
    },
    recent_events: [event, ...ledger.recent_events].slice(0, MAX_RECENT_TOKEN_EVENTS),
  };
}

export function checkTokenBudget(params: {
  spentTokens: number;
  projectedNextCallTokens: number;
  maxTokenBudget: number | null | undefined;
}): { allowed: boolean; remaining: number | null; reason: string | null } {
  if (
    params.maxTokenBudget === null ||
    params.maxTokenBudget === undefined ||
    !Number.isFinite(params.maxTokenBudget) ||
    params.maxTokenBudget <= 0
  ) {
    return { allowed: true, remaining: null, reason: null };
  }

  const budget = Math.trunc(params.maxTokenBudget);
  const spent = toNonNegativeInt(params.spentTokens);
  const projected = toNonNegativeInt(params.projectedNextCallTokens);
  const remaining = Math.max(0, budget - spent);

  if (spent + projected > budget) {
    return {
      allowed: false,
      remaining,
      reason: `Token budget limit reached (${spent.toLocaleString()} spent + ${projected.toLocaleString()} projected exceeds ${budget.toLocaleString()} max tokens).`,
    };
  }

  return { allowed: true, remaining, reason: null };
}

function escapeAuditCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportTokenLedgerToCsv(ledger: ScraperTokenLedger): string {
  const headers = [
    'event_id',
    'run_id',
    'created_at',
    'stage',
    'model',
    'accounting_source',
    'prompt_tokens',
    'candidates_tokens',
    'thoughts_tokens',
    'tool_use_prompt_tokens',
    'cached_content_tokens',
    'total_tokens',
    'latency_ms',
    'query',
  ];

  const rows = ledger.recent_events.map((ev) =>
    [
      ev.event_id,
      ev.run_id,
      ev.created_at,
      ev.stage,
      ev.model,
      ev.accounting_source,
      ev.prompt_tokens,
      ev.candidates_tokens,
      ev.thoughts_tokens,
      ev.tool_use_prompt_tokens,
      ev.cached_content_tokens,
      ev.total_tokens,
      ev.latency_ms,
      ev.query,
    ]
      .map(escapeAuditCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

export function formatTokenCount(n: number): string {
  const safe = Math.max(0, Math.round(Number(n) || 0));
  return safe.toLocaleString('en-US');
}
