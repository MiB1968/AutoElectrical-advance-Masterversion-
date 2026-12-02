/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export type TriggerSlope = 'RISING' | 'FALLING';
export type ScopeTriggerMode = 'Auto' | 'Normal' | 'Single';
export type ScopeProbeScale = '1x' | '10x' | 'CLAMP_100MV_A';
export type ScopeMathChannel = 'OFF' | 'DIFF_CH1_CH2' | 'SUM_CH1_CH2';

export interface EdgeTriggerSearchResult {
  locked: boolean;
  triggerTimeSec: number;
  crossingValueV: number;
}

export interface DualCursorMeasurementResult {
  t1Ms: number;
  t2Ms: number;
  deltaMs: number;
  freqHz: number;
  v1: number;
  v2: number;
  deltaV: number;
  slopeVPerMs: number | null;
}

export interface FftSpectrumBin {
  freqHz: number;
  magnitudeV: number;
  magnitudeDb: number;
}

export interface FftSpectrumResult {
  bins: FftSpectrumBin[];
  fundamentalFreqHz: number;
  fundamentalMagV: number;
  thdEstimatePct: number;
}

export interface CycleMetricsSummary {
  vMin: number;
  vMax: number;
  vpp: number;
  trueRmsV: number;
  dcMeanV: number;
  positiveDutyPct: number | null;
  pulseWidthMs: number | null;
  riseTimeMs: number | null;
}

/**
 * Deterministic sub-sample edge trigger detector with configurable hysteresis.
 * Anchors oscilloscope horizontal sweep onto stable rising/falling crossings.
 */
export function findEdgeTriggerTimeSec(params: {
  sampleAtSec: (tSec: number) => number;
  searchStartSec: number;
  searchSpanSec: number;
  triggerLevelV: number;
  slope: TriggerSlope;
  hysteresisV?: number;
  steps?: number;
}): EdgeTriggerSearchResult {
  const {
    sampleAtSec,
    searchStartSec,
    searchSpanSec,
    triggerLevelV,
    slope,
    hysteresisV = 0.12,
    steps = 160,
  } = params;

  const totalSteps = Math.max(24, Math.min(512, steps));
  const dt = searchSpanSec / totalSteps;
  if (!Number.isFinite(dt) || dt <= 0) {
    return { locked: false, triggerTimeSec: searchStartSec, crossingValueV: triggerLevelV };
  }

  let armed = false;
  let prevT = searchStartSec;
  let prevV = sampleAtSec(prevT);

  if (slope === 'RISING' && prevV <= triggerLevelV - hysteresisV) {
    armed = true;
  } else if (slope === 'FALLING' && prevV >= triggerLevelV + hysteresisV) {
    armed = true;
  }

  for (let i = 1; i <= totalSteps; i++) {
    const t = searchStartSec + i * dt;
    const v = sampleAtSec(t);

    if (!armed) {
      if (slope === 'RISING' && v <= triggerLevelV - hysteresisV) armed = true;
      else if (slope === 'FALLING' && v >= triggerLevelV + hysteresisV) armed = true;
    } else {
      const crossedRising = slope === 'RISING' && prevV < triggerLevelV && v >= triggerLevelV;
      const crossedFalling = slope === 'FALLING' && prevV > triggerLevelV && v <= triggerLevelV;
      if (crossedRising || crossedFalling) {
        const dv = v - prevV;
        const frac = Math.abs(dv) > 1e-9 ? (triggerLevelV - prevV) / dv : 0;
        const clampedFrac = Math.max(0, Math.min(1, frac));
        return {
          locked: true,
          triggerTimeSec: prevT + clampedFrac * dt,
          crossingValueV: triggerLevelV,
        };
      }
    }

    prevT = t;
    prevV = v;
  }

  return { locked: false, triggerTimeSec: searchStartSec, crossingValueV: prevV };
}

/**
 * Evaluates C1 / C2 cursor positions (ratios in [0, 1]) against captured samples
 * to produce exact Δt, 1/Δt frequency, ΔV, and slew rate dV/dt.
 */
export function computeDualCursorMetrics(params: {
  samples: number[];
  windowStartMs: number;
  windowSpanMs: number;
  cursor1Ratio: number;
  cursor2Ratio: number;
  probeScaleFactor?: number;
}): DualCursorMeasurementResult {
  const {
    samples,
    windowStartMs,
    windowSpanMs,
    cursor1Ratio,
    cursor2Ratio,
    probeScaleFactor = 1,
  } = params;

  const r1 = Math.max(0, Math.min(1, cursor1Ratio));
  const r2 = Math.max(0, Math.min(1, cursor2Ratio));
  const t1Ms = windowStartMs + r1 * windowSpanMs;
  const t2Ms = windowStartMs + r2 * windowSpanMs;
  const deltaMs = t2Ms - t1Ms;
  const freqHz = Math.abs(deltaMs) > 1e-6 ? 1000 / Math.abs(deltaMs) : 0;

  const sampleAtRatio = (ratio: number): number => {
    if (samples.length === 0) return 0;
    const fIdx = ratio * (samples.length - 1);
    const lo = Math.floor(fIdx);
    const hi = Math.min(samples.length - 1, lo + 1);
    const frac = fIdx - lo;
    const raw = samples[lo] * (1 - frac) + samples[hi] * frac;
    return raw * probeScaleFactor;
  };

  const v1 = sampleAtRatio(r1);
  const v2 = sampleAtRatio(r2);
  const deltaV = v2 - v1;
  const slopeVPerMs = Math.abs(deltaMs) > 1e-6 ? deltaV / deltaMs : null;

  return {
    t1Ms: Number(t1Ms.toFixed(3)),
    t2Ms: Number(t2Ms.toFixed(3)),
    deltaMs: Number(deltaMs.toFixed(3)),
    freqHz: Number(freqHz.toFixed(2)),
    v1: Number(v1.toFixed(3)),
    v2: Number(v2.toFixed(3)),
    deltaV: Number(deltaV.toFixed(3)),
    slopeVPerMs: slopeVPerMs !== null ? Number(slopeVPerMs.toFixed(3)) : null,
  };
}

/**
 * Pure iterative Radix-2 Cooley-Tukey FFT with Hann windowing and DC-removal
 * for real-time automotive vibration, alternator ripple, and PWM harmonic spectrum analysis.
 */
export function computeFftMagnitudeSpectrum(
  samples: number[],
  sampleRateHz: number
): FftSpectrumResult {
  const rawN = samples.length;
  if (rawN < 8 || !Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    return { bins: [], fundamentalFreqHz: 0, fundamentalMagV: 0, thdEstimatePct: 0 };
  }

  // Largest power of 2 <= rawN (capped to 512 for fast interactive 60fps UI)
  let N = 8;
  while (N * 2 <= rawN && N < 512) {
    N *= 2;
  }

  let mean = 0;
  for (let i = 0; i < N; i++) mean += samples[i];
  mean /= N;

  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const hannCompensation = 2.0; // Coherent gain compensation of Hann window * 2 single-sided
  for (let i = 0; i < N; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
    re[i] = (samples[i] - mean) * w;
  }

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
    }
  }

  // Butterfly stages
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const idx1 = i + k;
        const idx2 = idx1 + half;
        const uRe = re[idx1];
        const uIm = im[idx1];
        const vRe = re[idx2] * wRe - im[idx2] * wIm;
        const vIm = re[idx2] * wIm + im[idx2] * wRe;
        re[idx1] = uRe + vRe;
        im[idx1] = uIm + vIm;
        re[idx2] = uRe - vRe;
        im[idx2] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }

  const halfN = N >> 1;
  const bins: FftSpectrumBin[] = [];
  let fundamentalIdx = 1;
  let fundamentalMagV = 0;
  let totalHarmonicPower = 0;

  for (let k = 1; k < halfN; k++) {
    const mag = (Math.hypot(re[k], im[k]) / N) * hannCompensation * 2;
    const freqHz = (k * sampleRateHz) / N;
    const magnitudeDb = 20 * Math.log10(Math.max(1e-6, mag));
    bins.push({
      freqHz: Number(freqHz.toFixed(2)),
      magnitudeV: Number(mag.toFixed(4)),
      magnitudeDb: Number(magnitudeDb.toFixed(2)),
    });
    if (mag > fundamentalMagV) {
      fundamentalMagV = mag;
      fundamentalIdx = k;
    }
    totalHarmonicPower += mag * mag;
  }

  const fundamentalFreqHz = Number(((fundamentalIdx * sampleRateHz) / N).toFixed(2));
  const harmonicPowerOnly = Math.max(0, totalHarmonicPower - fundamentalMagV * fundamentalMagV);
  const thdEstimatePct =
    fundamentalMagV > 1e-4
      ? Number(((Math.sqrt(harmonicPowerOnly) / fundamentalMagV) * 100).toFixed(1))
      : 0;

  return {
    bins,
    fundamentalFreqHz,
    fundamentalMagV: Number(fundamentalMagV.toFixed(4)),
    thdEstimatePct,
  };
}

/**
 * Computes true-RMS, DC average, duty cycle %, pulse width, and 10%-90% rise time
 * across a waveform capture buffer.
 */
export function computeCycleMetrics(
  samples: number[],
  sampleDtMs: number
): CycleMetricsSummary {
  if (samples.length === 0) {
    return {
      vMin: 0,
      vMax: 0,
      vpp: 0,
      trueRmsV: 0,
      dcMeanV: 0,
      positiveDutyPct: null,
      pulseWidthMs: null,
      riseTimeMs: null,
    };
  }

  let vMin = Infinity;
  let vMax = -Infinity;
  let sum = 0;
  let sumSq = 0;
  for (const s of samples) {
    if (s < vMin) vMin = s;
    if (s > vMax) vMax = s;
    sum += s;
    sumSq += s * s;
  }

  const n = samples.length;
  const vpp = vMax - vMin;
  const dcMeanV = sum / n;
  const trueRmsV = Math.sqrt(sumSq / n);

  if (vpp < 0.25) {
    return {
      vMin,
      vMax,
      vpp,
      trueRmsV: Number(trueRmsV.toFixed(3)),
      dcMeanV: Number(dcMeanV.toFixed(3)),
      positiveDutyPct: null,
      pulseWidthMs: null,
      riseTimeMs: null,
    };
  }

  const midThresh = vMin + vpp * 0.5;
  const highCount = samples.filter((v) => v >= midThresh).length;
  const positiveDutyPct = Number(((highCount / n) * 100).toFixed(1));

  const interpolateCrossMs = (idx: number, threshold: number, vPrev: number, vCurr: number): number => {
    const dv = vCurr - vPrev;
    const frac = Math.abs(dv) > 1e-9 ? Math.max(0, Math.min(1, (threshold - vPrev) / dv)) : 0;
    return (idx - 1 + frac) * sampleDtMs;
  };

  // Measure first full positive pulse width & 10%->90% rise time with linear threshold interpolation
  let firstRiseStartMs: number | null = null;
  let firstRiseEndMs: number | null = null;
  let pulseEnterMs: number | null = null;
  let pulseWidthMs: number | null = null;

  const v10 = vMin + vpp * 0.1;
  const v90 = vMin + vpp * 0.9;

  for (let i = 1; i < n; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];

    if (firstRiseStartMs === null && prev < v10 && curr >= v10) {
      firstRiseStartMs = interpolateCrossMs(i, v10, prev, curr);
    }
    if (firstRiseStartMs !== null && firstRiseEndMs === null && prev < v90 && curr >= v90) {
      firstRiseEndMs = interpolateCrossMs(i, v90, prev, curr);
    }
    if (pulseEnterMs === null && prev < midThresh && curr >= midThresh) {
      pulseEnterMs = interpolateCrossMs(i, midThresh, prev, curr);
    } else if (pulseEnterMs !== null && prev >= midThresh && curr < midThresh) {
      const pulseExitMs = interpolateCrossMs(i, midThresh, prev, curr);
      pulseWidthMs = Number(Math.max(0, pulseExitMs - pulseEnterMs).toFixed(3));
      if (firstRiseEndMs !== null) break;
    }
  }

  const riseTimeMs =
    firstRiseStartMs !== null && firstRiseEndMs !== null && firstRiseEndMs >= firstRiseStartMs
      ? Number((firstRiseEndMs - firstRiseStartMs).toFixed(3))
      : null;

  return {
    vMin: Number(vMin.toFixed(3)),
    vMax: Number(vMax.toFixed(3)),
    vpp: Number(vpp.toFixed(3)),
    trueRmsV: Number(trueRmsV.toFixed(3)),
    dcMeanV: Number(dcMeanV.toFixed(3)),
    positiveDutyPct,
    pulseWidthMs,
    riseTimeMs,
  };
}

export function resolveProbeScaleFactor(scale: ScopeProbeScale): number {
  switch (scale) {
    case '10x':
      return 10.0;
    case 'CLAMP_100MV_A':
      return 10.0; // 100 mV / 1 A -> 1 V = 10 A
    case '1x':
    default:
      return 1.0;
  }
}

export function resolveProbeUnitLabel(scale: ScopeProbeScale): string {
  return scale === 'CLAMP_100MV_A' ? 'A' : 'V';
}
