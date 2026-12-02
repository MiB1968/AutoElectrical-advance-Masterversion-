/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import express from 'express';
import {
  SCRAPER_RECORD_TYPES,
  type AutomotiveScraperRecord,
  type ScraperExtractMode,
  type ScraperRecordType,
  type ScraperSourceTier,
} from '../../types/scraperPlugin';
import { parseBulkUrlsInput } from '../../utils/scraper/bulkUrlParser';
import { validateScraperRecord } from '../../utils/scraper/placeholderGuard';
import { exportTokenLedgerToCsv } from '../../utils/scraper/tokenCounter';
import {
  type AuthenticatedRequest,
  requireAuthOrTrialSession,
  requirePinOrFirebaseAdmin,
  resolveAdminActor,
} from '../services/firebaseAuthMiddleware';
import { requireActiveLicense } from '../services/licenseService';
import {
  estimateAutoSearchTokens,
  extractManualContentWithAiMetered,
  runAutomatedAiWebSearch,
} from './autoSearchService';
import {
  buildCompiledCsvZipBuffer,
  compileCsvDatabaseInMemory,
  previewCompiledCsvFile,
} from './csvExportService';
import {
  checkRobotsForUrl,
  enqueueScrapeJob,
  executeScrapeJob,
  extractTechnicalRecordsFromContent,
  ingestExtractedCandidates,
} from './scraperEngine';
import {
  getAutoScraperRotationStatus,
  runOneClickFreeTierAutoScraper,
  skipToNextCuratedTarget,
} from './oneClickAutoScraper';
import {
  computeScraperAnalytics,
  DEFAULT_SIMILARITY_THRESHOLD,
} from '../../utils/scraper/contentSimilarity';
import {
  listHydratedDuplicateFlags,
  rescanDatabaseForDuplicates,
} from './duplicateCheckerService';
import {
  deleteAutoSearchRunById,
  deleteOemRegistryEntry,
  deleteScrapeJobById,
  getAutoSearchRunById,
  getJsonArchiveById,
  getOfflineMode,
  getQuarantineItemById,
  getScraperOverviewStats,
  getTokenLedger,
  isValidArchiveId,
  listAutoSearchRuns,
  listDuplicateSimilarityFlags,
  listJsonArchives,
  listOemRegistryEntries,
  listPaginatedAutoSearchRuns,
  listQuarantineItems,
  listScrapeJobs,
  listScraperRecords,
  listSpecConflicts,
  matchOemRegistryForUrl,
  resetTokenLedger,
  resolveDuplicateSimilarityFlag,
  resolveSpecConflict,
  setOfflineMode,
  updateQuarantineItem,
  upsertOemRegistryEntry,
  upsertScraperRecord,
} from './scraperStore';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,96}$/;

const VALID_TIERS: ScraperSourceTier[] = [
  'oem_verified',
  'aftermarket_reference',
  'generic_guidance',
  'ai_interpretation',
];

export function createScraperPluginRouter(): express.Router {
  const router = express.Router();
  const standardJson = express.json({ limit: '512kb' });
  const bulkJson = express.json({ limit: '2mb' });

  // Sliding-window rate limit (12 requests / 60s per actor) on scraper AI & outbound batch routes
  const scraperAiWindowMs = 60_000;
  const scraperAiMaxPerWindow = 12;
  const MAX_SCRAPER_AI_BUCKETS = 1_000;
  const scraperAiHits = new Map<string, number[]>();
  const scraperAiRateGuard: express.RequestHandler = (req: AuthenticatedRequest, res, next) => {
    const actorKey = req.authUser?.uid || req.trialAccess?.trialId || req.ip || 'anonymous';
    const nowMs = Date.now();
    const recent = (scraperAiHits.get(actorKey) || []).filter((ts) => nowMs - ts < scraperAiWindowMs);
    if (recent.length >= scraperAiMaxPerWindow) {
      scraperAiHits.set(actorKey, recent);
      const retryAfterSec = Math.max(1, Math.ceil((scraperAiWindowMs - (nowMs - recent[0])) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Scraper AI rate limit reached. Retry in ${retryAfterSec}s.`,
        code: 'SCRAPER_RATE_LIMITED',
      });
    }
    recent.push(nowMs);
    scraperAiHits.set(actorKey, recent);
    if (scraperAiHits.size > MAX_SCRAPER_AI_BUCKETS) {
      for (const [k, ts] of scraperAiHits.entries()) {
        const active = ts.filter((t) => nowMs - t < scraperAiWindowMs);
        if (active.length === 0) scraperAiHits.delete(k);
        else scraperAiHits.set(k, active);
      }
      while (scraperAiHits.size > MAX_SCRAPER_AI_BUCKETS) {
        const oldestKey = scraperAiHits.keys().next().value;
        if (!oldestKey) break;
        scraperAiHits.delete(oldestKey);
      }
    }
    return next();
  };

  // 1. Overview & Live Metrics
  router.get('/overview', requireAuthOrTrialSession, (_req, res) => {
    res.json({
      status: 'SUCCESS',
      overview: getScraperOverviewStats(),
    });
  });

  // 2. Records Explorer & Manual Technical Text / HTML Extraction
  router.get('/records', requireAuthOrTrialSession, (req, res) => {
    const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    let records = listScraperRecords();
    if (typeFilter && SCRAPER_RECORD_TYPES.includes(typeFilter as ScraperRecordType)) {
      records = records.filter((r) => r.record_type === typeFilter);
    }
    if (search) {
      records = records.filter((r) => JSON.stringify(r).toLowerCase().includes(search));
    }
    res.json({ status: 'SUCCESS', records });
  });

  router.post(
    '/records/extract-text',
    requireAuthOrTrialSession,
    requireActiveLicense,
    bulkJson,
    async (req, res) => {
    const rawContent = typeof req.body?.rawContent === 'string' ? req.body.rawContent.trim() : '';
    if (rawContent.length < 12) {
      return res.status(400).json({
        error: 'Provide at least 12 characters of technical specification text or HTML to extract.',
      });
    }

    const sourceUrl =
      typeof req.body?.sourceUrl === 'string' && req.body.sourceUrl.trim()
        ? req.body.sourceUrl.trim()
        : null;
    if (sourceUrl) {
      try {
        const parsed = new URL(sourceUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return res.status(400).json({ error: 'Source URL must use http:// or https://.' });
        }
      } catch {
        return res.status(400).json({ error: 'Invalid source URL syntax.' });
      }
    }

    const extractMode: ScraperExtractMode =
      req.body?.extractMode === 'single_category' ? 'single_category' : 'all_categories';
    const targetRecordType: ScraperRecordType | undefined = SCRAPER_RECORD_TYPES.includes(
      req.body?.targetRecordType
    )
      ? req.body.targetRecordType
      : undefined;
    const sourceTier: ScraperSourceTier = VALID_TIERS.includes(req.body?.sourceTier)
      ? req.body.sourceTier
      : 'aftermarket_reference';
    const useAiExtraction = Boolean(req.body?.useAiExtraction);
    const documentTitle =
      typeof req.body?.documentTitle === 'string' ? req.body.documentTitle.trim().slice(0, 140) : null;
    const sourceName =
      typeof req.body?.sourceName === 'string' ? req.body.sourceName.trim().slice(0, 120) : null;

    if (useAiExtraction) {
      let allowed = true;
      scraperAiRateGuard(req, res, () => {
        allowed = true;
      });
      if (res.headersSent || !allowed) return;
      try {
        const { candidates, tokenUsage } = await extractManualContentWithAiMetered({
          rawContent: rawContent.slice(0, 200_000),
          sourceUrl,
          documentTitle,
          sourceName,
          extractMode,
          targetRecordType,
        });
        const { savedRecords, quarantinedItems } = ingestExtractedCandidates(candidates, sourceUrl);
        return res.status(201).json({
          status: 'SUCCESS',
          savedRecords,
          quarantinedItems,
          tokenUsage,
          tokenLedger: getTokenLedger(),
          overview: getScraperOverviewStats(),
        });
      } catch (err) {
        return res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : 'AI-assisted manual extraction failed.',
        });
      }
    }

    const candidates = extractTechnicalRecordsFromContent({
      rawContent: rawContent.slice(0, 200_000),
      sourceUrl,
      documentTitle,
      sourceName,
      sourceTier,
      extractMode,
      targetRecordType,
    });

    const { savedRecords, quarantinedItems } = ingestExtractedCandidates(candidates, sourceUrl);
    return res.status(201).json({
      status: 'SUCCESS',
      savedRecords,
      quarantinedItems,
      tokenUsage: null,
      overview: getScraperOverviewStats(),
    });
  });

  // 3. Scrape Queue (Single, Bulk CSV, Execute, Delete, Robots.txt Check, Offline Toggle)
  router.get('/jobs', requireAuthOrTrialSession, (_req, res) => {
    res.json({ status: 'SUCCESS', jobs: listScrapeJobs(), offlineMode: getOfflineMode() });
  });

  router.post('/offline-mode', requirePinOrFirebaseAdmin, standardJson, (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const offlineMode = setOfflineMode(enabled);
    res.json({ status: 'SUCCESS', offlineMode, overview: getScraperOverviewStats() });
  });

  router.post('/robots-check', requireAuthOrTrialSession, requireActiveLicense, standardJson, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      return res.status(400).json({ error: 'URL is required for robots.txt compliance check.' });
    }
    try {
      const result = await checkRobotsForUrl(rawUrl);
      return res.json({ status: 'SUCCESS', ...result });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to check robots.txt.',
      });
    }
  });

  router.post('/jobs', requireAuthOrTrialSession, requireActiveLicense, standardJson, (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      return res.status(400).json({ error: 'Target URL is required.' });
    }
    try {
      const extractMode: ScraperExtractMode =
        req.body?.extractMode === 'single_category' ? 'single_category' : 'all_categories';
      const targetRecordType: ScraperRecordType | undefined = SCRAPER_RECORD_TYPES.includes(
        req.body?.targetRecordType
      )
        ? req.body.targetRecordType
        : undefined;
      const sourceTier: ScraperSourceTier = VALID_TIERS.includes(req.body?.sourceTier)
        ? req.body.sourceTier
        : 'oem_verified';

      const job = enqueueScrapeJob({
        url: rawUrl,
        extractMode,
        targetRecordType,
        sourceTier,
      });
      return res.status(201).json({
        status: 'SUCCESS',
        job,
        overview: getScraperOverviewStats(),
      });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to enqueue scrape job.',
      });
    }
  });

  router.post('/jobs/bulk', requireAuthOrTrialSession, requireActiveLicense, bulkJson, (req, res) => {
    const rawInput = typeof req.body?.rawInput === 'string' ? req.body.rawInput : '';
    const urlsFromArray = Array.isArray(req.body?.urls)
      ? (req.body.urls as unknown[]).filter((u): u is string => typeof u === 'string')
      : [];

    const existingQueueUrls = new Set(
      listScrapeJobs()
        .filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'deferred_offline')
        .map((j) => j.url.trim().toLowerCase())
    );

    const parsed = rawInput
      ? parseBulkUrlsInput(rawInput, { existingQueueUrls })
      : parseBulkUrlsInput(urlsFromArray.join('\n'), { existingQueueUrls });

    if (parsed.validUrls.length === 0) {
      return res.status(400).json({
        error: 'No new valid HTTP/HTTPS URLs found in the submitted batch.',
        duplicates: parsed.duplicates,
        invalidEntries: parsed.invalidEntries,
      });
    }

    const extractMode: ScraperExtractMode =
      req.body?.extractMode === 'single_category' ? 'single_category' : 'all_categories';
    const targetRecordType: ScraperRecordType | undefined = SCRAPER_RECORD_TYPES.includes(
      req.body?.targetRecordType
    )
      ? req.body.targetRecordType
      : undefined;
    const sourceTier: ScraperSourceTier = VALID_TIERS.includes(req.body?.sourceTier)
      ? req.body.sourceTier
      : 'oem_verified';

    const cappedUrls = parsed.validUrls.slice(0, 100);
    const createdJobs = cappedUrls.map((url) =>
      enqueueScrapeJob({ url, extractMode, targetRecordType, sourceTier })
    );

    return res.status(201).json({
      status: 'SUCCESS',
      enqueuedCount: createdJobs.length,
      blockedRegistryCount: createdJobs.filter((j) => j.status === 'blocked_registry').length,
      duplicatesSkipped: parsed.duplicates.length,
      invalidSkipped: parsed.invalidEntries.length,
      jobs: createdJobs,
      overview: getScraperOverviewStats(),
    });
  });

  router.post('/jobs/run-queued', requireAuthOrTrialSession, requireActiveLicense, scraperAiRateGuard, async (_req, res) => {
    if (getOfflineMode()) {
      return res.status(409).json({
        error: 'Offline Queue Mode is active. Turn off Offline Queue Mode to run queued URLs.',
      });
    }
    const queued = listScrapeJobs()
      .filter((j) => j.status === 'queued' || j.status === 'deferred_offline')
      .slice(0, 12);
    const MAX_CONCURRENCY = 3;
    const executed: Awaited<ReturnType<typeof executeScrapeJob>>[] = [];
    let cursor = 0;

    async function runWorker(): Promise<void> {
      while (cursor < queued.length) {
        const nextJob = queued[cursor++];
        if (!nextJob) break;
        try {
          const updated = await executeScrapeJob(nextJob.job_id);
          executed.push(updated);
        } catch {
          // Continue batch cleanly
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(MAX_CONCURRENCY, queued.length) }, () => runWorker())
    );
    return res.json({
      status: 'SUCCESS',
      processedCount: executed.length,
      jobs: executed,
      overview: getScraperOverviewStats(),
    });
  });

  router.post('/jobs/:jobId/run', requireAuthOrTrialSession, requireActiveLicense, scraperAiRateGuard, async (req, res) => {
    try {
      const job = await executeScrapeJob(String(req.params.jobId));
      return res.json({
        status: 'SUCCESS',
        job,
        overview: getScraperOverviewStats(),
      });
    } catch (err) {
      return res.status(404).json({
        error: err instanceof Error ? err.message : 'Unable to execute scrape job.',
      });
    }
  });

  router.delete('/jobs/:jobId', requirePinOrFirebaseAdmin, (req, res) => {
    const deleted = deleteScrapeJobById(String(req.params.jobId));
    if (!deleted) {
      return res.status(404).json({ error: 'Scrape job not found.' });
    }
    return res.json({ status: 'SUCCESS', deleted: true, overview: getScraperOverviewStats() });
  });

  // 3b. Automated AI Web Search & Exact Token Accounting
  router.post('/auto-search/estimate-tokens', requireAuthOrTrialSession, requireActiveLicense, standardJson, async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (query.length < 3) {
      return res.status(400).json({ error: 'Enter at least 3 characters to estimate search tokens.' });
    }
    const vehicleYearRaw = Number(req.body?.vehicleYear);
    const vehicleYear =
      Number.isFinite(vehicleYearRaw) && vehicleYearRaw >= 1980 && vehicleYearRaw <= 2030
        ? Math.trunc(vehicleYearRaw)
        : null;
    const extractMode: ScraperExtractMode =
      req.body?.extractMode === 'single_category' ? 'single_category' : 'all_categories';
    const targetRecordType: ScraperRecordType | undefined = SCRAPER_RECORD_TYPES.includes(
      req.body?.targetRecordType
    )
      ? req.body.targetRecordType
      : undefined;

    try {
      const estimate = await estimateAutoSearchTokens({
        query: query.slice(0, 400),
        vehicleMake:
          typeof req.body?.vehicleMake === 'string' ? req.body.vehicleMake.trim().slice(0, 60) : null,
        vehicleModel:
          typeof req.body?.vehicleModel === 'string' ? req.body.vehicleModel.trim().slice(0, 60) : null,
        vehicleYear,
        engineCode:
          typeof req.body?.engineCode === 'string' ? req.body.engineCode.trim().slice(0, 40) : null,
        extractMode,
        targetRecordType,
      });
      return res.json({ status: 'SUCCESS', estimate });
    } catch (err) {
      console.error('[Scraper] /auto-search/estimate-tokens failed:', err);
      return res.status(500).json({
        error: 'Unable to estimate prompt tokens.',
      });
    }
  });

  router.post('/auto-search', requireAuthOrTrialSession, requireActiveLicense, scraperAiRateGuard, standardJson, async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (query.length < 3) {
      return res.status(400).json({ error: 'Enter at least 3 characters for automated web search.' });
    }
    if (getOfflineMode()) {
      return res.status(409).json({
        error: 'Offline Queue Mode is enabled. Disable Offline Queue Mode to run live Automated AI Web Search.',
      });
    }

    const vehicleYearRaw = Number(req.body?.vehicleYear);
    const vehicleYear =
      Number.isFinite(vehicleYearRaw) && vehicleYearRaw >= 1980 && vehicleYearRaw <= 2030
        ? Math.trunc(vehicleYearRaw)
        : null;
    const extractMode: ScraperExtractMode =
      req.body?.extractMode === 'single_category' ? 'single_category' : 'all_categories';
    const targetRecordType: ScraperRecordType | undefined = SCRAPER_RECORD_TYPES.includes(
      req.body?.targetRecordType
    )
      ? req.body.targetRecordType
      : undefined;
    const maxSourcesRaw = Number(req.body?.maxSources);
    const maxSources = Number.isFinite(maxSourcesRaw)
      ? Math.max(1, Math.min(10, Math.trunc(maxSourcesRaw)))
      : 6;
    const maxTokenBudgetRaw = Number(req.body?.maxTokenBudget);
    const maxTokenBudget =
      Number.isFinite(maxTokenBudgetRaw) && maxTokenBudgetRaw > 0
        ? Math.max(500, Math.min(200_000, Math.trunc(maxTokenBudgetRaw)))
        : null;

    try {
      const result = await runAutomatedAiWebSearch({
        query: query.slice(0, 400),
        vehicleMake:
          typeof req.body?.vehicleMake === 'string' ? req.body.vehicleMake.trim().slice(0, 60) : null,
        vehicleModel:
          typeof req.body?.vehicleModel === 'string' ? req.body.vehicleModel.trim().slice(0, 60) : null,
        vehicleYear,
        engineCode:
          typeof req.body?.engineCode === 'string' ? req.body.engineCode.trim().slice(0, 40) : null,
        extractMode,
        targetRecordType,
        maxSources,
        autoIngest: req.body?.autoIngest !== false,
        autoQueueDiscoveredUrls: Boolean(req.body?.autoQueueDiscoveredUrls),
        maxTokenBudget,
      });

      return res.status(201).json({
        status: 'SUCCESS',
        run: result.run,
        savedRecords: result.savedRecords,
        quarantinedItems: result.quarantinedItems,
        tokenLedger: getTokenLedger(),
        overview: getScraperOverviewStats(),
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Automated AI web search failed.',
        tokenLedger: getTokenLedger(),
        overview: getScraperOverviewStats(),
      });
    }
  });

  router.get('/auto-search/history', requireAuthOrTrialSession, (_req, res) => {
    res.json({
      status: 'SUCCESS',
      runs: listAutoSearchRuns(),
      tokenLedger: getTokenLedger(),
    });
  });

  router.get('/token-ledger', requireAuthOrTrialSession, (_req, res) => {
    res.json({
      status: 'SUCCESS',
      tokenLedger: getTokenLedger(),
    });
  });

  router.get('/token-ledger/export.csv', requireAuthOrTrialSession, (_req, res) => {
    const csv = exportTokenLedgerToCsv(getTokenLedger());
    const dateSlug = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="autoelectric_ai_scraper_tokens_${dateSlug}.csv"`
    );
    return res.send(csv);
  });

  router.post('/token-ledger/reset', requirePinOrFirebaseAdmin, (_req, res) => {
    const tokenLedger = resetTokenLedger();
    return res.json({
      status: 'SUCCESS',
      tokenLedger,
      overview: getScraperOverviewStats(),
    });
  });

  // 3c. One-Button Free-Tier AI Rotation Auto-Scraper & Local JSON Archives
  router.get('/rotation-status', requireAuthOrTrialSession, (_req, res) => {
    return res.json({
      status: 'SUCCESS',
      rotationStatus: getAutoScraperRotationStatus(),
      jsonArchives: listJsonArchives(),
    });
  });

  router.post('/rotation/skip-target', requirePinOrFirebaseAdmin, (_req, res) => {
    const rotationStatus = skipToNextCuratedTarget();
    return res.json({
      status: 'SUCCESS',
      rotationStatus,
    });
  });

  router.post('/one-click-scrape', requireAuthOrTrialSession, requireActiveLicense, scraperAiRateGuard, standardJson, async (req, res) => {
    if (getOfflineMode()) {
      return res.status(409).json({
        error:
          'Offline Queue Mode is enabled. Disable Offline Queue Mode to run the One-Button Free-Tier AI Auto-Scraper.',
      });
    }

    const overrideQuery =
      typeof req.body?.overrideQuery === 'string' ? req.body.overrideQuery.trim().slice(0, 400) : null;
    const maxSourcesRaw = Number(req.body?.maxSources);
    const maxSources = Number.isFinite(maxSourcesRaw)
      ? Math.max(2, Math.min(10, Math.trunc(maxSourcesRaw)))
      : 6;

    try {
      const result = await runOneClickFreeTierAutoScraper({
        overrideQuery: overrideQuery || null,
        maxSources,
        autoQueueOemUrls: req.body?.autoQueueOemUrls !== false,
      });

      return res.status(201).json({
        status: 'SUCCESS',
        run: result.run,
        archive: result.archive,
        document: result.document,
        savedRecords: result.savedRecords,
        quarantinedItems: result.quarantinedItems,
        rotationStatus: result.rotationStatus,
        tokenLedger: result.tokenLedger,
        overview: result.overview,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'One-button automated scraping failed.',
        rotationStatus: getAutoScraperRotationStatus(),
        tokenLedger: getTokenLedger(),
        overview: getScraperOverviewStats(),
      });
    }
  });

  router.get('/json-archives', requireAuthOrTrialSession, (_req, res) => {
    return res.json({
      status: 'SUCCESS',
      archives: listJsonArchives(),
    });
  });

  router.get('/json-archives/:archiveId', requireAuthOrTrialSession, (req, res) => {
    const archiveId = String(req.params.archiveId || '').trim();
    if (!isValidArchiveId(archiveId)) {
      return res.status(400).json({ error: 'Invalid JSON archive identifier.' });
    }
    const found = getJsonArchiveById(archiveId);
    if (!found || !found.document) {
      return res.status(404).json({ error: 'JSON archive not found.' });
    }
    return res.json({
      status: 'SUCCESS',
      entry: found.entry,
      document: found.document,
    });
  });

  router.get('/json-archives/:archiveId/download', requireAuthOrTrialSession, (req, res) => {
    const archiveId = String(req.params.archiveId || '').trim();
    if (!isValidArchiveId(archiveId)) {
      return res.status(400).json({ error: 'Invalid JSON archive identifier.' });
    }
    const found = getJsonArchiveById(archiveId);
    if (!found || !found.document) {
      return res.status(404).json({ error: 'JSON archive file not found.' });
    }
    const safeFilename = found.entry.filename.replace(/[^a-zA-Z0-9_.-]/g, '_');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    return res.send(JSON.stringify(found.document, null, 2));
  });

  // 3d. Paginated OEM Scraper History (View Details, Re-scrape, Entry-Only Delete)
  router.get('/history', requireAuthOrTrialSession, (req, res) => {
    const pageRaw = Number(req.query.page);
    const pageSizeRaw = Number(req.query.pageSize);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 140) : '';
    const paginated = listPaginatedAutoSearchRuns({
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      pageSize: Number.isFinite(pageSizeRaw) ? pageSizeRaw : 6,
      q,
    });
    return res.json({
      status: 'SUCCESS',
      ...paginated,
    });
  });

  router.delete('/history/:runId', requirePinOrFirebaseAdmin, (req, res) => {
    const runId = String(req.params.runId || '').trim();
    if (!SAFE_ID_REGEX.test(runId)) {
      return res.status(400).json({ error: 'Invalid history run identifier.' });
    }
    const deleted = deleteAutoSearchRunById(runId);
    if (!deleted) {
      return res.status(404).json({ error: 'Scraper history entry not found.' });
    }
    return res.json({
      status: 'SUCCESS',
      deleted: true,
      preservedRecords: true,
      overview: getScraperOverviewStats(),
    });
  });

  router.post('/history/:runId/rescrape', requirePinOrFirebaseAdmin, scraperAiRateGuard, async (req, res) => {
    const runId = String(req.params.runId || '').trim();
    if (!SAFE_ID_REGEX.test(runId)) {
      return res.status(400).json({ error: 'Invalid history run identifier.' });
    }
    if (getOfflineMode()) {
      return res.status(409).json({
        error: 'Offline Queue Mode is enabled. Disable Offline Queue Mode to re-scrape this entry.',
      });
    }
    const original = getAutoSearchRunById(runId);
    if (!original) {
      return res.status(404).json({ error: 'Scraper history entry not found.' });
    }

    try {
      const result = await runOneClickFreeTierAutoScraper({
        overrideQuery: original.query,
        overrideVehicle: original.vehicle_context,
        maxSources: 6,
        autoQueueOemUrls: true,
      });

      return res.status(201).json({
        status: 'SUCCESS',
        originalRunId: runId,
        run: result.run,
        archive: result.archive,
        savedRecords: result.savedRecords,
        quarantinedItems: result.quarantinedItems,
        duplicates: listHydratedDuplicateFlags('open'),
        rotationStatus: result.rotationStatus,
        tokenLedger: result.tokenLedger,
        overview: result.overview,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Re-scrape failed.',
        overview: getScraperOverviewStats(),
      });
    }
  });

  // 3e. Scraper Analytics (Recharts OEM vs. Aftermarket & Verified vs. Unverified)
  router.get('/analytics', requireAuthOrTrialSession, (_req, res) => {
    const analytics = computeScraperAnalytics({
      records: listScraperRecords(),
      quarantine: listQuarantineItems('all'),
      duplicateFlags: listDuplicateSimilarityFlags('all'),
      savedHistoryRuns: listAutoSearchRuns().length,
    });
    return res.json({
      status: 'SUCCESS',
      analytics,
    });
  });

  // 3f. Background Content-Similarity Duplicate Flags & Review Drawer API
  router.get('/duplicates', requireAuthOrTrialSession, (req, res) => {
    const statusParam = req.query.status === 'all' ? 'all' : 'open';
    const payload = listHydratedDuplicateFlags(statusParam);
    return res.json({
      status: 'SUCCESS',
      ...payload,
    });
  });

  router.post('/duplicates/scan', requireAuthOrTrialSession, requireActiveLicense, standardJson, (req, res) => {
    const thresholdRaw = Number(req.body?.threshold);
    const threshold =
      Number.isFinite(thresholdRaw) && thresholdRaw >= 0.5 && thresholdRaw <= 0.99
        ? thresholdRaw
        : DEFAULT_SIMILARITY_THRESHOLD;

    const newlyFlagged = rescanDatabaseForDuplicates(threshold);
    const payload = listHydratedDuplicateFlags('open');
    return res.json({
      status: 'SUCCESS',
      newlyFlaggedCount: newlyFlagged.length,
      ...payload,
      overview: getScraperOverviewStats(),
    });
  });

  router.post('/duplicates/:flagId/resolve', requirePinOrFirebaseAdmin, standardJson, (req, res) => {
    const flagId = String(req.params.flagId || '').trim();
    if (!SAFE_ID_REGEX.test(flagId)) {
      return res.status(400).json({ error: 'Invalid duplicate flag identifier.' });
    }
    const action = req.body?.action;
    if (action !== 'kept_both' && action !== 'dismissed' && action !== 'duplicate_deleted') {
      return res.status(400).json({
        error: 'action must be "kept_both", "dismissed", or "duplicate_deleted".',
      });
    }

    const result = resolveDuplicateSimilarityFlag(flagId, action);
    if (!result) {
      return res.status(404).json({ error: 'Duplicate similarity flag not found.' });
    }

    return res.json({
      status: 'SUCCESS',
      flag: result.flag,
      deletedRecordId: result.deletedRecordId,
      duplicates: listHydratedDuplicateFlags('open'),
      overview: getScraperOverviewStats(),
    });
  });

  // 4. OEM Domain Registry (Allowlist Governance)
  router.get('/oem-registry', requireAuthOrTrialSession, (_req, res) => {
    res.json({ status: 'SUCCESS', entries: listOemRegistryEntries() });
  });

  router.post('/oem-registry/check', requireAuthOrTrialSession, standardJson, (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      return res.status(400).json({ error: 'Enter a URL to test against the OEM Domain Registry.' });
    }
    const result = matchOemRegistryForUrl(rawUrl);
    return res.json({ status: 'SUCCESS', ...result });
  });

  router.post('/oem-registry', requirePinOrFirebaseAdmin, standardJson, (req, res) => {
    try {
      const actor = resolveAdminActor(req as AuthenticatedRequest);
      const entry = upsertOemRegistryEntry(
        {
          domain: typeof req.body?.domain === 'string' ? req.body.domain : '',
          label: typeof req.body?.label === 'string' ? req.body.label : '',
          manufacturer_family:
            typeof req.body?.manufacturer_family === 'string' ? req.body.manufacturer_family : '',
          source_tier: req.body?.source_tier,
          allowed_path_prefixes: Array.isArray(req.body?.allowed_path_prefixes)
            ? req.body.allowed_path_prefixes
            : ['/'],
          requests_per_second: req.body?.requests_per_second,
          crawl_delay_sec: req.body?.crawl_delay_sec,
          enabled: req.body?.enabled,
          notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
        },
        actor
      );
      return res.status(201).json({
        status: 'SUCCESS',
        entry,
        entries: listOemRegistryEntries(),
        overview: getScraperOverviewStats(),
      });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save OEM Registry entry.',
      });
    }
  });

  router.delete('/oem-registry/:domain', requirePinOrFirebaseAdmin, (req, res) => {
    const deleted = deleteOemRegistryEntry(String(req.params.domain));
    if (!deleted) {
      return res.status(404).json({ error: 'OEM Registry domain not found.' });
    }
    return res.json({
      status: 'SUCCESS',
      entries: listOemRegistryEntries(),
      overview: getScraperOverviewStats(),
    });
  });

  // 5. Quarantine Console & Spec Conflicts
  router.get('/quarantine', requireAuthOrTrialSession, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const validStatus =
      status === 'pending' || status === 'promoted' || status === 'purged' || status === 'all'
        ? status
        : 'all';
    res.json({ status: 'SUCCESS', items: listQuarantineItems(validStatus) });
  });

  router.post('/quarantine/:id/promote', requirePinOrFirebaseAdmin, standardJson, (req, res) => {
    const item = getQuarantineItemById(String(req.params.id));
    if (!item) {
      return res.status(404).json({ error: 'Quarantine item not found.' });
    }
    const candidate = req.body?.payload ?? item.payload;
    const validation = validateScraperRecord(candidate);
    if (!validation.valid) {
      return res.status(422).json({
        error: 'Candidate still fails schema or anti-placeholder validation.',
        schemaErrors: validation.schemaErrors,
        placeholderViolations: validation.placeholderViolations,
      });
    }

    const actor = resolveAdminActor(req as AuthenticatedRequest);
    const typedRecord = candidate as AutomotiveScraperRecord;
    typedRecord.data_quality = {
      ...typedRecord.data_quality,
      verification_status: 'verified',
    };
    const { record } = upsertScraperRecord(typedRecord);

    item.status = 'promoted';
    item.payload = record as unknown as Record<string, unknown>;
    item.violations = [];
    item.schema_errors = [];
    item.resolved_at = new Date().toISOString();
    item.resolved_by = actor;
    item.promoted_record_id = record.record_id;
    updateQuarantineItem(item);

    return res.json({
      status: 'SUCCESS',
      record,
      item,
      overview: getScraperOverviewStats(),
    });
  });

  router.post('/quarantine/:id/purge', requirePinOrFirebaseAdmin, (req, res) => {
    const item = getQuarantineItemById(String(req.params.id));
    if (!item) {
      return res.status(404).json({ error: 'Quarantine item not found.' });
    }
    item.status = 'purged';
    item.resolved_at = new Date().toISOString();
    item.resolved_by = resolveAdminActor(req as AuthenticatedRequest);
    updateQuarantineItem(item);
    return res.json({ status: 'SUCCESS', item, overview: getScraperOverviewStats() });
  });

  router.get('/conflicts', requireAuthOrTrialSession, (_req, res) => {
    res.json({ status: 'SUCCESS', conflicts: listSpecConflicts() });
  });

  router.post('/conflicts/:id/resolve', requirePinOrFirebaseAdmin, standardJson, (req, res) => {
    const resolution = req.body?.resolution;
    if (resolution !== 'resolved_keep_existing' && resolution !== 'resolved_use_incoming') {
      return res.status(400).json({
        error: 'resolution must be "resolved_keep_existing" or "resolved_use_incoming".',
      });
    }
    const updated = resolveSpecConflict(String(req.params.id), resolution);
    if (!updated) {
      return res.status(404).json({ error: 'Conflict record not found.' });
    }
    return res.json({
      status: 'SUCCESS',
      conflict: updated,
      overview: getScraperOverviewStats(),
    });
  });

  // 6. Hierarchical CSV Database Explorer & ZIP Package Export
  router.get('/csv/tree', requireAuthOrTrialSession, (_req, res) => {
    const compiled = compileCsvDatabaseInMemory(listScraperRecords());
    res.json({ status: 'SUCCESS', tree: compiled.tree });
  });

  router.get('/csv/preview', requireAuthOrTrialSession, (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
    const preview = previewCompiledCsvFile(listScraperRecords(), relPath, 50);
    if (!preview) {
      return res.status(404).json({ error: 'CSV file not found in compiled database.' });
    }
    return res.json({ status: 'SUCCESS', preview });
  });

  router.get('/csv/download-zip', requireAuthOrTrialSession, async (_req, res) => {
    try {
      const zipBuffer = await buildCompiledCsvZipBuffer(listScraperRecords());
      const dateSlug = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="autoelectric_ecu_scraper_csv_${dateSlug}.zip"`
      );
      return res.send(zipBuffer);
    } catch (err) {
      console.error('[Scraper] /csv/download-zip failed:', err);
      return res.status(500).json({
        error: 'Unable to build CSV database ZIP.',
      });
    }
  });

  return router;
}
