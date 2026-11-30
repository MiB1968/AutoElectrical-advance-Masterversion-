/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Database,
  GraduationCap,
  Headphones,
  HelpCircle,
  History,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { ACADEMY_CURRICULUM_MODULES } from '../../data/academy/universityCurriculum';
import type { LabTab } from '../LabTopNav';
import {
  useHandsFreeVoice,
  type HandsFreeVoiceStatus,
} from '../../hooks/useHandsFreeVoice';
import type { VoiceModalAction } from '../../services/ai/systemVoiceKnowledgeBase';
import type { BenchVoiceSimulationAction } from '../../simulation/telemetry/efiHarnessStandard';
import type { BenchTelemetry, BilingualLang } from '../../types/aiAssistant';
import type { EcuPin } from '../../types/ecu';

interface HandsFreeVoiceCoachProps {
  isOpen: boolean;
  onClose: () => void;
  embedded?: boolean;
  activeModuleId?: string | null;
  activeTab?: LabTab;
  lang?: BilingualLang;
  telemetry?: Partial<BenchTelemetry>;
  pins?: EcuPin[];
  nodeVoltages?: Record<string, number>;
  incomingCommand?: string | null;
  onConsumedIncomingCommand?: () => void;
  onNavigateTab?: (tab: LabTab) => void;
  onOpenModal?: (modal: VoiceModalAction) => void;
  onBenchVoiceAction?: (action: BenchVoiceSimulationAction) => void;
}

const STATUS_META: Record<
  HandsFreeVoiceStatus,
  { glyph: string; labelTL: string; labelEN: string; textClass: string }
> = {
  STANDBY: {
    glyph: '○',
    labelTL: 'Standby',
    labelEN: 'Standby',
    textClass: 'text-[#8795A2]',
  },
  NAKIKINIG: {
    glyph: '●',
    labelTL: 'Nakikinig',
    labelEN: 'Listening',
    textClass: 'text-[#4D9A78]',
  },
  CHINE_CHECK_SA_DB: {
    glyph: '●',
    labelTL: 'Chine-check sa DB',
    labelEN: 'Checking DB',
    textClass: 'text-[#D2A052]',
  },
  NAGSASALITA: {
    glyph: '●',
    labelTL: 'Nagsasalita',
    labelEN: 'Speaking',
    textClass: 'text-[#6D9FC4]',
  },
};

const DEFAULT_SYSTEM_CHIPS_TL = [
  'Simulan ang guided tour',
  'Ipakita ang engine block',
  'Buksan ang tunog',
  'I-on ang ignition',
  'Ano reading ngayon?',
  'Bakit hiwalay ang SGND sa PGND?',
];

const DEFAULT_SYSTEM_CHIPS_EN = [
  'Start guided tour',
  'Show engine block',
  'Sound on',
  'Turn ignition on',
  'What is the bench status?',
  'Why isolate sensor ground SGND?',
];

export const HandsFreeVoiceCoach: React.FC<HandsFreeVoiceCoachProps> = ({
  isOpen,
  onClose,
  embedded = false,
  activeModuleId,
  activeTab = 'BENCH_LAB',
  lang = 'TL',
  telemetry,
  pins,
  nodeVoltages,
  incomingCommand,
  onConsumedIncomingCommand,
  onNavigateTab,
  onOpenModal,
  onBenchVoiceAction,
}) => {
  const [selectedModuleId, setSelectedModuleId] = useState(
    activeModuleId || ACADEMY_CURRICULUM_MODULES[0].id
  );
  const [isExpanded, setIsExpanded] = useState(true);
  const [dockMode, setDockMode] = useState<'SYSTEM' | 'ACADEMY'>('SYSTEM');
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [manualText, setManualText] = useState('');

  const {
    isHandsFreeActive,
    status,
    memory,
    lastTranscript,
    interimTranscript,
    lastTurn,
    lastTurnCacheMeta,
    recentHistory,
    cacheStats,
    errorNotice,
    voicePriorityMode,
    setVoicePriorityMode,
    lastEngineSource,
    lastRotationNotice,
    startHandsFree,
    stopHandsFree,
    bargeInInterrupt,
    executeAction,
    replayHistoryEntry,
    clearHistory,
    triggerQuickCommand,
  } = useHandsFreeVoice({
    activeModuleId: activeModuleId || selectedModuleId,
    activeTab,
    lang,
    telemetry,
    pins,
    nodeVoltages,
    onNavigateTab,
    onOpenModal,
    onBenchVoiceAction,
  });

  const formatRelativeTime = (timestampMs: number): string => {
    const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
    if (diffSec < 60) return lang === 'EN' ? 'Just now' : 'Ngayon lang';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    return `${Math.floor(diffHr / 24)}d`;
  };

  // Consume external spoken transcript forwarded from top Voice Mic button
  useEffect(() => {
    if (isOpen && incomingCommand && incomingCommand.trim()) {
      setIsExpanded(true);
      triggerQuickCommand(incomingCommand.trim());
      onConsumedIncomingCommand?.();
    }
  }, [incomingCommand, isOpen, onConsumedIncomingCommand, triggerQuickCommand]);

  if (!isOpen) return null;

  const activeModule =
    ACADEMY_CURRICULUM_MODULES.find((m) => m.id === memory.activeModuleId) ||
    ACADEMY_CURRICULUM_MODULES[0];
  const currentStep =
    activeModule.steps[memory.currentStepIndex] || activeModule.steps[0];
  const statusMeta = STATUS_META[status];
  const statusText = lang === 'EN' ? statusMeta.labelEN : statusMeta.labelTL;

  const quickChips =
    lastTurn?.followUpChips && lastTurn.followUpChips.length > 0
      ? lastTurn.followUpChips
      : lang === 'EN'
        ? DEFAULT_SYSTEM_CHIPS_EN
        : DEFAULT_SYSTEM_CHIPS_TL;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    triggerQuickCommand(manualText.trim());
    setManualText('');
  };

  const handleCloseDock = () => {
    stopHandsFree();
    onClose();
  };

  // Compact Non-Blocking Floating Bar (keeps BenchLab, Pinouts, 3D Twin fully visible & interactive)
  if (!isExpanded && !embedded) {
    return (
      <div
        data-testid="hands-free-voice-coach"
        data-voice-dock-state="compact"
        className="fixed bottom-16 right-3 sm:right-4 z-40 max-w-[calc(100vw-1.5rem)] w-auto sm:w-[410px] rounded-lg border border-[#B58A58]/60 bg-[#111820]/95 shadow-xl text-[#F0F0ED]"
        role="region"
        aria-label="Hands-Free Taglish Voice Dock"
      >
        <div className="h-11 px-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => (isHandsFreeActive ? stopHandsFree() : startHandsFree(true))}
              className={`h-7 px-2.5 rounded border font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                isHandsFreeActive
                  ? 'border-[#CF6464]/70 bg-[#CF6464]/15 text-[#E59292] hover:bg-[#CF6464]/25'
                  : 'border-[#B58A58]/75 bg-[#B58A58]/15 text-[#F0F0ED] hover:bg-[#B58A58]/25'
              }`}
              title={isHandsFreeActive ? 'Stop Hands-Free' : 'Start Hands-Free'}
            >
              {isHandsFreeActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>{isHandsFreeActive ? 'Stop' : 'Mic'}</span>
            </button>

            <span
              data-voice-status={status}
              className={`font-mono text-[11px] font-semibold shrink-0 whitespace-nowrap ${statusMeta.textClass}`}
            >
              {statusMeta.glyph} {statusText}
            </span>

            <span className="text-[11px] text-[#AEB9C4] truncate min-w-0">
              {interimTranscript
                ? `“${interimTranscript}”`
                : lastTurn?.displayText ||
                  (lang === 'EN'
                    ? 'Ask about BenchLab, Pinouts, or 3D Twin'
                    : 'Magtanong tungkol sa BenchLab, Pinouts, 3D Twin')}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {status === 'NAGSASALITA' && (
              <button
                type="button"
                onClick={bargeInInterrupt}
                className="h-7 px-2 rounded border border-[#D2A052]/60 bg-[#D2A052]/12 text-[#E4BA75] font-mono text-[10px] font-semibold cursor-pointer whitespace-nowrap"
              >
                {lang === 'EN' ? 'Interrupt' : 'Magsalita'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="p-1.5 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              aria-label="Expand Hands-Free Voice Coach"
              title="Expand Voice Dock"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCloseDock}
              className="p-1.5 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              aria-label="Close Hands-Free Voice Coach"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Expanded Non-Blocking Floating Voice Dock (No backdrop overlay — full workspace stays clickable!)
  return (
    <div
      data-testid="hands-free-voice-coach"
      data-voice-dock-state={embedded ? 'embedded' : 'expanded'}
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0 overflow-hidden text-[#F0F0ED]'
          : 'fixed bottom-16 right-3 sm:right-4 z-40 w-[min(430px,calc(100vw-1.5rem))] max-h-[min(76dvh,590px)] rounded-xl border border-[#B58A58]/55 bg-[#111820] shadow-2xl flex flex-col overflow-hidden text-[#F0F0ED]'
      }
      role={embedded ? 'region' : 'dialog'}
      aria-modal="false"
      aria-label="Hands-Free Local AI Voice Coach"
    >
      {/* Instrument Header (hidden when embedded inside Unified AI Drawer) */}
      {!embedded && (
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#384550] bg-[#18222C] gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg border border-[#B58A58]/55 bg-[#202B35] flex items-center justify-center shrink-0">
              <Headphones className="w-4 h-4 text-[#B58A58]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-hud text-[13px] font-bold text-[#F0F0ED] truncate">
                {lang === 'EN' ? 'Hands-Free Voice Coach' : 'Taglish Voice Coach'}
              </h2>
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#8795A2] truncate">
                <span data-voice-status={status} className={`font-semibold ${statusMeta.textClass}`}>
                  {statusMeta.glyph} {statusText}
                </span>
                <span aria-hidden="true">·</span>
                <span>{lang === 'TL' ? 'Hybrid AI + Offline DB' : 'Hybrid AI + Offline DB'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{activeTab.replace('_', ' ')}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              className="p-1.5 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              aria-label="Minimize Hands-Free Voice Coach"
              title={lang === 'EN' ? 'Minimize to compact bar' : 'Paliitin sa compact bar'}
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCloseDock}
              className="p-1.5 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              aria-label="Close Hands-Free Voice Coach"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mode Switch + Primary Hands-Free Mic Trigger */}
      <div className="ai-drawer-cascade-item ai-drawer-stagger-0 px-3.5 py-2.5 border-b border-[#384550] bg-[#18222C] flex items-center justify-between gap-2 shrink-0">
        <div
          className="inline-flex items-center rounded-md border border-[#384550] bg-[#111820] p-0.5"
          role="tablist"
          aria-label="Voice Coach Mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={dockMode === 'SYSTEM'}
            onClick={() => setDockMode('SYSTEM')}
            className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              dockMode === 'SYSTEM'
                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]'
                : 'text-[#8795A2] hover:text-[#AEB9C4] border border-transparent'
            }`}
          >
            <Compass className="w-3 h-3" />
            <span>{lang === 'EN' ? 'System Guide' : 'Gabay sa System'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dockMode === 'ACADEMY'}
            onClick={() => setDockMode('ACADEMY')}
            className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              dockMode === 'ACADEMY'
                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]'
                : 'text-[#8795A2] hover:text-[#AEB9C4] border border-transparent'
            }`}
          >
            <GraduationCap className="w-3 h-3" />
            <span>{lang === 'EN' ? 'Academy' : 'Academy Lab'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => (isHandsFreeActive ? stopHandsFree() : startHandsFree(true))}
          className={`px-3 py-1.5 rounded-md border font-mono text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
            isHandsFreeActive
              ? 'border-[#CF6464]/70 bg-[#CF6464]/15 text-[#E59292] hover:bg-[#CF6464]/25'
              : 'border-[#4D9A78]/65 bg-[#4D9A78]/15 text-[#7BC4A3] hover:bg-[#4D9A78]/25'
          }`}
        >
          {isHandsFreeActive ? (
            <>
              <MicOff className="w-3.5 h-3.5" />
              <span>{lang === 'EN' ? 'Stop Mic' : 'Ihinto ang Mic'}</span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" />
              <span>{lang === 'EN' ? 'Start Hands-Free' : 'I-ON ang Mic'}</span>
            </>
          )}
        </button>
      </div>

      {/* Voice AI Priority Selector (Gemini API SDK First w/ Rotation vs Local-First) */}
      <div
        data-testid="voice-ai-priority-bar"
        className="px-3.5 py-1.5 border-b border-[#384550] bg-[#111820] flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10px] text-[#8795A2] truncate">
          <Sparkles className="w-3 h-3 text-[#B58A58] shrink-0" />
          <span className="truncate">
            {voicePriorityMode === 'GEMINI_SDK_FIRST'
              ? lang === 'EN'
                ? 'Priority: Gemini SDK → Rotation → Local DB'
                : 'Una: Gemini SDK → Rotation → Local DB'
              : lang === 'EN'
                ? 'Priority: Local WebLLM/DB → Gemini Fallback'
                : 'Una: Local WebLLM/DB → Gemini Fallback'}
          </span>
        </div>
        <div
          className="inline-flex items-center rounded border border-[#384550] bg-[#18222C] p-0.5 shrink-0"
          role="group"
          aria-label="Voice AI Priority Option"
        >
          <button
            type="button"
            data-testid="voice-priority-gemini-btn"
            aria-pressed={voicePriorityMode === 'GEMINI_SDK_FIRST'}
            onClick={() => setVoicePriorityMode('GEMINI_SDK_FIRST')}
            className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              voicePriorityMode === 'GEMINI_SDK_FIRST'
                ? 'bg-[#4D9A78]/15 text-[#7BC4A3] border border-[#4D9A78]/55'
                : 'text-[#8795A2] hover:text-[#AEB9C4] border border-transparent'
            }`}
            title={
              lang === 'EN'
                ? 'Always choose Gemini API Key SDK model first with grounded local knowledge, then rotate to fallback models & Local AI'
                : 'Laging unahin ang Gemini API Key SDK model na may kumpletong local knowledge, bago mag-rotate sa fallback models at Local AI'
            }
          >
            <Sparkles className="w-2.5 h-2.5" />
            <span>Gemini 1st</span>
          </button>
          <button
            type="button"
            data-testid="voice-priority-local-btn"
            aria-pressed={voicePriorityMode === 'LOCAL_FIRST'}
            onClick={() => setVoicePriorityMode('LOCAL_FIRST')}
            className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              voicePriorityMode === 'LOCAL_FIRST'
                ? 'bg-[#6D9FC4]/15 text-[#96BEDD] border border-[#6D9FC4]/55'
                : 'text-[#8795A2] hover:text-[#AEB9C4] border border-transparent'
            }`}
            title={
              lang === 'EN'
                ? 'Use Local Voice Brain & WebGPU LLM first, calling Gemini only on evidence gaps'
                : 'Unahin ang Local Voice Brain at WebGPU LLM, tatawag lang sa Gemini kapag may kulang sa lokal na DB'
            }
          >
            <Cpu className="w-2.5 h-2.5" />
            <span>Local 1st</span>
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-[#111820]">
        {errorNotice && (
          <div className="rounded-lg border border-[#D2A052]/55 bg-[#D2A052]/12 px-3 py-2 font-mono text-[11px] text-[#E4BA75]">
            {errorNotice}
          </div>
        )}

        {/* Live Interim Hearing Preview */}
        {interimTranscript && (
          <div className="rounded-lg border border-[#4D9A78]/55 bg-[#4D9A78]/12 px-3 py-1.5 font-mono text-[11px] text-[#7BC4A3]">
            {lang === 'EN' ? 'Hearing:' : 'Naririnig:'} &ldquo;{interimTranscript}&rdquo;
          </div>
        )}

        {/* Spoken Response & Active Context */}
        <div className="ai-drawer-cascade-item ai-drawer-stagger-1 rounded-lg border border-[#384550] bg-[#18222C] p-3 space-y-2.5">
          {(lastTranscript || lastTurnCacheMeta) && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-mono text-[10.5px] text-[#8795A2]">
              {lastTranscript ? (
                <div className="min-w-0 truncate">
                  {lang === 'EN' ? 'You:' : 'Ikaw:'}{' '}
                  <span className="text-[#F0F0ED]">&ldquo;{lastTranscript}&rdquo;</span>
                </div>
              ) : (
                <span />
              )}
              {lastTurnCacheMeta?.servedFromCache ? (
                <span
                  data-testid="voice-cache-hit-indicator"
                  className="inline-flex items-center gap-1 text-[#7BC4A3] tabular-nums shrink-0 whitespace-nowrap"
                >
                  <Database className="w-3 h-3" />
                  <span>
                    {lang === 'EN' ? 'Cached' : 'Naka-cache'} · {lastTurnCacheMeta.cacheHitCount}× · 0 API
                  </span>
                </span>
              ) : lastTurnCacheMeta?.bypassedForLiveTelemetry ? (
                <span className="text-[#96BEDD] tabular-nums shrink-0 whitespace-nowrap">
                  {lang === 'EN' ? 'Live bench · Uncached' : 'Live bench · Real-time'}
                </span>
              ) : null}
            </div>
          )}

          <div className="flex items-start gap-2">
            <Volume2 className="w-4 h-4 text-[#B8C1CA] shrink-0 mt-0.5" />
            <p className="text-[13px] text-[#F0F0ED] leading-relaxed">
              {lastTurn?.displayText ||
                (lang === 'EN'
                  ? 'Hands-Free AI Guide ready. Say "Start guided tour", "Show engine block", "Sound on", or ask any automotive electrical question — I will answer aloud and control the 3D EMS bench for you.'
                  : 'Handa na po ang Hands-Free AI Guide. Sabihin ang "Simulan ang guided tour", "Ipakita ang engine block", "Buksan ang tunog", o magtanong ng kahit anong automotive diagnostic question.')}
            </p>
          </div>

          {lastTurn?.detailsBullets && lastTurn.detailsBullets.length > 0 && (
            <ul className="pt-2 border-t border-[#384550] space-y-1 text-xs text-[#AEB9C4] list-disc pl-4">
              {lastTurn.detailsBullets.map((item, idx) => (
                <li key={idx} className="leading-snug">
                  {item}
                </li>
              ))}
            </ul>
          )}

          {/* Provenance Badge + Optional One-Tap Action Button for Referenced Module */}
          {(lastTurn?.matchedSource || lastTurn?.suggestedAction) && (
            <div className="pt-1.5 border-t border-[#384550] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  data-testid="voice-matched-source-badge"
                  className={`font-mono text-[10px] truncate ${
                    lastEngineSource === 'GEMINI_SDK_PRIMARY' ||
                    lastEngineSource === 'GEMINI_SDK_ROTATED'
                      ? 'text-[#7BC4A3]'
                      : 'text-[#8795A2]'
                  }`}
                >
                  {lastTurn.matchedSource}
                </span>
                {lastRotationNotice && (
                  <span
                    data-testid="voice-rotation-notice"
                    className="font-mono text-[9.5px] px-1.5 py-0.5 rounded border border-[#D2A052]/55 bg-[#D2A052]/12 text-[#E4BA75] truncate"
                  >
                    {lastRotationNotice}
                  </span>
                )}
              </div>
              {lastTurn.suggestedAction && (
                <button
                  type="button"
                  onClick={() => executeAction(lastTurn.suggestedAction)}
                  className="px-2.5 py-1 rounded border border-[#B58A58]/70 bg-[#B58A58]/15 hover:bg-[#B58A58]/25 font-mono text-[11px] font-semibold text-[#F0F0ED] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>{lastTurn.suggestedAction.label}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Collapsible IndexedDB Recent Voice History (with 1-Tap Replay & Clear) */}
        <section
          data-testid="voice-recent-history-section"
          className="ai-drawer-cascade-item ai-drawer-stagger-2 rounded-lg border border-[#384550] bg-[#18222C] overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setIsHistoryOpen((prev) => !prev)}
              aria-expanded={isHistoryOpen}
              className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer group"
            >
              <History className="w-3.5 h-3.5 text-[#B8C1CA] shrink-0" />
              <span className="font-mono text-[11px] font-semibold text-[#F0F0ED] group-hover:text-[#B58A58] transition-colors whitespace-nowrap">
                {lang === 'EN' ? 'Recent History' : 'Nakaraang Tanong'}
              </span>
              <span className="font-mono text-[10px] text-[#8795A2] tabular-nums truncate">
                · {recentHistory.length} {lang === 'EN' ? 'saved' : 'naka-save'}
                {cacheStats.totalHits > 0
                  ? ` · ${cacheStats.totalHits}× ${lang === 'EN' ? 'hits' : 'reused'}`
                  : ''}
              </span>
              {isHistoryOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#8795A2] ml-auto shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8795A2] ml-auto shrink-0" />
              )}
            </button>

            {isHistoryOpen && recentHistory.length > 0 && (
              <button
                type="button"
                onClick={() => void clearHistory()}
                data-testid="voice-history-clear-btn"
                className="px-2 py-1 rounded border border-[#384550] bg-[#202B35] hover:border-[#CF6464]/60 hover:text-[#E59292] font-mono text-[10px] font-semibold text-[#AEB9C4] inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                <span>{lang === 'EN' ? 'Clear' : 'Burahin'}</span>
              </button>
            )}
          </div>

          {isHistoryOpen && (
            <div className="border-t border-[#384550] px-3 py-2 space-y-1.5 max-h-48 overflow-y-auto">
              {recentHistory.length === 0 ? (
                <p className="font-mono text-[10.5px] text-[#8795A2] py-1">
                  {lang === 'EN'
                    ? 'No cached diagnostic questions yet. Live bench readings stay real-time and bypass cache.'
                    : 'Wala pang naka-save na diagnostic question. Ang live bench readings ay laging real-time at hindi naka-cache.'}
                </p>
              ) : (
                recentHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 py-1.5 border-b border-[#303D48] last:border-b-0"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[11.5px] font-medium text-[#F0F0ED] truncate">
                        {item.query}
                      </div>
                      <div className="font-mono text-[10px] text-[#8795A2] tabular-nums truncate">
                        {item.lang} · {formatRelativeTime(item.lastAccessedAtMs)}
                        {item.hitCount > 0 ? ` · ${item.hitCount}×` : ''} · {item.matchedSource}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => replayHistoryEntry(item, true)}
                      className="px-2 py-1 rounded border border-[#6D9FC4]/55 bg-[#6D9FC4]/15 hover:bg-[#6D9FC4]/25 font-mono text-[10px] font-semibold text-[#96BEDD] inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                      title={lang === 'EN' ? 'Replay cached answer' : 'I-replay ang sagot mula cache'}
                    >
                      <Play className="w-2.5 h-2.5" />
                      <span>{lang === 'EN' ? 'Replay' : 'Ulitin'}</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* Academy Step Spec View (when Academy tab selected) */}
        {dockMode === 'ACADEMY' && (
          <div className="rounded-lg border border-[#384550] bg-[#18222C] p-3 space-y-2.5">
            <select
              value={activeModule.id}
              onChange={(e) => setSelectedModuleId(e.target.value)}
              className="w-full rounded border border-[#384550] bg-[#111820] px-2.5 py-1.5 font-mono text-[11px] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none"
              aria-label="Select Coaching Lab Module"
            >
              {ACADEMY_CURRICULUM_MODULES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.exerciseCode} — {m.titleTaglish}
                </option>
              ))}
            </select>

            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#96BEDD]">
              <span className="tabular-nums">
                Step {currentStep.stepNumber} / {activeModule.steps.length} ·{' '}
                {currentStep.dmmModeDisplay}
              </span>
              {currentStep.requiredPsuState === 'OFF' && (
                <span className="text-[#E59292] font-bold">COLD CHECK · PSU OFF</span>
              )}
            </div>

            <div className="text-xs font-semibold text-[#F0F0ED]">
              {currentStep.titleTaglish}
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums pt-1 border-t border-[#384550]">
              <div>
                <span className="text-[10px] text-[#E59292] block">Red (+)</span>
                <strong className="text-[#F0F0ED]">{currentStep.redProbeLabel}</strong>
              </div>
              <div>
                <span className="text-[10px] text-[#8795A2] block">Black (COM)</span>
                <strong className="text-[#F0F0ED]">{currentStep.blackProbeLabel}</strong>
              </div>
              <div>
                <span className="text-[10px] text-[#7BC4A3] block">Expected</span>
                <strong className="text-[#7BC4A3]">{currentStep.expectedReadingLabel}</strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => triggerQuickCommand('Ulitin nang mas simple')}
                className="px-2.5 py-1.5 rounded border border-[#D2A052]/55 bg-[#D2A052]/12 hover:bg-[#D2A052]/20 font-mono text-[10.5px] font-semibold text-[#E4BA75] inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{lang === 'EN' ? 'Simpler' : 'Mas Simple pa'}</span>
              </button>
              <button
                type="button"
                onClick={() => triggerQuickCommand('Tapos na next step')}
                className="px-2.5 py-1.5 rounded border border-[#4D9A78]/55 bg-[#4D9A78]/12 hover:bg-[#4D9A78]/20 font-mono text-[10.5px] font-semibold text-[#7BC4A3] inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowRight className="w-3 h-3" />
                <span>{lang === 'EN' ? 'Next Step' : 'Susunod na Step'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Safety / Educational Tip */}
        <div className="ai-drawer-cascade-item ai-drawer-stagger-2 flex items-start gap-2 px-1 text-[11.5px] text-[#AEB9C4] leading-relaxed">
          <HelpCircle className="w-3.5 h-3.5 text-[#B8C1CA] shrink-0 mt-0.5" />
          <span>{lastTurn?.whyTip || currentStep.whyWeTestTaglish}</span>
        </div>

        {/* Interactive Follow-Up & Quick-Ask Buttons */}
        <div className="ai-drawer-cascade-item ai-drawer-stagger-3 space-y-1.5">
          <div className="font-mono text-[10px] text-[#8795A2]">
            {lang === 'EN' ? 'Quick voice questions:' : 'Subukan itong itanong:'}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {quickChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => triggerQuickCommand(chip)}
                className="px-2.5 py-1 rounded border border-[#384550] bg-[#202B35] hover:border-[#B58A58] hover:text-[#F0F0ED] font-mono text-[10.5px] text-[#AEB9C4] cursor-pointer transition-colors"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Footer: Barge-In + Noisy-Shop Text Command Input */}
      <div className="ai-drawer-cascade-item ai-drawer-stagger-3 px-3.5 py-2.5 border-t border-[#384550] bg-[#18222C] space-y-2 shrink-0">
        <form onSubmit={handleManualSubmit} className="flex gap-1.5">
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder={
              lang === 'EN'
                ? 'Ask anything ("How to use 3D twin?", "Open Pinouts")...'
                : 'Magtanong ("Paano gamitin ang 3D twin?", "Anong meron doon?")...'
            }
            className="flex-1 rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!manualText.trim()}
            className="px-3 py-1.5 rounded-md border border-[#B58A58] bg-[#B58A58] hover:bg-[#C39866] disabled:opacity-45 font-mono text-[11px] font-semibold text-[#111820] inline-flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{lang === 'EN' ? 'Ask' : 'Tanong'}</span>
          </button>
          <button
            type="button"
            onClick={bargeInInterrupt}
            className="px-2.5 py-1.5 rounded-md border border-[#CF6464]/60 bg-[#CF6464]/15 hover:bg-[#CF6464]/25 font-mono text-[11px] font-semibold text-[#E59292] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title={lang === 'EN' ? 'Stop speaking and listen now' : 'Ihinto ang boses at makinig agad'}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>{lang === 'EN' ? 'Speak' : 'Magsalita'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
