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
      // Positive OBD response (0x41..0x4A), Negative Response (0x7F), or UDS positive SID (0x50..0x7E)
      if ((rawBytes[1] >= 0x41 && rawBytes[1] <= 0x4a) || rawBytes[1] === 0x7f || (rawBytes[1] >= 0x50 && rawBytes[1] <= 0x7e)) {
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
      const shortLen = ((pciByte & 0x0f) << 8) | rawBytes[1];
      // ISO 15765-2:2016 extended 32-bit First Frame length when 12-bit length == 0 and >= 7 bytes present
      if (shortLen === 0 && rawBytes.length >= 7) {
        const extLen =
          ((rawBytes[2] << 24) >>> 0) |
          (rawBytes[3] << 16) |
          (rawBytes[4] << 8) |
          rawBytes[5];
        return {
          ecuHeader,
          hexBytes: rawBytes.slice(6),
          pciType: 'FIRST',
          expectedTotalBytes: extLen > 0 ? extLen : undefined,
          seqIndex: 0,
          rawLine: trimmed,
        };
      }
      return {
        ecuHeader,
        hexBytes: rawBytes.slice(2),
        pciType: 'FIRST',
        expectedTotalBytes: shortLen > 0 ? shortLen : undefined,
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

  // Per-ECU multiframe assembly state with sequence tracking
  const multiframeBufferByEcu = new Map<
    string,
    {
      expectedTotalBytes?: number;
      bytes: number[];
      colonChunks: Array<{ seqIndex: number; bytes: number[] }>;
      lastCfSeq: number;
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
        colonChunks: [],
        lastCfSeq: 0,
        rawLines: [fragment.rawLine],
      });
      continue;
    }

    if (fragment.pciType === 'CONSECUTIVE') {
      const existing = multiframeBufferByEcu.get(fragment.ecuHeader);
      const cfSeq = fragment.seqIndex ?? 1;
      if (existing) {
        // Validate ISO-TP consecutive frame sequence nibble (wraparound 1..15 -> 0 -> 1..)
        const expectedNextSeq = (existing.lastCfSeq + 1) & 0x0f;
        if (cfSeq === expectedNextSeq || existing.bytes.length === 0) {
          existing.bytes.push(...fragment.hexBytes);
          existing.lastCfSeq = cfSeq;
          existing.rawLines.push(fragment.rawLine);
        }
      } else {
        multiframeBufferByEcu.set(fragment.ecuHeader, {
          bytes: [...fragment.hexBytes],
          colonChunks: [],
          lastCfSeq: cfSeq,
          rawLines: [fragment.rawLine],
        });
      }
      continue;
    }

    if (fragment.pciType === 'COLON_INDEXED') {
      const seqIdx = fragment.seqIndex ?? 0;
      let existing = multiframeBufferByEcu.get(fragment.ecuHeader);
      if (!existing) {
        existing = {
          bytes: [],
          colonChunks: [],
          lastCfSeq: 0,
          rawLines: [],
        };
        multiframeBufferByEcu.set(fragment.ecuHeader, existing);
      }
      if (!existing.colonChunks.some((c) => c.seqIndex === seqIdx)) {
        existing.colonChunks.push({ seqIndex: seqIdx, bytes: [...fragment.hexBytes] });
      }
      existing.rawLines.push(fragment.rawLine);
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
    const assembledBytes =
      buffer.colonChunks.length > 0
        ? [...buffer.colonChunks]
            .sort((a, b) => a.seqIndex - b.seqIndex)
            .flatMap((c) => c.bytes)
        : buffer.bytes;
    const trimmedBytes =
      buffer.expectedTotalBytes !== undefined
        ? assembledBytes.slice(0, buffer.expectedTotalBytes)
        : assembledBytes;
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

  const negativeResponses = ecuFrames
    .filter((f) => f.negativeResponse !== undefined)
    .map((f) => ({ ecuHeader: f.ecuHeader, ...f.negativeResponse! }));

  return {
    command: normalizedCommand,
    rawResponse,
    cleanedLines,
    statusToken,
    ecuFrames,
    negativeResponses,
    latencyMs,
    timestamp: now,
  };
}

const ISO_NRC_DESCRIPTIONS: Record<string, string> = {
  '10': 'General Reject',
  '11': 'Service Not Supported',
  '12': 'Sub-Function Not Supported',
  '13': 'Incorrect Message Length or Invalid Format',
  '21': 'Busy — Repeat Request',
  '22': 'Conditions Not Correct',
  '24': 'Request Sequence Error',
  '31': 'Request Out of Range',
  '33': 'Security Access Denied',
  '35': 'Invalid Key',
  '36': 'Exceeded Number of Attempts',
  '78': 'Request Correctly Received — Response Pending',
  '7E': 'Sub-Function Not Supported in Active Session',
  '7F': 'Service Not Supported in Active Session',
};

function buildParsedEcuFrame(
  ecuHeader: string,
  bytes: number[],
  rawLine: string,
  isMultiframe: boolean,
  timestamp: number
): ObdEcuParsedFrame | null {
  if (bytes.length === 0) return null;
  const responseModeByte = bytes[0];

  // ISO 14229 / SAE J1979 Negative Response Code (0x7F <SID> <NRC>)
  if (responseModeByte === 0x7f && bytes.length >= 3) {
    const serviceIdHex = bytes[1].toString(16).toUpperCase().padStart(2, '0');
    const nrcHex = bytes[2].toString(16).toUpperCase().padStart(2, '0');
    return {
      ecuHeader,
      ecuRoleLabel: resolveEcuRoleLabel(ecuHeader),
      modeHex: '7F',
      pidHex: serviceIdHex,
      dataBytes: bytes.slice(1),
      rawLine,
      isMultiframe,
      negativeResponse: {
        serviceIdHex,
        nrcHex,
        description: ISO_NRC_DESCRIPTIONS[nrcHex] || `Negative Response Code 0x${nrcHex}`,
      },
      timestamp,
    };
  }

  // Positive OBD-II response modes (0x41..0x4A) or positive UDS services (0x50..0x7E)
  const isObdPositive = responseModeByte >= 0x41 && responseModeByte <= 0x4a;
  const isUdsPositive = responseModeByte >= 0x50 && responseModeByte <= 0x7e;
  if (!isObdPositive && !isUdsPositive) {
    return null;
  }

  const modeHex = (responseModeByte - 0x40).toString(16).toUpperCase().padStart(2, '0');

  // Modes 03, 04, 07, 0A and short UDS confirmations (0x14 -> 0x54, 0x3E -> 0x7E) may carry 0-N bytes with no PID byte
  if (
    modeHex === '03' ||
    modeHex === '04' ||
    modeHex === '07' ||
    modeHex === '0A' ||
    modeHex === '14' ||
    modeHex === '3E'
  ) {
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
