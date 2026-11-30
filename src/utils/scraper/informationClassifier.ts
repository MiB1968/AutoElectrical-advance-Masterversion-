/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  INFORMATION_DUPLICATION_NOTE,
  type AutoSearchDiscoveredSource,
  type AutoSearchRunResult,
  type AutomotiveScraperRecord,
  type InformationCategory,
  type InformationCategoryCounts,
  type ScraperJsonArchiveDocument,
  type TokenUsageBreakdown,
} from '../../types/scraperPlugin';

const OEM_DOMAIN_KEYWORDS = [
  'techinfo.toyota.com',
  'techinfo.honda.com',
  'motorcraftservice.com',
  'acdelcotds.com',
  'erwin.volkswagen.de',
  'erwin.audi.com',
  'tis.bmw.com',
  'charm.li',
  'nhtsa.gov',
  'service.gm.com',
  'subarunet.com',
  'hyundaitechinfo.com',
  'kiatechinfo.com',
  'nissantechinfo.com',
  'mazdaserviceinfo.com',
  'mitsubishitechinfo.com',
  'isuzu',
];

const AFTERMARKET_DOMAIN_KEYWORDS = [
  'bosch',
  'denso',
  'ngk',
  'delphi',
  'hella',
  'picoauto.com',
  'alldata',
  'mitchell',
  'identifix',
  'autodoc',
  'continental',
  'valeo',
  'marelli',
  'hitachi',
  'autodata',
  'obd-codes.com',
  'troublecodes.net',
  'standardbrand',
  'rockauto',
];

function extractHostname(rawUrl: string | null | undefined): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Classifies an automotive technical record into one of the three user-designated
 * information categories:
 *   1. "OEM"
 *   2. "Aftermarket information"
 *   3. "Unverified"
 */
export function classifyInformationCategory(
  record: AutomotiveScraperRecord,
  options?: { sourceOemAuthorized?: boolean; explicitHint?: string | null }
): InformationCategory {
  const hint = (options?.explicitHint || '').trim().toLowerCase();
  const hostname = extractHostname(record.source?.source_url);
  const sourceName = (record.source?.source_name || '').toLowerCase();
  const tier = record.source?.source_tier;
  const verification = record.data_quality?.verification_status;
  const confidence = Number(record.data_quality?.confidence_score ?? 0);

  const matchesOemDomain =
    Boolean(options?.sourceOemAuthorized) ||
    OEM_DOMAIN_KEYWORDS.some((kw) => hostname.includes(kw) || sourceName.includes(kw));

  const matchesAftermarketDomain = AFTERMARKET_DOMAIN_KEYWORDS.some(
    (kw) => hostname.includes(kw) || sourceName.includes(kw)
  );

  // Explicit OEM authorization or OEM-verified tier always maps to OEM
  if (tier === 'oem_verified' || matchesOemDomain) {
    if (verification !== 'unverified' || matchesOemDomain) {
      return 'OEM';
    }
  }

  if (hint === 'oem' && (confidence >= 0.85 || verification === 'verified')) {
    return 'OEM';
  }

  // Reputable aftermarket reference data
  if (
    tier === 'aftermarket_reference' ||
    matchesAftermarketDomain ||
    hint === 'aftermarket' ||
    hint === 'aftermarket information'
  ) {
    if (confidence >= 0.6 || matchesAftermarketDomain || tier === 'aftermarket_reference') {
      return 'Aftermarket information';
    }
  }

  // Explicit unverified / low confidence / generic / AI-only interpretation
  if (
    verification === 'unverified' ||
    tier === 'generic_guidance' ||
    tier === 'ai_interpretation' ||
    confidence < 0.6
  ) {
    return 'Unverified';
  }

  return 'Aftermarket information';
}

export function getRecordInformationCategory(record: AutomotiveScraperRecord): InformationCategory {
  const existing = record.data_quality?.information_category;
  if (existing === 'OEM' || existing === 'Aftermarket information' || existing === 'Unverified') {
    return existing;
  }
  return classifyInformationCategory(record);
}

function normalizeToken(val: string | null | undefined): string {
  return (val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Computes a deterministic structural fingerprint used to detect duplicate records
 * across the local database without dropping incoming records.
 */
export function computeRecordDuplicationFingerprint(record: AutomotiveScraperRecord): string {
  const make = normalizeToken(record.vehicle?.manufacturer || record.vehicle?.brand);
  const model = normalizeToken(record.vehicle?.model);
  const engine = normalizeToken(record.vehicle?.engine_code);
  const type = normalizeToken(record.record_type);
  const dtc = normalizeToken(record.dtc_details?.obd2_code);
  const part = normalizeToken(record.component?.part_number);
  const comp = normalizeToken(record.component?.name);

  if (dtc) {
    return `dtc::${make}|${model}|${engine}|${dtc}`;
  }
  if (part) {
    return `part::${type}|${make}|${model}|${part}`;
  }
  return `spec::${type}|${make}|${model}|${engine}|${comp}`;
}

export interface DuplicateAnnotationResult {
  annotatedRecords: AutomotiveScraperRecord[];
  duplicateCount: number;
  categoryCounts: InformationCategoryCounts;
}

/**
 * Classifies every incoming record into OEM / Aftermarket information / Unverified,
 * stamps the mandatory "information duplication" note, and flags duplicate matches
 * against existing local database records (and earlier items in the same batch)
 * while preserving every record for auditability.
 */
export function annotateRecordsWithCategoryAndDuplication(
  incomingRecords: AutomotiveScraperRecord[],
  existingRecords: AutomotiveScraperRecord[],
  options?: {
    authorizedUrls?: Set<string>;
    categoryHintsByRecordId?: Map<string, string>;
  }
): DuplicateAnnotationResult {
  const existingByFingerprint = new Map<string, AutomotiveScraperRecord>();
  const existingByDtc = new Map<string, AutomotiveScraperRecord>();

  for (const rec of existingRecords) {
    const fp = computeRecordDuplicationFingerprint(rec);
    if (!existingByFingerprint.has(fp)) {
      existingByFingerprint.set(fp, rec);
    }
    const dtc = normalizeToken(rec.dtc_details?.obd2_code);
    if (dtc && !existingByDtc.has(dtc)) {
      existingByDtc.set(dtc, rec);
    }
  }

  let duplicateCount = 0;
  const categoryCounts: InformationCategoryCounts = {
    oem: 0,
    aftermarket: 0,
    unverified: 0,
  };

  const annotatedRecords: AutomotiveScraperRecord[] = [];

  for (const rec of incomingRecords) {
    const urlKey = (rec.source?.source_url || '').toLowerCase();
    const isOemAuth = Boolean(options?.authorizedUrls?.has(urlKey));
    const explicitHint = options?.categoryHintsByRecordId?.get(rec.record_id) ?? null;

    const infoCategory = classifyInformationCategory(rec, {
      sourceOemAuthorized: isOemAuth,
      explicitHint,
    });

    if (infoCategory === 'OEM') categoryCounts.oem += 1;
    else if (infoCategory === 'Aftermarket information') categoryCounts.aftermarket += 1;
    else categoryCounts.unverified += 1;

    // Align source_tier cleanly when classified as OEM or Unverified
    if (infoCategory === 'OEM' && isOemAuth) {
      rec.source.source_tier = 'oem_verified';
    } else if (infoCategory === 'Unverified' && rec.source.source_tier === 'oem_verified' && !isOemAuth) {
      rec.source.source_tier = 'generic_guidance';
    }

    const fp = computeRecordDuplicationFingerprint(rec);
    const dtc = normalizeToken(rec.dtc_details?.obd2_code);

    let matched: AutomotiveScraperRecord | undefined = existingByFingerprint.get(fp);
    let matchReason: string | null = null;

    if (matched && matched.record_id !== rec.record_id) {
      matchReason = `Matched existing ${matched.record_type} for ${matched.vehicle.manufacturer ?? 'vehicle'} ${matched.vehicle.model ?? ''} (${matched.component.name ?? matched.record_id})`.trim();
    } else if (dtc && existingByDtc.has(dtc)) {
      const dtcMatch = existingByDtc.get(dtc);
      if (dtcMatch && dtcMatch.record_id !== rec.record_id) {
        matched = dtcMatch;
        matchReason = `Matched existing OBD-II DTC ${dtcMatch.dtc_details?.obd2_code ?? dtc.toUpperCase()} (${dtcMatch.record_id})`;
      }
    }

    const isDuplicate = Boolean(matched && matchReason);
    if (isDuplicate) {
      duplicateCount += 1;
    }

    const prevNotes = (rec.data_quality.notes || '').trim();
    const hasDuplicationNote = prevNotes.toLowerCase().includes(INFORMATION_DUPLICATION_NOTE);
    const mergedNotes = hasDuplicationNote
      ? prevNotes
      : prevNotes
        ? `${prevNotes} | Note: ${INFORMATION_DUPLICATION_NOTE}`
        : INFORMATION_DUPLICATION_NOTE;

    const existingFlags = Array.isArray(rec.data_quality.conflict_flags)
      ? [...rec.data_quality.conflict_flags]
      : [];
    if (isDuplicate && !existingFlags.includes(INFORMATION_DUPLICATION_NOTE)) {
      existingFlags.push(INFORMATION_DUPLICATION_NOTE);
    }

    rec.data_quality = {
      ...rec.data_quality,
      information_category: infoCategory,
      duplication_note: INFORMATION_DUPLICATION_NOTE,
      is_duplicate: isDuplicate,
      duplicate_of_record_id: isDuplicate && matched ? matched.record_id : null,
      duplicate_match_reason: matchReason,
      notes: mergedNotes,
      conflict_flags: existingFlags,
    };

    // Register into working map so duplicates within the same batch are also flagged
    if (!existingByFingerprint.has(fp)) {
      existingByFingerprint.set(fp, rec);
    }
    if (dtc && !existingByDtc.has(dtc)) {
      existingByDtc.set(dtc, rec);
    }

    annotatedRecords.push(rec);
  }

  return {
    annotatedRecords,
    duplicateCount,
    categoryCounts,
  };
}

export function countInformationCategories(
  records: AutomotiveScraperRecord[]
): InformationCategoryCounts {
  const counts: InformationCategoryCounts = { oem: 0, aftermarket: 0, unverified: 0 };
  for (const rec of records) {
    const cat = getRecordInformationCategory(rec);
    if (cat === 'OEM') counts.oem += 1;
    else if (cat === 'Aftermarket information') counts.aftermarket += 1;
    else counts.unverified += 1;
  }
  return counts;
}

export function buildJsonArchiveDocument(params: {
  archiveId: string;
  runId: string;
  generatedAt: string;
  automationMode: 'one_button_free_tier_rotation' | 'manual_search';
  rotatedFreeTierAi: string;
  fallbackModelsTried: string[];
  target: ScraperJsonArchiveDocument['target'];
  summary: string;
  records: AutomotiveScraperRecord[];
  discoveredSources: AutoSearchDiscoveredSource[];
  tokenTotals: AutoSearchRunResult['token_totals'];
  tokenStages: TokenUsageBreakdown[];
}): ScraperJsonArchiveDocument {
  const oemRecords: AutomotiveScraperRecord[] = [];
  const aftermarketRecords: AutomotiveScraperRecord[] = [];
  const unverifiedRecords: AutomotiveScraperRecord[] = [];
  let duplicateCount = 0;

  for (const rec of params.records) {
    const cat = getRecordInformationCategory(rec);
    if (cat === 'OEM') oemRecords.push(rec);
    else if (cat === 'Aftermarket information') aftermarketRecords.push(rec);
    else unverifiedRecords.push(rec);

    if (rec.data_quality?.is_duplicate) {
      duplicateCount += 1;
    }
  }

  return {
    schema_version: '2.0.0',
    archive_id: params.archiveId,
    run_id: params.runId,
    generated_at: params.generatedAt,
    note: INFORMATION_DUPLICATION_NOTE,
    automation_mode: params.automationMode,
    rotated_free_tier_ai: params.rotatedFreeTierAi,
    fallback_models_tried: [...params.fallbackModelsTried],
    target: params.target,
    summary: params.summary,
    category_counts: {
      oem: oemRecords.length,
      aftermarket: aftermarketRecords.length,
      unverified: unverifiedRecords.length,
    },
    duplicate_count: duplicateCount,
    token_usage: {
      totals: params.tokenTotals,
      stages: params.tokenStages,
    },
    discovered_sources: params.discoveredSources,
    categories: {
      OEM: oemRecords,
      'Aftermarket information': aftermarketRecords,
      Unverified: unverifiedRecords,
    },
  };
}
