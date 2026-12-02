/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bluetooth,
  Bot,
  Box,
  Cpu,
  Database,
  KeyRound,
  Lock,
  Play,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  Sliders,
  Square,
  Terminal,
  Usb,
  Wifi,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTrialAccess } from '../../context/TrialAccessContext';
import { maskVinForPersistence } from '../../services/ai/privacyFilter';
import { detectBrowserObdTransportSupport } from '../../services/obd/ObdCapabilityRegistry';
import type {
  UdsDecodedDidResult,
  UdsDecodedDtcListResult,
} from '../../services/obd/UdsDiagnosticService';
import {
  sharedObdDiagnosticController,
  type ObdDiagnosticControllerSnapshot,
} from '../../services/obd/ObdDiagnosticController';
import { MODE04_REQUIRED_WARNINGS } from '../../services/obd/ObdSafetyAuthorization';
import {
  buildPrivacySafeObdAiPayload,
  listMode04ClearAuditRecords,
  listRememberedAdapterProfiles,
  listSavedObdDiagnosticSessions,
} from '../../services/obd/ObdPersistenceService';
import {
  OBD_PID_CATALOG,
  TELEMETRY_PID_KEYS,
} from '../../services/obd/ObdPidDecoder';
import { STANDARD_ELM327_PROTOCOLS } from '../../services/obd/ObdProtocolDetector';
import {
  buildDtcBenchReplayPayload,
  buildFreezeFrameBenchReplayPayload,
  buildLiveTelemetrySyncPayload,
  resolveDtcToBenchMapping,
  type ObdBenchReplayDestination,
  type ObdBenchReplayPayload,
} from '../../services/obd/ObdBenchReplayBridge';
import type {
  Mode04ClearAuditRecord,
  ObdAdapterProfile,
  ObdConnectionState,
  ObdDiagnosticSessionRecord,
  ObdDtcRecord,
  ObdFreezeFrameSnapshot,
  ObdPidKey,
  ObdTransportType,
  ObdValue,
  ObdValueStatus,
} from '../../services/obd/ObdTypes';

export interface ObdDiagnosticCenterViewProps {
  selectedVehicleLabel?: string;
  onSendToAiCoach?: (prompt: string) => void;
  onSearchDtcInKnowledge?: (code: string, description: string) => void;
  onReplayOnVirtualBench?: (payload: ObdBenchReplayPayload) => void;
}

type ObdWorkspaceSubTab =
  | 'LIVE_TELEMETRY'
  | 'DTC_CENTER'
  | 'FREEZE_VEHICLE_INFO'
  | 'FRAME_LOG_HISTORY';

const STATE_BADGE_STYLES: Record<
  ObdConnectionState,
  { label: string; className: string; dotClass: string }
> = {
  DISCONNECTED: {
    label: 'DISCONNECTED',
    className: 'border-[#384550] bg-[#18222C] text-[#AEB9C4]',
    dotClass: 'bg-[#8795A2]',
  },
  BLUETOOTH_CONNECTING: {
    label: 'TRANSPORT CONNECTING',
    className: 'border-[#6D9FC4]/60 bg-[#1B2A38] text-[#B9D6EC]',
    dotClass: 'bg-[#6D9FC4] animate-pulse',
  },
  BLUETOOTH_CONNECTED: {
    label: 'LINK ESTABLISHED',
    className: 'border-[#6D9FC4]/60 bg-[#1B2A38] text-[#B9D6EC]',
    dotClass: 'bg-[#6D9FC4]',
  },
  ADAPTER_INITIALIZING: {
    label: 'ELM327 INIT (ATZ..ATH1)',
    className: 'border-[#D2A052]/65 bg-[#2A2318] text-[#E8C98C]',
    dotClass: 'bg-[#D2A052] animate-pulse',
  },
  ADAPTER_READY: {
    label: 'ADAPTER READY',
    className: 'border-[#4D9A78]/55 bg-[#192D26] text-[#9ED4BC]',
    dotClass: 'bg-[#4D9A78]',
  },
  PROTOCOL_DETECTING: {
    label: 'PROTOCOL DETECTING',
    className: 'border-[#D2A052]/65 bg-[#2A2318] text-[#E8C98C]',
    dotClass: 'bg-[#D2A052] animate-pulse',
  },
  ECU_CONNECTING: {
    label: 'ECU HANDSHAKE (0100)',
    className: 'border-[#6D9FC4]/65 bg-[#1B2A38] text-[#B9D6EC]',
    dotClass: 'bg-[#6D9FC4] animate-pulse',
  },
  ECU_RESPONDING: {
    label: 'ECU RESPONDING',
    className: 'border-[#4D9A78]/65 bg-[#192D26] text-[#9ED4BC]',
    dotClass: 'bg-[#4D9A78]',
  },
  LIVE_DIAGNOSTICS: {
    label: 'LIVE DIAGNOSTICS',
    className: 'border-[#4D9A78]/85 bg-[#192D26] text-[#9ED4BC]',
    dotClass: 'bg-[#4D9A78] animate-ping',
  },
  RECONNECTING: {
    label: 'RECONNECTING',
    className: 'border-[#D2A052]/75 bg-[#2A2318] text-[#E8C98C]',
    dotClass: 'bg-[#D2A052] animate-pulse',
  },
  ERROR: {
    label: 'LINK FAULT / ERROR',
    className: 'border-[#CF6464]/75 bg-[#2D1A1E] text-[#F0CACA]',
    dotClass: 'bg-[#CF6464]',
  },
};

const QUALITY_BADGE_STYLES: Record<
  ObdValueStatus,
  { label: string; className: string }
> = {
  AVAILABLE: {
    label: 'AVAILABLE',
    className: 'border-[#4D9A78]/60 bg-[#192D26] text-[#9ED4BC]',
  },
  UNSUPPORTED: {
    label: 'UNSUPPORTED',
    className: 'border-[#384550] bg-[#18222C] text-[#8795A2]',
  },
  NO_RESPONSE: {
    label: 'NO DATA',
    className: 'border-[#D2A052]/60 bg-[#2A2318] text-[#E8C98C]',
  },
  STALE: {
    label: 'STALE',
    className: 'border-[#D2A052]/60 bg-[#2A2318] text-[#E8C98C]',
  },
  INVALID: {
    label: 'INVALID HEX',
    className: 'border-[#CF6464]/65 bg-[#2D1A1E] text-[#F0CACA]',
  },
  NOT_YET_QUERIED: {
    label: 'PENDING POLL',
    className: 'border-[#384550] bg-[#18222C] text-[#AEB9C4]',
  },
};

const TRANSPORT_LABELS: Record<ObdTransportType, string> = {
  WEB_BLUETOOTH_BLE: 'Web Bluetooth BLE (GATT)',
  WEB_SERIAL_CLASSIC_SPP: 'Web Serial Classic SPP (COM)',
  NATIVE_CLASSIC_BRIDGE: 'Android Native Classic SPP Bridge',
  WEB_USB_J2534_BRIDGE: 'WebUSB / SAE J2534 PassThru VCI',
  DETERMINISTIC_SIMULATION_ADAPTER: 'Deterministic ELM327 Software Responder',
};

function formatPidDisplayValue(entry: ObdValue<number | string> | undefined): string {
  if (!entry || entry.status !== 'AVAILABLE' || entry.value === undefined) {
    return '---';
  }
  if (typeof entry.value === 'number') {
    return Number.isInteger(entry.value)
      ? String(entry.value)
      : entry.value.toFixed(2).replace(/\.00$/, '.0');
  }
  return String(entry.value);
}

export const ObdDiagnosticCenterView: React.FC<ObdDiagnosticCenterViewProps> = ({
  selectedVehicleLabel = 'Universal OBD-II Vehicle Target',
  onSendToAiCoach,
  onSearchDtcInKnowledge,
  onReplayOnVirtualBench,
}) => {
  const { user: googleUser } = useAuth();
  const { accessMode, openAccessModal } = useTrialAccess();
  const [snapshot, setSnapshot] = useState<ObdDiagnosticControllerSnapshot>(() =>
    sharedObdDiagnosticController.getSnapshot()
  );
  const [activeSubTab, setActiveSubTab] = useState<ObdWorkspaceSubTab>('LIVE_TELEMETRY');
  const [selectedTransport, setSelectedTransport] =
    useState<ObdTransportType>('DETERMINISTIC_SIMULATION_ADAPTER');
  const [preferredProtocol, setPreferredProtocol] = useState<string>('0');
  const [ecuFilter, setEcuFilter] = useState<string>('ALL');
  const [selectedFreezeFrameNumber, setSelectedFreezeFrameNumber] = useState<number>(0);

  // Simulation controls for deterministic bench verification
  const [simRpm, setSimRpm] = useState<number>(848);
  const [simSpeedKmh, setSimSpeedKmh] = useState<number>(0);
  const [simCoolantC, setSimCoolantC] = useState<number>(88);
  const [simVoltageV, setSimVoltageV] = useState<number>(14.18);

  // Saved history & remembered adapters
  const [rememberedAdapters, setRememberedAdapters] = useState<ObdAdapterProfile[]>([]);
  const [savedSessions, setSavedSessions] = useState<ObdDiagnosticSessionRecord[]>([]);
  const [auditRecords, setAuditRecords] = useState<Mode04ClearAuditRecord[]>([]);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const opSeqRef = useRef<number>(0);

  // UDS ISO-14229 Enhanced Diagnostics State (0x22 DID / 0x19 Ext DTC / 0x2F Safe KOEO Control)
  const [udsDidHex, setUdsDidHex] = useState<string>('F190');
  const [udsDidResult, setUdsDidResult] = useState<UdsDecodedDidResult | null>(null);
  const [udsDtcResult, setUdsDtcResult] = useState<UdsDecodedDtcListResult | null>(null);
  const [udsControlConfirmed, setUdsControlConfirmed] = useState<boolean>(false);
  const [udsControlFeedback, setUdsControlFeedback] = useState<string | null>(null);

  // Mode 04 Safety Gate Modal State
  const [isMode04ModalOpen, setIsMode04ModalOpen] = useState<boolean>(false);
  const [preClearSnapshotId, setPreClearSnapshotId] = useState<string | null>(null);
  const [warningsAcknowledged, setWarningsAcknowledged] = useState<boolean>(false);
  const [typedClearConfirmation, setTypedClearConfirmation] = useState<string>('');
  const [mode04Feedback, setMode04Feedback] = useState<{
    tone: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const browserCapabilities = useMemo(() => detectBrowserObdTransportSupport(), []);

  const refreshLocalPersistenceLists = useCallback(async () => {
    const [adapters, sessions, audits] = await Promise.all([
      listRememberedAdapterProfiles(),
      listSavedObdDiagnosticSessions(googleUser?.uid),
      listMode04ClearAuditRecords(),
    ]);
    setRememberedAdapters(adapters);
    setSavedSessions(sessions);
    setAuditRecords(audits);
  }, [googleUser?.uid]);

  useEffect(() => {
    const unsub = sharedObdDiagnosticController.subscribe(setSnapshot);
    void refreshLocalPersistenceLists();
    return unsub;
  }, [refreshLocalPersistenceLists]);

  // Reset Mode 04 modal transient token state if connection drops
  useEffect(() => {
    if (
      snapshot.connectionState !== 'ECU_RESPONDING' &&
      snapshot.connectionState !== 'LIVE_DIAGNOSTICS'
    ) {
      setPreClearSnapshotId(null);
      setTypedClearConfirmation('');
      setWarningsAcknowledged(false);
    }
  }, [snapshot.connectionState]);

  const isConnected =
    snapshot.connectionState === 'ECU_RESPONDING' ||
    snapshot.connectionState === 'LIVE_DIAGNOSTICS' ||
    snapshot.connectionState === 'ADAPTER_READY';

  const handleConnect = async () => {
    const myOp = ++opSeqRef.current;
    setIsBusy(true);
    setStatusFeedback(null);
    try {
      const nextSnap = await sharedObdDiagnosticController.connectAndInitialize(
        selectedTransport,
        { preferredProtocolCode: preferredProtocol }
      );
      if (myOp !== opSeqRef.current) return;
      await refreshLocalPersistenceLists();
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        `Connected via ${TRANSPORT_LABELS[selectedTransport]} · Protocol ${
          nextSnap.protocolInfo?.name || 'Auto'
        }`
      );
    } catch (error) {
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        error instanceof Error ? error.message : 'Failed to connect to OBD-II adapter.'
      );
    } finally {
      if (myOp === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  };

  const handleDisconnect = async () => {
    const myOp = ++opSeqRef.current;
    setIsBusy(true);
    try {
      await sharedObdDiagnosticController.disconnect();
      if (myOp !== opSeqRef.current) return;
      setUdsDidResult(null);
      setUdsDtcResult(null);
      setUdsControlFeedback(null);
      setStatusFeedback(
        'Adapter disconnected. Any active Mode 04 authorization tokens invalidated.'
      );
    } finally {
      if (myOp === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  };

  const handleToggleLivePolling = () => {
    if (snapshot.isLivePolling) {
      sharedObdDiagnosticController.stopLivePolling();
      setStatusFeedback('Paused multi-rate Mode 01 PID polling.');
    } else {
      sharedObdDiagnosticController.startLivePolling();
      setStatusFeedback(
        'Started adaptive multi-tier Mode 01 PID polling (FAST / MEDIUM / SLOW).'
      );
    }
  };

  const handleRefreshDtcsAndFreezeFrame = async () => {
    if (!isConnected) return;
    const myOp = ++opSeqRef.current;
    setIsBusy(true);
    try {
      await sharedObdDiagnosticController.refreshAllDtcs();
      if (myOp !== opSeqRef.current) return;
      await sharedObdDiagnosticController.queryFreezeFrame(selectedFreezeFrameNumber);
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        'Refreshed Mode 03 Stored, Mode 07 Pending, Mode 0A Permanent & Mode 02 Freeze-Frame.'
      );
    } catch (error) {
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        error instanceof Error ? error.message : 'Failed to refresh DTCs.'
      );
    } finally {
      if (myOp === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  };

  const handleRefreshVehicleInfoAndMonitors = async () => {
    if (!isConnected) return;
    const myOp = ++opSeqRef.current;
    setIsBusy(true);
    try {
      await sharedObdDiagnosticController.queryVehicleInfo();
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        'Refreshed Mode 09 Vehicle Info (VIN / CALID / CVN / ECU Name) & Mode 06 Monitors.'
      );
    } catch (error) {
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        error instanceof Error ? error.message : 'Failed to refresh Mode 06/09 telemetry.'
      );
    } finally {
      if (myOp === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  };

  const handleReadUdsDid = async (overrideDid?: string) => {
    if (!isConnected) return;
    const targetDid = (overrideDid ?? udsDidHex).trim().toUpperCase();
    const myOp = ++opSeqRef.current;
    setIsBusy(true);
    try {
      const res = await sharedObdDiagnosticController.readUdsDid(targetDid);
      if (myOp !== opSeqRef.current) return;
      setUdsDidHex(targetDid);
      setUdsDidResult(res);
      setStatusFeedback(`UDS 0x22 DID ${res.didHex}: ${res.asciiValue || res.rawHex}`);
    } catch (error) {
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        error instanceof Error ? error.message : `UDS 0x22 DID ${targetDid} query failed.`
      );
    } finally {
      if (myOp === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  };

  const handleScanUdsExtendedDtcs = async () => {
    if (!isConnected) return;
    const myOp = ++opSeqRef.current;
    setIsBusy(true);
    try {
      const res = await sharedObdDiagnosticController.scanUdsExtendedDtcs('FF');
      if (myOp !== opSeqRef.current) return;
      setUdsDtcResult(res);
      setStatusFeedback(`UDS 0x19 ReadDTCInformation complete (${res.dtcs.length} entries).`);
    } catch (error) {
      if (myOp !== opSeqRef.current) return;
      setStatusFeedback(
        error instanceof Error ? error.message : 'UDS 0x19 extended DTC scan failed.'
      );
    } finally {
      if (myOp === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  };

  const handleExecuteSafeUdsIoControl = async (payloadHex: string, label: string) => {
    if (!isConnected) return;
    const myOp = ++opSeqRef.current;
    setIsBusy(true);
    setUdsControlFeedback(null);
    try {
      const res = await sharedObdDiagnosticController.executeSafeUdsControl({
        serviceIdHex: '2F',
        payloadHex,
        executionSource: 'DIRECT_UI_CONFIRMATION',
        explicitConfirmation: udsControlConfirmed,
      });
      if (myOp !== opSeqRef.current) return;
      setUdsControlFeedback(
        `${label} executed (${res.statusToken}) · Raw: ${res.cleanedLines.join(' ') || 'OK'}`
      );
    } catch (error) {
      if (myOp !== opSeqRef.current) return;
      setUdsControlFeedback(
        error instanceof Error ? error.message : `${label} blocked by KOEO safety interlock.`
      );
    } finally {
      if (myOp === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  };

  const handleSaveSession = async () => {
    setIsBusy(true);
    try {
      const record = await sharedObdDiagnosticController.saveCurrentSession({
        ownerId: googleUser?.uid || 'local-technician',
        title: `OBD-II Session · ${selectedVehicleLabel}`,
        queueCloudDiagnosticLog: Boolean(googleUser?.uid),
      });
      await refreshLocalPersistenceLists();
      setStatusFeedback(
        `Saved session ${record.id} (${record.frameChunkCount} frame chunk(s), VIN masked: ${
          record.redactedVinMask || 'N/A'
        }) to IndexedDB & cloud sync queue.`
      );
    } catch (error) {
      setStatusFeedback(
        error instanceof Error ? error.message : 'Failed to save OBD-II session.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDispatchToAiCoach = () => {
    const rawVin =
      snapshot.vehicleInfo?.vin.status === 'AVAILABLE'
        ? snapshot.vehicleInfo.vin.value
        : undefined;
    const tempSession: ObdDiagnosticSessionRecord = {
      id: snapshot.sessionId,
      ownerId: googleUser?.uid || 'local-technician',
      title: `OBD-II Session · ${selectedVehicleLabel}`,
      adapterId: snapshot.activeAdapter?.id || 'sim-adapter',
      adapterName: snapshot.activeAdapter?.name || 'OBD-II Adapter',
      transportType: snapshot.activeAdapter?.transportType || selectedTransport,
      protocolCode: snapshot.protocolInfo?.rawCode || '0',
      protocolName: snapshot.protocolInfo?.name || 'Automatic Protocol',
      redactedVinMask: maskVinForPersistence(rawVin),
      supplyVoltageV: snapshot.supplyVoltageV,
      storedDtcCount: snapshot.storedDtcs.length,
      pendingDtcCount: snapshot.pendingDtcs.length,
      permanentDtcCount: snapshot.permanentDtcs.length,
      storedDtcs: snapshot.storedDtcs,
      pendingDtcs: snapshot.pendingDtcs,
      permanentDtcs: snapshot.permanentDtcs,
      freezeFrames: Object.values(snapshot.freezeFrames),
      latestLiveMetrics: snapshot.liveMetrics,
      mode04AuditCount: snapshot.mode04AuditHistory.length,
      frameChunkCount: Math.max(1, Math.ceil(snapshot.rawFrameLog.length / 120)),
      startedAtMs: Date.now(),
      updatedAtMs: Date.now(),
      schemaVersion: 2,
    };
    const safePayload = buildPrivacySafeObdAiPayload(tempSession);
    if (onSendToAiCoach) {
      onSendToAiCoach(safePayload.formattedPrompt);
    }
    setStatusFeedback(
      'Dispatched privacy-redacted OBD-II diagnostic dossier to the Unified AI Orchestrator.'
    );
  };

  const handleApplySimTelemetry = async () => {
    sharedObdDiagnosticController.simulationTransport.updateSimulationParameters({
      rpm: simRpm,
      speedKmh: simSpeedKmh,
      coolantTempC: simCoolantC,
      supplyVoltageV: simVoltageV,
    });
    if (isConnected) {
      await sharedObdDiagnosticController.runAdaptivePollCycle();
    }
    setStatusFeedback(
      `Updated Deterministic ELM327 Responder: ${simRpm} RPM · ${simSpeedKmh} km/h · ${simCoolantC}°C · ${simVoltageV.toFixed(2)}V`
    );
  };

  const handleReplayDtcOnBench = (
    dtc: ObdDtcRecord,
    destination: ObdBenchReplayDestination
  ) => {
    if (!onReplayOnVirtualBench) return;
    const payload = buildDtcBenchReplayPayload(dtc, snapshot, destination);
    onReplayOnVirtualBench(payload);
    setStatusFeedback(
      `Replayed ${dtc.code} (${dtc.ecuHeader}) onto ${
        destination === 'THREE_D_TWIN' ? '3D Vehicle Twin' : 'Virtual 16-Pin Bench'
      } · Focus Pin: ${payload.synthesizedScenario.focusPinLabel}`
    );
  };

  const handleReplayFreezeFrameOnBench = (
    freezeFrame: ObdFreezeFrameSnapshot,
    destination: ObdBenchReplayDestination
  ) => {
    if (!onReplayOnVirtualBench) return;
    const payload = buildFreezeFrameBenchReplayPayload(freezeFrame, snapshot, destination);
    onReplayOnVirtualBench(payload);
    setStatusFeedback(
      `Replayed Mode 02 Freeze-Frame #${freezeFrame.frameHex} onto ${
        destination === 'THREE_D_TWIN' ? '3D Vehicle Twin' : 'Virtual 16-Pin Bench'
      }.`
    );
  };

  const handleSyncLiveTelemetryToBench = () => {
    if (!onReplayOnVirtualBench) return;
    const payload = buildLiveTelemetrySyncPayload(snapshot, 'BENCH_LAB');
    onReplayOnVirtualBench(payload);
    setStatusFeedback(
      'Synchronized live Mode 01 vehicle telemetry onto the Virtual ECU Bench (Nominal Harness).'
    );
  };

  // Mode 04 Safety Gate Handlers
  const handleOpenMode04Modal = () => {
    setMode04Feedback(null);
    setPreClearSnapshotId(snapshot.latestPreClearSnapshot?.snapshotId ?? null);
    setWarningsAcknowledged(false);
    setTypedClearConfirmation('');
    setIsMode04ModalOpen(true);
  };

  const handleCapturePreClearSnapshot = async () => {
    setIsBusy(true);
    setMode04Feedback(null);
    try {
      const snap = await sharedObdDiagnosticController.capturePreClearSnapshot();
      setPreClearSnapshotId(snap.snapshotId);
      setMode04Feedback({
        tone: 'info',
        message: `Pre-clear snapshot ${snap.snapshotId} captured (${snap.storedDtcs.length} Stored, ${snap.pendingDtcs.length} Pending, ${snap.permanentDtcs.length} Permanent DTCs archived).`,
      });
    } catch (error) {
      setMode04Feedback({
        tone: 'error',
        message:
          error instanceof Error ? error.message : 'Failed to capture pre-clear snapshot.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleExecuteProtectedMode04 = async () => {
    if (!preClearSnapshotId) return;
    setIsBusy(true);
    setMode04Feedback(null);
    try {
      const operatorId = googleUser?.uid || `local-operator-${accessMode.toLowerCase()}`;
      const token = sharedObdDiagnosticController.issueMode04Token({
        userId: operatorId,
        operatorAccessMode: accessMode,
        warningsAcknowledged,
        typedConfirmation: typedClearConfirmation,
        executionSource: 'DIRECT_UI_CONFIRMATION',
      });

      const audit = await sharedObdDiagnosticController.executeAuthorizedMode04Clear({
        tokenId: token.tokenId,
        userId: operatorId,
        executionSource: 'DIRECT_UI_CONFIRMATION',
      });
      await refreshLocalPersistenceLists();

      if (audit.verificationPassed) {
        setMode04Feedback({
          tone: 'success',
          message: `Mode 04 Clear executed & verified. Stored (${audit.postClearStoredDtcCodes.length}) and Pending (${audit.postClearPendingDtcCodes.length}) codes cleared. Mode 0A Permanent codes remaining: ${audit.postClearPermanentDtcCodes.length} (${audit.postClearPermanentDtcCodes.join(', ') || 'None'}).`,
        });
        setPreClearSnapshotId(null);
        setTypedClearConfirmation('');
      } else {
        setMode04Feedback({
          tone: 'error',
          message:
            'Mode 04 clear command completed, but one or more Stored/Pending codes remained active.',
        });
      }
    } catch (error) {
      setMode04Feedback({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Mode 04 execution error.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const allDtcs = useMemo<ObdDtcRecord[]>(() => {
    const combined = [
      ...snapshot.storedDtcs,
      ...snapshot.pendingDtcs,
      ...snapshot.permanentDtcs,
    ];
    if (ecuFilter === 'ALL') return combined;
    return combined.filter((d) => d.ecuHeader === ecuFilter);
  }, [snapshot.storedDtcs, snapshot.pendingDtcs, snapshot.permanentDtcs, ecuFilter]);

  const activeFreezeFrame: ObdFreezeFrameSnapshot | null = useMemo(() => {
    return (
      snapshot.freezeFrames[selectedFreezeFrameNumber] ??
      Object.values(snapshot.freezeFrames)[0] ??
      null
    );
  }, [snapshot.freezeFrames, selectedFreezeFrameNumber]);

  const stateBadge = STATE_BADGE_STYLES[snapshot.connectionState];
  const isRoleAuthorizedForMode04 =
    accessMode === 'TRIAL_ACTIVE' || accessMode === 'ADMIN';

  const maskedVinDisplay = useMemo(() => {
    if (
      snapshot.vehicleInfo?.vin.status === 'AVAILABLE' &&
      snapshot.vehicleInfo.vin.value
    ) {
      return maskVinForPersistence(snapshot.vehicleInfo.vin.value) || '---';
    }
    return '---';
  }, [snapshot.vehicleInfo]);

  return (
    <div
      data-testid="obd-diagnostic-center-view"
      className="flex h-full min-h-0 w-full flex-col overflow-y-auto bg-[#111820] text-[#F0F0ED]"
    >
      {/* Top Executive Engineering Telemetry Ribbon */}
      <header className="shrink-0 border-b border-[#384550] bg-[#18222C] px-3 sm:px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#B58A58]/60 bg-[#202B35]">
                <Bluetooth className="h-4 w-4 text-[#B58A58]" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-hud text-[13px] sm:text-[14px] font-bold uppercase tracking-[0.12em] text-[#F0F0ED]">
                    OBD-II Bluetooth Diagnostic Center
                  </h1>
                  <span className="hidden sm:inline-flex items-center rounded border border-[#B58A58]/50 bg-[#263440] px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#B58A58]">
                    SAE J1979 / ELM327
                  </span>
                </div>
                <p className="font-mono text-[10px] text-[#AEB9C4]">
                  Vehicle DLC OBD-II Scope Only · Physical ECU Bench Hardware Locked to{' '}
                  <span className="text-[#B8C1CA] font-semibold">SOFTWARE_SIMULATION_ONLY</span>
                </p>
              </div>
            </div>

            {/* 11-State Lifecycle Status Badge */}
            <div
              data-testid="obd-connection-state-badge"
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase ${stateBadge.className}`}
            >
              <span className={`h-2 w-2 rounded-full ${stateBadge.dotClass}`} />
              <span>{stateBadge.label}</span>
            </div>

            {/* Active Protocol Readout */}
            <div className="inline-flex items-center gap-1.5 rounded-md border border-[#384550] bg-[#202B35] px-2.5 py-1 font-mono text-[10.5px]">
              <span className="text-[#8795A2]">PROTO:</span>
              <span className="font-semibold text-[#F0F0ED]">
                {snapshot.protocolInfo
                  ? `${snapshot.protocolInfo.rawCode} · ${snapshot.protocolInfo.name}`
                  : 'ATSP0 · Auto Search'}
              </span>
              {snapshot.protocolInfo?.isAutoDetected && (
                <span className="rounded bg-[#263440] px-1 py-0.2 text-[9px] text-[#B58A58]">
                  AUTO
                </span>
              )}
            </div>

            {/* Adapter Voltage (ATRV / 0142) */}
            <div className="inline-flex items-center gap-1.5 rounded-md border border-[#384550] bg-[#202B35] px-2.5 py-1 font-mono text-[10.5px] tabular-nums">
              <span className="text-[#8795A2]">DLC VBAT:</span>
              <span
                className={`font-bold ${
                  snapshot.supplyVoltageV !== null ? 'text-[#4D9A78]' : 'text-[#AEB9C4]'
                }`}
              >
                {snapshot.supplyVoltageV !== null
                  ? `${snapshot.supplyVoltageV.toFixed(2)}V`
                  : '---'}
              </span>
            </div>
          </div>

          {/* Primary Action Controls */}
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
            {isConnected && (
              <>
                <button
                  type="button"
                  data-testid="obd-toggle-live-polling-btn"
                  onClick={handleToggleLivePolling}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-bold transition cursor-pointer ${
                    snapshot.isLivePolling
                      ? 'border-[#D2A052]/80 bg-[#2A2318] text-[#E8C98C] hover:border-[#D2A052]'
                      : 'border-[#4D9A78]/80 bg-[#192D26] text-[#9ED4BC] hover:border-[#4D9A78]'
                  }`}
                >
                  {snapshot.isLivePolling ? (
                    <>
                      <Square className="h-3.5 w-3.5" />
                      <span>Pause Polling</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>Start Live PIDs</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleRefreshDtcsAndFreezeFrame()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#384550] bg-[#202B35] px-2.5 py-1.5 font-semibold text-[#F0F0ED] hover:border-[#B58A58] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-[#B8C1CA] ${isBusy ? 'animate-spin' : ''}`} />
                  <span>Scan DTCs</span>
                </button>

                <button
                  type="button"
                  data-testid="obd-open-mode04-modal-btn"
                  onClick={handleOpenMode04Modal}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#CF6464]/70 bg-[#2D1A1E] px-2.5 py-1.5 font-bold text-[#F0CACA] hover:border-[#CF6464] cursor-pointer"
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-[#CF6464]" />
                  <span>Mode 04 Clear</span>
                </button>

                {onReplayOnVirtualBench && (
                  <button
                    type="button"
                    data-testid="obd-sync-telemetry-bench-btn"
                    onClick={handleSyncLiveTelemetryToBench}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#6D9FC4]/75 bg-[#1B2A38] px-2.5 py-1.5 font-bold text-[#B9D6EC] hover:border-[#6D9FC4] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Wrench className="h-3.5 w-3.5 text-[#6D9FC4]" />
                    <span>Sync Telemetry to Bench</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSaveSession()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#B58A58]/70 bg-[#263440] px-2.5 py-1.5 font-bold text-[#F0F0ED] hover:border-[#B58A58] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5 text-[#B58A58]" />
                  <span>Save Session</span>
                </button>
              </>
            )}

            <button
              type="button"
              data-testid="obd-ai-coach-dispatch-btn"
              onClick={handleDispatchToAiCoach}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#B58A58]/70 bg-[#202B35] px-2.5 py-1.5 font-bold text-[#F0F0ED] hover:border-[#B58A58] cursor-pointer"
            >
              <Bot className="h-3.5 w-3.5 text-[#B58A58]" />
              <span>AI Advisory</span>
            </button>
          </div>
        </div>

        {/* Status / Error Banner */}
        {(snapshot.lastError || statusFeedback) && (
          <div
            className={`mt-2 flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 font-mono text-[10.5px] ${
              snapshot.lastError
                ? 'border-[#CF6464]/65 bg-[#2D1A1E] text-[#F0CACA]'
                : 'border-[#384550] bg-[#202B35] text-[#AEB9C4]'
            }`}
          >
            <span className="truncate">{snapshot.lastError || statusFeedback}</span>
            <button
              type="button"
              onClick={() => setStatusFeedback(null)}
              className="text-[#8795A2] hover:text-[#F0F0ED] cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
      </header>

      {/* Main Responsive Workstation Grid: Left Transport/Adapter Console + Right Diagnostic Stage */}
      <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-12 gap-3 p-3">
        {/* Left Column: Adapter Transport, Browser Capabilities, Protocol & Deterministic Simulator */}
        <aside className="lg:col-span-4 xl:col-span-3 flex flex-col gap-3">
          {/* Card 1: Transport & Adapter Connection Console */}
          <section className="rounded-xl border border-[#384550] bg-[#202B35] p-3.5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#384550] pb-2">
              <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#B58A58]">
                1. Adapter Transport
              </span>
              <span className="font-mono text-[10px] text-[#AEB9C4]">
                Single-Session Arbiter
              </span>
            </div>

            <div className="space-y-2 font-mono text-[11px]">
              <div>
                <label className="block text-[9.5px] uppercase tracking-wider text-[#8795A2] mb-1">
                  Transport Channel
                </label>
                <select
                  aria-label="OBD-II Adapter Transport Selector"
                  data-testid="obd-transport-select"
                  value={selectedTransport}
                  disabled={isConnected || isBusy}
                  onChange={(e) =>
                    setSelectedTransport(e.target.value as ObdTransportType)
                  }
                  className="w-full rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[11px] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
                >
                  <option value="DETERMINISTIC_SIMULATION_ADAPTER">
                    Deterministic ELM327 Software Responder (Sim)
                  </option>
                  <option value="WEB_BLUETOOTH_BLE">
                    Web Bluetooth BLE (Android / Windows GATT)
                  </option>
                  <option value="WEB_SERIAL_CLASSIC_SPP">
                    Web Serial Classic SPP (Windows Virtual COM)
                  </option>
                  <option value="NATIVE_CLASSIC_BRIDGE">
                    Android Native Bluetooth Classic SPP Bridge
                  </option>
                  <option value="WEB_USB_J2534_BRIDGE">
                    WebUSB / SAE J2534 PassThru VCI Bridge
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-[9.5px] uppercase tracking-wider text-[#8795A2] mb-1">
                  SAE / ISO Protocol Preference (ATSP)
                </label>
                <select
                  aria-label="OBD-II Protocol Preference Selector"
                  data-testid="obd-protocol-select"
                  value={preferredProtocol}
                  disabled={isConnected || isBusy}
                  onChange={(e) => setPreferredProtocol(e.target.value)}
                  className="w-full rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[11px] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
                >
                  <option value="0">ATSP0 · Automatic Protocol Detection</option>
                  {Object.values(STANDARD_ELM327_PROTOCOLS).map((proto) => (
                    <option key={proto.number} value={proto.number}>
                      ATSP{proto.number} · {proto.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-1">
                {!isConnected ? (
                  <button
                    type="button"
                    data-testid="obd-connect-btn"
                    disabled={isBusy}
                    onClick={() => void handleConnect()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#B58A58] bg-[#263440] px-3 py-2 font-mono text-[11.5px] font-bold text-[#F0F0ED] hover:bg-[#2F404F] disabled:opacity-50 cursor-pointer"
                  >
                    <Radio className="h-4 w-4 text-[#B58A58]" />
                    <span>
                      {isBusy ? 'Initializing ELM327...' : 'Connect & Initialize Adapter'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="obd-disconnect-btn"
                    disabled={isBusy}
                    onClick={() => void handleDisconnect()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#CF6464]/80 bg-[#2D1A1E] px-3 py-2 font-mono text-[11.5px] font-bold text-[#F0CACA] hover:border-[#CF6464] cursor-pointer"
                  >
                    <XCircle className="h-4 w-4 text-[#CF6464]" />
                    <span>Disconnect Adapter</span>
                  </button>
                )}
              </div>
            </div>

            {/* Active Adapter Metadata */}
            {snapshot.activeAdapter && (
              <div className="rounded-lg border border-[#384550] bg-[#18222C] p-2.5 font-mono text-[10px] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[#8795A2]">ADAPTER:</span>
                  <span className="font-semibold text-[#F0F0ED] truncate max-w-[170px]">
                    {snapshot.activeAdapter.name}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8795A2]">ELMATI:</span>
                  <span className="text-[#B8C1CA]">
                    {snapshot.activeAdapter.elmVersion || 'ELM327'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8795A2]">MODE:</span>
                  <span
                    className={
                      snapshot.activeAdapter.transportType ===
                      'DETERMINISTIC_SIMULATION_ADAPTER'
                        ? 'text-[#D2A052] font-bold'
                        : 'text-[#4D9A78] font-bold'
                    }
                  >
                    {snapshot.activeAdapter.transportType ===
                    'DETERMINISTIC_SIMULATION_ADAPTER'
                      ? 'SOFTWARE SIMULATION'
                      : 'PHYSICAL ADAPTER'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8795A2]">LATENCY:</span>
                  <span className="text-[#B58A58] font-bold">
                    {snapshot.lastLatencyMs} ms
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Card 2: Browser & Host Transport Capability Matrix */}
          <section className="rounded-xl border border-[#384550] bg-[#202B35] p-3.5 space-y-2.5 font-mono text-[10.5px]">
            <div className="flex items-center justify-between border-b border-[#384550] pb-1.5">
              <span className="font-hud text-[11px] font-bold uppercase tracking-[0.12em] text-[#AEB9C4]">
                2. Host Transport Capabilities
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between rounded border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                <span className="flex items-center gap-1.5 text-[#AEB9C4]">
                  <Bluetooth className="h-3.5 w-3.5 text-[#6D9FC4]" />
                  <span>Web Bluetooth BLE</span>
                </span>
                <span
                  className={
                    browserCapabilities.webBluetoothBleAvailable
                      ? 'text-[#4D9A78] font-bold'
                      : 'text-[#8795A2]'
                  }
                >
                  {browserCapabilities.webBluetoothBleAvailable
                    ? 'AVAILABLE'
                    : 'UNAVAILABLE'}
                </span>
              </div>

              <div className="flex items-center justify-between rounded border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                <span className="flex items-center gap-1.5 text-[#AEB9C4]">
                  <Usb className="h-3.5 w-3.5 text-[#B58A58]" />
                  <span>Web Serial Classic SPP</span>
                </span>
                <span
                  className={
                    browserCapabilities.webSerialClassicAvailable
                      ? 'text-[#4D9A78] font-bold'
                      : 'text-[#8795A2]'
                  }
                >
                  {browserCapabilities.webSerialClassicAvailable
                    ? 'AVAILABLE'
                    : 'UNAVAILABLE'}
                </span>
              </div>

              <div className="flex items-center justify-between rounded border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                <span className="flex items-center gap-1.5 text-[#AEB9C4]">
                  <Wifi className="h-3.5 w-3.5 text-[#B8C1CA]" />
                  <span>Native Classic Bridge</span>
                </span>
                <span
                  className={
                    browserCapabilities.nativeClassicBridgeAvailable
                      ? 'text-[#4D9A78] font-bold'
                      : 'text-[#8795A2]'
                  }
                >
                  {browserCapabilities.nativeClassicBridgeAvailable
                    ? 'BRIDGED'
                    : 'HOOK READY'}
                </span>
              </div>

              <div className="flex items-center justify-between rounded border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                <span className="flex items-center gap-1.5 text-[#AEB9C4]">
                  <Usb className="h-3.5 w-3.5 text-[#4D9A78]" />
                  <span>WebUSB J2534 Bridge</span>
                </span>
                <span
                  data-testid="obd-webusb-capability-status"
                  className={
                    browserCapabilities.webUsbJ2534Available
                      ? 'text-[#4D9A78] font-bold'
                      : 'text-[#8795A2]'
                  }
                >
                  {browserCapabilities.webUsbJ2534Available ? 'AVAILABLE' : 'UNAVAILABLE'}
                </span>
              </div>
            </div>

            <p className="text-[9.5px] leading-relaxed text-[#8795A2]">
              {browserCapabilities.platformSummary}
            </p>
          </section>

          {/* Card 3: Deterministic ELM327 Software Responder Controls */}
          {selectedTransport === 'DETERMINISTIC_SIMULATION_ADAPTER' && (
            <section className="rounded-xl border border-[#D2A052]/55 bg-[#202B35] p-3.5 space-y-2.5 font-mono text-[10.5px]">
              <div className="flex items-center justify-between border-b border-[#384550] pb-1.5">
                <span className="flex items-center gap-1.5 font-hud text-[11px] font-bold uppercase tracking-[0.12em] text-[#D2A052]">
                  <Sliders className="h-3.5 w-3.5" />
                  <span>3. Sim Responder Controls</span>
                </span>
                <span className="rounded bg-[#2A2318] px-1.5 py-0.5 text-[9px] font-bold text-[#E8C98C]">
                  SIMULATED
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[9px] text-[#8795A2]">Engine RPM (010C)</label>
                  <input
                    type="number"
                    min={0}
                    max={8000}
                    value={simRpm}
                    onChange={(e) => setSimRpm(Number(e.target.value))}
                    className="mt-0.5 w-full rounded border border-[#384550] bg-[#111820] px-2 py-1 text-[#F0F0ED]"
                  />
                </div>
                <div>
                  <label className="block text-[9px] text-[#8795A2]">Speed km/h (010D)</label>
                  <input
                    type="number"
                    min={0}
                    max={255}
                    value={simSpeedKmh}
                    onChange={(e) => setSimSpeedKmh(Number(e.target.value))}
                    className="mt-0.5 w-full rounded border border-[#384550] bg-[#111820] px-2 py-1 text-[#F0F0ED]"
                  />
                </div>
                <div>
                  <label className="block text-[9px] text-[#8795A2]">Coolant °C (0105)</label>
                  <input
                    type="number"
                    min={-40}
                    max={150}
                    value={simCoolantC}
                    onChange={(e) => setSimCoolantC(Number(e.target.value))}
                    className="mt-0.5 w-full rounded border border-[#384550] bg-[#111820] px-2 py-1 text-[#F0F0ED]"
                  />
                </div>
                <div>
                  <label className="block text-[9px] text-[#8795A2]">Battery V (ATRV/0142)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={8}
                    max={18}
                    value={simVoltageV}
                    onChange={(e) => setSimVoltageV(Number(e.target.value))}
                    className="mt-0.5 w-full rounded border border-[#384550] bg-[#111820] px-2 py-1 text-[#F0F0ED]"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleApplySimTelemetry()}
                className="w-full rounded-md border border-[#D2A052]/70 bg-[#2A2318] px-2.5 py-1.5 font-bold text-[#E8C98C] hover:border-[#D2A052] cursor-pointer"
              >
                Apply Simulated ECU Telemetry
              </button>
            </section>
          )}

          {/* Card 4: Remembered Adapter Profiles */}
          <section className="rounded-xl border border-[#384550] bg-[#202B35] p-3.5 space-y-2 font-mono text-[10.5px]">
            <div className="flex items-center justify-between border-b border-[#384550] pb-1.5">
              <span className="font-hud text-[11px] font-bold uppercase tracking-[0.12em] text-[#AEB9C4]">
                Remembered Adapters ({rememberedAdapters.length})
              </span>
            </div>
            {rememberedAdapters.length === 0 ? (
              <p className="text-[10px] text-[#8795A2]">
                No remembered OBD-II adapters yet. Connect an adapter to store its profile locally.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[150px] overflow-y-auto">
                {rememberedAdapters.map((ad) => (
                  <div
                    key={ad.id}
                    className="flex items-center justify-between gap-2 rounded border border-[#384550] bg-[#18222C] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#F0F0ED]">
                        {ad.name}
                      </div>
                      <div className="text-[9.5px] text-[#8795A2]">
                        {ad.transportType} · Proto {ad.preferredProtocolCode} · Connects:{' '}
                        {ad.connectionSuccessCount}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>

        {/* Right Column: Main Diagnostic Stage */}
        <section className="lg:col-span-8 xl:col-span-9 flex flex-col min-h-0 rounded-xl border border-[#384550] bg-[#202B35] overflow-hidden">
          {/* Sub-Tab Selector Ribbon */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#384550] bg-[#18222C] px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <button
                type="button"
                data-testid="obd-subtab-live-telemetry"
                onClick={() => setActiveSubTab('LIVE_TELEMETRY')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer ${
                  activeSubTab === 'LIVE_TELEMETRY'
                    ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                }`}
              >
                <Activity className="h-3.5 w-3.5 text-[#B58A58]" />
                <span>Mode 01 Live PIDs ({TELEMETRY_PID_KEYS.length})</span>
              </button>

              <button
                type="button"
                data-testid="obd-subtab-dtc-center"
                onClick={() => setActiveSubTab('DTC_CENTER')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer ${
                  activeSubTab === 'DTC_CENTER'
                    ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5 text-[#D2A052]" />
                <span>
                  Modes 03 / 07 / 0A DTCs (
                  {snapshot.storedDtcs.length +
                    snapshot.pendingDtcs.length +
                    snapshot.permanentDtcs.length}
                  )
                </span>
              </button>

              <button
                type="button"
                data-testid="obd-subtab-freeze-vehicle"
                onClick={() => setActiveSubTab('FREEZE_VEHICLE_INFO')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer ${
                  activeSubTab === 'FREEZE_VEHICLE_INFO'
                    ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                }`}
              >
                <Cpu className="h-3.5 w-3.5 text-[#6D9FC4]" />
                <span>Modes 02 / 06 / 09 Freeze &amp; VIN</span>
              </button>

              <button
                type="button"
                data-testid="obd-subtab-frame-history"
                onClick={() => setActiveSubTab('FRAME_LOG_HISTORY')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer ${
                  activeSubTab === 'FRAME_LOG_HISTORY'
                    ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                    : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
                }`}
              >
                <Terminal className="h-3.5 w-3.5 text-[#4D9A78]" />
                <span>
                  ELM327 Frame Log ({snapshot.rawFrameLog.length}) &amp; History ({savedSessions.length})
                </span>
              </button>
            </div>

            <div className="font-mono text-[10px] text-[#8795A2]">
              Supported PIDs: <strong className="text-[#B8C1CA]">{snapshot.supportedPids.length}</strong>
            </div>
          </div>

          {/* Sub-Tab 1: Mode 01 Multi-Rate Live Telemetry Matrix */}
          {activeSubTab === 'LIVE_TELEMETRY' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#384550] bg-[#18222C] px-3 py-2 font-mono text-[10.5px]">
                <span className="text-[#AEB9C4]">
                  Strict 6-State Data Quality Model: Missing, unsupported, or stale PIDs never render as fake{' '}
                  <code className="text-[#B58A58]">0</code> values.
                </span>
                <span className="text-[#8795A2]">
                  Fast · Medium · Slow Adaptive Tiers
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {TELEMETRY_PID_KEYS.map((pidKey: ObdPidKey) => {
                  const meta = OBD_PID_CATALOG[pidKey];
                  const reading = snapshot.liveMetrics[pidKey];
                  const status: ObdValueStatus = reading?.status ?? 'NOT_YET_QUERIED';
                  const qualityStyle = QUALITY_BADGE_STYLES[status];
                  const displayVal = formatPidDisplayValue(reading);

                  return (
                    <div
                      key={pidKey}
                      data-testid={`obd-pid-card-${pidKey}`}
                      className="flex flex-col justify-between rounded-lg border border-[#384550] bg-[#18222C] p-3 font-mono"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-[#263440] px-1.5 py-0.5 text-[9.5px] font-bold text-[#B58A58]">
                              {meta.key}
                            </span>
                            <span className="text-[11px] font-bold text-[#F0F0ED]">
                              {meta.shortLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-[#8795A2]">{meta.name}</div>
                        </div>

                        <span
                          className={`rounded border px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${qualityStyle.className}`}
                        >
                          {qualityStyle.label}
                        </span>
                      </div>

                      <div className="my-2.5 flex items-baseline justify-between">
                        <div className="text-[20px] font-bold tabular-nums text-[#F0F0ED]">
                          {displayVal}
                          {status === 'AVAILABLE' && meta.unit && (
                            <span className="ml-1 text-[11px] font-normal text-[#AEB9C4]">
                              {meta.unit}
                            </span>
                          )}
                        </div>
                        <span className="text-[9.5px] uppercase text-[#8795A2]">
                          Tier: {meta.pollingTier}
                        </span>
                      </div>

                      <div className="flex items-center justify-between border-t border-[#384550]/70 pt-1.5 text-[9.5px] text-[#8795A2]">
                        <span>ECU: {reading?.ecuHeader || '---'}</span>
                        <span className="truncate max-w-[140px]">
                          HEX: {reading?.rawHex || '---'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sub-Tab 2: Modes 03, 07, 0A Diagnostic Trouble Codes */}
          {activeSubTab === 'DTC_CENTER' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 font-mono">
              {/* Multi-ECU Filter & Mode Summary Ribbon */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#384550] bg-[#18222C] p-2.5 text-[10.5px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[#8795A2]">SOURCE ECU FILTER:</span>
                  {['ALL', '7E8', '7E9'].map((ecu) => (
                    <button
                      key={ecu}
                      type="button"
                      onClick={() => setEcuFilter(ecu)}
                      className={`rounded border px-2 py-0.5 font-bold cursor-pointer ${
                        ecuFilter === ecu
                          ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                          : 'border-[#384550] bg-[#202B35] text-[#AEB9C4]'
                      }`}
                    >
                      {ecu === 'ALL'
                        ? 'All ECUs'
                        : ecu === '7E8'
                          ? '7E8 · Engine ECM'
                          : '7E9 · Trans TCM'}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <span className="rounded border border-[#CF6464]/60 bg-[#2D1A1E] px-2 py-0.5 text-[#F0CACA]">
                    Mode 03 Stored: <strong>{snapshot.storedDtcs.length}</strong>
                  </span>
                  <span className="rounded border border-[#D2A052]/60 bg-[#2A2318] px-2 py-0.5 text-[#E8C98C]">
                    Mode 07 Pending: <strong>{snapshot.pendingDtcs.length}</strong>
                  </span>
                  <span className="rounded border border-[#6D9FC4]/60 bg-[#1B2A38] px-2 py-0.5 text-[#B9D6EC]">
                    Mode 0A Permanent: <strong>{snapshot.permanentDtcs.length}</strong>
                  </span>
                </div>
              </div>

              {/* Technical Notice on Mode 0A Permanent DTCs */}
              <div className="rounded-lg border border-[#6D9FC4]/50 bg-[#1B2A38]/70 px-3 py-2 text-[10.5px] text-[#B9D6EC]">
                <strong>SAE J1979 Mode 0A Rule:</strong> Permanent DTCs (Mode 0A) cannot be erased by a Mode 04 clear command or battery disconnect. The vehicle ECU erases Mode 0A codes automatically only after the underlying monitor runs and passes across the required driving cycle.
              </div>

              {allDtcs.length === 0 ? (
                <div className="rounded-xl border border-[#384550] bg-[#18222C] p-6 text-center text-[12px] text-[#AEB9C4]">
                  No Diagnostic Trouble Codes reported for the active filter. Click{' '}
                  <strong className="text-[#F0F0ED]">Scan DTCs</strong> to query Modes 03, 07, and 0A.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {allDtcs.map((dtc, idx) => {
                    const mappingPreview = resolveDtcToBenchMapping(
                      dtc.code,
                      dtc.description,
                      dtc.ecuHeader
                    );
                    return (
                    <div
                      key={`${dtc.mode}-${dtc.ecuHeader}-${dtc.code}-${idx}`}
                      className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md border border-[#B58A58] bg-[#263440] px-2.5 py-1 text-[13px] font-bold text-[#F0F0ED]">
                            {dtc.code}
                          </span>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                              dtc.mode === '03'
                                ? 'border-[#CF6464]/65 bg-[#2D1A1E] text-[#F0CACA]'
                                : dtc.mode === '07'
                                  ? 'border-[#D2A052]/65 bg-[#2A2318] text-[#E8C98C]'
                                  : 'border-[#6D9FC4]/65 bg-[#1B2A38] text-[#B9D6EC]'
                            }`}
                          >
                            Mode {dtc.mode} · {dtc.modeLabel}
                          </span>
                          <span className="text-[10px] text-[#B8C1CA]">
                            ECU {dtc.ecuHeader} ({dtc.ecuRoleLabel})
                          </span>
                          <span aria-hidden="true" className="text-[#4A5A67]">·</span>
                          <span className="text-[10px] text-[#AEB9C4]">
                            {dtc.category}
                          </span>
                          <span aria-hidden="true" className="text-[#4A5A67]">·</span>
                          <span className="text-[10px] text-[#B58A58]">
                            Target: {mappingPreview.focusPinLabel}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {!dtc.clearedByMode04 && (
                            <span className="text-[9.5px] font-bold text-[#6D9FC4] mr-1">
                              Mode 0A Immune
                            </span>
                          )}
                          {onReplayOnVirtualBench && (
                            <>
                              <button
                                type="button"
                                data-testid={`obd-replay-dtc-bench-btn-${dtc.code}`}
                                onClick={() => handleReplayDtcOnBench(dtc, 'BENCH_LAB')}
                                className="inline-flex items-center gap-1.5 rounded border border-[#B58A58] bg-[#263440] px-2.5 py-1 text-[10px] font-bold text-[#F0F0ED] hover:bg-[#2F404F] whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Wrench className="h-3 w-3 text-[#B58A58]" />
                                <span>Replay on Virtual Bench</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`obd-replay-dtc-3d-btn-${dtc.code}`}
                                onClick={() => handleReplayDtcOnBench(dtc, 'THREE_D_TWIN')}
                                className="inline-flex items-center gap-1.5 rounded border border-[#6D9FC4]/70 bg-[#1B2A38] px-2.5 py-1 text-[10px] font-bold text-[#B9D6EC] hover:border-[#6D9FC4] whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Box className="h-3 w-3 text-[#6D9FC4]" />
                                <span>Inspect in 3D Twin</span>
                              </button>
                            </>
                          )}
                          {onSearchDtcInKnowledge && (
                            <button
                              type="button"
                              onClick={() => onSearchDtcInKnowledge(dtc.code, dtc.description)}
                              className="rounded border border-[#384550] bg-[#202B35] px-2.5 py-1 text-[10px] font-semibold text-[#AEB9C4] hover:border-[#B58A58] hover:text-[#F0F0ED] whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              OEM Pinout Lookup
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="text-[12px] font-semibold text-[#F0F0ED]">
                        {dtc.description}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 text-[10.5px]">
                        <div className="rounded border border-[#384550] bg-[#202B35] p-2">
                          <div className="text-[9.5px] font-bold uppercase text-[#D2A052]">
                            Common Root Causes
                          </div>
                          <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[#AEB9C4]">
                            {dtc.commonCauses.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded border border-[#384550] bg-[#202B35] p-2">
                          <div className="text-[9.5px] font-bold uppercase text-[#4D9A78]">
                            Recommended Electrical Bench &amp; Harness Checks
                          </div>
                          <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[#AEB9C4]">
                            {dtc.recommendedChecks.map((chk, i) => (
                              <li key={i}>{chk}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Sub-Tab 3: Mode 02 Freeze-Frame, Mode 06 Monitors & Mode 09 Vehicle Info */}
          {activeSubTab === 'FREEZE_VEHICLE_INFO' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 font-mono text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#384550] bg-[#18222C] p-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-[#8795A2]">Freeze-Frame Number (Mode 02):</span>
                  {[0, 1].map((frameNum) => (
                    <button
                      key={frameNum}
                      type="button"
                      onClick={() => {
                        setSelectedFreezeFrameNumber(frameNum);
                        if (isConnected) {
                          void sharedObdDiagnosticController.queryFreezeFrame(frameNum);
                        }
                      }}
                      className={`rounded border px-2.5 py-0.5 font-bold cursor-pointer ${
                        selectedFreezeFrameNumber === frameNum
                          ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                          : 'border-[#384550] bg-[#202B35] text-[#AEB9C4]'
                      }`}
                    >
                      Frame #{String(frameNum).padStart(2, '0')}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!isConnected || isBusy}
                  onClick={() => void handleRefreshVehicleInfoAndMonitors()}
                  className="inline-flex items-center gap-1.5 rounded border border-[#B58A58]/70 bg-[#263440] px-2.5 py-1 text-[10.5px] font-bold text-[#F0F0ED] hover:border-[#B58A58] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3 text-[#B58A58]" />
                  <span>Query Mode 06 &amp; Mode 09</span>
                </button>
              </div>

              {/* Mode 02 Freeze-Frame Card */}
              <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#384550] pb-2">
                  <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#B58A58]">
                    Mode 02 Freeze-Frame Snapshot · Frame #{String(selectedFreezeFrameNumber).padStart(2, '0')}
                  </span>
                  {activeFreezeFrame && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10.5px] text-[#AEB9C4]">
                        Triggering DTC:{' '}
                        <strong className="text-[#D2A052]">
                          {activeFreezeFrame.triggerDtc || 'None'}
                        </strong>{' '}
                        · Source ECU: <strong className="text-[#F0F0ED]">{activeFreezeFrame.ecuHeader}</strong>
                      </span>
                      {onReplayOnVirtualBench && (
                        <>
                          <button
                            type="button"
                            data-testid="obd-replay-freezeframe-bench-btn"
                            onClick={() =>
                              handleReplayFreezeFrameOnBench(activeFreezeFrame, 'BENCH_LAB')
                            }
                            className="inline-flex items-center gap-1.5 rounded border border-[#B58A58] bg-[#263440] px-2.5 py-1 text-[10px] font-bold text-[#F0F0ED] hover:bg-[#2F404F] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Wrench className="h-3 w-3 text-[#B58A58]" />
                            <span>Replay Freeze-Frame on Bench</span>
                          </button>
                          <button
                            type="button"
                            data-testid="obd-replay-freezeframe-3d-btn"
                            onClick={() =>
                              handleReplayFreezeFrameOnBench(activeFreezeFrame, 'THREE_D_TWIN')
                            }
                            className="inline-flex items-center gap-1.5 rounded border border-[#6D9FC4]/70 bg-[#1B2A38] px-2.5 py-1 text-[10px] font-bold text-[#B9D6EC] hover:border-[#6D9FC4] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Box className="h-3 w-3 text-[#6D9FC4]" />
                            <span>Inspect in 3D Twin</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {!activeFreezeFrame ? (
                  <p className="text-[11px] text-[#8795A2]">
                    No Freeze-Frame snapshot captured for Frame #{String(selectedFreezeFrameNumber).padStart(2, '0')}.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                    {Object.entries(activeFreezeFrame.metrics).map(([pidKey, entry]) => {
                      const meta = OBD_PID_CATALOG[pidKey as ObdPidKey];
                      return (
                        <div
                          key={pidKey}
                          className="rounded border border-[#384550] bg-[#202B35] p-2"
                        >
                          <div className="text-[9.5px] text-[#8795A2]">
                            02{meta?.pidHex || pidKey}{activeFreezeFrame.frameHex} ·{' '}
                            {meta?.shortLabel || pidKey}
                          </div>
                          <div className="mt-1 text-[14px] font-bold text-[#F0F0ED]">
                            {formatPidDisplayValue(entry)}{' '}
                            <span className="text-[10px] font-normal text-[#AEB9C4]">
                              {entry.unit}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mode 09 Vehicle Identification & Calibration Metadata */}
              <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between border-b border-[#384550] pb-2">
                  <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#6D9FC4]">
                    Mode 09 Vehicle Identification (Privacy-Masked for Cloud/AI)
                  </span>
                  <span className="rounded border border-[#4D9A78]/50 bg-[#192D26] px-2 py-0.5 text-[9.5px] text-[#9ED4BC]">
                    VIN PII Guard Active
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
                    <div className="text-[9.5px] text-[#8795A2]">0902 · Masked VIN</div>
                    <div className="mt-1 font-bold text-[#F0F0ED]">{maskedVinDisplay}</div>
                  </div>
                  <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
                    <div className="text-[9.5px] text-[#8795A2]">0904 · Calibration ID (CALID)</div>
                    <div className="mt-1 font-bold text-[#B8C1CA] truncate">
                      {snapshot.vehicleInfo?.calibrationIds.join(', ') || '---'}
                    </div>
                  </div>
                  <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
                    <div className="text-[9.5px] text-[#8795A2]">0906 · Calibration Verification (CVN)</div>
                    <div className="mt-1 font-bold text-[#B58A58]">
                      {snapshot.vehicleInfo?.calibrationVerificationNumbers.join(', ') || '---'}
                    </div>
                  </div>
                  <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
                    <div className="text-[9.5px] text-[#8795A2]">090A · ECU Name</div>
                    <div className="mt-1 font-bold text-[#F0F0ED]">
                      {snapshot.vehicleInfo
                        ? Object.values(snapshot.vehicleInfo.ecuNames).join(', ') || '---'
                        : '---'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Mode 06 On-Board Monitor Test Results */}
              <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5 space-y-2">
                <div className="border-b border-[#384550] pb-2 font-hud text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#4D9A78]">
                  Mode 06 On-Board Monitoring Test Results ({snapshot.mode06Results.length})
                </div>
                {snapshot.mode06Results.length === 0 ? (
                  <p className="text-[10.5px] text-[#8795A2]">
                    No Mode 06 monitor test records queried yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {snapshot.mode06Results.map((m, i) => (
                      <div
                        key={`${m.testIdHex}-${m.componentIdHex}-${i}`}
                        className="flex items-center justify-between rounded border border-[#384550] bg-[#202B35] px-3 py-2"
                      >
                        <div>
                          <div className="font-semibold text-[#F0F0ED]">{m.monitorName}</div>
                          <div className="text-[9.5px] text-[#8795A2]">
                            TID {m.testIdHex} · MID {m.componentIdHex} · ECU {m.ecuHeader} · Range [
                            {m.minLimit} .. {m.maxLimit}]
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-bold text-[#F0F0ED]">
                            {m.measuredValue} {m.unit}
                          </div>
                          <span
                            className={`text-[9.5px] font-bold ${
                              m.passed ? 'text-[#4D9A78]' : 'text-[#CF6464]'
                            }`}
                          >
                            {m.passed ? 'PASS' : 'FAIL'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ISO-14229 UDS Enhanced Services (0x22 DID / 0x19 Ext DTC / 0x2F Safe KOEO Control) */}
              <div
                data-testid="obd-uds-services-panel"
                className="rounded-xl border border-[#B58A58]/50 bg-[#18222C] p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#384550] pb-2">
                  <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#B58A58]">
                    ISO-14229 UDS Enhanced Services (0x22 / 0x19 / 0x2F)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="obd-uds-read-vin-btn"
                      disabled={isBusy || !isConnected}
                      onClick={() => void handleReadUdsDid('F190')}
                      className="rounded border border-[#384550] bg-[#202B35] px-2.5 py-1 text-[10px] font-bold text-[#F0F0ED] hover:border-[#B58A58] disabled:opacity-50 cursor-pointer"
                    >
                      Read DID F190 (VIN)
                    </button>
                    <button
                      type="button"
                      data-testid="obd-uds-read-part-btn"
                      disabled={isBusy || !isConnected}
                      onClick={() => void handleReadUdsDid('F187')}
                      className="rounded border border-[#384550] bg-[#202B35] px-2.5 py-1 text-[10px] font-bold text-[#F0F0ED] hover:border-[#B58A58] disabled:opacity-50 cursor-pointer"
                    >
                      Read DID F187 (ECU Part#)
                    </button>
                    <button
                      type="button"
                      data-testid="obd-uds-scan-19-btn"
                      disabled={isBusy || !isConnected}
                      onClick={() => void handleScanUdsExtendedDtcs()}
                      className="rounded border border-[#6D9FC4]/60 bg-[#1B2A38] px-2.5 py-1 text-[10px] font-bold text-[#B9D6EC] hover:border-[#6D9FC4] disabled:opacity-50 cursor-pointer"
                    >
                      Scan UDS 0x19 Ext DTCs
                    </button>
                  </div>
                </div>

                {udsDidResult && (
                  <div className="rounded border border-[#384550] bg-[#202B35] px-3 py-2 text-[10.5px]">
                    <span className="text-[#8795A2]">DID 0x{udsDidResult.didHex} ({udsDidResult.label}): </span>
                    <strong className="text-[#4D9A78]">{udsDidResult.asciiValue || udsDidResult.rawHex}</strong>
                  </div>
                )}

                {udsDtcResult && (
                  <div className="rounded border border-[#384550] bg-[#202B35] px-3 py-2 text-[10.5px] space-y-1">
                    <div className="text-[#B8C1CA] font-bold">
                      UDS 0x19 Sub-Function Results ({udsDtcResult.dtcs.length}):
                    </div>
                    {udsDtcResult.dtcs.length === 0 ? (
                      <div className="text-[#8795A2]">No extended UDS DTC status entries reported.</div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {udsDtcResult.dtcs.map((d, idx) => (
                          <span
                            key={`${d.code}-${idx}`}
                            className="rounded border border-[#D2A052]/50 bg-[#2A2318] px-2 py-0.5 text-[10px] text-[#E8C98C]"
                          >
                            {d.code} · {d.statusByteHex}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded border border-[#384550] bg-[#202B35] p-2.5 space-y-2">
                  <label className="flex items-center gap-2 text-[10.5px] text-[#F0F0ED] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={udsControlConfirmed}
                      onChange={(e) => setUdsControlConfirmed(e.target.checked)}
                    />
                    <span>
                      Confirm KOEO Stationary Interlock (0 km/h, 0 RPM) before Service 0x2F Output Control
                    </span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="obd-uds-2f-control-btn"
                      disabled={isBusy || !isConnected || !udsControlConfirmed}
                      onClick={() =>
                        void handleExecuteSafeUdsIoControl('010103FF', '0x2F Output Test Pulse')
                      }
                      className="rounded border border-[#D2A052]/70 bg-[#2A2318] px-2.5 py-1 text-[10px] font-bold text-[#E8C98C] hover:border-[#D2A052] disabled:opacity-45 cursor-pointer"
                    >
                      Trigger Safe 0x2F KOEO Test
                    </button>
                    {udsControlFeedback && (
                      <span className="text-[10px] text-[#AEB9C4]">{udsControlFeedback}</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Sub-Tab 4: Raw ELM327 Frame Log & Saved Session History */}
          {activeSubTab === 'FRAME_LOG_HISTORY' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 font-mono text-[10.5px]">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {/* Raw Frame Trace Inspector */}
                <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3 space-y-2">
                  <div className="flex items-center justify-between border-b border-[#384550] pb-1.5">
                    <span className="font-hud text-[11px] font-bold uppercase tracking-[0.12em] text-[#B58A58]">
                      Raw ELM327 TX/RX Frame Trace ({snapshot.rawFrameLog.length})
                    </span>
                    <span className="text-[9.5px] text-[#8795A2]">
                      Chunked &lt;48 KB / &le;120 frames
                    </span>
                  </div>
                  <div className="max-h-[260px] overflow-y-auto space-y-1 pr-1">
                    {snapshot.rawFrameLog.length === 0 ? (
                      <p className="text-[#8795A2]">No ELM327 frames logged yet.</p>
                    ) : (
                      snapshot.rawFrameLog
                        .slice(-80)
                        .reverse()
                        .map((f) => (
                          <div
                            key={f.seq}
                            className="flex items-center justify-between gap-2 rounded border border-[#384550]/80 bg-[#111820] px-2 py-1 text-[10px]"
                          >
                            <span className="text-[#8795A2]">#{f.seq}</span>
                            <span
                              className={`font-bold ${
                                f.direction === 'TX' ? 'text-[#B58A58]' : 'text-[#4D9A78]'
                              }`}
                            >
                              {f.direction}
                            </span>
                            <span className="truncate flex-1 text-[#AEB9C4]">{f.payload}</span>
                          </div>
                        ))
                    )}
                  </div>
                </div>

                {/* Saved Offline-First IndexedDB & Cloud Synced Sessions */}
                <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3 space-y-2">
                  <div className="flex items-center justify-between border-b border-[#384550] pb-1.5">
                    <span className="font-hud text-[11px] font-bold uppercase tracking-[0.12em] text-[#4D9A78]">
                      Saved Diagnostic Sessions ({savedSessions.length})
                    </span>
                    <span className="text-[9.5px] text-[#8795A2]">
                      IndexedDB + Firestore Subcollection Chunks
                    </span>
                  </div>
                  <div className="max-h-[260px] overflow-y-auto space-y-1.5">
                    {savedSessions.length === 0 ? (
                      <p className="text-[#8795A2]">
                        No saved OBD-II sessions yet. Click &ldquo;Save Session&rdquo; in the top bar.
                      </p>
                    ) : (
                      savedSessions.map((sess) => (
                        <div
                          key={sess.id}
                          className="flex items-center justify-between gap-2 rounded border border-[#384550] bg-[#202B35] px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[#F0F0ED] truncate">
                              {sess.title} · {sess.protocolName}
                            </div>
                            <div className="text-[9.5px] text-[#AEB9C4]">
                              VIN: {sess.redactedVinMask || 'N/A'} · DTCs: {sess.storedDtcCount}/
                              {sess.pendingDtcCount}/{sess.permanentDtcCount} · Chunks:{' '}
                              {sess.frameChunkCount}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Immutable Mode 04 Clear Audit Trail */}
              <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3 space-y-2">
                <div className="border-b border-[#384550] pb-1.5 font-hud text-[11px] font-bold uppercase tracking-[0.12em] text-[#D2A052]">
                  Mode 04 Clear-Code Safety Audit Trail ({auditRecords.length})
                </div>
                {auditRecords.length === 0 ? (
                  <p className="text-[#8795A2]">No Mode 04 clear-code audit events recorded.</p>
                ) : (
                  <div className="space-y-1 max-h-[160px] overflow-y-auto">
                    {auditRecords.map((aud) => (
                      <div
                        key={aud.auditId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#384550] bg-[#202B35] px-2.5 py-1.5 text-[10px]"
                      >
                        <span
                          className={`font-bold ${
                            aud.verificationPassed ? 'text-[#4D9A78]' : 'text-[#CF6464]'
                          }`}
                        >
                          {aud.verificationPassed ? 'VERIFIED CLEAR' : 'PARTIAL'}
                        </span>
                        <span className="text-[#F0F0ED]">Role: {aud.operatorRole}</span>
                        <span className="text-[#AEB9C4]">
                          Pre-Clear Snap: {aud.preClearSnapshotId}
                        </span>
                        <span className="text-[#B8C1CA]">
                          Post Stored/Pending/Perm: {aud.postClearStoredDtcCodes.length}/
                          {aud.postClearPendingDtcCodes.length}/
                          {aud.postClearPermanentDtcCodes.length}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Mode 04 Protected Clear-Code Safety Gate Modal */}
      {isMode04ModalOpen && (
        <div
          data-testid="obd-mode04-safety-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3"
        >
          <div className="w-full max-w-xl rounded-xl border border-[#CF6464]/80 bg-[#18222C] p-4 text-[#F0F0ED] shadow-2xl space-y-3.5 font-mono text-[11px]">
            <div className="flex items-center justify-between border-b border-[#384550] pb-2.5">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-[#CF6464]" />
                <h2 className="font-hud text-[13px] font-bold uppercase tracking-[0.12em] text-[#F0F0ED]">
                  SAE J1979 Mode 04 — Protected Clear-Code Safety Gate
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsMode04ModalOpen(false)}
                className="text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Gate 1: Role Verification (TRIAL_ACTIVE or ADMIN required) */}
            <div className="rounded-lg border border-[#384550] bg-[#202B35] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#B8C1CA]">
                  Gate 1 · Operator Credential Tier
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                    isRoleAuthorizedForMode04
                      ? 'bg-[#192D26] text-[#9ED4BC] border border-[#4D9A78]/60'
                      : 'bg-[#2D1A1E] text-[#F0CACA] border border-[#CF6464]/60'
                  }`}
                >
                  {accessMode} {isRoleAuthorizedForMode04 ? '· AUTHORIZED' : '· BLOCKED'}
                </span>
              </div>
              {!isRoleAuthorizedForMode04 && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] text-[#F0CACA]">
                    Active 8-digit Trial PIN or Master Admin session is required to execute Mode 04.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMode04ModalOpen(false);
                      openAccessModal();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[#B58A58] bg-[#263440] px-2.5 py-1 text-[10px] font-bold text-[#F0F0ED] cursor-pointer"
                  >
                    <KeyRound className="h-3 w-3 text-[#B58A58]" />
                    <span>Unlock PIN</span>
                  </button>
                </div>
              )}
            </div>

            {/* Gate 2: Mandatory Pre-Clear Diagnostic Snapshot */}
            <div className="rounded-lg border border-[#384550] bg-[#202B35] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#B8C1CA]">
                  Gate 2 · Mandatory Pre-Clear Diagnostic Snapshot
                </span>
                <span
                  className={`text-[10px] font-bold ${
                    preClearSnapshotId ? 'text-[#4D9A78]' : 'text-[#D2A052]'
                  }`}
                >
                  {preClearSnapshotId ? `ARCHIVED (${preClearSnapshotId})` : 'REQUIRED'}
                </span>
              </div>
              <p className="text-[10px] text-[#AEB9C4]">
                Archives Mode 03 Stored, Mode 07 Pending, Mode 0A Permanent, and Mode 02 Freeze-Frame data before erasing volatile ECU memory.
              </p>
              <button
                type="button"
                data-testid="obd-capture-preclear-snapshot-btn"
                disabled={isBusy || !isConnected}
                onClick={() => void handleCapturePreClearSnapshot()}
                className="inline-flex items-center gap-1.5 rounded border border-[#B58A58] bg-[#263440] px-3 py-1.5 text-[10.5px] font-bold text-[#F0F0ED] hover:bg-[#2F404F] disabled:opacity-50 cursor-pointer"
              >
                <Database className="h-3.5 w-3.5 text-[#B58A58]" />
                <span>
                  {preClearSnapshotId
                    ? 'Re-Capture Pre-Clear Snapshot'
                    : 'Capture Pre-Clear Snapshot Now'}
                </span>
              </button>
            </div>

            {/* Gate 3: Consequence Disclosure & Typed CLEAR Confirmation */}
            <div className="rounded-lg border border-[#384550] bg-[#202B35] p-3 space-y-2.5">
              <div className="font-bold text-[#D2A052]">
                Gate 3 · SAE J1979 Mode 04 Technical Consequences
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[10px] text-[#AEB9C4]">
                {MODE04_REQUIRED_WARNINGS.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>

              <label className="flex items-center gap-2 pt-1 text-[10.5px] text-[#F0F0ED] cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="obd-mode04-ack-checkbox"
                  checked={warningsAcknowledged}
                  onChange={(e) => setWarningsAcknowledged(e.target.checked)}
                />
                <span>
                  I understand Mode 04 resets I/M readiness monitors and does NOT erase Mode 0A Permanent codes.
                </span>
              </label>

              <div>
                <label className="block text-[10px] text-[#AEB9C4] mb-1">
                  Type <strong className="text-[#CF6464]">CLEAR</strong> to authorize single-use 60s Mode 04 token (Voice &amp; AI execution prohibited):
                </label>
                <input
                  type="text"
                  data-testid="obd-mode04-typed-confirm-input"
                  value={typedClearConfirmation}
                  onChange={(e) => setTypedClearConfirmation(e.target.value)}
                  placeholder="Type CLEAR"
                  className="w-full rounded border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-[11.5px] font-bold text-[#F0F0ED] focus:border-[#CF6464] focus:outline-none"
                />
              </div>
            </div>

            {mode04Feedback && (
              <div
                className={`rounded-lg border px-3 py-2 text-[10.5px] ${
                  mode04Feedback.tone === 'success'
                    ? 'border-[#4D9A78]/70 bg-[#192D26] text-[#9ED4BC]'
                    : mode04Feedback.tone === 'error'
                      ? 'border-[#CF6464]/70 bg-[#2D1A1E] text-[#F0CACA]'
                      : 'border-[#6D9FC4]/70 bg-[#1B2A38] text-[#B9D6EC]'
                }`}
              >
                {mode04Feedback.message}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsMode04ModalOpen(false)}
                className="rounded-lg border border-[#384550] bg-[#202B35] px-3 py-1.5 font-semibold text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                data-testid="obd-execute-mode04-btn"
                disabled={
                  isBusy ||
                  !isRoleAuthorizedForMode04 ||
                  !preClearSnapshotId ||
                  !warningsAcknowledged ||
                  typedClearConfirmation.trim() !== 'CLEAR'
                }
                onClick={() => void handleExecuteProtectedMode04()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CF6464] bg-[#2D1A1E] px-3.5 py-1.5 font-bold text-[#F0CACA] hover:bg-[#3D2227] disabled:opacity-45 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5 text-[#CF6464]" />
                <span>Execute Protected Mode 04 Clear</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
