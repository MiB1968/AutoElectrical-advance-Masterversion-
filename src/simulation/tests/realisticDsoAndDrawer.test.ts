/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getAllOscilloscopeWaveforms } from '../../services/oscilloscopeWaveformKnowledgeService';
import { synthesizeOemWaveform } from '../signals/OemWaveformSynthesizer';
import { parseScopeAndDrawerVoiceCommand } from '../../services/ai/oscilloscopeVoiceControlService';
import {
  findEdgeTriggerTimeSec,
  computeDualCursorMetrics,
  computeFftMagnitudeSpectrum,
  computeCycleMetrics,
} from '../signals/oscilloscopeDspEngine';
import { TransientCircuitSolver } from '../electrical/TransientCircuitSolver';

console.log('=== Realistic DSO-4000, OEM Reference Drawer & Sliding AI Voice Control Tests ===');

const allRecords = getAllOscilloscopeWaveforms();
assert.ok(allRecords.length >= 118, `Expected at least 118 OEM waveform guides, got ${allRecords.length}`);

// 1. Test deterministic synthesis across representative OEM signal families
const familiesToVerify = [
  'INJECTOR_FUEL',
  'CKP_CRANKSHAFT',
  'CAN_LIN_NETWORK',
  'IGNITION_PRIMARY_SECONDARY',
  'CHARGING_STARTING_RIPPLE',
  'O2_LAMBDA_AFR',
  'ABS_WHEEL_SPEED',
] as const;

for (const family of familiesToVerify) {
  const rec = allRecords.find((r) => r.signalFamily === family);
  assert.ok(rec, `Missing OEM guide for family ${family}`);

  const synth = synthesizeOemWaveform({
    signalFamily: rec.signalFamily,
    rpm: 1500,
    timebaseScale: 1.0,
    sampleCount: 360,
  });
  assert.equal(synth.goodCh1.length, 360, `${family} goodCh1 length mismatch`);
  assert.equal(synth.faultyCh1.length, 360, `${family} faultyCh1 length mismatch`);
  assert.ok(Number.isFinite(synth.metricsGood.vMax), `${family} metricsGood.vMax must be finite`);
  assert.ok(Number.isFinite(synth.metricsFaulty.vMax), `${family} metricsFaulty.vMax must be finite`);
  assert.ok(synth.vMaxDisplay > synth.vMinDisplay, `${family} vMaxDisplay must exceed vMinDisplay`);

  if (family === 'INJECTOR_FUEL') {
    assert.ok(
      synth.metricsGood.vMax >= 55,
      `Injector known-good inductive kick must be >= 55V, got ${synth.metricsGood.vMax}`
    );
    assert.ok(
      synth.metricsFaulty.vMax < 25,
      `Injector faulty coil must suppress inductive spike (<25V), got ${synth.metricsFaulty.vMax}`
    );
  }
  if (family === 'CAN_LIN_NETWORK') {
    assert.ok(synth.goodCh2 && synth.goodCh2.length === 360, 'CAN bus must synthesize dual differential CH1/CH2 traces');
  }
}
console.log('PASS: Deterministic OEM waveform synthesizer verified across 7 automotive signal families');

// 2. Test voice & text command parser for scope + drawer control (EN & Taglish)
const baseScopeState = { voltDiv: 1.0, timeDiv: 1.0, rpm: 850, isRunning: true };

const cmdVolt = parseScopeAndDrawerVoiceCommand('Adjust voltage to 5V per division', baseScopeState);
assert.equal(cmdVolt.type, 'SET_VOLT_DIV');
if (cmdVolt.type === 'SET_VOLT_DIV') {
  assert.equal(cmdVolt.voltDiv, 5.0);
}

const cmdTimeFast = parseScopeAndDrawerVoiceCommand('Speed up the oscilloscope sweep', baseScopeState);
assert.equal(cmdTimeFast.type, 'SET_TIME_DIV');
if (cmdTimeFast.type === 'SET_TIME_DIV') {
  assert.ok(cmdTimeFast.timeDiv >= 1.5);
}

const cmdTimeTaglish = parseScopeAndDrawerVoiceCommand('Bagalan ang scope timebase', baseScopeState);
assert.equal(cmdTimeTaglish.type, 'SET_TIME_DIV');
if (cmdTimeTaglish.type === 'SET_TIME_DIV') {
  assert.ok(cmdTimeTaglish.timeDiv <= 0.75);
}

const cmdRpm = parseScopeAndDrawerVoiceCommand('Set RPM to 2500', baseScopeState);
assert.equal(cmdRpm.type, 'SET_RPM');
if (cmdRpm.type === 'SET_RPM') {
  assert.equal(cmdRpm.rpm, 2500);
}

const cmdCompareFaulty = parseScopeAndDrawerVoiceCommand('Show faulty waveform', baseScopeState);
assert.equal(cmdCompareFaulty.type, 'SET_COMPARE_MODE');
if (cmdCompareFaulty.type === 'SET_COMPARE_MODE') {
  assert.equal(cmdCompareFaulty.mode, 'FAULTY');
}

const cmdCompareOverlay = parseScopeAndDrawerVoiceCommand('Overlay compare known good vs faulty', baseScopeState);
assert.equal(cmdCompareOverlay.type, 'SET_COMPARE_MODE');
if (cmdCompareOverlay.type === 'SET_COMPARE_MODE') {
  assert.equal(cmdCompareOverlay.mode, 'OVERLAY');
}

const cmdHold = parseScopeAndDrawerVoiceCommand('Freeze the scope on hold', baseScopeState);
assert.equal(cmdHold.type, 'TOGGLE_RUN');
if (cmdHold.type === 'TOGGLE_RUN') {
  assert.equal(cmdHold.running, false);
}

const cmdPhosphor = parseScopeAndDrawerVoiceCommand('Turn off phosphor glow', baseScopeState);
assert.equal(cmdPhosphor.type, 'TOGGLE_PHOSPHOR');
if (cmdPhosphor.type === 'TOGGLE_PHOSPHOR') {
  assert.equal(cmdPhosphor.enabled, false);
}

const cmdLoadDtc = parseScopeAndDrawerVoiceCommand('Load waveform for P0335', baseScopeState);
assert.equal(cmdLoadDtc.type, 'LOAD_OEM_WAVEFORM');
if (cmdLoadDtc.type === 'LOAD_OEM_WAVEFORM') {
  assert.ok(cmdLoadDtc.record.id && cmdLoadDtc.record.title, 'Expected P0335 to resolve an OEM guide');
}

const cmdQaFallback = parseScopeAndDrawerVoiceCommand('Why is there no inductive kickback on a shorted injector?', baseScopeState);
assert.equal(cmdQaFallback.type, 'NONE', 'Diagnostic Q&A should route to Local LLM orchestrator');

console.log('PASS: Voice & text scope/drawer command parser verified (EN + Taglish + DTC lookup + LLM Q&A fallback)');

// 3. Structural UI & Hardware Authenticity Guards
const repoRoot = process.cwd();
const oscilloscopeSrc = fs.readFileSync(path.join(repoRoot, 'src/components/Oscilloscope.tsx'), 'utf8');
const drawerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OemOscilloscopeReferenceDrawer.tsx'), 'utf8');
const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');

assert.ok(oscilloscopeSrc.includes('dso-alloy-top-rail'), 'Oscilloscope must include brushed-aluminum top rail');
assert.ok(oscilloscopeSrc.includes('dso-alloy-frame'), 'Oscilloscope digital readouts must use flat alloy frames');
assert.ok(oscilloscopeSrc.includes('dso-led-green') && oscilloscopeSrc.includes('dso-led-red'), 'Oscilloscope readouts must use green/red instrument LED numerals');
assert.ok(oscilloscopeSrc.includes('ctx.lineWidth = 1.15'), 'Oscilloscope must render fine-beam 1.15px core traces');
assert.ok(oscilloscopeSrc.includes('SIMULATED'), 'Oscilloscope must retain honest SIMULATED labeling');
assert.ok(oscilloscopeSrc.includes('OemOscilloscopeReferenceDrawer'), 'Oscilloscope must mount OEM Reference Drawer');

assert.ok(drawerSrc.includes('SIMULATED REFERENCE'), 'OEM Reference Drawer must display honest SIMULATED REFERENCE badge');
assert.ok(drawerSrc.includes('isAiDrawerOpen'), 'OEM Reference Drawer must include bottom sliding Hands-Free AI drawer');
assert.ok(drawerSrc.includes('runUnifiedAiOrchestrator'), 'Sliding AI drawer must bridge to Local LLM Unified AI Orchestrator');
assert.ok(drawerSrc.includes('sendGeminiChat'), 'Sliding AI drawer must integrate Live Cloud AI alongside Offline AI & Local LLM');
assert.ok(
  drawerSrc.includes('AUTO_ALL') && drawerSrc.includes('OFFLINE_LLM') && drawerSrc.includes('LIVE_AI'),
  'Sliding AI popup drawer must expose unified Offline AI + Local LLM + Live AI modes in one drawer'
);
assert.ok(drawerSrc.includes('parseScopeAndDrawerVoiceCommand'), 'Sliding AI drawer must execute live voice/text scope controls');
assert.ok(
  drawerSrc.includes('microphoneManager.claimRecognitionSession') &&
    drawerSrc.includes('microphoneManager.releaseRecognitionSession'),
  'OEM Reference Drawer must coordinate microphone ownership via centralized microphoneManager'
);
assert.ok(drawerSrc.includes("ev.key === 'Escape'"), 'OEM Reference Drawer must close cleanly on Escape key');
assert.ok(!drawerSrc.includes('filteredRecords.slice(0, 40)'), 'OEM Reference Drawer must not truncate the 118-waveform library at 40 items');

const apiAppSrc = fs.readFileSync(path.join(repoRoot, 'src/server/createApiApp.ts'), 'utf8');
assert.ok(
  apiAppSrc.includes('https://huggingface.co') && apiAppSrc.includes('https://cdn-lfs.hf.co'),
  'Server CSP connect-src must allow HuggingFace CDN origins for on-device Local WebGPU LLM weights'
);

assert.ok(cssSrc.includes('.dso-alloy-top-rail') && cssSrc.includes('.dso-alloy-frame') && cssSrc.includes('.dso-led-green') && cssSrc.includes('.dso-led-red'), 'index.css must define flat alloy frame and instrument LED classes');

console.log('PASS: Hardware authenticity, fine-beam rendering, flat alloy framing, and sliding AI drawer guards verified');

// 4. Phase 2 PicoScope DSP Engine Tests (Trigger, Dual Cursors, FFT, True-RMS Cycle Metrics)
const trigFreqHz = 200; // Period = 5 ms
const risingTrig = findEdgeTriggerTimeSec({
  sampleAtSec: (t) => 6 + 6 * Math.sin(2 * Math.PI * trigFreqHz * t),
  searchStartSec: 0,
  searchSpanSec: 0.01,
  triggerLevelV: 6.0,
  slope: 'RISING',
  steps: 240,
});
assert.ok(risingTrig.locked, 'Expected RISING trigger to lock onto 200 Hz sine wave');
assert.ok(
  Math.abs(risingTrig.crossingValueV - 6.0) < 0.25,
  `Expected crossing near 6.0V, got ${risingTrig.crossingValueV}`
);

const fallingTrig = findEdgeTriggerTimeSec({
  sampleAtSec: (t) => 6 + 6 * Math.sin(2 * Math.PI * trigFreqHz * t),
  searchStartSec: 0.001,
  searchSpanSec: 0.01,
  triggerLevelV: 6.0,
  slope: 'FALLING',
  steps: 240,
});
assert.ok(fallingTrig.locked, 'Expected FALLING trigger to lock onto 200 Hz sine wave');
assert.ok(
  Math.abs(fallingTrig.triggerTimeSec - 0.0025) < 0.00025,
  `Expected falling zero-crossing near 2.5 ms, got ${(fallingTrig.triggerTimeSec * 1000).toFixed(3)} ms`
);

// Dual cursors + Radix-2 FFT on 250 Hz sine wave (128 samples @ 4 kHz)
const N_FFT = 128;
const fsHz = 4000;
const fftSamples: number[] = [];
for (let i = 0; i < N_FFT; i++) {
  const tSec = i / fsHz;
  fftSamples.push(4.0 * Math.sin(2 * Math.PI * 250 * tSec));
}
const fftResult = computeFftMagnitudeSpectrum(fftSamples, fsHz);
assert.ok(
  Math.abs(fftResult.fundamentalFreqHz - 250) <= 35,
  `Expected FFT fundamental peak near 250 Hz, got ${fftResult.fundamentalFreqHz} Hz`
);
assert.ok(fftResult.fundamentalMagV > 1.5, `Expected strong fundamental magnitude, got ${fftResult.fundamentalMagV}`);

const cursorMetrics = computeDualCursorMetrics({
  samples: fftSamples,
  windowStartMs: 0,
  windowSpanMs: (N_FFT / fsHz) * 1000,
  cursor1Ratio: 0.25,
  cursor2Ratio: 0.5,
  probeScaleFactor: 10,
});
assert.ok(Math.abs(cursorMetrics.deltaMs - 8.0) < 0.05, `Expected 8.0 ms cursor delta, got ${cursorMetrics.deltaMs}`);
assert.ok(Math.abs(cursorMetrics.freqHz - 125) < 1.5, `Expected 125 Hz reciprocal cursor freq, got ${cursorMetrics.freqHz}`);

const sqSamples: number[] = [];
for (let i = 0; i < 100; i++) {
  sqSamples.push(i < 40 ? 12 : 0);
}
const cycleMetrics = computeCycleMetrics(sqSamples, 0.1);
assert.ok(Math.abs((cycleMetrics.positiveDutyPct ?? 0) - 40) <= 2, `Expected ~40% duty, got ${cycleMetrics.positiveDutyPct}`);
assert.ok(Math.abs(cycleMetrics.dcMeanV - 4.8) < 0.2, `Expected ~4.8V DC mean, got ${cycleMetrics.dcMeanV}`);

console.log('PASS: PicoScope DSP engine (rising/falling edge trigger, C1/C2 cursors, Radix-2 FFT, True-RMS duty) verified');

// 5. Phase 2 Backward-Euler Transient MNA Physics Benchmarks
// 5a. Analytical RC Step Response: Vc(t) = 12 * (1 - exp(-t / (R*C))), R = 100 Ohm, C = 10 uF => tau = 1 ms
const rcFrames = TransientCircuitSolver.simulate({
  dtSec: 20e-6,
  totalTimeSec: 0.002,
  voltageSources: [{ id: 'Vbat', nodePos: 'vin', nodeNeg: 'gnd', voltageAtTime: () => 12.0, seriesResistanceOhms: 0.01 }],
  resistors: [{ id: 'R1', nodeA: 'vin', nodeB: 'vcap', resistanceOhms: 100 }],
  capacitors: [{ id: 'C1', nodeA: 'vcap', nodeB: 'gnd', capacitanceFarads: 10e-6, initialVoltageV: 0 }],
});
const rcAtTau = rcFrames.find((f) => Math.abs(f.timeSec - 0.001) < 25e-6);
assert.ok(rcAtTau, 'Expected transient frame at 1 tau (1 ms)');
const analyticalVcAtTau = 12 * (1 - Math.exp(-1));
const simVcAtTau = rcAtTau!.capacitorVoltages['C1'];
const rcRelErr = Math.abs(simVcAtTau - analyticalVcAtTau) / analyticalVcAtTau;
assert.ok(
  rcRelErr < 0.015,
  `Expected RC Backward-Euler charge within 1.5% of ${analyticalVcAtTau.toFixed(3)}V at 1ms, got ${simVcAtTau.toFixed(3)}V`
);

// 5b. Saturated Injector RL Flyback + 65V MOSFET Avalanche Clamp Transient
const injFrames = TransientCircuitSolver.simulate({
  dtSec: 20e-6,
  totalTimeSec: 0.005,
  voltageSources: [{ id: 'Vbat', nodePos: 'bplus', nodeNeg: 'gnd', voltageAtTime: () => 13.8, seriesResistanceOhms: 0.05 }],
  resistors: [{ id: 'Rcoil', nodeA: 'bplus', nodeB: 'coil_mid', resistanceOhms: 12 }],
  inductors: [{ id: 'L_inj', nodeA: 'coil_mid', nodeB: 'inj_drv', inductanceHenries: 0.008, windingResistanceOhms: 0.2 }],
  switches: [
    {
      id: 'Q_inj',
      drainNode: 'inj_drv',
      sourceNode: 'gnd',
      isOnAtTime: (t) => t >= 0.0005 && t < 0.003,
      rOnOhms: 0.08,
      rOffOhms: 1e6,
      avalancheClampVolts: 65,
      clampDynamicOhms: 2.0,
    },
  ],
});
const peakFlybackV = Math.max(...injFrames.map((f) => f.nodeVoltages['inj_drv'] ?? 0));
assert.ok(
  peakFlybackV >= 55 && peakFlybackV <= 75,
  `Expected inductive flyback spike clamped near 65V (55-75V), got ${peakFlybackV.toFixed(2)}V`
);

console.log(`PASS: Backward-Euler Transient MNA verified (RC err=${(rcRelErr * 100).toFixed(2)}%, injector clamp peak=${peakFlybackV.toFixed(1)}V)`);
console.log('=== ALL REALISTIC DSO & OEM DRAWER TESTS PASSED ===');
