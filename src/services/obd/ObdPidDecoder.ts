/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  Elm327CommandResult,
  ObdPidDefinition,
  ObdPidKey,
  ObdPollingTier,
  ObdReadinessMonitorStatus,
  ObdReadinessSummary,
  ObdValue,
} from './ObdTypes';

function decodeFuelSystemStatusByte(byteVal: number): string {
  switch (byteVal) {
    case 0x00:
      return 'Motor OFF';
    case 0x01:
      return 'Open Loop (Insufficient Engine Temp)';
    case 0x02:
      return 'Closed Loop (O2 Feedback Active)';
    case 0x04:
      return 'Open Loop (Engine Load / Decel Fuel Cut)';
    case 0x08:
      return 'Open Loop (System Failure Detected)';
    case 0x10:
      return 'Closed Loop (O2 Sensor Fault on One Bank)';
    default:
      return `Status 0x${byteVal.toString(16).toUpperCase().padStart(2, '0')}`;
  }
}

export const OBD_PID_CATALOG: Record<ObdPidKey, ObdPidDefinition> = {
  '0100': {
    pidHex: '00',
    modeHex: '01',
    key: '0100',
    name: 'Supported PIDs [01-20]',
    shortLabel: 'PIDs 01-20',
    unit: 'bitmap',
    dataBytesCount: 4,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 0xffffffff,
    precision: 0,
    decode: (b) =>
      b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(''),
  },
  '0101': {
    pidHex: '01',
    modeHex: '01',
    key: '0101',
    name: 'Monitor Status Since DTCs Cleared',
    shortLabel: 'MIL / Readiness',
    unit: 'status',
    dataBytesCount: 4,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 127,
    precision: 0,
    decode: ([A = 0]) => {
      const milOn = (A & 0x80) !== 0;
      const dtcCount = A & 0x7f;
      return `${milOn ? 'MIL ON' : 'MIL OFF'} (${dtcCount} DTC${dtcCount === 1 ? '' : 's'})`;
    },
  },
  '0103': {
    pidHex: '03',
    modeHex: '01',
    key: '0103',
    name: 'Fuel System Status',
    shortLabel: 'Fuel System',
    unit: 'mode',
    dataBytesCount: 2,
    pollingTier: 'MEDIUM',
    minValue: 0,
    maxValue: 16,
    precision: 0,
    decode: ([A = 0]) => decodeFuelSystemStatusByte(A),
  },
  '0104': {
    pidHex: '04',
    modeHex: '01',
    key: '0104',
    name: 'Calculated Engine Load',
    shortLabel: 'Engine Load',
    unit: '%',
    dataBytesCount: 1,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 100,
    precision: 1,
    decode: ([A]) => Number(((A * 100) / 255).toFixed(1)),
  },
  '0105': {
    pidHex: '05',
    modeHex: '01',
    key: '0105',
    name: 'Engine Coolant Temperature (ECT)',
    shortLabel: 'Coolant Temp',
    unit: '°C',
    dataBytesCount: 1,
    pollingTier: 'SLOW',
    minValue: -40,
    maxValue: 215,
    precision: 0,
    decode: ([A]) => A - 40,
  },
  '0106': {
    pidHex: '06',
    modeHex: '01',
    key: '0106',
    name: 'Short Term Fuel Trim — Bank 1 (STFT B1)',
    shortLabel: 'STFT Bank 1',
    unit: '%',
    dataBytesCount: 1,
    pollingTier: 'MEDIUM',
    minValue: -100,
    maxValue: 99.2,
    precision: 2,
    decode: ([A]) => Number((((A - 128) * 100) / 128).toFixed(2)),
  },
  '0107': {
    pidHex: '07',
    modeHex: '01',
    key: '0107',
    name: 'Long Term Fuel Trim — Bank 1 (LTFT B1)',
    shortLabel: 'LTFT Bank 1',
    unit: '%',
    dataBytesCount: 1,
    pollingTier: 'MEDIUM',
    minValue: -100,
    maxValue: 99.2,
    precision: 2,
    decode: ([A]) => Number((((A - 128) * 100) / 128).toFixed(2)),
  },
  '010B': {
    pidHex: '0B',
    modeHex: '01',
    key: '010B',
    name: 'Intake Manifold Absolute Pressure (MAP)',
    shortLabel: 'MAP Pressure',
    unit: 'kPa',
    dataBytesCount: 1,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 255,
    precision: 0,
    decode: ([A]) => A,
  },
  '010C': {
    pidHex: '0C',
    modeHex: '01',
    key: '010C',
    name: 'Engine Speed (RPM)',
    shortLabel: 'Engine RPM',
    unit: 'rpm',
    dataBytesCount: 2,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 16383.75,
    precision: 0,
    decode: ([A, B]) => Number((((A * 256 + B) / 4)).toFixed(0)),
  },
  '010D': {
    pidHex: '0D',
    modeHex: '01',
    key: '010D',
    name: 'Vehicle Speed (VSS)',
    shortLabel: 'Vehicle Speed',
    unit: 'km/h',
    dataBytesCount: 1,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 255,
    precision: 0,
    decode: ([A]) => A,
  },
  '010E': {
    pidHex: '0E',
    modeHex: '01',
    key: '010E',
    name: 'Timing Advance (#1 Cylinder)',
    shortLabel: 'Timing Adv',
    unit: '°BTDC',
    dataBytesCount: 1,
    pollingTier: 'MEDIUM',
    minValue: -64,
    maxValue: 63.5,
    precision: 1,
    decode: ([A]) => Number((A / 2 - 64).toFixed(1)),
  },
  '010F': {
    pidHex: '0F',
    modeHex: '01',
    key: '010F',
    name: 'Intake Air Temperature (IAT)',
    shortLabel: 'Intake Temp',
    unit: '°C',
    dataBytesCount: 1,
    pollingTier: 'SLOW',
    minValue: -40,
    maxValue: 215,
    precision: 0,
    decode: ([A]) => A - 40,
  },
  '0110': {
    pidHex: '10',
    modeHex: '01',
    key: '0110',
    name: 'Mass Air Flow Rate (MAF)',
    shortLabel: 'MAF Air Flow',
    unit: 'g/s',
    dataBytesCount: 2,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 655.35,
    precision: 2,
    decode: ([A, B]) => Number(((A * 256 + B) / 100).toFixed(2)),
  },
  '0111': {
    pidHex: '11',
    modeHex: '01',
    key: '0111',
    name: 'Throttle Position (TPS)',
    shortLabel: 'Throttle Pos',
    unit: '%',
    dataBytesCount: 1,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 100,
    precision: 1,
    decode: ([A]) => Number(((A * 100) / 255).toFixed(1)),
  },
  '0114': {
    pidHex: '14',
    modeHex: '01',
    key: '0114',
    name: 'O2 Sensor 1 Bank 1 Voltage',
    shortLabel: 'O2 B1S1',
    unit: 'V',
    dataBytesCount: 2,
    pollingTier: 'MEDIUM',
    minValue: 0,
    maxValue: 1.275,
    precision: 3,
    decode: ([A]) => Number((A / 200).toFixed(3)),
  },
  '0115': {
    pidHex: '15',
    modeHex: '01',
    key: '0115',
    name: 'O2 Sensor 2 Bank 1 Voltage',
    shortLabel: 'O2 B1S2',
    unit: 'V',
    dataBytesCount: 2,
    pollingTier: 'MEDIUM',
    minValue: 0,
    maxValue: 1.275,
    precision: 3,
    decode: ([A]) => Number((A / 200).toFixed(3)),
  },
  '0120': {
    pidHex: '20',
    modeHex: '01',
    key: '0120',
    name: 'Supported PIDs [21-40]',
    shortLabel: 'PIDs 21-40',
    unit: 'bitmap',
    dataBytesCount: 4,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 0xffffffff,
    precision: 0,
    decode: (b) =>
      b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(''),
  },
  '0122': {
    pidHex: '22',
    modeHex: '01',
    key: '0122',
    name: 'Fuel Rail Pressure (Relative to Manifold Vacuum)',
    shortLabel: 'FRP Relative',
    unit: 'kPa',
    dataBytesCount: 2,
    pollingTier: 'MEDIUM',
    minValue: 0,
    maxValue: 5177.265,
    precision: 1,
    decode: ([A, B]) => Number((0.079 * (A * 256 + B)).toFixed(1)),
  },
  '0123': {
    pidHex: '23',
    modeHex: '01',
    key: '0123',
    name: 'Fuel Rail Gauge Pressure (Diesel / Gasoline Direct Injection)',
    shortLabel: 'FRP Direct',
    unit: 'kPa',
    dataBytesCount: 2,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 655350,
    precision: 0,
    decode: ([A, B]) => (A * 256 + B) * 10,
  },
  '0124': {
    pidHex: '24',
    modeHex: '01',
    key: '0124',
    name: 'Wideband O2 Sensor 1 Equivalence Ratio (Lambda)',
    shortLabel: 'Wideband λ B1S1',
    unit: 'λ',
    dataBytesCount: 4,
    pollingTier: 'FAST',
    minValue: 0,
    maxValue: 2,
    precision: 3,
    decode: ([A, B]) => Number((((A * 256 + B) * 2) / 65536).toFixed(3)),
  },
  '012F': {
    pidHex: '2F',
    modeHex: '01',
    key: '012F',
    name: 'Fuel Tank Level Input',
    shortLabel: 'Fuel Level',
    unit: '%',
    dataBytesCount: 1,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 100,
    precision: 1,
    decode: ([A]) => Number(((A * 100) / 255).toFixed(1)),
  },
  '0133': {
    pidHex: '33',
    modeHex: '01',
    key: '0133',
    name: 'Absolute Barometric Pressure (BARO)',
    shortLabel: 'Barometric',
    unit: 'kPa',
    dataBytesCount: 1,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 255,
    precision: 0,
    decode: ([A]) => A,
  },
  '0140': {
    pidHex: '40',
    modeHex: '01',
    key: '0140',
    name: 'Supported PIDs [41-60]',
    shortLabel: 'PIDs 41-60',
    unit: 'bitmap',
    dataBytesCount: 4,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 0xffffffff,
    precision: 0,
    decode: (b) =>
      b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(''),
  },
  '0142': {
    pidHex: '42',
    modeHex: '01',
    key: '0142',
    name: 'Control Module Voltage (VPWR)',
    shortLabel: 'ECU Voltage',
    unit: 'V',
    dataBytesCount: 2,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 65.535,
    precision: 2,
    decode: ([A, B]) => Number(((A * 256 + B) / 1000).toFixed(2)),
  },
  '0146': {
    pidHex: '46',
    modeHex: '01',
    key: '0146',
    name: 'Ambient Air Temperature (AAT)',
    shortLabel: 'Ambient Temp',
    unit: '°C',
    dataBytesCount: 1,
    pollingTier: 'SLOW',
    minValue: -40,
    maxValue: 215,
    precision: 0,
    decode: ([A]) => A - 40,
  },
  '0151': {
    pidHex: '51',
    modeHex: '01',
    key: '0151',
    name: 'Fuel Type Identification',
    shortLabel: 'Fuel Type',
    unit: 'type',
    dataBytesCount: 1,
    pollingTier: 'SLOW',
    minValue: 0,
    maxValue: 23,
    precision: 0,
    decode: ([A]) => {
      switch (A) {
        case 0x01:
          return 'Gasoline';
        case 0x02:
          return 'Methanol';
        case 0x03:
          return 'Ethanol / E85';
        case 0x04:
          return 'Diesel';
        case 0x05:
          return 'LPG';
        case 0x06:
          return 'CNG';
        case 0x08:
          return 'Electric (BEV)';
        case 0x11:
        case 0x12:
        case 0x13:
          return 'Hybrid EV';
        default:
          return `Fuel 0x${A.toString(16).toUpperCase().padStart(2, '0')}`;
      }
    },
  },
  '015C': {
    pidHex: '5C',
    modeHex: '01',
    key: '015C',
    name: 'Engine Oil Temperature (EOT)',
    shortLabel: 'Oil Temp',
    unit: '°C',
    dataBytesCount: 1,
    pollingTier: 'SLOW',
    minValue: -40,
    maxValue: 210,
    precision: 0,
    decode: ([A]) => A - 40,
  },
};

export const TELEMETRY_PID_KEYS: readonly ObdPidKey[] = [
  '010C',
  '010D',
  '0111',
  '0104',
  '0110',
  '010B',
  '0106',
  '0107',
  '010E',
  '0114',
  '0115',
  '0103',
  '0105',
  '010F',
  '015C',
  '0142',
  '012F',
  '0133',
  '0146',
  '0122',
  '0123',
  '0124',
  '0151',
];

/**
 * Decodes Mode 01 PID 01 (4-byte I/M Readiness & MIL status payload) per SAE J1979.
 */
export function decodeObdReadinessMonitors(fourBytes: number[]): ObdReadinessSummary {
  const A = (fourBytes[0] ?? 0) & 0xff;
  const B = (fourBytes[1] ?? 0) & 0xff;
  const C = (fourBytes[2] ?? 0) & 0xff;
  const D = (fourBytes[3] ?? 0) & 0xff;

  const isCompression = (B & 0x08) !== 0;
  const monitors: ObdReadinessMonitorStatus[] = [
    { name: 'Misfire', supported: (B & 0x01) !== 0, complete: (B & 0x10) === 0 },
    { name: 'Fuel System', supported: (B & 0x02) !== 0, complete: (B & 0x20) === 0 },
    { name: 'Comprehensive Components', supported: (B & 0x04) !== 0, complete: (B & 0x40) === 0 },
  ];

  const sparkOrCompressionNames = isCompression
    ? [
        'NMHC Catalyst',
        'NOx/SCR Aftertreatment',
        'Reserved',
        'Boost Pressure',
        'Reserved',
        'Exhaust Gas Sensor',
        'PM Filter',
        'EGR / VVT System',
      ]
    : [
        'Catalyst',
        'Heated Catalyst',
        'Evaporative System (EVAP)',
        'Secondary Air System',
        'A/C Refrigerant',
        'Oxygen (O2) Sensor',
        'O2 Sensor Heater',
        'EGR / VVT System',
      ];

  for (let bit = 0; bit < 8; bit++) {
    if (sparkOrCompressionNames[bit] === 'Reserved') continue;
    monitors.push({
      name: sparkOrCompressionNames[bit],
      supported: (C & (1 << bit)) !== 0,
      complete: (D & (1 << bit)) === 0,
    });
  }

  return {
    milOn: (A & 0x80) !== 0,
    dtcCount: A & 0x7f,
    sparkOrCompression: isCompression ? 'COMPRESSION' : 'SPARK',
    monitors,
  };
}

/**
 * Decodes a 4-byte supported PID bitmap (`0100`, `0120`, `0140`) into a set of supported Mode 01 PID keys.
 * Bit 31 (MSB of byte 0) corresponds to basePid + 1; Bit 0 (LSB of byte 3) corresponds to basePid + 32.
 */
export function decodeSupportedPidBitmap(
  basePidNumber: 0x00 | 0x20 | 0x40,
  fourBytes: number[]
): Set<string> {
  const supported = new Set<string>();
  if (fourBytes.length < 4) return supported;

  for (let byteIndex = 0; byteIndex < 4; byteIndex++) {
    const byteVal = fourBytes[byteIndex] & 0xff;
    for (let bitIndex = 0; bitIndex < 8; bitIndex++) {
      const isSupported = (byteVal & (1 << (7 - bitIndex))) !== 0;
      if (isSupported) {
        const pidNum = basePidNumber + byteIndex * 8 + bitIndex + 1;
        const pidHex = pidNum.toString(16).toUpperCase().padStart(2, '0');
        supported.add(`01${pidHex}`);
      }
    }
  }
  return supported;
}

/**
 * Decodes a single Mode 01 PID response into a typed `ObdValue<number | string>`.
 * Critical Rule: Missing, unsupported, or timed-out data is NEVER represented as numeric `0`.
 */
export function decodePidCommandResult(
  pidKey: ObdPidKey,
  result: Elm327CommandResult | null,
  supportedPidSet?: Set<string>
): ObdValue<number | string> {
  const def = OBD_PID_CATALOG[pidKey];
  const now = Date.now();

  if (supportedPidSet && supportedPidSet.size > 0 && !supportedPidSet.has(pidKey)) {
    return {
      status: 'UNSUPPORTED',
      unit: def.unit,
      timestamp: now,
    };
  }

  if (!result) {
    return {
      status: 'NOT_YET_QUERIED',
      unit: def.unit,
      timestamp: now,
    };
  }

  if (
    result.statusToken === 'NO_DATA' ||
    result.statusToken === 'UNABLE_TO_CONNECT' ||
    result.statusToken === 'EMPTY'
  ) {
    return {
      status: 'NO_RESPONSE',
      unit: def.unit,
      rawHex: result.rawResponse.trim(),
      timestamp: result.timestamp,
    };
  }

  if (
    result.statusToken === 'CAN_ERROR' ||
    result.statusToken === 'BUS_INIT_ERROR' ||
    result.statusToken === 'BUFFER_FULL' ||
    result.statusToken === 'UNKNOWN_COMMAND'
  ) {
    return {
      status: 'INVALID',
      unit: def.unit,
      rawHex: result.rawResponse.trim(),
      timestamp: result.timestamp,
    };
  }

  // Match frame for Mode 01 and matching PID byte
  const matchingFrame = result.ecuFrames.find(
    (frame) => frame.modeHex === '01' && frame.pidHex === def.pidHex
  );

  if (!matchingFrame) {
    return {
      status: 'NO_RESPONSE',
      unit: def.unit,
      rawHex: result.rawResponse.trim(),
      timestamp: result.timestamp,
    };
  }

  if (matchingFrame.dataBytes.length < def.dataBytesCount) {
    return {
      status: 'INVALID',
      unit: def.unit,
      rawHex: matchingFrame.rawLine,
      ecuHeader: matchingFrame.ecuHeader,
      timestamp: matchingFrame.timestamp,
    };
  }

  const decodedValue = def.decode(matchingFrame.dataBytes);
  if (typeof decodedValue === 'number' && !Number.isFinite(decodedValue)) {
    return {
      status: 'INVALID',
      unit: def.unit,
      rawHex: matchingFrame.rawLine,
      ecuHeader: matchingFrame.ecuHeader,
      timestamp: matchingFrame.timestamp,
    };
  }

  return {
    status: 'AVAILABLE',
    value: decodedValue,
    unit: def.unit,
    rawHex: matchingFrame.dataBytes
      .slice(0, def.dataBytesCount)
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join(' '),
    ecuHeader: matchingFrame.ecuHeader,
    timestamp: matchingFrame.timestamp,
  };
}

/**
 * Evaluates staleness of a previously decoded ObdValue based on its polling tier.
 */
export function evaluateObdValueFreshness<T>(
  val: ObdValue<T>,
  tier: ObdPollingTier,
  nowMs = Date.now()
): ObdValue<T> {
  if (val.status !== 'AVAILABLE') return val;
  const maxAgeMs =
    tier === 'FAST' ? 3500 : tier === 'MEDIUM' ? 8000 : 25000;
  if (nowMs - val.timestamp > maxAgeMs) {
    return {
      ...val,
      status: 'STALE',
    };
  }
  return val;
}

export function createInitialTelemetrySnapshot(
  supportedPidSet?: Set<string>
): Record<ObdPidKey, ObdValue<number | string>> {
  const now = Date.now();
  const entries = {} as Record<ObdPidKey, ObdValue<number | string>>;
  for (const key of TELEMETRY_PID_KEYS) {
    const def = OBD_PID_CATALOG[key];
    const isUnsupported =
      supportedPidSet && supportedPidSet.size > 0 && !supportedPidSet.has(key);
    entries[key] = {
      status: isUnsupported ? 'UNSUPPORTED' : 'NOT_YET_QUERIED',
      unit: def.unit,
      timestamp: now,
    };
  }
  return entries;
}
