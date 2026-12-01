/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  Elm327CommandResult,
  ObdMode06MonitorResult,
  ObdMode09VehicleInfo,
  ObdValue,
} from './ObdTypes';

/**
 * Decodes Mode 09 PID 02 (Vehicle Identification Number - 17 ASCII characters)
 * from reassembled ISO-TP multiframe or legacy multi-line responses.
 */
export function decodeMode09Vin(result: Elm327CommandResult | null): ObdValue<string> {
  const now = Date.now();
  if (!result) {
    return { status: 'NOT_YET_QUERIED', timestamp: now };
  }
  if (result.statusToken === 'NO_DATA' || result.ecuFrames.length === 0) {
    return { status: 'NO_RESPONSE', timestamp: result.timestamp };
  }

  const vinFrame = result.ecuFrames.find(
    (frame) => frame.modeHex === '09' && frame.pidHex === '02'
  );
  if (!vinFrame || vinFrame.dataBytes.length === 0) {
    return { status: 'NO_RESPONSE', timestamp: result.timestamp };
  }

  // Filter printable ASCII bytes (skip leading item count byte 0x01 and 0x00 padding)
  const asciiChars = vinFrame.dataBytes
    .filter((b) => b >= 0x30 && b <= 0x5a)
    .map((b) => String.fromCharCode(b))
    .join('');

  const match17 = /[A-HJ-NPR-Z0-9]{17}/.exec(asciiChars);
  const extractedVin = match17 ? match17[0] : asciiChars.slice(-17);

  if (extractedVin.length < 11) {
    return {
      status: 'INVALID',
      rawHex: vinFrame.rawLine,
      ecuHeader: vinFrame.ecuHeader,
      timestamp: vinFrame.timestamp,
    };
  }

  return {
    status: 'AVAILABLE',
    value: extractedVin,
    rawHex: vinFrame.rawLine,
    ecuHeader: vinFrame.ecuHeader,
    timestamp: vinFrame.timestamp,
  };
}

/**
 * Decodes Mode 09 PID 04 (Calibration ID - CALID) and PID 0A (ECU Name) ASCII strings.
 */
export function decodeMode09AsciiItems(
  result: Elm327CommandResult | null,
  pidHex: '04' | '0A'
): Record<string, string> {
  const byEcu: Record<string, string> = {};
  if (!result) return byEcu;

  for (const frame of result.ecuFrames) {
    if (frame.modeHex !== '09' || frame.pidHex !== pidHex) continue;
    const text = frame.dataBytes
      .filter((b) => b >= 0x20 && b <= 0x7e)
      .map((b) => String.fromCharCode(b))
      .join('')
      .trim();
    if (text) {
      byEcu[frame.ecuHeader] = text;
    }
  }
  return byEcu;
}

/**
 * Decodes Mode 09 PID 06 (Calibration Verification Numbers - CVN, 4-byte hex per item).
 */
export function decodeMode09Cvn(result: Elm327CommandResult | null): string[] {
  const cvns: string[] = [];
  if (!result) return cvns;

  for (const frame of result.ecuFrames) {
    if (frame.modeHex !== '09' || frame.pidHex !== '06') continue;
    // Byte 0 is typically the count of CVNs (e.g. 0x01), followed by 4 bytes of CVN
    const bytes = frame.dataBytes.length >= 5 ? frame.dataBytes.slice(1) : frame.dataBytes;
    if (bytes.length >= 4) {
      const hex = bytes
        .slice(0, 4)
        .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
        .join('');
      cvns.push(`${frame.ecuHeader}:${hex}`);
    }
  }
  return cvns;
}

export function assembleMode09VehicleInfo(inputs: {
  vinResult: Elm327CommandResult | null;
  calIdResult: Elm327CommandResult | null;
  cvnResult: Elm327CommandResult | null;
  ecuNameResult: Elm327CommandResult | null;
}): ObdMode09VehicleInfo {
  const calIdsByEcu = decodeMode09AsciiItems(inputs.calIdResult, '04');
  return {
    vin: decodeMode09Vin(inputs.vinResult),
    calibrationIds: Object.entries(calIdsByEcu).map(([ecu, cal]) => `${ecu}: ${cal}`),
    calibrationVerificationNumbers: decodeMode09Cvn(inputs.cvnResult),
    ecuNames: decodeMode09AsciiItems(inputs.ecuNameResult, '0A'),
    queriedAtMs: Date.now(),
  };
}

const MODE_06_MONITOR_NAMES: Record<string, string> = {
  '01': 'Exhaust Gas Sensor Monitor Bank 1 — Sensor 1',
  '02': 'Exhaust Gas Sensor Monitor Bank 1 — Sensor 2',
  '21': 'Catalyst Monitor Bank 1',
  '31': 'EGR Monitor Bank 1',
  '35': 'VVT Monitor Bank 1',
  '3B': 'EVAP Monitor (0.020" Leak)',
  'A1': 'Misfire Monitor General Data',
  'A2': 'Misfire Cylinder 1 Data',
};

const MODE_06_UASID_UNITS: Record<number, string> = {
  0x01: 'count',
  0x02: '%',
  0x04: 'rpm',
  0x05: 'mV',
  0x0a: 'mV (0.122/bit)',
  0x0b: 'V',
  0x10: 'ms',
  0x11: 's',
  0x16: 'kPa',
  0x24: 'counts',
  0x8a: 'mV (signed)',
  0x90: 'ms (signed)',
};

/**
 * Decodes Mode 06 (On-Board Monitoring Test Results for Specific Monitored Systems).
 * Standard CAN Mode 06 response record format (8 bytes per monitor test record after Mode 0x46 + MID byte):
 * `[TID, UASID, ValueHi, ValueLo, MinHi, MinLo, MaxHi, MaxLo]`
 */
export function decodeMode06Results(result: Elm327CommandResult | null): ObdMode06MonitorResult[] {
  if (!result) return [];
  const monitors: ObdMode06MonitorResult[] = [];

  for (const frame of result.ecuFrames) {
    if (frame.modeHex !== '06' || !frame.pidHex) continue;
    const midHex = frame.pidHex;
    const b = frame.dataBytes;
    for (let offset = 0; offset + 7 < b.length; offset += 8) {
      const testIdByte = b[offset];
      const uasid = b[offset + 1];
      if (testIdByte === 0x00 && uasid === 0x00 && b[offset + 2] === 0x00 && b[offset + 3] === 0x00) {
        continue;
      }
      const testIdHex = testIdByte.toString(16).toUpperCase().padStart(2, '0');
      const isSigned = (uasid & 0x80) !== 0;
      const toInt16 = (hi: number, lo: number) => {
        const raw = (hi << 8) | lo;
        return isSigned && raw >= 0x8000 ? raw - 0x10000 : raw;
      };
      const measuredValue = toInt16(b[offset + 2], b[offset + 3]);
      const minLimit = toInt16(b[offset + 4], b[offset + 5]);
      const maxLimit = toInt16(b[offset + 6], b[offset + 7]);
      const passed = measuredValue >= minLimit && measuredValue <= maxLimit;

      monitors.push({
        testIdHex,
        componentIdHex: midHex,
        monitorName: MODE_06_MONITOR_NAMES[midHex] || `OBD Monitor MID 0x${midHex}`,
        measuredValue,
        minLimit,
        maxLimit,
        unit: MODE_06_UASID_UNITS[uasid] || `UASID 0x${uasid.toString(16).toUpperCase().padStart(2, '0')}`,
        passed,
        ecuHeader: frame.ecuHeader,
      });
    }
  }

  return monitors;
}
