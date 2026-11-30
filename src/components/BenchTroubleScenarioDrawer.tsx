/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BatteryWarning,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Database,
  Gauge,
  GraduationCap,
  Power,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import {
  BENCH_TROUBLE_SCENARIOS,
  PH_BENCH_TROUBLE_SCENARIOS,
  type BenchPulseChannelStatus,
  type BenchSignalPulseEvaluation,
  type BenchTroubleScenario,
  type PhBenchTroubleScenario,
  type TroubleScenarioCategory,
} from '../simulation/faults/benchTroubleScenarios';
import {
  PH_BATCH1_DOMAIN_DEFINITIONS,
  PH_BATCH2_DOMAIN_DEFINITIONS,
  PH_BATCH3_DOMAIN_DEFINITIONS,
  PH_BATCH4_DOMAIN_DEFINITIONS,
  type PhBatchFilter,
  type PhDomainNumber,
} from '../data/phTroubleScenarios520';
import {
  UNIVERSITY_LAB_MODULES,
  UNIVERSITY_TIER_META,
  type UniversityDifficultyTier,
  type UniversityLabModule,
} from '../data/universityLabCurriculum';
import { LabDrawerIcon } from './icons/LabDrawerIcons';

export interface BenchTroubleScenarioDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  evaluation: BenchSignalPulseEvaluation;
  activeScenarioId: string | null;
  activeFaultCount: number;
  cutWireCount: number;
  selectedPinId: string | null;
  preBenchGateLocked?: boolean;
  preBenchGateBypassed?: boolean;
  canEnergizePhysicalBench?: boolean;
  onBypassPreBenchGate?: () => void;
  onApplyScenario: (scenario: BenchTroubleScenario) => void;
  onStartUniversityModule?: (module: UniversityLabModule) => void;
  onOpenUniversityPdfModal?: (tab?: 'EXPORT' | 'VERIFY') => void;
  activeUniversityModuleId?: string | null;
  onClearAllTroubles: () => void;
  onFocusProbePin: (pinId: string, label: string, openScope?: boolean) => void;
  onSetTestRpmMode?: (mode: 'CRANK_250' | 'IDLE_850' | 'STOP') => void;
}

type CategoryFilter = 'ALL' | TroubleScenarioCategory;

const CATEGORY_TABS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'POWER_IGNITION', label: 'Battery / IG' },
  { id: 'NO_PULSE_SENSOR', label: 'No Pulse / CKP' },
  { id: 'ACTUATOR_BUS', label: 'INJ / IGN / CAN' },
  { id: 'GROUND_WIRING', label: 'Grounds' },
];

type CatalogScope = 'CORE' | 'PH_520' | 'UNIVERSITY_LAB';
const PH_PAGE_SIZE = 20;

export const BenchTroubleScenarioDrawer: React.FC<BenchTroubleScenarioDrawerProps> = ({
  isOpen,
  onClose,
  evaluation,
  activeScenarioId,
  activeFaultCount,
  cutWireCount,
  selectedPinId,
  preBenchGateLocked,
  preBenchGateBypassed,
  canEnergizePhysicalBench = true,
  onBypassPreBenchGate,
  onApplyScenario,
  onStartUniversityModule,
  onOpenUniversityPdfModal,
  activeUniversityModuleId,
  onClearAllTroubles,
  onFocusProbePin,
  onSetTestRpmMode,
}) => {
  const [catalogScope, setCatalogScope] = useState<CatalogScope>('UNIVERSITY_LAB');
  const [universityTierFilter, setUniversityTierFilter] = useState<UniversityDifficultyTier | 'ALL'>('ALL');
  const [batchFilter, setBatchFilter] = useState<PhBatchFilter>('ALL');
  const [domainFilter, setDomainFilter] = useState<PhDomainNumber | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [phPage, setPhPage] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    setPhPage(0);
  }, [catalogScope, batchFilter, domainFilter, categoryFilter, searchQuery]);

  // If user types a PH-xxx or PH-xxxx code, auto-surface PH catalog results cleanly across all batches
  const isQueryPhExplicit = /^ph-\d/i.test(searchQuery.trim());
  const effectiveScope: CatalogScope = isQueryPhExplicit ? 'PH_520' : catalogScope;

  const filteredScenarios = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const sourceList: ReadonlyArray<BenchTroubleScenario> =
      effectiveScope === 'CORE' ? BENCH_TROUBLE_SCENARIOS : PH_BENCH_TROUBLE_SCENARIOS;

    return sourceList.filter((s) => {
      if (effectiveScope === 'PH_520') {
        const ph = s as PhBenchTroubleScenario;
        if (!isQueryPhExplicit && batchFilter === 'BATCH_1' && ph.batch !== 1) return false;
        if (!isQueryPhExplicit && batchFilter === 'BATCH_2' && ph.batch !== 2) return false;
        if (!isQueryPhExplicit && batchFilter === 'BATCH_3' && ph.batch !== 3) return false;
        if (!isQueryPhExplicit && batchFilter === 'BATCH_4' && ph.batch !== 4) return false;
        if (domainFilter !== 'ALL' && ph.domainNumber !== domainFilter) return false;
      }
      if (categoryFilter !== 'ALL' && s.category !== categoryFilter) {
        return false;
      }
      if (tokens.length === 0) return true;
      const ph = s as Partial<PhBenchTroubleScenario>;
      const haystack = [
        s.title,
        s.subtitle,
        s.symptomTag,
        s.expectedProbeOutcome,
        s.diagnosticHint,
        s.focusPinLabel,
        ph.phId ?? '',
        ph.domainName ?? '',
        ph.phContext ?? '',
        ...s.relatedDtcs,
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [effectiveScope, isQueryPhExplicit, batchFilter, domainFilter, categoryFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredScenarios.length / PH_PAGE_SIZE));
  const safePage = Math.min(phPage, totalPages - 1);
  const filteredUniversityModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    return UNIVERSITY_LAB_MODULES.filter((m) => {
      if (universityTierFilter !== 'ALL' && m.tier !== universityTierFilter) return false;
      if (tokens.length === 0) return true;
      const haystack = [
        m.exerciseCode,
        m.titleTaglish,
        m.subtitleTaglish,
        m.objectiveTaglish,
        m.targetUnit,
        ...m.dtcCodes,
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [universityTierFilter, searchQuery]);

  const visibleScenarios = useMemo(() => {
    if (effectiveScope === 'CORE') return filteredScenarios;
    const start = safePage * PH_PAGE_SIZE;
    return filteredScenarios.slice(start, start + PH_PAGE_SIZE);
  }, [effectiveScope, filteredScenarios, safePage]);

  if (!isOpen) return null;

  const channels: BenchPulseChannelStatus[] = [
    evaluation.injectorPulse,
    evaluation.ignitionPulse,
    evaluation.canSignal,
    evaluation.vrefRail,
  ];

  const isHealthy = evaluation.headlineStatus === 'ALL_SIGNALS_ACTIVE';
  const showGateUnlockHint =
    !evaluation.isPsuOn &&
    Boolean(preBenchGateLocked) &&
    !preBenchGateBypassed &&
    canEnergizePhysicalBench &&
    Boolean(onBypassPreBenchGate);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="bench-trouble-drawer-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[468px] flex-col border-l border-[#384550] bg-[#111820] text-[#F0F0ED] shadow-2xl"
      >
        {/* Drawer Header */}
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-[#384550] bg-[#18222C] px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <LabDrawerIcon name="trouble-drawer" size={24} className="h-5 w-5 shrink-0" />
              <h2
                id="bench-trouble-drawer-title"
                className="truncate font-mono text-xs font-bold uppercase tracking-wider text-[#F0F0ED] sm:text-sm"
              >
                Trouble Scenario Emulator
              </h2>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-[#AEB9C4]">
              Emulate no-start, lost KL30 battery / KL15 ignition, CKP loss, and open/short faults inside live MNA simulation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trouble scenario drawer"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:bg-[#263440] hover:text-[#F0F0ED] cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
          {/* Live Supply & Pulse Probe Status Card */}
          <section
            aria-label="Live supply and pulse probe indicator"
            className={`rounded-lg border p-3 ${
              isHealthy
                ? 'border-[#4D9A78]/55 bg-[#4D9A78]/10'
                : 'border-[#CF6464]/60 bg-[#CF6464]/12'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <LabDrawerIcon
                  name={isHealthy ? 'status-ok' : 'status-fault'}
                  size={24}
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                        isHealthy
                          ? 'border-[#4D9A78]/55 bg-[#4D9A78]/15 text-[#7BC4A3]'
                          : 'border-[#CF6464]/60 bg-[#CF6464]/15 text-[#E59292]'
                      }`}
                    >
                      {isHealthy ? 'PULSES & SIGNALS ACTIVE' : 'NO PULSE / NO SIGNAL'}
                    </span>
                    <span className="font-mono text-[9.5px] uppercase tracking-wide text-[#8795A2]">
                      SIMULATED MNA TELEMETRY
                    </span>
                  </div>
                  <h3
                    className={`mt-1.5 font-mono text-xs font-bold leading-snug ${
                      isHealthy ? 'text-[#7BC4A3]' : 'text-[#E59292]'
                    }`}
                  >
                    {evaluation.headlineTitle}
                  </h3>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#AEB9C4]">
                    {evaluation.headlineDetail}
                  </p>
                </div>
              </div>
            </div>

            {showGateUnlockHint && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[#D2A052]/55 bg-[#D2A052]/12 px-2.5 py-2 text-[11px]">
                <span className="text-[#E4BA75]">
                  Pre-Bench Safety Gate is holding PSU OFF.
                </span>
                <button
                  type="button"
                  onClick={onBypassPreBenchGate}
                  className="border border-[#B58A58] bg-[#B58A58] hover:bg-[#C39866] text-[#111820] rounded-[2px] px-2.5 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors"
                >
                  <Power className="mr-1 inline h-3 w-3" aria-hidden="true" />
                  Unlock PSU Output
                </button>
              </div>
            )}

            {/* Key Supply & Crank Telemetry Grid */}
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4 font-mono text-[10.5px]">
              <div
                className={`rounded-[2px] border px-2 py-1.5 ${
                  evaluation.isBatteryKl30Ok
                    ? 'border-[#4D9A78]/45 bg-[#18222C]'
                    : 'border-[#CF6464]/60 bg-[#CF6464]/15'
                }`}
              >
                <div className="text-[9.5px] uppercase text-[#8795A2]">KL30 Pin 3</div>
                <div
                  className={`font-bold ${
                    evaluation.isBatteryKl30Ok ? 'text-[#7BC4A3]' : 'text-[#E59292]'
                  }`}
                >
                  {evaluation.kl30Volts.toFixed(2)}V
                </div>
              </div>
              <div
                className={`rounded-[2px] border px-2 py-1.5 ${
                  evaluation.isIgnitionKl15Ok
                    ? 'border-[#4D9A78]/45 bg-[#18222C]'
                    : 'border-[#CF6464]/60 bg-[#CF6464]/15'
                }`}
              >
                <div className="text-[9.5px] uppercase text-[#8795A2]">KL15 Pin 4</div>
                <div
                  className={`font-bold ${
                    evaluation.isIgnitionKl15Ok ? 'text-[#7BC4A3]' : 'text-[#E59292]'
                  }`}
                >
                  {evaluation.kl15Volts.toFixed(2)}V
                </div>
              </div>
              <div
                className={`rounded-[2px] border px-2 py-1.5 ${
                  evaluation.isVrefOk
                    ? 'border-[#4D9A78]/45 bg-[#18222C]'
                    : 'border-[#CF6464]/60 bg-[#CF6464]/15'
                }`}
              >
                <div className="text-[9.5px] uppercase text-[#8795A2]">VREF Pin 5</div>
                <div
                  className={`font-bold ${
                    evaluation.isVrefOk ? 'text-[#7BC4A3]' : 'text-[#E59292]'
                  }`}
                >
                  {evaluation.vrefVolts.toFixed(2)}V
                </div>
              </div>
              <div
                className={`rounded-[2px] border px-2 py-1.5 ${
                  evaluation.isCkpOk
                    ? 'border-[#6D9FC4]/50 bg-[#18222C]'
                    : 'border-[#CF6464]/60 bg-[#CF6464]/15'
                }`}
              >
                <div className="text-[9.5px] uppercase text-[#8795A2]">CKP / RPM</div>
                <div
                  className={`font-bold ${
                    evaluation.isCkpOk ? 'text-[#96BEDD]' : 'text-[#E59292]'
                  }`}
                >
                  {evaluation.isCkpOk
                    ? evaluation.isEngineTesting
                      ? `${evaluation.testRpm} RPM`
                      : '850 Bench'
                    : 'LOST'}
                </div>
              </div>
            </div>

            {/* Crank / Idle Test Controls */}
            {onSetTestRpmMode && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                <span className="inline-flex items-center gap-1 text-[#8795A2] mr-1">
                  <Gauge className="h-3 w-3 text-[#B8C1CA]" aria-hidden="true" />
                  Engine Test:
                </span>
                <button
                  type="button"
                  onClick={() => onSetTestRpmMode('CRANK_250')}
                  className={`border rounded-[2px] px-2 py-1 cursor-pointer transition-colors ${
                    evaluation.isEngineTesting && evaluation.testRpm <= 350
                      ? 'border-[#B58A58] bg-[#263440] text-[#B58A58] font-bold'
                      : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                  }`}
                >
                  Crank Test (250 RPM)
                </button>
                <button
                  type="button"
                  onClick={() => onSetTestRpmMode('IDLE_850')}
                  className={`border rounded-[2px] px-2 py-1 cursor-pointer transition-colors ${
                    evaluation.isEngineTesting && evaluation.testRpm > 350
                      ? 'border-[#B58A58] bg-[#263440] text-[#B58A58] font-bold'
                      : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                  }`}
                >
                  Idle (850 RPM)
                </button>
                {evaluation.isEngineTesting && (
                  <button
                    type="button"
                    onClick={() => onSetTestRpmMode('STOP')}
                    className="border border-[#384550] bg-[#202B35] hover:bg-[#263440] rounded-[2px] px-2 py-1 text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
                  >
                    Stop
                  </button>
                )}
              </div>
            )}

            {/* Live Pulse & Signal Channel Matrix */}
            <div className="mt-2.5 space-y-1.5">
              {channels.map((ch) => {
                const isSelected = selectedPinId === ch.pinId;
                return (
                  <div
                    key={ch.pinId}
                    className={`flex items-center justify-between gap-2 rounded-[2px] border px-2.5 py-1.5 text-[11px] ${
                      ch.hasOutput
                        ? 'border-[#4D9A78]/40 bg-[#18222C]'
                        : 'border-[#CF6464]/50 bg-[#CF6464]/10'
                    } ${isSelected ? 'ring-1 ring-[#B58A58]' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono">
                        {ch.hasOutput ? (
                          <Zap
                            className="h-3.5 w-3.5 shrink-0 text-[#4D9A78]"
                            aria-hidden="true"
                          />
                        ) : (
                          <ZapOff
                            className="h-3.5 w-3.5 shrink-0 text-[#CF6464]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="font-bold text-[#F0F0ED]">{ch.label}</span>
                        <span
                          className={`rounded-[2px] px-1.5 py-0.5 text-[9.5px] font-bold ${
                            ch.hasOutput
                              ? 'bg-[#4D9A78]/15 text-[#7BC4A3] border border-[#4D9A78]/45'
                              : 'bg-[#CF6464]/15 text-[#E59292] border border-[#CF6464]/50'
                          }`}
                        >
                          {ch.statusLabel}
                        </span>
                        <span className="text-[10px] text-[#8795A2]">
                          {ch.voltageV.toFixed(2)}V
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[10.5px] text-[#AEB9C4]" title={ch.reason}>
                        {ch.reason}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
                      <button
                        type="button"
                        onClick={() => onFocusProbePin(ch.pinId, `${ch.label} (Pin ${ch.pinNumber})`, false)}
                        title={`Attach Red DMM Probe & select Pin ${ch.pinNumber}`}
                        className="border border-[#384550] bg-[#202B35] hover:bg-[#263440] rounded-[2px] px-2 py-1 text-[#F0F0ED] hover:text-[#B58A58] cursor-pointer transition-colors"
                      >
                        Probe
                      </button>
                      <button
                        type="button"
                        onClick={() => onFocusProbePin(ch.pinId, `${ch.label} (Pin ${ch.pinNumber})`, true)}
                        title={`Probe & open Oscilloscope on Pin ${ch.pinNumber}`}
                        className="border border-[#384550] bg-[#202B35] hover:bg-[#263440] rounded-[2px] px-2 py-1 text-[#B8C1CA] hover:text-[#F0F0ED] cursor-pointer transition-colors"
                      >
                        Scope
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Restore / Clear Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[#384550] bg-[#18222C] px-2.5 py-2">
            <div className="font-mono text-[10.5px] text-[#AEB9C4]">
              Active Faults:{' '}
              <span className={activeFaultCount > 0 ? 'font-bold text-[#E59292]' : 'text-[#7BC4A3]'}>
                {activeFaultCount}
              </span>
              {cutWireCount > 0 && (
                <span className="ml-2 text-[#E4BA75]">· {cutWireCount} Wire Cut</span>
              )}
            </div>
            <button
              type="button"
              onClick={onClearAllTroubles}
              className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#4D9A78]/55 bg-[#4D9A78]/15 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-[#7BC4A3] hover:bg-[#4D9A78]/25 cursor-pointer transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restore Nominal Bench
            </button>
          </div>

          {/* Catalog Switcher + Search & Category Filters */}
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setCatalogScope('UNIVERSITY_LAB')}
                className={`border inline-flex items-center justify-center gap-1 rounded-[2px] px-2 py-1.5 font-bold uppercase whitespace-nowrap cursor-pointer transition-colors ${
                  effectiveScope === 'UNIVERSITY_LAB'
                    ? 'border-[#B58A58] bg-[#263440] text-[#B58A58]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Univ Lab ({UNIVERSITY_LAB_MODULES.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setCatalogScope('CORE')}
                className={`border inline-flex items-center justify-center gap-1 rounded-[2px] px-2 py-1.5 font-bold uppercase whitespace-nowrap cursor-pointer transition-colors ${
                  effectiveScope === 'CORE'
                    ? 'border-[#B58A58] bg-[#263440] text-[#B58A58]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                }`}
              >
                <LabDrawerIcon name="modular" size={24} className="h-3.5 w-3.5 shrink-0" />
                <span>Core ({BENCH_TROUBLE_SCENARIOS.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setCatalogScope('PH_520')}
                className={`border inline-flex items-center justify-center gap-1 rounded-[2px] px-2 py-1.5 font-bold uppercase whitespace-nowrap cursor-pointer transition-colors ${
                  effectiveScope === 'PH_520'
                    ? 'border-[#B58A58] bg-[#263440] text-[#B58A58]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                }`}
              >
                <LabDrawerIcon name="server-drawer" size={24} className="h-3.5 w-3.5 shrink-0" />
                <span>PH ({PH_BENCH_TROUBLE_SCENARIOS.length})</span>
              </button>
            </div>

            {effectiveScope === 'UNIVERSITY_LAB' && (
              <div className="space-y-2 rounded-lg border border-[#384550] bg-[#18222C] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10.5px] font-bold uppercase tracking-wide text-[#B58A58]">
                      University Automotive Lab — 3-Tier Curriculum
                    </div>
                    <p className="text-[10.5px] text-[#8795A2]">
                      Pumili ng antas para sa live auto-graded MNA/DMM bench training at Verified A4 PDF exam sheet.
                    </p>
                  </div>
                  {onOpenUniversityPdfModal && (
                    <button
                      type="button"
                      onClick={() => onOpenUniversityPdfModal('VERIFY')}
                      className="border border-[#384550] bg-[#202B35] hover:bg-[#263440] inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10px] text-[#B8C1CA] hover:text-[#F0F0ED] whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Verify Sheet</span>
                    </button>
                  )}
                </div>

                {/* 3-Tier Interactive Curriculum Selector Matrix */}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {UNIVERSITY_TIER_META.map((tier) => {
                    const isSelected = universityTierFilter === tier.id;
                    const toneBorder =
                      tier.accentTone === 'emerald'
                        ? isSelected
                          ? 'border-[#4D9A78]/80 bg-[#4D9A78]/15 text-[#F0F0ED]'
                          : 'border-[#384550] bg-[#111820] text-[#AEB9C4] hover:border-[#4D9A78]/50'
                        : tier.accentTone === 'amber'
                          ? isSelected
                            ? 'border-[#D2A052]/80 bg-[#D2A052]/15 text-[#F0F0ED]'
                            : 'border-[#384550] bg-[#111820] text-[#AEB9C4] hover:border-[#D2A052]/50'
                          : isSelected
                            ? 'border-[#CF6464]/80 bg-[#CF6464]/15 text-[#F0F0ED]'
                            : 'border-[#384550] bg-[#111820] text-[#AEB9C4] hover:border-[#CF6464]/50';
                    const titleTone =
                      tier.accentTone === 'emerald'
                        ? 'text-[#7BC4A3]'
                        : tier.accentTone === 'amber'
                          ? 'text-[#E4BA75]'
                          : 'text-[#E59292]';
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() =>
                          setUniversityTierFilter((prev) => (prev === tier.id ? 'ALL' : tier.id))
                        }
                        aria-pressed={isSelected}
                        className={`flex flex-col items-start rounded-lg border p-2 text-left transition-colors cursor-pointer ${toneBorder}`}
                      >
                        <span className={`font-mono text-[10px] font-bold uppercase ${titleTone}`}>
                          {tier.titleTaglish}
                        </span>
                        <ul className="mt-1 space-y-0.5 text-[9.5px] leading-snug text-[#AEB9C4]">
                          {tier.curriculumTopics.slice(0, 3).map((topic) => (
                            <li key={topic} className="truncate max-w-full">
                              • {topic}
                            </li>
                          ))}
                        </ul>
                      </button>
                    );
                  })}
                </div>
                {universityTierFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setUniversityTierFilter('ALL')}
                    className="font-mono text-[10px] text-[#B58A58] underline-offset-2 hover:underline cursor-pointer"
                  >
                    Ipakita lahat ng 3 Levels ({UNIVERSITY_LAB_MODULES.length} Modules)
                  </button>
                )}
              </div>
            )}

            {effectiveScope === 'PH_520' && (
              <div className="space-y-1.5 rounded-[2px] border border-[#384550] bg-[#18222C] p-2">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <label className="block font-mono text-[10px] uppercase tracking-wide text-[#B58A58]">
                    PH System Domain (48 Domains · {PH_BENCH_TROUBLE_SCENARIOS.length.toLocaleString()} Scenarios)
                  </label>
                  <div className="flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
                    {(
                      [
                        { id: 'ALL', label: 'All 2,080' },
                        { id: 'BATCH_1', label: 'B1 (1–520)' },
                        { id: 'BATCH_2', label: 'B2 (521–1040)' },
                        { id: 'BATCH_3', label: 'B3 (1041–1560)' },
                        { id: 'BATCH_4', label: 'B4 (1561–2080)' },
                      ] as const
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setBatchFilter(b.id);
                          setDomainFilter('ALL');
                        }}
                        className={`border rounded-[2px] px-1.5 py-0.5 cursor-pointer transition-colors ${
                          batchFilter === b.id
                            ? 'border-[#B58A58] bg-[#263440] font-bold text-[#B58A58]'
                            : 'border-[#384550] bg-[#202B35] text-[#AEB9C4]'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
                <select
                  aria-label="Filter PH scenarios by system domain"
                  value={domainFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDomainFilter(val === 'ALL' ? 'ALL' : (Number(val) as PhDomainNumber));
                  }}
                  className="w-full rounded-[2px] border border-[#384550] bg-[#111820] px-2 py-1.5 font-mono text-[11px] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none"
                >
                  <option value="ALL">
                    {batchFilter === 'BATCH_1'
                      ? 'All Batch 1 Domains (520 Scenarios: PH-001 – PH-520)'
                      : batchFilter === 'BATCH_2'
                        ? 'All Batch 2 Domains (520 Scenarios: PH-521 – PH-1040)'
                        : batchFilter === 'BATCH_3'
                          ? 'All Batch 3 Domains (520 Scenarios: PH-1041 – PH-1560)'
                          : batchFilter === 'BATCH_4'
                            ? 'All Batch 4 Domains (520 Scenarios: PH-1561 – PH-2080)'
                            : 'All 48 Domains (2,080 Scenarios: PH-001 – PH-2080)'}
                  </option>
                  {(batchFilter === 'ALL' || batchFilter === 'BATCH_1') && (
                    <optgroup label="Batch 1 · Domains 1–12 (PH-001–PH-520)">
                      {PH_BATCH1_DOMAIN_DEFINITIONS.map((d) => (
                        <option key={d.domainNumber} value={d.domainNumber}>
                          {d.domainNumber}. {d.name} ({d.expectedCount})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {(batchFilter === 'ALL' || batchFilter === 'BATCH_2') && (
                    <optgroup label="Batch 2 · Domains 13–24 (PH-521–PH-1040)">
                      {PH_BATCH2_DOMAIN_DEFINITIONS.map((d) => (
                        <option key={d.domainNumber} value={d.domainNumber}>
                          {d.domainNumber}. {d.name} ({d.expectedCount})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {(batchFilter === 'ALL' || batchFilter === 'BATCH_3') && (
                    <optgroup label="Batch 3 · Domains 25–36 (PH-1041–PH-1560)">
                      {PH_BATCH3_DOMAIN_DEFINITIONS.map((d) => (
                        <option key={d.domainNumber} value={d.domainNumber}>
                          {d.domainNumber}. {d.name} ({d.expectedCount})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {(batchFilter === 'ALL' || batchFilter === 'BATCH_4') && (
                    <optgroup label="Batch 4 · Domains 37–48 (PH-1561–PH-2080)">
                      {PH_BATCH4_DOMAIN_DEFINITIONS.map((d) => (
                        <option key={d.domainNumber} value={d.domainNumber}>
                          {d.domainNumber}. {d.name} ({d.expectedCount})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <p className="text-[10px] leading-snug text-[#8795A2]">
                  Cross-referenced PH field catalog (Batches 1–4). Direct 16-pin faults &amp; electrical proxies trigger live MNA simulation; mechanical/HV/safety/pre-purchase items load safe reference telemetry.
                </p>
              </div>
            )}

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8795A2]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  effectiveScope === 'PH_520'
                    ? 'Search PH-1323, PH-1853, PH-2041, P0351, Vios, UDS, safety...'
                    : 'Search no start, battery KL30, ignition KL15, no pulse, P0335...'
                }
                aria-label="Filter trouble scenarios"
                className="w-full rounded-[2px] border border-[#384550] bg-[#18222C] py-1.5 pl-8 pr-2.5 font-mono text-xs text-[#F0F0ED] placeholder:text-[#8795A2] focus:border-[#B58A58] focus:outline-none"
              />
            </div>

            {effectiveScope !== 'UNIVERSITY_LAB' && (
              <div
                role="tablist"
                aria-label="Trouble scenario categories"
                className="flex flex-wrap gap-1 font-mono text-[10px]"
              >
                {CATEGORY_TABS.map((tab) => {
                  const active = categoryFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setCategoryFilter(tab.id)}
                      className={`border rounded-[2px] px-2 py-1 uppercase tracking-wide cursor-pointer transition-colors ${
                        active
                          ? 'border-[#B58A58] bg-[#263440] text-[#B58A58] font-bold'
                          : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {effectiveScope === 'PH_520' && (
            <div className="flex items-center justify-between gap-2 rounded-[2px] border border-[#384550] bg-[#18222C] px-2.5 py-1.5 font-mono text-[10px] text-[#AEB9C4]">
              <span>
                Showing{' '}
                {filteredScenarios.length === 0
                  ? 0
                  : safePage * PH_PAGE_SIZE + 1}
                –{Math.min((safePage + 1) * PH_PAGE_SIZE, filteredScenarios.length)} of{' '}
                <strong className="text-[#B58A58]">{filteredScenarios.length}</strong>
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 0}
                  onClick={() => setPhPage((p) => Math.max(0, p - 1))}
                  className="border border-[#384550] bg-[#202B35] hover:bg-[#263440] inline-flex items-center rounded-[2px] px-1.5 py-0.5 text-[#F0F0ED] disabled:opacity-40 cursor-pointer"
                  aria-label="Previous scenarios page"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 text-[#8795A2]">
                  {safePage + 1}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPhPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="border border-[#384550] bg-[#202B35] hover:bg-[#263440] inline-flex items-center rounded-[2px] px-1.5 py-0.5 text-[#F0F0ED] disabled:opacity-40 cursor-pointer"
                  aria-label="Next scenarios page"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Trouble Scenarios / University Lab Modules List */}
          <div className="space-y-2.5 pb-2">
            {effectiveScope === 'UNIVERSITY_LAB' ? (
              filteredUniversityModules.length === 0 ? (
                <div className="rounded-lg border border-[#384550] bg-[#18222C] p-4 text-center font-mono text-xs text-[#8795A2]">
                  Walang tugmang University Lab module. Subukang i-clear ang search o pumili ng ibang Level.
                </div>
              ) : (
                filteredUniversityModules.map((mod) => {
                  const isActiveMod = activeUniversityModuleId === mod.id || activeScenarioId === mod.id;
                  const tierLabel =
                    mod.tier === 'LEVEL_1_BEGINNER'
                      ? 'Level 1 · Beginner Trainee'
                      : mod.tier === 'LEVEL_2_INTERMEDIATE'
                        ? 'Level 2 · Intermediate'
                        : 'Level 3 · Advanced';
                  const tierTextTone =
                    mod.tier === 'LEVEL_1_BEGINNER'
                      ? 'text-[#7BC4A3]'
                      : mod.tier === 'LEVEL_2_INTERMEDIATE'
                        ? 'text-[#E4BA75]'
                        : 'text-[#E59292]';
                  return (
                    <article
                      key={mod.id}
                      className={`rounded-lg border p-3 transition-colors ${
                        isActiveMod
                          ? 'border-[#B58A58] bg-[#263440]'
                          : 'border-[#384550] bg-[#202B35] hover:border-[#4A5A67]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-mono">
                        <span className={`font-bold ${tierTextTone}`}>
                          {mod.exerciseCode} · {tierLabel}
                        </span>
                        <span className="text-[#8795A2] tabular-nums">
                          {mod.steps.length} Steps
                          {mod.dtcCodes.length > 0 ? ` · ${mod.dtcCodes.join(', ')}` : ''}
                        </span>
                      </div>
                      <h4 className="mt-1 text-xs font-semibold text-[#F0F0ED] sm:text-[13px]">
                        {mod.titleTaglish}
                      </h4>
                      <p className="mt-0.5 text-[11px] leading-snug text-[#AEB9C4]">
                        {mod.objectiveTaglish}
                      </p>
                      <div className="mt-2 text-[10.5px] font-mono text-[#8795A2]">
                        Target: {mod.targetUnit} · PSU Start: {mod.psuOverride.isOutputEnabled ? `${mod.psuOverride.voltageSetting.toFixed(1)}V ON` : 'OFF (Cold Check)'}
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onFocusProbePin(mod.focusPinId, mod.focusPinLabel, false)}
                          className="border border-[#384550] bg-[#18222C] hover:bg-[#263440] inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10px] text-[#AEB9C4] hover:text-[#B58A58] cursor-pointer transition-colors"
                        >
                          <Crosshair className="h-3 w-3" aria-hidden="true" />
                          <span>Focus {mod.focusPinLabel}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (onStartUniversityModule) {
                              onStartUniversityModule(mod);
                            }
                            onClose();
                          }}
                          className={`border inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-[10.5px] font-bold uppercase cursor-pointer transition-colors ${
                            isActiveMod
                              ? 'border-[#B58A58] bg-[#263440] text-[#B58A58]'
                              : 'border-[#B58A58] bg-[#B58A58] hover:bg-[#C39866] text-[#111820]'
                          }`}
                        >
                          <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isActiveMod ? 'Restart Lab Exercise' : 'Start Lab Exercise'}</span>
                        </button>
                      </div>
                    </article>
                  );
                })
              )
            ) : visibleScenarios.length === 0 ? (
              <div className="rounded-[3px] border border-[#384550] bg-[#18222C] p-4 text-center font-mono text-xs text-[#8795A2]">
                No matching trouble scenarios found. Try clearing the search or domain filter.
              </div>
            ) : (
              visibleScenarios.map((scenario) => {
                const isActive = activeScenarioId === scenario.id;
                const phMeta = (scenario as Partial<PhBenchTroubleScenario>).phId
                  ? (scenario as PhBenchTroubleScenario)
                  : null;
                return (
                  <article
                    key={scenario.id}
                    className={`rounded-[3px] border p-3 transition-colors ${
                      isActive
                        ? 'border-[#B58A58] bg-[#263440]'
                        : 'border-[#384550] bg-[#202B35] hover:border-[#4A5A67]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                          scenario.severity === 'CRITICAL'
                            ? 'border-[#CF6464]/55 bg-[#CF6464]/12 text-[#E59292]'
                            : 'border-[#D2A052]/55 bg-[#D2A052]/12 text-[#E4BA75]'
                        }`}
                      >
                        {scenario.category === 'POWER_IGNITION' ? (
                          <BatteryWarning className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : scenario.category === 'NO_PULSE_SENSOR' ? (
                          <Activity className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        {scenario.symptomTag}
                      </span>

                      {scenario.relatedDtcs.length > 0 && (
                        <div className="flex flex-wrap gap-1 font-mono text-[9.5px]">
                          {scenario.relatedDtcs.map((dtc) => (
                            <span
                              key={dtc}
                              className="rounded-[2px] border border-[#6D9FC4]/55 bg-[#6D9FC4]/15 px-1.5 py-0.5 font-bold text-[#96BEDD]"
                            >
                              {dtc}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {phMeta && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] text-[#8795A2]">
                        <span className="rounded-[2px] border border-[#384550] bg-[#18222C] px-1.5 py-0.5 text-[#AEB9C4]">
                          Domain {phMeta.domainNumber} · p.{phMeta.sourcePage}
                        </span>
                        <span
                          className={`rounded-[2px] border px-1.5 py-0.5 ${
                            phMeta.emulationFidelity === 'DIRECT_16PIN_FAULT'
                              ? 'border-[#4D9A78]/55 bg-[#4D9A78]/12 text-[#7BC4A3]'
                              : phMeta.emulationFidelity === 'ELECTRICAL_PROXY'
                                ? 'border-[#D2A052]/55 bg-[#D2A052]/12 text-[#E4BA75]'
                                : 'border-[#384550] bg-[#18222C] text-[#AEB9C4]'
                          }`}
                        >
                          {phMeta.emulationFidelity === 'DIRECT_16PIN_FAULT'
                            ? 'Direct 16-Pin MNA'
                            : phMeta.emulationFidelity === 'ELECTRICAL_PROXY'
                              ? 'Electrical Proxy'
                              : 'Reference Only'}
                        </span>
                      </div>
                    )}

                    <h4 className="mt-1.5 text-xs font-bold text-[#F0F0ED] sm:text-[13px]">
                      {scenario.title}
                    </h4>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#AEB9C4]">
                      {scenario.subtitle}
                    </p>

                    <div className="mt-2 rounded-[2px] border border-[#384550] bg-[#18222C] px-2 py-1.5 font-mono text-[10.5px] text-[#E4BA75]">
                      <span className="text-[#8795A2]">Probe Result: </span>
                      {scenario.expectedProbeOutcome}
                    </div>

                    <p className="mt-1.5 text-[10.5px] leading-snug text-[#8795A2]">
                      {scenario.diagnosticHint}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onFocusProbePin(scenario.focusPinId, scenario.focusPinLabel, false)}
                        className="border border-[#384550] bg-[#18222C] hover:bg-[#263440] inline-flex items-center gap-1 rounded-[2px] px-2 py-1 font-mono text-[10px] text-[#AEB9C4] hover:text-[#B58A58] cursor-pointer transition-colors"
                      >
                        <Crosshair className="h-3 w-3" aria-hidden="true" />
                        Probe {scenario.focusPinLabel}
                      </button>

                      <button
                        type="button"
                        onClick={() => onApplyScenario(scenario)}
                        className={`border inline-flex items-center gap-1.5 rounded-[2px] px-3 py-1.5 font-mono text-[10.5px] font-bold uppercase cursor-pointer transition-colors ${
                          isActive
                            ? 'border-[#B58A58] bg-[#263440] text-[#B58A58]'
                            : 'border-[#B58A58] bg-[#B58A58] hover:bg-[#C39866] text-[#111820]'
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        {isActive ? 'Re-Apply Trouble' : 'Emulate Trouble'}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
