/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { ObdProtocolInfo, ObdStandardProtocolNumber } from './ObdTypes';

interface StandardProtocolCatalogItem {
  number: ObdStandardProtocolNumber;
  name: string;
  family: ObdProtocolInfo['family'];
  canAddressBits?: 11 | 29;
  baudRateKbps?: number;
}

export const STANDARD_ELM327_PROTOCOLS: Record<
  ObdStandardProtocolNumber,
  StandardProtocolCatalogItem
> = {
  '1': {
    number: '1',
    name: 'SAE J1850 PWM (41.6 kbaud)',
    family: 'SAE_J1850',
    baudRateKbps: 41.6,
  },
  '2': {
    number: '2',
    name: 'SAE J1850 VPW (10.4 kbaud)',
    family: 'SAE_J1850',
    baudRateKbps: 10.4,
  },
  '3': {
    number: '3',
    name: 'ISO 9141-2 (5 baud init, 10.4 kbaud)',
    family: 'ISO_9141_2',
    baudRateKbps: 10.4,
  },
  '4': {
    number: '4',
    name: 'ISO 14230-4 KWP (5 baud init, 10.4 kbaud)',
    family: 'ISO_14230_4_KWP',
    baudRateKbps: 10.4,
  },
  '5': {
    number: '5',
    name: 'ISO 14230-4 KWP (fast init, 10.4 kbaud)',
    family: 'ISO_14230_4_KWP',
    baudRateKbps: 10.4,
  },
  '6': {
    number: '6',
    name: 'ISO 15765-4 CAN (11 bit ID, 500 kbaud)',
    family: 'ISO_15765_4_CAN',
    canAddressBits: 11,
    baudRateKbps: 500,
  },
  '7': {
    number: '7',
    name: 'ISO 15765-4 CAN (29 bit ID, 500 kbaud)',
    family: 'ISO_15765_4_CAN',
    canAddressBits: 29,
    baudRateKbps: 500,
  },
  '8': {
    number: '8',
    name: 'ISO 15765-4 CAN (11 bit ID, 250 kbaud)',
    family: 'ISO_15765_4_CAN',
    canAddressBits: 11,
    baudRateKbps: 250,
  },
  '9': {
    number: '9',
    name: 'ISO 15765-4 CAN (29 bit ID, 250 kbaud)',
    family: 'ISO_15765_4_CAN',
    canAddressBits: 29,
    baudRateKbps: 250,
  },
};

/**
 * Parses ELM327 `ATDPN` (Describe Protocol by Number) and `ATDP` (Describe Protocol) responses.
 * Handles both explicit protocol numbers (`1`..`9`) and automatic prefix codes (`A1`..`A9`),
 * as well as out-of-scope protocol detection (OBDonUDS / SAE J1979-2, SAE J1939).
 */
export function parseElm327ProtocolResponse(
  atdpnRaw: string,
  atdpRaw = ''
): ObdProtocolInfo {
  const cleanedCode = atdpnRaw
    .replace(/>/g, '')
    .replace(/\bATDPN\b/gi, '')
    .trim()
    .toUpperCase();

  const cleanedDesc = atdpRaw
    .replace(/>/g, '')
    .replace(/\bATDP\b/gi, '')
    .trim();

  // Check for leading 'A' automatic prefix on ATDPN (e.g., A6, A7, A3)
  const autoMatch = /^A([1-9])$/.exec(cleanedCode);
  const directMatch = /^([1-9])$/.exec(cleanedCode);

  const normalizedNumber = (autoMatch?.[1] || directMatch?.[1] || null) as
    | ObdStandardProtocolNumber
    | null;
  const isAutoDetected = Boolean(autoMatch) || /^AUTO,/i.test(cleanedDesc);

  if (normalizedNumber && STANDARD_ELM327_PROTOCOLS[normalizedNumber]) {
    const spec = STANDARD_ELM327_PROTOCOLS[normalizedNumber];
    return {
      rawCode: cleanedCode,
      normalizedNumber,
      isAutoDetected,
      name: spec.name,
      family: spec.family,
      canAddressBits: spec.canAddressBits,
      baudRateKbps: spec.baudRateKbps,
      isSupportedStandardObd2: true,
    };
  }

  // Check for heavy-duty SAE J1939 (ELM327 protocol A / AA)
  if (/^A?[ABC]$/i.test(cleanedCode) || /J1939/i.test(cleanedDesc)) {
    return {
      rawCode: cleanedCode || 'A',
      normalizedNumber: null,
      isAutoDetected,
      name: cleanedDesc || 'SAE J1939 Heavy-Duty CAN (29-bit, 250 kbaud)',
      family: 'UNSUPPORTED_SCOPE',
      isSupportedStandardObd2: false,
      unsupportedReason:
        'Heavy-duty SAE J1939 commercial truck protocol detected. Standard SAE J1979 passenger vehicle OBD-II modes (01-0A) are outside this protocol scope.',
    };
  }

  // Check for OBDonUDS / SAE J1979-2
  if (/J1979-2|OBDONUDS|UDS/i.test(cleanedDesc) || /J1979-2|UDS/i.test(cleanedCode)) {
    return {
      rawCode: cleanedCode || 'UDS',
      normalizedNumber: null,
      isAutoDetected,
      name: cleanedDesc || 'OBDonUDS (SAE J1979-2)',
      family: 'UNSUPPORTED_SCOPE',
      isSupportedStandardObd2: false,
      unsupportedReason:
        'Vehicle uses next-generation OBDonUDS (SAE J1979-2). Classic ELM327 Mode 01-0A addressing requires an extended UDS diagnostic session.',
    };
  }

  // Fallback text matching on ATDP description if ATDPN returned non-standard text
  for (const [num, spec] of Object.entries(STANDARD_ELM327_PROTOCOLS) as Array<
    [ObdStandardProtocolNumber, StandardProtocolCatalogItem]
  >) {
    if (
      cleanedDesc.toUpperCase().includes(spec.name.split('(')[0].trim().toUpperCase())
    ) {
      return {
        rawCode: cleanedCode || (isAutoDetected ? `A${num}` : num),
        normalizedNumber: num,
        isAutoDetected,
        name: spec.name,
        family: spec.family,
        canAddressBits: spec.canAddressBits,
        baudRateKbps: spec.baudRateKbps,
        isSupportedStandardObd2: true,
      };
    }
  }

  if (cleanedCode === '0' || cleanedCode === 'A0' || /^AUTO$/i.test(cleanedDesc)) {
    return {
      rawCode: cleanedCode || '0',
      normalizedNumber: null,
      isAutoDetected: true,
      name: 'Automatic Protocol Search (Pending Vehicle Handshake)',
      family: 'UNKNOWN',
      isSupportedStandardObd2: true,
    };
  }

  return {
    rawCode: cleanedCode || 'UNKNOWN',
    normalizedNumber: null,
    isAutoDetected,
    name: cleanedDesc || 'Unrecognized Vehicle Diagnostic Protocol',
    family: 'UNKNOWN',
    isSupportedStandardObd2: false,
    unsupportedReason:
      'Unable to identify a standard SAE J1979 OBD-II protocol (1-9). Verify ignition is ON (KL15 energized) and the vehicle supports OBD-II.',
  };
}
