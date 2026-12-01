/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { BLUETOOTH_CLASSIC_SPP_UUID, createAdapterProfile } from '../ObdCapabilityRegistry';
import type { ObdAdapterProfile, ObdTransportType } from '../ObdTypes';
import type { ObdTransportAdapter } from './ObdTransport';

export interface AndroidNativeClassicObdBridge {
  connectClassicSpp: (options: {
    uuid: string;
    preferredAddress?: string;
  }) => Promise<{ deviceName: string; macAddress: string }>;
  disconnectClassicSpp: () => Promise<void>;
  writeClassicSpp: (payload: string) => Promise<void>;
  subscribeClassicSppData: (cb: (chunk: string) => void) => () => void;
  subscribeClassicSppDisconnect: (cb: (reason: string) => void) => () => void;
}

/**
 * Android Bluetooth Classic SPP Native Bridge Adapter Hook (`NATIVE_CLASSIC_BRIDGE`).
 * On Android browsers, Web Bluetooth only supports BLE GATT and Web Serial does not expose
 * Bluetooth Classic RFCOMM/SPP. This transport integrates with an injected Android native host
 * bridge (`window.AutoElectricNativeObdBridge`) while reporting an accurate capability boundary
 * when running in a standalone mobile web browser.
 */
export class NativeClassicBridgeTransport implements ObdTransportAdapter {
  public readonly transportType: ObdTransportType = 'NATIVE_CLASSIC_BRIDGE';
  private connected = false;
  private activeProfile: ObdAdapterProfile | null = null;
  private unsubscribeBridgeData: (() => void) | null = null;
  private unsubscribeBridgeDisconnect: (() => void) | null = null;
  private readonly dataListeners = new Set<(chunk: string) => void>();
  private readonly disconnectListeners = new Set<(reason: string) => void>();

  private getNativeBridge(): AndroidNativeClassicObdBridge | null {
    if (typeof window === 'undefined') return null;
    const candidate = (
      window as unknown as {
        AutoElectricNativeObdBridge?: AndroidNativeClassicObdBridge;
      }
    ).AutoElectricNativeObdBridge;
    return candidate && typeof candidate.connectClassicSpp === 'function' ? candidate : null;
  }

  public isBridgeInjected(): boolean {
    return this.getNativeBridge() !== null;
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
    const bridge = this.getNativeBridge();
    if (!bridge) {
      throw new Error(
        'Android Bluetooth Classic SPP (RFCOMM UUID 00001101-0000-1000-8000-00805F9B34FB) requires the native Android RFCOMM bridge or a Windows PC with a paired virtual COM port. For browser-direct connection on Android, select Web Bluetooth BLE with a dual-mode or BLE OBD-II adapter.'
      );
    }

    const deviceInfo = await bridge.connectClassicSpp({
      uuid: BLUETOOTH_CLASSIC_SPP_UUID,
      preferredAddress: preferredProfile?.deviceIdentifier,
    });

    this.connected = true;
    this.unsubscribeBridgeData = bridge.subscribeClassicSppData((chunk) => {
      this.dataListeners.forEach((listener) => {
        try {
          listener(chunk);
        } catch {
          // Ignore listener error
        }
      });
    });

    this.unsubscribeBridgeDisconnect = bridge.subscribeClassicSppDisconnect((reason) => {
      this.connected = false;
      this.cleanupSubscriptions();
      this.disconnectListeners.forEach((listener) => {
        try {
          listener(reason);
        } catch {
          // Ignore listener error
        }
      });
    });

    this.activeProfile = createAdapterProfile({
      id: preferredProfile?.id,
      name: deviceInfo.deviceName || preferredProfile?.name || 'Android Classic SPP OBD-II',
      transportType: 'NATIVE_CLASSIC_BRIDGE',
      deviceIdentifier: deviceInfo.macAddress || 'ANDROID-SPP-DEVICE',
      preferredProtocolCode: preferredProfile?.preferredProtocolCode || '0',
    });

    return this.activeProfile;
  }

  public async write(data: string): Promise<void> {
    const bridge = this.getNativeBridge();
    if (!this.connected || !bridge) {
      throw new Error('Android Native Classic SPP bridge is not connected.');
    }
    await bridge.writeClassicSpp(data);
  }

  public async disconnect(reason = 'User disconnected Android Classic SPP bridge'): Promise<void> {
    const bridge = this.getNativeBridge();
    const wasConnected = this.connected;
    this.connected = false;
    this.cleanupSubscriptions();

    if (bridge) {
      await bridge.disconnectClassicSpp().catch(() => {});
    }

    if (wasConnected) {
      this.disconnectListeners.forEach((listener) => {
        try {
          listener(reason);
        } catch {
          // Ignore subscriber error
        }
      });
    }
  }

  private cleanupSubscriptions(): void {
    if (this.unsubscribeBridgeData) {
      this.unsubscribeBridgeData();
      this.unsubscribeBridgeData = null;
    }
    if (this.unsubscribeBridgeDisconnect) {
      this.unsubscribeBridgeDisconnect();
      this.unsubscribeBridgeDisconnect = null;
    }
  }
}
