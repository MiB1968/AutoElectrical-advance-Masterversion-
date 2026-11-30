/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  SCRAPER_RECORD_TYPES,
  SCRAPER_RECORD_TYPE_LABELS,
  type AutomotiveScraperRecord,
  type DuplicateSimilarityFieldDiff,
  type DuplicateSimilarityFlag,
  type QuarantineItem,
  type ScraperAnalyticsCategoryRow,
  type ScraperAnalyticsSummary,
} from '../../types/scraperPlugin';
import { getRecordInformationCategory } from './informationClassifier';

/**
 * Balanced default similarity threshold (75%) confirmed for automatic
 * post-scrape duplicate detection across the local automotive database.
 */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.75;

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'your',
  'motor',
  'corporation',
  'automotive',
  'system',
  'module',
]);

function normalizeText(value: string | null | undefined): string {
  return (value || '')
    .toLowerCase()
    .replace(/kω|kohm/g, ' kohm ')
    .replace(/ω|ohm/g, ' ohm ')
    .replace(/°c/g, ' c ')
    .replace(/°f/g, ' f ')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value: string): Set<string> {
  const norm = normalizeText(value);
  if (!norm) return new Set();
  const tokens = norm
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return new Set(tokens.length > 0 ? tokens : norm.split(' ').filter(Boolean));
}

function buildCharBigrams(value: string): Map<string, number> {
  const compact = normalizeText(value).replace(/\s+/g, '');
  const map = new Map<string, number>();
  if (compact.length < 2) {
    if (compact.length === 1) map.set(compact, 1);
    return map;
  }
  for (let i = 0; i < compact.length - 1; i++) {
    const gram = compact.slice(i, i + 2);
    map.set(gram, (map.get(gram) ?? 0) + 1);
  }
  return map;
}

/**
 * Computes a blended deterministic text similarity score in [0, 1] combining
 * token Jaccard similarity and character bigram Sørensen-Dice similarity.
 */
export function computeTextSimilarity(aRaw: string, bRaw: string): number {
  const a = normalizeText(aRaw);
  const b = normalizeText(bRaw);
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;

  // Token Jaccard
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  let tokenIntersection = 0;
  for (const tok of tokensA) {
    if (tokensB.has(tok)) tokenIntersection += 1;
  }
  const tokenUnion = tokensA.size + tokensB.size - tokenIntersection;
  const jaccard = tokenUnion > 0 ? tokenIntersection / tokenUnion : 0;

  // Character Bigram Sørensen-Dice
  const bigramsA = buildCharBigrams(a);
  const bigramsB = buildCharBigrams(b);
  let totalA = 0;
  let totalB = 0;
  let bigramOverlap = 0;
  for (const [gram, countA] of bigramsA.entries()) {
    totalA += countA;
    const countB = bigramsB.get(gram) ?? 0;
    bigramOverlap += Math.min(countA, countB);
  }
  for (const countB of bigramsB.values()) {
    totalB += countB;
  }
  const dice = totalA + totalB > 0 ? (2 * bigramOverlap) / (totalA + totalB) : 0;

  return Math.max(0, Math.min(1, 0.55 * jaccard + 0.45 * dice));
}

function summarizeVehicle(rec: AutomotiveScraperRecord): string {
  const v = rec.vehicle;
  return [
    v?.brand || v?.manufacturer,
    v?.model,
    v?.engine_code,
    v?.ecu_manufacturer,
    v?.ecu_part_number,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
}

function summarizeComponent(rec: AutomotiveScraperRecord): string {
  const c = rec.component;
  return [c?.name, c?.part_number, c?.component_type, c?.manufacturer]
    .filter(Boolean)
    .join(' ')
    .trim();
}

function summarizeTechnicalSpecs(rec: AutomotiveScraperRecord): string {
  const ts = rec.technical_specifications;
  return [
    ts?.operating_voltage ? `op:${ts.operating_voltage}` : null,
    ts?.reference_voltage ? `ref:${ts.reference_voltage}` : null,
    ts?.resistance ? `res:${ts.resistance}` : null,
    ts?.signal_voltage ? `sig:${ts.signal_voltage}` : null,
    ts?.frequency ? `freq:${ts.frequency}` : null,
    ts?.duty_cycle ? `duty:${ts.duty_cycle}` : null,
    ts?.waveform_type ? `wave:${ts.waveform_type}` : null,
  ]
    .filter(Boolean)
    .join(' | ');
}

function summarizeDtcAndPins(rec: AutomotiveScraperRecord): string {
  const parts: string[] = [];
  if (rec.dtc_details?.obd2_code) {
    parts.push(`${rec.dtc_details.obd2_code} ${rec.dtc_details.description || ''}`.trim());
  }
  if (Array.isArray(rec.pin_configuration) && rec.pin_configuration.length > 0) {
    const pinText = rec.pin_configuration
      .slice(0, 12)
      .map((p) => `${p.pin_number || p.pin || ''} ${p.terminal_id || ''} ${p.function || ''}`.trim())
      .join('; ');
    parts.push(pinText);
  }
  return parts.join(' | ').trim();
}

function summarizeDiagnostics(rec: AutomotiveScraperRecord): string {
  return [
    ...(Array.isArray(rec.diagnostic_procedure) ? rec.diagnostic_procedure.slice(0, 4) : []),
    ...(Array.isArray(rec.failure_symptoms) ? rec.failure_symptoms.slice(0, 4) : []),
  ]
    .join(' | ')
    .trim();
}

export interface RecordSimilarityResult {
  score: number;
  scorePercent: number;
  matchedFields: string[];
  differingFields: string[];
  fieldComparisons: DuplicateSimilarityFieldDiff[];
  reason: string;
}

/**
 * Compares two automotive scraper records across weighted technical dimensions
 * and returns a transparent 0..1 similarity score plus per-field comparison rows.
 */
export function compareScraperRecordsSimilarity(
  newRec: AutomotiveScraperRecord,
  existingRec: AutomotiveScraperRecord
): RecordSimilarityResult {
  const fieldSpecs: Array<{
    field: string;
    label: string;
    weight: number;
    newVal: string;
    existingVal: string;
    customScore?: number;
  }> = [
    {
      field: 'record_type',
      label: 'Record Category',
      weight: 0.14,
      newVal: SCRAPER_RECORD_TYPE_LABELS[newRec.record_type] || newRec.record_type,
      existingVal: SCRAPER_RECORD_TYPE_LABELS[existingRec.record_type] || existingRec.record_type,
      customScore: newRec.record_type === existingRec.record_type ? 1 : 0.15,
    },
    {
      field: 'vehicle',
      label: 'Vehicle & Engine',
      weight: 0.24,
      newVal: summarizeVehicle(newRec),
      existingVal: summarizeVehicle(existingRec),
    },
    {
      field: 'component',
      label: 'Component & Part No.',
      weight: 0.24,
      newVal: summarizeComponent(newRec),
      existingVal: summarizeComponent(existingRec),
    },
    {
      field: 'technical_specifications',
      label: 'Electrical Specifications',
      weight: 0.18,
      newVal: summarizeTechnicalSpecs(newRec),
      existingVal: summarizeTechnicalSpecs(existingRec),
    },
    {
      field: 'dtc_and_pins',
      label: 'DTC / Pin Configuration',
      weight: 0.12,
      newVal: summarizeDtcAndPins(newRec),
      existingVal: summarizeDtcAndPins(existingRec),
    },
    {
      field: 'diagnostics',
      label: 'Diagnostic Steps & Symptoms',
      weight: 0.08,
      newVal: summarizeDiagnostics(newRec),
      existingVal: summarizeDiagnostics(existingRec),
    },
  ];

  let activeWeightSum = 0;
  let weightedScoreSum = 0;
  const matchedFields: string[] = [];
  const differingFields: string[] = [];
  const fieldComparisons: DuplicateSimilarityFieldDiff[] = [];

  for (const spec of fieldSpecs) {
    const bothEmpty = !spec.newVal.trim() && !spec.existingVal.trim();
    if (bothEmpty) continue;

    const fieldSim =
      spec.customScore !== undefined
        ? spec.customScore
        : computeTextSimilarity(spec.newVal, spec.existingVal);

    activeWeightSum += spec.weight;
    weightedScoreSum += spec.weight * fieldSim;

    const simPct = Math.round(fieldSim * 100);
    const matched = fieldSim >= 0.72;
    if (matched) {
      matchedFields.push(spec.label);
    } else {
      differingFields.push(spec.label);
    }

    fieldComparisons.push({
      field: spec.field,
      label: spec.label,
      new_value: spec.newVal || '—',
      existing_value: spec.existingVal || '—',
      matched,
      similarity: simPct,
    });
  }

  // Exact OBD-II DTC code + same vehicle manufacturer/engine strong boost
  const newDtc = normalizeText(newRec.dtc_details?.obd2_code);
  const existingDtc = normalizeText(existingRec.dtc_details?.obd2_code);
  const sameDtc = Boolean(newDtc && existingDtc && newDtc === existingDtc);

  let finalScore = activeWeightSum > 0 ? weightedScoreSum / activeWeightSum : 0;
  if (sameDtc && computeTextSimilarity(summarizeVehicle(newRec), summarizeVehicle(existingRec)) >= 0.6) {
    finalScore = Math.max(finalScore, 0.85);
  }

  finalScore = Math.max(0, Math.min(1, finalScore));
  const scorePercent = Math.round(finalScore * 100);

  const reason =
    matchedFields.length > 0
      ? `${scorePercent}% content similarity across ${matchedFields.slice(0, 3).join(', ')}`
      : `${scorePercent}% overall content similarity`;

  return {
    score: finalScore,
    scorePercent,
    matchedFields,
    differingFields,
    fieldComparisons,
    reason,
  };
}

/**
 * Checks a newly scraped batch of records against existing database records
 * using the configured content-similarity threshold (default 0.75 = 75%).
 */
export function findPotentialDuplicatesForBatch(
  newRecords: AutomotiveScraperRecord[],
  existingRecords: AutomotiveScraperRecord[],
  options?: {
    threshold?: number;
    sourceRunId?: string | null;
    detectedAtIso?: string;
  }
): DuplicateSimilarityFlag[] {
  const threshold = Math.max(
    0.5,
    Math.min(0.99, Number(options?.threshold ?? DEFAULT_SIMILARITY_THRESHOLD))
  );
  const thresholdPct = Math.round(threshold * 100);
  const detectedAt = options?.detectedAtIso ?? new Date().toISOString();
  const sourceRunId = options?.sourceRunId ?? null;

  const flags: DuplicateSimilarityFlag[] = [];
  const seenPairs = new Set<string>();
  const pool: AutomotiveScraperRecord[] = [...existingRecords];

  for (const newRec of newRecords) {
    let bestMatch: {
      existing: AutomotiveScraperRecord;
      sim: RecordSimilarityResult;
    } | null = null;

    for (const existing of pool) {
      if (existing.record_id === newRec.record_id) continue;
      const pairKey = [newRec.record_id, existing.record_id].sort().join('::');
      if (seenPairs.has(pairKey)) continue;

      const sim = compareScraperRecordsSimilarity(newRec, existing);
      if (sim.score >= threshold) {
        if (!bestMatch || sim.score > bestMatch.sim.score) {
          bestMatch = { existing, sim };
        }
      }
    }

    if (bestMatch) {
      const pairKey = [newRec.record_id, bestMatch.existing.record_id].sort().join('::');
      seenPairs.add(pairKey);
      flags.push({
        flag_id: `dup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        new_record_id: newRec.record_id,
        existing_record_id: bestMatch.existing.record_id,
        similarity_score: bestMatch.sim.scorePercent,
        threshold_used: thresholdPct,
        matched_fields: bestMatch.sim.matchedFields,
        differing_fields: bestMatch.sim.differingFields,
        field_comparisons: bestMatch.sim.fieldComparisons,
        reason: bestMatch.sim.reason,
        source_run_id: sourceRunId,
        status: 'open',
        detected_at: detectedAt,
        resolved_at: null,
      });
    }

    // Add newly scanned record to pool so intra-batch duplicates are also detected
    if (!pool.some((r) => r.record_id === newRec.record_id)) {
      pool.push(newRec);
    }
  }

  return flags;
}

/**
 * Full-database pairwise similarity scan for on-demand "Rescan Database" checks.
 */
export function scanAllRecordsSimilarity(
  allRecords: AutomotiveScraperRecord[],
  threshold = DEFAULT_SIMILARITY_THRESHOLD
): DuplicateSimilarityFlag[] {
  const clamped = Math.max(0.5, Math.min(0.99, threshold));
  const thresholdPct = Math.round(clamped * 100);
  const nowIso = new Date().toISOString();
  const flags: DuplicateSimilarityFlag[] = [];
  const seenPairs = new Set<string>();

  for (let i = 0; i < allRecords.length; i++) {
    const newer = allRecords[i];
    for (let j = i + 1; j < allRecords.length; j++) {
      const older = allRecords[j];
      const pairKey = [newer.record_id, older.record_id].sort().join('::');
      if (seenPairs.has(pairKey)) continue;

      const sim = compareScraperRecordsSimilarity(newer, older);
      if (sim.score >= clamped) {
        seenPairs.add(pairKey);
        flags.push({
          flag_id: `dup-${Date.now().toString(36)}-${i}-${j}-${Math.random().toString(36).slice(2, 5)}`,
          new_record_id: newer.record_id,
          existing_record_id: older.record_id,
          similarity_score: sim.scorePercent,
          threshold_used: thresholdPct,
          matched_fields: sim.matchedFields,
          differing_fields: sim.differingFields,
          field_comparisons: sim.fieldComparisons,
          reason: sim.reason,
          source_run_id: null,
          status: 'open',
          detected_at: nowIso,
          resolved_at: null,
        });
      }
    }
  }

  return flags.sort((a, b) => b.similarity_score - a.similarity_score);
}

/**
 * Aggregates live scraper database metrics for the Recharts Analytics sub-tab:
 *  - Bar Chart: OEM vs. Aftermarket records scraped (overall + by category)
 *  - Pie Chart: Verified vs. Unverified sources in the database
 */
export function computeScraperAnalytics(params: {
  records: AutomotiveScraperRecord[];
  quarantine?: QuarantineItem[];
  duplicateFlags?: DuplicateSimilarityFlag[];
  savedHistoryRuns?: number;
}): ScraperAnalyticsSummary {
  const { records, quarantine = [], duplicateFlags = [], savedHistoryRuns = 0 } = params;

  const byCategoryMap = new Map<string, ScraperAnalyticsCategoryRow>();
  for (const rt of SCRAPER_RECORD_TYPES) {
    byCategoryMap.set(rt, {
      record_type: rt,
      label: SCRAPER_RECORD_TYPE_LABELS[rt],
      oem: 0,
      aftermarket: 0,
      unverified: 0,
      total: 0,
    });
  }

  let oemCount = 0;
  let aftermarketCount = 0;
  let unverifiedCategoryCount = 0;
  let verifiedSourcesCount = 0;
  let unverifiedSourcesCount = 0;

  for (const rec of records) {
    const infoCat = getRecordInformationCategory(rec);
    const row = byCategoryMap.get(rec.record_type);

    if (infoCat === 'OEM') {
      oemCount += 1;
      if (row) row.oem += 1;
    } else if (infoCat === 'Aftermarket information') {
      aftermarketCount += 1;
      if (row) row.aftermarket += 1;
    } else {
      unverifiedCategoryCount += 1;
      if (row) row.unverified += 1;
    }
    if (row) row.total += 1;

    const isVerifiedSource =
      rec.data_quality?.verification_status === 'verified' ||
      (rec.source?.source_tier === 'oem_verified' &&
        rec.data_quality?.verification_status !== 'unverified');

    if (isVerifiedSource) {
      verifiedSourcesCount += 1;
    } else {
      unverifiedSourcesCount += 1;
    }
  }

  // Pending quarantine items represent unverified/rejected sources found in the DB
  const pendingQuarantineCount = quarantine.filter((q) => q.status === 'pending').length;
  unverifiedSourcesCount += pendingQuarantineCount;

  const totalSourceSample = verifiedSourcesCount + unverifiedSourcesCount;
  const verifiedPct =
    totalSourceSample > 0 ? Math.round((verifiedSourcesCount / totalSourceSample) * 100) : 0;
  const unverifiedPct = totalSourceSample > 0 ? 100 - verifiedPct : 0;

  const openDuplicateFlags = duplicateFlags.filter((f) => f.status === 'open').length;

  return {
    total_records: records.length,
    oem_count: oemCount,
    aftermarket_count: aftermarketCount,
    unverified_count: unverifiedCategoryCount,
    verified_sources_count: verifiedSourcesCount,
    unverified_sources_count: unverifiedSourcesCount,
    verified_percentage: verifiedPct,
    oem_vs_aftermarket_totals: [
      { name: 'OEM', count: oemCount, fill: '#20D889' },
      { name: 'Aftermarket', count: aftermarketCount, fill: '#FFB020' },
    ],
    oem_vs_aftermarket_by_category: Array.from(byCategoryMap.values()),
    verified_vs_unverified_sources: [
      {
        name: 'Verified',
        value: verifiedSourcesCount,
        percentage: verifiedPct,
        fill: '#20D889',
      },
      {
        name: 'Unverified',
        value: unverifiedSourcesCount,
        percentage: unverifiedPct,
        fill: '#F59E0B',
      },
    ],
    open_duplicate_flags: openDuplicateFlags,
    total_duplicate_flags: duplicateFlags.length,
    saved_history_runs: savedHistoryRuns,
    generated_at: new Date().toISOString(),
  };
}
