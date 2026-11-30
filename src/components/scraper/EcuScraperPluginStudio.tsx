/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Database,
  FileSpreadsheet,
  Globe,
  ListChecks,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  AutoSearchRunResult,
  AutomotiveScraperRecord,
  CsvDatabaseTree,
  DuplicateFlagStatus,
  DuplicateSimilarityFlagWithRecords,
  OemRegistryEntry,
  QuarantineItem,
  ScrapeJob,
  ScraperAnalyticsSummary,
  ScraperOverviewStats,
  ScraperTokenLedger,
  SpecConflict,
} from '../../types/scraperPlugin';
import {
  fetchAutoSearchHistory,
  fetchCsvDatabaseTree,
  fetchDuplicateSimilarityFlags,
  fetchOemRegistry,
  fetchQuarantineQueue,
  fetchScrapeJobs,
  fetchScraperAnalytics,
  fetchScraperOverview,
  fetchScraperRecords,
  fetchSpecConflicts,
  resolveDuplicateFlagEntry,
  triggerDuplicateDatabaseScan,
} from '../../services/scraperPluginClient';
import { subscribeOneClickScraper } from '../../services/oneClickScraperBus';
import {
  DEFAULT_OEM_REGISTRY_ENTRIES,
  INITIAL_QUARANTINE_ITEMS,
  INITIAL_SCRAPER_CONFLICTS,
  INITIAL_SCRAPER_HISTORY_RUNS,
  INITIAL_SCRAPER_RECORDS,
} from '../../data/scraperPluginSeed';
import { createEmptyTokenLedger, formatTokenCount } from '../../utils/scraper/tokenCounter';
import { ScraperAutoSearchTab } from './ScraperAutoSearchTab';
import { ScraperAnalyticsTab } from './ScraperAnalyticsTab';
import { ScraperRecordsExplorerTab } from './ScraperRecordsExplorerTab';
import { ScraperQueueTab } from './ScraperQueueTab';
import { ScraperOemRegistryTab } from './ScraperOemRegistryTab';
import { ScraperQuarantineTab } from './ScraperQuarantineTab';
import { ScraperCsvExplorerTab } from './ScraperCsvExplorerTab';
import { DuplicateAlertBanner, DuplicateReviewDrawer } from './DuplicateReviewDrawer';

export type ScraperStudioTab =
  | 'AUTO_SEARCH'
  | 'ANALYTICS'
  | 'RECORDS'
  | 'QUEUE'
  | 'OEM_REGISTRY'
  | 'QUARANTINE'
  | 'CSV_DATABASE';

interface EcuScraperPluginStudioProps {
  onSelectVehicleContext?: (make: string, model: string) => void;
  externalRefreshNonce?: number;
  openDuplicateDrawerNonce?: number;
  onHistoryCountChange?: (count: number) => void;
}

export const EcuScraperPluginStudio: React.FC<EcuScraperPluginStudioProps> = ({
  onSelectVehicleContext,
  externalRefreshNonce = 0,
  openDuplicateDrawerNonce = 0,
  onHistoryCountChange,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<ScraperStudioTab>('AUTO_SEARCH');
  const [loading, setLoading] = useState(true);
  const [loadNotice, setLoadNotice] = useState<string | null>(null);

  const [overview, setOverview] = useState<ScraperOverviewStats | null>(null);
  const [records, setRecords] = useState<AutomotiveScraperRecord[]>(INITIAL_SCRAPER_RECORDS);
  const [jobs, setJobs] = useState<ScrapeJob[]>([]);
  const [offlineMode, setOfflineMode] = useState(false);
  const [domains, setDomains] = useState<OemRegistryEntry[]>(DEFAULT_OEM_REGISTRY_ENTRIES);
  const [quarantine, setQuarantine] = useState<QuarantineItem[]>(INITIAL_QUARANTINE_ITEMS);
  const [conflicts, setConflicts] = useState<SpecConflict[]>(INITIAL_SCRAPER_CONFLICTS);
  const [csvTree, setCsvTree] = useState<CsvDatabaseTree | null>(null);
  const [autoSearchRuns, setAutoSearchRuns] = useState<AutoSearchRunResult[]>(
    INITIAL_SCRAPER_HISTORY_RUNS
  );
  const [tokenLedger, setTokenLedger] = useState<ScraperTokenLedger>(() => createEmptyTokenLedger());
  const [analytics, setAnalytics] = useState<ScraperAnalyticsSummary | null>(null);
  const [duplicateItems, setDuplicateItems] = useState<DuplicateSimilarityFlagWithRecords[]>([]);
  const [duplicateThresholdPct, setDuplicateThresholdPct] = useState<number>(75);
  const [duplicateLastScannedAt, setDuplicateLastScannedAt] = useState<string | null>(null);
  const [scanningDuplicates, setScanningDuplicates] = useState(false);
  const [duplicateDrawerOpen, setDuplicateDrawerOpen] = useState(false);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setLoadNotice(null);
    try {
      const [ov, recList, jobRes, doms, quar, conf, tree, autoHist, analyticsData, dupData] =
        await Promise.all([
          fetchScraperOverview(),
          fetchScraperRecords(),
          fetchScrapeJobs(),
          fetchOemRegistry(),
          fetchQuarantineQueue('all'),
          fetchSpecConflicts(),
          fetchCsvDatabaseTree(),
          fetchAutoSearchHistory(),
          fetchScraperAnalytics(),
          fetchDuplicateSimilarityFlags('open'),
        ]);
      setOverview(ov);
      setRecords(recList);
      setJobs(jobRes.jobs);
      setOfflineMode(jobRes.offlineMode);
      setDomains(doms);
      setQuarantine(quar);
      setConflicts(conf);
      setCsvTree(tree);
      setAutoSearchRuns(autoHist.runs);
      setTokenLedger(autoHist.tokenLedger);
      setAnalytics(analyticsData);
      setDuplicateItems(dupData.items);
      setDuplicateThresholdPct(dupData.thresholdPercent);
      setDuplicateLastScannedAt(dupData.lastScannedAt);
      onHistoryCountChange?.(autoHist.runs.length);
    } catch (err) {
      setLoadNotice(
        err instanceof Error
          ? `Showing built-in OEM seed snapshot (${err.message}).`
          : 'Showing built-in OEM seed snapshot while backend sync reconnects.'
      );
    } finally {
      setLoading(false);
    }
  }, [onHistoryCountChange]);

  const handleRescanDuplicates = useCallback(async () => {
    setScanningDuplicates(true);
    try {
      const res = await triggerDuplicateDatabaseScan(0.75);
      setDuplicateItems(res.items);
      setDuplicateThresholdPct(res.thresholdPercent);
      setDuplicateLastScannedAt(res.lastScannedAt);
      setOverview(res.overview);
      const latestAnalytics = await fetchScraperAnalytics().catch(() => null);
      if (latestAnalytics) setAnalytics(latestAnalytics);
    } finally {
      setScanningDuplicates(false);
    }
  }, []);

  const handleResolveDuplicateFlag = useCallback(
    async (flagId: string, action: Exclude<DuplicateFlagStatus, 'open'>) => {
      const res = await resolveDuplicateFlagEntry(flagId, action);
      setDuplicateItems(res.duplicates.items);
      setOverview(res.overview);
      await refreshAll();
    },
    [refreshAll]
  );

  const lastSyncedNonceRef = useRef<number>(0);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll, externalRefreshNonce]);

  useEffect(() => {
    if (openDuplicateDrawerNonce > 0) {
      setDuplicateDrawerOpen(true);
    }
  }, [openDuplicateDrawerNonce]);

  useEffect(() => {
    return subscribeOneClickScraper((bus) => {
      if (bus.lastCompletedNonce > 0 && bus.lastCompletedNonce !== lastSyncedNonceRef.current) {
        lastSyncedNonceRef.current = bus.lastCompletedNonce;
        void refreshAll();
      }
    });
  }, [refreshAll]);

  const metrics = {
    totalRecords: overview?.total_records ?? records.length,
    oemVerified:
      overview?.oem_verified_records ??
      records.filter((r) => r.source.source_tier === 'oem_verified').length,
    authorizedDomains:
      overview?.authorized_domains ?? domains.filter((d) => d.enabled).length,
    pendingQuarantine:
      overview?.quarantine_pending ??
      quarantine.filter((q) => q.status === 'pending').length,
    openConflicts:
      overview?.open_conflicts ?? conflicts.filter((c) => c.status === 'open').length,
    aiTotalTokens: overview?.ai_total_tokens ?? tokenLedger.grand_total_tokens,
    aiPromptTokens: overview?.ai_prompt_tokens ?? tokenLedger.prompt_tokens,
    aiOutputTokens: overview?.ai_output_tokens ?? tokenLedger.candidates_tokens,
    aiThoughtsTokens: overview?.ai_thoughts_tokens ?? tokenLedger.thoughts_tokens,
    aiToolTokens: overview?.ai_tool_tokens ?? tokenLedger.tool_use_prompt_tokens,
  };

  const tabs: ReadonlyArray<{
    id: ScraperStudioTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    count?: number | string;
  }> = [
    {
      id: 'AUTO_SEARCH',
      label: 'AI Auto-Search',
      icon: Search,
      count: `${formatTokenCount(metrics.aiTotalTokens)} tok`,
    },
    {
      id: 'ANALYTICS',
      label: 'Analytics',
      icon: BarChart3,
    },
    { id: 'RECORDS', label: 'Records', icon: Database, count: metrics.totalRecords },
    { id: 'QUEUE', label: 'Queue & CSV', icon: ListChecks, count: jobs.length },
    { id: 'OEM_REGISTRY', label: 'OEM Registry', icon: Globe, count: metrics.authorizedDomains },
    {
      id: 'QUARANTINE',
      label: 'Quarantine',
      icon: ShieldAlert,
      count: metrics.pendingQuarantine + metrics.openConflicts,
    },
    {
      id: 'CSV_DATABASE',
      label: 'CSV & ZIP',
      icon: FileSpreadsheet,
      count: csvTree?.total_files,
    },
  ];

  return (
    <div data-testid="ecu-scraper-plugin-studio" className="space-y-4 pb-12">
      {/* Telemetry Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <MetricTile
          label="AI Scraper Tokens"
          value={formatTokenCount(metrics.aiTotalTokens)}
          sub={`In ${formatTokenCount(metrics.aiPromptTokens)} · Out ${formatTokenCount(metrics.aiOutputTokens)} · Think ${formatTokenCount(metrics.aiThoughtsTokens)}`}
          accent="text-[#4D9A78]"
          testId="scraper-metric-total-tokens"
        />
        <MetricTile
          label="Verified Records"
          value={String(metrics.totalRecords)}
          sub="7 technical categories"
          accent="text-[#6D9FC4]"
        />
        <MetricTile
          label="OEM Verified"
          value={String(metrics.oemVerified)}
          sub="High-confidence sources"
          accent="text-[#4D9A78]"
        />
        <MetricTile
          label="Authorized Domains"
          value={String(metrics.authorizedDomains)}
          sub="Allowlist governance"
          accent="text-[#B8C1CA]"
        />
        <MetricTile
          label="Pending Quarantine"
          value={String(metrics.pendingQuarantine)}
          sub="Placeholder / schema guard"
          accent={metrics.pendingQuarantine > 0 ? 'text-[#D2A052]' : 'text-[#4D9A78]'}
        />
        <MetricTile
          label="Open Conflicts"
          value={String(metrics.openConflicts)}
          sub="Cross-source review"
          accent={metrics.openConflicts > 0 ? 'text-[#CF6464]' : 'text-[#4D9A78]'}
        />
      </div>

      {/* Sub-Navigation Bar */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#384550] bg-[#18222C] p-2">
        <div
          role="tablist"
          aria-label="ECU Scraper Master Plugins Sections"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`scraper-tab-${tab.id.toLowerCase()}`}
                aria-selected={isActive}
                onClick={() => setActiveSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-xs transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70 font-semibold'
                    : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent hover:border-[#384550]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-[#B58A58]' : ''}`} />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="tabular-nums text-[10.5px] text-[#8795A2]">({tab.count})</span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void refreshAll()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-3 py-1.5 font-mono text-[11px] text-[#F0F0ED] hover:border-[#B58A58]/60 cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#B58A58]' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      {loadNotice && (
        <div className="rounded-lg border border-[#D2A052]/50 bg-[#2A2318] px-3.5 py-2 font-mono text-xs text-[#E8C98C]">
          {loadNotice}
        </div>
      )}

      {/* Background Content-Similarity Alert Banner ("Identify Duplicates") */}
      <DuplicateAlertBanner
        openCount={duplicateItems.length}
        thresholdPercent={duplicateThresholdPct}
        scanning={scanningDuplicates}
        onIdentifyDuplicates={() => setDuplicateDrawerOpen(true)}
        onRescanDatabase={handleRescanDuplicates}
      />

      {activeSubTab === 'AUTO_SEARCH' && (
        <ScraperAutoSearchTab
          runs={autoSearchRuns}
          tokenLedger={tokenLedger}
          offlineMode={offlineMode}
          onRefreshAll={refreshAll}
          onJumpToTab={(target) => setActiveSubTab(target)}
        />
      )}

      {activeSubTab === 'ANALYTICS' && (
        <ScraperAnalyticsTab
          analytics={analytics}
          records={records}
          quarantine={quarantine}
          duplicateFlags={duplicateItems.map((d) => d.flag)}
          savedHistoryRuns={autoSearchRuns.length}
          scanningDuplicates={scanningDuplicates}
          onOpenDuplicateDrawer={() => setDuplicateDrawerOpen(true)}
          onTriggerDuplicateScan={handleRescanDuplicates}
        />
      )}

      {activeSubTab === 'RECORDS' && (
        <ScraperRecordsExplorerTab
          records={records}
          loading={loading}
          onSelectVehicleContext={onSelectVehicleContext}
        />
      )}

      {activeSubTab === 'QUEUE' && (
        <ScraperQueueTab
          jobs={jobs}
          offlineMode={offlineMode}
          onRefreshAll={refreshAll}
        />
      )}

      {activeSubTab === 'OEM_REGISTRY' && (
        <ScraperOemRegistryTab domains={domains} onRefreshAll={refreshAll} />
      )}

      {activeSubTab === 'QUARANTINE' && (
        <ScraperQuarantineTab
          quarantine={quarantine}
          conflicts={conflicts}
          onRefreshAll={refreshAll}
        />
      )}

      {activeSubTab === 'CSV_DATABASE' && <ScraperCsvExplorerTab tree={csvTree} />}

      {/* Side-by-Side Duplicate Review Drawer */}
      <DuplicateReviewDrawer
        isOpen={duplicateDrawerOpen}
        items={duplicateItems}
        thresholdPercent={duplicateThresholdPct}
        lastScannedAt={duplicateLastScannedAt}
        scanning={scanningDuplicates}
        onClose={() => setDuplicateDrawerOpen(false)}
        onRescanDatabase={handleRescanDuplicates}
        onResolveFlag={handleResolveDuplicateFlag}
      />
    </div>
  );
};

function MetricTile({
  label,
  value,
  sub,
  accent,
  testId,
}: {
  label: string;
  value: string;
  sub: string;
  accent: string;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className="rounded-xl border border-[#384550] bg-[#18222C] px-3.5 py-3">
      <div className="font-mono text-[10px] tracking-wide text-[#8795A2]">{label}</div>
      <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${accent}`}>{value}</div>
      <div className="mt-0.5 text-[11px] text-[#AEB9C4] truncate" title={sub}>
        {sub}
      </div>
    </div>
  );
}
