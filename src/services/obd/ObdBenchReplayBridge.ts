/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  BENCH_TROUBLE_SCENARIOS,
  PH_BENCH_TROUBLE_SCENARIOS,
  type BenchTroubleFaultSpec,
  type BenchTroubleScenario,
  type TroubleScenarioCategory,
} from '../../simulation/faults/benchTroubleScenarios';
import { maskVinForPersistence } from '../ai/privacyFilter';
import type { ObdDiagnosticControllerSnapshot } from './ObdDiagnosticController';
import type {
  ObdDtcRecord,
  ObdFreezeFrameSnapshot,
  ObdPidKey,
  ObdValue,
} from './ObdTypes';

export type ObdBenchReplaySourceType =
  | 'DTC_FAULT_REPLAY'
  | 'FREEZE_FRAME_REPLAY'
  | 'LIVE_TELEMETRY_SYNC';

export type ObdBenchReplayDestination = 'BENCH_LAB' | 'THREE_D_TWIN';

export type ObdReplayMappingConfidence =
  | 'EXACT_PIN_RULE'
  | 'CATALOG_MATCH'
  | 'SUBSYSTEM_FALLBACK';

export interface ObdCapturedTelemetryOverlay {
  supplyVoltageV: number | null;
  rpm: number | null;
  coolantTempC: number | null;
  mapKpa: number | null;
  throttlePct: number | null;
  stftPct: number | null;
  ltftPct: number | null;
  o2VoltageV: number | null;
  protocolName: string;
  redactedVinMask: string;
  adapterMode: 'SOFTWARE_SIMULATION' | 'PHYSICAL_ADAPTER';
}

export interface ObdBenchReplayPayload {
  replayId: string;
  sourceType: ObdBenchReplaySourceType;
  targetDestination: ObdBenchReplayDestination;
  replayedAtMs: number;
  triggerDtc: ObdDtcRecord | null;
  freezeFrameNumber: number | null;
  capturedTelemetry: ObdCapturedTelemetryOverlay;
  mappingConfidence: ObdReplayMappingConfidence;
  mappingRationale: string;
  synthesizedScenario: BenchTroubleScenario;
}

export interface DtcBenchMappingPreview {
  focusPinId: string;
  focusPinLabel: string;
  category: TroubleScenarioCategory;
  faultsToInject: BenchTroubleFaultSpec[];
  ckpSignalLost?: boolean;
  camPhaseOffsetDeg?: number;
  psuVoltageOverride?: number;
  relayLatchedOverride?: boolean;
  injectorFiringOverride?: boolean;
  expectedProbeOutcome: string;
  diagnosticHint: string;
  confidence: ObdReplayMappingConfidence;
  rationale: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readAvailableNumericPid(
  metrics: Record<string, ObdValue<number | string>> | undefined,
  key: ObdPidKey
): number | null {
  if (!metrics) return null;
  const entry = metrics[key];
  if (!entry || entry.status !== 'AVAILABLE' || typeof entry.value !== 'number') {
    return null;
  }
  return Number.isFinite(entry.value) ? entry.value : null;
}

/**
 * Extracts physically available numeric telemetry from an OBD-II controller snapshot
 * (and optional Mode 02 freeze-frame). Missing, unsupported, or stale PIDs stay strictly `null`.
 */
export function extractObdTelemetryOverlay(
  snapshot: ObdDiagnosticControllerSnapshot,
  freezeFrame?: ObdFreezeFrameSnapshot | null
): ObdCapturedTelemetryOverlay {
  const ffMetrics = freezeFrame?.metrics;
  const liveMetrics = snapshot.liveMetrics;

  const pickNumeric = (pid: ObdPidKey): number | null => {
    const ffVal = readAvailableNumericPid(ffMetrics, pid);
    if (ffVal !== null) return ffVal;
    return readAvailableNumericPid(liveMetrics, pid);
  };

  const rawVin =
    snapshot.vehicleInfo?.vin.status === 'AVAILABLE'
      ? snapshot.vehicleInfo.vin.value
      : undefined;

  const pid0142 = pickNumeric('0142');
  const supplyVoltageV =
    pid0142 !== null
      ? pid0142
      : snapshot.supplyVoltageV !== null && Number.isFinite(snapshot.supplyVoltageV)
        ? snapshot.supplyVoltageV
        : null;

  return {
    supplyVoltageV,
    rpm: pickNumeric('010C'),
    coolantTempC: pickNumeric('0105'),
    mapKpa: pickNumeric('010B'),
    throttlePct: pickNumeric('0111'),
    stftPct: pickNumeric('0106'),
    ltftPct: pickNumeric('0107'),
    o2VoltageV: pickNumeric('0114'),
    protocolName: snapshot.protocolInfo?.name || 'ISO 15765-4 CAN (Auto)',
    redactedVinMask: maskVinForPersistence(rawVin),
    adapterMode:
      snapshot.activeAdapter?.transportType === 'DETERMINISTIC_SIMULATION_ADAPTER' ||
      !snapshot.activeAdapter
        ? 'SOFTWARE_SIMULATION'
        : 'PHYSICAL_ADAPTER',
  };
}

/**
 * Resolves any SAE J2012 DTC code (P/C/B/U) into a deterministic 16-pin Virtual ECU Bench
 * pin-level fault specification and focus probe target.
 */
export function resolveDtcToBenchMapping(
  dtcCodeRaw: string,
  dtcDescription = '',
  ecuHeader = '7E8'
): DtcBenchMappingPreview {
  const code = dtcCodeRaw.trim().toUpperCase();
  const descLower = dtcDescription.toLowerCase();

  // 1. High-precision 16-pin ECU Bench Circuit Rules
  if (/^P017[14]$/.test(code)) {
    return {
      focusPinId: 'ecu-pin-15',
      focusPinLabel: 'O2_SIG (Pin 15)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-15',
          faultType: 'HIGH_RESISTANCE_1K',
          description: `${code} Lean Mixture / Degraded O2_SIG Feedback Path (+1kΩ)`,
        },
      ],
      expectedProbeOutcome:
        'O2_SIG (Pin 15) biased low (<0.25V lean) · Check MAP_SIG (Pin 8) & Injector pulse width',
      diagnosticHint:
        'System Too Lean detected on vehicle scan. Inspect O2_SIG (Pin 15), intake vacuum/MAP_SIG (Pin 8), and fuel rail delivery.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps to O2_SIG (Pin 15) high-resistance lean feedback and MAP load correlation.`,
    };
  }

  if (/^P017[25]$/.test(code)) {
    return {
      focusPinId: 'ecu-pin-15',
      focusPinLabel: 'O2_SIG (Pin 15)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-15',
          faultType: 'SHORT_TO_VBAT',
          description: `${code} Rich Mixture / O2_SIG Biased High`,
        },
      ],
      expectedProbeOutcome:
        'O2_SIG (Pin 15) biased high (>0.85V rich) · Check ECT_SIG (Pin 9) & leaking injector driver',
      diagnosticHint:
        'System Too Rich detected. Probe O2_SIG (Pin 15) and verify ECT_SIG (Pin 9) is not stuck cold.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps to O2_SIG (Pin 15) high bias and rich fuel trim verification.`,
    };
  }

  if (/^P013[0-9]|^P014[01]|^P0420|^P0430/.test(code)) {
    const isCat = code === 'P0420' || code === 'P0430';
    return {
      focusPinId: 'ecu-pin-15',
      focusPinLabel: 'O2_SIG (Pin 15)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-15',
          faultType: isCat ? 'HIGH_RESISTANCE_250R' : 'OPEN_CIRCUIT',
          description: isCat
            ? `${code} Catalyst / Sluggish O2_SIG Switching (+250Ω)`
            : `${code} Oxygen Sensor Bank 1 Circuit Open`,
        },
      ],
      expectedProbeOutcome: isCat
        ? 'O2_SIG (Pin 15) attenuated waveform · Compare upstream vs downstream switching'
        : 'O2_SIG (Pin 15) open / static bias · Check sensor ground SGND (Pin 6)',
      diagnosticHint: isCat
        ? 'Catalyst efficiency fault replayed on O2_SIG (Pin 15). Inspect oxygen sensor waveform amplitude and SGND integrity.'
        : 'Oxygen sensor circuit fault injected on Pin 15. Verify continuity to SGND (Pin 6) and heater power.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Oxygen Sensor 1 Bank 1 input (ecu-pin-15).`,
    };
  }

  if (/^P012[0-4]|^P022[0-4]/.test(code)) {
    const isHigh = code === 'P0123' || code === 'P0223' || descLower.includes('high');
    const isLow = code === 'P0122' || code === 'P0222' || descLower.includes('low');
    return {
      focusPinId: 'ecu-pin-7',
      focusPinLabel: 'TPS_SIG (Pin 7)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-7',
          faultType: isHigh ? 'SHORT_TO_VBAT' : isLow ? 'SHORT_TO_GND' : 'OPEN_CIRCUIT',
          description: `${code} Throttle Position Signal Fault (Pin 7 TPS_SIG)`,
        },
      ],
      expectedProbeOutcome: isHigh
        ? 'TPS_SIG (Pin 7) pulled above 4.8V · Verify SGND (Pin 6) & signal wire short to B+'
        : 'TPS_SIG (Pin 7) collapsed near 0.00V · Verify 5V VREF (Pin 5) and wiper continuity',
      diagnosticHint:
        'Throttle position fault replayed on ECU Pin 7 (TPS_SIG). Sweep throttle slider while probing Pin 7 and VREF Pin 5.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Throttle Position Sensor signal (ecu-pin-7).`,
    };
  }

  if (/^P010[5-9]/.test(code)) {
    const isHigh = code === 'P0108' || descLower.includes('high');
    const isLow = code === 'P0107' || descLower.includes('low');
    return {
      focusPinId: 'ecu-pin-8',
      focusPinLabel: 'MAP_SIG (Pin 8)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-8',
          faultType: isHigh ? 'SHORT_TO_VBAT' : isLow ? 'SHORT_TO_GND' : 'HIGH_RESISTANCE_1K',
          description: `${code} Manifold Absolute Pressure Signal Fault (Pin 8 MAP_SIG)`,
        },
      ],
      expectedProbeOutcome: isHigh
        ? 'MAP_SIG (Pin 8) > 4.7V · Check open SGND or short to B+'
        : 'MAP_SIG (Pin 8) < 0.25V · Check 5V VREF (Pin 5) & MAP signal short to GND',
      diagnosticHint:
        'MAP circuit fault injected on Pin 8. Compare Pin 8 voltage against 5V VREF (Pin 5) and manifold kPa setting.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Manifold Pressure Sensor signal (ecu-pin-8).`,
    };
  }

  if (/^P011[5-9]/.test(code)) {
    const isLow = code === 'P0117' || descLower.includes('low');
    return {
      focusPinId: 'ecu-pin-9',
      focusPinLabel: 'ECT_SIG (Pin 9)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-9',
          faultType: isLow ? 'SHORT_TO_GND' : 'OPEN_CIRCUIT',
          description: `${code} Coolant Temp Thermistor Circuit Fault (Pin 9 ECT_SIG)`,
        },
      ],
      expectedProbeOutcome: isLow
        ? 'ECT_SIG (Pin 9) ≈ 0.00V (shorted thermistor -> ECU reads >130°C)'
        : 'ECT_SIG (Pin 9) pulled up to ~5.00V (open thermistor -> ECU reads -40°C)',
      diagnosticHint:
        'ECT NTC divider fault replayed on Pin 9. Check internal 2.2kΩ pull-up behavior and SGND (Pin 6) return.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Engine Coolant Temperature signal (ecu-pin-9).`,
    };
  }

  if (/^P020[1-8]|^P026[1-9]/.test(code)) {
    const isShortGnd = code === 'P0261' || descLower.includes('low');
    const isShortVbat = code === 'P0262' || descLower.includes('high');
    return {
      focusPinId: 'ecu-pin-10',
      focusPinLabel: 'INJ_1 (Pin 10)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-10',
          faultType: isShortGnd ? 'SHORT_TO_GND' : isShortVbat ? 'SHORT_TO_VBAT' : 'OPEN_CIRCUIT',
          description: `${code} Fuel Injector Driver Circuit Fault (Pin 10 INJ_1)`,
        },
      ],
      expectedProbeOutcome:
        'INJ_1 (Pin 10) abnormal sink voltage · 0.0 Hz injector pulse / missing 65V inductive flyback',
      diagnosticHint:
        'Fuel injector driver fault replayed on Pin 10. Probe Pin 10 on the oscilloscope and verify Main Relay Pin 87 feed.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Low-Side Fuel Injector Driver (ecu-pin-10).`,
    };
  }

  if (/^P030[0-8]$/.test(code)) {
    return {
      focusPinId: 'ecu-pin-10',
      focusPinLabel: 'INJ_1 (Pin 10)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-10',
          faultType: 'HIGH_RESISTANCE_250R',
          description: `${code} Cylinder Misfire / High-Resistance Injector Driver Loop (+250Ω)`,
        },
      ],
      expectedProbeOutcome:
        'INJ_1 (Pin 10) elevated voltage drop & attenuated injector drive current · Compare IGN_1 (Pin 11)',
      diagnosticHint:
        'Cylinder misfire replayed as a degraded +250Ω injector harness loop on Pin 10. Probe INJ_1 and IGN_1 waveforms on the scope.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} misfire maps to Cylinder 1 injector drive degradation (ecu-pin-10) with live RPM sync.`,
    };
  }

  if (/^P035[1-8]$/.test(code)) {
    return {
      focusPinId: 'ecu-pin-11',
      focusPinLabel: 'IGN_1 (Pin 11)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-11',
          faultType: 'OPEN_CIRCUIT',
          description: `${code} Ignition Coil Primary Trigger Open (Pin 11 IGN_1)`,
        },
      ],
      expectedProbeOutcome:
        'IGN_1 (Pin 11) = 0.00V · Missing 5V dwell trigger pulses (0.0 Hz)',
      diagnosticHint:
        'Ignition coil driver fault replayed on Pin 11. Inspect 5V logic trigger pulse on oscilloscope and coil ground.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Ignition Coil 1 Trigger (ecu-pin-11).`,
    };
  }

  if (/^P033[5-9]$/.test(code)) {
    return {
      focusPinId: 'ecu-pin-10',
      focusPinLabel: 'INJ_1 (Pin 10)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [],
      ckpSignalLost: true,
      expectedProbeOutcome:
        'KL30/KL15 = Nominal, VREF = 5.00V · CKP Lost -> INJ_1 (Pin 10) & IGN_1 (Pin 11) = NO PULSE (0.0 Hz)',
      diagnosticHint:
        'Crankshaft Position Sensor (CKP) dropout replayed. ECU remains awake on power rails but withholds injector and ignition pulses without RPM sync.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} activates CKP 60-2 signal dropout in the RPM emulator so no-pulse crank-no-start is observable on Pin 10/11.`,
    };
  }

  if (/^P034[0-4]|^P001[6-9]/.test(code)) {
    return {
      focusPinId: 'ecu-pin-11',
      focusPinLabel: 'IGN_1 (Pin 11)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [],
      camPhaseOffsetDeg: 28,
      expectedProbeOutcome:
        'CKP-to-CMP Phase Offset +28° · Inspect Dual-Channel Scope for timing correlation drift',
      diagnosticHint:
        'Camshaft timing / correlation fault replayed with +28° phase shift on the CKP/CMP signal generator.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} applies a +28° cam phase offset to the CKP/CMP waveform emulator.`,
    };
  }

  if (/^P056[23]$/.test(code)) {
    const isLow = code === 'P0562';
    return {
      focusPinId: 'ecu-pin-3',
      focusPinLabel: 'KL30 (Pin 3)',
      category: 'POWER_IGNITION',
      faultsToInject: isLow
        ? [
            {
              pinId: 'ecu-pin-3',
              faultType: 'HIGH_RESISTANCE_50R',
              description: `${code} System Voltage Low / High-Resistance KL30 Feed (+50Ω)`,
            },
          ]
        : [],
      psuVoltageOverride: isLow ? 10.2 : 15.4,
      expectedProbeOutcome: isLow
        ? 'KL30 (Pin 3) sagging under load (<10.2V) · Check battery, alternator & KL31 ground drop'
        : 'KL30 (Pin 3) over-voltage (>15.2V) · Check alternator voltage regulator',
      diagnosticHint:
        'System charging/supply voltage fault replayed on KL30 (Pin 3). Measure voltage drop across Pin 3 and Pin 1 (KL31).',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps to Battery Constant Supply KL30 (ecu-pin-3) and bench PSU voltage override.`,
    };
  }

  if (/^P064[1-3]|^P065[1-3]/.test(code)) {
    const isShort = code === 'P0642' || code === 'P0652' || descLower.includes('low');
    return {
      focusPinId: 'ecu-pin-5',
      focusPinLabel: 'VREF_5V (Pin 5)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-5',
          faultType: isShort ? 'SHORT_TO_GND' : 'OPEN_CIRCUIT',
          description: `${code} 5V Sensor Reference Bus Fault (Pin 5 VREF_5V)`,
        },
      ],
      expectedProbeOutcome:
        'VREF_5V (Pin 5) ≈ 0.00V · Simultaneous TPS (Pin 7), MAP (Pin 8) signal collapse',
      diagnosticHint:
        '5V reference bus fault replayed on Pin 5. Notice how all 5V transducers collapse together when VREF fails.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Sensor 5V Reference Rail (ecu-pin-5).`,
    };
  }

  if (/^P068[5-8]$/.test(code)) {
    return {
      focusPinId: 'ecu-pin-12',
      focusPinLabel: 'MRELAY (Pin 12)',
      category: 'POWER_IGNITION',
      faultsToInject: [
        {
          pinId: 'ecu-pin-12',
          faultType: 'OPEN_CIRCUIT',
          description: `${code} Main Relay Control Circuit Open (Pin 12 MRELAY)`,
        },
      ],
      relayLatchedOverride: false,
      expectedProbeOutcome:
        'MRELAY (Pin 12) open · Main Relay Pin 87 drops to 0.00V, starving actuator feed',
      diagnosticHint:
        'ECM Main Relay control fault replayed on Pin 12. Verify coil ground pull-down and Relay Pin 87 load output.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Main Relay Control (ecu-pin-12) and unlatches comp-relay.`,
    };
  }

  if (/^P023[0-2]|^P0627/.test(code)) {
    return {
      focusPinId: 'ecu-pin-16',
      focusPinLabel: 'FP_RELAY (Pin 16)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-16',
          faultType: 'OPEN_CIRCUIT',
          description: `${code} Fuel Pump Relay Driver Circuit Open (Pin 16 FP_RELAY)`,
        },
      ],
      expectedProbeOutcome:
        'FP_RELAY (Pin 16) open circuit · No low-side pull-down command during crank/run',
      diagnosticHint:
        'Fuel pump relay primary driver fault replayed on Pin 16. Verify relay coil resistance and ECU sink output.',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} maps directly to Fuel Pump Relay Driver (ecu-pin-16).`,
    };
  }

  if (/^P07[0-9]{2}$/.test(code) || ecuHeader.toUpperCase() === '7E9') {
    return {
      focusPinId: 'ecu-pin-13',
      focusPinLabel: 'CAN_H (Pin 13)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-13',
          faultType: 'HIGH_RESISTANCE_250R',
          description: `${code} TCM (${ecuHeader}) <-> ECM CAN Bus Signal Degradation (+250Ω)`,
        },
      ],
      expectedProbeOutcome:
        'CAN_H (Pin 13) attenuated differential swing · Inspect 60Ω bus termination & TCM gateway link',
      diagnosticHint: `Transmission Control Module (${ecuHeader}) DTC ${code} replayed as inter-module CAN_H bus degradation on Pin 13. Inspect CAN differential waveform on scope.`,
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} (${ecuHeader} TCM) maps to inter-module CAN_H communication path (ecu-pin-13).`,
    };
  }

  if (/^U[0-3][0-9A-F]{3}$/.test(code)) {
    const isShort = code === 'U0001' || code === 'U0073' || descLower.includes('bus off');
    return {
      focusPinId: 'ecu-pin-13',
      focusPinLabel: 'CAN_H (Pin 13)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-13',
          faultType: isShort ? 'SHORT_TO_GND' : 'OPEN_CIRCUIT',
          description: `${code} High-Speed CAN Bus Fault (Pin 13 CAN_H)`,
        },
      ],
      expectedProbeOutcome: isShort
        ? 'CAN_H (Pin 13) shorted to 0.00V · Differential 500 kbps bus collapsed'
        : 'CAN_H (Pin 13) open circuit · Lost module heartbeat frames on CAN bus',
      diagnosticHint:
        'Network communication DTC replayed on CAN_H (Pin 13). Measure Key-OFF termination resistance (60Ω nominal) and Key-ON recessive bias (2.5V).',
      confidence: 'EXACT_PIN_RULE',
      rationale: `${code} network fault maps directly to High-Speed CAN_H (ecu-pin-13).`,
    };
  }

  // 2. Match against existing Bench Trouble Scenario catalogs (Core + 520 PH scenarios)
  const matchedCore = BENCH_TROUBLE_SCENARIOS.find((s) =>
    s.relatedDtcs.some((d) => d.toUpperCase() === code)
  );
  if (matchedCore) {
    return {
      focusPinId: matchedCore.focusPinId,
      focusPinLabel: matchedCore.focusPinLabel,
      category: matchedCore.category,
      faultsToInject: matchedCore.faultsToInject,
      ckpSignalLost: matchedCore.rpmOverride.ckpSignalLost,
      camPhaseOffsetDeg: matchedCore.rpmOverride.camPhaseOffsetDeg,
      psuVoltageOverride: matchedCore.psuOverride?.voltageSetting,
      expectedProbeOutcome: matchedCore.expectedProbeOutcome,
      diagnosticHint: matchedCore.diagnosticHint,
      confidence: 'CATALOG_MATCH',
      rationale: `Matched core bench trouble catalog scenario "${matchedCore.title}".`,
    };
  }

  const matchedPh = PH_BENCH_TROUBLE_SCENARIOS.find((s) =>
    s.relatedDtcs.some((d) => d.toUpperCase() === code)
  );
  if (matchedPh) {
    return {
      focusPinId: matchedPh.focusPinId,
      focusPinLabel: matchedPh.focusPinLabel,
      category: matchedPh.category,
      faultsToInject: matchedPh.faultsToInject,
      ckpSignalLost: matchedPh.rpmOverride.ckpSignalLost,
      camPhaseOffsetDeg: matchedPh.rpmOverride.camPhaseOffsetDeg,
      psuVoltageOverride: matchedPh.psuOverride?.voltageSetting,
      expectedProbeOutcome: matchedPh.expectedProbeOutcome,
      diagnosticHint: matchedPh.diagnosticHint,
      confidence: 'CATALOG_MATCH',
      rationale: `Matched PH diagnostic scenario ${matchedPh.phId} for ${code}.`,
    };
  }

  // 3. Subsystem-level SAE J2012 fallback so every captured DTC replays deterministically
  if (code.startsWith('P01')) {
    return {
      focusPinId: 'ecu-pin-8',
      focusPinLabel: 'MAP_SIG (Pin 8)',
      category: 'NO_PULSE_SENSOR',
      faultsToInject: [
        {
          pinId: 'ecu-pin-8',
          faultType: 'HIGH_RESISTANCE_1K',
          description: `${code} Fuel/Air Metering Sensor Path Resistance (+1kΩ)`,
        },
      ],
      expectedProbeOutcome: 'MAP_SIG (Pin 8) drifted reading · Verify 5V VREF (Pin 5) & SGND (Pin 6)',
      diagnosticHint: `Fuel/air metering code ${code} mapped to sensor input Pin 8 for pin-level voltage drop inspection.`,
      confidence: 'SUBSYSTEM_FALLBACK',
      rationale: `SAE J2012 P01xx Fuel & Air Metering subsystem mapped to MAP_SIG (ecu-pin-8).`,
    };
  }

  if (code.startsWith('P02')) {
    return {
      focusPinId: 'ecu-pin-10',
      focusPinLabel: 'INJ_1 (Pin 10)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-10',
          faultType: 'HIGH_RESISTANCE_250R',
          description: `${code} Fuel Metering Actuator Circuit Fault (+250Ω)`,
        },
      ],
      expectedProbeOutcome: 'INJ_1 (Pin 10) attenuated drive pulse · Check injector coil & relay feed',
      diagnosticHint: `Fuel metering code ${code} mapped to Injector Driver Pin 10.`,
      confidence: 'SUBSYSTEM_FALLBACK',
      rationale: `SAE J2012 P02xx Fuel Metering subsystem mapped to INJ_1 (ecu-pin-10).`,
    };
  }

  if (code.startsWith('P03')) {
    return {
      focusPinId: 'ecu-pin-11',
      focusPinLabel: 'IGN_1 (Pin 11)',
      category: 'ACTUATOR_BUS',
      faultsToInject: [
        {
          pinId: 'ecu-pin-11',
          faultType: 'HIGH_RESISTANCE_250R',
          description: `${code} Ignition System Trigger Circuit Fault (+250Ω)`,
        },
      ],
      expectedProbeOutcome: 'IGN_1 (Pin 11) degraded 5V trigger amplitude · Inspect scope waveform',
      diagnosticHint: `Ignition code ${code} mapped to Ignition Trigger Pin 11.`,
      confidence: 'SUBSYSTEM_FALLBACK',
      rationale: `SAE J2012 P03xx Ignition/Misfire subsystem mapped to IGN_1 (ecu-pin-11).`,
    };
  }

  return {
    focusPinId: 'ecu-pin-13',
    focusPinLabel: 'CAN_H (Pin 13)',
    category: 'ACTUATOR_BUS',
    faultsToInject: [
      {
        pinId: 'ecu-pin-13',
        faultType: 'HIGH_RESISTANCE_250R',
        description: `${code} Vehicle Diagnostic Bus / Gateway Fault (+250Ω)`,
      },
    ],
    expectedProbeOutcome: 'CAN_H (Pin 13) bus impedance anomaly · Inspect differential levels & KL31 ground',
    diagnosticHint: `Diagnostic code ${code} (${ecuHeader}) mapped to ECU gateway CAN_H (Pin 13) for bench inspection.`,
    confidence: 'SUBSYSTEM_FALLBACK',
    rationale: `Fallback subsystem mapping for ${code} onto ECU gateway CAN_H (ecu-pin-13).`,
  };
}

function buildComponentOverridesFromTelemetry(
  telemetry: ObdCapturedTelemetryOverlay,
  mapping?: DtcBenchMappingPreview
): Array<{ componentId: string; state: Record<string, number | boolean | string> }> {
  const overrides: Array<{
    componentId: string;
    state: Record<string, number | boolean | string>;
  }> = [
    {
      componentId: 'comp-relay',
      state: { isLatched: mapping?.relayLatchedOverride ?? true },
    },
    {
      componentId: 'comp-inj',
      state: { isFiring: mapping?.injectorFiringOverride ?? true },
    },
  ];

  if (telemetry.throttlePct !== null) {
    overrides.push({
      componentId: 'comp-tps',
      state: { throttleAnglePercent: Math.round(clamp(telemetry.throttlePct, 0, 100)) },
    });
  }
  if (telemetry.mapKpa !== null) {
    overrides.push({
      componentId: 'comp-map',
      state: { pressureKpa: Math.round(clamp(telemetry.mapKpa, 15, 105)) },
    });
  }
  if (telemetry.coolantTempC !== null) {
    overrides.push({
      componentId: 'comp-ect',
      state: { tempCelsius: Math.round(clamp(telemetry.coolantTempC, -20, 130)) },
    });
  }

  return overrides;
}

/**
 * Synthesizes a complete one-click `ObdBenchReplayPayload` from a captured Mode 03, 07, or 0A DTC
 * combined with current live telemetry (or matching Mode 02 freeze-frame metrics).
 */
export function buildDtcBenchReplayPayload(
  dtc: ObdDtcRecord,
  snapshot: ObdDiagnosticControllerSnapshot,
  targetDestination: ObdBenchReplayDestination = 'BENCH_LAB'
): ObdBenchReplayPayload {
  const matchingFreezeFrame =
    Object.values(snapshot.freezeFrames).find(
      (ff) => ff.triggerDtc?.toUpperCase() === dtc.code.toUpperCase()
    ) ?? null;

  const telemetry = extractObdTelemetryOverlay(snapshot, matchingFreezeFrame);
  const mapping = resolveDtcToBenchMapping(dtc.code, dtc.description, dtc.ecuHeader);

  const resolvedVoltage = clamp(
    mapping.psuVoltageOverride ?? telemetry.supplyVoltageV ?? 12.6,
    9.0,
    16.0
  );
  const resolvedRpm = Math.round(
    clamp(
      mapping.ckpSignalLost ? 280 : (telemetry.rpm ?? 850),
      200,
      6500
    )
  );

  const synthesizedScenario: BenchTroubleScenario = {
    id: `obd-replay-${dtc.code.toLowerCase()}-${Date.now()}`,
    title: `OBD-II Replay: ${dtc.code} (${dtc.ecuHeader} · ${dtc.modeLabel})`,
    subtitle: dtc.description,
    category: mapping.category,
    severity: dtc.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
    symptomTag: `OBD REPLAY · ${dtc.code} · ${dtc.ecuHeader}`,
    expectedProbeOutcome: mapping.expectedProbeOutcome,
    diagnosticHint: mapping.diagnosticHint,
    focusPinId: mapping.focusPinId,
    focusPinLabel: mapping.focusPinLabel,
    faultsToInject: mapping.faultsToInject,
    psuOverride: {
      isOutputEnabled: true,
      voltageSetting: Number(resolvedVoltage.toFixed(1)),
    },
    rpmOverride: {
      isActive: true,
      rpm: resolvedRpm,
      ckpSignalLost: Boolean(mapping.ckpSignalLost),
      camPhaseOffsetDeg: mapping.camPhaseOffsetDeg ?? 0,
    },
    componentOverrides: buildComponentOverridesFromTelemetry(telemetry, mapping),
    relatedDtcs: [dtc.code],
  };

  return {
    replayId: `obd-rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceType: 'DTC_FAULT_REPLAY',
    targetDestination,
    replayedAtMs: Date.now(),
    triggerDtc: dtc,
    freezeFrameNumber: matchingFreezeFrame ? matchingFreezeFrame.frameNumber : null,
    capturedTelemetry: telemetry,
    mappingConfidence: mapping.confidence,
    mappingRationale: mapping.rationale,
    synthesizedScenario,
  };
}

/**
 * Synthesizes a complete one-click `ObdBenchReplayPayload` from a Mode 02 Freeze-Frame snapshot,
 * applying the exact vehicle sensor conditions captured at the moment the fault occurred.
 */
export function buildFreezeFrameBenchReplayPayload(
  freezeFrame: ObdFreezeFrameSnapshot,
  snapshot: ObdDiagnosticControllerSnapshot,
  targetDestination: ObdBenchReplayDestination = 'BENCH_LAB'
): ObdBenchReplayPayload {
  const telemetry = extractObdTelemetryOverlay(snapshot, freezeFrame);
  const triggerCode = freezeFrame.triggerDtc?.trim().toUpperCase() || null;

  const existingDtc = triggerCode
    ? [...snapshot.storedDtcs, ...snapshot.pendingDtcs, ...snapshot.permanentDtcs].find(
        (d) => d.code.toUpperCase() === triggerCode
      ) ?? null
    : null;

  const syntheticDtc: ObdDtcRecord | null =
    existingDtc ??
    (triggerCode
      ? {
          code: triggerCode,
          mode: '03',
          modeLabel: 'STORED',
          category: triggerCode.startsWith('U')
            ? 'NETWORK'
            : triggerCode.startsWith('B')
              ? 'BODY'
              : triggerCode.startsWith('C')
                ? 'CHASSIS'
                : 'POWERTRAIN',
          isGenericSae: triggerCode[1] === '0',
          ecuHeader: freezeFrame.ecuHeader || '7E8',
          ecuRoleLabel: 'Freeze-Frame Source ECU',
          severity: 'WARNING',
          description: `Mode 02 Freeze-Frame #${freezeFrame.frameHex} Triggering Fault (${triggerCode})`,
          commonCauses: [],
          recommendedChecks: [],
          clearedByMode04: true,
          rawHexPair: '0000',
          detectedAtMs: freezeFrame.capturedAtMs,
        }
      : null);

  const mapping = triggerCode
    ? resolveDtcToBenchMapping(
        triggerCode,
        syntheticDtc?.description || '',
        freezeFrame.ecuHeader || '7E8'
      )
    : null;

  const resolvedVoltage = clamp(
    mapping?.psuVoltageOverride ?? telemetry.supplyVoltageV ?? 13.8,
    9.0,
    16.0
  );
  const resolvedRpm = Math.round(
    clamp(
      mapping?.ckpSignalLost ? 280 : (telemetry.rpm ?? 1500),
      200,
      6500
    )
  );

  const synthesizedScenario: BenchTroubleScenario = {
    id: `obd-ff-replay-${freezeFrame.frameHex}-${Date.now()}`,
    title: `Mode 02 Freeze-Frame #${freezeFrame.frameHex}${
      triggerCode ? ` · ${triggerCode}` : ''
    }`,
    subtitle: `Replaying captured vehicle conditions (${resolvedRpm} RPM${
      telemetry.coolantTempC !== null ? `, ${telemetry.coolantTempC}°C ECT` : ''
    }${telemetry.mapKpa !== null ? `, ${telemetry.mapKpa} kPa MAP` : ''})`,
    category: mapping?.category ?? 'NO_PULSE_SENSOR',
    severity: 'WARNING',
    symptomTag: `FREEZE-FRAME #${freezeFrame.frameHex}${triggerCode ? ` · ${triggerCode}` : ''}`,
    expectedProbeOutcome:
      mapping?.expectedProbeOutcome ??
      'Sensor pins synchronized to captured Mode 02 Freeze-Frame operating point',
    diagnosticHint:
      mapping?.diagnosticHint ??
      'Mode 02 Freeze-Frame sensor states loaded onto bench components for pin-level verification.',
    focusPinId: mapping?.focusPinId ?? 'ecu-pin-8',
    focusPinLabel: mapping?.focusPinLabel ?? 'MAP_SIG (Pin 8)',
    faultsToInject: mapping?.faultsToInject ?? [],
    psuOverride: {
      isOutputEnabled: true,
      voltageSetting: Number(resolvedVoltage.toFixed(1)),
    },
    rpmOverride: {
      isActive: true,
      rpm: resolvedRpm,
      ckpSignalLost: Boolean(mapping?.ckpSignalLost),
      camPhaseOffsetDeg: mapping?.camPhaseOffsetDeg ?? 0,
    },
    componentOverrides: buildComponentOverridesFromTelemetry(telemetry, mapping ?? undefined),
    relatedDtcs: triggerCode ? [triggerCode] : [],
  };

  return {
    replayId: `obd-ff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceType: 'FREEZE_FRAME_REPLAY',
    targetDestination,
    replayedAtMs: Date.now(),
    triggerDtc: syntheticDtc,
    freezeFrameNumber: freezeFrame.frameNumber,
    capturedTelemetry: telemetry,
    mappingConfidence: mapping?.confidence ?? 'SUBSYSTEM_FALLBACK',
    mappingRationale:
      mapping?.rationale ??
      `Synchronized Mode 02 Freeze-Frame #${freezeFrame.frameHex} sensor telemetry onto the 16-pin bench.`,
    synthesizedScenario,
  };
}

/**
 * Synchronizes current live Mode 01 vehicle telemetry onto a clean nominal 16-pin virtual bench
 * (zero injected faults) so technicians can compare nominal ECU pin voltages at live engine load.
 */
export function buildLiveTelemetrySyncPayload(
  snapshot: ObdDiagnosticControllerSnapshot,
  targetDestination: ObdBenchReplayDestination = 'BENCH_LAB'
): ObdBenchReplayPayload {
  const telemetry = extractObdTelemetryOverlay(snapshot, null);
  const resolvedVoltage = clamp(telemetry.supplyVoltageV ?? 14.1, 9.0, 16.0);
  const resolvedRpm = Math.round(clamp(telemetry.rpm ?? 850, 200, 6500));

  const synthesizedScenario: BenchTroubleScenario = {
    id: `obd-live-sync-${Date.now()}`,
    title: 'OBD-II Live Telemetry Sync (Nominal Harness)',
    subtitle: `Bench power supply & sensors mirrored to live Mode 01 PIDs (${resolvedRpm} RPM, ${resolvedVoltage.toFixed(1)}V)`,
    category: 'NO_PULSE_SENSOR',
    severity: 'WARNING',
    symptomTag: `LIVE PID SYNC · ${resolvedRpm} RPM · ${resolvedVoltage.toFixed(1)}V`,
    expectedProbeOutcome: `KL30/KL15 ≈ ${resolvedVoltage.toFixed(1)}V · VREF = 5.00V · Nominal sensor voltages at live vehicle load`,
    diagnosticHint:
      'Virtual bench sensors (TPS, MAP, ECT), PSU voltage, and RPM emulator are mirrored to the captured Mode 01 live PIDs with zero injected faults.',
    focusPinId: 'ecu-pin-7',
    focusPinLabel: 'TPS_SIG (Pin 7)',
    faultsToInject: [],
    psuOverride: {
      isOutputEnabled: true,
      voltageSetting: Number(resolvedVoltage.toFixed(1)),
    },
    rpmOverride: {
      isActive: true,
      rpm: resolvedRpm,
      ckpSignalLost: false,
      camPhaseOffsetDeg: 0,
    },
    componentOverrides: buildComponentOverridesFromTelemetry(telemetry),
    relatedDtcs: [],
  };

  return {
    replayId: `obd-sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceType: 'LIVE_TELEMETRY_SYNC',
    targetDestination,
    replayedAtMs: Date.now(),
    triggerDtc: null,
    freezeFrameNumber: null,
    capturedTelemetry: telemetry,
    mappingConfidence: 'EXACT_PIN_RULE',
    mappingRationale:
      'Mirrored available Mode 01 PIDs (RPM, ECT, MAP, TPS, Supply Voltage) onto nominal virtual ECU bench.',
    synthesizedScenario,
  };
}
