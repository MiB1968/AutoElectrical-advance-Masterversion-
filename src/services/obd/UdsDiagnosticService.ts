/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { decodeTwoByteDtc } from './ObdDtcDecoder';
import type {
  Elm327CommandResult,
  ObdNegativeResponseInfo,
  UdsDiagnosticDtcRecord,
  UdsDtcStatusFlags,
  UdsSafetyDecision,
  UdsSessionType,
} from './ObdTypes';

export const UDS_DID_LABELS: Record<string, string> = {
  F180: 'Boot Software Identification',
  F186: 'Active Diagnostic Session',
  F187: 'OEM Spare Part Number',
  F18A: 'System Supplier Identifier',
  F18C: 'ECU Serial Number',
  F190: 'Vehicle Identification Number (VIN)',
  F191: 'ECU Hardware Number',
  F195: 'ECU Software Version',
};

const UDS_NRC_DESCRIPTIONS: Record<string, string> = {
  '10': 'General Reject',
  '11': 'Service Not Supported',
  '12': 'Sub-function Not Supported',
  '13': 'Incorrect Message Length Or Invalid Format',
  '22': 'Conditions Not Correct',
  '24': 'Request Sequence Error',
  '31': 'Request Out Of Range',
  '33': 'Security Access Denied (Seed-Key Locked)',
  '35': 'Invalid Key',
  '78': 'Request Correctly Received — Response Pending',
};

export interface UdsDecodedDidResult {
  didHex: string;
  label: string;
  ok: boolean;
  asciiValue?: string;
  rawHex: string;
  ecuHeader?: string;
  negativeResponse?: ObdNegativeResponseInfo;
}

export interface UdsDecodedDtcListResult {
  ok: boolean;
  dtcs: UdsDiagnosticDtcRecord[];
  negativeResponse?: ObdNegativeResponseInfo;
}

export function buildUdsSessionControlCommand(session: UdsSessionType): string {
  const sub = session === 'PROGRAMMING' ? '02' : session === 'EXTENDED' ? '03' : '01';
  return `10${sub}`;
}

export function buildUdsTesterPresentCommand(): string {
  return '3E00';
}

export function buildUdsReadDidCommand(didHex: string): string {
  const clean = didHex.replace(/[^0-9A-Fa-f]/g, '').toUpperCase().padStart(4, '0').slice(0, 4);
  return `22${clean}`;
}

export function buildUdsReadDtcByStatusMaskCommand(maskHex = 'FF'): string {
  const cleanMask = maskHex.replace(/[^0-9A-Fa-f]/g, '').toUpperCase().padStart(2, '0').slice(0, 2);
  return `1902${cleanMask}`;
}

export function decodeUdsDtcStatusFlags(statusByte: number): UdsDtcStatusFlags {
  return {
    testFailed: (statusByte & 0x01) !== 0,
    testFailedThisOperationCycle: (statusByte & 0x02) !== 0,
    pendingDtc: (statusByte & 0x04) !== 0,
    confirmedDtc: (statusByte & 0x08) !== 0,
    warningIndicatorRequested: (statusByte & 0x80) !== 0,
  };
}

export function describeUdsNegativeResponse(
  serviceIdHex: string,
  nrcHex: string
): ObdNegativeResponseInfo {
  const cleanNrc = nrcHex.toUpperCase().padStart(2, '0');
  return {
    serviceIdHex: serviceIdHex.toUpperCase().padStart(2, '0'),
    nrcHex: cleanNrc,
    description:
      UDS_NRC_DESCRIPTIONS[cleanNrc] || `ISO-14229 Negative Response (0x${cleanNrc})`,
  };
}

function bytesToPrintableAscii(bytes: number[]): string {
  return bytes
    .filter((b) => b >= 0x20 && b <= 0x7e)
    .map((b) => String.fromCharCode(b))
    .join('')
    .trim();
}

function parseHexBytesFromRaw(result: Elm327CommandResult): Array<{ ecuHeader: string; bytes: number[] }> {
  const frames: Array<{ ecuHeader: string; bytes: number[] }> = [];
  for (const frame of result.ecuFrames) {
    if (frame.negativeResponse) {
      const sidNum = Number.parseInt(frame.negativeResponse.serviceIdHex, 16);
      const nrcNum = Number.parseInt(frame.negativeResponse.nrcHex, 16);
      frames.push({ ecuHeader: frame.ecuHeader, bytes: [0x7f, sidNum, nrcNum] });
      continue;
    }
    const parsedMode = Number.parseInt(frame.modeHex, 16);
    const modeNum = parsedMode < 0x40 ? parsedMode + 0x40 : parsedMode;
    const pidNum = frame.pidHex ? Number.parseInt(frame.pidHex, 16) : null;
    const prefix = pidNum !== null && Number.isFinite(pidNum) ? [modeNum, pidNum] : [modeNum];
    frames.push({
      ecuHeader: frame.ecuHeader,
      bytes: [...prefix, ...frame.dataBytes],
    });
  }
  return frames;
}

/**
 * Decodes an ISO-14229 Service `0x22` (ReadDataByIdentifier) response from ELM327 CAN frames.
 */
export function decodeUdsDidResponse(
  didHex: string,
  result: Elm327CommandResult
): UdsDecodedDidResult {
  const cleanDid = didHex.replace(/[^0-9A-Fa-f]/g, '').toUpperCase().padStart(4, '0').slice(0, 4);
  const label = UDS_DID_LABELS[cleanDid] || `UDS DID 0x${cleanDid}`;

  if (result.negativeResponses && result.negativeResponses.length > 0) {
    const firstNeg = result.negativeResponses[0];
    return {
      didHex: cleanDid,
      label,
      ok: false,
      rawHex: result.rawResponse.trim(),
      ecuHeader: firstNeg.ecuHeader,
      negativeResponse: describeUdsNegativeResponse(firstNeg.serviceIdHex, firstNeg.nrcHex),
    };
  }

  const hi = Number.parseInt(cleanDid.slice(0, 2), 16);
  const lo = Number.parseInt(cleanDid.slice(2, 4), 16);
  const frames = parseHexBytesFromRaw(result);
  for (const frame of frames) {
    const idx = frame.bytes.findIndex(
      (b, i) => b === 0x62 && frame.bytes[i + 1] === hi && frame.bytes[i + 2] === lo
    );
    if (idx >= 0) {
      const payload = frame.bytes.slice(idx + 3);
      return {
        didHex: cleanDid,
        label,
        ok: true,
        asciiValue: bytesToPrintableAscii(payload) || undefined,
        rawHex: payload.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' '),
        ecuHeader: frame.ecuHeader,
      };
    }
  }

  return {
    didHex: cleanDid,
    label,
    ok: false,
    rawHex: result.rawResponse.trim(),
  };
}

/**
 * Decodes an ISO-14229 Service `0x19` (`02` status mask) DTC response into typed records.
 */
export function decodeUdsReadDtcResponse(result: Elm327CommandResult): UdsDecodedDtcListResult {
  if (result.negativeResponses && result.negativeResponses.length > 0) {
    const neg = result.negativeResponses[0];
    return {
      ok: false,
      dtcs: [],
      negativeResponse: describeUdsNegativeResponse(neg.serviceIdHex, neg.nrcHex),
    };
  }

  const dtcs: UdsDiagnosticDtcRecord[] = [];
  const frames = parseHexBytesFromRaw(result);
  for (const frame of frames) {
    // 59 02 <availabilityMask> [DTC_Hi, DTC_Mid, DTC_Lo/FTB, Status] ...
    const startIdx = frame.bytes.findIndex((b, i) => b === 0x59 && frame.bytes[i + 1] === 0x02);
    if (startIdx < 0) continue;
    const recordsStart = startIdx + 3;
    for (let i = recordsStart; i + 3 < frame.bytes.length; i += 4) {
      const b1 = frame.bytes[i];
      const b2 = frame.bytes[i + 1];
      const ftb = frame.bytes[i + 2];
      const status = frame.bytes[i + 3];
      if (b1 === 0x00 && b2 === 0x00 && ftb === 0x00) continue;
      const baseCode = decodeTwoByteDtc(b1, b2);
      if (!baseCode) continue;
      const code = ftb > 0 ? `${baseCode}-${ftb.toString(16).toUpperCase().padStart(2, '0')}` : baseCode;
      dtcs.push({
        code,
        statusByteHex: `0x${status.toString(16).toUpperCase().padStart(2, '0')}`,
        flags: decodeUdsDtcStatusFlags(status),
        ecuHeader: frame.ecuHeader,
      });
    }
  }

  return { ok: true, dtcs };
}

/**
 * Strict Hardware Safety Interlock for ISO-14229 Active Bi-Directional & Clear Services:
 * - `0x14` ClearDiagnosticInformation
 * - `0x2F` InputOutputControlByIdentifier
 * - `0x31` RoutineControl
 *
 * Rejects background jobs, voice commands, AI auto-execution, moving vehicles, and engine-running writes.
 */
export function evaluateUdsActiveControlSafety(input: {
  serviceIdHex: string;
  executionSource: 'DIRECT_UI_CONFIRMATION' | 'VOICE_COMMAND' | 'AI_ASSISTANT' | 'BACKGROUND_TASK';
  explicitConfirmation: boolean;
  ignitionOn: boolean;
  vehicleSpeedKmh: number | null;
  engineRpm: number | null;
}): UdsSafetyDecision {
  const sid = input.serviceIdHex.trim().toUpperCase().replace(/^0X/, '');
  const isProtectedControl = sid === '14' || sid === '2F' || sid === '31';
  if (!isProtectedControl) {
    return {
      allowed: true,
      reason: `Read/keepalive UDS service 0x${sid} does not modify actuator or fault memory state.`,
      requiresKoeoStationary: false,
    };
  }

  if (input.executionSource !== 'DIRECT_UI_CONFIRMATION' || !input.explicitConfirmation) {
    return {
      allowed: false,
      reason: `UDS Service 0x${sid} blocked: requires direct technician UI confirmation (voice, AI, and background execution cannot trigger bi-directional controls or DTC clears).`,
      requiresKoeoStationary: true,
    };
  }

  if (!input.ignitionOn) {
    return {
      allowed: false,
      reason: `UDS Service 0x${sid} blocked: Ignition (KL15) must be ON (KOEO).`,
      requiresKoeoStationary: true,
    };
  }

  if (input.vehicleSpeedKmh === null || !Number.isFinite(input.vehicleSpeedKmh) || input.vehicleSpeedKmh > 0.5) {
    return {
      allowed: false,
      reason: `UDS Service 0x${sid} blocked: Vehicle must be confirmed stationary (speed = 0 km/h) before active ECU control.`,
      requiresKoeoStationary: true,
    };
  }

  if (sid === '14' && input.engineRpm !== null && input.engineRpm > 50) {
    return {
      allowed: false,
      reason: `UDS Service 0x14 (ClearDiagnosticInformation) blocked while engine is running (${input.engineRpm} RPM). Switch to KOEO (0 RPM).`,
      requiresKoeoStationary: true,
    };
  }

  return {
    allowed: true,
    reason: `UDS Service 0x${sid} authorized under KOEO stationary interlock.`,
    requiresKoeoStationary: true,
  };
}
