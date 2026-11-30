/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import { EcuPin, FaultType, InjectedFault, DiagnosticTroubleCode } from '../types/ecu';
import {
  AlertTriangle,
  ShieldCheck,
  Trash2,
  ZapOff,
  CheckCircle2,
  Flame,
  Wrench,
  Sparkles,
  Globe,
  Activity,
  ChevronDown,
  ChevronUp,
  Layers,
  Play,
} from 'lucide-react';
import { recordRenderCycle } from '../utils/perfMonitor';
import { BENCH_TEST_SCENARIOS, getBenchTestScenarios } from '../utils/oemKnowledgeDatabase';
import { RackCornerScrews } from './HardwareControls';
import { LabDrawerIcon } from './icons/LabDrawerIcons';

interface FaultInjectorProps {
  pins: EcuPin[];
  faults: InjectedFault[];
  activeDTCs: DiagnosticTroubleCode[];
  onAddFault: (pinId: string, faultType: FaultType, description: string) => void;
  onRemoveFault: (pinId: string) => void;
  onClearAll: () => void;
  selectedPinId: string | null;
  onSelectPin: (pinId: string) => void;
  onSearchDtc?: (dtcCode: string, description: string) => void;
  selectedBrandKey?: string;
  nodeVoltages?: Record<string, number>;
  onOpenFaultBuilder?: () => void;
}

export const FaultInjector: React.FC<FaultInjectorProps> = React.memo(({
  pins,
  faults,
  activeDTCs,
  onAddFault,
  onRemoveFault,
  onClearAll,
  selectedPinId,
  onSelectPin,
  onSearchDtc,
  selectedBrandKey,
  nodeVoltages = {},
  onOpenFaultBuilder,
}) => {
  const [scenariosOpen, setScenariosOpen] = useState(false);
  const [showAllBrands, setShowAllBrands] = useState(true);
  useEffect(() => {
    recordRenderCycle('FaultInjector');
  });

  const visibleBenchScenarios = useMemo(() => {
    if (showAllBrands || !selectedBrandKey || selectedBrandKey === 'universal-bench') {
      return BENCH_TEST_SCENARIOS;
    }
    const brandFiltered = getBenchTestScenarios(selectedBrandKey);
    return brandFiltered.length > 0 ? brandFiltered : BENCH_TEST_SCENARIOS;
  }, [showAllBrands, selectedBrandKey]);

  const activePinById = useMemo(() => {
    const map = new Map<string, EcuPin>();
    for (const p of pins) {
      map.set(p.id, p);
    }
    return map;
  }, [pins]);

  const currentPin = pins.find(p => p.id === selectedPinId) || pins[0] || null;
  if (!currentPin) {
    return (
      <div className="hud-panel rounded-lg p-3 text-xs font-mono text-slate-400 shrink-0">
        No ECU pins loaded for fault injection.
      </div>
    );
  }
  const activeFaultForPin = faults.find(f => f.pinId === currentPin.id);

  const faultOptions: { type: FaultType; label: string; desc: string; icon: React.ReactNode; color: string }[] = [
    { type: 'NONE', label: 'Nominal (No Fault)', desc: 'Clean OEM pin connection without electrical fault', icon: <ShieldCheck className="w-4 h-4 text-[#4D9A78]" />, color: 'hover:border-[#4D9A78]/70' },
    { type: 'OPEN_CIRCUIT', label: 'Open Circuit (Harness Break)', desc: 'Terminal pushed out, broken copper strand, or unseated pin', icon: <ZapOff className="w-4 h-4 text-[#D2A052]" />, color: 'hover:border-[#D2A052]/70' },
    { type: 'SHORT_TO_GND', label: 'Short to Ground (KL31)', desc: 'Harness pinched against chassis metal / engine block ground', icon: <AlertTriangle className="w-4 h-4 text-[#CF6464]" />, color: 'hover:border-[#CF6464]/70' },
    { type: 'SHORT_TO_VBAT', label: 'Short to Battery (+12V)', desc: 'Harness melted/shorted to constant unswitched +12V battery rail', icon: <Flame className="w-4 h-4 text-[#D2A052]" />, color: 'hover:border-[#D2A052]/70' },
    { type: 'HIGH_RESISTANCE_50R', label: 'High Resistance (+50Ω)', desc: 'Mild connector pin fretting corrosion / oxidation', icon: <Wrench className="w-4 h-4 text-[#E4BA75]" />, color: 'hover:border-[#D2A052]/70' },
    { type: 'HIGH_RESISTANCE_250R', label: 'High Resistance (+250Ω)', desc: 'Moderate water intrusion & terminal green-crust corrosion', icon: <Wrench className="w-4 h-4 text-[#D2A052]" />, color: 'hover:border-[#D2A052]/70' },
  ];

  const runScenario = (pinId: string, faultType: FaultType, desc: string) => {
    onSelectPin(pinId);
    onAddFault(pinId, faultType, desc);
  };

  return (
    <div className="relative hud-panel rounded-xl p-3 flex flex-col gap-3 text-[#F0F0ED] shrink-0 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[#B58A58]/45 to-transparent"
      />
      <RackCornerScrews />

      {/* Header */}
      <div className="hud-panel-header flex items-center justify-between gap-2 pb-2 px-2">
        <div className="flex items-center gap-2 min-w-0">
          <LabDrawerIcon name="trouble-drawer" size={24} className="w-4 h-4 shrink-0" />
          <span className="text-xs sm:text-sm font-hud font-bold tracking-wider text-[#F0F0ED] uppercase truncate">
            Fault Injection Matrix
          </span>
        </div>
        {faults.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="hw-btn text-[9.5px] font-mono text-[#E59292] hover:text-[#F0F0ED] flex items-center gap-1 bg-[#CF6464]/15 px-2 py-1 rounded-lg border-[#CF6464]/65 shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" /> Clear All ({faults.length})
          </button>
        )}
      </div>

      {/* Quick Scenario Presets */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono text-[#AEB9C4] uppercase tracking-wider">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-[#B8C1CA]" />
            <span>Diagnostic Scenarios</span>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenFaultBuilder && (
              <button
                type="button"
                onClick={onOpenFaultBuilder}
                className="hw-btn hw-btn-blue flex items-center gap-1 px-2 py-1 rounded-lg text-[#F0F0ED] normal-case text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-3 h-3 text-[#B58A58]" aria-hidden="true" />
                <span>Fault Builder</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setScenariosOpen((prev) => !prev)}
              className="hw-btn flex items-center gap-1 px-2 py-1 rounded-lg text-[#E4BA75] normal-case text-[10px] whitespace-nowrap shrink-0 cursor-pointer"
              aria-expanded={scenariosOpen}
            >
              <LabDrawerIcon name="expand" size={24} className="w-3.5 h-3.5" />
              <span>OEM Scenarios DB ({BENCH_TEST_SCENARIOS.length})</span>
              {scenariosOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
          <button
            type="button"
            onClick={() => runScenario('ecu-pin-7', 'OPEN_CIRCUIT', 'TPS Signal Wire Break')}
            className="hw-btn p-2 rounded-lg text-left text-[#F0F0ED] cursor-pointer"
          >
            <span className="text-[#E4BA75] font-semibold block">TPS Wire Break</span>
            <span className="text-[9px] text-[#8795A2]">Triggers P0122</span>
          </button>
          <button
            type="button"
            onClick={() => runScenario('ecu-pin-13', 'SHORT_TO_GND', 'CAN_H Shorted to GND')}
            className="hw-btn p-2 rounded-lg text-left text-[#F0F0ED] cursor-pointer"
          >
            <span className="text-[#E59292] font-semibold block">CAN Bus Short</span>
            <span className="text-[9px] text-[#8795A2]">Triggers U0001</span>
          </button>
          <button
            type="button"
            onClick={() => runScenario('ecu-pin-10', 'OPEN_CIRCUIT', 'Injector 1 Open Circuit')}
            className="hw-btn p-2 rounded-lg text-left text-[#F0F0ED] cursor-pointer"
          >
            <span className="text-[#E4BA75] font-semibold block">Injector 1 Open</span>
            <span className="text-[9px] text-[#8795A2]">Triggers P0201</span>
          </button>
          <button
            type="button"
            onClick={() => runScenario('ecu-pin-1', 'HIGH_RESISTANCE_50R', 'Main Ground Fretting')}
            className="hw-btn p-2 rounded-lg text-left text-[#F0F0ED] cursor-pointer"
          >
            <span className="text-[#E4BA75] font-semibold block">Ground Corrosion</span>
            <span className="text-[9px] text-[#8795A2]">+50Ω Ground Offset</span>
          </button>
        </div>

        {/* Expandable OEM Bench Test Scenarios Database */}
        {scenariosOpen && (
          <div className="mt-1 p-2.5 rounded-xl hw-lcd-well flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono border-b border-[#384550] pb-1.5">
              <span className="text-[#B58A58] font-semibold">
                PH Market Bench Scenarios ({visibleBenchScenarios.length})
              </span>
              {selectedBrandKey && selectedBrandKey !== 'universal-bench' && (
                <button
                  type="button"
                  onClick={() => setShowAllBrands((prev) => !prev)}
                  className="hw-btn px-2 py-0.5 rounded-lg text-[#AEB9C4] hover:text-[#F0F0ED] text-[9px] cursor-pointer"
                >
                  {showAllBrands ? `Filter: ${selectedBrandKey.toUpperCase()}` : 'Show All Brands'}
                </button>
              )}
            </div>

            <div className="max-h-56 overflow-y-auto pr-1 flex flex-col gap-1.5">
              {visibleBenchScenarios.map((sc) => {
                const targetPin = activePinById.get(sc.recommendedPinId);
                const isFaultInjected = faults.some(
                  (f) =>
                    f.pinId === sc.recommendedPinId &&
                    f.faultType === sc.recommendedFaultType &&
                    f.description === sc.faultPresetLabel
                );
                return (
                  <div
                    key={sc.id}
                    className={`p-2 rounded-lg border text-[10px] font-mono flex flex-col gap-1 transition ${
                      isFaultInjected
                        ? 'bg-[#CF6464]/12 border-[#CF6464]/65'
                        : 'bg-[#111820] border-[#384550] hover:border-[#B58A58]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded-md bg-[#18222C] text-[#F0F0ED] border border-[#384550] font-bold shrink-0">
                          #{sc.scenarioNumber} {sc.brandLabel}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md bg-[#D2A052]/12 text-[#E4BA75] border border-[#D2A052]/55 font-bold shrink-0">
                          {sc.dtcCode}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          runScenario(sc.recommendedPinId, sc.recommendedFaultType, sc.faultPresetLabel)
                        }
                        className="hw-btn hw-btn-amber px-2 py-0.5 rounded-lg font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                        title={`Inject ${sc.recommendedFaultType} on ${targetPin?.label ?? sc.recommendedPinId}`}
                      >
                        <Play className="w-2.5 h-2.5" />
                        <span>Simulate Fault</span>
                      </button>
                    </div>
                    <div className="text-[#F0F0ED] font-semibold leading-snug">
                      {sc.targetModuleAndModels} — {sc.faultDescription}
                    </div>
                    <div className="text-[9px] text-[#AEB9C4] font-sans leading-snug">
                      <span className="text-[#E4BA75] font-semibold">Setup:</span> {sc.benchSimulationSetup}
                    </div>
                    <div className="text-[9px] text-[#8795A2] font-sans leading-snug">
                      <span className="text-[#7BC4A3] font-semibold">Expected:</span> {sc.expectedEcuBehavior}
                    </div>
                    <div className="text-[9px] text-[#8795A2] flex items-center justify-between pt-0.5 gap-2">
                      <span>
                        Bench Pin: {targetPin ? `${targetPin.label} (#${targetPin.pinNumber})` : sc.recommendedPinId}
                        {nodeVoltages[sc.recommendedPinId] !== undefined
                          ? ` (${nodeVoltages[sc.recommendedPinId].toFixed(2)}V)`
                          : ''}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {isFaultInjected && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#4D9A78]/12 border border-[#4D9A78]/55 text-[#7BC4A3] font-bold text-[8px]">
                            {activeDTCs.some((d) => sc.dtcCode.includes(d.code))
                              ? 'MNA VERIFIED · DTC ACTIVE'
                              : 'MNA FAULT ACTIVE'}
                          </span>
                        )}
                        <span>{sc.recommendedFaultType}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Target Pin Selector */}
      <div className="flex flex-col gap-1.5 pt-2 border-t border-[#384550]">
        <label className="text-[9.5px] font-mono text-[#AEB9C4] uppercase tracking-wider">
          Target ECU Pin Under Test
        </label>
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1 max-h-28 overflow-y-auto pr-1">
          {pins.map(p => {
            const hasFault = faults.some(f => f.pinId === p.id);
            const isSelected = p.id === currentPin.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPin(p.id)}
                className={`px-1.5 py-1 text-[9.5px] font-mono rounded-lg border flex flex-col items-center justify-center transition cursor-pointer ${
                  isSelected
                    ? 'bg-[#263440] border-[#B58A58] text-[#F0F0ED] font-bold'
                    : hasFault
                    ? 'bg-[#CF6464]/15 border-[#CF6464]/70 text-[#E59292] font-semibold'
                    : 'bg-[#111820] border-[#384550] text-[#AEB9C4] hover:border-[#B8C1CA]/60 hover:text-[#F0F0ED]'
                }`}
              >
                <span className="truncate max-w-full">{p.label}</span>
                {hasFault && <span className="text-[8px] text-[#E59292] font-bold">FAULT</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Pin Readout */}
      <div className="hw-lcd-well px-2.5 py-2 rounded-xl flex items-center justify-between text-xs font-mono">
        <div className="truncate">
          <span className="text-[#B58A58] font-bold">{currentPin.label}</span>
          <span className="text-[#AEB9C4] ml-2">Pin #{currentPin.pinNumber}: {currentPin.name}</span>
        </div>
        <div className="text-[10px] text-[#8795A2] tabular-nums shrink-0 ml-2">
          Nom: {currentPin.nominalVoltage.toFixed(1)}V
        </div>
      </div>

      {/* Fault Injection Keys */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {faultOptions.map(opt => {
          const isActive = (opt.type === 'NONE' && !activeFaultForPin) || (activeFaultForPin?.faultType === opt.type);
          return (
            <button
              key={opt.type}
              type="button"
              onClick={() => {
                if (opt.type === 'NONE') {
                  onRemoveFault(currentPin.id);
                } else {
                  onAddFault(currentPin.id, opt.type, opt.label);
                }
              }}
              className={`hw-btn p-2 rounded-lg text-left flex items-start gap-2 cursor-pointer ${
                isActive
                  ? opt.type === 'NONE'
                    ? 'hw-btn-green'
                    : 'hw-btn-amber'
                  : `text-[#F0F0ED] ${opt.color}`
              }`}
            >
              <div className="mt-0.5 shrink-0">{opt.icon}</div>
              <div className="flex flex-col min-w-0">
                <span className="text-[11px] font-mono font-semibold leading-tight">{opt.label}</span>
                <span className="text-[9px] text-[#AEB9C4] leading-tight mt-0.5">{opt.desc}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Live ECU OBD-II Diagnostic Trouble Codes */}
      <div className="flex flex-col gap-1.5 pt-2 border-t border-[#384550]">
        <div className="flex items-center justify-between">
          <span className="text-[9.5px] font-mono text-[#AEB9C4] uppercase tracking-wider flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#B8C1CA]" />
            LIVE OBD-II DTC MONITOR
          </span>
          <span className="text-[9.5px] font-mono text-[#8795A2] tabular-nums">{activeDTCs.length} Stored</span>
        </div>

        {activeDTCs.length === 0 ? (
          <div className="bg-[#4D9A78]/12 border border-[#4D9A78]/45 p-2.5 rounded-xl text-[10.5px] font-mono text-[#7BC4A3] flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#4D9A78] shrink-0" />
            <span>ECU Status: All circuits nominal. Zero DTCs logged.</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
            {activeDTCs.map(dtc => (
              <div
                key={dtc.code}
                className="bg-[#111820] border border-[#CF6464]/60 p-2 rounded-xl flex items-center justify-between text-xs font-mono"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="bg-[#CF6464]/15 text-[#E59292] border border-[#CF6464]/65 px-1.5 py-0.5 rounded-md font-bold text-[10px]">
                    {dtc.code}
                  </span>
                  <div className="flex flex-col truncate">
                    <span className="text-[#F0F0ED] font-semibold text-[10px] truncate">{dtc.system}</span>
                    <span className="text-[#AEB9C4] text-[9px] truncate">{dtc.description}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 ml-1">
                  <span className="text-[9px] uppercase px-1.5 py-0.5 rounded-md bg-[#CF6464]/15 text-[#E59292] border border-[#CF6464]/55 font-semibold">
                    {dtc.severity}
                  </span>
                  {onSearchDtc && (
                    <button
                      type="button"
                      onClick={() => onSearchDtc(dtc.code, dtc.description)}
                      className="hw-btn hw-btn-amber px-2 py-0.5 rounded-lg flex items-center gap-1 text-[9px] font-bold cursor-pointer"
                      title={`Search Live Google Grounding for ${dtc.code}`}
                    >
                      <Globe className="w-2.5 h-2.5" />
                      <span>Search TSB</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
