/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { decodeTwoByteDtc } from './ObdDtcDecoder';
import { OBD_PID_CATALOG } from './ObdPidDecoder';
import type {
  Elm327CommandResult,
  ObdFreezeFrameSnapshot,
  ObdPidKey,
  ObdValue,
} from './ObdTypes';

export const STANDARD_FREEZE_FRAME_PIDS: readonly {
  pidHex: string;
  correspondingMode01Key?: ObdPidKey;
  label: string;
}[] = [
  { pidHex: '02', label: 'Freeze-Frame Triggering DTC' },
  { pidHex: '0C', correspondingMode01Key: '010C', label: 'Engine RPM' },
  { pidHex: '0D', correspondingMode01Key: '010D', label: 'Vehicle Speed' },
  { pidHex: '05', correspondingMode01Key: '0105', label: 'Coolant Temp (ECT)' },
  { pidHex: '04', correspondingMode01Key: '0104', label: 'Calculated Engine Load' },
  { pidHex: '11', correspondingMode01Key: '0111', label: 'Throttle Position' },
  { pidHex: '0B', correspondingMode01Key: '010B', label: 'Intake MAP' },
  { pidHex: '06', correspondingMode01Key: '0106', label: 'Short Term Fuel Trim B1' },
  { pidHex: '07', correspondingMode01Key: '0107', label: 'Long Term Fuel Trim B1' },
];

/**
 * Builds an explicit Mode 02 command with the requested freeze-frame number (`00`, `01`, etc.).
 * Example: PID `0C` + frame `0` -> `020C00`.
 */
export function buildMode02FreezeFrameCommand(pidHex: string, frameNumber = 0): string {
  const cleanPid = pidHex.replace(/\s+/g, '').toUpperCase().padStart(2, '0');
  const cleanFrame = Math.max(0, Math.min(255, frameNumber))
    .toString(16)
    .toUpperCase()
    .padStart(2, '0');
  return `02${cleanPid}${cleanFrame}`;
}

/**
 * Decodes a collection of Mode 02 responses for a specific freeze-frame number,
 * preserving the explicit frame number (`00`, `01`, etc.) and source ECU header.
 */
export function decodeFreezeFrameResponses(
  frameNumber: number,
  responsesByPidHex: Record<string, Elm327CommandResult>
): ObdFreezeFrameSnapshot {
  const frameHex = Math.max(0, Math.min(255, frameNumber))
    .toString(16)
    .toUpperCase()
    .padStart(2, '0');
  const now = Date.now();
  let triggerDtc: string | null = null;
  let ecuHeader = '7E8';
  const metrics: Record<string, ObdValue<number | string>> = {};

  // 1. Decode Triggering DTC (Mode 02 PID 02)
  const triggerRes = responsesByPidHex['02'];
  if (triggerRes) {
    const frame = triggerRes.ecuFrames.find(
      (f) => f.modeHex === '02' && f.pidHex === '02'
    );
    if (frame && frame.dataBytes.length >= 2) {
      ecuHeader = frame.ecuHeader;
      // In Mode 02, byte 0 of dataBytes is often the frame number echo (e.g. 00), followed by 2 DTC bytes
      const dtcBytes =
        frame.dataBytes.length >= 3 ? frame.dataBytes.slice(1, 3) : frame.dataBytes.slice(0, 2);
      triggerDtc = decodeTwoByteDtc(dtcBytes[0], dtcBytes[1]);
    }
  }

  // 2. Decode Freeze-Frame PIDs using exact Mode 01 formulas
  for (const item of STANDARD_FREEZE_FRAME_PIDS) {
    if (!item.correspondingMode01Key) continue;
    const def = OBD_PID_CATALOG[item.correspondingMode01Key];
    const res = responsesByPidHex[item.pidHex];

    if (!res) {
      metrics[item.correspondingMode01Key] = {
        status: 'NOT_YET_QUERIED',
        unit: def.unit,
        timestamp: now,
      };
      continue;
    }

    if (res.statusToken === 'NO_DATA' || res.ecuFrames.length === 0) {
      metrics[item.correspondingMode01Key] = {
        status: 'NO_RESPONSE',
        unit: def.unit,
        timestamp: res.timestamp,
      };
      continue;
    }

    const matchingFrame = res.ecuFrames.find(
      (f) => f.modeHex === '02' && f.pidHex === item.pidHex
    );

    if (!matchingFrame) {
      metrics[item.correspondingMode01Key] = {
        status: 'NO_RESPONSE',
        unit: def.unit,
        timestamp: res.timestamp,
      };
      continue;
    }

    ecuHeader = matchingFrame.ecuHeader;
    // Mode 02 responses echo the freeze-frame number byte before the PID data bytes
    const payloadBytes =
      matchingFrame.dataBytes.length > def.dataBytesCount
        ? matchingFrame.dataBytes.slice(1)
        : matchingFrame.dataBytes;

    if (payloadBytes.length < def.dataBytesCount) {
      metrics[item.correspondingMode01Key] = {
        status: 'INVALID',
        unit: def.unit,
        ecuHeader: matchingFrame.ecuHeader,
        timestamp: matchingFrame.timestamp,
      };
      continue;
    }

    const decoded = def.decode(payloadBytes);
    metrics[item.correspondingMode01Key] = {
      status: 'AVAILABLE',
      value: decoded,
      unit: def.unit,
      rawHex: payloadBytes
        .slice(0, def.dataBytesCount)
        .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
        .join(' '),
      ecuHeader: matchingFrame.ecuHeader,
      timestamp: matchingFrame.timestamp,
    };
  }

  return {
    frameNumber,
    frameHex,
    triggerDtc,
    ecuHeader,
    capturedAtMs: now,
    metrics,
  };
}
