/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { ObdAdapterProfile, ObdBleGattProfile, ObdTransportType } from './ObdTypes';

/**
 * Multi-Profile BLE GATT Service & Characteristic Catalog for Dual-Mode and BLE OBD-II Adapters.
 * Never hardcode a single vendor UUID: real ELM327 BLE clones and professional adapters use
 * different GATT services and TX/RX characteristic pairs.
 */
export const OBD_BLE_GATT_PROFILES: readonly ObdBleGattProfile[] = [
  {
    id: 'elm327-fff0',
    label: 'Standard ELM327 BLE / Vgate iCar Pro (0xFFF0)',
    serviceUuid: '0000fff0-0000-1000-8000-00805f9b34fb',
    writeCharacteristicUuid: '0000fff2-0000-1000-8000-00805f9b34fb',
    notifyCharacteristicUuid: '0000fff1-0000-1000-8000-00805f9b34fb',
    usesWriteWithoutResponse: true,
  },
  {
    id: 'elm327-ffe0',
    label: 'HM-10 / Viecar / Generic UART BLE (0xFFE0)',
    serviceUuid: '0000ffe0-0000-1000-8000-00805f9b34fb',
    writeCharacteristicUuid: '0000ffe1-0000-1000-8000-00805f9b34fb',
    notifyCharacteristicUuid: '0000ffe1-0000-1000-8000-00805f9b34fb',
    usesWriteWithoutResponse: true,
  },
  {
    id: 'nordic-nus',
    label: 'Nordic UART Service (NUS / OBDLink CX Compatible)',
    serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    writeCharacteristicUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
    notifyCharacteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
    usesWriteWithoutResponse: false,
  },
  {
    id: 'microchip-iss',
    label: 'Microchip Transparent UART / Veepeak BLE+ (0x18F0 / 49535343)',
    serviceUuid: '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    writeCharacteristicUuid: '49535343-8841-43f4-a8d4-ecbe34729bb3',
    notifyCharacteristicUuid: '49535343-1e4d-4bd9-ba61-23c647249616',
    usesWriteWithoutResponse: false,
  },
  {
    id: 'telit-sps',
    label: 'Telit / StonBT Serial Port Service (0xFEF0)',
    serviceUuid: '0000fef0-0000-1000-8000-00805f9b34fb',
    writeCharacteristicUuid: '0000fef2-0000-1000-8000-00805f9b34fb',
    notifyCharacteristicUuid: '0000fef1-0000-1000-8000-00805f9b34fb',
    usesWriteWithoutResponse: false,
  },
] as const;

export const BLUETOOTH_CLASSIC_SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';

export const SUPPORTED_SERIAL_BAUD_RATES = [38400, 115200, 9600, 57600, 500000] as const;

export function getAllKnownBleServiceUuids(): string[] {
  return OBD_BLE_GATT_PROFILES.map((profile) => profile.serviceUuid);
}

export function findBleProfileByServiceUuid(serviceUuid: string): ObdBleGattProfile | undefined {
  const normalized = serviceUuid.trim().toLowerCase();
  return OBD_BLE_GATT_PROFILES.find(
    (profile) =>
      profile.serviceUuid.toLowerCase() === normalized ||
      (normalized.length === 4 && profile.serviceUuid.toLowerCase().startsWith(`0000${normalized}-`))
  );
}

export interface BrowserObdTransportSupportMatrix {
  webBluetoothBleAvailable: boolean;
  webSerialClassicAvailable: boolean;
  webUsbJ2534Available: boolean;
  nativeClassicBridgeAvailable: boolean;
  deterministicSimulationAvailable: true;
  platformSummary: string;
  limitations: string[];
}

export function detectBrowserObdTransportSupport(): BrowserObdTransportSupportMatrix {
  const hasNavigator = typeof navigator !== 'undefined';
  const webBluetoothBleAvailable =
    hasNavigator &&
    'bluetooth' in navigator &&
    typeof (navigator as unknown as { bluetooth?: { requestDevice?: unknown } }).bluetooth
      ?.requestDevice === 'function';

  const webSerialClassicAvailable =
    hasNavigator &&
    'serial' in navigator &&
    typeof (navigator as unknown as { serial?: { requestPort?: unknown } }).serial
      ?.requestPort === 'function';

  const webUsbJ2534Available =
    hasNavigator &&
    'usb' in navigator &&
    typeof (navigator as unknown as { usb?: { requestDevice?: unknown } }).usb
      ?.requestDevice === 'function';

  const hasWindow = typeof window !== 'undefined';
  const nativeClassicBridgeAvailable =
    hasWindow &&
    typeof (
      window as unknown as {
        AutoElectricNativeObdBridge?: { connectClassicSpp?: unknown };
      }
    ).AutoElectricNativeObdBridge?.connectClassicSpp === 'function';

  const limitations: string[] = [];
  if (!webBluetoothBleAvailable) {
    limitations.push(
      'Web Bluetooth BLE is unavailable in this browser context. Use Chrome/Edge on Android or Windows over HTTPS/localhost.'
    );
  }
  if (!webSerialClassicAvailable) {
    limitations.push(
      'Web Serial (Bluetooth Classic virtual COM port) is unavailable in this browser context. On Android browsers, Web Serial does not expose RFCOMM Bluetooth Classic SPP without a native bridge.'
    );
  }
  if (!webUsbJ2534Available) {
    limitations.push(
      'WebUSB (SAE J2534 PassThru VCI Bridge) is unavailable in this browser context or blocked by Permissions-Policy.'
    );
  }

  let platformSummary = 'Standard Browser Environment';
  if (webBluetoothBleAvailable && webSerialClassicAvailable && webUsbJ2534Available) {
    platformSummary = 'Desktop Chromium (Web Bluetooth BLE + Web Serial COM + WebUSB J2534)';
  } else if (webBluetoothBleAvailable && webSerialClassicAvailable) {
    platformSummary = 'Desktop Chromium (Web Bluetooth BLE + Web Serial Bluetooth Classic COM)';
  } else if (webBluetoothBleAvailable && !webSerialClassicAvailable) {
    platformSummary = nativeClassicBridgeAvailable
      ? 'Android Native Hybrid (Web Bluetooth BLE + Native Classic SPP Bridge)'
      : 'Mobile Chromium (Web Bluetooth BLE Active; Classic SPP requires Native Bridge)';
  }

  return {
    webBluetoothBleAvailable,
    webSerialClassicAvailable,
    webUsbJ2534Available,
    nativeClassicBridgeAvailable,
    deterministicSimulationAvailable: true,
    platformSummary,
    limitations,
  };
}

export function createAdapterProfile(input: {
  id?: string;
  name: string;
  transportType: ObdTransportType;
  deviceIdentifier: string;
  bleServiceUuid?: string;
  bleWriteCharacteristicUuid?: string;
  bleNotifyCharacteristicUuid?: string;
  serialBaudRate?: number;
  serialPortHint?: string;
  preferredProtocolCode?: string;
  elmVersion?: string;
  lastSupplyVoltageV?: number;
}): ObdAdapterProfile {
  const now = Date.now();
  const safeId =
    input.id ||
    `obd-adapter-${input.transportType.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${input.deviceIdentifier
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 48)}`;

  return {
    id: safeId,
    name: input.name.trim() || 'OBD-II Adapter',
    transportType: input.transportType,
    deviceIdentifier: input.deviceIdentifier,
    bleServiceUuid: input.bleServiceUuid,
    bleWriteCharacteristicUuid: input.bleWriteCharacteristicUuid,
    bleNotifyCharacteristicUuid: input.bleNotifyCharacteristicUuid,
    serialBaudRate: input.serialBaudRate ?? 38400,
    serialPortHint: input.serialPortHint,
    preferredProtocolCode: input.preferredProtocolCode || '0',
    elmVersion: input.elmVersion,
    lastSupplyVoltageV: input.lastSupplyVoltageV,
    lastConnectedAtMs: now,
    connectionSuccessCount: 1,
  };
}
