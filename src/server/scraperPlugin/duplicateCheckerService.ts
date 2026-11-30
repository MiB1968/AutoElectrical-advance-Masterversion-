/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  INFORMATION_DUPLICATION_NOTE,
  type AutomotiveScraperRecord,
  type DuplicateSimilarityFlag,
  type DuplicateSimilarityFlagWithRecords,
} from '../../types/scraperPlugin';
import {
  DEFAULT_SIMILARITY_THRESHOLD,
  findPotentialDuplicatesForBatch,
  scanAllRecordsSimilarity,
} from '../../utils/scraper/contentSimilarity';
import {
  addDuplicateSimilarityFlags,
  getScraperRecordById,
  listDuplicateSimilarityFlags,
  listScraperRecords,
  upsertScraperRecord,
} from './scraperStore';

let lastBackgroundScanAt: string | null = null;
let pendingBackgroundTasks = 0;

/**
 * Stamps detected similarity duplicate metadata onto the newly scraped record
 * while preserving the mandatory "information duplication" note.
 */
function markRecordWithSimilarityFlag(
  recordId: string,
  flag: DuplicateSimilarityFlag
): void {
  const rec = getScraperRecordById(recordId);
  if (!rec) return;

  const prevNotes = (rec.data_quality.notes || '').trim();
  const hasNote = prevNotes.toLowerCase().includes(INFORMATION_DUPLICATION_NOTE);
  const mergedNotes = hasNote
    ? prevNotes
    : prevNotes
      ? `${prevNotes} | Note: ${INFORMATION_DUPLICATION_NOTE}`
      : INFORMATION_DUPLICATION_NOTE;

  const conflictFlags = Array.isArray(rec.data_quality.conflict_flags)
    ? [...rec.data_quality.conflict_flags]
    : [];
  if (!conflictFlags.includes(INFORMATION_DUPLICATION_NOTE)) {
    conflictFlags.push(INFORMATION_DUPLICATION_NOTE);
  }

  rec.data_quality = {
    ...rec.data_quality,
    duplication_note: INFORMATION_DUPLICATION_NOTE,
    is_duplicate: true,
    duplicate_of_record_id: flag.existing_record_id,
    duplicate_match_reason: flag.reason,
    notes: mergedNotes,
    conflict_flags: conflictFlags,
  };

  upsertScraperRecord(rec);
}

/**
 * Runs the 75% balanced content-similarity check for newly scraped records
 * against existing database records and persists any newly detected flags.
 */
export function runPostScrapeSimilarityCheck(
  newRecords: AutomotiveScraperRecord[],
  options?: {
    threshold?: number;
    sourceRunId?: string | null;
    existingBaseline?: AutomotiveScraperRecord[];
  }
): DuplicateSimilarityFlag[] {
  if (!Array.isArray(newRecords) || newRecords.length === 0) {
    return [];
  }

  const threshold = options?.threshold ?? DEFAULT_SIMILARITY_THRESHOLD;
  const newIds = new Set(newRecords.map((r) => r.record_id));
  const baseline =
    options?.existingBaseline ??
    listScraperRecords().filter((r) => !newIds.has(r.record_id));

  const detected = findPotentialDuplicatesForBatch(newRecords, baseline, {
    threshold,
    sourceRunId: options?.sourceRunId ?? null,
  });

  if (detected.length > 0) {
    const added = addDuplicateSimilarityFlags(detected);
    for (const flag of added) {
      markRecordWithSimilarityFlag(flag.new_record_id, flag);
    }
    lastBackgroundScanAt = new Date().toISOString();
    return added;
  }

  lastBackgroundScanAt = new Date().toISOString();
  return [];
}

/**
 * Background utility function scheduled immediately after a new scrape finishes.
 * Checks newly scraped records asynchronously against the existing database for
 * content similarity (>= 75% balanced match) without blocking the scrape pipeline.
 */
export function scheduleBackgroundDuplicateCheck(
  newRecords: AutomotiveScraperRecord[],
  options?: {
    threshold?: number;
    sourceRunId?: string | null;
    existingBaseline?: AutomotiveScraperRecord[];
  }
): Promise<DuplicateSimilarityFlag[]> {
  if (!Array.isArray(newRecords) || newRecords.length === 0) {
    return Promise.resolve([]);
  }

  // Snapshot inputs defensively so mutations during async tick cannot corrupt scoring
  const clonedNew = JSON.parse(JSON.stringify(newRecords)) as AutomotiveScraperRecord[];
  const clonedBaseline = options?.existingBaseline
    ? (JSON.parse(JSON.stringify(options.existingBaseline)) as AutomotiveScraperRecord[])
    : undefined;

  pendingBackgroundTasks += 1;

  return new Promise<DuplicateSimilarityFlag[]>((resolve) => {
    setImmediate(() => {
      try {
        const flags = runPostScrapeSimilarityCheck(clonedNew, {
          threshold: options?.threshold ?? DEFAULT_SIMILARITY_THRESHOLD,
          sourceRunId: options?.sourceRunId ?? null,
          existingBaseline: clonedBaseline,
        });
        resolve(flags);
      } catch {
        resolve([]);
      } finally {
        pendingBackgroundTasks = Math.max(0, pendingBackgroundTasks - 1);
      }
    });
  });
}

/**
 * Full on-demand database scan checking every record pair at the configured
 * similarity threshold (default 75%).
 */
export function rescanDatabaseForDuplicates(
  threshold = DEFAULT_SIMILARITY_THRESHOLD
): DuplicateSimilarityFlag[] {
  const allRecords = listScraperRecords();
  const detected = scanAllRecordsSimilarity(allRecords, threshold);
  const added = addDuplicateSimilarityFlags(detected);
  for (const flag of added) {
    markRecordWithSimilarityFlag(flag.new_record_id, flag);
  }
  lastBackgroundScanAt = new Date().toISOString();
  return added;
}

/**
 * Hydrates persisted duplicate flags with both full records for the
 * Side-by-Side Duplicate Review Drawer.
 */
export function listHydratedDuplicateFlags(
  status: 'open' | 'all' = 'open'
): {
  items: DuplicateSimilarityFlagWithRecords[];
  openCount: number;
  totalCount: number;
  thresholdPercent: number;
  lastScannedAt: string | null;
  backgroundScanRunning: boolean;
} {
  const allFlags = listDuplicateSimilarityFlags('all');
  const filtered = status === 'open' ? allFlags.filter((f) => f.status === 'open') : allFlags;
  const items: DuplicateSimilarityFlagWithRecords[] = filtered.map((flag) => ({
    flag,
    new_record: getScraperRecordById(flag.new_record_id),
    existing_record: getScraperRecordById(flag.existing_record_id),
  }));

  return {
    items,
    openCount: allFlags.filter((f) => f.status === 'open').length,
    totalCount: allFlags.length,
    thresholdPercent: Math.round(DEFAULT_SIMILARITY_THRESHOLD * 100),
    lastScannedAt: lastBackgroundScanAt,
    backgroundScanRunning: pendingBackgroundTasks > 0,
  };
}
