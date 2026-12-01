/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  Elm327AdapterStatusToken,
  Elm327CommandResult,
  ObdEcuParsedFrame,
} from './ObdTypes';

const ECU_ROLE_BY_HEADER: Record<string, string> = {
  '7E8': 'ECM / Engine Control Module',
  '7E9': 'TCM / Transmission Control Module',
  '7EA': 'HPCU / Hybrid & Auxiliary Powertrain',
  '7EB': 'PCM / Secondary Powertrain Controller',
  '7EC': 'ACM / Aftertreatment or Fuel Controller',
  '7ED': 'SGCM / Starter Generator Control Module',
  '7EE': 'Powertrain Auxiliary Module 7EE',
  '7EF': 'Powertrain Auxiliary Module 7EF',
  '18DAF110': 'ECM / Engine Control Module (29-bit CAN)',
  '18DAF118': 'TCM / Transmission Control Module (29-bit CAN)',
  '18DAF11A': 'Hybrid / Auxiliary Module (29-bit CAN)',
  '486B10': 'ECM / Engine Control Module (ISO/KWP/J1850)',
  '486B18': 'TCM / Transmission Control Module (ISO/KWP/J1850)',
  'C86B10': 'ECM / Engine Control Module (KWP Fast)',
};

export function resolveEcuRoleLabel(ecuHeader: string): string {
  const key = ecuHeader.replace(/\s+/g, '').toUpperCase();
  return ECU_ROLE_BY_HEADER[key] || `ECU Module (${key || 'DEFAULT'})`;
}

/**
 * Classifies the overall adapter status token from cleaned response lines.
 */
export function classifyElm327StatusToken(cleanedLines: string[]): Elm327AdapterStatusToken {
  if (cleanedLines.length === 0) return 'EMPTY';
  const joined = cleanedLines.join(' ').toUpperCase();

  if (joined.includes('UNABLE TO CONNECT')) return 'UNABLE_TO_CONNECT';
  if (joined.includes('BUS INIT') && joined.includes('ERROR')) return 'BUS_INIT_ERROR';
  if (joined.includes('CAN ERROR')) return 'CAN_ERROR';
  if (joined.includes('BUFFER FULL')) return 'BUFFER_FULL';
  if (joined.includes('STOPPED')) return 'STOPPED';
  if (joined.includes('ACT ALERT')) return 'ACT_ALERT';
  if (joined.includes('LP ALERT')) return 'LP_ALERT';
  if (cleanedLines.some((line) => line.trim() === '?')) return 'UNKNOWN_COMMAND';

  // If there are valid hex data lines alongside SEARCHING..., treat as DATA_RESPONSE
  const hasHexDataLine = cleanedLines.some((line) => isLikelyObdDataLine(line));
  if (hasHexDataLine) return 'DATA_RESPONSE';

  if (joined.includes('NO DATA')) return 'NO_DATA';
  if (joined.includes('SEARCHING')) return 'SEARCHING';
  if (cleanedLines.some((line) => line.trim().toUpperCase() === 'OK')) return 'OK';

  return 'DATA_RESPONSE';
}

function isLikelyObdDataLine(line: string): boolean {
  const compact = line.replace(/\s+/g, '').toUpperCase();
  if (/^[0-9]:[0-9A-F]+$/.test(compact)) return true;
  if (!/^[0-9A-F]+$/.test(compact) || compact.length < 4) return false;
  return true;
}

interface RawEcuLineFragment {
  ecuHeader: string;
  hexBytes: number[];
  pciType: 'SINGLE' | 'FIRST' | 'CONSECUTIVE' | 'COLON_INDEXED' | 'DIRECT';
  seqIndex?: number;
  expectedTotalBytes?: number;
  rawLine: string;
}

function parseHexByteArray(hexStr: string): number[] {
  const clean = hexStr.replace(/\s+/g, '').toUpperCase();
  if (clean.length % 2 !== 0 || !/^[0-9A-F]+$/.test(clean)) return [];
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    bytes.push(Number.parseInt(clean.slice(i, i + 2), 16));
  }
  return bytes;
}

/**
 * Extracts originating ECU header (when ATH1 is enabled) and payload bytes from a single line.
 * Supports:
 * - 11-bit CAN headers: `7E8 06 41 00 BE 3F A8 13` or `7E8064100BE3FA813`
 * - 29-bit CAN headers: `18 DA F1 10 06 41 0C 0F A0` or `18DAF11006410C0FA0`
 * - ISO 9141 / KWP / J1850 3-byte headers: `48 6B 10 41 0C 0F A0 [checksum]`
 * - Headerless fallback (`ATH0`): `41 0C 0F A0` -> attributed to `7E8`
 * - ELM327 colon-prefixed multiframe lines: `0: 49 02 01 31 48 47` / `1: 42 48 34 31 ...`
 */
function parseSingleResponseLine(
  line: string,
  lastActiveHeader: string
): RawEcuLineFragment | null {
  const trimmed = line.trim().toUpperCase();
  if (!trimmed) return null;

  // Colon-indexed multiframe line without header (e.g. "0: 49 02 01 31 48 47")
  const colonMatch = /^([0-9A-F]):\s*([0-9A-F\s]+)$/.exec(trimmed);
  if (colonMatch) {
    const seqIndex = Number.parseInt(colonMatch[1], 16);
    const hexBytes = parseHexByteArray(colonMatch[2]);
    if (hexBytes.length === 0) return null;
    return {
      ecuHeader: lastActiveHeader,
      hexBytes,
      pciType: 'COLON_INDEXED',
      seqIndex,
      rawLine: trimmed,
    };
  }

  const compact = trimmed.replace(/\s+/g, '');
  if (!/^[0-9A-F]+$/.test(compact) || compact.length < 2) return null;

  let ecuHeader = '7E8';
  let payloadHex = compact;
  let isCanFramed = false;

  // 1. 11-bit CAN header (7E8..7EF)
  if (/^7E[8-9A-F]/.test(compact) && compact.length >= 7) {
    ecuHeader = compact.slice(0, 3);
    payloadHex = compact.slice(3);
    isCanFramed = true;
  }
  // 2. 29-bit CAN header (18DAF1xx)
  else if (/^18DAF1[0-9A-F]{2}/.test(compact) && compact.length >= 12) {
    ecuHeader = compact.slice(0, 8);
    payloadHex = compact.slice(8);
    isCanFramed = true;
  }
  // 3. Legacy 3-byte header (486Bxx, C86Bxx, 886Bxx)
  else if (/^(48|88|C8)6B[0-9A-F]{2}/.test(compact) && compact.length >= 10) {
    ecuHeader = compact.slice(0, 6);
    payloadHex = compact.slice(6);
    // Strip trailing 1-byte checksum if present on legacy ISO/KWP frames with standard response mode 41..4A
    if (payloadHex.length >= 6 && /^4[1-9A]/.test(payloadHex)) {
      // e.g. 48 6B 10 41 0C 0F A0 CS -> keep 41 0C 0F A0 if trailing checksum byte exists
      const mode = payloadHex.slice(0, 2);
      if (mode === '41' && payloadHex.length % 2 === 0 && payloadHex.length > 6) {
        const pid = payloadHex.slice(2, 4);
        // Standard 1-byte and 2-byte PIDs on legacy frames have 1 trailing checksum byte
        if ((pid === '05' || pid === '0D' || pid === '04' || pid === '0F' || pid === '11') && payloadHex.length === 8) {
          payloadHex = payloadHex.slice(0, 6);
        } else if ((pid === '0C' || pid === '10' || pid === '42') && payloadHex.length === 10) {
          payloadHex = payloadHex.slice(0, 8);
        } else if (pid === '00' && payloadHex.length === 14) {
          payloadHex = payloadHex.slice(0, 12);
        }
      }
    }
  }

  const rawBytes = parseHexByteArray(payloadHex);
  if (rawBytes.length === 0) return null;

  if (isCanFramed) {
    const pciByte = rawBytes[0];
    const pciHighNibble = (pciByte >> 4) & 0x0f;

    // ISO-TP Single Frame (0x01..0x07)
    if (pciHighNibble === 0 && pciByte > 0 && rawBytes.length >= 2) {
      const dataLen = pciByte & 0x0f;
      // Check if second byte is a valid positive OBD response mode (0x41..0x4A)
      if (rawBytes[1] >= 0x41 && rawBytes[1] <= 0x4a) {
        return {
          ecuHeader,
          hexBytes: rawBytes.slice(1, 1 + dataLen),
          pciType: 'SINGLE',
          rawLine: trimmed,
        };
      }
    }

    // ISO-TP First Frame (0x10..0x1F)
    if (pciHighNibble === 1 && rawBytes.length >= 3) {
      const totalLen = ((pciByte & 0x0f) << 8) | rawBytes[1];
      return {
        ecuHeader,
        hexBytes: rawBytes.slice(2),
        pciType: 'FIRST',
        expectedTotalBytes: totalLen,
        seqIndex: 0,
        rawLine: trimmed,
      };
    }

    // ISO-TP Consecutive Frame (0x20..0x2F)
    if (pciHighNibble === 2 && rawBytes.length >= 2) {
      return {
        ecuHeader,
        hexBytes: rawBytes.slice(1),
        pciType: 'CONSECUTIVE',
        seqIndex: pciByte & 0x0f,
        rawLine: trimmed,
      };
    }
  }

  return {
    ecuHeader,
    hexBytes: rawBytes,
    pciType: 'DIRECT',
    rawLine: trimmed,
  };
}

/**
 * Parses and reassembles single-frame and ISO-TP multiframe ELM327 responses,
 * preserving multi-ECU attribution (`7E8`, `7E9`, etc.).
 */
export function parseElm327Response(
  command: string,
  rawResponse: string,
  latencyMs = 0
): Elm327CommandResult {
  const now = Date.now();
  const normalizedCommand = command.replace(/\s+/g, '').toUpperCase();

  // Split lines, strip prompt '>' and echo of command
  const rawLines = rawResponse
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/>/g, '').trim())
    .filter((line) => line.length > 0);

  const cleanedLines = rawLines.filter(
    (line) => line.replace(/\s+/g, '').toUpperCase() !== normalizedCommand
  );

  const statusToken = classifyElm327StatusToken(cleanedLines);
  const ecuFrames: ObdEcuParsedFrame[] = [];

  // Per-ECU multiframe assembly state
  const multiframeBufferByEcu = new Map<
    string,
    {
      expectedTotalBytes?: number;
      bytes: number[];
      rawLines: string[];
    }
  >();

  let lastActiveHeader = '7E8';

  for (const line of cleanedLines) {
    const upper = line.toUpperCase();
    if (
      upper === 'OK' ||
      upper.includes('SEARCHING') ||
      upper.includes('NO DATA') ||
      upper.includes('UNABLE TO CONNECT') ||
      upper.includes('ERROR') ||
      upper.includes('STOPPED') ||
      upper.includes('BUFFER FULL') ||
      upper === '?'
    ) {
      continue;
    }

    // Ignore purely numeric header length lines (e.g. "014" before 0: 49 02 ...)
    if (/^[0-9]{3}$/.test(upper.trim())) {
      continue;
    }

    const fragment = parseSingleResponseLine(line, lastActiveHeader);
    if (!fragment) continue;
    lastActiveHeader = fragment.ecuHeader;

    if (fragment.pciType === 'FIRST') {
      multiframeBufferByEcu.set(fragment.ecuHeader, {
        expectedTotalBytes: fragment.expectedTotalBytes,
        bytes: [...fragment.hexBytes],
        rawLines: [fragment.rawLine],
      });
      continue;
    }

    if (fragment.pciType === 'CONSECUTIVE' || fragment.pciType === 'COLON_INDEXED') {
      const existing = multiframeBufferByEcu.get(fragment.ecuHeader);
      if (existing) {
        existing.bytes.push(...fragment.hexBytes);
        existing.rawLines.push(fragment.rawLine);
      } else {
        multiframeBufferByEcu.set(fragment.ecuHeader, {
          bytes: [...fragment.hexBytes],
          rawLines: [fragment.rawLine],
        });
      }
      continue;
    }

    // SINGLE or DIRECT frame
    const frame = buildParsedEcuFrame(
      fragment.ecuHeader,
      fragment.hexBytes,
      fragment.rawLine,
      false,
      now
    );
    if (frame) {
      ecuFrames.push(frame);
    }
  }

  // Finalize any reassembled multiframe payloads per ECU
  for (const [ecuHeader, buffer] of multiframeBufferByEcu.entries()) {
    const trimmedBytes =
      buffer.expectedTotalBytes !== undefined
        ? buffer.bytes.slice(0, buffer.expectedTotalBytes)
        : buffer.bytes;
    const frame = buildParsedEcuFrame(
      ecuHeader,
      trimmedBytes,
      buffer.rawLines.join(' | '),
      true,
      now
    );
    if (frame) {
      ecuFrames.push(frame);
    }
  }

  return {
    command: normalizedCommand,
    rawResponse,
    cleanedLines,
    statusToken,
    ecuFrames,
    latencyMs,
    timestamp: now,
  };
}

function buildParsedEcuFrame(
  ecuHeader: string,
  bytes: number[],
  rawLine: string,
  isMultiframe: boolean,
  timestamp: number
): ObdEcuParsedFrame | null {
  if (bytes.length === 0) return null;
  const responseModeByte = bytes[0];

  // Positive OBD-II response modes are request mode + 0x40 (0x41..0x4A)
  if (responseModeByte < 0x41 || responseModeByte > 0x4a) {
    return null;
  }

  const modeHex = (responseModeByte - 0x40).toString(16).toUpperCase().padStart(2, '0');

  // Modes 03, 04, 07, 0A do not echo a PID byte after the mode byte
  if (modeHex === '03' || modeHex === '04' || modeHex === '07' || modeHex === '0A') {
    return {
      ecuHeader,
      ecuRoleLabel: resolveEcuRoleLabel(ecuHeader),
      modeHex,
      dataBytes: bytes.slice(1),
      rawLine,
      isMultiframe,
      timestamp,
    };
  }

  // Modes 01, 02, 06, 09 include a PID/TestID byte at index 1
  if (bytes.length < 2) return null;
  const pidHex = bytes[1].toString(16).toUpperCase().padStart(2, '0');

  return {
    ecuHeader,
    ecuRoleLabel: resolveEcuRoleLabel(ecuHeader),
    modeHex,
    pidHex,
    dataBytes: bytes.slice(2),
    rawLine,
    isMultiframe,
    timestamp,
  };
}

/**
 * Extracts adapter supply voltage in Volts from an `ATRV` response (e.g. "12.6V" or "14.1V").
 */
export function parseAtrvVoltage(rawLines: string[]): number | null {
  for (const line of rawLines) {
    const match = /([0-9]{1,2}(?:\.[0-9]{1,2})?)\s*V/i.exec(line);
    if (match) {
      const volts = Number.parseFloat(match[1]);
      if (Number.isFinite(volts) && volts >= 0 && volts <= 36) {
        return volts;
      }
    }
  }
  return null;
}
