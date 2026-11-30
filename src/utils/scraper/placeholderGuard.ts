/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  SCRAPER_RECORD_TYPES,
  type AutomotiveScraperRecord,
  type PlaceholderViolation,
  type ScraperRecordType,
  type ScraperSourceTier,
} from '../../types/scraperPlugin';

const PLACEHOLDER_EXACT_TOKENS = new Set([
  'tbd',
  'todo',
  'n/a',
  'na',
  'none',
  'unknown',
  'placeholder',
  'sample',
  'dummy',
  'test',
  'xxx',
  'xxxx',
  '12345',
  '00000',
  'lorem ipsum',
  'insert value here',
  'pending',
]);

const PLACEHOLDER_REGEXES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\blorem\s+ipsum\b/i, reason: 'Contains placeholder filler text ("lorem ipsum").' },
  { pattern: /\b(placeholder|dummy|fake[_\s-]?data|mock[_\s-]?spec)\b/i, reason: 'Contains synthetic placeholder token.' },
  { pattern: /\b(todo|tbd|fixme|insert\s+here)\b/i, reason: 'Contains unfinished template marker.' },
  { pattern: /example\.(com|org|net)/i, reason: 'Uses reserved example.com placeholder URL.' },
  { pattern: /^\?{2,}$/, reason: 'Contains question-mark placeholder.' },
];

const VALID_SOURCE_TIERS: ScraperSourceTier[] = [
  'oem_verified',
  'aftermarket_reference',
  'generic_guidance',
  'ai_interpretation',
];

function inspectString(
  fieldPath: string,
  value: unknown,
  violations: PlaceholderViolation[]
): void {
  if (typeof value !== 'string') return;
  const trimmed = value.trim();
  if (!trimmed) return;

  if (PLACEHOLDER_EXACT_TOKENS.has(trimmed.toLowerCase())) {
    violations.push({
      field_path: fieldPath,
      value: trimmed,
      reason: `Rejected placeholder token "${trimmed}" — genuine OEM/bench data or null required.`,
    });
    return;
  }

  for (const rule of PLACEHOLDER_REGEXES) {
    if (rule.pattern.test(trimmed)) {
      violations.push({
        field_path: fieldPath,
        value: trimmed.slice(0, 120),
        reason: rule.reason,
      });
      return;
    }
  }
}

export function detectPlaceholderViolations(
  candidate: Partial<AutomotiveScraperRecord> | Record<string, unknown>
): PlaceholderViolation[] {
  const violations: PlaceholderViolation[] = [];
  const rec = candidate as Partial<AutomotiveScraperRecord>;

  if (rec.vehicle && typeof rec.vehicle === 'object') {
    for (const [k, v] of Object.entries(rec.vehicle)) {
      inspectString(`vehicle.${k}`, v, violations);
    }
  }

  if (rec.component && typeof rec.component === 'object') {
    for (const [k, v] of Object.entries(rec.component)) {
      inspectString(`component.${k}`, v, violations);
    }
  }

  if (rec.technical_specifications && typeof rec.technical_specifications === 'object') {
    for (const [k, v] of Object.entries(rec.technical_specifications)) {
      if (k === 'normalized_units' || k === 'communication_buses') continue;
      inspectString(`technical_specifications.${k}`, v, violations);
    }
  }

  if (Array.isArray(rec.pin_configuration)) {
    rec.pin_configuration.forEach((pin, idx) => {
      if (!pin || typeof pin !== 'object') return;
      inspectString(`pin_configuration[${idx}].pin_number`, pin.pin_number ?? pin.pin, violations);
      inspectString(`pin_configuration[${idx}].terminal_id`, pin.terminal_id ?? pin.terminal, violations);
      inspectString(`pin_configuration[${idx}].function`, pin.function, violations);
      inspectString(
        `pin_configuration[${idx}].expected_voltage_koeo`,
        pin.expected_voltage_koeo ?? pin.expected_voltage,
        violations
      );
    });
  }

  if (rec.dtc_details && typeof rec.dtc_details === 'object') {
    if (typeof rec.dtc_details.obd2_code === 'string' && rec.dtc_details.obd2_code.toUpperCase() === 'P0000') {
      violations.push({
        field_path: 'dtc_details.obd2_code',
        value: 'P0000',
        reason: 'Placeholder DTC code "P0000" is rejected — real OBD-II code required.',
      });
    }
    inspectString('dtc_details.description', rec.dtc_details.description, violations);
  }

  if (rec.waveform_profile && typeof rec.waveform_profile === 'object') {
    inspectString(
      'waveform_profile.normal_waveform_description',
      rec.waveform_profile.normal_waveform_description,
      violations
    );
    inspectString('waveform_profile.expected_amplitude', rec.waveform_profile.expected_amplitude, violations);
  }

  if (Array.isArray(rec.diagnostic_procedure)) {
    rec.diagnostic_procedure.forEach((step, idx) => {
      inspectString(`diagnostic_procedure[${idx}]`, step, violations);
    });
  }

  if (rec.source && typeof rec.source === 'object') {
    inspectString('source.source_url', rec.source.source_url, violations);
    inspectString('source.source_name', rec.source.source_name, violations);
  }

  return violations;
}

export function validateScraperRecord(candidate: unknown): {
  valid: boolean;
  schemaErrors: string[];
  placeholderViolations: PlaceholderViolation[];
} {
  const schemaErrors: string[] = [];
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return {
      valid: false,
      schemaErrors: ['Payload must be a JSON object matching AutomotiveScraperRecord.'],
      placeholderViolations: [],
    };
  }

  const rec = candidate as Partial<AutomotiveScraperRecord>;

  if (!rec.record_id || typeof rec.record_id !== 'string' || rec.record_id.trim().length < 3) {
    schemaErrors.push('record_id must be a non-empty string (at least 3 chars).');
  }
  if (!rec.record_type || !SCRAPER_RECORD_TYPES.includes(rec.record_type as ScraperRecordType)) {
    schemaErrors.push(`record_type must be one of: ${SCRAPER_RECORD_TYPES.join(', ')}.`);
  }
  if (!rec.vehicle || typeof rec.vehicle !== 'object') {
    schemaErrors.push('vehicle object is required.');
  }
  if (!rec.component || typeof rec.component !== 'object') {
    schemaErrors.push('component object is required.');
  }
  if (!rec.technical_specifications || typeof rec.technical_specifications !== 'object') {
    schemaErrors.push('technical_specifications object is required.');
  }
  if (!rec.source || typeof rec.source !== 'object') {
    schemaErrors.push('source provenance object is required.');
  } else if (!VALID_SOURCE_TIERS.includes(rec.source.source_tier)) {
    schemaErrors.push(`source.source_tier must be one of: ${VALID_SOURCE_TIERS.join(', ')}.`);
  }

  // Category-specific integrity checks
  if (rec.record_type === 'ecu_pinout' && (!Array.isArray(rec.pin_configuration) || rec.pin_configuration.length === 0)) {
    schemaErrors.push('ecu_pinout records must contain at least 1 pin_configuration entry.');
  }
  if (rec.record_type === 'dtc_record') {
    const code = rec.dtc_details?.obd2_code;
    if (!code || !/^[PBCU][0-3][0-9A-F]{3}$/i.test(code)) {
      schemaErrors.push('dtc_record must include a valid OBD-II code (e.g., P0335, U0100).');
    }
  }
  if (rec.record_type === 'oscilloscope_waveform' && !rec.waveform_profile?.normal_waveform_description) {
    schemaErrors.push('oscilloscope_waveform must include waveform_profile.normal_waveform_description.');
  }
  if (
    rec.record_type === 'diagnostic_procedure' &&
    (!Array.isArray(rec.diagnostic_procedure) || rec.diagnostic_procedure.length === 0)
  ) {
    schemaErrors.push('diagnostic_procedure records must contain at least 1 diagnostic step.');
  }

  const placeholderViolations = detectPlaceholderViolations(rec);

  return {
    valid: schemaErrors.length === 0 && placeholderViolations.length === 0,
    schemaErrors,
    placeholderViolations,
  };
}
