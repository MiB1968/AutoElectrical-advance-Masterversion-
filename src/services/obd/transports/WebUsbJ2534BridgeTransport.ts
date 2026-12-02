/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { createAdapterProfile } from '../ObdCapabilityRegistry';
import type { ObdAdapterProfile, ObdTransportType } from '../ObdTypes';
import type { ObdTransportAdapter } from './ObdTransport';

export interface J2534HostBridge {
  openChannel: (options?: {
    deviceName?: string;
    baudRate?: number;
  }) => Promise<{ deviceName: string; deviceId: string }>;
  closeChannel: () => Promise<void>;
  sendPassThru: (payload: string) => Promise<void>;
  subscribePassThruData: (cb: (chunk: string) => void) => () => void;
  subscribePassThruDisconnect: (cb: (reason: string) => void) => () => void;
}

/**
 * WebUSB / SAE J2534 PassThru VCI Bridge Transport (`WEB_USB_J2534_BRIDGE`).
 * Connects either to an injected local J2534 desktop bridge (`window.AutoElectricJ2534Bridge`)
 * or claims a WebUSB bulk endpoint pair for VCI hardware interfaces (e.g., Tactrix OpenPort / DrewTech / VXDIAG).
 */
export class WebUsbJ2534BridgeTransport implements ObdTransportAdapter {
  public readonly transportType: ObdTransportType = 'WEB_USB_J2534_BRIDGE';
  private connected = false;
  private activeProfile: ObdAdapterProfile | null = null;
  private usbDevice: {
    close?: () => Promise<void>;
    releaseInterface?: (iface: number) => Promise<void>;
    transferOut?: (ep: number, data: BufferSource) => Promise<unknown>;
    transferIn?: (ep: number, length: number) => Promise<{ data?: DataView }>;
  } | null = null;
  private usbInterfaceNumber = 0;
  private usbOutEndpoint = 1;
  private usbInEndpoint = 1;
  private readingUsb = false;
  private unsubscribeBridgeData: (() => void) | null = null;
  private unsubscribeBridgeDisconnect: (() => void) | null = null;
  private readonly dataListeners = new Set<(chunk: string) => void>();
  private readonly disconnectListeners = new Set<(reason: string) => void>();
  private readonly textEncoder = new TextEncoder();
  private readonly textDecoder = new TextDecoder();

  private getJ2534HostBridge(): J2534HostBridge | null {
    if (typeof window === 'undefined') return null;
    const candidate = (
      window as unknown as { AutoElectricJ2534Bridge?: J2534HostBridge }
    ).AutoElectricJ2534Bridge;
    return candidate && typeof candidate.openChannel === 'function' ? candidate : null;
  }

  public isConnected(): boolean {
    return this.connected;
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
    const j2534Bridge = this.getJ2534HostBridge();
    if (j2534Bridge) {
      const opened = await j2534Bridge.openChannel({
        deviceName: preferredProfile?.name,
        baudRate: preferredProfile?.serialBaudRate || 500_000,
      });
      this.unsubscribeBridgeData = j2534Bridge.subscribePassThruData((chunk) => {
        this.dataListeners.forEach((cb) => cb(chunk));
      });
      this.unsubscribeBridgeDisconnect = j2534Bridge.subscribePassThruDisconnect((reason) => {
        this.handleUnexpectedDisconnect(reason);
      });
      this.connected = true;
      this.activeProfile = createAdapterProfile({
        id: preferredProfile?.id,
        name: opened.deviceName || 'SAE J2534 PassThru VCI',
        transportType: 'WEB_USB_J2534_BRIDGE',
        deviceIdentifier: opened.deviceId || 'J2534-USB-0',
        serialBaudRate: preferredProfile?.serialBaudRate || 500_000,
        preferredProtocolCode: preferredProfile?.preferredProtocolCode || '0',
      });
      return this.activeProfile;
    }

    const nav = typeof navigator !== 'undefined' ? (navigator as unknown as {
      usb?: {
        requestDevice: (opts: { filters: Array<{ vendorId?: number }> }) => Promise<{
          productName?: string;
          serialNumber?: string;
          vendorId: number;
          productId: number;
          open: () => Promise<void>;
          close: () => Promise<void>;
          selectConfiguration: (cfg: number) => Promise<void>;
          claimInterface: (iface: number) => Promise<void>;
          releaseInterface: (iface: number) => Promise<void>;
          transferOut: (ep: number, data: BufferSource) => Promise<unknown>;
          transferIn: (ep: number, length: number) => Promise<{ data?: DataView }>;
          configuration?: {
            interfaces?: Array<{
              interfaceNumber: number;
              alternates?: Array<{
                endpoints?: Array<{ direction: 'in' | 'out'; endpointNumber: number }>;
              }>;
            }>;
          };
        }>;
      };
    }) : undefined;

    if (!nav?.usb || typeof nav.usb.requestDevice !== 'function') {
      throw new Error(
        'WebUSB / J2534 PassThru requires a Chromium desktop/Android browser with WebUSB support or the local AutoElectric J2534 VCI bridge.'
      );
    }

    const device = await nav.usb.requestDevice({ filters: [{}] });
    await device.open();
    if (!device.configuration) {
      await device.selectConfiguration(1);
    }
    const iface = device.configuration?.interfaces?.[0];
    this.usbInterfaceNumber = iface?.interfaceNumber ?? 0;
    await device.claimInterface(this.usbInterfaceNumber);

    const endpoints = iface?.alternates?.[0]?.endpoints ?? [];
    this.usbOutEndpoint = endpoints.find((e) => e.direction === 'out')?.endpointNumber ?? 1;
    this.usbInEndpoint = endpoints.find((e) => e.direction === 'in')?.endpointNumber ?? 1;

    this.usbDevice = device;
    this.connected = true;
    this.activeProfile = createAdapterProfile({
      id: preferredProfile?.id,
      name: device.productName || 'WebUSB SAE J2534 VCI',
      transportType: 'WEB_USB_J2534_BRIDGE',
      deviceIdentifier:
        device.serialNumber ||
        `USB-${device.vendorId.toString(16)}:${device.productId.toString(16)}`,
      preferredProtocolCode: preferredProfile?.preferredProtocolCode || '0',
    });
    void this.pumpUsbReadLoop();
    return this.activeProfile;
  }

  private async pumpUsbReadLoop(): Promise<void> {
    if (this.readingUsb || !this.usbDevice?.transferIn) return;
    this.readingUsb = true;
    try {
      while (this.connected && this.usbDevice?.transferIn) {
        const res = await this.usbDevice.transferIn(this.usbInEndpoint, 256);
        if (res?.data && res.data.byteLength > 0) {
          const decoded = this.textDecoder.decode(res.data);
          if (decoded) {
            this.dataListeners.forEach((cb) => cb(decoded));
          }
        }
      }
    } catch (err: unknown) {
      if (this.connected) {
        this.handleUnexpectedDisconnect(
          err instanceof Error ? err.message : 'WebUSB VCI connection lost'
        );
      }
    } finally {
      this.readingUsb = false;
    }
  }

  public async write(data: string): Promise<void> {
    if (!this.connected) {
      throw new Error('WebUSB / J2534 transport is not connected.');
    }
    const bridge = this.getJ2534HostBridge();
    if (bridge) {
      await bridge.sendPassThru(data);
      return;
    }
    if (!this.usbDevice?.transferOut) {
      throw new Error('WebUSB bulk OUT endpoint is unavailable.');
    }
    await this.usbDevice.transferOut(this.usbOutEndpoint, this.textEncoder.encode(data));
  }

  public async disconnect(reason = 'Disconnected by technician'): Promise<void> {
    const wasConnected = this.connected;
    this.connected = false;
    this.readingUsb = false;
    try {
      this.unsubscribeBridgeData?.();
      this.unsubscribeBridgeDisconnect?.();
    } catch {
      // Ignore cleanup errors
    }
    this.unsubscribeBridgeData = null;
    this.unsubscribeBridgeDisconnect = null;

    const bridge = this.getJ2534HostBridge();
    if (bridge) {
      try {
        await bridge.closeChannel();
      } catch {
        // Ignore bridge close errors
      }
    }

    if (this.usbDevice) {
      try {
        await this.usbDevice.releaseInterface?.(this.usbInterfaceNumber);
        await this.usbDevice.close?.();
      } catch {
        // Ignore USB close errors
      }
      this.usbDevice = null;
    }

    if (wasConnected) {
      this.disconnectListeners.forEach((cb) => cb(reason));
    }
  }

  private handleUnexpectedDisconnect(reason: string): void {
    this.connected = false;
    this.readingUsb = false;
    this.disconnectListeners.forEach((cb) => cb(reason));
  }
}
