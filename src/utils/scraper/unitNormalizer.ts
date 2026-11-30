/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { AutomotiveScraperRecord, NormalizedUnitEntry } from '../../types/scraperPlugin';

export type UnitDisplaySystem = 'dual' | 'si' | 'imperial';

const roundNum = (n: number, decimals = 2): number => {
  const factor = Math.pow(10, decimals);
  return Math.round(n * factor) / factor;
};

const formatVal = (val: number | [number, number], unit: string): string => {
  if (Array.isArray(val)) {
    return `${val[0].toLocaleString('en-US')}–${val[1].toLocaleString('en-US')} ${unit}`;
  }
  return `${val.toLocaleString('en-US')} ${unit}`;
};

interface ConversionResult {
  quantity: NormalizedUnitEntry['quantity'];
  si_value: number | [number, number];
  si_unit: string;
  imperial_value: number | [number, number] | null;
  imperial_unit: string | null;
  original_fragment: string;
}

function convertRangeOrSingle(
  low: number,
  high: number | null,
  fn: (v: number) => number,
  decimals = 2
): number | [number, number] {
  if (high === null) return roundNum(fn(low), decimals);
  return [roundNum(fn(low), decimals), roundNum(fn(high), decimals)];
}

/**
 * Parses automotive technical measurements (pressure, temperature, resistance, voltage,
 * current, frequency, time) and computes lossless SI + Imperial normalized values while
 * preserving the verbatim OEM string.
 */
export function parseAutomotiveMeasurement(rawText: string): ConversionResult | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const cleaned = rawText.replace(/,/g, '');

  // 1. Pressure: kPa, MPa, bar, psi, inHg
  const pressureMatch = cleaned.match(
    /(-?\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(-?\d+(?:\.\d+)?))?\s*(kpa|mpa|bar|psi|inhg)\b/i
  );
  if (pressureMatch) {
    const low = parseFloat(pressureMatch[1]);
    const high = pressureMatch[2] !== undefined ? parseFloat(pressureMatch[2]) : null;
    const u = pressureMatch[3].toLowerCase();
    const toKpa = (v: number) => {
      if (u === 'kpa') return v;
      if (u === 'mpa') return v * 1000;
      if (u === 'bar') return v * 100;
      if (u === 'psi') return v * 6.89476;
      if (u === 'inhg') return v * 3.38639;
      return v;
    };
    const toPsi = (v: number) => toKpa(v) * 0.145038;
    return {
      quantity: 'pressure',
      si_value: convertRangeOrSingle(low, high, toKpa, 1),
      si_unit: 'kPa',
      imperial_value: convertRangeOrSingle(low, high, toPsi, 1),
      imperial_unit: 'psi',
      original_fragment: pressureMatch[0].trim(),
    };
  }

  // 2. Temperature: °C, C, °F, F
  const tempMatch = cleaned.match(
    /(-?\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(-?\d+(?:\.\d+)?))?\s*(?:°\s*([cf])|\bdeg\s*([cf]))\b/i
  );
  if (tempMatch) {
    const low = parseFloat(tempMatch[1]);
    const high = tempMatch[2] !== undefined ? parseFloat(tempMatch[2]) : null;
    const u = (tempMatch[3] || tempMatch[4]).toLowerCase();
    const toC = (v: number) => (u === 'c' ? v : ((v - 32) * 5) / 9);
    const toF = (v: number) => (u === 'f' ? v : (v * 9) / 5 + 32);
    return {
      quantity: 'temperature',
      si_value: convertRangeOrSingle(low, high, toC, 1),
      si_unit: '°C',
      imperial_value: convertRangeOrSingle(low, high, toF, 1),
      imperial_unit: '°F',
      original_fragment: tempMatch[0].trim(),
    };
  }

  // 3. Resistance: MΩ, kΩ, Ω, kohm, ohm
  const resMatch = cleaned.match(
    /(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(mω|kω|ω|mohm|kohm|ohms?)/i
  );
  if (resMatch) {
    const low = parseFloat(resMatch[1]);
    const high = resMatch[2] !== undefined ? parseFloat(resMatch[2]) : null;
    const u = resMatch[3].toLowerCase();
    const mult = u.startsWith('m') ? 1_000_000 : u.startsWith('k') ? 1_000 : 1;
    const toOhms = (v: number) => v * mult;
    const toKOhms = (v: number) => (v * mult) / 1000;
    const showKOhm = low * mult >= 1000;
    return {
      quantity: 'resistance',
      si_value: convertRangeOrSingle(low, high, toOhms, mult === 1 ? 2 : 1),
      si_unit: 'Ω',
      imperial_value: showKOhm ? convertRangeOrSingle(low, high, toKOhms, 3) : null,
      imperial_unit: showKOhm ? 'kΩ' : null,
      original_fragment: resMatch[0].trim(),
    };
  }

  // 4. Voltage: mVpp, Vpp, mV, V
  const voltMatch = cleaned.match(
    /(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(mvpp|vpp|mv|v)\b/i
  );
  if (voltMatch) {
    const low = parseFloat(voltMatch[1]);
    const high = voltMatch[2] !== undefined ? parseFloat(voltMatch[2]) : null;
    const u = voltMatch[3].toLowerCase();
    const isMilli = u.startsWith('mv');
    const isVpp = u.endsWith('pp');
    const toVolts = (v: number) => (isMilli ? v / 1000 : v);
    const toMilliVolts = (v: number) => (isMilli ? v : v * 1000);
    return {
      quantity: 'voltage',
      si_value: convertRangeOrSingle(low, high, toVolts, 3),
      si_unit: isVpp ? 'Vpp' : 'V',
      imperial_value: low < 1 || isMilli ? convertRangeOrSingle(low, high, toMilliVolts, 1) : null,
      imperial_unit: low < 1 || isMilli ? (isVpp ? 'mVpp' : 'mV') : null,
      original_fragment: voltMatch[0].trim(),
    };
  }

  // 5. Current: mA, A
  const currMatch = cleaned.match(
    /(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(ma|amps?|a)\b/i
  );
  if (currMatch) {
    const low = parseFloat(currMatch[1]);
    const high = currMatch[2] !== undefined ? parseFloat(currMatch[2]) : null;
    const u = currMatch[3].toLowerCase();
    const isMa = u === 'ma';
    const toAmps = (v: number) => (isMa ? v / 1000 : v);
    const toMa = (v: number) => (isMa ? v : v * 1000);
    return {
      quantity: 'current',
      si_value: convertRangeOrSingle(low, high, toAmps, 3),
      si_unit: 'A',
      imperial_value: isMa || low < 1 ? convertRangeOrSingle(low, high, toMa, 1) : null,
      imperial_unit: isMa || low < 1 ? 'mA' : null,
      original_fragment: currMatch[0].trim(),
    };
  }

  // 6. Frequency: kHz, Hz
  const freqMatch = cleaned.match(
    /(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(khz|hz)\b/i
  );
  if (freqMatch) {
    const low = parseFloat(freqMatch[1]);
    const high = freqMatch[2] !== undefined ? parseFloat(freqMatch[2]) : null;
    const u = freqMatch[3].toLowerCase();
    const isKhz = u === 'khz';
    const toHz = (v: number) => (isKhz ? v * 1000 : v);
    const toKhz = (v: number) => (isKhz ? v : v / 1000);
    return {
      quantity: 'frequency',
      si_value: convertRangeOrSingle(low, high, toHz, 1),
      si_unit: 'Hz',
      imperial_value: isKhz || low >= 1000 ? convertRangeOrSingle(low, high, toKhz, 2) : null,
      imperial_unit: isKhz || low >= 1000 ? 'kHz' : null,
      original_fragment: freqMatch[0].trim(),
    };
  }

  // 7. Time: µs, us, ms, s
  const timeMatch = cleaned.match(
    /(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(µs|us|ms)\b/i
  );
  if (timeMatch) {
    const low = parseFloat(timeMatch[1]);
    const high = timeMatch[2] !== undefined ? parseFloat(timeMatch[2]) : null;
    const u = timeMatch[3].toLowerCase();
    const isUs = u === 'µs' || u === 'us';
    const toMs = (v: number) => (isUs ? v / 1000 : v);
    const toUs = (v: number) => (isUs ? v : v * 1000);
    return {
      quantity: 'time',
      si_value: convertRangeOrSingle(low, high, toMs, 3),
      si_unit: 'ms',
      imperial_value: isUs ? convertRangeOrSingle(low, high, toUs, 1) : null,
      imperial_unit: isUs ? 'µs' : null,
      original_fragment: timeMatch[0].trim(),
    };
  }

  return null;
}

export function normalizeSpecValue(rawText: string): NormalizedUnitEntry | null {
  const conv = parseAutomotiveMeasurement(rawText);
  if (!conv) return null;
  return {
    value: conv.si_value,
    unit: conv.si_unit,
    original: rawText,
    quantity: conv.quantity,
    si_value: conv.si_value,
    si_unit: conv.si_unit,
    imperial_value: conv.imperial_value,
    imperial_unit: conv.imperial_unit,
    formatted_si: formatVal(conv.si_value, conv.si_unit),
    formatted_imperial:
      conv.imperial_value !== null && conv.imperial_unit
        ? formatVal(conv.imperial_value, conv.imperial_unit)
        : null,
  };
}

export function formatMeasurementForDisplay(
  rawText: string | null | undefined,
  system: UnitDisplaySystem,
  precomputed?: NormalizedUnitEntry | null
): string {
  if (!rawText) return '—';
  const entry = precomputed ?? normalizeSpecValue(rawText);
  if (!entry || !entry.formatted_si) return rawText;

  if (system === 'si') {
    return entry.formatted_si;
  }
  if (system === 'imperial') {
    return entry.formatted_imperial ?? entry.formatted_si;
  }
  if (entry.formatted_imperial && entry.formatted_imperial !== entry.formatted_si) {
    return `${rawText} (${entry.formatted_si} / ${entry.formatted_imperial})`;
  }
  return rawText;
}

const SPEC_KEYS_TO_NORMALIZE: Array<keyof AutomotiveScraperRecord['technical_specifications']> = [
  'operating_voltage',
  'reference_voltage',
  'resistance',
  'signal_voltage',
  'frequency',
  'ground_voltage_drop_limit',
  'coil_primary_resistance',
  'coil_secondary_resistance',
  'injector_resistance',
  'relay_coil_resistance',
  'current_consumption',
  'ecu_driver_max_current',
  'measurement_conditions',
];

export function normalizeRecordInPlace(record: AutomotiveScraperRecord): AutomotiveScraperRecord {
  const normalized: Record<string, NormalizedUnitEntry> = {
    ...(record.technical_specifications.normalized_units ?? {}),
  };

  for (const key of SPEC_KEYS_TO_NORMALIZE) {
    const val = record.technical_specifications[key];
    if (typeof val === 'string' && val.trim()) {
      const entry = normalizeSpecValue(val);
      if (entry) {
        normalized[key] = entry;
      }
    }
  }

  record.technical_specifications.normalized_units =
    Object.keys(normalized).length > 0 ? normalized : null;
  return record;
}
