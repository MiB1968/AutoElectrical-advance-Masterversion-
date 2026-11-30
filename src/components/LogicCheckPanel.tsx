/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  GitCompareArrows,
  PanelRightClose,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  formatFaultClassLabel,
  formatLogicStateLabel,
  type LogicCheckRule,
  type LogicCheckSnapshot,
  type LogicExpectedState,
  type LogicRuleStatus,
  type LogicWatchPreset,
} from '../simulation/ecu/LogicCheckEngine';

export interface LogicCheckIncidentEntry {
  id: string;
  timestampLabel: string;
  pinId: string;
  pinNumber: number;
  pinLabel: string;
  severity: 'CRITICAL' | 'WARNING';
  title: string;
  detail: string;
  measuredVoltage: number;
}

export interface LogicCheckPanelProps {
  snapshot: LogicCheckSnapshot;
  rules: LogicCheckRule[];
  isArmed: boolean;
  onToggleArmed: () => void;
  onToggleRuleEnabled: (pinId: string) => void;
  onUpdateRuleThresholds: (
    pinId: string,
    updates: Partial<Pick<LogicCheckRule, 'expectedState' | 'minVoltage' | 'maxVoltage' | 'shortToBatteryThresholdV'>>
  ) => void;
  onApplyPreset: (preset: LogicWatchPreset) => void;
  onResetRules: () => void;
  onSelectPin: (pinId: string) => void;
  onAttachRedProbe?: (pinId: string, label: string) => void;
  incidentLog: LogicCheckIncidentEntry[];
  onClearIncidentLog: () => void;
  onClose?: () => void;
  compactWidth?: boolean;
  isShortViewport?: boolean;
}

type ResultFilter = 'ALL' | 'ALERTS' | 'PASS';

const LOGIC_STATES: readonly LogicExpectedState[] = [
  'HIGH_12V',
  'HIGH_5V',
  'LOW_GND',
  'ANALOG_RANGE',
  'CAN_BUS',
  'PWM_ACTUATOR',
];

const WATCH_PRESET_BUTTONS: ReadonlyArray<{ id: LogicWatchPreset; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'POWER_GND', label: 'Pwr/Gnd' },
  { id: 'REF_SENSORS', label: '5V/Sens' },
  { id: 'BUS_DRIVERS', label: 'CAN/Drv' },
];

function renderStatusLabel(status: LogicRuleStatus, label: string) {
  switch (status) {
    case 'CRITICAL':
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[#E59292]">
          <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'WARNING':
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[#E4BA75]">
          <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'PASS':
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-[#7BC4A3]">
          <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>PASS</span>
        </span>
      );
    case 'MUTED':
      return (
        <span className="text-[10px] font-mono text-[#8795A2]">
          Muted
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#AEB9C4]">
          <Activity className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>Standby</span>
        </span>
      );
  }
}

export const LogicCheckPanel: React.FC<LogicCheckPanelProps> = ({
  snapshot,
  rules,
  isArmed,
  onToggleArmed,
  onToggleRuleEnabled,
  onUpdateRuleThresholds,
  onApplyPreset,
  onResetRules,
  onSelectPin,
  onAttachRedProbe,
  incidentLog,
  onClearIncidentLog,
  onClose,
  compactWidth = false,
  isShortViewport = false,
}) => {
  const [filter, setFilter] = useState<ResultFilter>('ALL');
  const [expandedPinId, setExpandedPinId] = useState<string | null>(null);
  const [showAllPinsConfig, setShowAllPinsConfig] = useState(false);

  const visibleResults = useMemo(() => {
    const base = showAllPinsConfig
      ? snapshot.results
      : snapshot.results.filter((r) => r.status !== 'MUTED');

    if (filter === 'ALERTS') {
      return base.filter((r) => r.status === 'CRITICAL' || r.status === 'WARNING');
    }
    if (filter === 'PASS') {
      return base.filter((r) => r.status === 'PASS');
    }
    return base;
  }, [snapshot.results, filter, showAllPinsConfig]);

  const alertCount = snapshot.criticalCount + snapshot.warningCount;
  const passPct =
    snapshot.monitoredCount > 0
      ? Math.round((snapshot.passingCount / snapshot.monitoredCount) * 100)
      : 0;

  return (
    <aside
      aria-label="Automated Multi-Pin Logic Check Panel"
      data-testid="logic-check-panel"
      className={`w-full hud-panel rounded-lg ${
        isShortViewport ? 'p-2.5 gap-2' : 'p-3 sm:p-3.5 gap-3'
      } flex flex-col flex-1 min-h-0 overflow-y-auto`}
    >
      {/* Header */}
      <div className="hud-panel-header flex items-center justify-between gap-2 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
              snapshot.overallStatus === 'CRITICAL'
                ? 'bg-[#CF6464]/15 border-[#CF6464]/60'
                : snapshot.overallStatus === 'WARNING'
                ? 'bg-[#D2A052]/15 border-[#D2A052]/60'
                : 'bg-[#18222C] border-[#B58A58]/55'
            }`}
          >
            {snapshot.overallStatus === 'CRITICAL' ? (
              <ShieldAlert className="w-3.5 h-3.5 text-[#CF6464]" aria-hidden="true" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-[#B58A58]" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="font-hud text-sm font-bold uppercase tracking-wider text-[#F0F0ED] truncate">
              Logic Check
            </h2>
            <p className="text-[10px] font-mono tabular-nums text-[#AEB9C4] truncate">
              {snapshot.monitoredCount} Pins Watched · {snapshot.passingCount} Pass · {alertCount} Alert
              {alertCount === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onResetRules}
            title="Reset all Logic Check rules to OEM bench defaults"
            aria-label="Reset Logic Check rules"
            className="hw-btn p-1.5 rounded-md text-[#AEB9C4] hover:text-[#F0F0ED] transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="hw-btn p-1.5 rounded-md text-[#AEB9C4] hover:text-[#F0F0ED] transition cursor-pointer"
              title="Collapse Logic Check panel"
              aria-label="Collapse Logic Check panel"
            >
              <PanelRightClose className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* System Status & Arming Bar */}
      <div className="hw-lcd-well rounded-md p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              snapshot.overallStatus === 'CRITICAL'
                ? 'text-[#E59292]'
                : snapshot.overallStatus === 'WARNING'
                ? 'text-[#E4BA75]'
                : snapshot.overallStatus === 'PASS'
                ? 'text-[#7BC4A3]'
                : 'text-[#AEB9C4]'
            }`}
          >
            {snapshot.overallStatus === 'CRITICAL' ? (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : snapshot.overallStatus === 'WARNING' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {snapshot.overallStatus === 'CRITICAL'
                ? `${snapshot.criticalCount} Critical Fault${snapshot.criticalCount === 1 ? '' : 's'}`
                : snapshot.overallStatus === 'WARNING'
                ? `${snapshot.warningCount} Threshold Warning${snapshot.warningCount === 1 ? '' : 's'}`
                : snapshot.overallStatus === 'PASS'
                ? 'All Monitored Logic Valid'
                : 'PSU Standby (Armed)'}
            </span>
          </span>

          <button
            type="button"
            role="switch"
            aria-checked={isArmed}
            data-testid="logic-check-arm-toggle"
            onClick={onToggleArmed}
            className={`hw-btn inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 text-[10px] font-mono font-semibold transition whitespace-nowrap cursor-pointer ${
              isArmed
                ? 'hw-btn-amber'
                : 'text-[#8795A2] hover:text-[#F0F0ED]'
            }`}
            title="Toggle automatic bench alert banner and warning tone on fault triggers"
          >
            {isArmed ? (
              <Bell className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : (
              <BellOff className="w-3 h-3 shrink-0" aria-hidden="true" />
            )}
            <span>{isArmed ? 'Alerts Armed' : 'Alerts Muted'}</span>
          </button>
        </div>

        <div
          role="progressbar"
          aria-valuenow={passPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Multi-pin logic pass ratio"
          className="h-1.5 w-full overflow-hidden rounded-[1px] bg-[#18222C]"
        >
          <div
            className={`h-full transition-all duration-200 ${
              snapshot.overallStatus === 'CRITICAL'
                ? 'bg-[#CF6464]'
                : snapshot.overallStatus === 'WARNING'
                ? 'bg-[#D2A052]'
                : snapshot.overallStatus === 'PASS'
                ? 'bg-[#4D9A78]'
                : 'bg-[#8795A2]'
            }`}
            style={{ width: `${snapshot.overallStatus === 'STANDBY' ? 100 : Math.max(8, passPct)}%` }}
          />
        </div>

        {/* Preset Watch Groups */}
        <div className="flex items-center justify-between gap-1 pt-0.5">
          <div className="grid grid-cols-4 gap-1 flex-1">
            {WATCH_PRESET_BUTTONS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset.id)}
                className="hw-btn rounded-[2px] hover:text-[#B58A58] px-1.5 py-1 text-[10px] font-mono text-[#AEB9C4] transition whitespace-nowrap cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowAllPinsConfig((v) => !v)}
            aria-pressed={showAllPinsConfig}
            title="Show or hide disabled pins to add/remove monitored pins"
            className={`hw-btn rounded-[2px] px-2 py-1 text-[10px] font-mono flex items-center gap-1 transition whitespace-nowrap shrink-0 cursor-pointer ${
              showAllPinsConfig
                ? 'hw-btn-amber'
                : 'text-[#8795A2] hover:text-[#F0F0ED]'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>Pins</span>
          </button>
        </div>
      </div>

      {/* Filter Segmented Control */}
      <div
        role="group"
        aria-label="Filter monitored pins"
        className="grid grid-cols-3 gap-1 rounded-xl bg-[#111820] p-1 border border-[#384550] text-[10px] font-mono"
      >
        {(
          [
            { id: 'ALL', label: `All (${showAllPinsConfig ? rules.length : snapshot.monitoredCount})` },
            { id: 'ALERTS', label: `Alerts (${alertCount})` },
            { id: 'PASS', label: `Pass (${snapshot.passingCount})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            aria-pressed={filter === item.id}
            className={`py-1 px-1.5 rounded-lg transition whitespace-nowrap tabular-nums cursor-pointer ${
              filter === item.id
                ? 'diag-tab-active font-bold border'
                : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Simultaneous Multi-Pin Monitor List */}
      <div className="flex flex-col gap-1.5">
        {visibleResults.length === 0 ? (
          <div className="hw-lcd-well rounded-xl px-3 py-4 text-center text-[11px] font-mono text-[#AEB9C4]">
            {filter === 'ALERTS'
              ? 'No unexpected signals detected on monitored pins.'
              : 'No pins match the current filter.'}
          </div>
        ) : (
          visibleResults.map((item) => {
            const { rule } = item;
            const isExpanded = expandedPinId === rule.pinId;
            const span = Math.max(0.5, rule.shortToBatteryThresholdV - Math.min(0, rule.minVoltage));
            const rawPct = ((item.measuredVoltage - Math.min(0, rule.minVoltage)) / span) * 100;
            const markerPct = Math.max(2, Math.min(98, rawPct));
            const minZonePct = Math.max(0, ((rule.minVoltage - Math.min(0, rule.minVoltage)) / span) * 100);
            const maxZonePct = Math.min(100, ((rule.maxVoltage - Math.min(0, rule.minVoltage)) / span) * 100);

            return (
              <div
                key={rule.id}
                data-testid={`logic-rule-${rule.pinId}`}
                className={`rounded-xl border transition ${
                  item.status === 'CRITICAL'
                    ? 'border-[#CF6464]/65 bg-[#CF6464]/12'
                    : item.status === 'WARNING'
                    ? 'border-[#D2A052]/60 bg-[#D2A052]/12'
                    : item.status === 'PASS'
                    ? 'border-[#384550] bg-[#18222C] hover:border-[#B58A58]/60'
                    : 'border-[#303D48] bg-[#111820] opacity-85'
                }`}
              >
                <div className="p-2 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectPin(rule.pinId);
                        setExpandedPinId(isExpanded ? null : rule.pinId);
                      }}
                      className="flex items-center gap-1.5 min-w-0 text-left flex-1 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#AEB9C4] shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#8795A2] shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-mono text-[10px] text-[#8795A2] tabular-nums shrink-0">
                        #{rule.pinNumber}
                      </span>
                      <span className="text-xs font-semibold text-[#F0F0ED] truncate">
                        {rule.pinLabel}
                      </span>
                      <span className="text-[10px] font-mono text-[#8795A2] truncate">
                        · {formatLogicStateLabel(rule.expectedState)}
                      </span>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          item.status === 'CRITICAL'
                            ? 'text-[#E59292]'
                            : item.status === 'WARNING'
                            ? 'text-[#E4BA75]'
                            : item.status === 'PASS'
                            ? 'text-[#7BC4A3]'
                            : 'text-[#AEB9C4]'
                        }`}
                      >
                        {item.measuredVoltage.toFixed(2)}V
                      </span>
                      {showAllPinsConfig && (
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => onToggleRuleEnabled(rule.pinId)}
                          aria-label={`Monitor ${rule.pinLabel}`}
                          className="h-3.5 w-3.5 accent-[#B58A58] cursor-pointer"
                        />
                      )}
                    </div>
                  </div>

                  {/* Valid Window Bar + Status Row */}
                  <div className="flex items-center justify-between gap-2 pl-5">
                    <div className="relative h-1.5 flex-1 rounded-[1px] bg-[#202B35] overflow-hidden">
                      <div
                        className="absolute top-0 bottom-0 bg-[#4D9A78]/35"
                        style={{
                          left: `${minZonePct}%`,
                          width: `${Math.max(4, maxZonePct - minZonePct)}%`,
                        }}
                      />
                      {item.status !== 'STANDBY' && item.status !== 'MUTED' && (
                        <div
                          className={`absolute top-0 bottom-0 w-1 rounded-[1px] ${
                            item.status === 'CRITICAL'
                              ? 'bg-[#CF6464]'
                              : item.status === 'WARNING'
                              ? 'bg-[#D2A052]'
                              : 'bg-[#4D9A78]'
                          }`}
                          style={{ left: `calc(${markerPct}% - 2px)` }}
                        />
                      )}
                    </div>
                    <span className="text-[9.5px] font-mono text-[#AEB9C4] tabular-nums shrink-0">
                      {rule.minVoltage.toFixed(1)}–{rule.maxVoltage.toFixed(1)}V
                    </span>
                    <div className="shrink-0">
                      {renderStatusLabel(item.status, formatFaultClassLabel(item.faultClass))}
                    </div>
                  </div>
                </div>

                {/* Expanded Inline Detail & Custom Threshold Editor */}
                {isExpanded && (
                  <div className="border-t border-[#384550] px-2.5 py-2 space-y-2 text-[10.5px] bg-[#111820] rounded-b-xl">
                    <p className="text-[#F0F0ED]/90 leading-relaxed">{item.summary}</p>
                    {item.status !== 'PASS' && item.status !== 'STANDBY' && (
                      <p className="text-[#E4BA75] leading-relaxed">
                        <strong className="font-semibold">Action:</strong> {item.recommendation}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                      <label className="flex flex-col gap-0.5 text-[#AEB9C4]">
                        <span>Logic Profile</span>
                        <select
                          value={rule.expectedState}
                          onChange={(e) =>
                            onUpdateRuleThresholds(rule.pinId, {
                              expectedState: e.target.value as LogicExpectedState,
                            })
                          }
                          className="rounded-lg border border-[#384550] bg-[#18222C] px-1.5 py-1 text-[#F0F0ED] focus:outline-none focus:border-[#B58A58]"
                        >
                          {LOGIC_STATES.map((st) => (
                            <option key={st} value={st}>
                              {formatLogicStateLabel(st)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex flex-col gap-0.5 text-[#AEB9C4]">
                        <span>+VBAT Alert ≥ (V)</span>
                        <input
                          type="number"
                          step="0.25"
                          value={rule.shortToBatteryThresholdV}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              onUpdateRuleThresholds(rule.pinId, { shortToBatteryThresholdV: v });
                            }
                          }}
                          className="rounded-lg border border-[#384550] bg-[#18222C] px-1.5 py-1 text-[#E59292] tabular-nums focus:outline-none focus:border-[#B58A58]"
                        />
                      </label>

                      <label className="flex flex-col gap-0.5 text-[#AEB9C4]">
                        <span>Min Valid (V)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={rule.minVoltage}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              onUpdateRuleThresholds(rule.pinId, { minVoltage: v });
                            }
                          }}
                          className="rounded-lg border border-[#384550] bg-[#18222C] px-1.5 py-1 text-[#F0F0ED] tabular-nums focus:outline-none focus:border-[#B58A58]"
                        />
                      </label>

                      <label className="flex flex-col gap-0.5 text-[#AEB9C4]">
                        <span>Max Valid (V)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={rule.maxVoltage}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              onUpdateRuleThresholds(rule.pinId, { maxVoltage: v });
                            }
                          }}
                          className="rounded-lg border border-[#384550] bg-[#18222C] px-1.5 py-1 text-[#F0F0ED] tabular-nums focus:outline-none focus:border-[#B58A58]"
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onToggleRuleEnabled(rule.pinId)}
                        className="hw-btn rounded-lg px-2 py-1 text-[10px] font-mono text-[#F0F0ED] transition cursor-pointer"
                      >
                        {rule.enabled ? 'Pause Pin Watch' : 'Resume Pin Watch'}
                      </button>

                      {onAttachRedProbe && (
                        <button
                          type="button"
                          onClick={() =>
                            onAttachRedProbe(rule.pinId, `${rule.pinLabel} (Pin ${rule.pinNumber})`)
                          }
                          className="hw-btn hw-btn-amber inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-mono font-semibold transition cursor-pointer"
                        >
                          <Crosshair className="w-3 h-3" aria-hidden="true" />
                          <span>Probe Red (+)</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Cross-Pin Differential Integrity Checks */}
      {snapshot.crossChecks.length > 0 && (
        <div className="hw-lcd-well rounded-xl p-2.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[#B58A58]">
            <GitCompareArrows className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Multi-Pin Cross-Checks</span>
          </div>
          {snapshot.crossChecks.map((cc) => (
            <div
              key={cc.id}
              className="rounded-lg border border-[#384550] bg-[#18222C] px-2 py-1.5 text-[10px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#F0F0ED] truncate">{cc.title}</span>
                <span
                  className={`font-mono font-bold shrink-0 ${
                    cc.status === 'PASS'
                      ? 'text-[#7BC4A3]'
                      : cc.status === 'CRITICAL'
                      ? 'text-[#E59292]'
                      : cc.status === 'WARNING'
                      ? 'text-[#E4BA75]'
                      : 'text-[#8795A2]'
                  }`}
                >
                  {cc.status}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] text-[#AEB9C4] mt-0.5 tabular-nums">
                <span className="truncate">{cc.measuredDeltaLabel}</span>
                <span className="shrink-0">Spec: {cc.expectedLabel}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Incident History Log */}
      <div className="hw-lcd-well rounded-[2px] p-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#AEB9C4] tabular-nums">
            Triggered Alert Log ({incidentLog.length})
          </span>
          {incidentLog.length > 0 && (
            <button
              type="button"
              onClick={onClearIncidentLog}
              className="inline-flex items-center gap-1 text-[10px] font-mono text-[#AEB9C4] hover:text-[#E59292] transition cursor-pointer"
              title="Clear Logic Check incident log"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {incidentLog.length === 0 ? (
          <p className="text-[10px] font-mono text-[#8795A2]">
            No unexpected logic events logged in this session.
          </p>
        ) : (
          <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
            {incidentLog.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onSelectPin(entry.pinId)}
                className={`w-full text-left rounded-[2px] border px-2 py-1.5 text-[10px] transition cursor-pointer ${
                  entry.severity === 'CRITICAL'
                    ? 'border-[#CF6464]/55 bg-[#CF6464]/15 hover:border-[#CF6464] text-[#E59292]'
                    : 'border-[#D2A052]/55 bg-[#D2A052]/12 hover:border-[#D2A052] text-[#E4BA75]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span className="font-bold truncate">{entry.title}</span>
                  <span className="text-[9px] text-[#AEB9C4] shrink-0 tabular-nums">
                    {entry.timestampLabel}
                  </span>
                </div>
                <p className="text-[9.5px] text-[#F0F0ED]/85 mt-0.5 truncate">{entry.detail}</p>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
