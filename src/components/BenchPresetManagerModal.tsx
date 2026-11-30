/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FolderOpen,
  Gauge,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sliders,
  Trash2,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  BenchComponent,
  InjectedFault,
  MultimeterState,
  PowerSupplyState,
  WireConnection,
} from '../types/ecu';
import { RpmEmulatorState } from '../utils/vehicleEcuRegistry';
import { GaugeMonitorState } from '../simulation/telemetry/telemetryTypes';
import {
  BENCH_PRESET_CATEGORY_LABELS,
  BenchPresetCategory,
  BenchSimulationPreset,
  createCustomBenchPreset,
  deleteCustomBenchPreset,
  duplicateBenchPreset,
  parseImportedBenchPresets,
  serializeBenchPresetsExport,
  updateCustomBenchPreset,
} from '../services/benchPresetService';
import { resolveDynamicVehicleEcuConfiguration } from '../services/vehicleConfigEngine';

export interface BenchPresetManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  presets: BenchSimulationPreset[];
  activePresetId: string | null;
  onApplyPreset: (preset: BenchSimulationPreset) => void;
  onPresetsChanged: (nextCustomPresets: BenchSimulationPreset[], nextActiveId?: string | null) => void;
  selectedBrandKey: string;
  selectedModelName: string;
  selectedEcuProfileId: string | null;
  powerSupply: PowerSupplyState;
  rpmEmulator: RpmEmulatorState;
  gaugeMonitor: GaugeMonitorState;
  multimeter: MultimeterState;
  wires: WireConnection[];
  faults: InjectedFault[];
  components: BenchComponent[];
  simulationSpeed: number;
}

export const BenchPresetManagerModal: React.FC<BenchPresetManagerModalProps> = ({
  isOpen,
  onClose,
  presets,
  activePresetId,
  onApplyPreset,
  onPresetsChanged,
  selectedBrandKey,
  selectedModelName,
  selectedEcuProfileId,
  powerSupply,
  rpmEmulator,
  gaugeMonitor,
  multimeter,
  wires,
  faults,
  components,
  simulationSpeed,
}) => {
  const [presetName, setPresetName] = useState('');
  const [presetCategory, setPresetCategory] = useState<BenchPresetCategory>('CUSTOM');
  const [presetDescription, setPresetDescription] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'CUSTOM_ONLY' | 'FACTORY_ONLY' | BenchPresetCategory>('ALL');
  const [statusBanner, setStatusBanner] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const liveSpec = useMemo(
    () =>
      resolveDynamicVehicleEcuConfiguration(
        selectedBrandKey,
        selectedModelName,
        selectedEcuProfileId
      ),
    [selectedBrandKey, selectedModelName, selectedEcuProfileId]
  );

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return presets.filter((preset) => {
      if (categoryFilter === 'CUSTOM_ONLY' && preset.isFactory) return false;
      if (categoryFilter === 'FACTORY_ONLY' && !preset.isFactory) return false;
      if (
        categoryFilter !== 'ALL' &&
        categoryFilter !== 'CUSTOM_ONLY' &&
        categoryFilter !== 'FACTORY_ONLY' &&
        preset.category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = `${preset.name} ${preset.description} ${preset.selectedBrandKey} ${preset.selectedModelName} ${preset.selectedEcuProfileId || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [presets, searchQuery, categoryFilter]);

  if (!isOpen) return null;

  const customPresets = presets.filter((p) => !p.isFactory);

  const handleSaveNewPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const defaultTitle = `${liveSpec.manufacturer} ${liveSpec.model} (${powerSupply.voltageSetting.toFixed(1)}V)`;
    const effectiveName = presetName.trim() || defaultTitle;
    try {
      const { preset, customPresets: nextCustom } = createCustomBenchPreset({
        name: effectiveName,
        category: presetCategory,
        description:
          presetDescription.trim() ||
          `${liveSpec.ecuFamily} @ ${powerSupply.voltageSetting.toFixed(1)}V / ${rpmEmulator.rpm} RPM (${faults.length} faults)`,
        selectedBrandKey,
        selectedModelName,
        selectedEcuProfileId,
        powerSupply,
        rpmEmulator,
        gaugeMonitor,
        multimeter,
        wires,
        faults,
        components,
        simulationSpeed,
      });
      onPresetsChanged(nextCustom, preset.id);
      setPresetName('');
      setPresetDescription('');
      setStatusBanner({
        tone: 'success',
        text: `Saved custom preset "${preset.name}" and linked it to the active bench configuration.`,
      });
    } catch (err) {
      setStatusBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to save bench preset.',
      });
    }
  };

  const handleOverwritePreset = (target: BenchSimulationPreset) => {
    try {
      const { updated, customPresets: nextCustom } = updateCustomBenchPreset(target.id, {
        selectedBrandKey,
        selectedModelName,
        selectedEcuProfileId,
        powerSupply,
        rpmEmulator,
        gaugeMonitor,
        multimeter,
        wires,
        faults,
        components,
        simulationSpeed,
      });
      if (updated) {
        onPresetsChanged(nextCustom, updated.id);
        setStatusBanner({
          tone: 'success',
          text: `Updated preset "${updated.name}" with current live ECU bench configuration.`,
        });
      }
    } catch (err) {
      setStatusBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update preset.',
      });
    }
  };

  const handleDuplicatePreset = (source: BenchSimulationPreset) => {
    try {
      const { preset, customPresets: nextCustom } = duplicateBenchPreset(source);
      onPresetsChanged(nextCustom, preset.id);
      setStatusBanner({
        tone: 'success',
        text: `Duplicated "${source.name}" as editable custom preset "${preset.name}".`,
      });
    } catch (err) {
      setStatusBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to duplicate preset.',
      });
    }
  };

  const handleDeletePreset = (target: BenchSimulationPreset) => {
    try {
      const nextCustom = deleteCustomBenchPreset(target.id);
      const nextActive = activePresetId === target.id ? null : activePresetId;
      onPresetsChanged(nextCustom, nextActive);
      setStatusBanner({
        tone: 'success',
        text: `Removed custom preset "${target.name}".`,
      });
    } catch (err) {
      setStatusBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete preset.',
      });
    }
  };

  const handleExportPresetsJson = () => {
    const exportList = customPresets.length > 0 ? customPresets : presets;
    const json = serializeBenchPresetsExport(exportList);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `autoelectric-bench-presets-${stamp}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusBanner({
      tone: 'success',
      text: `Exported ${exportList.length} bench simulation preset(s) to JSON.`,
    });
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const { imported, customPresets: nextCustom, skippedCount } = parseImportedBenchPresets(text);
      onPresetsChanged(nextCustom, imported[0]?.id ?? activePresetId);
      setStatusBanner({
        tone: 'success',
        text: `Imported ${imported.length} preset(s)${skippedCount > 0 ? ` (${skippedCount} invalid skipped)` : ''}.`,
      });
    } catch (err) {
      setStatusBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Invalid preset JSON file.',
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const categoryBadgeClass: Record<BenchPresetCategory, string> = {
    NOMINAL_BASELINE: 'border-[#4D9A78]/55 bg-[#192D26] text-[#9ED4BC]',
    CRANKING_LOAD: 'border-[#D2A052]/55 bg-[#2A2318] text-[#E8C98C]',
    FAULT_DIAGNOSTIC: 'border-[#CF6464]/55 bg-[#2D1A1E] text-[#F0CACA]',
    SENSOR_CALIBRATION: 'border-[#6D9FC4]/55 bg-[#1B2A38] text-[#B9D6EC]',
    CUSTOM: 'border-[#B58A58]/55 bg-[#263440] text-[#F0F0ED]',
  };

  return (
    <div
      data-testid="bench-preset-manager-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bench-preset-manager-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111820]/85 backdrop-blur-md p-2 sm:p-4"
    >
      <div className="relative flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#384550] bg-[#18222C] text-[#F0F0ED] shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
        {/* Top Metallic Header Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[#384550] bg-[#111820] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#B58A58]/60 bg-[#202B35] text-[#B58A58]">
              <Bookmark className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="bench-preset-manager-title"
                className="font-hud text-sm sm:text-base font-bold tracking-wider uppercase text-[#F0F0ED] truncate"
              >
                ECU Bench Simulation Presets
              </h2>
              <p className="font-mono text-[11px] text-[#AEB9C4] truncate">
                Save custom ECU bench configurations and hot-swap between vehicle profiles, PSU rails, sensors &amp; fault matrices
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFileChange}
              className="hidden"
              data-testid="import-bench-presets-file-input"
            />
            <button
              type="button"
              data-testid="import-bench-presets-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#384550] bg-[#202B35] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#B8C1CA] hover:border-[#B58A58] hover:text-[#F0F0ED] transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-[#B8C1CA]" />
              <span className="hidden sm:inline">Import JSON</span>
            </button>

            <button
              type="button"
              data-testid="export-bench-presets-btn"
              onClick={handleExportPresetsJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#384550] bg-[#202B35] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#B8C1CA] hover:border-[#B58A58] hover:text-[#F0F0ED] transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#B58A58]" />
              <span className="hidden sm:inline">Export JSON</span>
            </button>

            <button
              type="button"
              data-testid="close-bench-preset-manager-btn"
              onClick={onClose}
              aria-label="Close Bench Preset Manager"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:border-[#B58A58] hover:text-[#F0F0ED] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {statusBanner && (
          <div
            data-testid="bench-preset-status-banner"
            className={`mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 font-mono text-xs ${
              statusBanner.tone === 'success'
                ? 'border-[#4D9A78]/60 bg-[#192D26] text-[#9ED4BC]'
                : 'border-[#CF6464]/60 bg-[#2D1A1E] text-[#F0CACA]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {statusBanner.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4D9A78]" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#CF6464]" />
              )}
              <span className="truncate">{statusBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-[11px] underline hover:text-[#F0F0ED] cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Body Content: Left = Save Current Bench Form, Right = Preset Library & Quick Swap */}
        <div className="grid flex-1 grid-cols-1 lg:grid-cols-12 gap-4 overflow-y-auto p-4">
          {/* Left Column: Capture Live Bench State into New Custom Preset */}
          <form
            onSubmit={handleSaveNewPreset}
            className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-[#384550] bg-[#202B35] p-3.5 space-y-3"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#384550] pb-2">
                <div className="flex items-center gap-2">
                  <Plus className="h-4 w-4 text-[#B58A58]" />
                  <h3 className="font-hud text-xs font-bold uppercase tracking-wider text-[#F0F0ED]">
                    Save Live Bench as Preset
                  </h3>
                </div>
                <span className="rounded border border-[#B58A58]/50 bg-[#263440] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B58A58]">
                  Live Snapshot
                </span>
              </div>

              {/* Active Bench Snapshot Telemetry Summary */}
              <div className="rounded-lg border border-[#384550] bg-[#111820] p-2.5 font-mono text-[11px] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8795A2]">Vehicle / ECU:</span>
                  <span className="font-semibold text-[#F0F0ED] truncate max-w-[210px]">
                    {liveSpec.manufacturer} · {liveSpec.model}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8795A2]">Controller Family:</span>
                  <span className="text-[#B8C1CA] truncate max-w-[210px]">{liveSpec.ecuFamily}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8795A2]">PSU Rail / Limit:</span>
                  <span className="text-[#B58A58] font-semibold tabular-nums">
                    {powerSupply.voltageSetting.toFixed(1)}V / {powerSupply.currentLimit.toFixed(1)}A ({powerSupply.preset})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8795A2]">RPM / MAP Curve:</span>
                  <span className="text-[#AEB9C4] tabular-nums">
                    {rpmEmulator.rpm} RPM · {gaugeMonitor.mapCalibrationPreset}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8795A2]">Harness / Faults:</span>
                  <span className="text-[#AEB9C4] tabular-nums">
                    {wires.length} leads ·{' '}
                    <strong className={faults.length > 0 ? 'text-[#D2A052]' : 'text-[#4D9A78]'}>
                      {faults.length} fault(s)
                    </strong>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8795A2]">DMM Probe:</span>
                  <span className="text-[#AEB9C4] truncate max-w-[210px]">
                    {multimeter.mode} → {multimeter.redProbe.attachedLabel || multimeter.redProbe.attachedToPinId}
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="bench-preset-name-input"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#AEB9C4] mb-1"
                >
                  Preset Name
                </label>
                <input
                  id="bench-preset-name-input"
                  data-testid="preset-name-input"
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder={`${liveSpec.manufacturer} ${liveSpec.model} (${powerSupply.voltageSetting.toFixed(1)}V)`}
                  className="w-full rounded-lg border border-[#384550] bg-[#111820] px-3 py-2 font-mono text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bench-preset-category-select"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#AEB9C4] mb-1"
                >
                  Configuration Category
                </label>
                <select
                  id="bench-preset-category-select"
                  data-testid="preset-category-select"
                  value={presetCategory}
                  onChange={(e) => setPresetCategory(e.target.value as BenchPresetCategory)}
                  className="w-full rounded-lg border border-[#384550] bg-[#111820] px-3 py-2 font-mono text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
                >
                  {Object.entries(BENCH_PRESET_CATEGORY_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="bench-preset-description-input"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#AEB9C4] mb-1"
                >
                  Engineering Notes / Test Setup Description
                </label>
                <textarea
                  id="bench-preset-description-input"
                  data-testid="preset-description-input"
                  rows={3}
                  value={presetDescription}
                  onChange={(e) => setPresetDescription(e.target.value)}
                  placeholder="Document bench voltage rail, sensor positions, or injected fault conditions..."
                  className="w-full rounded-lg border border-[#384550] bg-[#111820] px-3 py-2 font-mono text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none resize-none"
                />
              </div>
            </div>

            <button
              type="submit"
              data-testid="save-bench-preset-btn"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#B58A58] bg-[#263440] px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-[#F0F0ED] hover:bg-[#2F404F] transition-colors cursor-pointer"
            >
              <Save className="h-4 w-4 text-[#B58A58]" />
              <span>Save Current Bench Preset</span>
            </button>
          </form>

          {/* Right Column: Saved & Factory Presets Library */}
          <div className="lg:col-span-7 flex flex-col rounded-xl border border-[#384550] bg-[#202B35] p-3.5 space-y-3 min-h-[380px]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#384550] pb-2.5">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#B8C1CA]" />
                <h3 className="font-hud text-xs font-bold uppercase tracking-wider text-[#F0F0ED]">
                  Preset Configurations ({filteredPresets.length})
                </h3>
                <span className="rounded border border-[#384550] bg-[#18222C] px-2 py-0.5 font-mono text-[10px] text-[#AEB9C4]">
                  {customPresets.length} Custom · {presets.length - customPresets.length} Factory
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8795A2]" />
                  <input
                    type="text"
                    data-testid="preset-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter presets..."
                    className="w-36 sm:w-44 rounded-md border border-[#384550] bg-[#111820] pl-8 pr-2.5 py-1 font-mono text-[11px] text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter presets by category"
                  data-testid="preset-filter-category-select"
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(
                      e.target.value as 'ALL' | 'CUSTOM_ONLY' | 'FACTORY_ONLY' | BenchPresetCategory
                    )
                  }
                  className="rounded-md border border-[#384550] bg-[#111820] px-2 py-1 font-mono text-[11px] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
                >
                  <option value="ALL">All Presets</option>
                  <option value="CUSTOM_ONLY">Custom Only ({customPresets.length})</option>
                  <option value="FACTORY_ONLY">Factory Baselines</option>
                  <option value="NOMINAL_BASELINE">Nominal Baseline</option>
                  <option value="CRANKING_LOAD">Cranking &amp; Load</option>
                  <option value="FAULT_DIAGNOSTIC">Fault Injection</option>
                  <option value="SENSOR_CALIBRATION">Sensor Calibration</option>
                </select>
              </div>
            </div>

            {/* Scrollable Preset Cards List */}
            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1 max-h-[52dvh]">
              {filteredPresets.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#384550] bg-[#18222C]/70 p-8 text-center font-mono">
                  <Sliders className="h-6 w-6 text-[#8795A2] mb-2" />
                  <p className="text-xs font-semibold text-[#F0F0ED]">No matching bench presets</p>
                  <p className="text-[11px] text-[#8795A2] mt-1">
                    Save your current ECU bench configuration on the left or clear your search filter.
                  </p>
                </div>
              ) : (
                filteredPresets.map((preset) => {
                  const isActive = activePresetId === preset.id;
                  const presetSpec = resolveDynamicVehicleEcuConfiguration(
                    preset.selectedBrandKey,
                    preset.selectedModelName,
                    preset.selectedEcuProfileId
                  );

                  return (
                    <div
                      key={preset.id}
                      data-testid={`bench-preset-card-${preset.id}`}
                      className={`rounded-lg border p-3 transition-colors ${
                        isActive
                          ? 'border-[#B58A58] bg-[#263440] shadow-[0_0_0_1px_rgba(181,138,88,0.35)]'
                          : 'border-[#384550] bg-[#18222C] hover:border-[#B8C1CA]/55'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-[#F0F0ED] truncate">
                              {preset.name}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                categoryBadgeClass[preset.category]
                              }`}
                            >
                              {BENCH_PRESET_CATEGORY_LABELS[preset.category]}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                                preset.isFactory
                                  ? 'border-[#384550] bg-[#111820] text-[#B8C1CA]'
                                  : 'border-[#B58A58]/55 bg-[#202B35] text-[#B58A58]'
                              }`}
                            >
                              {preset.isFactory ? 'Factory' : 'Custom'}
                            </span>
                            {isActive && (
                              <span
                                data-testid={`active-preset-badge-${preset.id}`}
                                className="inline-flex items-center gap-1 rounded border border-[#4D9A78]/65 bg-[#192D26] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[#9ED4BC]"
                              >
                                <CheckCircle2 className="h-2.5 w-2.5" />
                                Active
                              </span>
                            )}
                          </div>
                          {preset.description && (
                            <p className="mt-1 font-mono text-[10.5px] text-[#AEB9C4] line-clamp-2">
                              {preset.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid={`load-bench-preset-${preset.id}`}
                            onClick={() => {
                              onApplyPreset(preset);
                              setStatusBanner({
                                tone: 'success',
                                text: `Loaded bench preset "${preset.name}" (${presetSpec.manufacturer} · ${preset.powerSupply.voltageSetting.toFixed(1)}V).`,
                              });
                            }}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase transition-colors cursor-pointer ${
                              isActive
                                ? 'border-[#4D9A78] bg-[#192D26] text-[#9ED4BC]'
                                : 'border-[#B58A58] bg-[#202B35] text-[#F0F0ED] hover:bg-[#263440]'
                            }`}
                          >
                            <FolderOpen className="h-3 w-3 text-[#B58A58]" />
                            <span>{isActive ? 'Reload' : 'Load Preset'}</span>
                          </button>

                          {!preset.isFactory && (
                            <button
                              type="button"
                              data-testid={`update-bench-preset-${preset.id}`}
                              onClick={() => handleOverwritePreset(preset)}
                              title="Overwrite this preset with the current live bench state"
                              className="inline-flex items-center gap-1 rounded-md border border-[#384550] bg-[#202B35] px-2 py-1 font-mono text-[10px] font-semibold text-[#B8C1CA] hover:border-[#B58A58] hover:text-[#F0F0ED] cursor-pointer"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span className="hidden sm:inline">Update</span>
                            </button>
                          )}

                          <button
                            type="button"
                            data-testid={`duplicate-bench-preset-${preset.id}`}
                            onClick={() => handleDuplicatePreset(preset)}
                            title="Clone as a new editable custom preset"
                            className="inline-flex items-center gap-1 rounded-md border border-[#384550] bg-[#202B35] px-2 py-1 font-mono text-[10px] font-semibold text-[#B8C1CA] hover:border-[#B58A58] hover:text-[#F0F0ED] cursor-pointer"
                          >
                            <Copy className="h-3 w-3" />
                            <span className="hidden sm:inline">Clone</span>
                          </button>

                          {!preset.isFactory && (
                            <button
                              type="button"
                              data-testid={`delete-bench-preset-${preset.id}`}
                              onClick={() => handleDeletePreset(preset)}
                              title="Delete custom preset"
                              aria-label={`Delete preset ${preset.name}`}
                              className="inline-flex items-center justify-center rounded-md border border-[#CF6464]/50 bg-[#2D1A1E] p-1.5 text-[#F0CACA] hover:border-[#CF6464] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Technical Metadata Pills */}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#384550]/80 pt-2 font-mono text-[10px] text-[#AEB9C4]">
                        <span className="inline-flex items-center gap-1 rounded bg-[#111820] px-2 py-0.5 text-[#F0F0ED]">
                          <Cpu className="h-3 w-3 text-[#B8C1CA]" />
                          {presetSpec.manufacturer} · {presetSpec.model}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded bg-[#111820] px-2 py-0.5 text-[#B58A58] font-semibold tabular-nums">
                          <Zap className="h-3 w-3" />
                          {preset.powerSupply.voltageSetting.toFixed(1)}V / {preset.powerSupply.currentLimit.toFixed(1)}A
                        </span>
                        <span className="inline-flex items-center gap-1 rounded bg-[#111820] px-2 py-0.5 tabular-nums">
                          <Gauge className="h-3 w-3 text-[#B8C1CA]" />
                          {preset.rpmEmulator.rpm} RPM · {preset.gaugeMonitor.mapCalibrationPreset}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 tabular-nums ${
                            preset.faults.length > 0
                              ? 'bg-[#2D1A1E] text-[#F0CACA]'
                              : 'bg-[#111820] text-[#9ED4BC]'
                          }`}
                        >
                          <Wrench className="h-3 w-3" />
                          {preset.faults.length} Fault(s) · {preset.wires.length} Wires
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
