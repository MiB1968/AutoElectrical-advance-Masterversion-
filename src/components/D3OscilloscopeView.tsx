/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  Pause,
  Play,
  Zap,
  GitCompare,
  ArrowLeftRight,
  Sliders,
  Download,
  Sparkles,
} from 'lucide-react';
import { EcuPin, InjectedFault } from '../types/ecu';
import { SignalGenerator } from '../simulation/signals/SignalGenerator';
import { RackCornerScrews, RotaryEncoderDial } from './HardwareControls';
import { OscilloscopeZoomControls } from './OscilloscopeZoomControls';
import {
  DEFAULT_SCOPE_ZOOM,
  ScopeDragInteractionMode,
  ScopeZoomViewport,
  formatScopeTimeAxisTick,
  formatScopeTimeUnit,
  getVisibleTimeWindowMs,
  getVisibleVoltageDomain,
  isScopeZoomed,
  panScopeViewport,
  stepScopeZoomX,
  stepScopeZoomY,
  zoomToSelectionRange,
} from '../utils/oscilloscopeZoomUtils';

interface D3OscilloscopeViewProps {
  pins: EcuPin[];
  selectedPinId: string | null;
  onSelectPin: (pinId: string) => void;
  nodeVoltages: Record<string, number>;
  faults: InjectedFault[];
  isPowerOn: boolean;
  hasCanFault: boolean;
  hasInjectorFault: boolean;
  isInjectorFiring: boolean;
  rpm: number;
  simulationSpeed: number;
  camPhaseOffsetDeg?: number;
  ckpSignalLost?: boolean;
}

export const D3OscilloscopeView: React.FC<D3OscilloscopeViewProps> = ({
  pins,
  selectedPinId,
  onSelectPin,
  nodeVoltages,
  faults,
  isPowerOn,
  hasCanFault,
  hasInjectorFault,
  isInjectorFiring,
  rpm,
  simulationSpeed,
  camPhaseOffsetDeg = 0,
  ckpSignalLost = false,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [isRunning, setIsRunning] = useState(true);
  const [timebaseMs, setTimebaseMs] = useState<number>(40);
  const [voltDiv, setVoltDiv] = useState<number>(1.0);
  const [simTimeSec, setSimTimeSec] = useState<number>(0);
  const [ch2PinId, setCh2PinId] = useState<string | null>('ecu-pin-11'); // Default companion CH2 (e.g. IGN / CMP)
  const [signalMode, setSignalMode] = useState<'SINGLE' | 'DUAL' | 'CKP_CMP' | 'INJ_PWM' | 'CAN_BUS'>('DUAL');
  const [zoomViewport, setZoomViewport] = useState<ScopeZoomViewport>(DEFAULT_SCOPE_ZOOM);
  const [interactionMode, setInteractionMode] = useState<ScopeDragInteractionMode>('ZOOM_BOX');
  const [dragSelection, setDragSelection] = useState<{ startRatio: number; currentRatio: number } | null>(null);
  const [hoverRatioX, setHoverRatioX] = useState<number | null>(null);
  const pointerDragRef = useRef<{
    active: boolean;
    pointerId: number;
    mode: ScopeDragInteractionMode;
    startClientX: number;
    startClientY: number;
    startRatioX: number;
    startViewport: ScopeZoomViewport;
  } | null>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 600,
    height: 260,
  });

  const PLOT_MARGIN = { top: 15, right: 25, bottom: 25, left: 45 };

  const visibleWindow = useMemo(
    () => getVisibleTimeWindowMs(timebaseMs, zoomViewport, 8),
    [timebaseMs, zoomViewport]
  );

  useEffect(() => {
    setZoomViewport(DEFAULT_SCOPE_ZOOM);
  }, [signalMode]);

  const ch1Pin = useMemo(() => {
    return (
      pins.find((p) => p.id === selectedPinId) ||
      pins.find((p) => p.id === 'ecu-pin-10') ||
      pins[0]
    );
  }, [pins, selectedPinId]);

  const ch2Pin = useMemo(() => {
    if (!ch2PinId) return null;
    return pins.find((p) => p.id === ch2PinId) || null;
  }, [pins, ch2PinId]);

  const ch1Fault = useMemo(() => (ch1Pin ? faults.find((f) => f.pinId === ch1Pin.id) : undefined), [faults, ch1Pin]);
  const ch2Fault = useMemo(() => (ch2Pin ? faults.find((f) => f.pinId === ch2Pin.id) : undefined), [faults, ch2Pin]);

  const ch1MnaVoltage = ch1Pin ? nodeVoltages[ch1Pin.id] ?? 0 : 0;
  const ch2MnaVoltage = ch2Pin ? nodeVoltages[ch2Pin.id] ?? 0 : 0;
  const isEcuAwake = useMemo(() => {
    if (!isPowerOn) return false;
    const kl30V = nodeVoltages['ecu-pin-3'] ?? 12.6;
    const kl15V = nodeVoltages['ecu-pin-4'] ?? 12.6;
    const kl31V = nodeVoltages['ecu-pin-1'] ?? 0;
    const kl31_2V = nodeVoltages['ecu-pin-2'] ?? 0;
    return kl30V - kl31V >= 6.5 && kl15V - kl31_2V >= 6.5;
  }, [isPowerOn, nodeVoltages]);

  // Throttled timebase advance when running
  useEffect(() => {
    if (!isRunning || !isPowerOn) return;
    let rafId = 0;
    let lastTick = performance.now();

    const step = (now: number) => {
      if (!document.hidden && now - lastTick >= 40) {
        const dtSec = Math.min(0.1, (now - lastTick) / 1000);
        lastTick = now;
        setSimTimeSec((prev) => prev + dtSec * Math.max(0.2, simulationSpeed) * 0.35);
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning, isPowerOn, simulationSpeed]);

  // Generate high-resolution waveform sample data for the active zoomed window
  const waveformData = useMemo(() => {
    if (!ch1Pin) return { samples: [], stats: { vMin: 0, vMax: 5, vpp: 5, freqHz: 0 } };

    const winStartMs = visibleWindow.startMs;
    const winSpanMs = visibleWindow.spanMs;
    const tWindowStartSec = simTimeSec + winStartMs / 1000;
    const sampleCount = 220;

    if (signalMode === 'CKP_CMP') {
      const samples = [];
      for (let i = 0; i < sampleCount; i++) {
        const relMs = (i / (sampleCount - 1)) * winSpanMs;
        const tMs = winStartMs + relMs;
        const tSec = simTimeSec + tMs / 1000;
        const ckpV = SignalGenerator.getCrankshaftVrSignal(tSec, rpm, ckpSignalLost);
        const cmpV = SignalGenerator.getCamshaftHallSignal(tSec, rpm, camPhaseOffsetDeg);
        samples.push({ timeMs: tMs, ch1: ckpV, ch2: cmpV, diff: ckpV - cmpV });
      }
      return {
        samples,
        stats: {
          vMin: -15,
          vMax: 18,
          vpp: 33,
          freqHz: (rpm / 60) * 30,
        },
      };
    }

    if (signalMode === 'INJ_PWM') {
      const samples = [];
      const injV = nodeVoltages['ecu-pin-10'] ?? 12.6;
      const canPulse = isEcuAwake && isInjectorFiring && !hasInjectorFault && !ckpSignalLost;
      const bucketDtMs = winSpanMs / Math.max(1, sampleCount - 1);
      for (let i = 0; i < sampleCount; i++) {
        const relMs = (i / (sampleCount - 1)) * winSpanMs;
        const tMs = winStartMs + relMs;
        let selectedV = injV;
        if (canPulse) {
          let maxDist = -1;
          for (let sub = 0; sub < 8; sub++) {
            const subMs = tMs + ((sub - 3.5) / 8) * bucketDtMs;
            const candidateV = SignalGenerator.getInjectorWaveform(simTimeSec + subMs / 1000, false, injV, rpm);
            const dist = Math.abs(candidateV - injV);
            if (dist > maxDist) {
              maxDist = dist;
              selectedV = candidateV;
            }
          }
        }
        samples.push({ timeMs: tMs, ch1: selectedV, ch2: canPulse && selectedV <= 1.0 ? 5 : 0, diff: selectedV });
      }
      return {
        samples,
        stats: {
          vMin: canPulse ? 0 : Math.max(0, injV - 0.5),
          vMax: canPulse ? 65 : Math.max(5, injV + 1),
          vpp: canPulse ? 65 : 0,
          freqHz: canPulse ? Math.max(4, rpm / 60) : 0,
        },
      };
    }

    if (signalMode === 'CAN_BUS') {
      const samples = [];
      const busBroken = !isEcuAwake || hasCanFault;
      for (let i = 0; i < sampleCount; i++) {
        const relMs = (i / (sampleCount - 1)) * winSpanMs;
        const tMs = winStartMs + relMs;
        const tSec = simTimeSec + tMs / 1000;
        const sig = SignalGenerator.getCanBusSignals(tSec, busBroken);
        samples.push({ timeMs: tMs, ch1: sig.canHigh, ch2: sig.canLow, diff: sig.canHigh - sig.canLow });
      }
      return {
        samples,
        stats: {
          vMin: 0,
          vMax: 5,
          vpp: busBroken ? 0.0 : 2.0,
          freqHz: busBroken ? 0 : 500000,
        },
      };
    }

    if (signalMode === 'DUAL' && ch2Pin) {
      const dual = SignalGenerator.sampleDualPinWaveformSeries({
        ch1PinId: ch1Pin.id,
        ch1PinLabel: ch1Pin.label,
        ch1MnaVoltage,
        ch1FaultType: ch1Fault?.faultType ?? 'NONE',
        ch2PinId: ch2Pin.id,
        ch2PinLabel: ch2Pin.label,
        ch2MnaVoltage,
        ch2FaultType: ch2Fault?.faultType ?? 'NONE',
        isPowerOn,
        isEcuAwake,
        ckpSignalLost,
        hasCanFault,
        hasInjectorFault,
        isInjectorFiring,
        rpm,
        tStartSec: tWindowStartSec,
        windowMs: winSpanMs,
        sampleCount: 180,
      });
      return {
        samples: dual.samples.map((s) => ({
          ...s,
          timeMs: winStartMs + s.timeMs,
        })),
        stats: {
          vMin: Math.min(dual.ch1Stats.vMin, dual.ch2Stats.vMin),
          vMax: Math.max(dual.ch1Stats.vMax, dual.ch2Stats.vMax),
          vpp: Math.max(dual.ch1Stats.vpp, dual.ch2Stats.vpp),
          freqHz: dual.ch1Stats.freqHz,
        },
      };
    }

    // Single pin mode
    const single = SignalGenerator.samplePinWaveformSeries({
      pinId: ch1Pin.id,
      pinLabel: ch1Pin.label,
      mnaNodeVoltage: ch1MnaVoltage,
      faultType: ch1Fault?.faultType ?? 'NONE',
      isPowerOn,
      isEcuAwake,
      ckpSignalLost,
      hasCanFault,
      hasInjectorFault,
      isInjectorFiring,
      rpm,
      tStartSec: tWindowStartSec,
      windowMs: winSpanMs,
      sampleCount: 180,
    });
    return {
      samples: single.samples.map((s) => ({
        timeMs: winStartMs + s.timeMs,
        ch1: s.voltage,
        ch2: 0,
        diff: s.voltage,
      })),
      stats: {
        vMin: single.vMin,
        vMax: single.vMax,
        vpp: single.vpp,
        freqHz: single.freqHz,
      },
    };
  }, [
    ch1Pin,
    ch2Pin,
    signalMode,
    visibleWindow.startMs,
    visibleWindow.spanMs,
    simTimeSec,
    rpm,
    ckpSignalLost,
    camPhaseOffsetDeg,
    isInjectorFiring,
    nodeVoltages,
    hasCanFault,
    hasInjectorFault,
    isPowerOn,
    isEcuAwake,
    ch1MnaVoltage,
    ch2MnaVoltage,
    ch1Fault?.faultType,
    ch2Fault?.faultType,
  ]);

  // Overview trace for the zoom capture minimap when horizontally zoomed
  const overviewTrace = useMemo(() => {
    if (!isPowerOn || !ch1Pin || zoomViewport.zoomX <= 1.001) return undefined;
    const count = 64;
    const raw: number[] = [];
    for (let i = 0; i < count; i++) {
      const tMs = (i / (count - 1)) * timebaseMs;
      const tSec = simTimeSec + tMs / 1000;
      if (signalMode === 'CKP_CMP') {
        raw.push(SignalGenerator.getCrankshaftVrSignal(tSec, rpm, ckpSignalLost));
      } else if (signalMode === 'INJ_PWM') {
        const injV = nodeVoltages['ecu-pin-10'] ?? 12.6;
        const canPulse = isEcuAwake && isInjectorFiring && !hasInjectorFault && !ckpSignalLost;
        raw.push(canPulse ? SignalGenerator.getInjectorWaveform(tSec, false, injV, rpm) : injV);
      } else if (signalMode === 'CAN_BUS') {
        raw.push(SignalGenerator.getCanBusSignals(tSec, !isEcuAwake || hasCanFault).canHigh);
      } else {
        raw.push(ch1MnaVoltage);
      }
    }
    if (signalMode === 'DUAL' || signalMode === 'SINGLE') {
      const preview = SignalGenerator.samplePinWaveformSeries({
        pinId: ch1Pin.id,
        pinLabel: ch1Pin.label,
        mnaNodeVoltage: ch1MnaVoltage,
        faultType: ch1Fault?.faultType ?? 'NONE',
        isPowerOn,
        isEcuAwake,
        ckpSignalLost,
        hasCanFault,
        hasInjectorFault,
        isInjectorFiring,
        rpm,
        tStartSec: simTimeSec,
        windowMs: timebaseMs,
        sampleCount: count,
      });
      const span = preview.vMax - preview.vMin;
      return span < 1e-3
        ? preview.samples.map(() => 0.5)
        : preview.samples.map((s) => (s.voltage - preview.vMin) / span);
    }
    let vMin = Infinity;
    let vMax = -Infinity;
    for (const v of raw) {
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    const span = vMax - vMin;
    return span < 1e-3 ? raw.map(() => 0.5) : raw.map((v) => (v - vMin) / span);
  }, [
    isPowerOn,
    ch1Pin,
    zoomViewport.zoomX,
    timebaseMs,
    simTimeSec,
    signalMode,
    rpm,
    ckpSignalLost,
    nodeVoltages,
    isEcuAwake,
    isInjectorFiring,
    hasInjectorFault,
    hasCanFault,
    ch1MnaVoltage,
    ch1Fault?.faultType,
  ]);

  // Nearest sample under hover crosshair for precision transient coordinate readout
  const hoveredSample = useMemo(() => {
    if (hoverRatioX === null || waveformData.samples.length === 0) return null;
    const idx = Math.min(
      waveformData.samples.length - 1,
      Math.max(0, Math.round(hoverRatioX * (waveformData.samples.length - 1)))
    );
    return waveformData.samples[idx] ?? null;
  }, [hoverRatioX, waveformData.samples]);

  // Wheel zoom listener on the SVG container
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      const innerW = Math.max(1, rect.width - PLOT_MARGIN.left - PLOT_MARGIN.right);
      const innerH = Math.max(1, rect.height - PLOT_MARGIN.top - PLOT_MARGIN.bottom);
      const anchorX = Math.min(1, Math.max(0, (e.clientX - rect.left - PLOT_MARGIN.left) / innerW));
      const anchorY = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top - PLOT_MARGIN.top) / innerH));
      const dir = e.deltaY < 0 ? 'in' : 'out';
      setZoomViewport((prev) =>
        e.shiftKey ? stepScopeZoomY(prev, dir, anchorY) : stepScopeZoomX(prev, dir, anchorX)
      );
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, []);

  const getPlotRatioX = (clientX: number): number => {
    const container = containerRef.current;
    if (!container) return 0.5;
    const rect = container.getBoundingClientRect();
    const innerW = Math.max(1, rect.width - PLOT_MARGIN.left - PLOT_MARGIN.right);
    return Math.min(1, Math.max(0, (clientX - rect.left - PLOT_MARGIN.left) / innerW));
  };

  const handleSvgPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;
    const ratioX = getPlotRatioX(e.clientX);
    const effectiveMode: ScopeDragInteractionMode =
      e.shiftKey || e.button === 1 ? 'PAN' : interactionMode;
    container.setPointerCapture(e.pointerId);
    pointerDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      mode: effectiveMode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startRatioX: ratioX,
      startViewport: zoomViewport,
    };
    if (effectiveMode === 'ZOOM_BOX') {
      setDragSelection({ startRatio: ratioX, currentRatio: ratioX });
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;
    const ratioX = getPlotRatioX(e.clientX);
    setHoverRatioX(ratioX);

    const drag = pointerDragRef.current;
    if (!drag?.active) return;
    const rect = container.getBoundingClientRect();
    const innerW = Math.max(1, rect.width - PLOT_MARGIN.left - PLOT_MARGIN.right);
    const innerH = Math.max(1, rect.height - PLOT_MARGIN.top - PLOT_MARGIN.bottom);

    if (drag.mode === 'ZOOM_BOX') {
      setDragSelection({ startRatio: drag.startRatioX, currentRatio: ratioX });
    } else {
      const dxRatio = (e.clientX - drag.startClientX) / innerW;
      const dyRatio = (e.clientY - drag.startClientY) / innerH;
      setZoomViewport(panScopeViewport(drag.startViewport, dxRatio, dyRatio));
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    const drag = pointerDragRef.current;
    if (drag?.active && container?.hasPointerCapture(e.pointerId)) {
      container.releasePointerCapture(e.pointerId);
    }
    if (drag?.active && drag.mode === 'ZOOM_BOX' && dragSelection) {
      const span = Math.abs(dragSelection.currentRatio - dragSelection.startRatio);
      if (span >= 0.02) {
        setZoomViewport((prev) =>
          zoomToSelectionRange(prev, dragSelection.startRatio, dragSelection.currentRatio)
        );
        setIsRunning(false);
      }
    }
    pointerDragRef.current = null;
    setDragSelection(null);
  };

  // Keep SVG plot dimensions synchronized cleanly across window & panel resizes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const syncSize = () => {
      const w = Math.max(100, container.clientWidth || 600);
      const h = Math.max(100, container.clientHeight || 260);
      setContainerSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Render D3 SVG plot
  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return;

    const width = containerSize.width || 600;
    const height = containerSize.height || 260;
    const margin = PLOT_MARGIN;
    const innerW = Math.max(10, width - margin.left - margin.right);
    const innerH = Math.max(10, height - margin.top - margin.bottom);

    const svg = d3.select(svgRef.current);
    svg.attr('width', width).attr('height', height);

    // Lazily scaffold persistent SVG layers once instead of tearing down DOM nodes at 25fps
    let defs = svg.select<SVGDefsElement>('defs.d3-scope-defs');
    if (defs.empty()) {
      defs = svg.append('defs').attr('class', 'd3-scope-defs');
      const grad = defs
        .append('linearGradient')
        .attr('id', 'd3ScopeGradient')
        .attr('x1', '0%')
        .attr('y1', '0%')
        .attr('x2', '0%')
        .attr('y2', '100%');
      grad.append('stop').attr('offset', '0%').attr('stop-color', '#4ade80').attr('stop-opacity', 0.28);
      grad.append('stop').attr('offset', '100%').attr('stop-color', '#4ade80').attr('stop-opacity', 0.02);
      defs.append('clipPath').attr('id', 'd3ScopePlotClip').append('rect').attr('x', 0).attr('y', 0);
    }
    defs.select('#d3ScopePlotClip rect').attr('width', innerW).attr('height', innerH);

    let g = svg.select<SVGGElement>('g.d3-scope-root');
    if (g.empty()) {
      g = svg.append('g').attr('class', 'd3-scope-root');
      g.append('rect').attr('class', 'd3-scope-bg').attr('fill', '#040907').attr('rx', 2);
      g.append('g').attr('class', 'd3-scope-grid');
      g.append('line').attr('class', 'd3-zero-line').attr('stroke', '#143c34').attr('stroke-width', 1.5).attr('stroke-dasharray', '4,4');
      g.append('g').attr('class', 'd3-axis-x').attr('color', '#475569').style('font-size', '9px').style('font-family', 'monospace');
      g.append('g').attr('class', 'd3-axis-y').attr('color', '#475569').style('font-size', '9px').style('font-family', 'monospace');
      const plotLayerInit = g.append('g').attr('class', 'd3-plot-layer').attr('clip-path', 'url(#d3ScopePlotClip)');
      plotLayerInit.append('path').attr('class', 'd3-ch1-area').attr('fill', 'url(#d3ScopeGradient)');
      plotLayerInit
        .append('path')
        .attr('class', 'd3-ch1-line')
        .attr('fill', 'none')
        .attr('stroke', '#4ade80')
        .attr('stroke-width', 2.25)
        .style('filter', 'drop-shadow(0 0 3px rgba(74, 222, 128, 0.5))');
      plotLayerInit
        .append('path')
        .attr('class', 'd3-ch2-line')
        .attr('fill', 'none')
        .attr('stroke', '#f59e0b')
        .attr('stroke-width', 2.0)
        .style('filter', 'drop-shadow(0 0 3px rgba(245, 158, 11, 0.5))');
      g.append('text')
        .attr('class', 'd3-psu-off-label')
        .attr('text-anchor', 'middle')
        .attr('fill', '#34d399')
        .style('font-size', '11px')
        .style('font-family', 'monospace')
        .text('[ POWER SUPPLY OFF - ZERO VOLTAGE ]');
    }

    g.attr('transform', `translate(${margin.left},${margin.top})`);
    g.select('rect.d3-scope-bg').attr('width', innerW).attr('height', innerH);

    const xScale = d3
      .scaleLinear()
      .domain([visibleWindow.startMs, visibleWindow.endMs])
      .range([0, innerW]);

    const rawMin = waveformData.stats.vMin - 1;
    const rawMax = waveformData.stats.vMax + 1;
    const vMid = (rawMin + rawMax) / 2;
    const halfSpan = Math.max(0.5, (rawMax - rawMin) / (2 * Math.max(0.1, voltDiv)));
    const baseYDomain: [number, number] = [vMid - halfSpan, vMid + halfSpan];
    const zoomedYDomain = getVisibleVoltageDomain(baseYDomain, zoomViewport);

    const yScale = d3.scaleLinear().domain(zoomedYDomain).range([innerH, 0]);

    // Reticle Grid Lines via D3 data join
    const gridGroup = g.select<SVGGElement>('g.d3-scope-grid');
    gridGroup
      .selectAll<SVGLineElement, number>('line.grid-x')
      .data(xScale.ticks(8))
      .join('line')
      .attr('class', 'grid-x')
      .attr('x1', (d) => xScale(d))
      .attr('x2', (d) => xScale(d))
      .attr('y1', 0)
      .attr('y2', innerH)
      .attr('stroke', '#0a231f')
      .attr('stroke-width', 1);

    gridGroup
      .selectAll<SVGLineElement, number>('line.grid-y')
      .data(yScale.ticks(6))
      .join('line')
      .attr('class', 'grid-y')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', '#0a231f')
      .attr('stroke-width', 1);

    const showZero = zoomedYDomain[0] <= 0 && zoomedYDomain[1] >= 0;
    g.select('line.d3-zero-line')
      .attr('display', showZero ? null : 'none')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', yScale(0))
      .attr('y2', yScale(0));

    const xAxis = d3
      .axisBottom(xScale)
      .ticks(6)
      .tickFormat((d) => formatScopeTimeAxisTick(Number(d), visibleWindow.spanMs));
    const ySpan = zoomedYDomain[1] - zoomedYDomain[0];
    const yAxis = d3
      .axisLeft(yScale)
      .ticks(5)
      .tickFormat((d) => `${Number(d).toFixed(ySpan < 3 ? 2 : 1)}V`);

    g.select<SVGGElement>('g.d3-axis-x').attr('transform', `translate(0,${innerH})`).call(xAxis);
    g.select<SVGGElement>('g.d3-axis-y').call(yAxis);

    const plotLayer = g.select<SVGGElement>('g.d3-plot-layer');
    const offLabel = g.select<SVGTextElement>('text.d3-psu-off-label');

    if (!isPowerOn) {
      plotLayer.attr('display', 'none');
      offLabel.attr('display', null).attr('x', innerW / 2).attr('y', innerH / 2);
      return;
    }

    offLabel.attr('display', 'none');
    const data = waveformData.samples;
    if (data.length === 0) {
      plotLayer.attr('display', 'none');
      return;
    }
    plotLayer.attr('display', null);

    const lineCh1 = d3
      .line<(typeof data)[0]>()
      .x((d) => xScale(d.timeMs))
      .y((d) => yScale(d.ch1))
      .curve(d3.curveMonotoneX);

    const lineCh2 = d3
      .line<(typeof data)[0]>()
      .x((d) => xScale(d.timeMs))
      .y((d) => yScale(d.ch2))
      .curve(d3.curveMonotoneX);

    const areaCh1 = d3
      .area<(typeof data)[0]>()
      .x((d) => xScale(d.timeMs))
      .y0(yScale(Math.max(zoomedYDomain[0], Math.min(zoomedYDomain[1], 0))))
      .y1((d) => yScale(d.ch1))
      .curve(d3.curveMonotoneX);

    plotLayer.select('path.d3-ch1-area').datum(data).attr('d', areaCh1);
    plotLayer.select('path.d3-ch1-line').datum(data).attr('d', lineCh1);

    const showCh2 = signalMode === 'DUAL' || signalMode === 'CKP_CMP' || signalMode === 'CAN_BUS';
    plotLayer
      .select('path.d3-ch2-line')
      .attr('display', showCh2 ? null : 'none')
      .datum(data)
      .attr('d', showCh2 ? lineCh2 : '');
  }, [waveformData, visibleWindow, voltDiv, zoomViewport, isPowerOn, signalMode, containerSize]);

  const formatFreq = (hz: number) => {
    if (hz <= 0) return '0.0 Hz';
    if (hz >= 1000) return `${(hz / 1000).toFixed(1)} kHz`;
    return `${hz.toFixed(1)} Hz`;
  };

  return (
    <div className="relative hud-panel rounded-[3px] px-3.5 py-3 text-[#F0F0ED] flex flex-col gap-3 font-mono">
      <RackCornerScrews />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between border-b border-[#384550] pb-2 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-4 h-4 text-[#4ade80] shrink-0" aria-hidden="true" />
          <h3 className="text-xs sm:text-sm font-mono font-bold tracking-[0.08em] text-[#F0F0ED] uppercase truncate">
            VECTOR SVG DIAGNOSTIC SCOPE
          </h3>
          <span className="hidden sm:inline text-[10px] font-mono px-1.5 py-0.5 rounded-[2px] bg-[#18222C] text-[#AEB9C4] border border-[#384550]">
            D3.js Engine
          </span>
          <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded-[2px] bg-[#D2A052]/10 text-[#D2A052] border border-[#D2A052]/45 uppercase">
            SIMULATED
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsRunning(!isRunning)}
            className={`px-2.5 py-1 text-[10px] font-mono rounded-[2px] border flex items-center gap-1.5 font-bold uppercase transition cursor-pointer whitespace-nowrap ${
              isRunning
                ? 'hw-btn-green text-[#86CBB0]'
                : 'hw-btn-amber text-[#E8C587]'
            }`}
          >
            {isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{isRunning ? 'RUNNING' : 'HOLD'}</span>
          </button>
        </div>
      </div>

      {/* Signal Mode Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        <span className="text-[#8795A2] uppercase font-bold tracking-wider mr-1">MODE:</span>
        {(
          [
            { id: 'DUAL', label: 'Dual Pin A/B' },
            { id: 'CKP_CMP', label: 'CKP 60-2 & CMP' },
            { id: 'INJ_PWM', label: 'Injector PWM' },
            { id: 'CAN_BUS', label: 'CAN Bus Diff' },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setSignalMode(m.id)}
            className={`px-2.5 py-1 rounded-[2px] transition cursor-pointer whitespace-nowrap ${
              signalMode === m.id
                ? 'hw-btn-amber text-[#B58A58] font-bold'
                : 'hw-btn text-[#AEB9C4]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Recessed SVG CRT Container (Signal CRT & traces strictly preserved) */}
      <div
        ref={containerRef}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerCancel={handleSvgPointerUp}
        onPointerLeave={() => {
          if (!pointerDragRef.current?.active) setHoverRatioX(null);
        }}
        onDoubleClick={() => setZoomViewport(DEFAULT_SCOPE_ZOOM)}
        className={`relative hw-lcd-well border border-[#384550] rounded-[2px] overflow-hidden bg-[#040907] h-[220px] sm:h-[260px] w-full select-none touch-none ${
          interactionMode === 'PAN'
            ? isScopeZoomed(zoomViewport)
              ? 'cursor-grab active:cursor-grabbing'
              : 'cursor-default'
            : 'cursor-crosshair'
        }`}
      >
        <svg ref={svgRef} className="w-full h-full block" />

        {/* Plot-area aligned crosshair & drag-box transient marquee */}
        <div
          className="pointer-events-none absolute"
          style={{
            left: PLOT_MARGIN.left,
            right: PLOT_MARGIN.right,
            top: PLOT_MARGIN.top,
            bottom: PLOT_MARGIN.bottom,
          }}
        >
          {hoverRatioX !== null && !dragSelection && (
            <div
              className="absolute inset-y-0 border-l border-[#B58A58]/55"
              style={{ left: `${hoverRatioX * 100}%` }}
            />
          )}
          {dragSelection &&
            Math.abs(dragSelection.currentRatio - dragSelection.startRatio) >= 0.01 && (
              <div
                className="absolute inset-y-0 border-x border-[#B58A58] bg-[#B58A58]/15"
                style={{
                  left: `${Math.min(dragSelection.startRatio, dragSelection.currentRatio) * 100}%`,
                  width: `${Math.abs(dragSelection.currentRatio - dragSelection.startRatio) * 100}%`,
                }}
              >
                <span className="absolute top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-[2px] bg-[#040907]/95 border border-[#B58A58]/60 text-[9px] font-mono font-bold text-[#F0F0ED] whitespace-nowrap tabular-nums">
                  Δt{' '}
                  {formatScopeTimeUnit(
                    Math.abs(dragSelection.currentRatio - dragSelection.startRatio) *
                      visibleWindow.spanMs
                  )}
                </span>
              </div>
            )}
        </div>

        {/* Live Channel Badges overlay */}
        <div className="absolute top-2 left-12 flex flex-wrap items-center gap-1.5 text-[10px] font-mono pointer-events-none">
          <span className="text-[#4ade80] font-bold bg-[#0c0f14]/90 px-2 py-0.5 rounded-[2px] border border-emerald-500/45">
            CH1: {ch1Pin?.label || 'Pin'} ({ch1MnaVoltage.toFixed(2)}V)
          </span>
          {(signalMode === 'DUAL' || signalMode === 'CKP_CMP' || signalMode === 'CAN_BUS') && ch2Pin && (
            <span className="text-amber-300 font-bold bg-[#0c0f14]/90 px-2 py-0.5 rounded-[2px] border border-amber-500/45">
              CH2: {signalMode === 'CKP_CMP' ? 'CMP Hall' : signalMode === 'CAN_BUS' && ch2Pin.id === 'ecu-pin-14' ? 'CAN-L' : ch2Pin.label} ({ch2MnaVoltage.toFixed(2)}V)
            </span>
          )}
        </div>

        {/* Live Crosshair Coordinate HUD */}
        {hoveredSample && isPowerOn && (
          <div className="absolute bottom-7 right-7 text-[9px] font-mono text-[#F0F0ED] bg-[#040907]/92 border border-[#B58A58]/50 px-1.5 py-0.5 rounded-[2px] pointer-events-none tabular-nums">
            t={formatScopeTimeUnit(hoveredSample.timeMs)} · CH1 {hoveredSample.ch1.toFixed(2)}V
            {(signalMode === 'DUAL' || signalMode === 'CKP_CMP' || signalMode === 'CAN_BUS')
              ? ` · CH2 ${hoveredSample.ch2.toFixed(2)}V`
              : ''}
          </div>
        )}
      </div>

      {/* Hardware DSO Transient Zoom Bar & Overview Minimap */}
      <OscilloscopeZoomControls
        viewport={zoomViewport}
        onChangeViewport={setZoomViewport}
        baseWindowMs={timebaseMs}
        interactionMode={interactionMode}
        onChangeInteractionMode={setInteractionMode}
        overviewTrace={overviewTrace}
        theme="chassis"
        divisionsX={8}
      />

      {/* Channel Selectors & Rotary Scale Controls */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center pt-1 border-t border-[#384550]">
        <div className="md:col-span-5 flex flex-wrap items-center gap-2 text-[10px]">
          {signalMode === 'DUAL' ? (
            <>
              <label className="flex items-center gap-1 text-[#4ade80] font-semibold">
                <span>CH1:</span>
                <select
                  value={ch1Pin?.id || ''}
                  onChange={(e) => onSelectPin(e.target.value)}
                  className="bg-[#18222C] border border-[#384550] rounded-[2px] px-1.5 py-1 text-emerald-200 text-[10px] cursor-pointer"
                >
                  {pins.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.pinNumber} {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1 text-amber-300 font-semibold">
                <span>CH2:</span>
                <select
                  value={ch2PinId || ''}
                  onChange={(e) => setCh2PinId(e.target.value)}
                  className="bg-[#18222C] border border-[#384550] rounded-[2px] px-1.5 py-1 text-amber-200 text-[10px] cursor-pointer"
                >
                  {pins.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.pinNumber} {p.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <span className="text-[10px] text-[#AEB9C4]">
              TIMEBASE PRESETS:
              <span className="inline-flex ml-2 gap-1">
                {[10, 40, 100, 500].map((ms) => (
                  <button
                    key={ms}
                    type="button"
                    onClick={() => setTimebaseMs(ms)}
                    className={`px-2 py-0.5 rounded-[2px] cursor-pointer transition ${
                      timebaseMs === ms
                        ? 'hw-btn-amber text-[#B58A58] font-bold'
                        : 'hw-btn text-[#AEB9C4]'
                    }`}
                  >
                    {ms}ms
                  </button>
                ))}
              </span>
            </span>
          )}
        </div>

        <div className="md:col-span-7 grid grid-cols-2 gap-3 rounded-[2px] border border-[#384550] bg-[#18222C] p-2">
          <RotaryEncoderDial
            label="TIMEBASE"
            value={timebaseMs}
            min={10}
            max={500}
            step={10}
            unit="ms"
            accent="green"
            size="sm"
            formatValue={(v) => `${v}ms`}
            onChange={setTimebaseMs}
          />
          <RotaryEncoderDial
            label="VOLTS / DIV"
            value={voltDiv}
            min={0.5}
            max={2.5}
            step={0.25}
            accent="amber"
            size="sm"
            formatValue={(v) => `${v.toFixed(2)}x`}
            onChange={setVoltDiv}
            inlineFlankButtons={{
              dec: { label: '-', delta: -0.25 },
              inc: { label: '+', delta: 0.25 },
            }}
          />
        </div>
      </div>

      {/* Bottom 3-Column Recessed Telemetry Strip */}
      <div className="grid grid-cols-3 gap-2 text-[10px] font-mono">
        <div className="hw-lcd-well rounded-[2px] border border-[#384550] px-2.5 py-2 flex flex-col">
          <span className="text-[#8795A2] uppercase tracking-wider">Vpk-pk</span>
          <strong className="text-sm sm:text-base font-bold text-[#4ade80] tabular-nums mt-0.5">
            {waveformData.stats.vpp.toFixed(2)} V
          </strong>
        </div>
        <div className="hw-lcd-well rounded-[2px] border border-[#384550] px-2.5 py-2 flex flex-col">
          <span className="text-[#8795A2] uppercase tracking-wider">Freq</span>
          <strong className="text-sm sm:text-base font-bold text-[#4ade80] tabular-nums mt-0.5">
            {formatFreq(waveformData.stats.freqHz)}
          </strong>
        </div>
        <div className="hw-lcd-well rounded-[2px] border border-[#384550] px-2.5 py-2 flex flex-col">
          <span className="text-[#8795A2] uppercase tracking-wider">Engine Speed</span>
          <strong className="text-sm sm:text-base font-bold text-[#D2A052] tabular-nums mt-0.5">
            {rpm} RPM
          </strong>
        </div>
      </div>
    </div>
  );
};
