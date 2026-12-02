/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  AutoScraperRotationStatus,
  AutoSearchRunResult,
  AutomotiveScraperRecord,
  CsvDatabaseTree,
  CsvFilePreview,
  DuplicateFlagStatus,
  DuplicateSimilarityFlag,
  DuplicateSimilarityFlagWithRecords,
  OemRegistryEntry,
  PaginatedScraperHistoryResponse,
  QuarantineItem,
  ScrapeJob,
  ScraperAnalyticsSummary,
  ScraperExtractMode,
  ScraperJsonArchiveDocument,
  ScraperJsonArchiveEntry,
  ScraperOverviewStats,
  ScraperRecordType,
  ScraperSourceTier,
  ScraperTokenLedger,
  SpecConflict,
  TokenUsageBreakdown,
} from '../types/scraperPlugin';
import {
  buildAdminApiHeaders,
  buildUnifiedApiHeaders,
  inspectAndHandleTrialErrorPayload,
} from './trialPinClientService';

const BASE = '/api/scraper-plugin';

async function scraperRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: unknown;
    adminOnly?: boolean;
  } = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const headerBuilder = options.adminOnly ? buildAdminApiHeaders : buildUnifiedApiHeaders;
  const headers = await headerBuilder({
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
  });

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
  };

  inspectAndHandleTrialErrorPayload(res.status, data);

  if (!res.ok) {
    throw new Error(data.error || `Scraper plugin request failed (${res.status})`);
  }

  return data;
}

export async function fetchScraperOverview(): Promise<ScraperOverviewStats> {
  const res = await scraperRequest<{ overview: ScraperOverviewStats }>('/overview');
  return res.overview;
}

export async function fetchScraperRecords(params?: {
  type?: ScraperRecordType | 'all';
  q?: string;
}): Promise<AutomotiveScraperRecord[]> {
  const qs = new URLSearchParams();
  if (params?.type && params.type !== 'all') qs.set('type', params.type);
  if (params?.q && params.q.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await scraperRequest<{ records: AutomotiveScraperRecord[] }>(`/records${suffix}`);
  return res.records;
}

export async function extractRecordsFromManualContent(payload: {
  rawContent: string;
  sourceUrl?: string;
  documentTitle?: string;
  sourceName?: string;
  sourceTier?: ScraperSourceTier;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
  useAiExtraction?: boolean;
}): Promise<{
  savedRecords: AutomotiveScraperRecord[];
  quarantinedItems: QuarantineItem[];
  tokenUsage?: TokenUsageBreakdown | null;
  tokenLedger?: ScraperTokenLedger;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest('/records/extract-text', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchScrapeJobs(): Promise<{
  jobs: ScrapeJob[];
  offlineMode: boolean;
}> {
  return scraperRequest('/jobs');
}

export async function enqueueSingleScrapeJob(payload: {
  url: string;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
  sourceTier?: ScraperSourceTier;
}): Promise<{ job: ScrapeJob; overview: ScraperOverviewStats }> {
  return scraperRequest('/jobs', {
    method: 'POST',
    body: payload,
  });
}

export async function enqueueBulkScrapeJobs(payload: {
  rawInput?: string;
  urls?: string[];
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
  sourceTier?: ScraperSourceTier;
}): Promise<{
  enqueuedCount: number;
  blockedRegistryCount: number;
  duplicatesSkipped: number;
  invalidSkipped: number;
  jobs: ScrapeJob[];
  overview: ScraperOverviewStats;
}> {
  return scraperRequest('/jobs/bulk', {
    method: 'POST',
    body: payload,
  });
}

export async function runScrapeJobById(jobId: string): Promise<{
  job: ScrapeJob;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest(`/jobs/${encodeURIComponent(jobId)}/run`, {
    method: 'POST',
  });
}

export async function deleteScrapeJobById(jobId: string): Promise<void> {
  await scraperRequest(`/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
}

export async function checkRobotsPolicy(url: string): Promise<{
  allowed: boolean;
  crawlDelay: number | null;
  robotsUrl: string;
  reason: string;
}> {
  return scraperRequest('/robots-check', {
    method: 'POST',
    body: { url },
  });
}

export async function toggleScraperOfflineMode(enabled: boolean): Promise<{
  offlineMode: boolean;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest('/offline-mode', {
    method: 'POST',
    body: { enabled },
  });
}

export async function fetchOemRegistry(): Promise<OemRegistryEntry[]> {
  const res = await scraperRequest<{ entries: OemRegistryEntry[] }>('/oem-registry');
  return res.entries;
}

export async function upsertOemRegistryDomain(payload: {
  domain: string;
  label: string;
  manufacturer_family: string;
  source_tier?: ScraperSourceTier;
  allowed_path_prefixes?: string[];
  requests_per_second?: number;
  crawl_delay_sec?: number | null;
  enabled?: boolean;
  notes?: string;
}): Promise<{ entry: OemRegistryEntry; entries: OemRegistryEntry[] }> {
  return scraperRequest('/oem-registry', {
    method: 'POST',
    body: payload,
    adminOnly: true,
  });
}

export async function deleteOemRegistryDomain(domain: string): Promise<void> {
  await scraperRequest(`/oem-registry/${encodeURIComponent(domain)}`, {
    method: 'DELETE',
    adminOnly: true,
  });
}

export async function testUrlAgainstOemRegistry(url: string): Promise<{
  authorized: boolean;
  entry: OemRegistryEntry | null;
  reason: string;
}> {
  return scraperRequest('/oem-registry/check', {
    method: 'POST',
    body: { url },
  });
}

export async function fetchQuarantineQueue(
  status: 'all' | 'pending' | 'promoted' | 'purged' = 'all'
): Promise<QuarantineItem[]> {
  const res = await scraperRequest<{ items: QuarantineItem[] }>(
    `/quarantine?status=${encodeURIComponent(status)}`
  );
  return res.items;
}

export async function promoteQuarantineEntry(
  quarantineId: string,
  payload?: Record<string, unknown>
): Promise<{
  record: AutomotiveScraperRecord;
  item: QuarantineItem;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest(`/quarantine/${encodeURIComponent(quarantineId)}/promote`, {
    method: 'POST',
    body: payload ? { payload } : {},
    adminOnly: true,
  });
}

export async function purgeQuarantineEntry(quarantineId: string): Promise<void> {
  await scraperRequest(`/quarantine/${encodeURIComponent(quarantineId)}/purge`, {
    method: 'POST',
    adminOnly: true,
  });
}

export async function fetchSpecConflicts(): Promise<SpecConflict[]> {
  const res = await scraperRequest<{ conflicts: SpecConflict[] }>('/conflicts');
  return res.conflicts;
}

export async function resolveSpecConflictEntry(
  conflictId: string,
  resolution: 'resolved_keep_existing' | 'resolved_use_incoming'
): Promise<{ conflict: SpecConflict; overview: ScraperOverviewStats }> {
  return scraperRequest(`/conflicts/${encodeURIComponent(conflictId)}/resolve`, {
    method: 'POST',
    body: { resolution },
    adminOnly: true,
  });
}

export async function fetchCsvDatabaseTree(): Promise<CsvDatabaseTree> {
  const res = await scraperRequest<{ tree: CsvDatabaseTree }>('/csv/tree');
  return res.tree;
}

export async function fetchCsvFilePreview(relativePath: string): Promise<CsvFilePreview> {
  const res = await scraperRequest<{ preview: CsvFilePreview }>(
    `/csv/preview?path=${encodeURIComponent(relativePath)}`
  );
  return res.preview;
}

export async function runQueuedScrapeJobsBatch(): Promise<{
  processedCount: number;
  jobs: ScrapeJob[];
  overview: ScraperOverviewStats;
}> {
  return scraperRequest('/jobs/run-queued', {
    method: 'POST',
  });
}

export interface AutoSearchTokenEstimateResponse {
  model: string;
  search_prompt_tokens: number;
  estimated_stage2_input_tokens: number;
  estimated_total_run_tokens_low: number;
  estimated_total_run_tokens_high: number;
  accounting_source: 'gemini_count_tokens_api' | 'deterministic_bpe_estimate';
  latency_ms: number;
  prompt_preview: string;
}

export async function estimateAutoSearchTokensClient(payload: {
  query: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: number | null;
  engineCode?: string;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
}): Promise<AutoSearchTokenEstimateResponse> {
  const res = await scraperRequest<{ estimate: AutoSearchTokenEstimateResponse }>(
    '/auto-search/estimate-tokens',
    {
      method: 'POST',
      body: payload,
    }
  );
  return res.estimate;
}

export async function runAutomatedAiSearchClient(payload: {
  query: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: number | null;
  engineCode?: string;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
  maxSources?: number;
  autoIngest?: boolean;
  autoQueueDiscoveredUrls?: boolean;
  maxTokenBudget?: number | null;
}): Promise<{
  run: AutoSearchRunResult;
  savedRecords: AutomotiveScraperRecord[];
  quarantinedItems: QuarantineItem[];
  tokenLedger: ScraperTokenLedger;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest('/auto-search', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchAutoSearchHistory(): Promise<{
  runs: AutoSearchRunResult[];
  tokenLedger: ScraperTokenLedger;
}> {
  return scraperRequest('/auto-search/history');
}

export async function fetchScraperTokenLedger(): Promise<ScraperTokenLedger> {
  const res = await scraperRequest<{ tokenLedger: ScraperTokenLedger }>('/token-ledger');
  return res.tokenLedger;
}

export async function resetScraperTokenLedger(): Promise<{
  tokenLedger: ScraperTokenLedger;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest('/token-ledger/reset', {
    method: 'POST',
    adminOnly: true,
  });
}

export async function downloadTokenLedgerCsv(): Promise<void> {
  const headers = await buildUnifiedApiHeaders({
    Accept: 'text/csv',
  });
  const res = await fetch(`${BASE}/token-ledger/export.csv`, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || `Token CSV download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `autoelectric_ai_scraper_tokens_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function downloadCsvDatabaseZip(): Promise<void> {
  const headers = await buildUnifiedApiHeaders({
    Accept: 'application/zip',
  });
  const res = await fetch(`${BASE}/csv/download-zip`, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || `ZIP download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `autoelectric_ecu_scraper_csv_${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export interface OneClickAutoScrapeResponse {
  run: AutoSearchRunResult;
  archive: ScraperJsonArchiveEntry;
  document: ScraperJsonArchiveDocument;
  savedRecords: AutomotiveScraperRecord[];
  quarantinedItems: QuarantineItem[];
  rotationStatus: AutoScraperRotationStatus;
  tokenLedger: ScraperTokenLedger;
  overview: ScraperOverviewStats;
}

export async function fetchAutoScraperRotationStatus(): Promise<{
  rotationStatus: AutoScraperRotationStatus;
  jsonArchives: ScraperJsonArchiveEntry[];
}> {
  return scraperRequest('/rotation-status');
}

export async function skipCuratedAutoScrapeTarget(): Promise<AutoScraperRotationStatus> {
  const res = await scraperRequest<{ rotationStatus: AutoScraperRotationStatus }>(
    '/rotation/skip-target',
    { method: 'POST', adminOnly: true }
  );
  return res.rotationStatus;
}

export async function triggerOneClickAutoScraper(options?: {
  overrideQuery?: string;
  maxSources?: number;
  autoQueueOemUrls?: boolean;
}): Promise<OneClickAutoScrapeResponse> {
  return scraperRequest('/one-click-scrape', {
    method: 'POST',
    body: options ?? {},
  });
}

export async function fetchJsonArchives(): Promise<ScraperJsonArchiveEntry[]> {
  const res = await scraperRequest<{ archives: ScraperJsonArchiveEntry[] }>('/json-archives');
  return res.archives;
}

export async function fetchJsonArchiveDocument(archiveId: string): Promise<{
  entry: ScraperJsonArchiveEntry;
  document: ScraperJsonArchiveDocument;
}> {
  return scraperRequest(`/json-archives/${encodeURIComponent(archiveId)}`);
}

export async function downloadJsonArchiveFile(
  archiveId: string,
  suggestedFilename?: string
): Promise<void> {
  const headers = await buildUnifiedApiHeaders({
    Accept: 'application/json',
  });
  const res = await fetch(`${BASE}/json-archives/${encodeURIComponent(archiveId)}/download`, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || `JSON download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download =
    suggestedFilename && suggestedFilename.endsWith('.json')
      ? suggestedFilename
      : `autoelectric_oem_scrape_${archiveId}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function fetchPaginatedScraperHistory(params?: {
  page?: number;
  pageSize?: number;
  q?: string;
}): Promise<PaginatedScraperHistoryResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params?.q && params.q.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return scraperRequest<PaginatedScraperHistoryResponse>(`/history${suffix}`);
}

export async function deleteScraperHistoryEntry(runId: string): Promise<{
  deleted: boolean;
  preservedRecords: boolean;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest(`/history/${encodeURIComponent(runId)}`, {
    method: 'DELETE',
    adminOnly: true,
  });
}

export async function rescrapeScraperHistoryEntry(runId: string): Promise<{
  originalRunId: string;
  run: AutoSearchRunResult;
  archive: ScraperJsonArchiveEntry;
  savedRecords: AutomotiveScraperRecord[];
  quarantinedItems: QuarantineItem[];
  duplicates: DuplicateSimilarityFlagsResponse;
  rotationStatus: AutoScraperRotationStatus;
  tokenLedger: ScraperTokenLedger;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest(`/history/${encodeURIComponent(runId)}/rescrape`, {
    method: 'POST',
    adminOnly: true,
  });
}

export async function fetchScraperAnalytics(): Promise<ScraperAnalyticsSummary> {
  const res = await scraperRequest<{ analytics: ScraperAnalyticsSummary }>('/analytics');
  return res.analytics;
}

export interface DuplicateSimilarityFlagsResponse {
  items: DuplicateSimilarityFlagWithRecords[];
  openCount: number;
  totalCount: number;
  thresholdPercent: number;
  lastScannedAt: string | null;
  backgroundScanRunning: boolean;
}

export async function fetchDuplicateSimilarityFlags(
  status: 'open' | 'all' = 'open'
): Promise<DuplicateSimilarityFlagsResponse> {
  return scraperRequest(`/duplicates?status=${encodeURIComponent(status)}`);
}

export async function triggerDuplicateDatabaseScan(
  threshold = 0.75
): Promise<
  DuplicateSimilarityFlagsResponse & {
    newlyFlaggedCount: number;
    overview: ScraperOverviewStats;
  }
> {
  return scraperRequest('/duplicates/scan', {
    method: 'POST',
    body: { threshold },
  });
}

export async function resolveDuplicateFlagEntry(
  flagId: string,
  action: Exclude<DuplicateFlagStatus, 'open'>
): Promise<{
  flag: DuplicateSimilarityFlag;
  deletedRecordId: string | null;
  duplicates: DuplicateSimilarityFlagsResponse;
  overview: ScraperOverviewStats;
}> {
  return scraperRequest(`/duplicates/${encodeURIComponent(flagId)}/resolve`, {
    method: 'POST',
    body: { action },
    adminOnly: true,
  });
}

