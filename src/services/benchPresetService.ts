/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  BenchComponent,
  FaultType,
  InjectedFault,
  MultimeterState,
  PowerSupplyState,
  WireConnection,
} from '../types/ecu';
import {
  DEFAULT_BENCH_COMPONENTS,
  DEFAULT_WIRES,
} from '../utils/circuitSolver';
import {
  RpmEmulatorState,
  UNIVERSAL_BRAND_KEY,
} from '../utils/vehicleEcuRegistry';
import {
  DEFAULT_GAUGE_MONITOR_STATE,
  forceSafeStoppedGaugeState,
  GaugeMonitorState,
  sanitizeGaugeMonitorState,
} from '../simulation/telemetry/telemetryTypes';

export type BenchPresetCategory =
  | 'NOMINAL_BASELINE'
  | 'CRANKING_LOAD'
  | 'FAULT_DIAGNOSTIC'
  | 'SENSOR_CALIBRATION'
  | 'CUSTOM';

export interface BenchSimulationPreset {
  id: string;
  name: string;
  category: BenchPresetCategory;
  description: string;
  isFactory: boolean;
  selectedBrandKey: string;
  selectedModelName: string;
  selectedEcuProfileId: string | null;
  powerSupply: PowerSupplyState;
  rpmEmulator: RpmEmulatorState;
  gaugeMonitor: GaugeMonitorState;
  multimeter: MultimeterState;
  wires: WireConnection[];
  faults: InjectedFault[];
  componentStates: Record<string, Record<string, number | boolean | string>>;
  simulationSpeed: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateBenchPresetInput {
  name: string;
  category?: BenchPresetCategory;
  description?: string;
  selectedBrandKey: string;
  selectedModelName: string;
  selectedEcuProfileId: string | null;
  powerSupply: PowerSupplyState;
  rpmEmulator: RpmEmulatorState;
  gaugeMonitor: GaugeMonitorState;
  multimeter: MultimeterState;
  wires: WireConnection[];
  faults: InjectedFault[];
  components?: BenchComponent[];
  componentStates?: Record<string, Record<string, number | boolean | string>>;
  simulationSpeed?: number;
}

export const BENCH_PRESETS_STORAGE_KEY = 'aelp_custom_bench_presets_v1';
export const ACTIVE_BENCH_PRESET_ID_KEY = 'aelp_active_bench_preset_id_v1';

export const BENCH_PRESET_CATEGORY_LABELS: Record<BenchPresetCategory, string> = {
  NOMINAL_BASELINE: 'Nominal Baseline',
  CRANKING_LOAD: 'Cranking & Voltage Drop',
  FAULT_DIAGNOSTIC: 'Fault Injection',
  SENSOR_CALIBRATION: 'Sensor Calibration',
  CUSTOM: 'Custom Configuration',
};

function cloneWires(wires: WireConnection[]): WireConnection[] {
  return wires.map((w) => ({ ...w }));
}

function cloneFaults(faults: InjectedFault[]): InjectedFault[] {
  return faults.map((f) => ({
    pinId: f.pinId,
    faultType: f.faultType as FaultType,
    description: f.description,
    timestamp: Number(f.timestamp) || Date.now(),
    ...(typeof f.customSeriesOhms === 'number' && Number.isFinite(f.customSeriesOhms) && f.customSeriesOhms > 0
      ? { customSeriesOhms: f.customSeriesOhms }
      : {}),
  }));
}

export function extractComponentStatesMap(
  components: BenchComponent[]
): Record<string, Record<string, number | boolean | string>> {
  const out: Record<string, Record<string, number | boolean | string>> = {};
  for (const comp of components) {
    if (comp && comp.id && comp.state) {
      out[comp.id] = { ...comp.state };
    }
  }
  return out;
}

export function applyPresetToComponents(
  baseComponents: BenchComponent[],
  preset: Pick<BenchSimulationPreset, 'componentStates' | 'gaugeMonitor'>
): BenchComponent[] {
  const restoredGauge = forceSafeStoppedGaugeState(preset.gaugeMonitor);
  return baseComponents.map((comp) => {
    const savedState = preset.componentStates?.[comp.id];
    const mergedState = savedState ? { ...comp.state, ...savedState } : { ...comp.state };
    if (comp.id === 'comp-map') {
      return {
        ...comp,
        state: {
          ...mergedState,
          calibrationPreset: restoredGauge.mapCalibrationPreset,
        },
      };
    }
    return {
      ...comp,
      state: mergedState,
    };
  });
}

const DEFAULT_COMPONENT_STATES = extractComponentStatesMap(DEFAULT_BENCH_COMPONENTS);

export const FACTORY_BENCH_PRESETS: readonly BenchSimulationPreset[] = [
  {
    id: 'preset-factory-universal-nominal',
    name: 'Universal 16-Pin Nominal 12.6V Bench',
    category: 'NOMINAL_BASELINE',
    description: 'Standard 16-pin ECU responder baseline at 12.6V battery rail, 850 RPM idle, zero active faults.',
    isFactory: true,
    selectedBrandKey: UNIVERSAL_BRAND_KEY,
    selectedModelName: 'Generic 16-Pin Bench',
    selectedEcuProfileId: null,
    powerSupply: {
      voltageSetting: 12.6,
      currentLimit: 5.0,
      isOutputEnabled: false,
      preset: '12V_BENCH',
    },
    rpmEmulator: {
      isActive: false,
      rpm: 850,
      soundEnabled: true,
      camPhaseOffsetDeg: 0,
      ckpSignalLost: false,
    },
    gaugeMonitor: {
      ...DEFAULT_GAUGE_MONITOR_STATE,
      peakHold: { ...DEFAULT_GAUGE_MONITOR_STATE.peakHold },
    },
    multimeter: {
      mode: 'V_DC',
      redProbe: { attachedToPinId: 'ecu-pin-7', attachedLabel: 'TPS_SIG (Pin 7)' },
      blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND (KL31)' },
      isPowered: true,
      rangeAuto: true,
      holdValue: false,
    },
    wires: cloneWires(DEFAULT_WIRES),
    faults: [],
    componentStates: DEFAULT_COMPONENT_STATES,
    simulationSpeed: 1.0,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'preset-factory-toyota-hilux-1gd',
    name: 'Toyota Hilux 1GD-FTV Denso 13.8V Rail',
    category: 'NOMINAL_BASELINE',
    description: 'Toyota Hilux 1GD-FTV / 2GD-FTV Denso Gen 3/4 bench profile with 3-Bar MAP turbo calibration and +5V VREF probe.',
    isFactory: true,
    selectedBrandKey: 'toyota',
    selectedModelName: 'Hilux (1GD-FTV / 2GD-FTV Denso Gen 3/4)',
    selectedEcuProfileId: 'toyota-denso-175822',
    powerSupply: {
      voltageSetting: 13.8,
      currentLimit: 5.0,
      isOutputEnabled: false,
      preset: '14.4V_RUNNING',
    },
    rpmEmulator: {
      isActive: false,
      rpm: 900,
      soundEnabled: true,
      camPhaseOffsetDeg: 0,
      ckpSignalLost: false,
    },
    gaugeMonitor: {
      ...DEFAULT_GAUGE_MONITOR_STATE,
      mapCalibrationPreset: 'BAR_3_BOOST',
      peakHold: { ...DEFAULT_GAUGE_MONITOR_STATE.peakHold },
    },
    multimeter: {
      mode: 'V_DC',
      redProbe: { attachedToPinId: 'ecu-pin-4', attachedLabel: '5V_VREF (Pin 4)' },
      blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND (KL31)' },
      isPowered: true,
      rangeAuto: true,
      holdValue: false,
    },
    wires: cloneWires(DEFAULT_WIRES),
    faults: [],
    componentStates: {
      ...DEFAULT_COMPONENT_STATES,
      'comp-map': {
        ...(DEFAULT_COMPONENT_STATES['comp-map'] || {}),
        pressureKpa: 135,
        calibrationPreset: 'BAR_3_BOOST',
      },
    },
    simulationSpeed: 1.0,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'preset-factory-isuzu-dmax-cranking',
    name: 'Isuzu D-Max 4JJ1-TC 10.2V Cold Cranking',
    category: 'CRANKING_LOAD',
    description: 'Isuzu D-Max Transtron SH7058 cold cranking voltage sag test (10.2V rail, 280 RPM cranking speed, 20°C coolant).',
    isFactory: true,
    selectedBrandKey: 'isuzu',
    selectedModelName: 'D-Max (4JJ1-TC 3.0L Transtron SH7058)',
    selectedEcuProfileId: 'isuzu-transtron-4jj1',
    powerSupply: {
      voltageSetting: 10.2,
      currentLimit: 6.0,
      isOutputEnabled: false,
      preset: '10.2V_CRANKING',
    },
    rpmEmulator: {
      isActive: false,
      rpm: 280,
      soundEnabled: true,
      camPhaseOffsetDeg: 0,
      ckpSignalLost: false,
    },
    gaugeMonitor: {
      ...DEFAULT_GAUGE_MONITOR_STATE,
      mapCalibrationPreset: 'BAR_2_BOOST',
      peakHold: { ...DEFAULT_GAUGE_MONITOR_STATE.peakHold },
    },
    multimeter: {
      mode: 'V_DC',
      redProbe: { attachedToPinId: 'ecu-pin-3', attachedLabel: 'IGN_SW KL15 (Pin 3)' },
      blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND (KL31)' },
      isPowered: true,
      rangeAuto: true,
      holdValue: false,
    },
    wires: cloneWires(DEFAULT_WIRES),
    faults: [],
    componentStates: {
      ...DEFAULT_COMPONENT_STATES,
      'comp-ect': {
        ...(DEFAULT_COMPONENT_STATES['comp-ect'] || {}),
        temperatureC: 20,
      },
    },
    simulationSpeed: 1.0,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'preset-factory-ford-ranger-can-fault',
    name: 'Ford Ranger SID208 CAN-H Short-to-Ground',
    category: 'FAULT_DIAGNOSTIC',
    description: 'FoMoCo Continental SID208 diagnostic scenario with active CAN-H (Pin 13) short-to-ground fault and DMM probe attached.',
    isFactory: true,
    selectedBrandKey: 'ford',
    selectedModelName: 'Ranger 2.2L / 3.2L (SID208)',
    selectedEcuProfileId: 'ford-fomoco-sid208',
    powerSupply: {
      voltageSetting: 12.6,
      currentLimit: 5.0,
      isOutputEnabled: false,
      preset: '12V_BENCH',
    },
    rpmEmulator: {
      isActive: false,
      rpm: 850,
      soundEnabled: true,
      camPhaseOffsetDeg: 0,
      ckpSignalLost: false,
    },
    gaugeMonitor: {
      ...DEFAULT_GAUGE_MONITOR_STATE,
      peakHold: { ...DEFAULT_GAUGE_MONITOR_STATE.peakHold },
    },
    multimeter: {
      mode: 'V_DC',
      redProbe: { attachedToPinId: 'ecu-pin-13', attachedLabel: 'CAN_H (Pin 13)' },
      blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND (KL31)' },
      isPowered: true,
      rangeAuto: true,
      holdValue: false,
    },
    wires: cloneWires(DEFAULT_WIRES),
    faults: [
      {
        pinId: 'ecu-pin-13',
        faultType: 'SHORT_TO_GND',
        description: 'CAN High (Pin 13) shorted to chassis ground (U0001 Bus Off)',
        timestamp: 1735689600000,
      },
    ],
    componentStates: DEFAULT_COMPONENT_STATES,
    simulationSpeed: 1.0,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
  {
    id: 'preset-factory-mitsubishi-4n15-tps-cal',
    name: 'Mitsubishi Montero 4N15 TPS & Boost Sweep',
    category: 'SENSOR_CALIBRATION',
    description: 'Mitsubishi 4N15 MIVEC Denso bench setup at 1850 RPM part-throttle (65% TPS, 165 kPa boost) for sensor transfer curve verification.',
    isFactory: true,
    selectedBrandKey: 'mitsubishi',
    selectedModelName: 'Montero Sport / Pajero Sport (4N15 2.4L MIVEC)',
    selectedEcuProfileId: 'mitsubishi-denso-diesel',
    powerSupply: {
      voltageSetting: 12.6,
      currentLimit: 5.0,
      isOutputEnabled: false,
      preset: '12V_BENCH',
    },
    rpmEmulator: {
      isActive: false,
      rpm: 1850,
      soundEnabled: true,
      camPhaseOffsetDeg: 0,
      ckpSignalLost: false,
    },
    gaugeMonitor: {
      ...DEFAULT_GAUGE_MONITOR_STATE,
      mapCalibrationPreset: 'BAR_2_BOOST',
      peakHold: { ...DEFAULT_GAUGE_MONITOR_STATE.peakHold },
    },
    multimeter: {
      mode: 'V_DC',
      redProbe: { attachedToPinId: 'ecu-pin-7', attachedLabel: 'TPS_SIG (Pin 7)' },
      blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND (KL31)' },
      isPowered: true,
      rangeAuto: true,
      holdValue: false,
    },
    wires: cloneWires(DEFAULT_WIRES),
    faults: [],
    componentStates: {
      ...DEFAULT_COMPONENT_STATES,
      'comp-tps': {
        ...(DEFAULT_COMPONENT_STATES['comp-tps'] || {}),
        anglePercent: 65,
      },
      'comp-map': {
        ...(DEFAULT_COMPONENT_STATES['comp-map'] || {}),
        pressureKpa: 165,
        calibrationPreset: 'BAR_2_BOOST',
      },
    },
    simulationSpeed: 1.0,
    createdAt: 1735689600000,
    updatedAt: 1735689600000,
  },
];

const presetListeners = new Set<(presets: BenchSimulationPreset[]) => void>();

function notifyPresetListeners(presets: BenchSimulationPreset[]): void {
  presetListeners.forEach((listener) => {
    try {
      listener(presets);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function isValidCategory(cat: unknown): cat is BenchPresetCategory {
  return (
    cat === 'NOMINAL_BASELINE' ||
    cat === 'CRANKING_LOAD' ||
    cat === 'FAULT_DIAGNOSTIC' ||
    cat === 'SENSOR_CALIBRATION' ||
    cat === 'CUSTOM'
  );
}

export function sanitizeBenchPreset(raw: unknown): BenchSimulationPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return null;

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim()
      : `preset-custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const category: BenchPresetCategory = isValidCategory(obj.category)
    ? obj.category
    : 'CUSTOM';

  const description =
    typeof obj.description === 'string' ? obj.description.trim() : '';

  const selectedBrandKey =
    typeof obj.selectedBrandKey === 'string' && obj.selectedBrandKey.trim()
      ? obj.selectedBrandKey.trim()
      : UNIVERSAL_BRAND_KEY;

  const selectedModelName =
    typeof obj.selectedModelName === 'string' && obj.selectedModelName.trim()
      ? obj.selectedModelName.trim()
      : 'Generic 16-Pin Bench';

  const selectedEcuProfileId =
    typeof obj.selectedEcuProfileId === 'string' && obj.selectedEcuProfileId.trim()
      ? obj.selectedEcuProfileId.trim()
      : null;

  const rawPsu = (obj.powerSupply || {}) as Partial<PowerSupplyState>;
  const voltageSetting = Math.max(
    0,
    Math.min(32, Number.isFinite(Number(rawPsu.voltageSetting)) ? Number(rawPsu.voltageSetting) : 12.6)
  );
  const currentLimit = Math.max(
    0.1,
    Math.min(20, Number.isFinite(Number(rawPsu.currentLimit)) ? Number(rawPsu.currentLimit) : 5.0)
  );
  const psuPreset =
    rawPsu.preset === '12V_BENCH' ||
    rawPsu.preset === '14.4V_RUNNING' ||
    rawPsu.preset === '10.2V_CRANKING' ||
    rawPsu.preset === '5V_LOGIC' ||
    rawPsu.preset === 'CUSTOM'
      ? rawPsu.preset
      : '12V_BENCH';

  const powerSupply: PowerSupplyState = {
    voltageSetting: Number(voltageSetting.toFixed(2)),
    currentLimit: Number(currentLimit.toFixed(2)),
    // Always restore presets with PSU output safely OFF or respect explicit safe setting
    isOutputEnabled: Boolean(rawPsu.isOutputEnabled),
    preset: psuPreset,
  };

  const rawRpm = (obj.rpmEmulator || {}) as Partial<RpmEmulatorState>;
  const rpmEmulator: RpmEmulatorState = {
    isActive: false,
    rpm: Math.max(0, Math.min(9000, Number(rawRpm.rpm) || 850)),
    soundEnabled: rawRpm.soundEnabled !== false,
    camPhaseOffsetDeg: Number(rawRpm.camPhaseOffsetDeg) || 0,
    ckpSignalLost: Boolean(rawRpm.ckpSignalLost),
  };

  const gaugeMonitor = forceSafeStoppedGaugeState(
    sanitizeGaugeMonitorState(obj.gaugeMonitor as GaugeMonitorState | undefined)
  );

  const rawDmm = (obj.multimeter || {}) as Partial<MultimeterState>;
  const dmmMode =
    rawDmm.mode === 'V_DC' ||
    rawDmm.mode === 'V_AC' ||
    rawDmm.mode === 'RESISTANCE' ||
    rawDmm.mode === 'CONTINUITY' ||
    rawDmm.mode === 'DIODE' ||
    rawDmm.mode === 'FREQUENCY'
      ? rawDmm.mode
      : 'V_DC';

  const multimeter: MultimeterState = {
    mode: dmmMode,
    redProbe:
      rawDmm.redProbe && typeof rawDmm.redProbe.attachedToPinId === 'string'
        ? {
            attachedToPinId: rawDmm.redProbe.attachedToPinId,
            attachedLabel: String(rawDmm.redProbe.attachedLabel || rawDmm.redProbe.attachedToPinId),
          }
        : { attachedToPinId: 'ecu-pin-7', attachedLabel: 'TPS_SIG (Pin 7)' },
    blackProbe:
      rawDmm.blackProbe && typeof rawDmm.blackProbe.attachedToPinId === 'string'
        ? {
            attachedToPinId: rawDmm.blackProbe.attachedToPinId,
            attachedLabel: String(rawDmm.blackProbe.attachedLabel || rawDmm.blackProbe.attachedToPinId),
          }
        : { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND (KL31)' },
    isPowered: rawDmm.isPowered !== false,
    rangeAuto: rawDmm.rangeAuto !== false,
    holdValue: Boolean(rawDmm.holdValue),
  };

  const wires = Array.isArray(obj.wires) && obj.wires.length > 0
    ? cloneWires(obj.wires as WireConnection[])
    : cloneWires(DEFAULT_WIRES);

  const faults = Array.isArray(obj.faults)
    ? cloneFaults(obj.faults as InjectedFault[])
    : [];

  const componentStates: Record<string, Record<string, number | boolean | string>> = {};
  if (obj.componentStates && typeof obj.componentStates === 'object') {
    for (const [compId, stateObj] of Object.entries(
      obj.componentStates as Record<string, unknown>
    )) {
      if (stateObj && typeof stateObj === 'object') {
        const cleanState: Record<string, number | boolean | string> = {};
        for (const [k, v] of Object.entries(stateObj as Record<string, unknown>)) {
          if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
            cleanState[k] = v;
          }
        }
        componentStates[compId] = cleanState;
      }
    }
  } else {
    Object.assign(componentStates, DEFAULT_COMPONENT_STATES);
  }

  const simulationSpeed = Number.isFinite(Number(obj.simulationSpeed))
    ? Math.max(0.25, Math.min(4.0, Number(obj.simulationSpeed)))
    : 1.0;

  const now = Date.now();
  const createdAt = Number.isFinite(Number(obj.createdAt)) ? Number(obj.createdAt) : now;
  const updatedAt = Number.isFinite(Number(obj.updatedAt)) ? Number(obj.updatedAt) : createdAt;

  return {
    id,
    name,
    category,
    description,
    isFactory: false,
    selectedBrandKey,
    selectedModelName,
    selectedEcuProfileId,
    powerSupply,
    rpmEmulator,
    gaugeMonitor,
    multimeter,
    wires,
    faults,
    componentStates,
    simulationSpeed,
    createdAt,
    updatedAt,
  };
}

export function loadCustomBenchPresets(): BenchSimulationPreset[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(BENCH_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: BenchSimulationPreset[] = [];
    for (const item of parsed) {
      const clean = sanitizeBenchPreset(item);
      if (clean && !FACTORY_BENCH_PRESETS.some((f) => f.id === clean.id)) {
        out.push(clean);
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function saveCustomBenchPresets(presets: BenchSimulationPreset[]): void {
  const customOnly = presets
    .filter((p) => !p.isFactory && !FACTORY_BENCH_PRESETS.some((f) => f.id === p.id))
    .map((p) => ({ ...p, isFactory: false }));

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(BENCH_PRESETS_STORAGE_KEY, JSON.stringify(customOnly));
    } catch {
      // Ignore quota errors
    }
  }
  notifyPresetListeners(getAllBenchPresets(customOnly));
}

export function getAllBenchPresets(
  customPresets: BenchSimulationPreset[] = loadCustomBenchPresets()
): BenchSimulationPreset[] {
  const cleanCustom = customPresets.filter(
    (p) => !p.isFactory && !FACTORY_BENCH_PRESETS.some((f) => f.id === p.id)
  );
  return [...FACTORY_BENCH_PRESETS, ...cleanCustom];
}

export function createCustomBenchPreset(
  input: CreateBenchPresetInput,
  existingCustomPresets: BenchSimulationPreset[] = loadCustomBenchPresets()
): { preset: BenchSimulationPreset; customPresets: BenchSimulationPreset[] } {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Preset name is required.');
  }

  const now = Date.now();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `preset-custom-${crypto.randomUUID().slice(0, 8)}`
      : `preset-custom-${now}-${Math.random().toString(36).slice(2, 7)}`;

  const componentStates = input.componentStates
    ? { ...input.componentStates }
    : input.components
      ? extractComponentStatesMap(input.components)
      : { ...DEFAULT_COMPONENT_STATES };

  const newPreset = sanitizeBenchPreset({
    id,
    name: trimmedName,
    category: input.category ?? 'CUSTOM',
    description: input.description ?? '',
    selectedBrandKey: input.selectedBrandKey,
    selectedModelName: input.selectedModelName,
    selectedEcuProfileId: input.selectedEcuProfileId,
    powerSupply: input.powerSupply,
    rpmEmulator: input.rpmEmulator,
    gaugeMonitor: input.gaugeMonitor,
    multimeter: input.multimeter,
    wires: input.wires,
    faults: input.faults,
    componentStates,
    simulationSpeed: input.simulationSpeed ?? 1.0,
    createdAt: now,
    updatedAt: now,
  });

  if (!newPreset) {
    throw new Error('Invalid bench preset configuration.');
  }

  const nextCustom = [newPreset, ...existingCustomPresets.filter((p) => p.id !== newPreset.id)];
  saveCustomBenchPresets(nextCustom);
  return { preset: newPreset, customPresets: nextCustom };
}

export function updateCustomBenchPreset(
  presetId: string,
  updates: Partial<CreateBenchPresetInput>,
  existingCustomPresets: BenchSimulationPreset[] = loadCustomBenchPresets()
): { updated: BenchSimulationPreset | null; customPresets: BenchSimulationPreset[] } {
  if (FACTORY_BENCH_PRESETS.some((f) => f.id === presetId)) {
    throw new Error('Factory presets cannot be overwritten directly. Duplicate as a custom preset first.');
  }

  const target = existingCustomPresets.find((p) => p.id === presetId);
  if (!target) {
    return { updated: null, customPresets: existingCustomPresets };
  }

  const nextComponentStates = updates.componentStates
    ? { ...updates.componentStates }
    : updates.components
      ? extractComponentStatesMap(updates.components)
      : target.componentStates;

  const merged = sanitizeBenchPreset({
    ...target,
    ...updates,
    id: target.id,
    name: updates.name !== undefined ? updates.name.trim() || target.name : target.name,
    componentStates: nextComponentStates,
    createdAt: target.createdAt,
    updatedAt: Date.now(),
  });

  if (!merged) {
    return { updated: null, customPresets: existingCustomPresets };
  }

  const nextCustom = existingCustomPresets.map((p) => (p.id === presetId ? merged : p));
  saveCustomBenchPresets(nextCustom);
  return { updated: merged, customPresets: nextCustom };
}

export function deleteCustomBenchPreset(
  presetId: string,
  existingCustomPresets: BenchSimulationPreset[] = loadCustomBenchPresets()
): BenchSimulationPreset[] {
  if (FACTORY_BENCH_PRESETS.some((f) => f.id === presetId)) {
    throw new Error('Factory presets cannot be deleted.');
  }
  const nextCustom = existingCustomPresets.filter((p) => p.id !== presetId);
  saveCustomBenchPresets(nextCustom);
  return nextCustom;
}

export function duplicateBenchPreset(
  source: BenchSimulationPreset,
  customName?: string,
  existingCustomPresets: BenchSimulationPreset[] = loadCustomBenchPresets()
): { preset: BenchSimulationPreset; customPresets: BenchSimulationPreset[] } {
  const copyName = (customName || `${source.name} (Copy)`).trim();
  return createCustomBenchPreset(
    {
      name: copyName,
      category: source.category === 'CUSTOM' ? 'CUSTOM' : source.category,
      description: source.description,
      selectedBrandKey: source.selectedBrandKey,
      selectedModelName: source.selectedModelName,
      selectedEcuProfileId: source.selectedEcuProfileId,
      powerSupply: source.powerSupply,
      rpmEmulator: source.rpmEmulator,
      gaugeMonitor: source.gaugeMonitor,
      multimeter: source.multimeter,
      wires: source.wires,
      faults: source.faults,
      componentStates: source.componentStates,
      simulationSpeed: source.simulationSpeed,
    },
    existingCustomPresets
  );
}

export function serializeBenchPresetsExport(presets: BenchSimulationPreset[]): string {
  return JSON.stringify(
    {
      schema: 'autoelectric-lab-pro/bench-presets/v1',
      exportedAt: new Date().toISOString(),
      presetCount: presets.length,
      presets: presets.map((p) => ({ ...p, isFactory: false })),
    },
    null,
    2
  );
}

export function parseImportedBenchPresets(
  jsonString: string,
  existingCustomPresets: BenchSimulationPreset[] = loadCustomBenchPresets()
): {
  imported: BenchSimulationPreset[];
  customPresets: BenchSimulationPreset[];
  skippedCount: number;
} {
  const parsed = JSON.parse(jsonString) as unknown;
  let candidateList: unknown[] = [];

  if (Array.isArray(parsed)) {
    candidateList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.presets)) {
      candidateList = obj.presets;
    } else if (obj.preset && typeof obj.preset === 'object') {
      candidateList = [obj.preset];
    } else if (typeof obj.name === 'string') {
      candidateList = [obj];
    }
  }

  const imported: BenchSimulationPreset[] = [];
  let skippedCount = 0;

  for (const item of candidateList) {
    const sanitized = sanitizeBenchPreset(item);
    if (!sanitized) {
      skippedCount += 1;
      continue;
    }
    // Ensure imported preset never collides with factory preset IDs
    const safeId = FACTORY_BENCH_PRESETS.some((f) => f.id === sanitized.id)
      ? `preset-custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      : sanitized.id;
    imported.push({
      ...sanitized,
      id: safeId,
      isFactory: false,
    });
  }

  const mergedMap = new Map<string, BenchSimulationPreset>();
  for (const existing of existingCustomPresets) {
    mergedMap.set(existing.id, existing);
  }
  for (const imp of imported) {
    mergedMap.set(imp.id, imp);
  }

  const nextCustom = Array.from(mergedMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  saveCustomBenchPresets(nextCustom);

  return {
    imported,
    customPresets: nextCustom,
    skippedCount,
  };
}

export function loadActiveBenchPresetId(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return FACTORY_BENCH_PRESETS[0].id;
  }
  try {
    return window.localStorage.getItem(ACTIVE_BENCH_PRESET_ID_KEY) || FACTORY_BENCH_PRESETS[0].id;
  } catch {
    return FACTORY_BENCH_PRESETS[0].id;
  }
}

export function saveActiveBenchPresetId(presetId: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (presetId) {
      window.localStorage.setItem(ACTIVE_BENCH_PRESET_ID_KEY, presetId);
    } else {
      window.localStorage.removeItem(ACTIVE_BENCH_PRESET_ID_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function subscribeBenchPresets(
  listener: (presets: BenchSimulationPreset[]) => void
): () => void {
  presetListeners.add(listener);
  return () => {
    presetListeners.delete(listener);
  };
}
