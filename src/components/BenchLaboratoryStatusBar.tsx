/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Bot,
  Box,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  Download,
  FileText,
  GraduationCap,
  History,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sliders,
  X,
  Zap,
} from 'lucide-react';
import { ECU_BRAND_PROFILES } from './ecuPinoutData';
import {
  resolveProfileForVehicle,
  resolveSelectionFromProfileId,
  UNIVERSAL_BRAND_KEY,
  VEHICLE_CATALOG,
} from '../utils/vehicleEcuRegistry';
import { resolveDynamicVehicleEcuConfiguration } from '../services/vehicleConfigEngine';
import {
  deriveAiEngineStatusReadout,
  getLocalAiRuntimeStatus,
  requestOpenLocalAiSetupModal,
  subscribeLocalAiStatus,
  type AiEngineStatusCode,
  type LocalAiRuntimeStatus,
} from '../services/ai/localWebLlmService';
import {
  dismissOneClickToolbarBanner,
  getOneClickScraperState,
  refreshOneClickRotationStatus,
  runOneClickAutoScrapeNow,
  subscribeOneClickScraper,
  type OneClickScraperState,
} from '../services/oneClickScraperBus';
import { downloadJsonArchiveFile } from '../services/scraperPluginClient';
import { formatTokenCount } from '../utils/scraper/tokenCounter';
import type { BenchSimulationPreset } from '../services/benchPresetService';
import type { LabTab } from './LabTopNav';

export interface BenchLaboratoryStatusBarProps {
  selectedBrandKey: string;
  selectedModelName: string;
  selectedEcuProfileId: string | null;
  onSelectVehicleEcu: (brandKey: string, modelName: string, ecuProfileId: string | null) => void;
  isPowerOn: boolean;
  supplyVoltageV: number;
  supplyCurrentA: number;
  isCurrentTripped: boolean;
  isSafetyLocked: boolean;
  activeModuleId: string | null;
  roleLabel: string;
  savedHistoryCount: number;
  activeTab: LabTab;
  onNavigateTab: (tab: LabTab) => void;
  onOpenAcademy: () => void;
  onOpenHistoryModal: () => void;
  onOpenAiAssistant: () => void;
  onOpenScraperPlugins?: () => void;
  benchPresets?: BenchSimulationPreset[];
  activeBenchPresetId?: string | null;
  onSelectBenchPreset?: (preset: BenchSimulationPreset) => void;
  onOpenPresetManager?: () => void;
}

export const BenchLaboratoryStatusBar: React.FC<BenchLaboratoryStatusBarProps> = ({
  selectedBrandKey,
  selectedModelName,
  selectedEcuProfileId,
  onSelectVehicleEcu,
  isPowerOn,
  supplyVoltageV,
  supplyCurrentA,
  isCurrentTripped,
  isSafetyLocked,
  activeModuleId,
  roleLabel,
  savedHistoryCount,
  activeTab,
  onNavigateTab,
  onOpenAcademy,
  onOpenHistoryModal,
  onOpenAiAssistant,
  onOpenScraperPlugins,
  benchPresets = [],
  activeBenchPresetId = null,
  onSelectBenchPreset,
  onOpenPresetManager,
}) => {
  const [expandedSpec, setExpandedSpec] = useState(false);
  const [localAiStatus, setLocalAiStatus] = useState<LocalAiRuntimeStatus>(() =>
    getLocalAiRuntimeStatus()
  );
  const [autoScrapeState, setAutoScrapeState] = useState<OneClickScraperState>(() =>
    getOneClickScraperState()
  );

  useEffect(() => {
    return subscribeLocalAiStatus(setLocalAiStatus);
  }, []);

  useEffect(() => {
    const unsub = subscribeOneClickScraper(setAutoScrapeState);
    void refreshOneClickRotationStatus();
    return unsub;
  }, []);

  const handleToolbarOneClickScrape = () => {
    void runOneClickAutoScrapeNow({ autoQueueOemUrls: true }).catch(() => {
      // Error surfaced cleanly via inline banner below status bar
    });
  };

  const aiEngineReadout = useMemo(
    () => deriveAiEngineStatusReadout(localAiStatus),
    [localAiStatus]
  );

  const aiEngineToneClass: Record<AiEngineStatusCode, string> = {
    INITIALIZING: 'border-[#155EEF]/60 bg-[#102B68]/45 text-[#C5D0E0] hover:border-[#155EEF]',
    READY: 'border-[#20D997]/55 bg-[#0A2620] text-[#9EF3D5] hover:border-[#20D997]',
    STREAMING: 'border-[#155EEF]/80 bg-[#102B68]/70 text-white hover:border-[#155EEF]',
    ERROR: 'border-[#FF4D62]/65 bg-[#2C1219] text-[#FFD5DC] hover:border-[#FF4D62]',
    OFFLINE_DB: 'border-[#FFB547]/55 bg-[#281E0E] text-[#FFE0AA] hover:border-[#FFB547]',
    STANDBY: 'border-[#1C2E54] bg-[#080F20] text-[#9EB0C9] hover:border-[#155EEF]/65',
  };

  const spec = useMemo(
    () =>
      resolveDynamicVehicleEcuConfiguration(
        selectedBrandKey,
        selectedModelName,
        selectedEcuProfileId
      ),
    [selectedBrandKey, selectedModelName, selectedEcuProfileId]
  );

  const selectedMake = useMemo(
    () => VEHICLE_CATALOG.find((m) => m.brandKey === selectedBrandKey) || null,
    [selectedBrandKey]
  );
  const availableProfiles = selectedMake ? selectedMake.profiles : ECU_BRAND_PROFILES;

  const handleMakeChange = (nextBrandKey: string) => {
    if (nextBrandKey === UNIVERSAL_BRAND_KEY) {
      onSelectVehicleEcu(UNIVERSAL_BRAND_KEY, 'Generic 16-Pin Bench', null);
      return;
    }
    const make = VEHICLE_CATALOG.find((m) => m.brandKey === nextBrandKey);
    const firstModel = make?.models[0] || '';
    const profile = resolveProfileForVehicle(nextBrandKey, firstModel);
    onSelectVehicleEcu(nextBrandKey, firstModel, profile?.id || null);
  };

  const handleModelChange = (nextModel: string) => {
    const profile = resolveProfileForVehicle(selectedBrandKey, nextModel);
    onSelectVehicleEcu(selectedBrandKey, nextModel, profile?.id || selectedEcuProfileId);
  };

  const handleEcuProfileChange = (nextProfileId: string) => {
    if (!nextProfileId || nextProfileId === UNIVERSAL_BRAND_KEY) {
      onSelectVehicleEcu(UNIVERSAL_BRAND_KEY, 'Generic 16-Pin Bench', null);
      return;
    }
    const resolved = resolveSelectionFromProfileId(nextProfileId);
    onSelectVehicleEcu(resolved.brandKey, resolved.modelName, resolved.ecuProfileId);
  };

  const readinessStatus = isCurrentTripped
    ? { label: 'FAULT · OCP TRIP', cls: 'border-[#FF4D62]/60 bg-[#2C1219] text-[#FFD5DC]' }
    : isSafetyLocked
    ? { label: 'SAFETY INTERLOCK', cls: 'border-[#FFB547]/60 bg-[#281E0E] text-[#FFE0AA]' }
    : isPowerOn
    ? {
        label: `SIMULATED · ${supplyVoltageV.toFixed(1)}V / ${supplyCurrentA.toFixed(2)}A`,
        cls: 'border-[#20D997]/55 bg-[#0A2620] text-[#9EF3D5]',
      }
    : { label: 'STANDBY · IDLE (0.0V)', cls: 'border-[#1C2E54] bg-[#080F20] text-[#9EB0C9]' };

  return (
    <section
      data-testid="bench-laboratory-status-bar"
      aria-label="Laboratory Status and Dynamic Vehicle Configuration"
      className="shrink-0 border-b border-[#1C2E54] bg-[#080F20]/96 px-2 sm:px-3 py-1.5 text-[#F1F5FB]"
    >
      {/* Compact Top Workstation Status & Quick-Jump Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            data-testid="toggle-vehicle-config-panel-btn"
            onClick={() => setExpandedSpec((v) => !v)}
            aria-expanded={expandedSpec}
            className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-[#384550] bg-[#202B35] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#F0F0ED] hover:border-[#B58A58] transition-colors cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5 text-[#B58A58] shrink-0" />
            <span className="truncate max-w-[220px] sm:max-w-[320px]">
              {spec.manufacturer} · {spec.model}
            </span>
            <span className="hidden md:inline text-[#8795A2]">|</span>
            <span className="hidden md:inline truncate max-w-[180px] text-[#B8C1CA]">
              {spec.ecuFamily}
            </span>
            {expandedSpec ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#AEB9C4] shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#AEB9C4] shrink-0" />
            )}
          </button>

          {benchPresets.length > 0 && onSelectBenchPreset && (
            <div className="inline-flex items-center gap-1">
              <select
                aria-label="Quick-Swap Bench Simulation Preset"
                data-testid="quick-swap-bench-preset-select"
                value={activeBenchPresetId || ''}
                onChange={(e) => {
                  const target = benchPresets.find((p) => p.id === e.target.value);
                  if (target) {
                    onSelectBenchPreset(target);
                  }
                }}
                className="max-w-[165px] sm:max-w-[215px] rounded-md border border-[#384550] bg-[#111820] px-2 py-1 font-mono text-[10px] font-semibold text-[#F0F0ED] hover:border-[#B58A58] focus:border-[#B58A58] focus:outline-none cursor-pointer truncate"
              >
                <option value="" disabled>
                  Swap Bench Preset...
                </option>
                <optgroup label="Custom Saved Presets">
                  {benchPresets
                    .filter((p) => !p.isFactory)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        ★ {p.name}
                      </option>
                    ))}
                  {benchPresets.every((p) => p.isFactory) && (
                    <option value="__none_custom" disabled>
                      (No custom presets saved yet)
                    </option>
                  )}
                </optgroup>
                <optgroup label="Factory Engineering Presets">
                  {benchPresets
                    .filter((p) => p.isFactory)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </optgroup>
              </select>

              {onOpenPresetManager && (
                <button
                  type="button"
                  data-testid="open-bench-preset-manager-btn"
                  onClick={onOpenPresetManager}
                  title="Save or Manage Custom ECU Bench Simulation Presets"
                  className="inline-flex items-center gap-1 rounded-md border border-[#B58A58]/70 bg-[#263440] px-2 py-1 font-mono text-[10px] font-bold text-[#F0F0ED] hover:border-[#B58A58] hover:bg-[#2F404F] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Bookmark className="h-3 w-3 text-[#B58A58]" />
                  <span>Presets ({benchPresets.filter((p) => !p.isFactory).length})</span>
                </button>
              )}
            </div>
          )}

          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] font-bold uppercase tabular-nums ${readinessStatus.cls}`}
          >
            <span>{readinessStatus.label}</span>
          </span>

          <button
            type="button"
            data-testid="bench-status-ai-engine"
            data-ai-engine-state={aiEngineReadout.state}
            data-ai-engine-progress={localAiStatus.progressPercent}
            onClick={() => requestOpenLocalAiSetupModal('MANAGER', 'SETUP')}
            title={aiEngineReadout.detailText}
            aria-label={`${aiEngineReadout.fullLabel}. ${aiEngineReadout.detailText}`}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58] ${aiEngineToneClass[aiEngineReadout.state]}`}
          >
            <span aria-hidden="true">{aiEngineReadout.glyph}</span>
            <span className="truncate max-w-[205px]">{aiEngineReadout.fullLabel}</span>
          </button>

          <span
            className={`hidden xl:inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[9.5px] font-bold uppercase ${
              spec.verificationBadge === 'VERIFIED_RECORD'
                ? 'border-[#4D9A78]/50 bg-[#192D26] text-[#9ED4BC]'
                : spec.verificationBadge === 'OCR_CASE_VERIFY_REQUIRED'
                ? 'border-[#D2A052]/50 bg-[#2A2318] text-[#E8C98C]'
                : 'border-[#384550] bg-[#18222C] text-[#AEB9C4]'
            }`}
          >
            <ShieldCheck className="h-3 w-3 shrink-0" />
            <span>{spec.verificationLabel}</span>
          </span>

          {activeModuleId && (
            <span className="rounded-md border border-[#B58A58]/50 bg-[#263440] px-2 py-1 font-mono text-[9.5px] font-bold uppercase text-[#F0F0ED]">
              Active Lab: {activeModuleId.toUpperCase()}
            </span>
          )}
        </div>

        {/* Interconnected Workstation Hub Shortcuts (3D Twin · Pinouts · Academy · History · AI) */}
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none font-mono text-[10px]">
          <span className="hidden lg:inline-flex items-center rounded border border-[#384550] bg-[#18222C] px-2 py-1 text-[9.5px] font-semibold text-[#AEB9C4]">
            Role: {roleLabel}
          </span>

          <button
            type="button"
            onClick={() => onNavigateTab('THREE_D_TWIN')}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'THREE_D_TWIN'
                ? 'border-[#B58A58]/80 bg-[#263440] text-[#F0F0ED]'
                : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:border-[#B8C1CA]/60 hover:text-[#F0F0ED]'
            }`}
          >
            <Box className="h-3 w-3 text-[#B8C1CA]" />
            <span>3D Twin</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('ECU_PINOUT')}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'ECU_PINOUT'
                ? 'border-[#B58A58]/80 bg-[#263440] text-[#F0F0ED]'
                : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:border-[#B8C1CA]/60 hover:text-[#F0F0ED]'
            }`}
          >
            <Cpu className="h-3 w-3 text-[#B8C1CA]" />
            <span>Pinouts ({spec.totalMappedPinouts})</span>
          </button>

          <button
            type="button"
            data-testid="status-bar-obd-diagnostics-btn"
            onClick={() => onNavigateTab('OBD_DIAGNOSTICS')}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'OBD_DIAGNOSTICS'
                ? 'border-[#B58A58]/85 bg-[#263440] text-[#F0F0ED]'
                : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:border-[#B58A58]/60 hover:text-[#F0F0ED]'
            }`}
          >
            <Radio className="h-3 w-3 text-[#B58A58]" />
            <span>OBD-II Live</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('REPAIR_GUIDE')}
            className="hidden sm:inline-flex items-center gap-1 rounded-md border border-[#384550] bg-[#202B35] px-2 py-1 font-semibold text-[#AEB9C4] hover:border-[#B8C1CA]/60 hover:text-[#F0F0ED] whitespace-nowrap cursor-pointer"
          >
            <FileText className="h-3 w-3 text-[#B8C1CA]" />
            <span>Docs</span>
          </button>

          {onOpenScraperPlugins && (
            <>
              <button
                type="button"
                data-testid="toolbar-one-click-autoscrape-btn"
                disabled={autoScrapeState.isRunning}
                onClick={handleToolbarOneClickScrape}
                title={
                  autoScrapeState.rotationStatus
                    ? `One-Click Free-Tier Auto-Scrape · Next AI: ${autoScrapeState.rotationStatus.next_model} · Target: ${autoScrapeState.rotationStatus.next_target.label}`
                    : 'Run One-Button Free-Tier AI Rotation Auto-Scraper'
                }
                className="inline-flex items-center gap-1 rounded-md border border-[#B58A58]/70 bg-[#263440] px-2.5 py-1 font-bold text-[#F0F0ED] hover:border-[#B58A58] hover:bg-[#2D3C49] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {autoScrapeState.isRunning ? (
                  <RefreshCw className="h-3 w-3 animate-spin text-[#B58A58]" />
                ) : (
                  <Zap className="h-3 w-3 text-[#B58A58]" />
                )}
                <span>{autoScrapeState.isRunning ? 'Scraping...' : 'Auto-Scrape'}</span>
              </button>

              <button
                type="button"
                data-testid="status-bar-scraper-plugins-btn"
                onClick={onOpenScraperPlugins}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'KNOWLEDGE_CENTER'
                    ? 'border-[#4D9A78]/70 bg-[#192D26] text-[#9ED4BC]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:border-[#4D9A78]/60 hover:text-[#F0F0ED]'
                }`}
              >
                <Database className="h-3 w-3 text-[#4D9A78]" />
                <span>Scraper Plugins</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onOpenAcademy}
            className="inline-flex items-center gap-1 rounded-md border border-[#384550] bg-[#202B35] px-2 py-1 font-semibold text-[#AEB9C4] hover:border-[#B8C1CA]/60 hover:text-[#F0F0ED] whitespace-nowrap cursor-pointer"
          >
            <GraduationCap className="h-3 w-3 text-[#B8C1CA]" />
            <span>Academy</span>
          </button>

          <button
            type="button"
            onClick={onOpenHistoryModal}
            className="inline-flex items-center gap-1 rounded-md border border-[#384550] bg-[#202B35] px-2 py-1 font-semibold text-[#AEB9C4] hover:border-[#B8C1CA]/60 hover:text-[#F0F0ED] whitespace-nowrap cursor-pointer tabular-nums"
          >
            <History className="h-3 w-3 text-[#B8C1CA]" />
            <span>History ({savedHistoryCount})</span>
          </button>

          <button
            type="button"
            onClick={onOpenAiAssistant}
            className="inline-flex items-center gap-1 rounded-md border border-[#B58A58]/60 bg-[#263440] px-2.5 py-1 font-bold text-[#F0F0ED] hover:border-[#B58A58] whitespace-nowrap cursor-pointer"
          >
            <Bot className="h-3 w-3 text-[#B58A58]" />
            <span>AI Coach</span>
          </button>
        </div>
      </div>

      {/* Inline One-Button Auto-Scraper Completion / Error Strip */}
      {!autoScrapeState.dismissedBanner &&
        (autoScrapeState.lastError || autoScrapeState.lastResult) && (
          <div
            data-testid="toolbar-autoscrape-feedback-banner"
            className={`mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 font-mono text-[10.5px] ${
              autoScrapeState.lastError
                ? 'border-[#CF6464]/50 bg-[#2D1A1E] text-[#F0CACA]'
                : 'border-[#384550] bg-[#202B35] text-[#F0F0ED]'
            }`}
          >
            {autoScrapeState.lastError ? (
              <span className="truncate">Auto-Scraper: {autoScrapeState.lastError}</span>
            ) : autoScrapeState.lastResult ? (
              <span className="tabular-nums truncate">
                <span className="text-[#4D9A78] font-semibold">Auto-Scraped</span> ·{' '}
                {autoScrapeState.lastResult.archive.rotated_model} · OEM{' '}
                {autoScrapeState.lastResult.archive.category_counts.oem} · Aftermarket{' '}
                {autoScrapeState.lastResult.archive.category_counts.aftermarket} · Unverified{' '}
                {autoScrapeState.lastResult.archive.category_counts.unverified} · Duplicates{' '}
                {autoScrapeState.lastResult.archive.duplicate_count} (
                {autoScrapeState.lastResult.archive.note}) ·{' '}
                {formatTokenCount(autoScrapeState.lastResult.archive.token_totals.total_tokens)} tok
              </span>
            ) : null}

            <div className="flex items-center gap-2 shrink-0">
              {!autoScrapeState.lastError && autoScrapeState.lastResult && (
                <button
                  type="button"
                  onClick={() =>
                    void downloadJsonArchiveFile(
                      autoScrapeState.lastResult!.archive.archive_id,
                      autoScrapeState.lastResult!.archive.filename
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-[#4D9A78]/55 bg-[#192D26] px-2 py-0.5 text-[#9ED4BC] hover:border-[#4D9A78] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3 w-3" />
                  <span>Download JSON</span>
                </button>
              )}
              {onOpenScraperPlugins && (
                <button
                  type="button"
                  onClick={onOpenScraperPlugins}
                  className="rounded border border-[#384550] bg-[#18222C] px-2 py-0.5 text-[#B8C1CA] hover:border-[#B58A58]/70 hover:text-[#F0F0ED] cursor-pointer whitespace-nowrap"
                >
                  Open Studio
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss auto-scraper notification"
                onClick={dismissOneClickToolbarBanner}
                className="text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* Expandable 10-Field Dynamic Vehicle & ECU Specification Matrix */}
      {expandedSpec && (
        <div
          data-testid="dynamic-vehicle-ecu-config-drawer"
          className="mt-2 rounded-xl aelp-instrument-panel p-3 space-y-2.5 font-mono text-[10.5px]"
        >
          {/* Interactive Selectors (Updates MNA Solver, 3D Twin, Pinouts, Scope & AI Simultaneously) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[9px] uppercase tracking-wider text-[#8795A2] mb-1">
                1. Vehicle Manufacturer
              </label>
              <select
                aria-label="Global Vehicle Manufacturer Selector"
                value={selectedBrandKey}
                onChange={(e) => handleMakeChange(e.target.value)}
                className="w-full rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[11px] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
              >
                <option value={UNIVERSAL_BRAND_KEY}>Universal Bench Standard</option>
                {VEHICLE_CATALOG.map((m) => (
                  <option key={m.brandKey} value={m.brandKey}>
                    {m.brandLabel}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[9px] uppercase tracking-wider text-[#8795A2] mb-1">
                2. Vehicle Model &amp; Platform
              </label>
              <select
                aria-label="Global Vehicle Model Selector"
                value={selectedBrandKey === UNIVERSAL_BRAND_KEY ? 'Generic 16-Pin Bench' : selectedModelName}
                disabled={selectedBrandKey === UNIVERSAL_BRAND_KEY}
                onChange={(e) => handleModelChange(e.target.value)}
                className="w-full rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[11px] text-[#F0F0ED] disabled:opacity-55 focus:border-[#B58A58] focus:outline-none cursor-pointer"
              >
                {selectedMake ? (
                  selectedMake.models.map((mod) => (
                    <option key={mod} value={mod}>
                      {mod}
                    </option>
                  ))
                ) : (
                  <option value="Generic 16-Pin Bench">Generic 16-Pin Bench</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[9px] uppercase tracking-wider text-[#8795A2] mb-1">
                3. ECU Model &amp; Bench Profile
              </label>
              <select
                aria-label="Global ECU Profile Selector"
                value={selectedEcuProfileId || UNIVERSAL_BRAND_KEY}
                onChange={(e) => handleEcuProfileChange(e.target.value)}
                className="w-full rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[11px] font-semibold text-[#B58A58] focus:border-[#B58A58] focus:outline-none cursor-pointer"
              >
                <option value={UNIVERSAL_BRAND_KEY}>Universal 16-Pin Responder (7E8)</option>
                {availableProfiles.map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    {prof.modelName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Verified 10-Field Specification Readout Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-2 text-[10px]">
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#8795A2]">Production Years</div>
              <div className="text-[#F0F0ED] font-semibold truncate mt-0.5">{spec.productionYears}</div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#8795A2]">Engine Type</div>
              <div className="text-[#F0F0ED] font-semibold truncate mt-0.5">{spec.engineType}</div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#8795A2]">Displacement</div>
              <div className="text-[#F0F0ED] font-semibold truncate mt-0.5">{spec.engineDisplacement}</div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#8795A2]">ECU Maker / Family</div>
              <div className="text-[#B8C1CA] font-semibold truncate mt-0.5">
                {spec.ecuManufacturer} · {spec.ecuFamily}
              </div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5 col-span-2 md:col-span-4 lg:col-span-1">
              <div className="text-[8.5px] uppercase text-[#8795A2]">ECU Part # / HW ID</div>
              <div className="text-[#B58A58] font-semibold truncate mt-0.5" title={spec.hardwareId}>
                {spec.ecuPartNumberRef}
              </div>
            </div>
          </div>

          {/* Connector, CAN Termination & Wake-Up Pins Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[9.5px] text-[#AEB9C4]">
            <span className="truncate">
              <strong className="text-[#F0F0ED]">Hardware / MCU:</strong> {spec.hardwareId} ·{' '}
              <strong className="text-[#F0F0ED]">CAN:</strong> {spec.canTerminationSpec}
            </span>
            <span className="truncate text-[#4D9A78]">
              <strong>Bench Wake:</strong> {spec.wakeupPinsSummary}
            </span>
          </div>
        </div>
      )}
    </section>
  );
};
