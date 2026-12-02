/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_OEM_REGISTRY_ENTRIES,
  INITIAL_QUARANTINE_ITEMS,
  INITIAL_SCRAPER_CONFLICTS,
  INITIAL_SCRAPER_HISTORY_RUNS,
  INITIAL_SCRAPER_RECORDS,
} from '../../data/scraperPluginSeed';
import {
  SCRAPER_RECORD_TYPES,
  type AutoSearchRunResult,
  type AutomotiveScraperRecord,
  type DuplicateFlagStatus,
  type DuplicateSimilarityFlag,
  type OemRegistryEntry,
  type PaginatedScraperHistoryResponse,
  type QuarantineItem,
  type ScrapeJob,
  type ScraperJsonArchiveDocument,
  type ScraperJsonArchiveEntry,
  type ScraperOverviewStats,
  type ScraperRecordType,
  type ScraperSourceTier,
  type ScraperTokenLedger,
  type SpecConflict,
  type TokenUsageBreakdown,
} from '../../types/scraperPlugin';
import { countInformationCategories } from '../../utils/scraper/informationClassifier';
import {
  createEmptyTokenLedger,
  recordTokenBreakdownInLedger,
} from '../../utils/scraper/tokenCounter';
import { normalizeRecordInPlace } from '../../utils/scraper/unitNormalizer';

export interface PersistedAutoScraperRotationState {
  ai_rotation_index: number;
  curated_target_index: number;
  total_one_click_runs: number;
  last_run_at: string | null;
}

export interface ScraperStoreSnapshot {
  version: number;
  offline_mode: boolean;
  records: AutomotiveScraperRecord[];
  jobs: ScrapeJob[];
  oem_registry: OemRegistryEntry[];
  quarantine: QuarantineItem[];
  conflicts: SpecConflict[];
  auto_search_runs: AutoSearchRunResult[];
  token_ledger: ScraperTokenLedger;
  rotation_state: PersistedAutoScraperRotationState;
  json_archives: ScraperJsonArchiveEntry[];
  duplicate_flags: DuplicateSimilarityFlag[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'scraper_plugin_store.json');
const JSON_ARCHIVE_DIR = path.resolve(DATA_DIR, 'scraper_json_archives');
const ARCHIVE_ID_REGEX = /^[a-z0-9_-]{4,64}$/i;

const jsonArchiveMemoryCache = new Map<string, ScraperJsonArchiveDocument>();

let storeState: ScraperStoreSnapshot | null = null;
let persistenceDisabled = false;
let scraperSqlSyncHook:
  | ((
      snapshot: ScraperStoreSnapshot,
      archiveDocs?: ReadonlyMap<string, ScraperJsonArchiveDocument>
    ) => Promise<void> | void)
  | null = null;
let pendingScraperSqlSync: Promise<void> = Promise.resolve();

export function registerScraperSqlSyncHook(
  hook:
    | ((
        snapshot: ScraperStoreSnapshot,
        archiveDocs?: ReadonlyMap<string, ScraperJsonArchiveDocument>
      ) => Promise<void> | void)
    | null
): void {
  scraperSqlSyncHook = hook;
}

export function flushPendingScraperSqlSync(): Promise<void> {
  return pendingScraperSqlSync;
}

function buildSeedState(): ScraperStoreSnapshot {
  const seededRecords = INITIAL_SCRAPER_RECORDS.map((r) =>
    normalizeRecordInPlace(JSON.parse(JSON.stringify(r)) as AutomotiveScraperRecord)
  );
  return {
    version: 2,
    offline_mode: false,
    records: seededRecords,
    jobs: [],
    oem_registry: DEFAULT_OEM_REGISTRY_ENTRIES.map((e) => ({
      ...e,
      allowed_path_prefixes: [...e.allowed_path_prefixes],
    })),
    quarantine: INITIAL_QUARANTINE_ITEMS.map((q) => JSON.parse(JSON.stringify(q)) as QuarantineItem),
    conflicts: INITIAL_SCRAPER_CONFLICTS.map((c) => ({ ...c })),
    auto_search_runs: INITIAL_SCRAPER_HISTORY_RUNS.map(
      (run) => JSON.parse(JSON.stringify(run)) as AutoSearchRunResult
    ),
    token_ledger: createEmptyTokenLedger(),
    rotation_state: {
      ai_rotation_index: 0,
      curated_target_index: 0,
      total_one_click_runs: 0,
      last_run_at: null,
    },
    json_archives: [],
    duplicate_flags: [],
  };
}

function persistStore(state: ScraperStoreSnapshot): void {
  if (process.env.NODE_ENV !== 'test' && scraperSqlSyncHook) {
    const runSync = Promise.resolve(scraperSqlSyncHook(state, jsonArchiveMemoryCache)).catch((err) => {
      console.warn(
        '[ScraperStore] PostgreSQL sync failed (non-fatal):',
        err instanceof Error ? err.message : err
      );
    });
    pendingScraperSqlSync = pendingScraperSqlSync.then(() => runSync, () => runSync);
  }
  if (persistenceDisabled || process.env.NODE_ENV === 'test' || process.env.VERCEL) {
    return;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Gracefully stay in-memory on read-only serverless filesystems
    persistenceDisabled = true;
  }
}

function getStore(): ScraperStoreSnapshot {
  if (storeState) return storeState;

  if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<ScraperStoreSnapshot>;
        if (parsed && Array.isArray(parsed.records) && Array.isArray(parsed.oem_registry)) {
          const prevVersion = typeof parsed.version === 'number' ? parsed.version : 1;
          const loadedRecords = parsed.records.map((r) => normalizeRecordInPlace(r));
          const loadedRuns = Array.isArray(parsed.auto_search_runs)
            ? parsed.auto_search_runs.slice(0, 50)
            : [];

          // One-time non-destructive v1 -> v2 migration adding aftermarket/unverified seed records and initial OEM history
          let needsPersist = false;
          if (prevVersion < 2) {
            const existingRecordIds = new Set(loadedRecords.map((r) => r.record_id));
            for (const seedRec of INITIAL_SCRAPER_RECORDS) {
              if (!existingRecordIds.has(seedRec.record_id)) {
                loadedRecords.push(
                  normalizeRecordInPlace(
                    JSON.parse(JSON.stringify(seedRec)) as AutomotiveScraperRecord
                  )
                );
              }
            }
            const existingRunIds = new Set(loadedRuns.map((r) => r.run_id));
            for (const seedRun of INITIAL_SCRAPER_HISTORY_RUNS) {
              if (!existingRunIds.has(seedRun.run_id) && loadedRuns.length < 50) {
                loadedRuns.push(JSON.parse(JSON.stringify(seedRun)) as AutoSearchRunResult);
              }
            }
            needsPersist = true;
          }

          storeState = {
            version: 2,
            offline_mode: Boolean(parsed.offline_mode),
            records: loadedRecords,
            jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
            oem_registry: parsed.oem_registry,
            quarantine: Array.isArray(parsed.quarantine) ? parsed.quarantine : [],
            conflicts: Array.isArray(parsed.conflicts) ? parsed.conflicts : [],
            auto_search_runs: loadedRuns,
            token_ledger:
              parsed.token_ledger && typeof parsed.token_ledger.grand_total_tokens === 'number'
                ? parsed.token_ledger
                : createEmptyTokenLedger(),
            rotation_state:
              parsed.rotation_state &&
              typeof parsed.rotation_state.ai_rotation_index === 'number' &&
              typeof parsed.rotation_state.curated_target_index === 'number'
                ? {
                    ai_rotation_index: Math.max(0, Math.trunc(parsed.rotation_state.ai_rotation_index)),
                    curated_target_index: Math.max(0, Math.trunc(parsed.rotation_state.curated_target_index)),
                    total_one_click_runs: Math.max(0, Math.trunc(parsed.rotation_state.total_one_click_runs || 0)),
                    last_run_at:
                      typeof parsed.rotation_state.last_run_at === 'string'
                        ? parsed.rotation_state.last_run_at
                        : null,
                  }
                : {
                    ai_rotation_index: 0,
                    curated_target_index: 0,
                    total_one_click_runs: 0,
                    last_run_at: null,
                  },
            json_archives: Array.isArray(parsed.json_archives)
              ? parsed.json_archives.slice(0, 100)
              : [],
            duplicate_flags: Array.isArray(parsed.duplicate_flags)
              ? parsed.duplicate_flags.slice(0, 250)
              : [],
          };
          if (needsPersist) {
            persistStore(storeState);
          }
          return storeState;
        }
      }
    } catch {
      // Fall through to clean seed state if file is unreadable
    }
  }

  storeState = buildSeedState();
  persistStore(storeState);
  return storeState;
}

export function exportScraperStoreSnapshot(): ScraperStoreSnapshot {
  return getStore();
}

export function hydrateScraperStoreSnapshot(
  snapshot:
    | (Partial<ScraperStoreSnapshot> & {
        archive_documents?: Record<string, ScraperJsonArchiveDocument>;
      })
    | null
): void {
  if (!snapshot) return;
  if (snapshot.archive_documents && typeof snapshot.archive_documents === 'object') {
    for (const [id, doc] of Object.entries(snapshot.archive_documents)) {
      if (doc && typeof id === 'string') {
        jsonArchiveMemoryCache.set(id, doc);
      }
    }
  }
  const fallback = buildSeedState();
  const records =
    Array.isArray(snapshot.records) && snapshot.records.length > 0
      ? snapshot.records.map((r) => normalizeRecordInPlace(r))
      : fallback.records;
  const oemRegistry =
    Array.isArray(snapshot.oem_registry) && snapshot.oem_registry.length > 0
      ? snapshot.oem_registry
      : fallback.oem_registry;
  storeState = {
    version: typeof snapshot.version === 'number' ? snapshot.version : 2,
    offline_mode: Boolean(snapshot.offline_mode),
    records,
    jobs: Array.isArray(snapshot.jobs) ? snapshot.jobs : fallback.jobs,
    oem_registry: oemRegistry,
    quarantine: Array.isArray(snapshot.quarantine) ? snapshot.quarantine : fallback.quarantine,
    conflicts: Array.isArray(snapshot.conflicts) ? snapshot.conflicts : fallback.conflicts,
    auto_search_runs: Array.isArray(snapshot.auto_search_runs)
      ? snapshot.auto_search_runs.slice(0, 50)
      : fallback.auto_search_runs,
    token_ledger:
      snapshot.token_ledger && typeof snapshot.token_ledger.grand_total_tokens === 'number'
        ? snapshot.token_ledger
        : fallback.token_ledger,
    rotation_state:
      snapshot.rotation_state &&
      typeof snapshot.rotation_state.ai_rotation_index === 'number' &&
      typeof snapshot.rotation_state.curated_target_index === 'number'
        ? snapshot.rotation_state
        : fallback.rotation_state,
    json_archives: Array.isArray(snapshot.json_archives)
      ? snapshot.json_archives.slice(0, 100)
      : fallback.json_archives,
    duplicate_flags: Array.isArray(snapshot.duplicate_flags)
      ? snapshot.duplicate_flags.slice(0, 250)
      : fallback.duplicate_flags,
  };
}

export function resetScraperStoreForTests(): void {
  storeState = buildSeedState();
  jsonArchiveMemoryCache.clear();
}

export function getOfflineMode(): boolean {
  return getStore().offline_mode;
}

export function setOfflineMode(enabled: boolean): boolean {
  const s = getStore();
  s.offline_mode = Boolean(enabled);
  persistStore(s);
  return s.offline_mode;
}

export function listScraperRecords(): AutomotiveScraperRecord[] {
  return getStore().records;
}

export function getScraperRecordById(recordId: string): AutomotiveScraperRecord | null {
  return getStore().records.find((r) => r.record_id === recordId) ?? null;
}

export function deleteScraperRecordById(recordId: string): boolean {
  const s = getStore();
  const before = s.records.length;
  s.records = s.records.filter((r) => r.record_id !== recordId);
  if (s.records.length !== before) {
    // Also mark any open duplicate flags referencing this deleted record as duplicate_deleted
    const nowIso = new Date().toISOString();
    for (const flag of s.duplicate_flags) {
      if (
        flag.status === 'open' &&
        (flag.new_record_id === recordId || flag.existing_record_id === recordId)
      ) {
        flag.status = 'duplicate_deleted';
        flag.resolved_at = nowIso;
      }
    }
    persistStore(s);
    return true;
  }
  return false;
}

export function upsertScraperRecord(
  incoming: AutomotiveScraperRecord
): { record: AutomotiveScraperRecord; isUpdate: boolean; conflictsCreated: SpecConflict[] } {
  const s = getStore();
  const normalized = normalizeRecordInPlace(
    JSON.parse(JSON.stringify(incoming)) as AutomotiveScraperRecord
  );
  const existingIdx = s.records.findIndex((r) => r.record_id === normalized.record_id);
  const conflictsCreated: SpecConflict[] = [];

  if (existingIdx !== -1) {
    const prev = s.records[existingIdx];
    const checkFields: Array<keyof AutomotiveScraperRecord['technical_specifications']> = [
      'operating_voltage',
      'reference_voltage',
      'resistance',
      'signal_voltage',
      'frequency',
    ];
    for (const field of checkFields) {
      const prevVal = prev.technical_specifications[field];
      const nextVal = normalized.technical_specifications[field];
      if (
        typeof prevVal === 'string' &&
        typeof nextVal === 'string' &&
        prevVal.trim() &&
        nextVal.trim() &&
        prevVal.trim().toLowerCase() !== nextVal.trim().toLowerCase()
      ) {
        const conflict: SpecConflict = {
          conflict_id: `conf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          existing_record_id: prev.record_id,
          incoming_record_id: normalized.record_id,
          field_path: `technical_specifications.${field}`,
          existing_value: prevVal,
          incoming_value: nextVal,
          existing_source: prev.source.source_name || prev.source.source_url || 'Existing Record',
          incoming_source:
            normalized.source.source_name || normalized.source.source_url || 'Incoming Extraction',
          status: 'open',
          created_at: new Date().toISOString(),
          resolved_at: null,
        };
        s.conflicts.unshift(conflict);
        conflictsCreated.push(conflict);
      }
    }
    s.records[existingIdx] = normalized;
    persistStore(s);
    return { record: normalized, isUpdate: true, conflictsCreated };
  }

  s.records.unshift(normalized);
  persistStore(s);
  return { record: normalized, isUpdate: false, conflictsCreated };
}

export function listScrapeJobs(): ScrapeJob[] {
  return getStore().jobs;
}

export function saveScrapeJob(job: ScrapeJob): ScrapeJob {
  const s = getStore();
  const idx = s.jobs.findIndex((j) => j.job_id === job.job_id);
  if (idx !== -1) {
    s.jobs[idx] = job;
  } else {
    s.jobs.unshift(job);
  }
  persistStore(s);
  return job;
}

export function getScrapeJobById(jobId: string): ScrapeJob | null {
  return getStore().jobs.find((j) => j.job_id === jobId) ?? null;
}

export function deleteScrapeJobById(jobId: string): boolean {
  const s = getStore();
  const before = s.jobs.length;
  s.jobs = s.jobs.filter((j) => j.job_id !== jobId);
  if (s.jobs.length !== before) {
    persistStore(s);
    return true;
  }
  return false;
}

const DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function normalizeOemDomain(raw: string): string {
  let candidate = raw.trim().toLowerCase();
  if (/^https?:\/\//i.test(candidate)) {
    candidate = new URL(candidate).hostname.toLowerCase();
  }
  candidate = candidate.replace(/^www\./, '').replace(/\/.*$/, '');
  if (!DOMAIN_PATTERN.test(candidate)) {
    throw new Error(
      `Invalid OEM domain "${raw}". Provide a public hostname such as "techinfo.toyota.com".`
    );
  }
  return candidate;
}

export function listOemRegistryEntries(): OemRegistryEntry[] {
  return [...getStore().oem_registry].sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return a.domain.localeCompare(b.domain);
  });
}

export function upsertOemRegistryEntry(
  input: {
    domain: string;
    label: string;
    manufacturer_family: string;
    source_tier?: ScraperSourceTier;
    allowed_path_prefixes?: string[];
    requests_per_second?: number;
    crawl_delay_sec?: number | null;
    enabled?: boolean;
    notes?: string;
  },
  actor: string
): OemRegistryEntry {
  const domain = normalizeOemDomain(input.domain);
  const label = (input.label || '').trim().slice(0, 140);
  const family = (input.manufacturer_family || '').trim().slice(0, 120);
  if (!label) throw new Error('OEM Registry label is required.');
  if (!family) throw new Error('Manufacturer family is required.');

  const allowedTiers: ScraperSourceTier[] = [
    'oem_verified',
    'aftermarket_reference',
    'generic_guidance',
    'ai_interpretation',
  ];
  const sourceTier: ScraperSourceTier =
    input.source_tier && allowedTiers.includes(input.source_tier)
      ? input.source_tier
      : 'oem_verified';

  const rps = Number(input.requests_per_second ?? 0.5);
  if (!Number.isFinite(rps) || rps < 0.05 || rps > 5) {
    throw new Error('requests_per_second must be between 0.05 and 5.0.');
  }

  const crawlDelay =
    input.crawl_delay_sec === null || input.crawl_delay_sec === undefined
      ? null
      : Number(input.crawl_delay_sec);
  if (crawlDelay !== null && (!Number.isFinite(crawlDelay) || crawlDelay < 0 || crawlDelay > 60)) {
    throw new Error('crawl_delay_sec must be between 0 and 60 seconds.');
  }

  const prefixes = (input.allowed_path_prefixes ?? ['/'])
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.startsWith('/') ? p : `/${p}`))
    .slice(0, 20);

  const entry: OemRegistryEntry = {
    domain,
    label,
    manufacturer_family: family,
    source_tier: sourceTier,
    allowed_path_prefixes: prefixes.length > 0 ? prefixes : ['/'],
    requests_per_second: rps,
    crawl_delay_sec: crawlDelay,
    enabled: input.enabled !== false,
    notes: (input.notes ?? '').trim().slice(0, 400),
    updated_by: actor,
    updated_at: new Date().toISOString(),
  };

  const s = getStore();
  const idx = s.oem_registry.findIndex((e) => e.domain === domain);
  if (idx !== -1) {
    s.oem_registry[idx] = entry;
  } else {
    s.oem_registry.push(entry);
  }
  persistStore(s);
  return entry;
}

export function deleteOemRegistryEntry(domainRaw: string): boolean {
  const clean = domainRaw.trim().toLowerCase().replace(/^www\./, '');
  const s = getStore();
  const before = s.oem_registry.length;
  s.oem_registry = s.oem_registry.filter((e) => e.domain !== clean);
  if (s.oem_registry.length !== before) {
    persistStore(s);
    return true;
  }
  return false;
}

export function matchOemRegistryForUrl(rawUrl: string): {
  authorized: boolean;
  reason: string;
  entry: OemRegistryEntry | null;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { authorized: false, reason: 'Invalid URL format.', entry: null };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      authorized: false,
      reason: `Unsupported URL protocol "${parsed.protocol}". Only http/https allowed.`,
      entry: null,
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const entries = getStore().oem_registry;
  const matched = entries.find(
    (e) => host === e.domain || host.endsWith(`.${e.domain}`)
  );

  if (!matched) {
    return {
      authorized: false,
      reason: `Domain "${host}" is not in the Authorized OEM Domain Registry.`,
      entry: null,
    };
  }
  if (!matched.enabled) {
    return {
      authorized: false,
      reason: `Domain "${matched.domain}" is currently disabled in the OEM Registry.`,
      entry: matched,
    };
  }

  const normalizedPath = parsed.pathname || '/';
  const pathAllowed = matched.allowed_path_prefixes.some((prefixRaw) => {
    const cleanPrefix = (prefixRaw || '').trim();
    if (!cleanPrefix || cleanPrefix === '/') return true;
    const trimmed = cleanPrefix.replace(/\/+$/, '');
    return normalizedPath === trimmed || normalizedPath.startsWith(`${trimmed}/`);
  });
  if (!pathAllowed) {
    return {
      authorized: false,
      reason: `Path "${parsed.pathname}" is outside allowed prefixes (${matched.allowed_path_prefixes.join(', ')}) for ${matched.domain}.`,
      entry: matched,
    };
  }

  return {
    authorized: true,
    reason: `Authorized under ${matched.label} (${matched.source_tier}).`,
    entry: matched,
  };
}

export function listQuarantineItems(
  status?: 'pending' | 'promoted' | 'purged' | 'all'
): QuarantineItem[] {
  const all = getStore().quarantine;
  if (!status || status === 'all') return all;
  return all.filter((q) => q.status === status);
}

export function addQuarantineItem(item: QuarantineItem): QuarantineItem {
  const s = getStore();
  s.quarantine.unshift(item);
  persistStore(s);
  return item;
}

export function getQuarantineItemById(id: string): QuarantineItem | null {
  return getStore().quarantine.find((q) => q.quarantine_id === id) ?? null;
}

export function updateQuarantineItem(item: QuarantineItem): QuarantineItem {
  const s = getStore();
  const idx = s.quarantine.findIndex((q) => q.quarantine_id === item.quarantine_id);
  if (idx !== -1) {
    s.quarantine[idx] = item;
    persistStore(s);
  }
  return item;
}

export function listSpecConflicts(): SpecConflict[] {
  return getStore().conflicts;
}

export function resolveSpecConflict(
  conflictId: string,
  resolution: 'resolved_keep_existing' | 'resolved_use_incoming'
): SpecConflict | null {
  const s = getStore();
  const conflict = s.conflicts.find((c) => c.conflict_id === conflictId);
  if (!conflict) return null;

  conflict.status = resolution;
  conflict.resolved_at = new Date().toISOString();

  if (resolution === 'resolved_use_incoming') {
    const rec = s.records.find((r) => r.record_id === conflict.existing_record_id);
    if (rec && conflict.field_path.startsWith('technical_specifications.')) {
      const key = conflict.field_path.slice('technical_specifications.'.length);
      if (
        key !== '__proto__' &&
        key !== 'constructor' &&
        key !== 'prototype' &&
        key !== 'normalized_units' &&
        key !== 'communication_buses' &&
        Object.prototype.hasOwnProperty.call(rec.technical_specifications, key)
      ) {
        (rec.technical_specifications as unknown as Record<string, string | null>)[key] =
          conflict.incoming_value;
        normalizeRecordInPlace(rec);
      }
    }
  }

  persistStore(s);
  return conflict;
}

export function getTokenLedger(): ScraperTokenLedger {
  return getStore().token_ledger;
}

export function recordScraperTokenBreakdown(params: {
  runId: string;
  query: string;
  breakdown: TokenUsageBreakdown;
  incrementRunCount?: boolean;
}): ScraperTokenLedger {
  const s = getStore();
  s.token_ledger = recordTokenBreakdownInLedger(s.token_ledger, params);
  persistStore(s);
  return s.token_ledger;
}

export function resetTokenLedger(): ScraperTokenLedger {
  const s = getStore();
  s.token_ledger = createEmptyTokenLedger();
  persistStore(s);
  return s.token_ledger;
}

export function listAutoSearchRuns(): AutoSearchRunResult[] {
  return getStore().auto_search_runs;
}

export function getAutoSearchRunById(runId: string): AutoSearchRunResult | null {
  return getStore().auto_search_runs.find((r) => r.run_id === runId) ?? null;
}

export function listPaginatedAutoSearchRuns(options?: {
  page?: number;
  pageSize?: number;
  q?: string;
}): PaginatedScraperHistoryResponse {
  const all = getStore().auto_search_runs;
  const search = (options?.q || '').trim().toLowerCase();
  const filtered = search
    ? all.filter((run) => {
        const hay = [
          run.query,
          run.summary,
          run.vehicle_context?.make,
          run.vehicle_context?.model,
          run.vehicle_context?.engine_code,
          run.rotated_model,
          run.run_id,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(search);
      })
    : all;

  const pageSize = Math.max(1, Math.min(25, Math.trunc(Number(options?.pageSize) || 6)));
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.max(1, Math.min(totalPages, Math.trunc(Number(options?.page) || 1)));
  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize),
    page,
    page_size: pageSize,
    total_items: totalItems,
    total_pages: totalPages,
  };
}

/**
 * Deletes ONLY the saved history run entry while preserving all scraped
 * automotive records stored in the local database.
 */
export function deleteAutoSearchRunById(runId: string): boolean {
  const s = getStore();
  const before = s.auto_search_runs.length;
  s.auto_search_runs = s.auto_search_runs.filter((r) => r.run_id !== runId);
  if (s.auto_search_runs.length !== before) {
    persistStore(s);
    return true;
  }
  return false;
}

export function listDuplicateSimilarityFlags(
  status: 'open' | 'all' = 'all'
): DuplicateSimilarityFlag[] {
  const flags = getStore().duplicate_flags;
  if (status === 'open') {
    return flags.filter((f) => f.status === 'open');
  }
  return flags;
}

export function addDuplicateSimilarityFlags(
  incoming: DuplicateSimilarityFlag[]
): DuplicateSimilarityFlag[] {
  if (!Array.isArray(incoming) || incoming.length === 0) return [];
  const s = getStore();
  const existingPairs = new Set(
    s.duplicate_flags
      .filter((f) => f.status !== 'duplicate_deleted')
      .map((f) => [f.new_record_id, f.existing_record_id].sort().join('::'))
  );

  const added: DuplicateSimilarityFlag[] = [];
  for (const flag of incoming) {
    const pairKey = [flag.new_record_id, flag.existing_record_id].sort().join('::');
    if (existingPairs.has(pairKey)) continue;
    existingPairs.add(pairKey);
    s.duplicate_flags.unshift(flag);
    added.push(flag);
  }

  if (s.duplicate_flags.length > 250) {
    s.duplicate_flags = s.duplicate_flags.slice(0, 250);
  }

  if (added.length > 0) {
    persistStore(s);
  }
  return added;
}

export function resolveDuplicateSimilarityFlag(
  flagId: string,
  action: Exclude<DuplicateFlagStatus, 'open'>
): { flag: DuplicateSimilarityFlag; deletedRecordId: string | null } | null {
  const s = getStore();
  const flag = s.duplicate_flags.find((f) => f.flag_id === flagId);
  if (!flag) return null;

  let deletedRecordId: string | null = null;
  const nowIso = new Date().toISOString();

  if (action === 'duplicate_deleted') {
    const removed = deleteScraperRecordById(flag.new_record_id);
    if (removed) {
      deletedRecordId = flag.new_record_id;
    }
  } else if (action === 'dismissed' || action === 'kept_both') {
    const rec = s.records.find((r) => r.record_id === flag.new_record_id);
    if (rec && action === 'dismissed') {
      rec.data_quality = {
        ...rec.data_quality,
        is_duplicate: false,
      };
    }
  }

  flag.status = action;
  flag.resolved_at = nowIso;
  persistStore(s);
  return { flag, deletedRecordId };
}

export function saveAutoSearchRun(run: AutoSearchRunResult): AutoSearchRunResult {
  const s = getStore();
  const idx = s.auto_search_runs.findIndex((r) => r.run_id === run.run_id);
  if (idx !== -1) {
    s.auto_search_runs[idx] = run;
  } else {
    s.auto_search_runs.unshift(run);
    if (s.auto_search_runs.length > 50) {
      s.auto_search_runs = s.auto_search_runs.slice(0, 50);
    }
  }
  persistStore(s);
  return run;
}

export function getRotationState(): PersistedAutoScraperRotationState {
  return { ...getStore().rotation_state };
}

export function advanceRotationState(options: {
  advanceModel?: boolean;
  advanceTarget?: boolean;
  incrementRuns?: boolean;
  runTimestamp?: string;
}): PersistedAutoScraperRotationState {
  const s = getStore();
  if (options.advanceModel) {
    s.rotation_state.ai_rotation_index += 1;
  }
  if (options.advanceTarget) {
    s.rotation_state.curated_target_index += 1;
  }
  if (options.incrementRuns) {
    s.rotation_state.total_one_click_runs += 1;
    s.rotation_state.last_run_at = options.runTimestamp ?? new Date().toISOString();
  }
  persistStore(s);
  return { ...s.rotation_state };
}

export function isValidArchiveId(archiveId: string): boolean {
  return ARCHIVE_ID_REGEX.test(archiveId);
}

export function resolveSafeJsonArchiveFilePath(archiveId: string): string | null {
  if (!isValidArchiveId(archiveId)) {
    return null;
  }
  const safeFileName = `${archiveId}.json`;
  const resolved = path.resolve(JSON_ARCHIVE_DIR, safeFileName);
  if (!resolved.startsWith(JSON_ARCHIVE_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function saveJsonArchive(
  entry: Omit<ScraperJsonArchiveEntry, 'file_size_bytes' | 'saved_to_disk'>,
  document: ScraperJsonArchiveDocument
): ScraperJsonArchiveEntry {
  const serialized = JSON.stringify(document, null, 2);
  const fileSizeBytes = Buffer.byteLength(serialized, 'utf-8');
  let savedToDisk = false;

  jsonArchiveMemoryCache.set(entry.archive_id, document);

  if (!persistenceDisabled && process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
    const filePath = resolveSafeJsonArchiveFilePath(entry.archive_id);
    if (filePath) {
      try {
        if (!fs.existsSync(JSON_ARCHIVE_DIR)) {
          fs.mkdirSync(JSON_ARCHIVE_DIR, { recursive: true });
        }
        const tmpPath = `${filePath}.tmp`;
        fs.writeFileSync(tmpPath, serialized, 'utf-8');
        fs.renameSync(tmpPath, filePath);
        savedToDisk = true;
      } catch {
        savedToDisk = false;
      }
    }
  }

  const storedEntry: ScraperJsonArchiveEntry = {
    ...entry,
    file_size_bytes: fileSizeBytes,
    saved_to_disk: savedToDisk,
  };

  const s = getStore();
  const idx = s.json_archives.findIndex((a) => a.archive_id === storedEntry.archive_id);
  if (idx !== -1) {
    s.json_archives[idx] = storedEntry;
  } else {
    s.json_archives.unshift(storedEntry);
    if (s.json_archives.length > 100) {
      const evicted = s.json_archives.slice(100);
      s.json_archives = s.json_archives.slice(0, 100);
      for (const old of evicted) {
        jsonArchiveMemoryCache.delete(old.archive_id);
      }
    }
  }
  persistStore(s);
  return storedEntry;
}

export function listJsonArchives(): ScraperJsonArchiveEntry[] {
  return getStore().json_archives;
}

export function getJsonArchiveById(archiveId: string): {
  entry: ScraperJsonArchiveEntry;
  document: ScraperJsonArchiveDocument | null;
} | null {
  if (!isValidArchiveId(archiveId)) {
    return null;
  }
  const s = getStore();
  const entry = s.json_archives.find((a) => a.archive_id === archiveId);
  if (!entry) return null;

  const cached = jsonArchiveMemoryCache.get(archiveId);
  if (cached) {
    return { entry, document: cached };
  }

  const filePath = resolveSafeJsonArchiveFilePath(archiveId);
  if (filePath && fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as ScraperJsonArchiveDocument;
      jsonArchiveMemoryCache.set(archiveId, parsed);
      return { entry, document: parsed };
    } catch {
      return { entry, document: null };
    }
  }

  return { entry, document: null };
}

export function getScraperOverviewStats(): ScraperOverviewStats {
  const s = getStore();
  const byType = {} as Record<ScraperRecordType, number>;
  for (const rt of SCRAPER_RECORD_TYPES) {
    byType[rt] = 0;
  }

  let oemVerifiedCount = 0;
  let duplicateFlaggedCount = 0;
  for (const r of s.records) {
    byType[r.record_type] = (byType[r.record_type] ?? 0) + 1;
    if (r.source.source_tier === 'oem_verified') {
      oemVerifiedCount += 1;
    }
    if (r.data_quality?.is_duplicate) {
      duplicateFlaggedCount += 1;
    }
  }

  return {
    total_records: s.records.length,
    oem_verified_records: oemVerifiedCount,
    records_by_type: byType,
    open_conflicts: s.conflicts.filter((c) => c.status === 'open').length,
    total_conflicts: s.conflicts.length,
    quarantine_pending: s.quarantine.filter((q) => q.status === 'pending').length,
    queued_jobs: s.jobs.filter((j) => j.status === 'queued' || j.status === 'deferred_offline').length,
    completed_jobs: s.jobs.filter((j) => j.status === 'completed').length,
    failed_jobs: s.jobs.filter(
      (j) =>
        j.status === 'failed' ||
        j.status === 'blocked_robots' ||
        j.status === 'blocked_registry'
    ).length,
    authorized_domains: s.oem_registry.filter((e) => e.enabled).length,
    offline_mode: s.offline_mode,
    ai_search_runs: s.auto_search_runs.length,
    ai_total_tokens: s.token_ledger.grand_total_tokens,
    ai_prompt_tokens: s.token_ledger.prompt_tokens,
    ai_output_tokens: s.token_ledger.candidates_tokens,
    ai_thoughts_tokens: s.token_ledger.thoughts_tokens,
    ai_tool_tokens: s.token_ledger.tool_use_prompt_tokens,
    category_counts: countInformationCategories(s.records),
    duplicate_flagged_records: duplicateFlaggedCount,
    open_duplicate_flags: s.duplicate_flags.filter((f) => f.status === 'open').length,
    json_archive_count: s.json_archives.length,
  };
}
