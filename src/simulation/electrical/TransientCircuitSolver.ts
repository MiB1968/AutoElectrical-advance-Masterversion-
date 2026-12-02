/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { MatrixSolver } from '../engine/MatrixSolver';

export interface TransientResistorElement {
  id: string;
  nodeA: string;
  nodeB: string;
  resistanceOhms: number;
}

export interface TransientVoltageSourceElement {
  id: string;
  nodePos: string;
  nodeNeg: string;
  voltageAtTime: (timeSec: number) => number;
  seriesResistanceOhms?: number;
}

export interface TransientCapacitorElement {
  id: string;
  nodeA: string;
  nodeB: string;
  capacitanceFarads: number;
  initialVoltageV?: number;
}

export interface TransientInductorElement {
  id: string;
  nodeA: string;
  nodeB: string;
  inductanceHenries: number;
  windingResistanceOhms?: number;
  initialCurrentAmps?: number;
}

export interface TransientLowSideSwitchElement {
  id: string;
  drainNode: string;
  sourceNode: string;
  isOnAtTime: (timeSec: number) => boolean;
  rOnOhms?: number;
  rOffOhms?: number;
  /** Optional TVS / Zener avalanche clamp across Drain-to-Source (e.g. 65V injector MOSFET clamp) */
  avalancheClampVolts?: number;
  clampDynamicOhms?: number;
}

export interface TransientStepFrame {
  timeSec: number;
  nodeVoltages: Record<string, number>;
  inductorCurrents: Record<string, number>;
  capacitorVoltages: Record<string, number>;
}

export interface TransientSimulationConfig {
  dtSec: number;
  totalTimeSec: number;
  resistors?: TransientResistorElement[];
  voltageSources?: TransientVoltageSourceElement[];
  capacitors?: TransientCapacitorElement[];
  inductors?: TransientInductorElement[];
  switches?: TransientLowSideSwitchElement[];
}

/**
 * SPICE-Grade Backward-Euler Transient MNA Solver.
 * Solves time-domain differential RL/RC automotive networks including inductive flyback spikes
 * and MOSFET avalanche clamping directly from companion conductance & history current stamps.
 */
export class TransientCircuitSolver {
  public static simulate(config: TransientSimulationConfig): TransientStepFrame[] {
    const dt = Math.max(1e-8, config.dtSec);
    const totalSteps = Math.max(1, Math.min(20_000, Math.round(config.totalTimeSec / dt)));

    const resistors = config.resistors ?? [];
    const voltageSources = config.voltageSources ?? [];
    const capacitors = config.capacitors ?? [];
    const inductors = config.inductors ?? [];
    const switches = config.switches ?? [];

    // Register unique node indices (0 reserved strictly for ground aliases)
    const nodeMap = new Map<string, number>([
      ['0', 0],
      ['gnd', 0],
      ['chassis-gnd', 0],
    ]);
    let nextIdx = 1;
    const ensureNode = (rawName: string): number => {
      const clean = rawName.trim().toLowerCase();
      const existing = nodeMap.get(clean);
      if (existing !== undefined) return existing;
      const idx = nextIdx++;
      nodeMap.set(clean, idx);
      return idx;
    };

    for (const r of resistors) {
      ensureNode(r.nodeA);
      ensureNode(r.nodeB);
    }
    for (const v of voltageSources) {
      ensureNode(v.nodePos);
      ensureNode(v.nodeNeg);
    }
    for (const c of capacitors) {
      ensureNode(c.nodeA);
      ensureNode(c.nodeB);
    }
    for (const l of inductors) {
      ensureNode(l.nodeA);
      ensureNode(l.nodeB);
    }
    for (const s of switches) {
      ensureNode(s.drainNode);
      ensureNode(s.sourceNode);
    }

    const numNodes = nextIdx - 1;
    const numVSources = voltageSources.length;
    const totalUnknowns = numNodes + numVSources;
    if (totalUnknowns === 0) return [];

    // Companion state histories
    const vCapPrev = new Map<string, number>();
    for (const c of capacitors) vCapPrev.set(c.id, c.initialVoltageV ?? 0);

    const iIndPrev = new Map<string, number>();
    for (const l of inductors) iIndPrev.set(l.id, l.initialCurrentAmps ?? 0);

    const frames: TransientStepFrame[] = [];
    const stampConductance = (A: number[][], idxA: number, idxB: number, g: number) => {
      if (idxA !== 0) {
        A[idxA - 1][idxA - 1] += g;
        if (idxB !== 0) A[idxA - 1][idxB - 1] -= g;
      }
      if (idxB !== 0) {
        A[idxB - 1][idxB - 1] += g;
        if (idxA !== 0) A[idxB - 1][idxA - 1] -= g;
      }
    };
    const stampCurrentSource = (b: number[], idxFrom: number, idxTo: number, iAmps: number) => {
      if (idxFrom !== 0) b[idxFrom - 1] -= iAmps;
      if (idxTo !== 0) b[idxTo - 1] += iAmps;
    };

    for (let step = 0; step <= totalSteps; step++) {
      const t = step * dt;

      // Track iterative piecewise-linear avalanche clamp states per switch (converges in <= 4 passes)
      const clampActive = new Map<string, boolean>();
      let solvedX: number[] = new Array(totalUnknowns).fill(0);

      for (let nrPass = 0; nrPass < 8; nrPass++) {
        const A: number[][] = Array.from({ length: totalUnknowns }, () =>
          new Array(totalUnknowns).fill(0)
        );
        const b: number[] = new Array(totalUnknowns).fill(0);

        for (let i = 0; i < numNodes; i++) {
          A[i][i] += 1e-11;
        }

        for (const r of resistors) {
          const safeR =
            Number.isFinite(r.resistanceOhms) && r.resistanceOhms > 0 ? r.resistanceOhms : 1e9;
          stampConductance(
            A,
            ensureNode(r.nodeA),
            ensureNode(r.nodeB),
            1.0 / Math.max(1e-6, safeR)
          );
        }

        // Capacitors: Backward Euler Geq = C / dt, Ieq = Geq * v_prev (from B -> A)
        for (const cap of capacitors) {
          const gEq = cap.capacitanceFarads / dt;
          const vPrev = vCapPrev.get(cap.id) ?? 0;
          const nA = ensureNode(cap.nodeA);
          const nB = ensureNode(cap.nodeB);
          stampConductance(A, nA, nB, gEq);
          stampCurrentSource(b, nB, nA, gEq * vPrev);
        }

        // Inductors: Backward Euler Geq = dt / (L + R_winding * dt), Ieq flows B -> A
        for (const ind of inductors) {
          const rWind = Math.max(0, ind.windingResistanceOhms ?? 0);
          const gEq = dt / Math.max(1e-12, ind.inductanceHenries + rWind * dt);
          const iPrev = iIndPrev.get(ind.id) ?? 0;
          const scaleFactor = ind.inductanceHenries / Math.max(1e-12, ind.inductanceHenries + rWind * dt);
          const nA = ensureNode(ind.nodeA);
          const nB = ensureNode(ind.nodeB);
          stampConductance(A, nA, nB, gEq);
          stampCurrentSource(b, nA, nB, iPrev * scaleFactor);
        }

        // Low-side switches & optional active Zener/TVS avalanche clamps
        for (const sw of switches) {
          const isOn = sw.isOnAtTime(t);
          const rSw = isOn ? Math.max(1e-3, sw.rOnOhms ?? 0.05) : Math.max(1e3, sw.rOffOhms ?? 1e8);
          const dIdx = ensureNode(sw.drainNode);
          const sIdx = ensureNode(sw.sourceNode);
          stampConductance(A, dIdx, sIdx, 1.0 / rSw);

          if (!isOn && clampActive.get(sw.id) && sw.avalancheClampVolts !== undefined) {
            const gClamp = 1.0 / Math.max(0.05, sw.clampDynamicOhms ?? 0.25);
            stampConductance(A, dIdx, sIdx, gClamp);
            stampCurrentSource(b, sIdx, dIdx, gClamp * sw.avalancheClampVolts);
          }
        }

        // Independent voltage sources
        for (let vIdx = 0; vIdx < numVSources; vIdx++) {
          const vs = voltageSources[vIdx];
          const row = numNodes + vIdx;
          const pIdx = ensureNode(vs.nodePos);
          const nIdx = ensureNode(vs.nodeNeg);
          if (pIdx !== 0) {
            A[pIdx - 1][row] += 1;
            A[row][pIdx - 1] += 1;
          }
          if (nIdx !== 0) {
            A[nIdx - 1][row] -= 1;
            A[row][nIdx - 1] -= 1;
          }
          const rSer = vs.seriesResistanceOhms ?? 0.01;
          if (rSer > 0) A[row][row] = -rSer;
          b[row] = vs.voltageAtTime(t);
        }

        const diag = MatrixSolver.solveWithDiagnostics(A, b);
        solvedX = diag.solution;

        let clampChanged = false;
        for (const sw of switches) {
          if (sw.avalancheClampVolts === undefined || sw.isOnAtTime(t)) {
            if (clampActive.get(sw.id)) {
              clampActive.set(sw.id, false);
              clampChanged = true;
            }
            continue;
          }
          const dIdx = ensureNode(sw.drainNode);
          const sIdx = ensureNode(sw.sourceNode);
          const vD = dIdx === 0 ? 0 : (solvedX[dIdx - 1] ?? 0);
          const vS = sIdx === 0 ? 0 : (solvedX[sIdx - 1] ?? 0);
          const shouldClamp = vD - vS > sw.avalancheClampVolts;
          if (Boolean(clampActive.get(sw.id)) !== shouldClamp) {
            clampActive.set(sw.id, shouldClamp);
            clampChanged = true;
          }
        }

        if (!clampChanged) break;
      }

      const nodeVoltages: Record<string, number> = { 'chassis-gnd': 0 };
      for (const [name, idx] of nodeMap.entries()) {
        nodeVoltages[name] = idx === 0 ? 0 : (solvedX[idx - 1] ?? 0);
      }

      // Advance reactive states for t + dt
      const capStateOut: Record<string, number> = {};
      for (const cap of capacitors) {
        const nA = ensureNode(cap.nodeA);
        const nB = ensureNode(cap.nodeB);
        const vA = nA === 0 ? 0 : (solvedX[nA - 1] ?? 0);
        const vB = nB === 0 ? 0 : (solvedX[nB - 1] ?? 0);
        const vNow = vA - vB;
        vCapPrev.set(cap.id, vNow);
        capStateOut[cap.id] = vNow;
      }

      const indStateOut: Record<string, number> = {};
      for (const ind of inductors) {
        const nA = ensureNode(ind.nodeA);
        const nB = ensureNode(ind.nodeB);
        const vA = nA === 0 ? 0 : (solvedX[nA - 1] ?? 0);
        const vB = nB === 0 ? 0 : (solvedX[nB - 1] ?? 0);
        const vNow = vA - vB;
        const rWind = Math.max(0, ind.windingResistanceOhms ?? 0);
        const gEq = dt / Math.max(1e-12, ind.inductanceHenries + rWind * dt);
        const scaleFactor = ind.inductanceHenries / Math.max(1e-12, ind.inductanceHenries + rWind * dt);
        const iNow = (iIndPrev.get(ind.id) ?? 0) * scaleFactor + gEq * vNow;
        iIndPrev.set(ind.id, iNow);
        indStateOut[ind.id] = iNow;
      }

      frames.push({
        timeSec: t,
        nodeVoltages,
        inductorCurrents: indStateOut,
        capacitorVoltages: capStateOut,
      });
    }

    return frames;
  }
}
