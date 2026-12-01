/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  createAdapterProfile,
  getAllKnownBleServiceUuids,
  OBD_BLE_GATT_PROFILES,
} from '../ObdCapabilityRegistry';
import type { ObdAdapterProfile, ObdTransportType } from '../ObdTypes';
import type { ObdTransportAdapter } from './ObdTransport';

interface WebBluetoothCharacteristicLike {
  uuid: string;
  properties?: {
    write?: boolean;
    writeWithoutResponse?: boolean;
    notify?: boolean;
    indicate?: boolean;
  };
  startNotifications: () => Promise<WebBluetoothCharacteristicLike>;
  stopNotifications?: () => Promise<WebBluetoothCharacteristicLike>;
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
  value?: DataView;
}

interface WebBluetoothServiceLike {
  uuid: string;
  getCharacteristic: (uuid: string) => Promise<WebBluetoothCharacteristicLike>;
  getCharacteristics: () => Promise<WebBluetoothCharacteristicLike[]>;
}

interface WebBluetoothGattServerLike {
  connected: boolean;
  connect: () => Promise<WebBluetoothGattServerLike>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<WebBluetoothServiceLike>;
  getPrimaryServices: () => Promise<WebBluetoothServiceLike[]>;
}

interface WebBluetoothDeviceLike {
  id: string;
  name?: string;
  gatt?: WebBluetoothGattServerLike;
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
}

/**
 * Web Bluetooth BLE Transport for Dual-Mode and BLE ELM327 OBD-II Adapters
 * (Android Chrome + Windows Chrome/Edge).
 * Supports multi-profile service/characteristic UUID discovery and fragmented GATT notification forwarding.
 */
export class WebBluetoothBleTransport implements ObdTransportAdapter {
  public readonly transportType: ObdTransportType = 'WEB_BLUETOOTH_BLE';
  private device: WebBluetoothDeviceLike | null = null;
  private server: WebBluetoothGattServerLike | null = null;
  private writeCharacteristic: WebBluetoothCharacteristicLike | null = null;
  private notifyCharacteristic: WebBluetoothCharacteristicLike | null = null;
  private activeProfile: ObdAdapterProfile | null = null;
  private readonly dataListeners = new Set<(chunk: string) => void>();
  private readonly disconnectListeners = new Set<(reason: string) => void>();
  private readonly textDecoder = new TextDecoder('utf-8');
  private readonly textEncoder = new TextEncoder();

  private readonly boundNotificationHandler = (event: Event) => {
    const target = event.target as unknown as WebBluetoothCharacteristicLike | null;
    if (!target?.value) return;
    const chunk = this.textDecoder.decode(target.value);
    if (chunk) {
      this.dataListeners.forEach((listener) => {
        try {
          listener(chunk);
        } catch {
          // Ignore subscriber error
        }
      });
    }
  };

  private readonly boundGattDisconnectHandler = () => {
    this.cleanupHandles();
    this.disconnectListeners.forEach((listener) => {
      try {
        listener('BLE GATT server disconnected unexpectedly');
      } catch {
        // Ignore subscriber error
      }
    });
  };

  public isConnected(): boolean {
    return Boolean(this.server?.connected && this.writeCharacteristic);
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
      !('bluetooth' in navigator) ||
      typeof (
        navigator as unknown as {
          bluetooth?: { requestDevice?: (opts: unknown) => Promise<WebBluetoothDeviceLike> };
        }
      ).bluetooth?.requestDevice !== 'function'
    ) {
      throw new Error(
        'Web Bluetooth API is not available in this browser. Use Chrome or Edge on Android or Windows over HTTPS/localhost.'
      );
    }

    const bt = (
      navigator as unknown as {
        bluetooth: { requestDevice: (opts: unknown) => Promise<WebBluetoothDeviceLike> };
      }
    ).bluetooth;

    const optionalServices = Array.from(
      new Set([
        ...getAllKnownBleServiceUuids(),
        ...(preferredProfile?.bleServiceUuid ? [preferredProfile.bleServiceUuid] : []),
      ])
    );

    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices,
    });

    if (!device.gatt) {
      throw new Error('Selected Bluetooth device does not expose a GATT server.');
    }

    this.device = device;
    device.addEventListener('gattserverdisconnected', this.boundGattDisconnectHandler);

    const server = await device.gatt.connect();
    this.server = server;

    // Discover matching BLE service and write/notify characteristic pair
    const resolved = await this.discoverServiceAndCharacteristics(server, preferredProfile);
    this.writeCharacteristic = resolved.writeChar;
    this.notifyCharacteristic = resolved.notifyChar;

    await this.notifyCharacteristic.startNotifications();
    this.notifyCharacteristic.addEventListener(
      'characteristicvaluechanged',
      this.boundNotificationHandler
    );

    this.activeProfile = createAdapterProfile({
      id: preferredProfile?.id,
      name: device.name || preferredProfile?.name || 'BLE OBD-II Adapter',
      transportType: 'WEB_BLUETOOTH_BLE',
      deviceIdentifier: device.id || device.name || 'ble-obd-device',
      bleServiceUuid: resolved.serviceUuid,
      bleWriteCharacteristicUuid: resolved.writeChar.uuid,
      bleNotifyCharacteristicUuid: resolved.notifyChar.uuid,
      preferredProtocolCode: preferredProfile?.preferredProtocolCode || '0',
    });

    return this.activeProfile;
  }

  private async discoverServiceAndCharacteristics(
    server: WebBluetoothGattServerLike,
    preferredProfile?: Partial<ObdAdapterProfile>
  ): Promise<{
    serviceUuid: string;
    writeChar: WebBluetoothCharacteristicLike;
    notifyChar: WebBluetoothCharacteristicLike;
  }> {
    // 1. Try remembered profile UUIDs first if provided
    if (
      preferredProfile?.bleServiceUuid &&
      preferredProfile?.bleWriteCharacteristicUuid &&
      preferredProfile?.bleNotifyCharacteristicUuid
    ) {
      try {
        const svc = await server.getPrimaryService(preferredProfile.bleServiceUuid);
        const writeChar = await svc.getCharacteristic(
          preferredProfile.bleWriteCharacteristicUuid
        );
        const notifyChar = await svc.getCharacteristic(
          preferredProfile.bleNotifyCharacteristicUuid
        );
        return {
          serviceUuid: svc.uuid,
          writeChar,
          notifyChar,
        };
      } catch {
        // Fall through to multi-profile discovery catalog
      }
    }

    // 2. Iterate through known OBD_BLE_GATT_PROFILES
    for (const candidate of OBD_BLE_GATT_PROFILES) {
      try {
        const svc = await server.getPrimaryService(candidate.serviceUuid);
        const writeChar = await svc.getCharacteristic(candidate.writeCharacteristicUuid);
        const notifyChar = await svc.getCharacteristic(candidate.notifyCharacteristicUuid);
        return {
          serviceUuid: svc.uuid,
          writeChar,
          notifyChar,
        };
      } catch {
        // Continue to next known profile
      }
    }

    // 3. Dynamic primary service & characteristic property inspection fallback
    const services = await server.getPrimaryServices();
    for (const svc of services) {
      try {
        const chars = await svc.getCharacteristics();
        const writeChar = chars.find(
          (c) => c.properties?.write || c.properties?.writeWithoutResponse
        );
        const notifyChar = chars.find(
          (c) => c.properties?.notify || c.properties?.indicate
        );
        if (writeChar && notifyChar) {
          return {
            serviceUuid: svc.uuid,
            writeChar,
            notifyChar,
          };
        }
      } catch {
        // Continue scanning remaining services
      }
    }

    throw new Error(
      'Unable to locate compatible ELM327 BLE UART write/notify GATT characteristics on the selected device.'
    );
  }

  public async write(data: string): Promise<void> {
    if (!this.isConnected() || !this.writeCharacteristic) {
      throw new Error('BLE OBD-II transport is not connected.');
    }

    const bytes = this.textEncoder.encode(data);
    const char = this.writeCharacteristic;

    if (
      char.properties?.writeWithoutResponse &&
      typeof char.writeValueWithoutResponse === 'function'
    ) {
      await char.writeValueWithoutResponse(bytes);
    } else if (typeof char.writeValueWithResponse === 'function') {
      await char.writeValueWithResponse(bytes);
    } else if (typeof char.writeValue === 'function') {
      await char.writeValue(bytes);
    } else {
      throw new Error('BLE write characteristic does not support write operations.');
    }
  }

  public async disconnect(reason = 'User disconnected BLE transport'): Promise<void> {
    const wasConnected = Boolean(this.server?.connected || this.device);
    try {
      if (this.notifyCharacteristic) {
        this.notifyCharacteristic.removeEventListener(
          'characteristicvaluechanged',
          this.boundNotificationHandler
        );
        if (typeof this.notifyCharacteristic.stopNotifications === 'function') {
          await this.notifyCharacteristic.stopNotifications().catch(() => {});
        }
      }
      if (this.device) {
        this.device.removeEventListener(
          'gattserverdisconnected',
          this.boundGattDisconnectHandler
        );
      }
      if (this.server?.connected) {
        this.server.disconnect();
      }
    } finally {
      this.cleanupHandles();
      if (wasConnected) {
        this.disconnectListeners.forEach((listener) => {
          try {
            listener(reason);
          } catch {
            // Ignore listener error
          }
        });
      }
    }
  }

  private cleanupHandles(): void {
    this.writeCharacteristic = null;
    this.notifyCharacteristic = null;
    this.server = null;
    this.device = null;
  }
}
