/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  WifiOff,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AiDiagnosticResult,
  BenchTelemetry,
  BilingualLang,
  DiagnosticStepCard,
} from '../../types/aiAssistant';
import { queryAiDiagnosticRouter } from '../../services/ai/aiRouter';
import { runOfflineDiagnosticEngine } from '../../services/ai/offlineEngine';
import { isLiveTelemetryQuery } from '../../services/ai/voiceInteractionCache';
import {
  abortActiveLocalGeneration,
  getLocalAiRuntimeStatus,
  getLocalModelProfileById,
  requestOpenLocalAiSetupModal,
  streamActiveLocalExplanation,
  subscribeLocalAiStatus,
  type LocalAiRuntimeStatus,
} from '../../services/ai/localWebLlmService';

interface AiDiagnosticAssistantPanelProps {
  isOpen: boolean;
  onClose: () => void;
  embedded?: boolean;
  lang: BilingualLang;
  telemetry: BenchTelemetry;
  benchSummaryText: string;
  quickFillPrompt: string;
  incomingVoiceTranscript?: string | null;
  onConsumedVoiceTranscript?: () => void;
}

function getCardStyles(card: DiagnosticStepCard): {
  container: string;
  badge: string;
  icon: React.ReactNode;
} {
  if (card.kind === 'SAFETY_WARNING') {
    return {
      container: 'border-rose-500/60 bg-rose-950/40',
      badge: 'bg-rose-500/20 text-rose-200 border-rose-500/50',
      icon: <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />,
    };
  }
  if (card.kind === 'ROOT_CAUSE_ASSESSMENT') {
    return {
      container: 'border-cyan-500/50 bg-cyan-950/30',
      badge: 'bg-cyan-500/20 text-cyan-200 border-cyan-500/50',
      icon: <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />,
    };
  }
  return {
    container: 'border-emerald-500/50 bg-emerald-950/30',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50',
    icon: <Wrench className="w-4 h-4 text-emerald-400 shrink-0" />,
  };
}

export const AiDiagnosticAssistantPanel: React.FC<AiDiagnosticAssistantPanelProps> = ({
  isOpen,
  onClose,
  embedded = false,
  lang,
  telemetry,
  benchSummaryText,
  quickFillPrompt,
  incomingVoiceTranscript,
  onConsumedVoiceTranscript,
}) => {
  const [query, setQuery] = useState('');
  const [preferOfflineMode, setPreferOfflineMode] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<AiDiagnosticResult | null>(null);
  const [localAiStatus, setLocalAiStatus] = useState<LocalAiRuntimeStatus>(() =>
    getLocalAiRuntimeStatus()
  );
  const [isLocalStreaming, setIsLocalStreaming] = useState(false);
  const [streamedSummary, setStreamedSummary] = useState<string | null>(null);
  const lastAnalyzedQueryRef = useRef('');
  const autoSyncSeqRef = useRef(0);
  const streamAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return subscribeLocalAiStatus(setLocalAiStatus);
  }, []);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
      abortActiveLocalGeneration();
    };
  }, []);

  const handleStopStreaming = useCallback(() => {
    streamAbortRef.current?.abort();
    abortActiveLocalGeneration();
    setIsLocalStreaming(false);
  }, []);

  const runDiagnosis = useCallback(
    async (textToRun: string) => {
      const cleaned = textToRun.trim();
      if (!cleaned) return;
      streamAbortRef.current?.abort();
      abortActiveLocalGeneration();
      setIsLocalStreaming(false);
      setStreamedSummary(null);
      lastAnalyzedQueryRef.current = cleaned;
      setIsRunning(true);
      let res: AiDiagnosticResult | null = null;
      try {
        res = await queryAiDiagnosticRouter({
          query: cleaned,
          lang,
          telemetry,
          forceOffline: preferOfflineMode,
        });
        setResult(res);
      } finally {
        setIsRunning(false);
      }

      // Layer grounded Local WebLLM streaming summary over deterministic verified facts when ready
      const currentLocal = getLocalAiRuntimeStatus();
      if (
        res &&
        res.tierUsed === 'OFFLINE_AI' &&
        !res.blockedByScoreGate &&
        currentLocal.executionState === 'LOCAL_WEBGPU_INFERENCE'
      ) {
        const controller = new AbortController();
        streamAbortRef.current = controller;
        setIsLocalStreaming(true);
        setStreamedSummary('');

        const safetyBody = res.cards.find((c) => c.kind === 'SAFETY_WARNING')?.body || '';
        const rootBody = res.cards.find((c) => c.kind === 'ROOT_CAUSE_ASSESSMENT')?.body || '';
        const verifyBody = res.cards.find((c) => c.kind === 'VERIFICATION_ACTION')?.body || '';
        const groundedPrompt = [
          lang === 'TL'
            ? 'Ipaliwanag sa malinaw at maikling Taglish (2–3 pangungusap) para sa mekaniko gamit LAMANG ang beripikadong datos sa ibaba:'
            : 'Explain clearly in 2–3 concise sentences for an automotive technician using ONLY the verified facts below:',
          `QUERY: ${cleaned}`,
          `LIVE_BENCH: ${res.benchSnapshotSummary}`,
          `SAFETY: ${safetyBody}`,
          `ROOT_CAUSE: ${rootBody}`,
          `NEXT_CHECK: ${verifyBody}`,
        ].join('\n');

        const streamOutcome = await streamActiveLocalExplanation({
          prompt: groundedPrompt,
          maxTokens: 220,
          signal: controller.signal,
          onChunk: (_delta, accumulated) => {
            if (!controller.signal.aborted) {
              setStreamedSummary(accumulated);
            }
          },
        });

        if (streamAbortRef.current === controller) {
          streamAbortRef.current = null;
        }
        setIsLocalStreaming(false);
        if (streamOutcome.ok && streamOutcome.text) {
          setStreamedSummary(streamOutcome.text);
        } else if (!streamOutcome.text) {
          setStreamedSummary(null);
        }
      }
    },
    [lang, telemetry, preferOfflineMode]
  );

  useEffect(() => {
    if (isOpen && incomingVoiceTranscript && incomingVoiceTranscript.trim()) {
      const spoken = incomingVoiceTranscript.trim();
      setQuery(spoken);
      onConsumedVoiceTranscript?.();
      void runDiagnosis(spoken);
    }
  }, [isOpen, incomingVoiceTranscript, onConsumedVoiceTranscript, runDiagnosis]);

  // Automatically reconcile offline live-telemetry diagnoses when bench state changes while open
  useEffect(() => {
    if (!isOpen || !result || isRunning) return;
    if (result.benchSnapshotSummary === benchSummaryText) return;
    if (result.tierUsed !== 'OFFLINE_AI') return;

    const lastQuery = lastAnalyzedQueryRef.current.trim();
    if (!lastQuery || !isLiveTelemetryQuery(lastQuery)) return;

    const seq = ++autoSyncSeqRef.current;
    void runOfflineDiagnosticEngine({
      query: lastQuery,
      lang,
      telemetry,
    })
      .then((refreshed) => {
        if (seq !== autoSyncSeqRef.current) return;
        setResult((prev) =>
          prev && prev.id === result.id
            ? {
                ...refreshed,
                attemptTrail: prev.attemptTrail,
              }
            : refreshed
        );
      })
      .catch(() => {
        // Non-blocking fallback: live drift banner remains visible for manual re-sync
      });
  }, [isOpen, result, isRunning, benchSummaryText, lang, telemetry]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runDiagnosis(query);
  };

  const handleQuickFill = () => {
    setQuery(quickFillPrompt);
    void runDiagnosis(quickFillPrompt);
  };

  return (
    <div
      data-testid="ai-diagnostic-assistant-panel"
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0 overflow-hidden text-slate-100'
          : 'fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-[#070E1B] border-l border-slate-700/90 shadow-2xl flex flex-col text-slate-100'
      }
      role={embedded ? 'region' : 'dialog'}
      aria-modal="false"
      aria-label="AutoElectric Lab Pro AI Diagnostic Assistant"
    >
      {/* Header (omitted when hosted inside UnifiedAiAssistantDrawer) */}
      {!embedded && (
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-[#0B1528] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[3px] border border-cyan-500/50 bg-cyan-950/60 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h2 className="font-hud text-sm font-bold tracking-wide text-slate-100 truncate">
                {lang === 'TL'
                  ? 'AI Bench Diagnostic Assistant (TL/EN)'
                  : 'AI Bench Diagnostic Assistant (EN/TL)'}
              </h2>
              <p className="font-mono text-[10px] text-slate-400 truncate">
                Zero-Fabrication · 70% Score Gate · Live Bench Context
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[3px] border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
            aria-label="Close AI Diagnostic Assistant"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Live Simulated Bench Context Strip */}
      {!embedded && (
        <div className="px-4 py-2 border-b border-slate-800/80 bg-slate-950/80 shrink-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
              Simulated Bench Telemetry (Live Injected)
            </span>
            {telemetry.isOcpTripped && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-rose-500/70 bg-rose-950/80 font-mono text-[10px] font-bold text-rose-200">
                <AlertTriangle className="w-3 h-3" />
                OCP TRIPPED
              </span>
            )}
          </div>
          <p className="font-mono text-[11px] text-slate-300 break-words">
            {benchSummaryText}
          </p>
        </div>
      )}

      {/* Compact Diagnostic Input Form */}
      <form
        onSubmit={handleSubmit}
        className="ai-drawer-cascade-item ai-drawer-stagger-0 px-4 py-3 border-b border-slate-800 bg-[#0A1324] shrink-0 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleQuickFill}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border border-amber-500/50 bg-amber-950/40 hover:bg-amber-900/50 text-amber-200 font-mono text-[11px] cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>
              {lang === 'TL'
                ? 'Quick-Fill mula Active Bench'
                : 'Quick-Fill from Active Bench'}
            </span>
          </button>

          <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={preferOfflineMode}
              onChange={(e) => setPreferOfflineMode(e.target.checked)}
              className="accent-cyan-400"
            />
            <WifiOff className="w-3.5 h-3.5 text-amber-300" />
            <span>{lang === 'TL' ? 'Offline AI Muna' : 'Offline AI Only'}</span>
          </label>
        </div>

        {preferOfflineMode && localAiStatus.executionState !== 'LOCAL_WEBGPU_INFERENCE' && (
          <div className="flex items-center justify-between gap-2 rounded-[3px] border border-[#203653] bg-[#060B14] px-2.5 py-1.5 font-mono text-[10.5px] text-[#91A4BD]">
            <span className="truncate">
              {lang === 'TL'
                ? 'Offline DB aktibo · I-enable ang Local Llama/Qwen para sa streaming.'
                : 'Offline DB active · Enable Local WebLLM for streaming explanations.'}
            </span>
            <button
              type="button"
              onClick={() => requestOpenLocalAiSetupModal('MANAGER')}
              className="text-[#19C8F5] hover:text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'TL' ? 'I-setup' : 'Setup Local AI'}
            </button>
          </div>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'TL'
                ? 'Hal. "Boss ano ang P0122 sa TPS Pin 7?" o "CAN 60 ohms test"'
                : 'e.g. "What causes P0122 on TPS Pin 7?" or "CAN 60 ohm test"'
            }
            className="flex-1 min-w-0 rounded-[3px] border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isRunning || !query.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[3px] border border-cyan-500/70 bg-cyan-600/30 hover:bg-cyan-500/40 disabled:opacity-50 text-cyan-100 font-mono text-xs font-semibold cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isRunning ? '...' : lang === 'TL' ? 'Suriin' : 'Analyze'}</span>
          </button>
        </div>
      </form>

      {/* Scrollable Results Area: 3 Structured Repair Step Cards */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {!result ? (
          <div className="ai-drawer-cascade-item ai-drawer-stagger-1 rounded-[4px] border border-slate-800 bg-slate-900/50 p-4 space-y-2.5 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-hud font-semibold text-cyan-300">
              <Sparkles className="w-4 h-4" />
              <span>
                {lang === 'TL'
                  ? 'Handa na ang Verified ECU Bench Assistant'
                  : 'Verified ECU Bench Assistant Ready'}
              </span>
            </div>
            <p className="leading-relaxed text-slate-400">
              {lang === 'TL'
                ? 'Mag-type ng DTC (hal. P0122, U0001), symptom (hal. OCP Trip), o pindutin ang Quick-Fill sa itaas. Awtomatikong sinasama ang live PSU voltage, active DTC, at probed pin sa bawat sagot.'
                : 'Enter a DTC (e.g. P0122, U0001), bench fault (e.g. OCP Trip), or click Quick-Fill above. Live PSU voltage, active DTCs, and selected pin telemetry are automatically injected into every query.'}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                lang === 'TL' ? 'P0122 TPS Pin 7 check' : 'P0122 TPS Pin 7 check',
                lang === 'TL' ? 'U0001 CAN 60 ohms test' : 'U0001 CAN 60 ohm test',
                lang === 'TL' ? 'Nag-OCP Trip ang PSU' : 'Power supply OCP trip recovery',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setQuery(sample);
                    void runDiagnosis(sample);
                  }}
                  className="px-2 py-1 rounded-[3px] border border-slate-700 bg-slate-950 hover:border-cyan-500/60 text-[11px] font-mono text-slate-200 cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div key={result.id} className="space-y-3">
            {/* Provenance & Confidence Meta Bar */}
            <div className="ai-drawer-cascade-item ai-drawer-stagger-1 flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-slate-800 bg-slate-900/80 px-3 py-2 font-mono text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${
                    result.blockedByScoreGate ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                />
                <span className="font-semibold text-slate-100">{result.tierLabel}</span>
                <span className="text-slate-400 tabular-nums">
                  · {Math.round(result.confidence * 100)}% conf
                </span>
                {result.servedFromInteractionCache && (
                  <span
                    data-testid="diagnostic-cache-hit-meta"
                    className="text-[10px] text-emerald-300 tabular-nums"
                  >
                    ·{' '}
                    {lang === 'TL'
                      ? `Cached sa IndexedDB · 0 API calls${
                          result.cacheHitCount ? ` · ${result.cacheHitCount}×` : ''
                        }`
                      : `Cached in IndexedDB · 0 API calls${
                          result.cacheHitCount ? ` · ${result.cacheHitCount}×` : ''
                        }`}
                  </span>
                )}
                {result.attemptTrail.some((a) => a.outcome === 'PRE_QUOTA_REROUTED') &&
                  result.tierUsed !== 'OFFLINE_AI' && (
                    <span className="text-[10px] text-cyan-300">
                      ·{' '}
                      {lang === 'TL'
                        ? 'Auto-rerouted bago mag-quota'
                        : 'Auto-rerouted before quota'}
                    </span>
                  )}
                {result.tierUsed === 'OFFLINE_AI' &&
                  result.attemptTrail.some(
                    (a) => a.outcome === 'SKIPPED_COOLDOWN' || a.outcome === 'QUOTA_429'
                  ) && (
                    <span className="text-[10px] text-amber-300">
                      ·{' '}
                      {lang === 'TL'
                        ? 'Cloud quota cooldown · Offline AI aktibo'
                        : 'Cloud quota cooling down · Offline AI active'}
                    </span>
                  )}
              </div>
              {result.cachedLocally && (
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
                  <Database className="w-3 h-3" />
                  AutoLabPro_VerifiedKnowledge
                </span>
              )}
            </div>

            {/* Live Telemetry Drift Sync Bar when bench changed after last AI run */}
            {result.benchSnapshotSummary !== benchSummaryText && (
              <div
                data-testid="diagnostic-live-drift-banner"
                className="flex items-center justify-between gap-2 rounded-[3px] border border-amber-500/50 bg-amber-950/35 px-3 py-2 font-mono text-[10.5px] text-amber-200"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold uppercase tracking-wider text-[9.5px] text-amber-300">
                    {lang === 'TL'
                      ? 'Nagbago ang Live Bench Mula sa Huling Pagsusuri'
                      : 'Live Bench Changed Since Last Analysis'}
                  </div>
                  <div className="text-[10px] text-slate-300 truncate" title={benchSummaryText}>
                    {benchSummaryText}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const targetQuery = (lastAnalyzedQueryRef.current || query).trim();
                    if (targetQuery) {
                      void runDiagnosis(targetQuery);
                    }
                  }}
                  disabled={isRunning || !(lastAnalyzedQueryRef.current || query).trim()}
                  data-testid="diagnostic-resync-live-btn"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 text-[10px] font-semibold text-amber-100 shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${isRunning ? 'animate-spin' : ''}`} />
                  <span>{lang === 'TL' ? 'I-sync Live' : 'Sync Live'}</span>
                </button>
              </div>
            )}

            {/* Conversational Summary (supports live grounded Local WebLLM token streaming) */}
            <div
              data-testid="diagnostic-conversational-summary"
              className="ai-drawer-cascade-item ai-drawer-stagger-2 rounded-[4px] border border-slate-700/80 bg-slate-900/60 p-3 text-xs leading-relaxed text-slate-200 space-y-2"
            >
              {(isLocalStreaming || streamedSummary !== null) && (
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800/80 font-mono text-[10px]">
                  <span className="text-[#19C8F5] font-semibold">
                    {isLocalStreaming
                      ? `▸ Streaming · ${
                          getLocalModelProfileById(localAiStatus.activeProfileId)?.shortLabel ||
                          'Local WebLLM'
                        }`
                      : `● Local WebLLM · ${
                          getLocalModelProfileById(localAiStatus.activeProfileId)?.shortLabel ||
                          'Grounded'
                        }`}
                  </span>
                  {isLocalStreaming && (
                    <button
                      type="button"
                      data-testid="local-ai-stop-stream-btn"
                      onClick={handleStopStreaming}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-500/60 bg-rose-950/60 text-rose-200 hover:text-white cursor-pointer"
                    >
                      <Square className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                      <span>{lang === 'TL' ? 'Itigil' : 'Stop'}</span>
                    </button>
                  )}
                </div>
              )}
              <div>
                {streamedSummary && streamedSummary.length > 0
                  ? streamedSummary
                  : result.conversationalSummary}
              </div>
            </div>

            {/* 3 Structured Repair Step Cards */}
            <div className="space-y-2.5" data-testid="repair-step-cards-list">
              {result.cards.map((card, cardIndex) => {
                const tone = getCardStyles(card);
                const staggerClass =
                  cardIndex === 0
                    ? 'ai-drawer-stagger-1'
                    : cardIndex === 1
                      ? 'ai-drawer-stagger-2'
                      : 'ai-drawer-stagger-3';
                return (
                  <article
                    key={card.id}
                    data-card-kind={card.kind}
                    className={`ai-drawer-cascade-item ${staggerClass} rounded-[4px] border p-3.5 space-y-2 ${tone.container}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {tone.icon}
                        <h3 className="font-hud text-xs font-bold tracking-wide text-slate-100 truncate">
                          {card.title}
                        </h3>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded-[2px] border font-mono text-[9px] font-bold shrink-0 ${tone.badge}`}
                      >
                        {card.badge}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-200 whitespace-pre-line">
                      {card.body}
                    </p>

                    {card.bulletPoints && card.bulletPoints.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
                        {card.bulletPoints.map((bp, idx) => (
                          <li key={idx}>{bp}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
