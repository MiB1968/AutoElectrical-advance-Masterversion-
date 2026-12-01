/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { createAdapterProfile } from '../ObdCapabilityRegistry';
import type { ObdAdapterProfile, ObdTransportType } from '../ObdTypes';
import type { ObdTransportAdapter } from './ObdTransport';

interface WebSerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array> | null;
  writable?: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: string };
}

/**
 * Windows / Desktop Web Serial Transport for Bluetooth Classic SPP (RFCOMM Virtual COM Port)
 * and USB/Serial ELM327 OBD-II Adapters.
 */
export class WebSerialClassicTransport implements ObdTransportAdapter {
  public readonly transportType: ObdTransportType = 'WEB_SERIAL_CLASSIC_SPP';
  private port: WebSerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private connected = false;
  private activeProfile: ObdAdapterProfile | null = null;
  private readonly dataListeners = new Set<(chunk: string) => void>();
  private readonly disconnectListeners = new Set<(reason: string) => void>();
  private readonly textDecoder = new TextDecoder('utf-8');
  private readonly textEncoder = new TextEncoder();

  public isConnected(): boolean {
    return this.connected && this.port !== null;
  }

  public getActiveProfile(): ObdAdapterProfile | null {
    return this.activeProfile;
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

  public async connect(
    preferredProfile?: Partial<ObdAdapterProfile>
  ): Promise<ObdAdapterProfile> {
    if (
      typeof navigator === 'undefined' ||
      !('serial' in navigator) ||
      typeof (
        navigator as unknown as {
          serial?: { requestPort?: () => Promise<WebSerialPortLike> };
        }
      ).serial?.requestPort !== 'function'
    ) {
      throw new Error(
        'Web Serial API is not available in this browser. On Windows, use Chrome or Edge over HTTPS/localhost and pair the Bluetooth Classic OBD-II adapter in Windows Bluetooth Settings to create an outgoing COM port.'
      );
    }

    const serial = (
      navigator as unknown as {
        serial: { requestPort: () => Promise<WebSerialPortLike> };
      }
    ).serial;

    const port = await serial.requestPort();
    const baudRate = preferredProfile?.serialBaudRate || 38400;
    await port.open({ baudRate });

    this.port = port;
    this.connected = true;

    const info = typeof port.getInfo === 'function' ? port.getInfo() : {};
    const deviceIdentifier = info.usbVendorId
      ? `COM-VID-${info.usbVendorId.toString(16)}-PID-${(info.usbProductId ?? 0).toString(16)}`
      : `BT-SPP-COM-${baudRate}`;

    this.activeProfile = createAdapterProfile({
      id: preferredProfile?.id,
      name: preferredProfile?.name || `Bluetooth Classic SPP / Serial (${baudRate} baud)`,
      transportType: 'WEB_SERIAL_CLASSIC_SPP',
      deviceIdentifier,
      serialBaudRate: baudRate,
      serialPortHint: preferredProfile?.serialPortHint || 'Windows Outgoing RFCOMM COM Port',
      preferredProtocolCode: preferredProfile?.preferredProtocolCode || '0',
    });

    void this.startReadLoop();
    return this.activeProfile;
  }

  private async startReadLoop(): Promise<void> {
    if (!this.port?.readable) return;
    try {
      this.reader = this.port.readable.getReader();
      while (this.connected && this.reader) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          const chunk = this.textDecoder.decode(value, { stream: true });
          if (chunk) {
            this.dataListeners.forEach((listener) => {
              try {
                listener(chunk);
              } catch {
                // Ignore subscriber error
              }
            });
          }
        }
      }
    } catch (err) {
      if (this.connected) {
        const msg = err instanceof Error ? err.message : String(err);
        await this.disconnect(`Serial stream read error: ${msg}`);
      }
    } finally {
      if (this.reader) {
        try {
          this.reader.releaseLock();
        } catch {
          // Ignore lock release error
        }
        this.reader = null;
      }
    }
  }

  public async write(data: string): Promise<void> {
    if (!this.isConnected() || !this.port?.writable) {
      throw new Error('Web Serial OBD-II transport is not connected.');
    }
    const writer = this.port.writable.getWriter();
    try {
      await writer.write(this.textEncoder.encode(data));
    } finally {
      writer.releaseLock();
    }
  }

  public async disconnect(reason = 'User disconnected Web Serial transport'): Promise<void> {
    if (!this.connected && !this.port) return;
    this.connected = false;

    try {
      if (this.reader) {
        await this.reader.cancel().catch(() => {});
        try {
          this.reader.releaseLock();
        } catch {
          // Ignore lock error
        }
        this.reader = null;
      }
      if (this.port) {
        await this.port.close().catch(() => {});
      }
    } finally {
      this.port = null;
      this.disconnectListeners.forEach((listener) => {
        try {
          listener(reason);
        } catch {
          // Ignore subscriber error
        }
      });
    }
  }
}
