/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { AutomotiveScraperRecord } from '../../types/scraperPlugin';

export type TrustClassificationTier = 'OEM Verified' | 'Unverified' | 'Low Rating';

export interface StructuredFolderPath {
  brand: string;
  model: string;
  yearModel: string;
  tier: TrustClassificationTier;
  fullPath: string;
}

export interface RecordTrustClassification {
  recordId: string;
  tier: TrustClassificationTier;
  score: number;
  supportingEvidence: string[];
  folderPath: StructuredFolderPath;
  classifiedAt: string;
}

export interface ClassifiedYearModelNode {
  yearModel: string;
  records: Array<{
    record: AutomotiveScraperRecord;
    classification: RecordTrustClassification;
  }>;
  counts: Record<TrustClassificationTier, number>;
}

export interface ClassifiedModelNode {
  model: string;
  yearModels: ClassifiedYearModelNode[];
  totalRecords: number;
  counts: Record<TrustClassificationTier, number>;
}

export interface ClassifiedBrandNode {
  brand: string;
  models: ClassifiedModelNode[];
  totalRecords: number;
  counts: Record<TrustClassificationTier, number>;
}

export interface StructuredDatabaseTree {
  brands: ClassifiedBrandNode[];
  totalRecords: number;
  counts: Record<TrustClassificationTier, number>;
  classificationsById: Record<string, RecordTrustClassification>;
}

function sanitizeFolderName(raw: string | null | undefined, fallback: string): string {
  if (!raw || !raw.trim()) return fallback;
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function resolveVehicleFolderSegments(record: AutomotiveScraperRecord): {
  brand: string;
  model: string;
  yearModel: string;
} {
  const rawBrand = record.vehicle.brand || record.vehicle.manufacturer;
  const brand = sanitizeFolderName(rawBrand, 'Generic Automotive');
  const model = sanitizeFolderName(record.vehicle.model, 'Universal Platform');
  const yStart = record.vehicle.year_start;
  const yEnd = record.vehicle.year_end;

  let yearLabel = 'All Years';
  if (typeof yStart === 'number' && Number.isFinite(yStart)) {
    if (typeof yEnd === 'number' && Number.isFinite(yEnd) && yEnd !== yStart) {
      yearLabel = `${yStart}-${yEnd}`;
    } else {
      yearLabel = String(yStart);
    }
  } else if (typeof yEnd === 'number' && Number.isFinite(yEnd)) {
    yearLabel = String(yEnd);
  }

  return { brand, model, yearModel: sanitizeFolderName(yearLabel, 'All Years') };
}

function countPopulatedTechnicalSpecs(record: AutomotiveScraperRecord): number {
  const s = record.technical_specifications;
  const fields: Array<string | null | undefined> = [
    s.operating_voltage,
    s.reference_voltage,
    s.resistance,
    s.signal_voltage,
    s.frequency,
    s.duty_cycle,
    s.waveform_type,
    s.measurement_conditions,
    s.continuity,
    s.current_consumption,
    s.ground_voltage_drop_limit,
    s.coil_primary_resistance,
    s.coil_secondary_resistance,
    s.injector_resistance,
    s.fuse_rating,
    s.relay_coil_resistance,
    s.ecu_driver_max_current,
    s.diagnostic_protocol,
    s.firing_order,
    s.idle_rpm,
  ];
  return fields.filter((val) => typeof val === 'string' && val.trim().length > 0).length;
}

export function classifyRecordTrust(record: AutomotiveScraperRecord): RecordTrustClassification {
  const evidence: string[] = [];
  let score = 0;

  if (record.source.source_tier === 'oem_verified') {
    score += 45;
    evidence.push('OEM Verified source tier');
  } else if (record.source.source_tier === 'aftermarket_reference') {
    score += 28;
    evidence.push('Aftermarket engineering reference');
  } else if (record.source.source_tier === 'generic_guidance') {
    score += 18;
    evidence.push('Generic OBD-II guidance');
  } else {
    score += 10;
    evidence.push('AI interpretation — requires bench verification');
  }

  if (record.data_quality.verification_status === 'verified') {
    score += 25;
    evidence.push('Schema & integrity verified');
  } else if (record.data_quality.verification_status === 'partially_verified') {
    score += 15;
    evidence.push('Partially verified fields');
  } else if (record.data_quality.verification_status === 'conflict_flagged') {
    score -= 10;
    evidence.push('Open specification conflict flagged');
  }

  const specCount = countPopulatedTechnicalSpecs(record);
  const structuredCount =
    specCount +
    record.pin_configuration.length +
    record.expected_measurements.length +
    record.diagnostic_procedure.length;

  if (structuredCount >= 4) {
    score += 18;
    evidence.push(`${structuredCount} populated technical specs/pins/steps`);
  } else if (structuredCount >= 1) {
    score += 8;
    evidence.push(`${structuredCount} technical field(s) extracted`);
  }

  if (record.source.source_url && /^https?:\/\//i.test(record.source.source_url)) {
    score += 12;
    evidence.push('Traceable source URL provenance');
  }

  const clampedScore = Math.max(0, Math.min(100, score));
  let tier: TrustClassificationTier;
  if (
    record.source.source_tier === 'oem_verified' &&
    record.data_quality.verification_status === 'verified' &&
    clampedScore >= 75
  ) {
    tier = 'OEM Verified';
  } else if (clampedScore >= 45) {
    tier = 'Unverified';
  } else {
    tier = 'Low Rating';
  }

  const segs = resolveVehicleFolderSegments(record);
  return {
    recordId: record.record_id,
    tier,
    score: clampedScore,
    supportingEvidence: evidence,
    folderPath: {
      ...segs,
      tier,
      fullPath: `${segs.brand}/${segs.model}/${segs.yearModel}/${tier}`,
    },
    classifiedAt: new Date().toISOString(),
  };
}

export function buildStructuredDatabaseTree(
  records: AutomotiveScraperRecord[]
): StructuredDatabaseTree {
  const brandMap = new Map<
    string,
    Map<
      string,
      Map<string, Array<{ record: AutomotiveScraperRecord; classification: RecordTrustClassification }>>
    >
  >();
  const classificationsById: Record<string, RecordTrustClassification> = {};
  const globalCounts: Record<TrustClassificationTier, number> = {
    'OEM Verified': 0,
    Unverified: 0,
    'Low Rating': 0,
  };

  for (const record of records) {
    const classification = classifyRecordTrust(record);
    classificationsById[record.record_id] = classification;
    globalCounts[classification.tier] += 1;

    const { brand, model, yearModel } = classification.folderPath;
    if (!brandMap.has(brand)) brandMap.set(brand, new Map());
    const modelMap = brandMap.get(brand)!;
    if (!modelMap.has(model)) modelMap.set(model, new Map());
    const yearMap = modelMap.get(model)!;
    if (!yearMap.has(yearModel)) yearMap.set(yearModel, []);
    yearMap.get(yearModel)!.push({ record, classification });
  }

  const brands: ClassifiedBrandNode[] = [];
  for (const [brand, modelMap] of Array.from(brandMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const brandCounts: Record<TrustClassificationTier, number> = {
      'OEM Verified': 0,
      Unverified: 0,
      'Low Rating': 0,
    };
    const models: ClassifiedModelNode[] = [];
    let brandTotal = 0;

    for (const [model, yearMap] of Array.from(modelMap.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    )) {
      const modelCounts: Record<TrustClassificationTier, number> = {
        'OEM Verified': 0,
        Unverified: 0,
        'Low Rating': 0,
      };
      const yearModels: ClassifiedYearModelNode[] = [];
      let modelTotal = 0;

      for (const [yearModel, entries] of Array.from(yearMap.entries()).sort((a, b) =>
        a[0].localeCompare(b[0])
      )) {
        const yearCounts: Record<TrustClassificationTier, number> = {
          'OEM Verified': 0,
          Unverified: 0,
          'Low Rating': 0,
        };
        for (const item of entries) {
          yearCounts[item.classification.tier] += 1;
          modelCounts[item.classification.tier] += 1;
          brandCounts[item.classification.tier] += 1;
        }
        yearModels.push({ yearModel, records: entries, counts: yearCounts });
        modelTotal += entries.length;
      }

      models.push({ model, yearModels, totalRecords: modelTotal, counts: modelCounts });
      brandTotal += modelTotal;
    }

    brands.push({ brand, models, totalRecords: brandTotal, counts: brandCounts });
  }

  return {
    brands,
    totalRecords: records.length,
    counts: globalCounts,
    classificationsById,
  };
}
