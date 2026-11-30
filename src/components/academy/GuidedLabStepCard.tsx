/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Lock,
  PlayCircle,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { DiagnosticStepSpec, LabModule } from '../../data/academy/universityCurriculum';
import type { AcademyModuleProgressSnapshot } from '../../utils/academy/toleranceEvaluator';
import type { BilingualLang } from '../../types/aiAssistant';
import type { UniversityLabModule } from '../../data/universityLabCurriculum';
import { DEFAULT_ECU_PINS } from '../../utils/circuitSolver';
import {
  DEFAULT_INSTRUCTOR_TUTORIAL_SETTINGS,
  isStepTutorialEligibleTier,
} from '../../utils/stepTutorialBuilder';
import { StepTutorialVideoModal } from './StepTutorialVideoModal';

interface GuidedLabStepCardProps {
  module: LabModule;
  progress: AcademyModuleProgressSnapshot;
  lang: BilingualLang;
  studentConclusion: string;
  onChangeConclusion: (val: string) => void;
  onOpenVerifiedPdfModal: () => void;
}

export const GuidedLabStepCard: React.FC<GuidedLabStepCardProps> = ({
  module,
  progress,
  lang,
  studentConclusion,
  onChangeConclusion,
  onOpenVerifiedPdfModal,
}) => {
  const [activeTutorialStep, setActiveTutorialStep] = useState<DiagnosticStepSpec | null>(null);
  const tutorialEligible = isStepTutorialEligibleTier(module.level);
  const moduleForModal: UniversityLabModule = {
    ...module,
    tier: module.level,
  };

  return (
    <div
      data-testid="guided-lab-step-card"
      className="rounded-xl border border-[#384550] bg-[#18222C] p-4 space-y-3 text-[#F0F0ED]"
    >
      {/* Module Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303D48] pb-2.5">
        <div>
          <span className="font-mono text-[10px] font-bold text-[#B58A58] uppercase">
            {module.exerciseCode} · {module.targetUnit}
          </span>
          <h3 className="font-hud text-sm font-bold text-[#F0F0ED]">{module.titleTaglish}</h3>
        </div>
        <span className="px-2 py-0.5 rounded border border-[#384550] bg-[#202B35] font-mono text-[11px] text-[#B8C1CA] tabular-nums">
          {progress.completedCount}/{progress.totalSteps}{' '}
          {lang === 'TL' ? 'Steps Verified' : 'Steps Verified'}
        </span>
      </div>

      {/* Live Read-Only Step Evaluations */}
      <div className="space-y-2.5">
        {module.steps.map((step) => {
          const ev = progress.stepResults.find((r) => r.stepId === step.id);
          const status = ev?.status || 'WAITING';

          return (
            <article
              key={step.id}
              data-step-status={status}
              className={`rounded-lg border p-3 space-y-2 ${
                status === 'SAFETY_BLOCKED'
                  ? 'border-[#CF6464]/65 bg-[#CF6464]/12'
                  : status === 'PASSED'
                    ? 'border-[#4D9A78]/55 bg-[#4D9A78]/12'
                    : status === 'FAILED'
                      ? 'border-[#D2A052]/55 bg-[#D2A052]/12'
                      : 'border-[#384550] bg-[#202B35]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-hud text-xs font-bold text-[#F0F0ED]">
                  Step {step.stepNumber}: {step.titleTaglish}
                </span>

                {status === 'PASSED' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#4D9A78]/15 border border-[#4D9A78]/55 font-mono text-[10px] font-bold text-[#7BC4A3]">
                    <CheckCircle2 className="w-3 h-3 text-[#4D9A78]" /> PASSED
                  </span>
                )}
                {status === 'FAILED' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#D2A052]/15 border border-[#D2A052]/55 font-mono text-[10px] font-bold text-[#E4BA75]">
                    <XCircle className="w-3 h-3 text-[#D2A052]" /> FAILED
                  </span>
                )}
                {status === 'SAFETY_BLOCKED' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#CF6464]/20 border border-[#CF6464]/65 font-mono text-[10px] font-bold text-[#E59292]">
                    <ShieldAlert className="w-3 h-3 text-[#CF6464]" /> SAFETY BLOCKED
                  </span>
                )}
                {status === 'WAITING' && (
                  <span className="px-2 py-0.5 rounded bg-[#18222C] border border-[#384550] font-mono text-[10px] text-[#8795A2]">
                    WAITING
                  </span>
                )}
              </div>

              <p className="text-xs text-[#AEB9C4] leading-relaxed">{step.instructionTaglish}</p>

              {ev?.safetyBlocked && (
                <div className="rounded border border-[#CF6464]/60 bg-[#CF6464]/15 p-2 flex items-start gap-2 text-[11px] text-[#E59292] font-semibold">
                  <AlertTriangle className="w-4 h-4 text-[#CF6464] shrink-0 mt-0.5" />
                  <span>{lang === 'TL' ? ev.safetyWarningTaglish : ev.safetyWarningEnglish}</span>
                </div>
              )}

              {/* Anti-Cheating Read-Only Live Telemetry Values */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded border border-[#384550] bg-[#111820] px-2.5 py-1.5">
                  <span className="text-[9.5px] uppercase text-[#8795A2] block">
                    Expected Tolerance
                  </span>
                  <strong className="text-[#96BEDD]">
                    {ev?.expectedToleranceDisplay || `${step.expectedReadingLabel} (${step.toleranceLabel})`}
                  </strong>
                </div>
                <div className="rounded border border-[#384550] bg-[#111820] px-2.5 py-1.5">
                  <span className="text-[9.5px] uppercase text-[#8795A2] flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5 text-[#B58A58]" />
                    Auto-Populated MNA Reading (Read-Only)
                  </span>
                  <strong className="text-[#E4BA75] tabular-nums">
                    {ev?.readOnlyMeasuredDisplay || '---'}
                  </strong>
                </div>
              </div>

              {tutorialEligible && (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    data-testid={`guided-watch-tutorial-${step.id}`}
                    onClick={() => setActiveTutorialStep(step)}
                    className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md border border-[#B58A58]/60 bg-[#263440] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#F0F0ED] hover:bg-[#303D48] hover:border-[#B58A58] cursor-pointer transition-colors"
                  >
                    <PlayCircle className="h-3.5 w-3.5 text-[#B58A58]" aria-hidden="true" />
                    <span>Watch Step Tutorial</span>
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Student Conclusion (Unlocks strictly once all measurement steps execute) */}
      <div className="pt-2 border-t border-[#303D48] space-y-2">
        <div className="flex items-center justify-between">
          <label
            htmlFor="academy-student-conclusion"
            className="font-mono text-[11px] font-semibold text-[#AEB9C4]"
          >
            {lang === 'TL' ? 'Student Diagnostic Conclusion' : 'Student Diagnostic Conclusion'}
          </label>
          {!progress.conclusionUnlocked && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#E4BA75]">
              <Lock className="w-3 h-3 text-[#D2A052]" />
              {lang === 'TL'
                ? 'Tapusin muna ang lahat ng steps'
                : 'Complete all measurement steps to unlock'}
            </span>
          )}
        </div>

        <textarea
          id="academy-student-conclusion"
          value={studentConclusion}
          onChange={(e) => onChangeConclusion(e.target.value)}
          disabled={!progress.conclusionUnlocked}
          rows={3}
          placeholder={
            progress.conclusionUnlocked
              ? lang === 'TL'
                ? 'Isulat ang iyong konklusyon batay sa MNA readings at fault isolation...'
                : 'Summarize your diagnostic finding based on verified MNA readings...'
              : lang === 'TL'
                ? 'Naka-lock hanggang makumpleto ang lahat ng bench measurements.'
                : 'Locked until all bench measurement steps are verified.'
          }
          className="w-full rounded-md border border-[#384550] bg-[#111820] px-3 py-2 text-xs text-[#F0F0ED] placeholder-[#8795A2] disabled:opacity-50 focus:border-[#B58A58] focus:outline-none"
        />

        <button
          type="button"
          disabled={!progress.conclusionUnlocked}
          onClick={onOpenVerifiedPdfModal}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#4D9A78]/60 bg-[#4D9A78]/18 hover:bg-[#4D9A78]/28 disabled:opacity-45 text-[#7BC4A3] font-mono text-xs font-semibold cursor-pointer"
        >
          <FileCheck2 className="w-4 h-4 text-[#4D9A78]" />
          <span>
            {lang === 'TL'
              ? 'Export Tamper-Proof SHA-256 Exam PDF'
              : 'Export Tamper-Proof SHA-256 Exam PDF'}
          </span>
        </button>
      </div>

      {activeTutorialStep && (
        <StepTutorialVideoModal
          isOpen={Boolean(activeTutorialStep)}
          onClose={() => setActiveTutorialStep(null)}
          module={moduleForModal}
          step={activeTutorialStep}
          ecuPins={DEFAULT_ECU_PINS}
          settings={{
            ...DEFAULT_INSTRUCTOR_TUTORIAL_SETTINGS,
            narrationStyle: lang === 'TL' ? 'TAGLISH_COACH' : 'INSTRUCTOR_DETAILED',
          }}
        />
      )}
    </div>
  );
};
