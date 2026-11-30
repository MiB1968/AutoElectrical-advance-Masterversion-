/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  FileCheck2,
  Film,
  GraduationCap,
  Lock,
  PlayCircle,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  evaluateUniversityLabModule,
  getUniversityTierMeta,
  type CapturedLabStepEvidence,
  type LabGuidanceStep,
  type LabStepLiveEvaluation,
  type LiveBenchEvaluationInput,
  type UniversityLabModule,
} from '../data/universityLabCurriculum';
import type { EcuPin } from '../types/ecu';
import { DEFAULT_ECU_PINS } from '../utils/circuitSolver';
import {
  DEFAULT_INSTRUCTOR_TUTORIAL_SETTINGS,
  isStepTutorialEligibleTier,
  type InstructorTutorialSettings,
  type TutorialDurationSec,
  type TutorialNarrationStyle,
} from '../utils/stepTutorialBuilder';
import {
  batchPregenerateModuleTutorials,
  clearStepTutorialCacheForModule,
  listCachedKeysForModule,
  subscribeStepTutorialCache,
  type CachedStepTutorialEntry,
} from '../services/stepTutorialCacheService';
import { StepTutorialVideoModal } from './academy/StepTutorialVideoModal';

export interface UniversityLabGuidanceCardProps {
  module: UniversityLabModule;
  ecuPins?: readonly EcuPin[];
  liveBench: LiveBenchEvaluationInput;
  capturedByStepId: Record<string, CapturedLabStepEvidence>;
  onCaptureStep: (step: LabGuidanceStep, evaluation: LabStepLiveEvaluation) => void;
  onFocusProbePin: (pinId: string, label: string, openScope?: boolean) => void;
  onOpenVerifiedPdfExport: (tab?: 'EXPORT' | 'VERIFY') => void;
  onExitModule: () => void;
}

const NARRATION_STYLE_OPTIONS: ReadonlyArray<{
  value: TutorialNarrationStyle;
  label: string;
}> = [
  { value: 'TAGLISH_COACH', label: 'Taglish Coach' },
  { value: 'CONCISE_BENCH', label: 'Concise Bench' },
  { value: 'INSTRUCTOR_DETAILED', label: 'Instructor Detailed' },
];

const DURATION_OPTIONS: readonly TutorialDurationSec[] = [5, 6, 8];

export const UniversityLabGuidanceCard: React.FC<UniversityLabGuidanceCardProps> = ({
  module,
  ecuPins = DEFAULT_ECU_PINS,
  liveBench,
  capturedByStepId,
  onCaptureStep,
  onFocusProbePin,
  onOpenVerifiedPdfExport,
  onExitModule,
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [showInstructorPanel, setShowInstructorPanel] = useState(false);
  const [tutorialSettings, setTutorialSettings] = useState<InstructorTutorialSettings>(
    DEFAULT_INSTRUCTOR_TUTORIAL_SETTINGS
  );
  const [activeTutorialStep, setActiveTutorialStep] = useState<LabGuidanceStep | null>(null);
  const [cachedByStepId, setCachedByStepId] = useState<Record<string, CachedStepTutorialEntry>>(
    {}
  );
  const [batchProgress, setBatchProgress] = useState<{
    running: boolean;
    completed: number;
    total: number;
  }>({ running: false, completed: 0, total: 0 });
  const batchAbortRef = useRef<AbortController | null>(null);

  const tutorialEligible = isStepTutorialEligibleTier(module.tier);

  const refreshCachedMap = useCallback(async () => {
    if (!tutorialEligible) {
      setCachedByStepId({});
      return;
    }
    const map = await listCachedKeysForModule(
      module.id,
      tutorialSettings.narrationStyle,
      tutorialSettings.durationSec
    );
    setCachedByStepId(map);
  }, [
    tutorialEligible,
    module.id,
    tutorialSettings.narrationStyle,
    tutorialSettings.durationSec,
  ]);

  useEffect(() => {
    void refreshCachedMap();
    const unsub = subscribeStepTutorialCache(() => {
      void refreshCachedMap();
    });
    return () => {
      unsub();
    };
  }, [refreshCachedMap]);

  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
    };
  }, []);

  const handleBatchPregenerate = async () => {
    if (!tutorialEligible || batchProgress.running) return;
    batchAbortRef.current?.abort();
    const ctrl = new AbortController();
    batchAbortRef.current = ctrl;
    setBatchProgress({ running: true, completed: 0, total: module.steps.length });

    try {
      await batchPregenerateModuleTutorials({
        module,
        ecuPins,
        narrationStyle: tutorialSettings.narrationStyle,
        durationSec: tutorialSettings.durationSec,
        signal: ctrl.signal,
        onProgress: (completed, total) => {
          setBatchProgress({ running: true, completed, total });
        },
      });
    } finally {
      setBatchProgress((prev) => ({ ...prev, running: false }));
      void refreshCachedMap();
    }
  };

  const tierMeta = useMemo(() => getUniversityTierMeta(module.tier), [module.tier]);
  const evaluations = useMemo(
    () => evaluateUniversityLabModule(module, liveBench),
    [module, liveBench]
  );

  const capturedCount = useMemo(
    () => module.steps.filter((s) => Boolean(capturedByStepId[s.id])).length,
    [module.steps, capturedByStepId]
  );

  const cachedTutorialCount = useMemo(
    () => module.steps.filter((s) => Boolean(cachedByStepId[s.id])).length,
    [module.steps, cachedByStepId]
  );

  const tierAccentClass =
    tierMeta.accentTone === 'emerald'
      ? 'text-[#7BC4A3]'
      : tierMeta.accentTone === 'amber'
        ? 'text-[#E4BA75]'
        : 'text-[#E59292]';

  return (
    <section
      aria-label="University Lab Step-by-Step Guidance Card"
      className="shrink-0 rounded-lg border border-[#384550] bg-[#111820] text-[#F0F0ED]"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#384550] bg-[#18222C] px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#AEB9C4]">
            <GraduationCap className={`h-3.5 w-3.5 shrink-0 ${tierAccentClass}`} aria-hidden="true" />
            <span className={`font-semibold ${tierAccentClass}`}>{tierMeta.titleTaglish}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-[#F0F0ED]">{module.exerciseCode}</span>
            {module.dtcCodes.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[#E4BA75]">DTC {module.dtcCodes.join(', ')}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[#B58A58]">
              {capturedCount}/{module.steps.length} Steps Captured
            </span>
          </div>
          <h3 className="mt-0.5 truncate text-sm font-semibold text-[#F0F0ED]">
            {module.titleTaglish}
          </h3>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {tutorialEligible && (
            <button
              type="button"
              data-testid="instructor-tutorial-panel-toggle"
              aria-expanded={showInstructorPanel}
              onClick={() => {
                setIsCollapsed(false);
                setShowInstructorPanel((prev) => !prev);
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                showInstructorPanel
                  ? 'border-[#B58A58] bg-[#263440] text-[#B58A58]'
                  : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:border-[#B8C1CA] hover:text-[#F0F0ED]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Tutorial Controls</span>
              <span className="rounded bg-[#111820] px-1.5 py-0.5 text-[10px] text-[#8795A2] tabular-nums">
                {cachedTutorialCount}/{module.steps.length}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenVerifiedPdfExport('EXPORT')}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#B58A58] bg-[#B58A58] hover:bg-[#C39866] px-3 py-1.5 font-mono text-[11px] font-bold text-[#111820] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Export Verified Lab PDF</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenVerifiedPdfExport('VERIFY')}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] hover:bg-[#263440] px-2.5 py-1.5 font-mono text-[11px] text-[#B8C1CA] hover:text-[#F0F0ED] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Offline Verifier</span>
          </button>
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? 'Palawakin ang lab guidance' : 'Itupi ang lab guidance'}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#384550] bg-[#202B35] hover:bg-[#263440] px-2.5 py-1.5 font-mono text-[11px] text-[#AEB9C4] hover:text-[#F0F0ED] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {isCollapsed ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show Steps</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hide</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onExitModule}
            aria-label="Isara ang University Lab module"
            className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer transition-colors"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Collapsible Step-by-Step Interactive Guidance Body */}
      {!isCollapsed && (
        <div className="max-h-[320px] overflow-y-auto p-3.5 space-y-2.5">
          {/* Collapsible Instructor Customization & Batch Pre-Generation Panel (Level 1 & Level 2) */}
          {tutorialEligible && showInstructorPanel && (
            <div
              data-testid="instructor-tutorial-panel"
              className="rounded-lg border border-[#B58A58]/45 bg-[#18222C] p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303D48] pb-2">
                <div className="flex items-center gap-2 font-mono text-[11px] font-bold text-[#B58A58]">
                  <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Instructor Step Video &amp; Schematic Customization</span>
                </div>
                <span className="font-mono text-[10.5px] text-[#AEB9C4] tabular-nums">
                  Step Cache: {cachedTutorialCount}/{module.steps.length} Ready
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                {/* Narration Style */}
                <label className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#8795A2]">
                    Narration Style
                  </span>
                  <select
                    aria-label="Narration style"
                    value={tutorialSettings.narrationStyle}
                    onChange={(e) =>
                      setTutorialSettings((prev) => ({
                        ...prev,
                        narrationStyle: e.target.value as TutorialNarrationStyle,
                      }))
                    }
                    className="w-full rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 font-mono text-[11px] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none"
                  >
                    {NARRATION_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Clip Duration (5s / 6s / 8s) */}
                <div className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#8795A2]">
                    Clip Duration (16:9)
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {DURATION_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() =>
                          setTutorialSettings((prev) => ({ ...prev, durationSec: sec }))
                        }
                        className={`min-h-[30px] rounded-md border font-mono text-[11px] tabular-nums cursor-pointer transition-colors ${
                          tutorialSettings.durationSec === sec
                            ? 'border-[#B58A58] bg-[#263440] text-[#B58A58] font-bold'
                            : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                {/* Voice Default & Batch Actions */}
                <div className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#8795A2]">
                    Voice &amp; Cache Actions
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setTutorialSettings((prev) => ({
                          ...prev,
                          voiceGuidanceEnabled: !prev.voiceGuidanceEnabled,
                        }))
                      }
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2 font-mono text-[11px] cursor-pointer transition-colors ${
                        tutorialSettings.voiceGuidanceEnabled
                          ? 'border-[#4D9A78]/60 bg-[#4D9A78]/15 text-[#7BC4A3]'
                          : 'border-[#384550] bg-[#202B35] text-[#8795A2]'
                      }`}
                    >
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                      <span>Voice {tutorialSettings.voiceGuidanceEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="batch-pregenerate-tutorials-btn"
                      onClick={() => {
                        if (batchProgress.running) {
                          batchAbortRef.current?.abort();
                        } else {
                          void handleBatchPregenerate();
                        }
                      }}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#B58A58]/60 bg-[#202B35] px-2.5 font-mono text-[11px] font-semibold text-[#F0F0ED] hover:bg-[#263440] cursor-pointer transition-colors"
                    >
                      <Sparkles className="h-3 w-3 text-[#B58A58]" aria-hidden="true" />
                      <span>
                        {batchProgress.running
                          ? `Cancel (${batchProgress.completed}/${batchProgress.total})`
                          : 'Batch Pre-Generate'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void clearStepTutorialCacheForModule(module.id)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#384550] bg-[#202B35] px-2 font-mono text-[11px] text-[#AEB9C4] hover:border-[#CF6464]/60 hover:text-[#E59292] cursor-pointer transition-colors"
                      title="Clear cached tutorials for this module"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Target Unit & Taglish Objective */}
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-[#AEB9C4]">
            <div>
              <span className="font-semibold text-[#F0F0ED]">Target Unit:</span> {module.targetUnit}
              <span className="mx-2" aria-hidden="true">·</span>
              <span className="font-semibold text-[#F0F0ED]">Layunin:</span> {module.objectiveTaglish}
            </div>
            <span className="font-mono text-[10.5px] text-[#8795A2]">
              Simulated Bench MNA Auto-Grade
            </span>
          </div>

          {/* Interactive Step Rows */}
          <div className="grid grid-cols-1 gap-2 xl:grid-cols-3">
            {module.steps.map((step, idx) => {
              const evalResult = evaluations[idx];
              const captured = capturedByStepId[step.id];
              const cachedTutorial = cachedByStepId[step.id];

              const statusVisual =
                evalResult.status === 'PASSED'
                  ? {
                      text: 'PASSED',
                      color: 'text-[#7BC4A3]',
                      border: 'border-[#4D9A78]/55 bg-[#4D9A78]/12',
                      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#4D9A78]" aria-hidden="true" />,
                    }
                  : evalResult.status === 'FAULT_CONFIRMED'
                    ? {
                        text: 'FAULT CONFIRMED',
                        color: 'text-[#E4BA75]',
                        border: 'border-[#D2A052]/55 bg-[#D2A052]/10',
                        icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D2A052]" aria-hidden="true" />,
                      }
                    : evalResult.status === 'OUT_OF_RANGE'
                      ? {
                          text: 'OUT OF TOLERANCE',
                          color: 'text-[#E59292]',
                          border: 'border-[#CF6464]/60 bg-[#CF6464]/12',
                          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#CF6464]" aria-hidden="true" />,
                        }
                      : {
                          text: 'WAITING SETUP',
                          color: 'text-[#AEB9C4]',
                          border: 'border-[#384550] bg-[#18222C]',
                          icon: <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#8795A2]" aria-hidden="true" />,
                        };

              const canCapture =
                evalResult.setupReady &&
                !evalResult.hasDmmWarning &&
                (evalResult.status === 'PASSED' ||
                  evalResult.status === 'FAULT_CONFIRMED' ||
                  evalResult.status === 'OUT_OF_RANGE');

              return (
                <div
                  key={step.id}
                  className={`flex flex-col justify-between gap-2 rounded-lg border p-3 ${statusVisual.border}`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-mono text-[11.5px] font-bold text-[#F0F0ED] leading-snug">
                        {step.titleTaglish}
                      </h4>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] font-bold whitespace-nowrap ${statusVisual.color}`}
                      >
                        {statusVisual.icon}
                        <span>{statusVisual.text}</span>
                      </span>
                    </div>

                    <p className="text-[11.5px] leading-relaxed text-[#AEB9C4]">
                      {step.instructionTaglish}
                    </p>

                    {/* Clean Unboxed Technical Metadata */}
                    <div className="space-y-0.5 border-t border-[#303D48] pt-1.5 font-mono text-[10.5px] text-[#AEB9C4] tabular-nums">
                      <div>
                        <span className="text-[#8795A2]">DMM:</span> {step.dmmModeDisplay}
                        <span className="mx-1.5 text-[#4A5A67]" aria-hidden="true">·</span>
                        <span className="text-[#8795A2]">PSU:</span>{' '}
                        <span className={evalResult.psuOk ? 'text-[#7BC4A3]' : 'text-[#E4BA75]'}>
                          {step.requiredPsuState} {evalResult.psuOk ? 'OK' : 'Check'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#8795A2]">Probes:</span> Red (+) {step.redProbeLabel} → Black (-) {step.blackProbeLabel}
                      </div>
                      <div>
                        <span className="text-[#8795A2]">Criteria:</span> {step.expectedReadingLabel}
                        <span className="mx-1.5 text-[#4A5A67]" aria-hidden="true">·</span>
                        <span className="text-[#8795A2]">{step.toleranceLabel}</span>
                      </div>
                    </div>

                    {/* Live MNA Reading + Feedback */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 font-mono tabular-nums">
                      <span className="text-[10.5px] text-[#8795A2]">Live DMM:</span>
                      <span className={`text-xs font-bold ${statusVisual.color}`}>
                        {evalResult.setupReady
                          ? `${evalResult.liveDisplay} ${evalResult.liveUnit}`
                          : 'I-setup ang probes/DMM'}
                      </span>
                    </div>

                    <p className="text-[11px] leading-snug text-[#AEB9C4]">
                      {evalResult.feedbackTaglish}
                    </p>
                  </div>

                  {/* Step Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#303D48] pt-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onFocusProbePin(step.focusPinId, step.focusPinLabel, false)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#384550] bg-[#202B35] hover:bg-[#263440] px-2 py-1 font-mono text-[10.5px] text-[#B8C1CA] hover:text-[#F0F0ED] whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Focus {step.focusPinLabel}</span>
                      </button>

                      {tutorialEligible && (
                        <button
                          type="button"
                          data-testid={`watch-step-tutorial-${step.id}`}
                          onClick={() => setActiveTutorialStep(step)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#B58A58]/60 bg-[#202B35] px-2 py-1 font-mono text-[10.5px] font-semibold text-[#F0F0ED] hover:bg-[#263440] hover:border-[#B58A58] whitespace-nowrap cursor-pointer transition-colors"
                        >
                          <PlayCircle className="h-3 w-3 shrink-0 text-[#B58A58]" aria-hidden="true" />
                          <span>Watch Step Tutorial</span>
                          {cachedTutorial && (
                            <span
                              title="Cached locally"
                              className="rounded bg-[#111820] px-1 py-0.2 text-[9px] text-[#7BC4A3]"
                            >
                              {cachedTutorial.mode === 'AI_VIDEO' ? 'HD' : 'SIM'}
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!canCapture}
                      onClick={() => onCaptureStep(step, evalResult)}
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-[10.5px] font-bold whitespace-nowrap transition-colors ${
                        captured
                          ? 'border-[#4D9A78]/60 bg-[#4D9A78]/15 text-[#7BC4A3] cursor-pointer hover:bg-[#4D9A78]/25'
                          : canCapture
                            ? 'border-[#B58A58] bg-[#B58A58] text-[#111820] cursor-pointer hover:bg-[#C39866]'
                            : 'border-[#384550] bg-[#18222C] text-[#8795A2] cursor-not-allowed opacity-60'
                      }`}
                    >
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {captured
                          ? `Locked (${captured.measuredDisplay} ${captured.measuredUnit})`
                          : 'Capture Reading'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTutorialStep && (
        <StepTutorialVideoModal
          isOpen={Boolean(activeTutorialStep)}
          onClose={() => setActiveTutorialStep(null)}
          module={module}
          step={activeTutorialStep}
          ecuPins={ecuPins}
          settings={tutorialSettings}
          onFocusProbePin={onFocusProbePin}
        />
      )}
    </section>
  );
};

