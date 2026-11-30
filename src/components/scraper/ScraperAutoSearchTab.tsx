/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  Calculator,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Globe,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  SCRAPER_RECORD_TYPES,
  SCRAPER_RECORD_TYPE_LABELS,
  type AutoSearchDiscoveredSource,
  type AutoSearchRunResult,
  type ScraperExtractMode,
  type ScraperRecordType,
  type ScraperTokenLedger,
} from '../../types/scraperPlugin';
import {
  downloadTokenLedgerCsv,
  enqueueSingleScrapeJob,
  estimateAutoSearchTokensClient,
  resetScraperTokenLedger,
  runAutomatedAiSearchClient,
  upsertOemRegistryDomain,
  type AutoSearchTokenEstimateResponse,
} from '../../services/scraperPluginClient';
import {
  estimateTokensDeterministic,
  formatTokenCount,
} from '../../utils/scraper/tokenCounter';
import { OneClickAutoScraperPanel } from './OneClickAutoScraperPanel';

interface ScraperAutoSearchTabProps {
  runs: AutoSearchRunResult[];
  tokenLedger: ScraperTokenLedger;
  offlineMode: boolean;
  onRefreshAll: () => Promise<void>;
  onJumpToTab: (tab: 'RECORDS' | 'QUEUE' | 'QUARANTINE') => void;
}

const QUICK_SEARCH_PRESETS: ReadonlyArray<{
  label: string;
  query: string;
  make: string;
  model: string;
  year: string;
  engineCode: string;
  extractMode: ScraperExtractMode;
  targetRecordType: ScraperRecordType;
}> = [
  {
    label: 'Toyota 2ZR-FE ECM Pinout & P0335',
    query: 'Toyota Corolla 2ZR-FE Denso ECM pinout CKP sensor resistance voltage and DTC P0335',
    make: 'Toyota',
    model: 'Corolla',
    year: '2019',
    engineCode: '2ZR-FE',
    extractMode: 'all_categories',
    targetRecordType: 'ecu_pinout',
  },
  {
    label: 'Honda K20A CKP/CMP Waveform',
    query: 'Honda K20A crankshaft CKP and camshaft CMP Hall sensor oscilloscope waveform sync specification',
    make: 'Honda',
    model: 'Civic',
    year: '2018',
    engineCode: 'K20A',
    extractMode: 'single_category',
    targetRecordType: 'oscilloscope_waveform',
  },
  {
    label: 'Bosch Common-Rail Pressure Sensor',
    query: 'Bosch diesel common rail fuel pressure sensor 5V reference output voltage curve kPa bar specification',
    make: 'Isuzu',
    model: 'D-Max',
    year: '2020',
    engineCode: '4JJ1-TCX',
    extractMode: 'single_category',
    targetRecordType: 'sensor_specification',
  },
  {
    label: 'ISO 11898 CAN-Bus 500kbps Test',
    query: 'Automotive high speed CAN bus 500 kbps termination resistance 60 ohm dominant recessive voltage diagnostic procedure',
    make: '',
    model: '',
    year: '',
    engineCode: '',
    extractMode: 'single_category',
    targetRecordType: 'diagnostic_procedure',
  },
];

const STAGE_LABELS: Record<string, string> = {
  preflight_count: 'Pre-Flight Count (Non-Billed)',
  web_search_grounding: 'Stage 1 · Live Web Search Grounding',
  structured_extraction: 'Stage 2 · Structured 7-Category Extraction',
  manual_ai_extraction: 'Manual Document AI Extraction',
  job_ai_extraction: 'Queue Job AI Extraction',
};

const SOURCE_LABELS: Record<string, string> = {
  gemini_usage_metadata: 'Exact API Usage Metadata',
  gemini_count_tokens_api: 'Exact Token Counter API',
  deterministic_bpe_estimate: 'Local BPE Estimate',
};

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

export const ScraperAutoSearchTab: React.FC<ScraperAutoSearchTabProps> = ({
  runs,
  tokenLedger,
  offlineMode,
  onRefreshAll,
  onJumpToTab,
}) => {
  const [query, setQuery] = useState('');
  const [vehicleMake, setVehicleMake] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [engineCode, setEngineCode] = useState('');
  const [extractMode, setExtractMode] = useState<ScraperExtractMode>('all_categories');
  const [targetRecordType, setTargetRecordType] = useState<ScraperRecordType>('ecu_pinout');
  const [maxSources, setMaxSources] = useState(6);
  const [tokenBudget, setTokenBudget] = useState<string>('12000');
  const [autoIngest, setAutoIngest] = useState(true);
  const [autoQueueDiscoveredUrls, setAutoQueueDiscoveredUrls] = useState(true);

  const [estimate, setEstimate] = useState<AutoSearchTokenEstimateResponse | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  const liveLocalPromptTokens = useMemo(() => {
    const combined = [query, vehicleMake, vehicleModel, vehicleYear, engineCode]
      .filter(Boolean)
      .join(' ');
    return combined.trim() ? estimateTokensDeterministic(combined) + 92 : 0;
  }, [query, vehicleMake, vehicleModel, vehicleYear, engineCode]);

  const selectedRun: AutoSearchRunResult | null = useMemo(() => {
    if (runs.length === 0) return null;
    if (activeRunId) {
      return runs.find((r) => r.run_id === activeRunId) ?? runs[0];
    }
    return runs[0];
  }, [runs, activeRunId]);

  const parsedYear = useMemo(() => {
    const n = Number(vehicleYear);
    return Number.isFinite(n) && n >= 1980 && n <= 2030 ? Math.trunc(n) : null;
  }, [vehicleYear]);

  const parsedBudget = useMemo(() => {
    if (!tokenBudget || tokenBudget === 'unlimited') return null;
    const n = Number(tokenBudget);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  }, [tokenBudget]);

  const applyPreset = (preset: (typeof QUICK_SEARCH_PRESETS)[number]) => {
    setQuery(preset.query);
    setVehicleMake(preset.make);
    setVehicleModel(preset.model);
    setVehicleYear(preset.year);
    setEngineCode(preset.engineCode);
    setExtractMode(preset.extractMode);
    setTargetRecordType(preset.targetRecordType);
    setEstimate(null);
    setStatusMessage(null);
  };

  const handleEstimateTokens = async () => {
    if (query.trim().length < 3) {
      setStatusMessage({
        tone: 'warn',
        text: 'Enter a search query (at least 3 characters) before estimating tokens.',
      });
      return;
    }
    setBusyAction('estimate');
    setStatusMessage(null);
    try {
      const res = await estimateAutoSearchTokensClient({
        query: query.trim(),
        vehicleMake: vehicleMake.trim() || undefined,
        vehicleModel: vehicleModel.trim() || undefined,
        vehicleYear: parsedYear,
        engineCode: engineCode.trim() || undefined,
        extractMode,
        targetRecordType: extractMode === 'single_category' ? targetRecordType : undefined,
      });
      setEstimate(res);
      setStatusMessage({
        tone: 'ok',
        text: `Exact input prompt counted: ${formatTokenCount(res.search_prompt_tokens)} tokens (${SOURCE_LABELS[res.accounting_source] ?? res.accounting_source}). Estimated full 2-stage run: ${formatTokenCount(res.estimated_total_run_tokens_low)}–${formatTokenCount(res.estimated_total_run_tokens_high)} tokens.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to estimate prompt tokens.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunAutoSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 3) {
      setStatusMessage({
        tone: 'warn',
        text: 'Enter at least 3 characters describing the ECU, sensor, DTC, or wiring spec to search.',
      });
      return;
    }
    setBusyAction('search');
    setStatusMessage(null);
    try {
      const res = await runAutomatedAiSearchClient({
        query: query.trim(),
        vehicleMake: vehicleMake.trim() || undefined,
        vehicleModel: vehicleModel.trim() || undefined,
        vehicleYear: parsedYear,
        engineCode: engineCode.trim() || undefined,
        extractMode,
        targetRecordType: extractMode === 'single_category' ? targetRecordType : undefined,
        maxSources,
        autoIngest,
        autoQueueDiscoveredUrls,
        maxTokenBudget: parsedBudget,
      });
      setActiveRunId(res.run.run_id);
      await onRefreshAll();
      setStatusMessage({
        tone: res.run.status === 'completed' ? 'ok' : 'warn',
        text:
          res.run.status === 'completed'
            ? `Automated search complete: ${res.savedRecords.length} verified record(s), ${res.run.discovered_sources.length} web source(s), ${formatTokenCount(res.run.token_totals.total_tokens)} exact tokens counted.`
            : res.run.error_message || `Run finished with status: ${res.run.status}.`,
      });
    } catch (err) {
      await onRefreshAll();
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Automated AI web search failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleQueueDiscoveredSource = async (
    src: AutoSearchDiscoveredSource,
    allowlistFirst: boolean
  ) => {
    setBusyAction(`queue-${src.url}`);
    setStatusMessage(null);
    try {
      if (allowlistFirst && !src.oem_authorized) {
        await upsertOemRegistryDomain({
          domain: src.domain,
          label: `${src.domain} (Auto-Search Discovered)`,
          manufacturer_family: vehicleMake.trim() || 'Multi-OEM Reference',
          source_tier: 'aftermarket_reference',
          allowed_path_prefixes: ['/'],
          requests_per_second: 0.5,
          crawl_delay_sec: 2,
          enabled: true,
          notes: `Added from Automated AI Search source discovery (${src.title.slice(0, 120)}).`,
        });
      }
      const { job } = await enqueueSingleScrapeJob({
        url: src.url,
        extractMode,
        targetRecordType: extractMode === 'single_category' ? targetRecordType : undefined,
        sourceTier: allowlistFirst ? 'aftermarket_reference' : src.source_tier,
      });
      await onRefreshAll();
      setStatusMessage({
        tone: job.status === 'queued' || job.status === 'deferred_offline' ? 'ok' : 'warn',
        text:
          job.status === 'queued'
            ? `Queued ${src.domain} for full HTML/table crawling (${job.job_id}).`
            : job.error_message || `Job status: ${job.status}.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to queue discovered URL.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportTokensCsv = async () => {
    setBusyAction('export-csv');
    try {
      await downloadTokenLedgerCsv();
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to export token CSV.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetLedger = async () => {
    setBusyAction('reset-ledger');
    try {
      await resetScraperTokenLedger();
      setConfirmReset(false);
      await onRefreshAll();
      setStatusMessage({
        tone: 'ok',
        text: 'Cumulative AI scraper token ledger has been reset to 0.',
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to reset token ledger.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const modelEntries = Object.entries(tokenLedger.by_model);
  const stageEntries = Object.entries(tokenLedger.by_stage);

  return (
    <div data-testid="scraper-auto-search-tab" className="space-y-4">
      {statusMessage && (
        <div
          role="status"
          className={`rounded-lg border px-3.5 py-2.5 font-mono text-xs ${
            statusMessage.tone === 'ok'
              ? 'border-[#4D9A78]/55 bg-[#4D9A78]/10 text-[#7BC4A3]'
              : statusMessage.tone === 'warn'
              ? 'border-[#D2A052]/55 bg-[#D2A052]/10 text-[#E4BA75]'
              : 'border-[#CF6464]/55 bg-[#CF6464]/10 text-[#E59292]'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* One-Button Free-Tier AI Rotation Auto-Scraper & Local JSON Archive */}
      <OneClickAutoScraperPanel
        offlineMode={offlineMode}
        onRefreshAll={onRefreshAll}
        onJumpToTab={onJumpToTab}
      />

      {/* Custom Technical Query AI Search Form */}
      <form
        onSubmit={handleRunAutoSearch}
        className="rounded-xl border border-[#384550] bg-[#18222C] p-4 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#F0F0ED] flex items-center gap-2">
              <Search className="h-4 w-4 text-[#B58A58]" />
              <span>Automated AI Web Search &amp; 7-Category Extractor</span>
            </h3>
            <p className="text-xs text-[#AEB9C4] mt-0.5">
              Executes live Google Search grounding, extracts verified automotive specs without placeholders, and meters every prompt, output, thinking, and search-tool token.
            </p>
          </div>
          <div className="font-mono text-[11px] text-[#AEB9C4] tabular-nums whitespace-nowrap">
            Draft prompt ≈{' '}
            <span className="text-[#B58A58] font-semibold">
              {formatTokenCount(estimate ? estimate.search_prompt_tokens : liveLocalPromptTokens)}
            </span>{' '}
            tokens
          </div>
        </div>

        {/* Quick-Fill Technical Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10.5px] text-[#8795A2] mr-1">Quick queries:</span>
          {QUICK_SEARCH_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset)}
              className="rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1 font-mono text-[11px] text-[#AEB9C4] hover:border-[#B58A58]/70 hover:text-[#F0F0ED] transition cursor-pointer whitespace-nowrap"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Primary Query Input */}
        <div className="space-y-1.5">
          <label
            htmlFor="auto-search-query-input"
            className="block font-mono text-[10.5px] text-[#AEB9C4]"
          >
            Technical Search Query (ECU Pinout, Sensor Spec, Waveform, DTC, or Procedure)
          </label>
          <input
            id="auto-search-query-input"
            data-testid="scraper-auto-search-input"
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setEstimate(null);
            }}
            placeholder="e.g. Toyota Hilux 1GD-FTV Denso ECM pinout SCV resistance & P0088 diagnostic steps"
            className="w-full rounded-lg border border-[#384550] bg-[#111820] px-3.5 py-2.5 text-sm text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
          />
        </div>

        {/* Optional Vehicle Context + Pipeline Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <label htmlFor="auto-search-make" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Vehicle Make (Optional)
            </label>
            <input
              id="auto-search-make"
              type="text"
              value={vehicleMake}
              onChange={(e) => setVehicleMake(e.target.value)}
              placeholder="Toyota, Honda, Isuzu..."
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="auto-search-model" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Model (Optional)
            </label>
            <input
              id="auto-search-model"
              type="text"
              value={vehicleModel}
              onChange={(e) => setVehicleModel(e.target.value)}
              placeholder="Corolla, Civic, D-Max..."
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="auto-search-year" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Model Year (Optional)
            </label>
            <input
              id="auto-search-year"
              type="number"
              min={1980}
              max={2030}
              value={vehicleYear}
              onChange={(e) => setVehicleYear(e.target.value)}
              placeholder="2019"
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 font-mono text-xs text-[#F0F0ED] placeholder-[#8795A2] tabular-nums focus:border-[#B58A58] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="auto-search-engine" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Engine Code (Optional)
            </label>
            <input
              id="auto-search-engine"
              type="text"
              value={engineCode}
              onChange={(e) => setEngineCode(e.target.value)}
              placeholder="2ZR-FE, 4JJ1-TCX..."
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 font-mono text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <label htmlFor="auto-search-scope" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Extraction Scope
            </label>
            <select
              id="auto-search-scope"
              value={extractMode}
              onChange={(e) => setExtractMode(e.target.value as ScraperExtractMode)}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
            >
              <option value="all_categories">All 7 Technical Categories</option>
              <option value="single_category">Single Target Category</option>
            </select>
          </div>
          <div>
            <label htmlFor="auto-search-category" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Target Category
            </label>
            <select
              id="auto-search-category"
              disabled={extractMode !== 'single_category'}
              value={targetRecordType}
              onChange={(e) => setTargetRecordType(e.target.value as ScraperRecordType)}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] disabled:opacity-50 focus:border-[#B58A58] focus:outline-none cursor-pointer"
            >
              {SCRAPER_RECORD_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {SCRAPER_RECORD_TYPE_LABELS[rt]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="auto-search-sources" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Max Discovered Sources
            </label>
            <select
              id="auto-search-sources"
              value={maxSources}
              onChange={(e) => setMaxSources(Number(e.target.value))}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 font-mono text-xs text-[#F0F0ED] tabular-nums focus:border-[#B58A58] focus:outline-none cursor-pointer"
            >
              {[3, 5, 6, 8, 10].map((n) => (
                <option key={n} value={n}>
                  Up to {n} sources
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="auto-search-budget" className="block font-mono text-[10px] text-[#8795A2] mb-1">
              Per-Run Token Budget Cap
            </label>
            <select
              id="auto-search-budget"
              value={tokenBudget}
              onChange={(e) => setTokenBudget(e.target.value)}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 font-mono text-xs text-[#F0F0ED] tabular-nums focus:border-[#B58A58] focus:outline-none cursor-pointer"
            >
              <option value="unlimited">Unlimited (Metered Only)</option>
              <option value="4000">4,000 tokens max</option>
              <option value="8000">8,000 tokens max</option>
              <option value="12000">12,000 tokens max</option>
              <option value="24000">24,000 tokens max</option>
            </select>
          </div>
        </div>

        {/* Toggles + Action Buttons */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-[#303D48]">
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#AEB9C4]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoIngest}
                onChange={(e) => setAutoIngest(e.target.checked)}
                className="rounded border-[#384550] bg-[#111820] accent-[#B58A58]"
              />
              <span>Auto-ingest verified records</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoQueueDiscoveredUrls}
                onChange={(e) => setAutoQueueDiscoveredUrls(e.target.checked)}
                className="rounded border-[#384550] bg-[#111820] accent-[#4D9A78]"
              />
              <span>Auto-queue OEM-allowlisted URLs</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="scraper-estimate-tokens-btn"
              disabled={query.trim().length < 3 || busyAction !== null}
              onClick={handleEstimateTokens}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#111820] px-3.5 py-2 font-mono text-xs text-[#AEB9C4] hover:border-[#B8C1CA]/70 hover:text-[#F0F0ED] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Calculator className="h-3.5 w-3.5 text-[#B8C1CA]" />
              <span>{busyAction === 'estimate' ? 'Counting…' : 'Count Prompt Tokens'}</span>
            </button>
            <button
              type="submit"
              data-testid="scraper-run-auto-search-btn"
              disabled={query.trim().length < 3 || offlineMode || busyAction !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#B58A58]/70 bg-[#263440] px-4 py-2 font-mono text-xs font-semibold text-[#F0F0ED] hover:bg-[#303D48] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5 text-[#B58A58]" />
              <span>
                {busyAction === 'search'
                  ? 'Searching & Metering…'
                  : offlineMode
                  ? 'Offline Mode Active'
                  : 'Run Automated AI Search'}
              </span>
            </button>
          </div>
        </div>

        {/* Pre-Flight Exact Token Estimate Strip */}
        {estimate && (
          <div
            data-testid="scraper-preflight-estimate"
            className="rounded-lg border border-[#384550] bg-[#111820] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px] tabular-nums"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#AEB9C4]">
              <span>
                Model <strong className="text-[#F0F0ED]">{estimate.model}</strong>
              </span>
              <span aria-hidden="true" className="text-[#384550]">·</span>
              <span>
                Exact Search Prompt{' '}
                <strong className="text-[#B58A58]">
                  {formatTokenCount(estimate.search_prompt_tokens)} tok
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#384550]">·</span>
              <span>
                Projected 2-Stage Range{' '}
                <strong className="text-[#4D9A78]">
                  {formatTokenCount(estimate.estimated_total_run_tokens_low)}–
                  {formatTokenCount(estimate.estimated_total_run_tokens_high)} tok
                </strong>
              </span>
            </div>
            <span className="text-[#8795A2]">
              {SOURCE_LABELS[estimate.accounting_source] ?? estimate.accounting_source} ·{' '}
              {estimate.latency_ms} ms
            </span>
          </div>
        )}
      </form>

      {/* Latest / Selected Automated Search Run Inspector */}
      {selectedRun && (
        <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4 space-y-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#AEB9C4]">
                <span
                  className={
                    selectedRun.status === 'completed'
                      ? 'text-[#4D9A78] font-semibold'
                      : selectedRun.status === 'partial' || selectedRun.status === 'budget_exceeded'
                      ? 'text-[#D2A052] font-semibold'
                      : 'text-[#CF6464] font-semibold'
                  }
                >
                  {selectedRun.status.toUpperCase()}
                </span>
                <span aria-hidden="true">·</span>
                <span>Run {selectedRun.run_id}</span>
                <span aria-hidden="true">·</span>
                <span>{new Date(selectedRun.completed_at).toLocaleString()}</span>
              </div>
              <h4 className="text-sm font-bold text-[#F0F0ED]">{selectedRun.query}</h4>
              <p className="text-xs text-[#AEB9C4] leading-relaxed max-w-4xl">
                {selectedRun.summary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selectedRun.saved_record_ids.length > 0 && (
                <button
                  type="button"
                  onClick={() => onJumpToTab('RECORDS')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#4D9A78]/55 bg-[#4D9A78]/15 px-3 py-1.5 font-mono text-xs text-[#7BC4A3] hover:bg-[#4D9A78]/25 cursor-pointer whitespace-nowrap"
                >
                  <Database className="h-3.5 w-3.5" />
                  <span>View {selectedRun.saved_record_ids.length} Saved Record(s)</span>
                </button>
              )}
              {selectedRun.quarantined_count > 0 && (
                <button
                  type="button"
                  onClick={() => onJumpToTab('QUARANTINE')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D2A052]/55 bg-[#D2A052]/10 px-3 py-1.5 font-mono text-xs text-[#E4BA75] cursor-pointer whitespace-nowrap"
                >
                  <span>Review {selectedRun.quarantined_count} Quarantined</span>
                </button>
              )}
            </div>
          </div>

          {/* Search Queries Executed by Grounding */}
          {selectedRun.search_queries_executed.length > 0 && (
            <div className="text-xs text-[#AEB9C4] font-mono">
              <span className="text-[#8795A2]">Web queries executed: </span>
              {selectedRun.search_queries_executed.join(' · ')}
            </div>
          )}

          {/* Per-Stage Exact Token Accounting Table for This Run */}
          <div className="border-t border-[#303D48] pt-3 space-y-2">
            <div className="flex items-center justify-between font-mono text-[11px] text-[#AEB9C4]">
              <span>Per-Stage Exact Token Breakdown (This Run)</span>
              <span className="tabular-nums text-[#B58A58] font-semibold">
                Billed Total: {formatTokenCount(selectedRun.token_totals.total_tokens)} tokens
              </span>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#384550]">
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                  <tr>
                    <th className="px-3 py-2">Pipeline Stage</th>
                    <th className="px-3 py-2">Model</th>
                    <th className="px-3 py-2 text-right">Prompt</th>
                    <th className="px-3 py-2 text-right">Output</th>
                    <th className="px-3 py-2 text-right">Thinking</th>
                    <th className="px-3 py-2 text-right">Search/Tool</th>
                    <th className="px-3 py-2 text-right">Cached</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#303D48]">
                  {selectedRun.token_stages.map((st, idx) => (
                    <tr key={`${st.stage}-${idx}`} className="hover:bg-[#202B35]">
                      <td className="px-3 py-2 text-[#F0F0ED]">
                        {STAGE_LABELS[st.stage] ?? st.stage}
                      </td>
                      <td className="px-3 py-2 text-[#AEB9C4]">{st.model}</td>
                      <td className="px-3 py-2 text-right text-[#AEB9C4]">
                        {formatTokenCount(st.prompt_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#AEB9C4]">
                        {formatTokenCount(st.candidates_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#D2A052]">
                        {formatTokenCount(st.thoughts_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#6D9FC4]">
                        {formatTokenCount(st.tool_use_prompt_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#8795A2]">
                        {formatTokenCount(st.cached_content_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[#4D9A78]">
                        {formatTokenCount(st.total_tokens)}
                      </td>
                      <td className="px-3 py-2 text-[#8795A2]">
                        {SOURCE_LABELS[st.accounting_source] ?? st.accounting_source}
                      </td>
                      <td className="px-3 py-2 text-right text-[#8795A2]">{st.latency_ms} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Discovered Web Sources Table */}
          <div className="border-t border-[#303D48] pt-3 space-y-2">
            <div className="flex items-center justify-between font-mono text-[11px] text-[#AEB9C4]">
              <span>Discovered Web Sources ({selectedRun.discovered_sources.length})</span>
              <span>SSRF-validated · OEM registry checked</span>
            </div>
            {selectedRun.discovered_sources.length === 0 ? (
              <p className="text-xs text-[#8795A2] font-mono py-2">
                No public web URLs were returned for this search run.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#384550]">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                    <tr>
                      <th className="px-3 py-2">Source Title &amp; URL</th>
                      <th className="px-3 py-2">Domain</th>
                      <th className="px-3 py-2">Registry Policy</th>
                      <th className="px-3 py-2 text-right">Crawl Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#303D48]">
                    {selectedRun.discovered_sources.map((src) => (
                      <tr key={src.url} className="hover:bg-[#202B35]">
                        <td className="px-3 py-2 max-w-[360px]">
                          <div className="text-[#F0F0ED] truncate" title={src.title}>
                            {src.title}
                          </div>
                          {isSafeHttpUrl(src.url) && (
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10.5px] text-[#B58A58] hover:underline truncate max-w-full"
                            >
                              <span className="truncate">{src.url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[#AEB9C4]">{src.domain}</td>
                        <td className="px-3 py-2">
                          {src.oem_authorized ? (
                            <span className="inline-flex items-center gap-1 text-[#4D9A78]">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>OEM Allowlisted</span>
                            </span>
                          ) : (
                            <span className="text-[#D2A052]">External Reference</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {src.queued_job_id ? (
                            <button
                              type="button"
                              onClick={() => onJumpToTab('QUEUE')}
                              className="inline-flex items-center gap-1 text-[#4D9A78] hover:underline cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>In Queue</span>
                            </button>
                          ) : src.oem_authorized ? (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleQueueDiscoveredSource(src, false)}
                              className="inline-flex items-center gap-1 rounded border border-[#B58A58]/60 bg-[#263440] px-2.5 py-1 text-[10.5px] text-[#F0F0ED] hover:bg-[#303D48] disabled:opacity-50 cursor-pointer"
                            >
                              <Plus className="h-3 w-3 text-[#B58A58]" />
                              <span>Queue Crawl</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleQueueDiscoveredSource(src, true)}
                              className="inline-flex items-center gap-1 rounded border border-[#384550] bg-[#111820] px-2.5 py-1 text-[10.5px] text-[#AEB9C4] hover:border-[#4D9A78]/60 hover:text-[#7BC4A3] disabled:opacity-50 cursor-pointer"
                            >
                              <Globe className="h-3 w-3" />
                              <span>Allowlist &amp; Queue</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cumulative AI Scraper Token Accounting Ledger */}
      <div
        data-testid="scraper-token-ledger-panel"
        className="rounded-xl border border-[#384550] bg-[#18222C] p-4 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#F0F0ED] flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#4D9A78]" />
              <span>AI Scraper Token Accounting Ledger</span>
            </h3>
            <p className="text-xs text-[#AEB9C4] mt-0.5 font-mono tabular-nums">
              {tokenLedger.total_runs} run(s) · {tokenLedger.total_api_calls} billed AI call(s) · Cached{' '}
              {formatTokenCount(tokenLedger.cached_content_tokens)} tok
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="scraper-export-tokens-csv-btn"
              disabled={busyAction !== null}
              onClick={handleExportTokensCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#111820] px-3 py-1.5 font-mono text-xs text-[#AEB9C4] hover:border-[#B58A58]/70 hover:text-[#F0F0ED] cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-[#B58A58]" />
              <span>Export Token CSV</span>
            </button>
            {!confirmReset ? (
              <button
                type="button"
                disabled={tokenLedger.grand_total_tokens === 0 || busyAction !== null}
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#111820] px-3 py-1.5 font-mono text-xs text-[#AEB9C4] hover:border-[#CF6464]/60 hover:text-[#E59292] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Counter</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 font-mono text-xs">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleResetLedger}
                  className="rounded-lg border border-[#CF6464]/60 bg-[#CF6464]/15 px-2.5 py-1.5 text-[#E59292] hover:bg-[#CF6464]/25 cursor-pointer"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[#AEB9C4] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 5-Column Cumulative Token Counters (Hairline Dividers, Zero Nested Cards) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#303D48] rounded-lg border border-[#384550] bg-[#111820]">
          <LedgerStat
            label="Grand Total Tokens"
            value={formatTokenCount(tokenLedger.grand_total_tokens)}
            accent="text-[#4D9A78]"
          />
          <LedgerStat
            label="Prompt (Input)"
            value={formatTokenCount(tokenLedger.prompt_tokens)}
            accent="text-[#B58A58]"
          />
          <LedgerStat
            label="Candidates (Output)"
            value={formatTokenCount(tokenLedger.candidates_tokens)}
            accent="text-[#F0F0ED]"
          />
          <LedgerStat
            label="Thinking / Reasoning"
            value={formatTokenCount(tokenLedger.thoughts_tokens)}
            accent="text-[#D2A052]"
          />
          <LedgerStat
            label="Search / Tool Prompt"
            value={formatTokenCount(tokenLedger.tool_use_prompt_tokens)}
            accent="text-[#6D9FC4]"
          />
        </div>

        {/* Per-Model & Per-Stage Breakdowns */}
        {(modelEntries.length > 0 || stageEntries.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="font-mono text-[10.5px] text-[#8795A2]">Usage by Model</div>
              <div className="overflow-x-auto rounded-lg border border-[#384550]">
                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                  <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                    <tr>
                      <th className="px-3 py-1.5">Model</th>
                      <th className="px-3 py-1.5 text-right">Calls</th>
                      <th className="px-3 py-1.5 text-right">Prompt</th>
                      <th className="px-3 py-1.5 text-right">Output</th>
                      <th className="px-3 py-1.5 text-right">Think</th>
                      <th className="px-3 py-1.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#303D48]">
                    {modelEntries.map(([model, acc]) => (
                      <tr key={model}>
                        <td className="px-3 py-1.5 text-[#F0F0ED]">{model}</td>
                        <td className="px-3 py-1.5 text-right text-[#AEB9C4]">{acc.calls}</td>
                        <td className="px-3 py-1.5 text-right text-[#AEB9C4]">
                          {formatTokenCount(acc.prompt_tokens)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-[#AEB9C4]">
                          {formatTokenCount(acc.candidates_tokens)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-[#D2A052]">
                          {formatTokenCount(acc.thoughts_tokens)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold text-[#4D9A78]">
                          {formatTokenCount(acc.total_tokens)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[10.5px] text-[#8795A2]">Usage by Pipeline Stage</div>
              <div className="overflow-x-auto rounded-lg border border-[#384550]">
                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                  <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                    <tr>
                      <th className="px-3 py-1.5">Stage</th>
                      <th className="px-3 py-1.5 text-right">Calls</th>
                      <th className="px-3 py-1.5 text-right">Total Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#303D48]">
                    {stageEntries.map(([stage, acc]) => (
                      <tr key={stage}>
                        <td className="px-3 py-1.5 text-[#F0F0ED]">
                          {STAGE_LABELS[stage] ?? stage}
                        </td>
                        <td className="px-3 py-1.5 text-right text-[#AEB9C4]">{acc.calls}</td>
                        <td className="px-3 py-1.5 text-right font-semibold text-[#B58A58]">
                          {formatTokenCount(acc.total_tokens)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Recent Metered Token Events Audit Log */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8795A2]">
            <span>Recent Metered Token Events ({tokenLedger.recent_events.length})</span>
            {runs.length > 1 && (
              <div className="flex items-center gap-2">
                <label htmlFor="auto-search-history-select">Inspect Run:</label>
                <select
                  id="auto-search-history-select"
                  value={selectedRun?.run_id ?? ''}
                  onChange={(e) => setActiveRunId(e.target.value)}
                  className="rounded border border-[#384550] bg-[#111820] px-2 py-0.5 text-[11px] text-[#F0F0ED]"
                >
                  {runs.map((r) => (
                    <option key={r.run_id} value={r.run_id}>
                      {r.query.slice(0, 44)} ({formatTokenCount(r.token_totals.total_tokens)} tok)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="overflow-x-auto rounded-lg border border-[#384550]">
            <table className="w-full text-left font-mono text-[11px] tabular-nums">
              <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                <tr>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Stage</th>
                  <th className="px-3 py-2">Query</th>
                  <th className="px-3 py-2 text-right">Prompt</th>
                  <th className="px-3 py-2 text-right">Output</th>
                  <th className="px-3 py-2 text-right">Think</th>
                  <th className="px-3 py-2 text-right">Tool</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#303D48]">
                {tokenLedger.recent_events.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-[#8795A2]">
                      No AI scraper tokens consumed yet. Run an Automated AI Web Search above or enable AI-Assisted Extraction in the Queue tab to meter every token live.
                    </td>
                  </tr>
                ) : (
                  tokenLedger.recent_events.slice(0, 20).map((ev) => (
                    <tr key={ev.event_id} className="hover:bg-[#202B35]">
                      <td className="px-3 py-2 text-[#8795A2] whitespace-nowrap">
                        {new Date(ev.created_at).toLocaleTimeString()}
                      </td>
                      <td className="px-3 py-2 text-[#AEB9C4] whitespace-nowrap">
                        {STAGE_LABELS[ev.stage] ?? ev.stage}
                      </td>
                      <td className="px-3 py-2 text-[#F0F0ED] max-w-[260px] truncate" title={ev.query}>
                        {ev.query}
                      </td>
                      <td className="px-3 py-2 text-right text-[#AEB9C4]">
                        {formatTokenCount(ev.prompt_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#AEB9C4]">
                        {formatTokenCount(ev.candidates_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#D2A052]">
                        {formatTokenCount(ev.thoughts_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#6D9FC4]">
                        {formatTokenCount(ev.tool_use_prompt_tokens)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[#4D9A78]">
                        {formatTokenCount(ev.total_tokens)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

function LedgerStat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="px-3.5 py-2.5">
      <div className="font-mono text-[10px] text-[#8795A2]">{label}</div>
      <div className={`mt-1 font-mono text-lg font-bold tabular-nums ${accent}`}>{value}</div>
    </div>
  );
}
