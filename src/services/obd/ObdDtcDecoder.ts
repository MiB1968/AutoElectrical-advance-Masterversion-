/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { resolveEcuRoleLabel } from './Elm327Parser';
import type {
  Elm327CommandResult,
  ObdDtcCategory,
  ObdDtcMode,
  ObdDtcRecord,
  ObdDtcSeverity,
} from './ObdTypes';

interface DtcKnowledgeEntry {
  description: string;
  severity: ObdDtcSeverity;
  commonCauses: string[];
  recommendedChecks: string[];
}

export const SAE_J2012_DTC_KNOWLEDGE_CATALOG: Record<string, DtcKnowledgeEntry> = {
  P0101: {
    description: 'Mass or Volume Air Flow "A" Circuit Range/Performance',
    severity: 'WARNING',
    commonCauses: [
      'Contaminated MAF hot-wire/film element',
      'Post-MAF intake boot air leak or vacuum leak',
      'High resistance on MAF 5V reference or signal ground return',
    ],
    recommendedChecks: [
      'Compare PID 0110 (MAF g/s) at hot idle against engine displacement (~1.0 g/s per liter)',
      'Back-probe MAF signal & sensor ground drop (<50 mV under load)',
    ],
  },
  P0102: {
    description: 'Mass or Volume Air Flow "A" Circuit Low Input',
    severity: 'WARNING',
    commonCauses: [
      'Open MAF 12V/5V supply or disconnected MAF harness plug',
      'MAF signal wire shorted to ground',
    ],
    recommendedChecks: [
      'Verify VPWR and 5V reference at MAF connector with ignition ON',
      'Check continuity from MAF signal pin to ECM pin',
    ],
  },
  P0107: {
    description: 'Manifold Absolute Pressure/Barometric Pressure Circuit Low Input',
    severity: 'WARNING',
    commonCauses: [
      'MAP sensor signal wire shorted to ground or open 5V VREF',
      'Failed MEMS diaphragm inside MAP sensor',
    ],
    recommendedChecks: [
      'Compare KOEO PID 010B (MAP) with PID 0133 (BARO); both should read ~98-102 kPa at sea level',
      'Measure 5.0V reference and signal voltage at MAP connector',
    ],
  },
  P0113: {
    description: 'Intake Air Temperature Sensor 1 Circuit High Input',
    severity: 'ADVISORY',
    commonCauses: [
      'Open IAT thermistor circuit or unplugged MAF/IAT connector (reads -40°C)',
      'Broken sensor ground return wire to ECM',
    ],
    recommendedChecks: [
      'Check PID 010F (IAT): -40°C indicates an open circuit; verify 5.0V pull-up on IAT signal pin',
    ],
  },
  P0118: {
    description: 'Engine Coolant Temperature Sensor 1 Circuit High Input',
    severity: 'WARNING',
    commonCauses: [
      'Open ECT thermistor circuit or corroded 2-pin ECT connector (reads -40°C)',
      'Open ECM sensor ground return',
    ],
    recommendedChecks: [
      'Inspect PID 0105 (ECT): if reading -40°C, measure 5.0V reference across ECT harness terminals',
    ],
  },
  P0122: {
    description: 'Throttle/Pedal Position Sensor/Switch "A" Circuit Low Input',
    severity: 'CRITICAL',
    commonCauses: [
      'TPS1 signal wire open or shorted to sensor ground',
      'Loss of 5V VREF to throttle body sensor',
    ],
    recommendedChecks: [
      'Monitor PID 0111 (TPS %) during slow KOEO pedal sweep for dropouts below 0.35V',
    ],
  },
  P0171: {
    description: 'System Too Lean (Bank 1)',
    severity: 'WARNING',
    commonCauses: [
      'Unmetered intake vacuum leak or ruptured PCV diaphragm',
      'Low fuel rail pressure / weak fuel pump delivery',
      'Under-reporting MAF sensor or exhaust leak upstream of O2 B1S1',
    ],
    recommendedChecks: [
      'Compare PID 0106 (STFT B1) + PID 0107 (LTFT B1) at idle vs. 2,500 RPM (vacuum leak improves at higher RPM)',
      'Inspect O2 B1S1 (PID 0114) switching behavior between 0.1V and 0.85V',
    ],
  },
  P0172: {
    description: 'System Too Rich (Bank 1)',
    severity: 'WARNING',
    commonCauses: [
      'Leaking fuel injector or stuck-open EVAP purge solenoid',
      'Excessive fuel rail pressure or skewed ECT/MAP reading',
    ],
    recommendedChecks: [
      'Verify negative LTFT/STFT totals (< -20%) on PIDs 0106/0107 and test EVAP purge valve seal',
    ],
  },
  P0300: {
    description: 'Random/Multiple Cylinder Misfire Detected',
    severity: 'CRITICAL',
    commonCauses: [
      'Weak ignition coil primary power/ground or fouled spark plugs',
      'Uneven fuel injector spray / fuel rail pressure drop',
      'Mechanical compression loss or intake manifold vacuum leak',
    ],
    recommendedChecks: [
      'Capture CKP/CMP and ignition primary current waveforms on the Oscilloscope',
      'Inspect freeze-frame RPM (020C) and Engine Load (0204) when misfire set',
    ],
  },
  P0301: {
    description: 'Cylinder 1 Misfire Detected',
    severity: 'CRITICAL',
    commonCauses: [
      'Cylinder 1 COP ignition coil secondary breakdown or open primary trigger',
      'Cylinder 1 fuel injector coil open/clogged pintle',
    ],
    recommendedChecks: [
      'Swap Cylinder 1 ignition coil with Cylinder 2 and verify if misfire follows coil',
      'Measure Cylinder 1 injector coil resistance (11-16 Ω saturated)',
    ],
  },
  P0335: {
    description: 'Crankshaft Position Sensor "A" Circuit',
    severity: 'CRITICAL',
    commonCauses: [
      'Open or shorted inductive/Hall-effect CKP sensor winding or harness',
      'Excessive air gap or damaged reluctor tooth ring',
      'Missing 5V/12V Hall supply or shielded ground fault',
    ],
    recommendedChecks: [
      'Verify PID 010C (RPM) during cranking; capture CKP 60-2 waveform on Oscilloscope',
    ],
  },
  P0340: {
    description: 'Camshaft Position Sensor "A" Circuit (Bank 1 or Single Sensor)',
    severity: 'WARNING',
    commonCauses: [
      'Failed Hall-effect CMP sensor or broken 5V reference/ground wire',
      'Stretched timing chain / cam-crank phase correlation error',
    ],
    recommendedChecks: [
      'Capture dual-channel CKP + CMP synchronization waveform on Oscilloscope',
    ],
  },
  P0420: {
    description: 'Catalyst System Efficiency Below Threshold (Bank 1)',
    severity: 'ADVISORY',
    commonCauses: [
      'Degraded three-way catalytic converter oxygen storage capacity',
      'Exhaust leak between upstream and downstream O2 sensors',
      'Sluggish downstream O2 sensor (B1S2)',
    ],
    recommendedChecks: [
      'Compare PID 0114 (O2 B1S1 switching) against PID 0115 (O2 B1S2 steady ~0.6-0.7V)',
    ],
  },
  P0562: {
    description: 'System Voltage Low',
    severity: 'WARNING',
    commonCauses: [
      'Failing alternator regulator / rectifier diode ripple',
      'High-resistance battery terminal, main chassis ground (KL31), or ECM power relay contact drop',
    ],
    recommendedChecks: [
      'Compare PID 0142 (Control Module Voltage) with ATRV adapter voltage and battery post voltage',
    ],
  },
  P0606: {
    description: 'ECM/PCM Processor Fault',
    severity: 'CRITICAL',
    commonCauses: [
      'Internal ECU 5V LDO voltage regulator instability or capacitor ESR degradation',
      'Severe voltage spike from un-suppressed solenoid or reversed jump-start',
    ],
    recommendedChecks: [
      'Inspect ECU PCB power rail ripple and 5V regulator thermal hotspots in PCB Scanner',
    ],
  },
  P0700: {
    description: 'Transmission Control System (MIL Request)',
    severity: 'WARNING',
    commonCauses: [
      'Active fault stored in Transmission Control Module (TCM 7E9)',
      'CAN bus or shift solenoid electrical circuit fault in TCM',
    ],
    recommendedChecks: [
      'Inspect companion TCM (7E9) DTCs in the multi-ECU DTC list',
    ],
  },
  U0100: {
    description: 'Lost Communication With ECM/PCM "A"',
    severity: 'CRITICAL',
    commonCauses: [
      'CAN High / CAN Low open, short, or missing 120Ω termination resistor (total bus should measure ~60Ω)',
      'Missing KL30/KL15 power or KL31 ground at ECM connector',
    ],
    recommendedChecks: [
      'Measure CAN bus termination resistance across DLC Pins 6 and 14 with battery disconnected (expect 60Ω)',
    ],
  },
  U0101: {
    description: 'Lost Communication With TCM',
    severity: 'CRITICAL',
    commonCauses: [
      'Open CAN branch drop to Transmission Control Module (7E9)',
      'Blown TCM ignition feed fuse or corroded transmission bulk connector',
    ],
    recommendedChecks: [
      'Verify ignition voltage and ground at TCM harness and inspect CAN differential waveform',
    ],
  },
};

const DTC_PREFIX_BY_BITS: readonly ['P', 'C', 'B', 'U'] = ['P', 'C', 'B', 'U'];

const CATEGORY_BY_PREFIX: Record<'P' | 'C' | 'B' | 'U', ObdDtcCategory> = {
  P: 'POWERTRAIN',
  C: 'CHASSIS',
  B: 'BODY',
  U: 'NETWORK',
};

/**
 * Decodes a 2-byte SAE J2012 / ISO 15031-6 DTC pair into its canonical 5-character code (`P0301`, `U0100`, etc.).
 * Returns `null` for `0x00 0x00` padding bytes.
 *
 * Bit layout of first byte `A` and second byte `B`:
 * - Bits A7..A6: Domain prefix (`00`=P, `01`=C, `10`=B, `11`=U)
 * - Bits A5..A4: Second character (`0`..`3`)
 * - Bits A3..A0: Third character (`0`..`F`)
 * - Bits B7..B4: Fourth character (`0`..`F`)
 * - Bits B3..B0: Fifth character (`0`..`F`)
 */
export function decodeTwoByteDtc(byteA: number, byteB: number): string | null {
  if (byteA === 0 && byteB === 0) return null;

  const prefixIndex = (byteA >> 6) & 0x03;
  const prefix = DTC_PREFIX_BY_BITS[prefixIndex];
  const secondDigit = ((byteA >> 4) & 0x03).toString(10);
  const thirdHex = (byteA & 0x0f).toString(16).toUpperCase();
  const fourthHex = ((byteB >> 4) & 0x0f).toString(16).toUpperCase();
  const fifthHex = (byteB & 0x0f).toString(16).toUpperCase();

  return `${prefix}${secondDigit}${thirdHex}${fourthHex}${fifthHex}`;
}

/**
 * Encodes an SAE J2012 DTC string (e.g. `P0122`, `U0001`) back into a 2-byte ISO pair.
 */
export function encodeDtcCodeToHexPair(code: string): [number, number] | null {
  const clean = code.trim().toUpperCase();
  if (!/^[PCBU][0-3][0-9A-F]{3}$/.test(clean)) return null;
  const prefixIdx = DTC_PREFIX_BY_BITS.indexOf(clean.charAt(0) as 'P' | 'C' | 'B' | 'U');
  if (prefixIdx < 0) return null;
  const second = Number.parseInt(clean.charAt(1), 10);
  const third = Number.parseInt(clean.charAt(2), 16);
  const fourth = Number.parseInt(clean.charAt(3), 16);
  const fifth = Number.parseInt(clean.charAt(4), 16);
  const byteA = (prefixIdx << 6) | (second << 4) | third;
  const byteB = (fourth << 4) | fifth;
  return [byteA, byteB];
}

function resolveDtcKnowledge(code: string): DtcKnowledgeEntry {
  const known = SAE_J2012_DTC_KNOWLEDGE_CATALOG[code.toUpperCase()];
  if (known) return known;

  const prefix = code.charAt(0).toUpperCase();
  const isGeneric = code.charAt(1) === '0';

  if (prefix === 'U') {
    return {
      description: `${isGeneric ? 'SAE Generic' : 'Manufacturer-Specific'} CAN / LIN Network Communication Fault (${code})`,
      severity: 'CRITICAL',
      commonCauses: [
        'CAN High (Pin 6) / CAN Low (Pin 14) harness discontinuity or terminal fretting',
        'Target control module missing KL15/KL30 supply voltage or chassis ground',
      ],
      recommendedChecks: [
        'Measure CAN bus termination resistance (60Ω nominal) and check module power/ground pins',
      ],
    };
  }

  return {
    description: `${isGeneric ? 'SAE Standard' : 'OEM Manufacturer-Specific'} ${
      prefix === 'P'
        ? 'Powertrain'
        : prefix === 'C'
          ? 'Chassis'
          : 'Body'
    } Diagnostic Trouble Code (${code})`,
    severity: 'WARNING',
    commonCauses: [
      'Sensor/actuator circuit open, short to ground, or out-of-range signal voltage',
      'Connector terminal corrosion or high-resistance ground return',
    ],
    recommendedChecks: [
      'Inspect Mode 02 Freeze-Frame telemetry at fault trigger and verify harness pinout continuity',
    ],
  };
}

/**
 * Decodes all DTCs from a Mode `03` (Stored), Mode `07` (Pending), or Mode `0A` (Permanent)
 * ELM327 command result, preserving multi-ECU attribution (`7E8`, `7E9`, etc.).
 */
export function decodeDtcCommandResult(
  mode: ObdDtcMode,
  result: Elm327CommandResult
): ObdDtcRecord[] {
  const modeLabel: ObdDtcRecord['modeLabel'] =
    mode === '03' ? 'STORED' : mode === '07' ? 'PENDING' : 'PERMANENT';
  const clearedByMode04 = mode !== '0A';
  const records: ObdDtcRecord[] = [];
  const seenKeySet = new Set<string>();

  for (const frame of result.ecuFrames) {
    if (frame.modeHex !== mode) continue;

    const bytes = frame.dataBytes;
    if (bytes.length === 0) continue;

    // On CAN (ISO 15765-4 7E8..7EF / 18DAF1xx), byte 0 after mode 0x43/0x47/0x4A is the explicit DTC count
    // Even if trailing CAN padding bytes appear, honor declared count when length fits [count, pairs...]
    const isCanHeader = /^7E[8-9A-F]$/.test(frame.ecuHeader) || frame.ecuHeader.startsWith('18DAF1');
    let startOffset = 0;
    let effectiveLength = bytes.length;
    if (isCanHeader && bytes.length >= 1 + bytes[0] * 2 && bytes[0] <= 20) {
      startOffset = 1;
      effectiveLength = Math.min(bytes.length, 1 + bytes[0] * 2);
    } else if (bytes.length % 2 === 1) {
      startOffset = 1;
    }

    for (let i = startOffset; i + 1 < effectiveLength; i += 2) {
      const byteA = bytes[i];
      const byteB = bytes[i + 1];
      const code = decodeTwoByteDtc(byteA, byteB);
      if (!code) continue;

      const dedupeKey = `${mode}:${frame.ecuHeader}:${code}`;
      if (seenKeySet.has(dedupeKey)) continue;
      seenKeySet.add(dedupeKey);

      const prefix = code.charAt(0) as 'P' | 'C' | 'B' | 'U';
      const isGenericSae = code.charAt(1) === '0' || code.charAt(1) === '2';
      const knowledge = resolveDtcKnowledge(code);

      records.push({
        code,
        mode,
        modeLabel,
        category: CATEGORY_BY_PREFIX[prefix] || 'POWERTRAIN',
        isGenericSae,
        ecuHeader: frame.ecuHeader,
        ecuRoleLabel: frame.ecuRoleLabel || resolveEcuRoleLabel(frame.ecuHeader),
        severity: knowledge.severity,
        description: knowledge.description,
        commonCauses: knowledge.commonCauses,
        recommendedChecks: knowledge.recommendedChecks,
        clearedByMode04,
        rawHexPair: `${byteA.toString(16).toUpperCase().padStart(2, '0')} ${byteB
          .toString(16)
          .toUpperCase()
          .padStart(2, '0')}`,
        detectedAtMs: result.timestamp,
      });
    }
  }

  return records;
}
