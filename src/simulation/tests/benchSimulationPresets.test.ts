/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BENCH_COMPONENTS,
  DEFAULT_WIRES,
} from '../../utils/circuitSolver';
import {
  DEFAULT_GAUGE_MONITOR_STATE,
} from '../telemetry/telemetryTypes';
import {
  applyPresetToComponents,
  createCustomBenchPreset,
  deleteCustomBenchPreset,
  duplicateBenchPreset,
  extractComponentStatesMap,
  FACTORY_BENCH_PRESETS,
  getAllBenchPresets,
  parseImportedBenchPresets,
  sanitizeBenchPreset,
  serializeBenchPresetsExport,
  updateCustomBenchPreset,
} from '../../services/benchPresetService';

describe('ECU Bench Simulation Presets Service', () => {
  it('provides 5 verified factory engineering presets with safe defaults', () => {
    assert.equal(FACTORY_BENCH_PRESETS.length, 5);
    for (const preset of FACTORY_BENCH_PRESETS) {
      assert.equal(preset.isFactory, true);
      assert.ok(preset.id.startsWith('preset-factory-'));
      assert.ok(preset.name.length > 5);
      assert.equal(preset.powerSupply.isOutputEnabled, false);
      assert.equal(preset.rpmEmulator.isActive, false);
      assert.ok(Array.isArray(preset.wires) && preset.wires.length > 0);
    }
  });

  it('creates, updates, duplicates, and deletes custom bench simulation presets', () => {
    const { preset, customPresets } = createCustomBenchPreset(
      {
        name: 'Nissan Navara D23 Rail Pressure Test',
        category: 'SENSOR_CALIBRATION',
        description: 'Bosch EDC17C84 at 13.8V with 2-Bar boost calibration',
        selectedBrandKey: 'nissan',
        selectedModelName: 'Navara D23 / NP300 (YS23DDTT EDC17C84)',
        selectedEcuProfileId: 'nissan-bosch-edc17c84',
        powerSupply: {
          voltageSetting: 13.8,
          currentLimit: 5.5,
          isOutputEnabled: true,
          preset: '14.4V_RUNNING',
        },
        rpmEmulator: {
          isActive: true,
          rpm: 1500,
          soundEnabled: true,
          camPhaseOffsetDeg: 5,
          ckpSignalLost: false,
        },
        gaugeMonitor: {
          ...DEFAULT_GAUGE_MONITOR_STATE,
          transportMode: 'LIVE',
          mapCalibrationPreset: 'BAR_2_BOOST',
        },
        multimeter: {
          mode: 'V_DC',
          redProbe: { attachedToPinId: 'ecu-pin-8', attachedLabel: 'MAP_SIG (Pin 8)' },
          blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND' },
          isPowered: true,
          rangeAuto: true,
          holdValue: false,
        },
        wires: DEFAULT_WIRES,
        faults: [
          {
            pinId: 'ecu-pin-8',
            faultType: 'HIGH_RESISTANCE_1K',
            description: 'Corroded MAP signal terminal (450 Ohms)',
            timestamp: 1735689600000,
            customSeriesOhms: 450,
          },
        ],
        components: DEFAULT_BENCH_COMPONENTS,
        simulationSpeed: 1.5,
      },
      []
    );

    assert.equal(preset.isFactory, false);
    assert.equal(preset.name, 'Nissan Navara D23 Rail Pressure Test');
    assert.equal(preset.selectedBrandKey, 'nissan');
    assert.equal(preset.selectedEcuProfileId, 'nissan-bosch-edc17c84');
    assert.equal(preset.powerSupply.voltageSetting, 13.8);
    assert.equal(preset.rpmEmulator.rpm, 1500);
    // Gauge transport is always sanitized to safe STOPPED state in stored presets
    assert.equal(preset.gaugeMonitor.transportMode, 'STOPPED');
    assert.equal(preset.faults.length, 1);
    assert.equal(preset.faults[0].customSeriesOhms, 450);
    assert.equal(customPresets.length, 1);

    // Update custom preset
    const { updated, customPresets: afterUpdate } = updateCustomBenchPreset(
      preset.id,
      {
        name: 'Nissan Navara D23 Updated 14.2V',
        powerSupply: {
          voltageSetting: 14.2,
          currentLimit: 6.0,
          isOutputEnabled: false,
          preset: '14.4V_RUNNING',
        },
      },
      customPresets
    );
    assert.ok(updated);
    assert.equal(updated.name, 'Nissan Navara D23 Updated 14.2V');
    assert.equal(updated.powerSupply.voltageSetting, 14.2);

    // Protect factory presets against overwrite or deletion
    assert.throws(() => {
      updateCustomBenchPreset(FACTORY_BENCH_PRESETS[0].id, { name: 'Hacked' }, afterUpdate);
    }, /Factory presets cannot be overwritten/);
    assert.throws(() => {
      deleteCustomBenchPreset(FACTORY_BENCH_PRESETS[0].id, afterUpdate);
    }, /Factory presets cannot be deleted/);

    // Duplicate factory preset into custom list
    const { preset: clonedFactory, customPresets: afterClone } = duplicateBenchPreset(
      FACTORY_BENCH_PRESETS[1],
      'Custom Hilux Clone',
      afterUpdate
    );
    assert.equal(clonedFactory.isFactory, false);
    assert.equal(clonedFactory.name, 'Custom Hilux Clone');
    assert.equal(clonedFactory.selectedBrandKey, 'toyota');
    assert.equal(afterClone.length, 2);

    // Delete original custom preset
    const afterDelete = deleteCustomBenchPreset(preset.id, afterClone);
    assert.equal(afterDelete.length, 1);
    assert.equal(afterDelete[0].id, clonedFactory.id);

    const allCombined = getAllBenchPresets(afterDelete);
    assert.equal(allCombined.length, FACTORY_BENCH_PRESETS.length + 1);
  });

  it('extracts and restores component states including MAP calibration preset synchronization', () => {
    const modifiedComponents = DEFAULT_BENCH_COMPONENTS.map((comp) => {
      if (comp.id === 'comp-tps') {
        return { ...comp, state: { ...comp.state, anglePercent: 78 } };
      }
      if (comp.id === 'comp-ect') {
        return { ...comp, state: { ...comp.state, temperatureC: 102 } };
      }
      return comp;
    });

    const stateMap = extractComponentStatesMap(modifiedComponents);
    assert.equal(stateMap['comp-tps']?.anglePercent, 78);
    assert.equal(stateMap['comp-ect']?.temperatureC, 102);

    const restored = applyPresetToComponents(DEFAULT_BENCH_COMPONENTS, {
      componentStates: stateMap,
      gaugeMonitor: {
        ...DEFAULT_GAUGE_MONITOR_STATE,
        mapCalibrationPreset: 'BAR_3_BOOST',
      },
    });

    const tps = restored.find((c) => c.id === 'comp-tps');
    const ect = restored.find((c) => c.id === 'comp-ect');
    const map = restored.find((c) => c.id === 'comp-map');
    assert.equal(tps?.state?.anglePercent, 78);
    assert.equal(ect?.state?.temperatureC, 102);
    assert.equal(map?.state?.calibrationPreset, 'BAR_3_BOOST');
  });

  it('exports and imports JSON preset bundles while filtering invalid records and preventing factory ID collisions', () => {
    const { preset } = createCustomBenchPreset(
      {
        name: 'Exportable Isuzu Bench',
        category: 'CRANKING_LOAD',
        description: '10.2V test',
        selectedBrandKey: 'isuzu',
        selectedModelName: 'D-Max (4JJ1-TC 3.0L Transtron SH7058)',
        selectedEcuProfileId: 'isuzu-transtron-4jj1',
        powerSupply: {
          voltageSetting: 10.2,
          currentLimit: 5.0,
          isOutputEnabled: false,
          preset: '10.2V_CRANKING',
        },
        rpmEmulator: { isActive: false, rpm: 300, soundEnabled: true },
        gaugeMonitor: DEFAULT_GAUGE_MONITOR_STATE,
        multimeter: FACTORY_BENCH_PRESETS[0].multimeter,
        wires: DEFAULT_WIRES,
        faults: [],
      },
      []
    );

    const jsonBundle = serializeBenchPresetsExport([preset]);
    const parsedBundle = JSON.parse(jsonBundle);
    // Inject one invalid object and one colliding factory ID to test sanitization
    parsedBundle.presets.push({ invalid: true });
    parsedBundle.presets.push({
      ...FACTORY_BENCH_PRESETS[0],
      name: 'Imported Factory Collision Preset',
    });

    const { imported, customPresets, skippedCount } = parseImportedBenchPresets(
      JSON.stringify(parsedBundle),
      []
    );

    assert.equal(imported.length, 2);
    assert.equal(skippedCount, 1);
    assert.equal(customPresets.length, 2);
    assert.ok(customPresets.every((p) => !p.isFactory));
    assert.ok(customPresets.every((p) => !FACTORY_BENCH_PRESETS.some((f) => f.id === p.id)));
    assert.equal(sanitizeBenchPreset(null), null);
    assert.equal(sanitizeBenchPreset({ name: '   ' }), null);
  });
});
