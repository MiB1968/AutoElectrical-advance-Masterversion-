/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export type ObdConnectionState =
  | 'DISCONNECTED'
  | 'BLUETOOTH_CONNECTING'
  | 'BLUETOOTH_CONNECTED'
  | 'ADAPTER_INITIALIZING'
  | 'ADAPTER_READY'
  | 'PROTOCOL_DETECTING'
  | 'ECU_CONNECTING'
  | 'ECU_RESPONDING'
  | 'LIVE_DIAGNOSTICS'
  | 'RECONNECTING'
  | 'ERROR';

export type ObdTransportType =
  | 'WEB_BLUETOOTH_BLE'
  | 'WEB_SERIAL_CLASSIC_SPP'
  | 'NATIVE_CLASSIC_BRIDGE'
  | 'WEB_USB_J2534_BRIDGE'
  | 'DETERMINISTIC_SIMULATION_ADAPTER';

export type ObdValueStatus =
  | 'AVAILABLE'
  | 'UNSUPPORTED'
  | 'NO_RESPONSE'
  | 'STALE'
  | 'INVALID'
  | 'NOT_YET_QUERIED';

export interface ObdValue<T> {
  status: ObdValueStatus;
  value?: T;
  unit?: string;
  rawHex?: string;
  ecuHeader?: string;
  timestamp: number;
}

export type ObdPollingTier = 'FAST' | 'MEDIUM' | 'SLOW';

export type ObdStandardProtocolNumber = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

export type ObdProtocolCode =
  | '0'
  | ObdStandardProtocolNumber
  | `A${ObdStandardProtocolNumber}`
  | 'OBDONUDS_SAE_J1979_2'
  | 'HEAVY_DUTY_SAE_J1939'
  | 'MANUFACTURER_PROPRIETARY'
  | 'UNKNOWN';

export interface ObdProtocolInfo {
  rawCode: string;
  normalizedNumber: ObdStandardProtocolNumber | null;
  isAutoDetected: boolean;
  name: string;
  family: 'SAE_J1850' | 'ISO_9141_2' | 'ISO_14230_4_KWP' | 'ISO_15765_4_CAN' | 'UNSUPPORTED_SCOPE' | 'UNKNOWN';
  canAddressBits?: 11 | 29;
  baudRateKbps?: number;
  isSupportedStandardObd2: boolean;
  unsupportedReason?: string;
}

export interface ObdBleGattProfile {
  id: string;
  label: string;
  serviceUuid: string;
  writeCharacteristicUuid: string;
  notifyCharacteristicUuid: string;
  usesWriteWithoutResponse?: boolean;
}

export interface ObdAdapterProfile {
  id: string;
  name: string;
  transportType: ObdTransportType;
  deviceIdentifier: string;
  bleServiceUuid?: string;
  bleWriteCharacteristicUuid?: string;
  bleNotifyCharacteristicUuid?: string;
  serialBaudRate?: number;
  serialPortHint?: string;
  preferredProtocolCode: string;
  elmVersion?: string;
  lastSupplyVoltageV?: number;
  lastConnectedAtMs: number;
  connectionSuccessCount: number;
}

export interface ObdNegativeResponseInfo {
  serviceIdHex: string;
  nrcHex: string;
  description: string;
}

export interface ObdEcuParsedFrame {
  ecuHeader: string;
  ecuRoleLabel: string;
  modeHex: string;
  pidHex?: string;
  dataBytes: number[];
  rawLine: string;
  isMultiframe: boolean;
  negativeResponse?: ObdNegativeResponseInfo;
  timestamp: number;
}

export type Elm327AdapterStatusToken =
  | 'OK'
  | 'SEARCHING'
  | 'NO_DATA'
  | 'UNABLE_TO_CONNECT'
  | 'BUS_INIT_ERROR'
  | 'CAN_ERROR'
  | 'STOPPED'
  | 'BUFFER_FULL'
  | 'ACT_ALERT'
  | 'LP_ALERT'
  | 'UNKNOWN_COMMAND'
  | 'DATA_RESPONSE'
  | 'EMPTY';

export interface Elm327CommandResult {
  command: string;
  rawResponse: string;
  cleanedLines: string[];
  statusToken: Elm327AdapterStatusToken;
  ecuFrames: ObdEcuParsedFrame[];
  negativeResponses?: Array<ObdNegativeResponseInfo & { ecuHeader: string }>;
  latencyMs: number;
  timestamp: number;
}

export type ObdPidKey =
  | '0100'
  | '0101'
  | '0103'
  | '0104'
  | '0105'
  | '0106'
  | '0107'
  | '010B'
  | '010C'
  | '010D'
  | '010E'
  | '010F'
  | '0110'
  | '0111'
  | '0114'
  | '0115'
  | '0120'
  | '0122'
  | '0123'
  | '0124'
  | '012F'
  | '0133'
  | '0140'
  | '0142'
  | '0146'
  | '0151'
  | '015C';

export interface ObdPidDefinition {
  pidHex: string;
  modeHex: '01';
  key: ObdPidKey;
  name: string;
  shortLabel: string;
  unit: string;
  dataBytesCount: number;
  pollingTier: ObdPollingTier;
  minValue: number;
  maxValue: number;
  precision: number;
  decode: (bytes: number[]) => number | string;
}

export type ObdDtcMode = '03' | '07' | '0A';

export type ObdDtcCategory = 'POWERTRAIN' | 'CHASSIS' | 'BODY' | 'NETWORK';

export type ObdDtcSeverity = 'CRITICAL' | 'WARNING' | 'ADVISORY';

export interface ObdDtcRecord {
  code: string;
  mode: ObdDtcMode;
  modeLabel: 'STORED' | 'PENDING' | 'PERMANENT';
  category: ObdDtcCategory;
  isGenericSae: boolean;
  ecuHeader: string;
  ecuRoleLabel: string;
  severity: ObdDtcSeverity;
  description: string;
  commonCauses: string[];
  recommendedChecks: string[];
  clearedByMode04: boolean;
  rawHexPair: string;
  detectedAtMs: number;
}

export interface ObdFreezeFrameSnapshot {
  frameNumber: number;
  frameHex: string;
  triggerDtc: string | null;
  ecuHeader: string;
  capturedAtMs: number;
  metrics: Record<string, ObdValue<number | string>>;
}

export interface ObdMode06MonitorResult {
  testIdHex: string;
  componentIdHex: string;
  monitorName: string;
  measuredValue: number;
  minLimit: number;
  maxLimit: number;
  unit: string;
  passed: boolean;
  ecuHeader: string;
}

export interface ObdMode09VehicleInfo {
  vin: ObdValue<string>;
  calibrationIds: string[];
  calibrationVerificationNumbers: string[];
  ecuNames: Record<string, string>;
  queriedAtMs: number;
}

export interface Mode04PreClearSnapshot {
  snapshotId: string;
  sessionId: string;
  adapterId: string;
  vehicleSignature: string;
  storedDtcs: ObdDtcRecord[];
  pendingDtcs: ObdDtcRecord[];
  permanentDtcs: ObdDtcRecord[];
  freezeFrames: ObdFreezeFrameSnapshot[];
  capturedAtMs: number;
}

export type Mode04ExecutionOrigin = 'DIRECT_UI_CONFIRMATION';

export interface Mode04AuthorizationToken {
  tokenId: string;
  userId: string;
  operatorRole: 'TRIAL_ACTIVE' | 'ADMIN';
  sessionId: string;
  adapterId: string;
  vehicleSignature: string;
  preClearSnapshotId: string;
  typedConfirmation: 'CLEAR';
  warningsAcknowledged: boolean;
  origin: Mode04ExecutionOrigin;
  issuedAtMs: number;
  expiresAtMs: number;
  consumed: boolean;
  invalidatedReason?: string;
}

export interface Mode04ClearAuditRecord {
  auditId: string;
  userId: string;
  operatorRole: 'TRIAL_ACTIVE' | 'ADMIN';
  sessionId: string;
  adapterId: string;
  vehicleSignature: string;
  preClearSnapshotId: string;
  preClearDtcCodes: string[];
  postClearStoredDtcCodes: string[];
  postClearPendingDtcCodes: string[];
  postClearPermanentDtcCodes: string[];
  mode04RawResponse: string;
  verificationPassed: boolean;
  executedAtMs: number;
}

export interface ObdRawFrameEntry {
  seq: number;
  direction: 'TX' | 'RX';
  payload: string;
  timestampMs: number;
}

export interface ObdFrameLogChunk {
  chunkId: string;
  sessionId: string;
  chunkIndex: number;
  entryCount: number;
  byteEstimate: number;
  entries: ObdRawFrameEntry[];
  createdAtMs: number;
}

export interface ObdDiagnosticSessionRecord {
  id: string;
  ownerId: string;
  title: string;
  adapterId: string;
  adapterName: string;
  transportType: ObdTransportType;
  protocolCode: string;
  protocolName: string;
  vehicleManufacturer?: string;
  vehicleModel?: string;
  redactedVinMask?: string;
  supplyVoltageV: number | null;
  storedDtcCount: number;
  pendingDtcCount: number;
  permanentDtcCount: number;
  storedDtcs: ObdDtcRecord[];
  pendingDtcs: ObdDtcRecord[];
  permanentDtcs: ObdDtcRecord[];
  freezeFrames: ObdFreezeFrameSnapshot[];
  latestLiveMetrics: Record<string, ObdValue<number | string>>;
  mode04AuditCount: number;
  frameChunkCount: number;
  startedAtMs: number;
  updatedAtMs: number;
  schemaVersion: 2;
}

export interface ObdAiDiagnosticPayload {
  sessionTitle: string;
  protocolName: string;
  vehicleContextLabel: string;
  supplyVoltageV: number | null;
  storedDtcs: Array<{
    code: string;
    ecuHeader: string;
    ecuRoleLabel: string;
    description: string;
  }>;
  pendingDtcs: Array<{
    code: string;
    ecuHeader: string;
    description: string;
  }>;
  permanentDtcs: Array<{
    code: string;
    ecuHeader: string;
    description: string;
  }>;
  freezeFrameSummary: Array<{
    frameNumber: number;
    triggerDtc: string | null;
    metrics: Record<string, string>;
  }>;
  availableLiveMetrics: Record<string, string>;
  unsupportedOrMissingPids: string[];
}

export interface ObdReadinessMonitorStatus {
  name: string;
  supported: boolean;
  complete: boolean;
}

export interface ObdReadinessSummary {
  milOn: boolean;
  dtcCount: number;
  sparkOrCompression: 'SPARK' | 'COMPRESSION';
  monitors: ObdReadinessMonitorStatus[];
}

export type UdsSessionType = 'DEFAULT' | 'PROGRAMMING' | 'EXTENDED';

export interface UdsDtcStatusFlags {
  testFailed: boolean;
  testFailedThisOperationCycle: boolean;
  pendingDtc: boolean;
  confirmedDtc: boolean;
  warningIndicatorRequested: boolean;
}

export interface UdsDiagnosticDtcRecord {
  code: string;
  statusByteHex: string;
  flags: UdsDtcStatusFlags;
  ecuHeader: string;
}

export interface UdsSafetyDecision {
  allowed: boolean;
  reason: string;
  requiresKoeoStationary: boolean;
}
