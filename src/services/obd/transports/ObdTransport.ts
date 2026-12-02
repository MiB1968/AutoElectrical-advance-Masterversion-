/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { createAdapterProfile } from '../ObdCapabilityRegistry';
import { encodeDtcCodeToHexPair } from '../ObdDtcDecoder';
import type { ObdAdapterProfile, ObdTransportType } from '../ObdTypes';

export interface ObdTransportAdapter {
  readonly transportType: ObdTransportType;
  connect(preferredProfile?: Partial<ObdAdapterProfile>): Promise<ObdAdapterProfile>;
  disconnect(reason?: string): Promise<void>;
  write(data: string): Promise<void>;
  onData(listener: (chunk: string) => void): () => void;
  onDisconnect(listener: (reason: string) => void): () => void;
  isConnected(): boolean;
  getActiveProfile(): ObdAdapterProfile | null;
}

/**
 * Single Active Session Transport Arbiter.
 * Prevents simultaneous active connections across Web Bluetooth BLE, Web Serial Classic,
 * or Native Classic Bridge from interleaving commands on the ELM327 command queue.
 */
export class ObdSingleSessionArbiter {
  private activeOwnerId: string | null = null;
  private activeAdapter: ObdTransportAdapter | null = null;

  public async acquireSession(
    ownerId: string,
    adapter: ObdTransportAdapter
  ): Promise<void> {
    if (this.activeAdapter && this.activeAdapter !== adapter && this.activeAdapter.isConnected()) {
      await this.activeAdapter.disconnect(
        `Preempted by new transport session (${ownerId})`
      );
    }
    this.activeOwnerId = ownerId;
    this.activeAdapter = adapter;
  }

  public releaseSession(ownerId: string): void {
    if (this.activeOwnerId === ownerId) {
      this.activeOwnerId = null;
      this.activeAdapter = null;
    }
  }

  public getActiveOwnerId(): string | null {
    return this.activeOwnerId;
  }

  public getActiveAdapter(): ObdTransportAdapter | null {
    return this.activeAdapter;
  }
}

export interface DeterministicElm327SimConfig {
  protocolCode?: string;
  protocolDescription?: string;
  supplyVoltageV?: number;
  rpm?: number;
  speedKmh?: number;
  coolantTempC?: number;
  intakeTempC?: number;
  engineLoadPct?: number;
  throttlePct?: number;
  mafGps?: number;
  mapKpa?: number;
  stftPct?: number;
  ltftPct?: number;
  oilTempC?: number;
  vin?: string;
  storedDtcs?: Array<[number, number]>;
  pendingDtcs?: Array<[number, number]>;
  permanentDtcs?: Array<[number, number]>;
  tcmStoredDtcs?: Array<[number, number]>;
  fragmentChunks?: boolean;
  includeSearchingPrefix?: boolean;
}

/**
 * Deterministic ELM327 Protocol Simulation Transport (`DETERMINISTIC_SIMULATION_ADAPTER`).
 * Used for software verification, automated test suites, and offline diagnostic rehearsal.
 * Never reported as physical vehicle hardware.
 */
export class DeterministicElm327SimulationTransport implements ObdTransportAdapter {
  public readonly transportType: ObdTransportType = 'DETERMINISTIC_SIMULATION_ADAPTER';
  private connected = false;
  private profile: ObdAdapterProfile | null = null;
  private headersEnabled = true;
  private spacesEnabled = false;
  private echoEnabled = false;
  private config: Required<DeterministicElm327SimConfig>;
  private readonly dataListeners = new Set<(chunk: string) => void>();
  private readonly disconnectListeners = new Set<(reason: string) => void>();

  constructor(initialConfig?: DeterministicElm327SimConfig) {
    this.config = {
      protocolCode: initialConfig?.protocolCode ?? 'A6',
      protocolDescription:
        initialConfig?.protocolDescription ?? 'AUTO, ISO 15765-4 (CAN 11/500)',
      supplyVoltageV: initialConfig?.supplyVoltageV ?? 14.18,
      rpm: initialConfig?.rpm ?? 848,
      speedKmh: initialConfig?.speedKmh ?? 0,
      coolantTempC: initialConfig?.coolantTempC ?? 88,
      intakeTempC: initialConfig?.intakeTempC ?? 32,
      engineLoadPct: initialConfig?.engineLoadPct ?? 21.2,
      throttlePct: initialConfig?.throttlePct ?? 14.5,
      mafGps: initialConfig?.mafGps ?? 3.45,
      mapKpa: initialConfig?.mapKpa ?? 34,
      stftPct: initialConfig?.stftPct ?? 1.56,
      ltftPct: initialConfig?.ltftPct ?? 3.12,
      oilTempC: initialConfig?.oilTempC ?? 94,
      vin: initialConfig?.vin ?? '1HGCM82633A004352',
      storedDtcs: initialConfig?.storedDtcs ?? [
        [0x01, 0x71], // P0171
        [0x03, 0x01], // P0301
      ],
      pendingDtcs: initialConfig?.pendingDtcs ?? [
        [0x03, 0x00], // P0300
      ],
      permanentDtcs: initialConfig?.permanentDtcs ?? [
        [0x04, 0x20], // P0420 (Permanent — cannot be cleared by Mode 04)
      ],
      tcmStoredDtcs: initialConfig?.tcmStoredDtcs ?? [
        [0x07, 0x00], // P0700 from TCM 7E9
      ],
      fragmentChunks: initialConfig?.fragmentChunks ?? false,
      includeSearchingPrefix: initialConfig?.includeSearchingPrefix ?? false,
    };
  }

  public updateSimulationParameters(partial: Partial<DeterministicElm327SimConfig>): void {
    this.config = {
      ...this.config,
      ...partial,
    };
  }

  public async connect(
    preferredProfile?: Partial<ObdAdapterProfile>
  ): Promise<ObdAdapterProfile> {
    this.connected = true;
    this.profile = createAdapterProfile({
      id: preferredProfile?.id || 'obd-sim-elm327-v23',
      name: preferredProfile?.name || 'Deterministic ELM327 Simulation Responder (Software Mode)',
      transportType: 'DETERMINISTIC_SIMULATION_ADAPTER',
      deviceIdentifier: 'SIM-ELM327-CAN-11-500',
      preferredProtocolCode: preferredProfile?.preferredProtocolCode || '0',
      elmVersion: 'ELM327 v2.3 (Deterministic Simulator)',
      lastSupplyVoltageV: this.config.supplyVoltageV,
    });
    return this.profile;
  }

  public async disconnect(reason = 'Simulation transport disconnected'): Promise<void> {
    if (!this.connected) return;
    this.connected = false;
    this.disconnectListeners.forEach((listener) => {
      try {
        listener(reason);
      } catch {
        // Ignore listener error
      }
    });
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getActiveProfile(): ObdAdapterProfile | null {
    return this.profile;
  }

  /**
   * Closed-loop bi-directional synchronization from Virtual Bench MNA solver into the simulated ECU:
   * updates live PID telemetry and stored/pending DTC tables so bench repairs reflect live on Mode 01/03/07 scans.
   */
  public syncFromBenchState(params: {
    supplyVoltageV?: number;
    rpm?: number;
    coolantTempC?: number;
    mapKpa?: number;
    throttlePct?: number;
    activeDtcCodes?: string[];
  }): void {
    if (typeof params.supplyVoltageV === 'number' && Number.isFinite(params.supplyVoltageV)) {
      this.config.supplyVoltageV = Math.max(0, Math.min(24, params.supplyVoltageV));
    }
    if (typeof params.rpm === 'number' && Number.isFinite(params.rpm)) {
      this.config.rpm = Math.max(0, Math.min(9000, params.rpm));
    }
    if (typeof params.coolantTempC === 'number' && Number.isFinite(params.coolantTempC)) {
      this.config.coolantTempC = Math.max(-40, Math.min(160, params.coolantTempC));
    }
    if (typeof params.mapKpa === 'number' && Number.isFinite(params.mapKpa)) {
      this.config.mapKpa = Math.max(10, Math.min(350, params.mapKpa));
    }
    if (typeof params.throttlePct === 'number' && Number.isFinite(params.throttlePct)) {
      this.config.throttlePct = Math.max(0, Math.min(100, params.throttlePct));
    }
    if (Array.isArray(params.activeDtcCodes)) {
      const encoded: Array<[number, number]> = [];
      for (const code of params.activeDtcCodes) {
        const pair = encodeDtcCodeToHexPair(code);
        if (pair) encoded.push(pair);
      }
      this.config.storedDtcs = encoded;
      this.config.pendingDtcs = encoded.slice(0, 2);
      this.config.tcmStoredDtcs = [];
    }
  }

  public onData(listener: (chunk: string) => void): () => void {
    this.dataListeners.add(listener);
    return () => {
      this.dataListeners.delete(listener);
    };
  }

  public onDisconnect(listener: (reason: string) => void): () => void {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  public async write(rawCommand: string): Promise<void> {
    if (!this.connected) {
      throw new Error('Simulation transport is not connected.');
    }
    const cmd = rawCommand.replace(/[\r\n\s]+/g, '').toUpperCase();
    const responseBody = this.buildCommandResponse(cmd);
    const fullPayload = `${this.echoEnabled ? `${cmd}\r` : ''}${responseBody}\r>`;

    if (this.config.fragmentChunks && fullPayload.length > 5) {
      const mid = Math.floor(fullPayload.length / 2);
      const part1 = fullPayload.slice(0, mid);
      const part2 = fullPayload.slice(mid);
      queueMicrotask(() => {
        this.emitChunk(part1);
        queueMicrotask(() => this.emitChunk(part2));
      });
    } else {
      queueMicrotask(() => this.emitChunk(fullPayload));
    }
  }

  private emitChunk(chunk: string): void {
    if (!this.connected) return;
    this.dataListeners.forEach((listener) => {
      try {
        listener(chunk);
      } catch {
        // Ignore subscriber error
      }
    });
  }

  private formatFrame(ecuHeader: string, payloadBytes: number[]): string {
    const sep = this.spacesEnabled ? ' ' : '';
    const pciByte = payloadBytes.length;
    const allBytes = this.headersEnabled ? [pciByte, ...payloadBytes] : payloadBytes;
    const hexBody = allBytes
      .map((b) => (b & 0xff).toString(16).toUpperCase().padStart(2, '0'))
      .join(sep);
    return this.headersEnabled ? `${ecuHeader}${sep}${hexBody}` : hexBody;
  }

  private buildCommandResponse(cmd: string): string {
    if (cmd === 'ATZ' || cmd === 'ATWS') {
      this.headersEnabled = false;
      this.spacesEnabled = true;
      this.echoEnabled = true;
      return 'ELM327 v2.3';
    }
    if (cmd === 'ATE0') {
      this.echoEnabled = false;
      return 'OK';
    }
    if (cmd === 'ATE1') {
      this.echoEnabled = true;
      return 'OK';
    }
    if (cmd === 'ATL0' || cmd === 'ATL1') return 'OK';
    if (cmd === 'ATS0') {
      this.spacesEnabled = false;
      return 'OK';
    }
    if (cmd === 'ATS1') {
      this.spacesEnabled = true;
      return 'OK';
    }
    if (cmd === 'ATH1') {
      this.headersEnabled = true;
      return 'OK';
    }
    if (cmd === 'ATH0') {
      this.headersEnabled = false;
      return 'OK';
    }
    if (cmd.startsWith('ATSP') || cmd.startsWith('ATTP') || cmd.startsWith('ATST') || cmd.startsWith('ATAT')) {
      return 'OK';
    }
    if (cmd === 'ATI') return 'ELM327 v2.3';
    if (cmd === 'ATRV') return `${this.config.supplyVoltageV.toFixed(1)}V`;
    if (cmd === 'ATDP') return this.config.protocolDescription;
    if (cmd === 'ATDPN') return this.config.protocolCode;

    // Mode 01 Supported PID bitmaps
    if (cmd === '0100') {
      // Supports 01, 03, 04, 05, 06, 07, 0B, 0C, 0D, 0E, 0F, 10, 11, 14, 15, 20
      const frame = this.formatFrame('7E8', [0x41, 0x00, 0xbf, 0xbf, 0xa8, 0x91]);
      return this.config.includeSearchingPrefix ? `SEARCHING...\r${frame}` : frame;
    }
    if (cmd === '0120') {
      // Supports 22, 23, 24, 2F, 33, 40
      return this.formatFrame('7E8', [0x41, 0x20, 0x70, 0x02, 0x20, 0x01]);
    }
    if (cmd === '0140') {
      // Supports 42, 46, 51, 5C
      return this.formatFrame('7E8', [0x41, 0x40, 0x44, 0x00, 0x80, 0x10]);
    }

    // Mode 01 Live PIDs
    if (cmd === '0101') {
      const count = this.config.storedDtcs.length + this.config.tcmStoredDtcs.length;
      const byteA = count > 0 ? 0x80 | (count & 0x7f) : 0x00;
      return this.formatFrame('7E8', [0x41, 0x01, byteA, 0x07, 0x65, 0x00]);
    }
    if (cmd === '0103') {
      return this.formatFrame('7E8', [0x41, 0x03, 0x02, 0x00]);
    }
    if (cmd === '0104') {
      const a = Math.round((this.config.engineLoadPct * 255) / 100);
      return this.formatFrame('7E8', [0x41, 0x04, a]);
    }
    if (cmd === '0105') {
      return this.formatFrame('7E8', [0x41, 0x05, Math.round(this.config.coolantTempC + 40)]);
    }
    if (cmd === '0106') {
      const a = Math.round((this.config.stftPct * 128) / 100 + 128);
      return this.formatFrame('7E8', [0x41, 0x06, a]);
    }
    if (cmd === '0107') {
      const a = Math.round((this.config.ltftPct * 128) / 100 + 128);
      return this.formatFrame('7E8', [0x41, 0x07, a]);
    }
    if (cmd === '010B') {
      return this.formatFrame('7E8', [0x41, 0x0b, Math.round(this.config.mapKpa)]);
    }
    if (cmd === '010C') {
      const scaled = Math.round(this.config.rpm * 4);
      return this.formatFrame('7E8', [0x41, 0x0c, (scaled >> 8) & 0xff, scaled & 0xff]);
    }
    if (cmd === '010D') {
      return this.formatFrame('7E8', [0x41, 0x0d, Math.round(this.config.speedKmh)]);
    }
    if (cmd === '010E') {
      return this.formatFrame('7E8', [0x41, 0x0e, Math.round((12.5 + 64) * 2)]);
    }
    if (cmd === '010F') {
      return this.formatFrame('7E8', [0x41, 0x0f, Math.round(this.config.intakeTempC + 40)]);
    }
    if (cmd === '0110') {
      const scaled = Math.round(this.config.mafGps * 100);
      return this.formatFrame('7E8', [0x41, 0x10, (scaled >> 8) & 0xff, scaled & 0xff]);
    }
    if (cmd === '0111') {
      const a = Math.round((this.config.throttlePct * 255) / 100);
      return this.formatFrame('7E8', [0x41, 0x11, a]);
    }
    if (cmd === '0114') {
      return this.formatFrame('7E8', [0x41, 0x14, Math.round(0.72 * 200), 0x80]);
    }
    if (cmd === '0115') {
      return this.formatFrame('7E8', [0x41, 0x15, Math.round(0.66 * 200), 0xff]);
    }
    if (cmd === '0122') {
      const raw = Math.round(320 / 0.079);
      return this.formatFrame('7E8', [0x41, 0x22, (raw >> 8) & 0xff, raw & 0xff]);
    }
    if (cmd === '0123') {
      const raw = Math.round(3200 / 10);
      return this.formatFrame('7E8', [0x41, 0x23, (raw >> 8) & 0xff, raw & 0xff]);
    }
    if (cmd === '0124') {
      // Lambda = 1.000 => raw = 32768 (0x8000)
      return this.formatFrame('7E8', [0x41, 0x24, 0x80, 0x00, 0x80, 0x00]);
    }
    if (cmd === '012F') {
      return this.formatFrame('7E8', [0x41, 0x2f, Math.round((68 * 255) / 100)]);
    }
    if (cmd === '0133') {
      return this.formatFrame('7E8', [0x41, 0x33, 101]);
    }
    if (cmd === '0142') {
      const mv = Math.round(this.config.supplyVoltageV * 1000);
      return this.formatFrame('7E8', [0x41, 0x42, (mv >> 8) & 0xff, mv & 0xff]);
    }
    if (cmd === '0146') {
      return this.formatFrame('7E8', [0x41, 0x46, 27 + 40]);
    }
    if (cmd === '0151') {
      return this.formatFrame('7E8', [0x41, 0x51, 0x01]);
    }
    if (cmd === '015C') {
      return this.formatFrame('7E8', [0x41, 0x5c, Math.round(this.config.oilTempC + 40)]);
    }

    // Mode 02 Freeze-Frame Queries (e.g. 020200, 020C00, 020500)
    if (cmd.startsWith('02') && cmd.length === 6) {
      const pidHex = cmd.slice(2, 4);
      const frameNum = Number.parseInt(cmd.slice(4, 6), 16) || 0;
      const triggerPair = this.config.storedDtcs[0] ?? [0x00, 0x00];
      if (pidHex === '02') {
        return this.formatFrame('7E8', [0x42, 0x02, frameNum, triggerPair[0], triggerPair[1]]);
      }
      if (pidHex === '0C') {
        const scaled = Math.round(2150 * 4);
        return this.formatFrame('7E8', [0x42, 0x0c, frameNum, (scaled >> 8) & 0xff, scaled & 0xff]);
      }
      if (pidHex === '0D') {
        return this.formatFrame('7E8', [0x42, 0x0d, frameNum, 64]);
      }
      if (pidHex === '05') {
        return this.formatFrame('7E8', [0x42, 0x05, frameNum, 91 + 40]);
      }
      if (pidHex === '04') {
        return this.formatFrame('7E8', [0x42, 0x04, frameNum, Math.round((48.5 * 255) / 100)]);
      }
      if (pidHex === '11') {
        return this.formatFrame('7E8', [0x42, 0x11, frameNum, Math.round((28.0 * 255) / 100)]);
      }
      if (pidHex === '0B') {
        return this.formatFrame('7E8', [0x42, 0x0b, frameNum, 58]);
      }
      if (pidHex === '06') {
        return this.formatFrame('7E8', [0x42, 0x06, frameNum, Math.round((14.8 * 128) / 100 + 128)]);
      }
      if (pidHex === '07') {
        return this.formatFrame('7E8', [0x42, 0x07, frameNum, Math.round((18.2 * 128) / 100 + 128)]);
      }
      return 'NO DATA';
    }

    // Mode 03 Stored DTCs (Multi-ECU response: 7E8 ECM + 7E9 TCM)
    if (cmd === '03') {
      const lines: string[] = [];
      const ecmBytes: number[] = [0x43, this.config.storedDtcs.length];
      for (const pair of this.config.storedDtcs) {
        ecmBytes.push(pair[0], pair[1]);
      }
      lines.push(this.formatFrame('7E8', ecmBytes));

      if (this.config.tcmStoredDtcs.length > 0) {
        const tcmBytes: number[] = [0x43, this.config.tcmStoredDtcs.length];
        for (const pair of this.config.tcmStoredDtcs) {
          tcmBytes.push(pair[0], pair[1]);
        }
        lines.push(this.formatFrame('7E9', tcmBytes));
      }
      return lines.join('\r');
    }

    // Mode 07 Pending DTCs
    if (cmd === '07') {
      const ecmBytes: number[] = [0x47, this.config.pendingDtcs.length];
      for (const pair of this.config.pendingDtcs) {
        ecmBytes.push(pair[0], pair[1]);
      }
      return this.formatFrame('7E8', ecmBytes);
    }

    // Mode 0A Permanent DTCs (Not cleared by Mode 04!)
    if (cmd === '0A') {
      const ecmBytes: number[] = [0x4a, this.config.permanentDtcs.length];
      for (const pair of this.config.permanentDtcs) {
        ecmBytes.push(pair[0], pair[1]);
      }
      return this.formatFrame('7E8', ecmBytes);
    }

    // Mode 04 Clear Stored & Pending DTCs + Freeze-Frame (Permanent Mode 0A remains!)
    if (cmd === '04') {
      this.config.storedDtcs = [];
      this.config.pendingDtcs = [];
      this.config.tcmStoredDtcs = [];
      return this.formatFrame('7E8', [0x44]);
    }

    // Mode 06 Monitor Test Results (ISO-TP 10-byte payload: 6 bytes in First Frame + 4 bytes + pad in CF 21)
    if (cmd === '0601' || cmd === '0621') {
      const mid = Number.parseInt(cmd.slice(2, 4), 16);
      const midHex = mid.toString(16).toUpperCase().padStart(2, '0');
      return `7E8100A46${midHex}010A0190\r7E821006403E8000000`;
    }

    // Mode 09 PID 02 (17-character VIN ISO-TP Multiframe)
    if (cmd === '0902') {
      const vinBytes = Array.from(this.config.vin.padEnd(17, '0').slice(0, 17)).map((c) =>
        c.charCodeAt(0)
      );
      const ff = [0x10, 0x14, 0x49, 0x02, 0x01, ...vinBytes.slice(0, 3)];
      const cf1 = [0x21, ...vinBytes.slice(3, 10)];
      const cf2 = [0x22, ...vinBytes.slice(10, 17)];
      const toHex = (arr: number[]) =>
        arr.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
      return `7E8${toHex(ff)}\r7E8${toHex(cf1)}\r7E8${toHex(cf2)}`;
    }

    // Mode 09 PID 04 (CALID)
    if (cmd === '0904') {
      const calBytes = Array.from('37805-RAA-A53000').map((c) => c.charCodeAt(0));
      const ff = [0x10, 0x13, 0x49, 0x04, 0x01, ...calBytes.slice(0, 3)];
      const cf1 = [0x21, ...calBytes.slice(3, 10)];
      const cf2 = [0x22, ...calBytes.slice(10, 16), 0x00];
      const toHex = (arr: number[]) =>
        arr.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
      return `7E8${toHex(ff)}\r7E8${toHex(cf1)}\r7E8${toHex(cf2)}`;
    }

    // Mode 09 PID 06 (CVN)
    if (cmd === '0906') {
      return this.formatFrame('7E8', [0x49, 0x06, 0x01, 0x17, 0x91, 0xbc, 0x82]);
    }

    // Mode 09 PID 0A (ECU Name)
    if (cmd === '090A') {
      const nameBytes = Array.from('ECM-EngineControl').map((c) => c.charCodeAt(0));
      const ff = [0x10, 0x14, 0x49, 0x0a, 0x01, ...nameBytes.slice(0, 3)];
      const cf1 = [0x21, ...nameBytes.slice(3, 10)];
      const cf2 = [0x22, ...nameBytes.slice(10, 17)];
      const toHex = (arr: number[]) =>
        arr.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
      return `7E8${toHex(ff)}\r7E8${toHex(cf1)}\r7E8${toHex(cf2)}`;
    }

    // ISO-14229 UDS Services
    if (cmd === '1003') {
      return this.formatFrame('7E8', [0x50, 0x03, 0x00, 0x32, 0x01, 0xf4]);
    }
    if (cmd === '1001') {
      return this.formatFrame('7E8', [0x50, 0x01, 0x00, 0x32, 0x01, 0xf4]);
    }
    if (cmd === '3E00') {
      return this.formatFrame('7E8', [0x7e, 0x00]);
    }
    if (cmd === '22F190') {
      const vinBytes = Array.from(this.config.vin.padEnd(17, '0').slice(0, 17)).map((c) =>
        c.charCodeAt(0)
      );
      const ff = [0x10, 0x14, 0x62, 0xf1, 0x90, ...vinBytes.slice(0, 3)];
      const cf1 = [0x21, ...vinBytes.slice(3, 10)];
      const cf2 = [0x22, ...vinBytes.slice(10, 17)];
      const toHex = (arr: number[]) =>
        arr.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
      return `7E8${toHex(ff)}\r7E8${toHex(cf1)}\r7E8${toHex(cf2)}`;
    }
    if (cmd === '22F187') {
      const pnBytes = Array.from('89661-02K40').map((c) => c.charCodeAt(0));
      const ff = [0x10, 0x0e, 0x62, 0xf1, 0x87, ...pnBytes.slice(0, 3)];
      const cf1 = [0x21, ...pnBytes.slice(3, 10)];
      const cf2 = [0x22, pnBytes[10], 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
      const toHex = (arr: number[]) =>
        arr.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
      return `7E8${toHex(ff)}\r7E8${toHex(cf1)}\r7E8${toHex(cf2)}`;
    }
    if (cmd.startsWith('1902')) {
      const udsBytes: number[] = [0x59, 0x02, 0xff];
      for (const pair of this.config.storedDtcs.slice(0, 3)) {
        udsBytes.push(pair[0], pair[1], 0x00, 0x09);
      }
      return this.formatFrame('7E8', udsBytes);
    }

    return 'NO DATA';
  }
}
