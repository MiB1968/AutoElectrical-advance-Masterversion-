/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export const ELM327_INIT_SEQUENCE = [
  'ATZ',
  'ATE0',
  'ATL0',
  'ATS0',
  'ATH1',
  'ATSP0',
  'ATI',
  'ATRV',
  '0100',
  'ATDP',
  'ATDPN',
] as const;

const ALLOWED_AT_COMMANDS = new Set<string>([
  'ATZ',
  'ATWS',
  'ATE0',
  'ATE1',
  'ATL0',
  'ATL1',
  'ATS0',
  'ATS1',
  'ATH0',
  'ATH1',
  'ATI',
  'AT@1',
  'ATRV',
  'ATDP',
  'ATDPN',
  'ATPC',
  'ATSP0',
  'ATSP1',
  'ATSP2',
  'ATSP3',
  'ATSP4',
  'ATSP5',
  'ATSP6',
  'ATSP7',
  'ATSP8',
  'ATSP9',
  'ATTP1',
  'ATTP2',
  'ATTP3',
  'ATTP4',
  'ATTP5',
  'ATTP6',
  'ATTP7',
  'ATTP8',
  'ATTP9',
  'ATST32',
  'ATST64',
  'ATAT1',
  'ATAT2',
]);

// Prohibited UDS / diagnostic write / actuator control service prefixes
const PROHIBITED_SERVICE_PREFIXES = [
  '08', // Mode 08: Control operation of on-board component/system
  '1002', // UDS Programming Session
  '1003', // UDS Extended Session for writes
  '11', // UDS ECU Reset
  '27', // UDS Security Access (Seed/Key)
  '28', // UDS Communication Control
  '2E', // UDS Write Data By Identifier
  '2F', // UDS Input Output Control By Identifier
  '31', // UDS Routine Control
  '34', // UDS Request Download (ECU Flashing)
  '35', // UDS Request Upload
  '36', // UDS Transfer Data
  '37', // UDS Request Transfer Exit
  '3D', // UDS Write Memory By Address
  '85', // UDS Control DTC Setting
] as const;

export interface CommandValidationResult {
  allowed: boolean;
  normalizedCommand: string;
  isMode04ClearCommand: boolean;
  rejectionReason?: string;
}

/**
 * Validates outbound ELM327 AT and SAE J1979 OBD-II commands against the strict
 * allowlist. Prevents arbitrary command injection, ECU programming, UDS writes,
 * Mode 08 actuator control, and unauthorized Mode 04 clears.
 */
export function validateOutboundObdCommand(
  rawCommand: string,
  options?: { allowAuthorizedMode04?: boolean; allowAuthorizedUdsControl?: boolean }
): CommandValidationResult {
  const normalized = rawCommand
    .replace(/[\r\n]/g, '')
    .replace(/\s+/g, '')
    .toUpperCase();

  if (!normalized) {
    return {
      allowed: false,
      normalizedCommand: '',
      isMode04ClearCommand: false,
      rejectionReason: 'Command cannot be empty.',
    };
  }

  if (!/^[A-Z0-9@]+$/.test(normalized)) {
    return {
      allowed: false,
      normalizedCommand: normalized,
      isMode04ClearCommand: false,
      rejectionReason: 'Command contains non-alphanumeric or control characters.',
    };
  }

  // 1. Check AT initialization/configuration commands
  if (normalized.startsWith('AT')) {
    if (ALLOWED_AT_COMMANDS.has(normalized)) {
      return {
        allowed: true,
        normalizedCommand: normalized,
        isMode04ClearCommand: false,
      };
    }
    return {
      allowed: false,
      normalizedCommand: normalized,
      isMode04ClearCommand: false,
      rejectionReason: `AT command "${normalized}" is not in the approved read-only ELM327 allowlist.`,
    };
  }

  // 2. Check prohibited UDS / flashing / actuator prefixes (unless explicit KOEO safety gate allows 1003/14/2F/31)
  const safetyExemptUds =
    options?.allowAuthorizedUdsControl &&
    (normalized.startsWith('1003') ||
      normalized.startsWith('14') ||
      normalized.startsWith('2F') ||
      normalized.startsWith('31'));

  if (!safetyExemptUds) {
    for (const prefix of PROHIBITED_SERVICE_PREFIXES) {
      if (normalized.startsWith(prefix)) {
        return {
          allowed: false,
          normalizedCommand: normalized,
          isMode04ClearCommand: false,
          rejectionReason: `Command "${normalized}" invokes prohibited service prefix 0x${prefix} (ECU flashing, UDS write, or actuator control is blocked).`,
        };
      }
    }
  }

  // 3. Check Mode 04 (Clear DTCs and Stored Values)
  if (normalized === '04' || normalized.startsWith('04')) {
    if (normalized !== '04') {
      return {
        allowed: false,
        normalizedCommand: normalized,
        isMode04ClearCommand: true,
        rejectionReason: 'Mode 04 must be sent as exact command "04".',
      };
    }
    if (!options?.allowAuthorizedMode04) {
      return {
        allowed: false,
        normalizedCommand: normalized,
        isMode04ClearCommand: true,
        rejectionReason:
          'Mode 04 (Clear DTCs) is blocked without an active, unconsumed Mode04AuthorizationToken.',
      };
    }
    return {
      allowed: true,
      normalizedCommand: '04',
      isMode04ClearCommand: true,
    };
  }

  // 4. Check approved read-only SAE J1979 OBD-II modes: 01, 02, 03, 06, 07, 09, 0A
  if (!/^[0-9A-F]+$/.test(normalized) || normalized.length % 2 !== 0) {
    return {
      allowed: false,
      normalizedCommand: normalized,
      isMode04ClearCommand: false,
      rejectionReason: `OBD-II hex command "${normalized}" must consist of even-length hexadecimal byte pairs.`,
    };
  }

  const mode = normalized.slice(0, 2);

  if (mode === '01') {
    // Mode 01: Live PID (2 bytes e.g. 010C, or 3 bytes with frame count e.g. 010C1)
    if (normalized.length === 4 || normalized.length === 6) {
      return {
        allowed: true,
        normalizedCommand: normalized,
        isMode04ClearCommand: false,
      };
    }
  }

  if (mode === '02') {
    // Mode 02: Freeze-Frame PID + Frame Number (6 hex chars e.g. 020C00 or 020200)
    if (normalized.length === 6) {
      return {
        allowed: true,
        normalizedCommand: normalized,
        isMode04ClearCommand: false,
      };
    }
  }

  if (mode === '03' || mode === '07' || mode === '0A') {
    // Mode 03 (Stored DTCs), Mode 07 (Pending DTCs), Mode 0A (Permanent DTCs)
    if (normalized.length === 2) {
      return {
        allowed: true,
        normalizedCommand: normalized,
        isMode04ClearCommand: false,
      };
    }
  }

  if (mode === '06' || mode === '09') {
    // Mode 06 (On-board monitor test results) and Mode 09 (Vehicle Info: 0900, 0902 VIN, 0904 CALID, 0906 CVN, 090A ECU Name)
    if (normalized.length === 4) {
      return {
        allowed: true,
        normalizedCommand: normalized,
        isMode04ClearCommand: false,
      };
    }
  }

  // 5. Read-only ISO-14229 UDS Services (1001 Default Session, 1902 ReadDTC, 22 ReadDID, 3E00 TesterPresent)
  if (
    normalized === '1001' ||
    normalized === '3E00' ||
    (mode === '19' && normalized.length === 6) ||
    (mode === '22' && normalized.length === 6) ||
    safetyExemptUds
  ) {
    return {
      allowed: true,
      normalizedCommand: normalized,
      isMode04ClearCommand: false,
    };
  }

  return {
    allowed: false,
    normalizedCommand: normalized,
    isMode04ClearCommand: false,
    rejectionReason: `OBD-II command "${normalized}" (Mode 0x${mode}) is outside the approved SAE J1979 read-only diagnostic scope.`,
  };
}
