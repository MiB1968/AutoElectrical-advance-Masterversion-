/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { maskVinForPersistence } from '../ai/privacyFilter';
import { parseAtrvVoltage } from './Elm327Parser';
import { ObdCommandQueue } from './ObdCommandQueue';
import { decodeDtcCommandResult } from './ObdDtcDecoder';
import {
  buildMode02FreezeFrameCommand,
  decodeFreezeFrameResponses,
  STANDARD_FREEZE_FRAME_PIDS,
} from './ObdFreezeFrameDecoder';
import {
  saveMode04ClearAuditRecord,
  saveObdDiagnosticSession,
  saveRememberedAdapterProfile,
} from './ObdPersistenceService';
import {
  createInitialTelemetrySnapshot,
  decodePidCommandResult,
  decodeSupportedPidBitmap,
  evaluateObdValueFreshness,
  OBD_PID_CATALOG,
  TELEMETRY_PID_KEYS,
} from './ObdPidDecoder';
import { parseElm327ProtocolResponse } from './ObdProtocolDetector';
import {
  type IssueMode04TokenInput,
  ObdSafetyAuthorizationGate,
} from './ObdSafetyAuthorization';
import { ObdStateMachine } from './ObdStateMachine';
import type {
  Elm327CommandResult,
  Mode04AuthorizationToken,
  Mode04ClearAuditRecord,
  Mode04PreClearSnapshot,
  ObdAdapterProfile,
  ObdConnectionState,
  ObdDiagnosticSessionRecord,
  ObdDtcRecord,
  ObdFreezeFrameSnapshot,
  ObdMode06MonitorResult,
  ObdMode09VehicleInfo,
  ObdPidKey,
  ObdProtocolInfo,
  ObdRawFrameEntry,
  ObdTransportType,
  ObdValue,
} from './ObdTypes';
import {
  assembleMode09VehicleInfo,
  decodeMode06Results,
} from './ObdVehicleInfo';
import { NativeClassicBridgeTransport } from './transports/NativeClassicBridgeTransport';
import {
  DeterministicElm327SimulationTransport,
  ObdSingleSessionArbiter,
  type ObdTransportAdapter,
} from './transports/ObdTransport';
import { WebBluetoothBleTransport } from './transports/WebBluetoothBleTransport';
import { WebSerialClassicTransport } from './transports/WebSerialClassicTransport';
import { WebUsbJ2534BridgeTransport } from './transports/WebUsbJ2534BridgeTransport';
import {
  buildUdsReadDidCommand,
  buildUdsReadDtcByStatusMaskCommand,
  buildUdsSessionControlCommand,
  decodeUdsDidResponse,
  decodeUdsReadDtcResponse,
  evaluateUdsActiveControlSafety,
  type UdsDecodedDidResult,
  type UdsDecodedDtcListResult,
} from './UdsDiagnosticService';

export interface ObdDiagnosticControllerSnapshot {
  connectionState: ObdConnectionState;
  lastError: string | null;
  sessionId: string;
  activeAdapter: ObdAdapterProfile | null;
  protocolInfo: ObdProtocolInfo | null;
  supplyVoltageV: number | null;
  supportedPids: string[];
  liveMetrics: Record<ObdPidKey, ObdValue<number | string>>;
  storedDtcs: ObdDtcRecord[];
  pendingDtcs: ObdDtcRecord[];
  permanentDtcs: ObdDtcRecord[];
  freezeFrames: Record<number, ObdFreezeFrameSnapshot>;
  mode06Results: ObdMode06MonitorResult[];
  vehicleInfo: ObdMode09VehicleInfo | null;
  isLivePolling: boolean;
  pollingTickCount: number;
  lastLatencyMs: number;
  rawFrameLog: ObdRawFrameEntry[];
  latestPreClearSnapshot: Mode04PreClearSnapshot | null;
  mode04AuditHistory: Mode04ClearAuditRecord[];
}

/**
 * Central OBD-II Diagnostic Controller.
 * Orchestrates transports, 11-state connection machine, ELM327 initialization,
 * adaptive 3-tier PID polling, Mode 02/03/04/06/07/09/0A decoding, and Mode 04 single-use authorization.
 */
export class ObdDiagnosticController {
  public readonly stateMachine = new ObdStateMachine();
  public readonly commandQueue = new ObdCommandQueue();
  public readonly safetyGate = new ObdSafetyAuthorizationGate();
  public readonly sessionArbiter = new ObdSingleSessionArbiter();
  public readonly simulationTransport = new DeterministicElm327SimulationTransport();

  private activeTransport: ObdTransportAdapter | null = null;
  private unsubscribeTransportDisconnect: (() => void) | null = null;
  private sessionId = `obd-sess-${Date.now()}`;
  private activeAdapter: ObdAdapterProfile | null = null;
  private protocolInfo: ObdProtocolInfo | null = null;
  private supplyVoltageV: number | null = null;
  private supportedPidSet = new Set<string>();
  private liveMetrics: Record<ObdPidKey, ObdValue<number | string>> =
    createInitialTelemetrySnapshot();
  private storedDtcs: ObdDtcRecord[] = [];
  private pendingDtcs: ObdDtcRecord[] = [];
  private permanentDtcs: ObdDtcRecord[] = [];
  private freezeFrames = new Map<number, ObdFreezeFrameSnapshot>();
  private mode06Results: ObdMode06MonitorResult[] = [];
  private vehicleInfo: ObdMode09VehicleInfo | null = null;
  private isLivePolling = false;
  private pollingTimer: ReturnType<typeof setTimeout> | null = null;
  private pollingTickCount = 0;
  private lastLatencyMs = 0;
  private rawFrameLog: ObdRawFrameEntry[] = [];
  private latestPreClearSnapshot: Mode04PreClearSnapshot | null = null;
  private readonly listeners = new Set<
    (snapshot: ObdDiagnosticControllerSnapshot) => void
  >();

  constructor() {
    this.stateMachine.subscribe(() => {
      this.notifyListeners();
    });
    this.stateMachine.onSessionBoundaryChange((reason) => {
      this.safetyGate.invalidateAllTokens(reason);
    });
    this.commandQueue.onFrameLogged((entry) => {
      this.rawFrameLog.push(entry);
      if (this.rawFrameLog.length > 600) {
        this.rawFrameLog.shift();
      }
      this.notifyListeners();
    });
  }

  public subscribe(
    listener: (snapshot: ObdDiagnosticControllerSnapshot) => void
  ): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((listener) => {
      try {
        listener(snap);
      } catch {
        // Ignore subscriber error
      }
    });
  }

  public getVehicleSignature(): string {
    const vinVal =
      this.vehicleInfo?.vin.status === 'AVAILABLE' ? this.vehicleInfo.vin.value : null;
    const protoCode = this.protocolInfo?.rawCode || '0';
    return `${vinVal || 'NO-VIN'}:${protoCode}:${this.activeAdapter?.deviceIdentifier || 'NO-DEV'}`;
  }

  public getSnapshot(): ObdDiagnosticControllerSnapshot {
    const now = Date.now();
    const refreshedMetrics = {} as Record<ObdPidKey, ObdValue<number | string>>;
    for (const key of TELEMETRY_PID_KEYS) {
      const def = OBD_PID_CATALOG[key];
      const current = this.liveMetrics[key] ?? {
        status: 'NOT_YET_QUERIED',
        unit: def.unit,
        timestamp: now,
      };
      refreshedMetrics[key] = evaluateObdValueFreshness(current, def.pollingTier, now);
    }

    const ffRecord: Record<number, ObdFreezeFrameSnapshot> = {};
    for (const [frameNum, snap] of this.freezeFrames.entries()) {
      ffRecord[frameNum] = snap;
    }

    return {
      connectionState: this.stateMachine.getState(),
      lastError: this.stateMachine.getLastError(),
      sessionId: this.sessionId,
      activeAdapter: this.activeAdapter,
      protocolInfo: this.protocolInfo,
      supplyVoltageV: this.supplyVoltageV,
      supportedPids: Array.from(this.supportedPidSet),
      liveMetrics: refreshedMetrics,
      storedDtcs: [...this.storedDtcs],
      pendingDtcs: [...this.pendingDtcs],
      permanentDtcs: [...this.permanentDtcs],
      freezeFrames: ffRecord,
      mode06Results: [...this.mode06Results],
      vehicleInfo: this.vehicleInfo,
      isLivePolling: this.isLivePolling,
      pollingTickCount: this.pollingTickCount,
      lastLatencyMs: this.lastLatencyMs,
      rawFrameLog: [...this.rawFrameLog],
      latestPreClearSnapshot: this.latestPreClearSnapshot,
      mode04AuditHistory: [...this.safetyGate.getAuditRecords()],
    };
  }

  private resolveTransportInstance(
    transportType: ObdTransportType,
    customTransport?: ObdTransportAdapter
  ): ObdTransportAdapter {
    if (customTransport) return customTransport;
    switch (transportType) {
      case 'WEB_BLUETOOTH_BLE':
        return new WebBluetoothBleTransport();
      case 'WEB_SERIAL_CLASSIC_SPP':
        return new WebSerialClassicTransport();
      case 'NATIVE_CLASSIC_BRIDGE':
        return new NativeClassicBridgeTransport();
      case 'WEB_USB_J2534_BRIDGE':
        return new WebUsbJ2534BridgeTransport();
      case 'DETERMINISTIC_SIMULATION_ADAPTER':
        return this.simulationTransport;
    }
  }

  private connectGeneration = 0;

  /**
   * Connects to the selected OBD-II transport and executes the deterministic ELM327
   * initialization sequence (`ATZ` -> `ATE0` -> `ATL0` -> `ATS0` -> `ATH1` -> `ATSPx` -> `ATI` -> `ATRV` -> `0100` -> `ATDP` -> `ATDPN`).
   */
  public async connectAndInitialize(
    transportType: ObdTransportType,
    preferredProfile?: Partial<ObdAdapterProfile>,
    customTransport?: ObdTransportAdapter
  ): Promise<ObdDiagnosticControllerSnapshot> {
    const myConnectGen = ++this.connectGeneration;
    const assertStillCurrent = () => {
      if (myConnectGen !== this.connectGeneration) {
        throw new Error('OBD-II connection attempt superseded by a newer connect or disconnect request.');
      }
    };
    this.stopLivePolling();
    this.safetyGate.invalidateAllTokens('Starting new adapter connection');

    if (this.stateMachine.getState() !== 'DISCONNECTED') {
      await this.disconnectInternal('Resetting prior session before new connection');
    }
    assertStillCurrent();

    this.sessionId = `obd-sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.rawFrameLog = [];
    this.supportedPidSet.clear();
    this.latestPreClearSnapshot = null;

    const transport = this.resolveTransportInstance(transportType, customTransport);
    await this.sessionArbiter.acquireSession(this.sessionId, transport);
    this.activeTransport = transport;

    try {
      this.stateMachine.transition('BLUETOOTH_CONNECTING', `Connecting via ${transportType}`);
      const profile = await transport.connect(preferredProfile);
      if (myConnectGen !== this.connectGeneration) {
        await transport.disconnect('Superseded before handshake').catch(() => {});
        assertStillCurrent();
      }
      this.activeAdapter = profile;

      this.unsubscribeTransportDisconnect = transport.onDisconnect((reason) => {
        this.handleUnexpectedDisconnect(reason);
      });

      this.commandQueue.attachTransport({
        isConnected: () => transport.isConnected(),
        write: (data) => transport.write(data),
        onData: (cb) => transport.onData(cb),
      });

      this.stateMachine.transition('BLUETOOTH_CONNECTED', `Connected to ${profile.name}`);
      this.stateMachine.transition('ADAPTER_INITIALIZING', 'Running ELM327 AT initialization');

      // Step 1: ATZ reset + basic framing configuration
      await this.commandQueue.enqueue('ATZ', { timeoutMs: 4500 });
      await this.commandQueue.enqueue('ATE0');
      await this.commandQueue.enqueue('ATL0');
      await this.commandQueue.enqueue('ATS0');
      await this.commandQueue.enqueue('ATH1');

      const desiredProto = preferredProfile?.preferredProtocolCode || '0';
      const atspCmd = /^[0-9]$/.test(desiredProto) ? `ATSP${desiredProto}` : 'ATSP0';
      await this.commandQueue.enqueue(atspCmd);

      const atiRes = await this.commandQueue.enqueue('ATI');
      const elmVersion = atiRes.cleanedLines[0] || profile.elmVersion || 'ELM327 Compatible';

      const atrvRes = await this.commandQueue.enqueue('ATRV');
      const parsedVolts = parseAtrvVoltage(atrvRes.cleanedLines);
      if (parsedVolts !== null) {
        this.supplyVoltageV = parsedVolts;
      }

      this.activeAdapter = await saveRememberedAdapterProfile({
        ...profile,
        elmVersion,
        lastSupplyVoltageV: this.supplyVoltageV ?? undefined,
      });

      this.stateMachine.transition('ADAPTER_READY', `Adapter initialized (${elmVersion})`);
      this.stateMachine.transition('PROTOCOL_DETECTING', 'Negotiating vehicle OBD-II protocol');

      // Step 2: 0100 Supported PIDs handshake & protocol detection
      this.stateMachine.transition('ECU_CONNECTING', 'Querying Mode 01 PID 00 capability bitmap');
      const pid00Res = await this.commandQueue.enqueue('0100', { timeoutMs: 6000 });
      this.lastLatencyMs = pid00Res.latencyMs;

      const atdpRes = await this.commandQueue.enqueue('ATDP');
      const atdpnRes = await this.commandQueue.enqueue('ATDPN');
      this.protocolInfo = parseElm327ProtocolResponse(
        atdpnRes.cleanedLines.join(' '),
        atdpRes.cleanedLines.join(' ')
      );

      if (
        pid00Res.statusToken === 'UNABLE_TO_CONNECT' ||
        pid00Res.statusToken === 'BUS_INIT_ERROR' ||
        pid00Res.ecuFrames.length === 0
      ) {
        this.stateMachine.transition(
          'ERROR',
          'Adapter ready, but vehicle ECU did not respond to 0100 handshake',
          `Adapter is online (${elmVersion}, ${
            this.supplyVoltageV !== null ? `${this.supplyVoltageV.toFixed(1)}V` : 'Voltage N/A'
          }), but vehicle ECU returned "${pid00Res.statusToken}". Ensure vehicle ignition is ON (KL15 energized).`
        );
        return this.getSnapshot();
      }

      // Decode 0100 bitmap
      for (const frame of pid00Res.ecuFrames) {
        if (frame.modeHex === '01' && frame.pidHex === '00' && frame.dataBytes.length >= 4) {
          const set00 = decodeSupportedPidBitmap(0x00, frame.dataBytes);
          set00.forEach((p) => this.supportedPidSet.add(p));
        }
      }

      // Query 0120 if supported
      if (this.supportedPidSet.has('0120')) {
        const pid20Res = await this.commandQueue.enqueue('0120');
        for (const frame of pid20Res.ecuFrames) {
          if (frame.modeHex === '01' && frame.pidHex === '20' && frame.dataBytes.length >= 4) {
            const set20 = decodeSupportedPidBitmap(0x20, frame.dataBytes);
            set20.forEach((p) => this.supportedPidSet.add(p));
          }
        }
      }

      // Query 0140 if supported
      if (this.supportedPidSet.has('0140')) {
        const pid40Res = await this.commandQueue.enqueue('0140');
        for (const frame of pid40Res.ecuFrames) {
          if (frame.modeHex === '01' && frame.pidHex === '40' && frame.dataBytes.length >= 4) {
            const set40 = decodeSupportedPidBitmap(0x40, frame.dataBytes);
            set40.forEach((p) => this.supportedPidSet.add(p));
          }
        }
      }

      this.liveMetrics = createInitialTelemetrySnapshot(this.supportedPidSet);
      this.stateMachine.transition(
        'ECU_RESPONDING',
        `ECU responding over ${this.protocolInfo.name} (${this.supportedPidSet.size} PIDs supported)`
      );

      // Step 3: Initial DTC, Freeze-Frame, and Vehicle Info sweep
      assertStillCurrent();
      await this.refreshAllDtcs();
      assertStillCurrent();
      await this.queryVehicleInfo();
      assertStillCurrent();

      this.notifyListeners();
      return this.getSnapshot();
    } catch (err) {
      if (myConnectGen !== this.connectGeneration) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (this.stateMachine.canTransitionTo('ERROR')) {
        this.stateMachine.transition('ERROR', 'OBD-II initialization failed', msg);
      }
      throw err;
    }
  }

  private handleUnexpectedDisconnect(reason: string): void {
    this.stopLivePolling();
    this.safetyGate.invalidateAllTokens(`Adapter disconnected: ${reason}`);
    this.commandQueue.detachTransport(reason);
    if (this.stateMachine.getState() !== 'DISCONNECTED') {
      if (this.stateMachine.canTransitionTo('RECONNECTING')) {
        this.stateMachine.transition('RECONNECTING', reason);
      }
      this.stateMachine.transition('DISCONNECTED', reason);
    }
  }

  public async disconnect(reason = 'User disconnected OBD-II session'): Promise<void> {
    this.connectGeneration += 1;
    await this.disconnectInternal(reason);
  }

  private async disconnectInternal(reason: string): Promise<void> {
    this.stopLivePolling();
    this.safetyGate.invalidateAllTokens(reason);
    if (this.unsubscribeTransportDisconnect) {
      this.unsubscribeTransportDisconnect();
      this.unsubscribeTransportDisconnect = null;
    }
    this.commandQueue.detachTransport(reason);
    if (this.activeTransport) {
      const transport = this.activeTransport;
      this.activeTransport = null;
      await transport.disconnect(reason).catch(() => {});
    }
    this.sessionArbiter.releaseSession(this.sessionId);
    this.stateMachine.reset(reason);
    this.notifyListeners();
  }

  /**
   * Queries a single Mode 01 PID and updates `liveMetrics`.
   */
  public async pollSinglePid(pidKey: ObdPidKey): Promise<ObdValue<number | string>> {
    if (
      this.supportedPidSet.size > 0 &&
      !this.supportedPidSet.has(pidKey) &&
      pidKey !== '0100'
    ) {
      const unsupportedVal: ObdValue<number | string> = {
        status: 'UNSUPPORTED',
        unit: OBD_PID_CATALOG[pidKey].unit,
        timestamp: Date.now(),
      };
      this.liveMetrics[pidKey] = unsupportedVal;
      this.notifyListeners();
      return unsupportedVal;
    }

    const res = await this.commandQueue.enqueue(pidKey);
    this.lastLatencyMs = res.latencyMs;
    const decoded = decodePidCommandResult(pidKey, res, this.supportedPidSet);
    this.liveMetrics[pidKey] = decoded;

    if (pidKey === '0142' && decoded.status === 'AVAILABLE' && typeof decoded.value === 'number') {
      this.supplyVoltageV = decoded.value;
    }

    this.notifyListeners();
    return decoded;
  }

  /**
   * Executes one adaptive multi-tier polling cycle:
   * - FAST PIDs every cycle (`010C` RPM, `010D` Speed, `0111` TPS, `0104` Load, `0110` MAF, `010B` MAP)
   * - MEDIUM PIDs every 3rd cycle (`0106` STFT, `0107` LTFT, `010E` Timing, `0114`/`0115` O2, `0103` Fuel Status)
   * - SLOW PIDs every 8th cycle (`0105` ECT, `010F` IAT, `015C` Oil Temp, `0142` Voltage, `012F` Fuel Level, `0133` BARO, `0146` Ambient)
   */
  public async runAdaptivePollCycle(): Promise<void> {
    const state = this.stateMachine.getState();
    if (state !== 'ECU_RESPONDING' && state !== 'LIVE_DIAGNOSTICS') {
      return;
    }
    if (state === 'ECU_RESPONDING') {
      this.stateMachine.transition('LIVE_DIAGNOSTICS', 'Started adaptive PID telemetry polling');
    }

    this.pollingTickCount += 1;
    const tick = this.pollingTickCount;

    for (const pidKey of TELEMETRY_PID_KEYS) {
      const def = OBD_PID_CATALOG[pidKey];
      const shouldPoll =
        def.pollingTier === 'FAST' ||
        (def.pollingTier === 'MEDIUM' && tick % 3 === 1) ||
        (def.pollingTier === 'SLOW' && tick % 8 === 1);

      if (!shouldPoll) continue;

      if (this.supportedPidSet.size > 0 && !this.supportedPidSet.has(pidKey)) {
        this.liveMetrics[pidKey] = {
          status: 'UNSUPPORTED',
          unit: def.unit,
          timestamp: Date.now(),
        };
        continue;
      }

      try {
        await this.pollSinglePid(pidKey);
      } catch {
        // Individual PID timeout marks that PID as NO_RESPONSE without crashing the session
        this.liveMetrics[pidKey] = {
          status: 'NO_RESPONSE',
          unit: def.unit,
          timestamp: Date.now(),
        };
      }
    }
    this.notifyListeners();
  }

  public startLivePolling(intervalMs = 450): void {
    if (this.isLivePolling) return;
    const state = this.stateMachine.getState();
    if (state !== 'ECU_RESPONDING' && state !== 'LIVE_DIAGNOSTICS') return;

    this.isLivePolling = true;
    if (state === 'ECU_RESPONDING') {
      this.stateMachine.transition('LIVE_DIAGNOSTICS', 'Live telemetry streaming active');
    }

    const loop = async () => {
      if (!this.isLivePolling) return;
      try {
        await this.runAdaptivePollCycle();
      } catch {
        // Ignore transient cycle error
      }
      if (this.isLivePolling) {
        // Adaptive backoff if adapter latency is high
        const adaptiveDelay = Math.max(intervalMs, Math.min(2000, this.lastLatencyMs * 1.5));
        this.pollingTimer = setTimeout(() => void loop(), adaptiveDelay);
      }
    };

    void loop();
    this.notifyListeners();
  }

  public stopLivePolling(): void {
    this.isLivePolling = false;
    if (this.pollingTimer !== null) {
      clearTimeout(this.pollingTimer);
      this.pollingTimer = null;
    }
    if (this.stateMachine.getState() === 'LIVE_DIAGNOSTICS') {
      this.stateMachine.transition('ECU_RESPONDING', 'Paused live telemetry polling');
    }
    this.notifyListeners();
  }

  /**
   * Queries Mode 03 (Stored), Mode 07 (Pending), and Mode 0A (Permanent) DTCs.
   */
  public async refreshAllDtcs(): Promise<{
    storedDtcs: ObdDtcRecord[];
    pendingDtcs: ObdDtcRecord[];
    permanentDtcs: ObdDtcRecord[];
  }> {
    const [m03Res, m07Res, m0ARes] = await Promise.all([
      this.commandQueue.enqueue('03'),
      this.commandQueue.enqueue('07'),
      this.commandQueue.enqueue('0A'),
    ]);

    this.storedDtcs = decodeDtcCommandResult('03', m03Res);
    this.pendingDtcs = decodeDtcCommandResult('07', m07Res);
    this.permanentDtcs = decodeDtcCommandResult('0A', m0ARes);
    this.notifyListeners();

    return {
      storedDtcs: this.storedDtcs,
      pendingDtcs: this.pendingDtcs,
      permanentDtcs: this.permanentDtcs,
    };
  }

  /**
   * Queries Mode 02 Freeze-Frame snapshot for a specific frame number (`0`, `1`, etc.).
   */
  public async queryFreezeFrame(frameNumber = 0): Promise<ObdFreezeFrameSnapshot> {
    const responsesByPidHex: Record<string, Elm327CommandResult> = {};
    for (const item of STANDARD_FREEZE_FRAME_PIDS) {
      const cmd = buildMode02FreezeFrameCommand(item.pidHex, frameNumber);
      try {
        responsesByPidHex[item.pidHex] = await this.commandQueue.enqueue(cmd);
      } catch {
        // Ignore individual unsupported freeze-frame PID
      }
    }

    const snapshot = decodeFreezeFrameResponses(frameNumber, responsesByPidHex);
    this.freezeFrames.set(frameNumber, snapshot);
    this.notifyListeners();
    return snapshot;
  }

  /**
   * Queries Mode 06 On-Board Monitoring Test Results and Mode 09 Vehicle Info (VIN, CALID, CVN, ECU Name).
   */
  public async queryVehicleInfo(): Promise<ObdMode09VehicleInfo> {
    const [vinResult, calIdResult, cvnResult, ecuNameResult, m06Res1, m06Res2] =
      await Promise.all([
        this.commandQueue.enqueue('0902').catch(() => null),
        this.commandQueue.enqueue('0904').catch(() => null),
        this.commandQueue.enqueue('0906').catch(() => null),
        this.commandQueue.enqueue('090A').catch(() => null),
        this.commandQueue.enqueue('0601').catch(() => null),
        this.commandQueue.enqueue('0621').catch(() => null),
      ]);

    this.vehicleInfo = assembleMode09VehicleInfo({
      vinResult,
      calIdResult,
      cvnResult,
      ecuNameResult,
    });

    this.mode06Results = [
      ...decodeMode06Results(m06Res1),
      ...decodeMode06Results(m06Res2),
    ];

    this.notifyListeners();
    return this.vehicleInfo;
  }

  /**
   * Captures a mandatory Mode 04 pre-clear snapshot (Mode 03, Mode 07, Mode 0A, and Mode 02 Frame 00)
   * and binds it to the active session, adapter, and vehicle signature.
   */
  public async capturePreClearSnapshot(): Promise<Mode04PreClearSnapshot> {
    if (!this.activeAdapter) {
      throw new Error('Cannot capture pre-clear snapshot: no active OBD-II adapter.');
    }
    await this.refreshAllDtcs();
    if (!this.freezeFrames.has(0)) {
      await this.queryFreezeFrame(0);
    }

    const snapshot = this.safetyGate.recordPreClearSnapshot({
      sessionId: this.sessionId,
      adapterId: this.activeAdapter.id,
      vehicleSignature: this.getVehicleSignature(),
      storedDtcs: this.storedDtcs,
      pendingDtcs: this.pendingDtcs,
      permanentDtcs: this.permanentDtcs,
      freezeFrames: Array.from(this.freezeFrames.values()),
    });

    this.latestPreClearSnapshot = snapshot;
    this.notifyListeners();
    return snapshot;
  }

  /**
   * Issues a short-lived, single-use Mode 04 authorization token after validating operator
   * credentials (`TRIAL_ACTIVE` or `ADMIN`), pre-clear snapshot, warning acknowledgment,
   * and direct UI typed `CLEAR` confirmation.
   */
  public issueMode04Token(params: {
    userId: string;
    operatorAccessMode: string;
    warningsAcknowledged: boolean;
    typedConfirmation: string;
    executionSource?: IssueMode04TokenInput['executionSource'];
  }): Mode04AuthorizationToken {
    if (!this.activeAdapter) {
      throw new Error('Cannot issue Mode 04 token: no active OBD-II adapter connected.');
    }
    return this.safetyGate.issueAuthorizationToken({
      userId: params.userId,
      operatorAccessMode: params.operatorAccessMode,
      sessionId: this.sessionId,
      adapterId: this.activeAdapter.id,
      vehicleSignature: this.getVehicleSignature(),
      preClearSnapshot: this.latestPreClearSnapshot,
      warningsAcknowledged: params.warningsAcknowledged,
      typedConfirmation: params.typedConfirmation,
      executionSource: params.executionSource ?? 'DIRECT_UI_CONFIRMATION',
    });
  }

  /**
   * Executes Mode 04 (Clear DTCs and Stored Values) strictly using a valid, unconsumed
   * single-use `Mode04AuthorizationToken`, then automatically re-queries Mode 03, Mode 07,
   * and Mode 0A to verify code clearing and records an immutable audit log.
   */
  public async executeAuthorizedMode04Clear(params: {
    tokenId: string;
    userId: string;
    executionSource?: 'DIRECT_UI_CONFIRMATION' | 'VOICE_COMMAND' | 'AI_ASSISTANT' | 'BACKGROUND_TASK';
  }): Promise<Mode04ClearAuditRecord> {
    if (!this.activeAdapter) {
      throw new Error('Mode 04 execution blocked: no active OBD-II adapter.');
    }

    const wasPolling = this.isLivePolling;
    if (wasPolling) {
      this.stopLivePolling();
    }

    const consumedToken = this.safetyGate.validateAndConsumeToken({
      tokenId: params.tokenId,
      userId: params.userId,
      sessionId: this.sessionId,
      adapterId: this.activeAdapter.id,
      vehicleSignature: this.getVehicleSignature(),
      executionSource: params.executionSource,
    });

    const preClearSnapshot = this.safetyGate.getPreClearSnapshot(
      consumedToken.preClearSnapshotId
    );
    if (!preClearSnapshot) {
      throw new Error('Mode 04 execution blocked: pre-clear snapshot record missing.');
    }

    try {
      // Dispatch authorized Mode 04 command through the serialized queue
      const mode04Result = await this.commandQueue.enqueue('04', {
        allowAuthorizedMode04: true,
        timeoutMs: 6000,
      });

      // Clear cached Mode 02 freeze-frames since Mode 04 erases freeze-frame memory
      this.freezeFrames.clear();

      // Post-clear verification: immediately re-query Mode 03, Mode 07, and Mode 0A
      const postDtcs = await this.refreshAllDtcs();

      const auditRecord = this.safetyGate.recordAuditLog({
        consumedToken,
        preClearSnapshot,
        postClearStoredDtcs: postDtcs.storedDtcs,
        postClearPendingDtcs: postDtcs.pendingDtcs,
        postClearPermanentDtcs: postDtcs.permanentDtcs,
        mode04RawResponse: mode04Result.rawResponse.trim(),
      });

      await saveMode04ClearAuditRecord(auditRecord);
      this.notifyListeners();

      return auditRecord;
    } finally {
      if (wasPolling && this.activeTransport?.isConnected()) {
        this.startLivePolling();
      }
    }
  }

  /**
   * Builds and persists the current OBD-II diagnostic session to IndexedDB (and queues cloud sync when requested).
   */
  public async saveCurrentSession(params: {
    ownerId: string;
    title?: string;
    vehicleManufacturer?: string;
    vehicleModel?: string;
    queueCloudDiagnosticLog?: boolean;
  }): Promise<ObdDiagnosticSessionRecord> {
    const rawVin =
      this.vehicleInfo?.vin.status === 'AVAILABLE' ? this.vehicleInfo.vin.value : undefined;
    const record: ObdDiagnosticSessionRecord = {
      id: this.sessionId,
      ownerId: params.ownerId || 'local-technician',
      title:
        params.title?.trim() ||
        `OBD-II Session · ${params.vehicleManufacturer || ''} ${
          params.vehicleModel || this.protocolInfo?.name || 'Vehicle'
        }`.trim(),
      adapterId: this.activeAdapter?.id || 'unassigned-adapter',
      adapterName: this.activeAdapter?.name || 'OBD-II Adapter',
      transportType:
        this.activeAdapter?.transportType || 'DETERMINISTIC_SIMULATION_ADAPTER',
      protocolCode: this.protocolInfo?.rawCode || '0',
      protocolName: this.protocolInfo?.name || 'Automatic Protocol',
      vehicleManufacturer: params.vehicleManufacturer,
      vehicleModel: params.vehicleModel,
      redactedVinMask: maskVinForPersistence(rawVin),
      supplyVoltageV: this.supplyVoltageV,
      storedDtcCount: this.storedDtcs.length,
      pendingDtcCount: this.pendingDtcs.length,
      permanentDtcCount: this.permanentDtcs.length,
      storedDtcs: [...this.storedDtcs],
      pendingDtcs: [...this.pendingDtcs],
      permanentDtcs: [...this.permanentDtcs],
      freezeFrames: Array.from(this.freezeFrames.values()),
      latestLiveMetrics: { ...this.liveMetrics },
      mode04AuditCount: this.safetyGate.getAuditRecords().length,
      frameChunkCount: 0,
      startedAtMs: Date.now(),
      updatedAtMs: Date.now(),
      schemaVersion: 2,
    };

    const saved = await saveObdDiagnosticSession(record, this.rawFrameLog, {
      queueCloudDiagnosticLog: params.queueCloudDiagnosticLog,
    });
    return saved.session;
  }

  /**
   * Synchronizes Virtual Bench MNA state back into the active simulated OBD-II ECU transport
   * for closed-loop repair verification (has no effect on physical vehicle BLE/Serial hardware).
   */
  public syncBenchStateToSimulatedObd(params: {
    supplyVoltageV?: number;
    rpm?: number;
    coolantTempC?: number;
    mapKpa?: number;
    throttlePct?: number;
    activeDtcCodes?: string[];
  }): boolean {
    if (
      !this.activeTransport ||
      this.activeTransport.transportType !== 'DETERMINISTIC_SIMULATION_ADAPTER'
    ) {
      return false;
    }
    const simTransport = this.activeTransport as unknown as {
      syncFromBenchState?: (p: typeof params) => void;
    };
    if (typeof simTransport.syncFromBenchState !== 'function') {
      return false;
    }
    simTransport.syncFromBenchState(params);
    return true;
  }

  /**
   * Executes ISO-14229 UDS Service 0x22 (`ReadDataByIdentifier`) on the active ECU session.
   */
  public async readUdsDid(didHex: string): Promise<UdsDecodedDidResult> {
    const cmd = buildUdsReadDidCommand(didHex);
    const result = await this.commandQueue.enqueue(cmd, { timeoutMs: 2500 });
    return decodeUdsDidResponse(didHex, result);
  }

  /**
   * Executes ISO-14229 UDS Service 0x10 Default/Read Session + 0x19 (`ReadDTCInformation`).
   */
  public async scanUdsExtendedDtcs(statusMaskHex = 'FF'): Promise<UdsDecodedDtcListResult> {
    await this.commandQueue.enqueue(buildUdsSessionControlCommand('DEFAULT'), { timeoutMs: 2000 });
    const result = await this.commandQueue.enqueue(
      buildUdsReadDtcByStatusMaskCommand(statusMaskHex),
      { timeoutMs: 2500 }
    );
    return decodeUdsReadDtcResponse(result);
  }

  /**
   * Transitions the ECU into ISO-14229 Extended Diagnostic Session (`10 03`) under KOEO stationary interlock.
   */
  public async enterExtendedUdsSession(params: {
    executionSource: 'DIRECT_UI_CONFIRMATION' | 'VOICE_COMMAND' | 'AI_ASSISTANT' | 'BACKGROUND_TASK';
    explicitConfirmation: boolean;
  }): Promise<Elm327CommandResult> {
    return this.executeSafeUdsControl({
      serviceIdHex: '10',
      payloadHex: '03',
      executionSource: params.executionSource,
      explicitConfirmation: params.explicitConfirmation,
    });
  }

  /**
   * Safety-gated ISO-14229 active control executor (`0x10` extended session, `0x14`, `0x2F`, `0x31`).
   * Enforces KOEO stationary vehicle checks and direct UI confirmation before transmission.
   */
  public async executeSafeUdsControl(params: {
    serviceIdHex: '10' | '14' | '2F' | '31';
    payloadHex: string;
    executionSource: 'DIRECT_UI_CONFIRMATION' | 'VOICE_COMMAND' | 'AI_ASSISTANT' | 'BACKGROUND_TASK';
    explicitConfirmation: boolean;
  }): Promise<Elm327CommandResult> {
    const speedMetric = this.liveMetrics['010D'];
    const rpmMetric = this.liveMetrics['010C'];
    const gateService = params.serviceIdHex === '10' ? '31' : params.serviceIdHex;
    const safety = evaluateUdsActiveControlSafety({
      serviceIdHex: gateService,
      executionSource: params.executionSource,
      explicitConfirmation: params.explicitConfirmation,
      ignitionOn: (this.supplyVoltageV ?? 0) >= 10.5 || this.stateMachine.getState() === 'LIVE_DIAGNOSTICS',
      vehicleSpeedKmh: speedMetric?.status === 'AVAILABLE' && typeof speedMetric.value === 'number' ? speedMetric.value : 0,
      engineRpm: rpmMetric?.status === 'AVAILABLE' && typeof rpmMetric.value === 'number' ? rpmMetric.value : 0,
    });
    if (!safety.allowed) {
      throw new Error(safety.reason);
    }
    const cleanCmd = `${params.serviceIdHex}${params.payloadHex.replace(/[^0-9A-Fa-f]/g, '').toUpperCase()}`;
    return this.commandQueue.enqueue(cleanCmd, {
      timeoutMs: 3000,
      allowAuthorizedUdsControl: true,
    });
  }
}

export const sharedObdDiagnosticController = new ObdDiagnosticController();
