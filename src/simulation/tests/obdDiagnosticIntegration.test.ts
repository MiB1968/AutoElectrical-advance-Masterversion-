/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  classifyElm327StatusToken,
  parseAtrvVoltage,
  parseElm327Response,
} from '../../services/obd/Elm327Parser';
import {
  ELM327_INIT_SEQUENCE,
  validateOutboundObdCommand,
} from '../../services/obd/Elm327Protocol';
import { parseElm327ProtocolResponse } from '../../services/obd/ObdProtocolDetector';
import {
  createInitialTelemetrySnapshot,
  decodeObdReadinessMonitors,
  decodePidCommandResult,
  decodeSupportedPidBitmap,
  evaluateObdValueFreshness,
} from '../../services/obd/ObdPidDecoder';
import { WebUsbJ2534BridgeTransport } from '../../services/obd/transports/WebUsbJ2534BridgeTransport';
import { evaluateUdsActiveControlSafety } from '../../services/obd/UdsDiagnosticService';
import {
  decodeDtcCommandResult,
  decodeTwoByteDtc,
} from '../../services/obd/ObdDtcDecoder';
import {
  buildMode02FreezeFrameCommand,
  decodeFreezeFrameResponses,
} from '../../services/obd/ObdFreezeFrameDecoder';
import {
  assembleMode09VehicleInfo,
  decodeMode06Results,
} from '../../services/obd/ObdVehicleInfo';
import { ObdSafetyAuthorizationGate } from '../../services/obd/ObdSafetyAuthorization';
import {
  buildPrivacySafeObdAiPayload,
  partitionFrameEntriesIntoChunks,
  resetObdPersistenceForTests,
} from '../../services/obd/ObdPersistenceService';
import { ObdDiagnosticController } from '../../services/obd/ObdDiagnosticController';
import {
  buildDtcBenchReplayPayload,
  buildFreezeFrameBenchReplayPayload,
  buildLiveTelemetrySyncPayload,
  resolveDtcToBenchMapping,
} from '../../services/obd/ObdBenchReplayBridge';
import {
  DEFAULT_BENCH_COMPONENTS,
  DEFAULT_ECU_PINS,
  DEFAULT_WIRES,
  solveCircuit,
} from '../../utils/circuitSolver';
import {
  maskVinForPersistence,
  scrubSensitiveDataForCloud,
} from '../../services/ai/privacyFilter';
import {
  inspectBenchHardwareAbstractionStatus,
} from '../../services/benchHardwareAbstractionLayer';
import { parseAndExecuteVoiceCommand } from '../../utils/voiceCommandParser';
import type { ObdRawFrameEntry } from '../../services/obd/ObdTypes';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

async function main() {
  console.log('\n=== AutoElectric Lab Pro: OBD-II Bluetooth Diagnostic Integration Suite ===\n');

  await runTest('1. ELM327 Parser classifies all adapter status & error tokens and parses ATRV voltage', () => {
    assert.equal(classifyElm327StatusToken(['SEARCHING...', '7E8 06 41 00 BE 3F A8 13']), 'DATA_RESPONSE');
    assert.equal(classifyElm327StatusToken(['NO DATA']), 'NO_DATA');
    assert.equal(classifyElm327StatusToken(['UNABLE TO CONNECT']), 'UNABLE_TO_CONNECT');
    assert.equal(classifyElm327StatusToken(['BUS INIT: ...ERROR']), 'BUS_INIT_ERROR');
    assert.equal(classifyElm327StatusToken(['CAN ERROR']), 'CAN_ERROR');
    assert.equal(classifyElm327StatusToken(['STOPPED']), 'STOPPED');
    assert.equal(classifyElm327StatusToken(['BUFFER FULL']), 'BUFFER_FULL');
    assert.equal(classifyElm327StatusToken(['ACT ALERT']), 'ACT_ALERT');
    assert.equal(classifyElm327StatusToken(['LP ALERT']), 'LP_ALERT');
    assert.equal(classifyElm327StatusToken(['?']), 'UNKNOWN_COMMAND');

    const atrv = parseAtrvVoltage(['14.1V']);
    assert.equal(atrv, 14.1);

    const badAtrv = parseAtrvVoltage(['NO DATA']);
    assert.equal(badAtrv, null, 'Missing ATRV voltage must never default to 0');
  });

  await runTest('2. Protocol Detector parses ATDPN 1-9 and auto-negotiated A1-A9 prefixes plus J1979-2 / J1939 boundaries', () => {
    const autoCan = parseElm327ProtocolResponse('A6', 'AUTO, ISO 15765-4 (CAN 11/500)');
    assert.equal(autoCan.normalizedNumber, '6');
    assert.equal(autoCan.rawCode, 'A6');
    assert.equal(autoCan.isAutoDetected, true);
    assert.equal(autoCan.family, 'ISO_15765_4_CAN');
    assert.equal(autoCan.canAddressBits, 11);
    assert.equal(autoCan.baudRateKbps, 500);
    assert.equal(autoCan.isSupportedStandardObd2, true);

    const kwpFast = parseElm327ProtocolResponse('A5', 'ISO 14230-4 (KWP FAST)');
    assert.equal(kwpFast.normalizedNumber, '5');
    assert.equal(kwpFast.isAutoDetected, true);
    assert.equal(kwpFast.family, 'ISO_14230_4_KWP');

    const udsNotice = parseElm327ProtocolResponse('UDS', 'SAE J1979-2 OBDonUDS');
    assert.equal(udsNotice.isSupportedStandardObd2, false);
    assert.equal(udsNotice.family, 'UNSUPPORTED_SCOPE');

    const j1939Notice = parseElm327ProtocolResponse('A', 'SAE J1939 (CAN 29/250)');
    assert.equal(j1939Notice.isSupportedStandardObd2, false);
    assert.equal(j1939Notice.family, 'UNSUPPORTED_SCOPE');
  });

  await runTest('3. Multi-ECU (7E8 ECM / 7E9 TCM) and ISO-TP multiframe reassembly preserve ECU attribution', () => {
    const multiEcuParsed = parseElm327Response(
      '0100',
      '7E8 06 41 00 BE 3F A8 13\r\n7E9 06 41 00 98 18 00 01\r\n>',
      25
    );
    assert.equal(multiEcuParsed.statusToken, 'DATA_RESPONSE');
    assert.equal(multiEcuParsed.ecuFrames.length, 2);
    assert.equal(multiEcuParsed.ecuFrames[0].ecuHeader, '7E8');
    assert.equal(multiEcuParsed.ecuFrames[0].modeHex, '01');
    assert.equal(multiEcuParsed.ecuFrames[1].ecuHeader, '7E9');

    // ISO-TP multiframe VIN response with First Frame (10 14) and Consecutive Frames (21, 22)
    const multiframeVin = parseElm327Response(
      '0902',
      '7E8 10 14 49 02 01 31 48 47\r\n7E8 21 43 4D 38 32 36 33 33\r\n7E8 22 41 30 30 34 33 35 32\r\n>',
      40
    );
    assert.equal(multiframeVin.ecuFrames.length, 1);
    assert.equal(multiframeVin.ecuFrames[0].isMultiframe, true);
    assert.equal(multiframeVin.ecuFrames[0].modeHex, '09');
    assert.equal(multiframeVin.ecuFrames[0].pidHex, '02');
  });

  await runTest('4. Mode 01 Supported PID Bitmaps, exact 19-PID formulas, and 6-state ObdValue quality model', () => {
    const bitmapParsed = parseElm327Response(
      '0100',
      '7E8 06 41 00 BE 3F A8 13 >',
      15
    );
    const supported00 = decodeSupportedPidBitmap(0x00, bitmapParsed.ecuFrames[0].dataBytes);
    assert.ok(supported00.has('010C'), 'PID 010C (RPM) must be marked supported');
    assert.ok(supported00.has('010D'), 'PID 010D (Speed) must be marked supported');
    assert.ok(supported00.has('0105'), 'PID 0105 (Coolant) must be marked supported');

    // RPM: 0x0D 0x48 = 3400 / 4 = 850 RPM
    const rpmParsed = parseElm327Response('010C', '7E8 04 41 0C 0D 48 >', 12);
    const rpmVal = decodePidCommandResult('010C', rpmParsed, supported00);
    assert.equal(rpmVal.status, 'AVAILABLE');
    assert.equal(rpmVal.value, 850);
    assert.equal(rpmVal.ecuHeader, '7E8');

    // Coolant Temp: 0x80 (128) - 40 = 88 °C
    const ectParsed = parseElm327Response('0105', '7E8 03 41 05 80 >', 12);
    const ectVal = decodePidCommandResult('0105', ectParsed, supported00);
    assert.equal(ectVal.status, 'AVAILABLE');
    assert.equal(ectVal.value, 88);

    // Control Module Voltage (0142): 0x37 0x14 = 14100 / 1000 = 14.1 V
    const cmvParsed = parseElm327Response('0142', '7E8 04 41 42 37 14 >', 12);
    const cmvVal = decodePidCommandResult('0142', cmvParsed, new Set(['0142']));
    assert.equal(cmvVal.status, 'AVAILABLE');
    assert.equal(cmvVal.value, 14.1);

    // Unsupported PID must return status UNSUPPORTED and value: undefined (never 0)
    const unsupportedVal = decodePidCommandResult('015C', cmvParsed, new Set(['010C']));
    assert.equal(unsupportedVal.status, 'UNSUPPORTED');
    assert.equal(unsupportedVal.value, undefined);

    // Stale threshold check
    const staleVal = evaluateObdValueFreshness(rpmVal, 'FAST', rpmVal.timestamp + 5000);
    assert.equal(staleVal.status, 'STALE');

    const initSnap = createInitialTelemetrySnapshot(new Set(['010C']));
    assert.equal(initSnap['010C'].status, 'NOT_YET_QUERIED');
    assert.equal(initSnap['010C'].value, undefined);
    assert.equal(initSnap['015C'].status, 'UNSUPPORTED');
  });

  await runTest('5. SAE J2012 DTC Decoder handles P/C/B/U domains, multi-ECU attribution, and Mode 0A Permanent immunity', () => {
    assert.equal(decodeTwoByteDtc(0x01, 0x71), 'P0171');
    assert.equal(decodeTwoByteDtc(0x41, 0x20), 'C0120');
    assert.equal(decodeTwoByteDtc(0x81, 0x05), 'B0105');
    assert.equal(decodeTwoByteDtc(0xC1, 0x00), 'U0100');

    const mode03Parsed = parseElm327Response(
      '03',
      '7E8 06 43 02 01 71 03 01\r\n7E9 04 43 01 07 00\r\n>',
      30
    );
    const storedDtcs = decodeDtcCommandResult('03', mode03Parsed);
    assert.equal(storedDtcs.length, 3);
    assert.equal(storedDtcs[0].code, 'P0171');
    assert.equal(storedDtcs[0].ecuHeader, '7E8');
    assert.equal(storedDtcs[0].clearedByMode04, true);
    assert.equal(storedDtcs[2].code, 'P0700');
    assert.equal(storedDtcs[2].ecuHeader, '7E9');

    const mode0AParsed = parseElm327Response('0A', '7E8 04 4A 01 04 20 >', 25);
    const permanentDtcs = decodeDtcCommandResult('0A', mode0AParsed);
    assert.equal(permanentDtcs.length, 1);
    assert.equal(permanentDtcs[0].code, 'P0420');
    assert.equal(permanentDtcs[0].modeLabel, 'PERMANENT');
    assert.equal(
      permanentDtcs[0].clearedByMode04,
      false,
      'Mode 0A Permanent DTCs must be marked clearedByMode04: false'
    );
  });

  await runTest('6. Mode 02 Freeze-Frame Decoder preserves explicit frame numbers (00, 01) and triggering DTC', () => {
    assert.equal(buildMode02FreezeFrameCommand('0C', 0), '020C00');
    assert.equal(buildMode02FreezeFrameCommand('0C', 1), '020C01');

    const responses = {
      '02': parseElm327Response('020201', '7E8 05 42 02 01 01 71 >', 15),
      '0C': parseElm327Response('020C01', '7E8 05 42 0C 01 1A 90 >', 15),
      '05': parseElm327Response('020501', '7E8 04 42 05 01 82 >', 15),
    };

    const snapshot = decodeFreezeFrameResponses(1, responses);
    assert.equal(snapshot.frameNumber, 1);
    assert.equal(snapshot.frameHex, '01');
    assert.equal(snapshot.triggerDtc, 'P0171');
    assert.equal(snapshot.metrics['010C'].value, 1700);
    assert.equal(snapshot.metrics['0105'].value, 90);
  });

  await runTest('7. Mode 06 Monitors and Mode 09 Vehicle Info decode multiframe VIN, CALID, CVN & ECU Name', () => {
    const vinResp = parseElm327Response(
      '0902',
      '7E8 10 14 49 02 01 31 48 47\r\n7E8 21 43 4D 38 32 36 33 33\r\n7E8 22 41 30 30 34 33 35 32\r\n>',
      30
    );
    const calIdResp = parseElm327Response(
      '0904',
      '7E8 10 0C 49 04 01 33 37 38\r\n7E8 21 30 35 2D 52 41 41\r\n>',
      25
    );
    const cvnResp = parseElm327Response('0906', '7E8 07 49 06 01 A4 B2 9C 11 >', 20);
    const nameResp = parseElm327Response(
      '090A',
      '7E8 10 0C 49 0A 01 45 43 4D\r\n7E8 21 2D 45 6E 67 69 6E\r\n>',
      20
    );

    const info = assembleMode09VehicleInfo({
      vinResult: vinResp,
      calIdResult: calIdResp,
      cvnResult: cvnResp,
      ecuNameResult: nameResp,
    });

    assert.equal(info.vin.status, 'AVAILABLE');
    assert.equal(info.vin.value, '1HGCM82633A004352');
    assert.ok(info.calibrationIds[0].includes('37805-RAA'));
    assert.equal(info.calibrationVerificationNumbers[0], '7E8:A4B29C11');
    assert.ok(info.ecuNames['7E8'].includes('ECM-Engin'));

    const mode06Resp = parseElm327Response(
      '0601',
      '7E8 10 0A 46 01 01 0A 01 A4\r\n7E8 21 00 00 03 E8 00 00 00 >',
      20
    );
    const monitors = decodeMode06Results(mode06Resp);
    assert.equal(monitors.length, 1);
    assert.equal(monitors[0].passed, true);
    assert.equal(monitors[0].measuredValue, 420);
  });

  await runTest('8. Mode 04 Safety Gate blocks unauthenticated, voice, AI, expired, reused, and disconnected tokens', () => {
    const gate = new ObdSafetyAuthorizationGate();
    const preSnap = gate.recordPreClearSnapshot({
      sessionId: 'sess-1',
      adapterId: 'adapter-1',
      vehicleSignature: 'VIN-SIG-1',
      storedDtcs: [],
      pendingDtcs: [],
      permanentDtcs: [],
      freezeFrames: [],
    });

    // 8a. Block UNLICENSED role
    assert.throws(() =>
      gate.issueAuthorizationToken({
        userId: 'user-1',
        operatorAccessMode: 'UNLICENSED',
        sessionId: 'sess-1',
        adapterId: 'adapter-1',
        vehicleSignature: 'VIN-SIG-1',
        preClearSnapshot: preSnap,
        warningsAcknowledged: true,
        typedConfirmation: 'CLEAR',
        executionSource: 'DIRECT_UI_CONFIRMATION',
        nowMs: 1000,
      })
    );

    // 8b. Block VOICE_COMMAND and AI_ASSISTANT origins even with ADMIN role
    assert.throws(() =>
      gate.issueAuthorizationToken({
        userId: 'user-1',
        operatorAccessMode: 'ADMIN',
        sessionId: 'sess-1',
        adapterId: 'adapter-1',
        vehicleSignature: 'VIN-SIG-1',
        preClearSnapshot: preSnap,
        warningsAcknowledged: true,
        typedConfirmation: 'CLEAR',
        executionSource: 'VOICE_COMMAND',
        nowMs: 1000,
      })
    );

    assert.throws(() =>
      gate.issueAuthorizationToken({
        userId: 'user-1',
        operatorAccessMode: 'ADMIN',
        sessionId: 'sess-1',
        adapterId: 'adapter-1',
        vehicleSignature: 'VIN-SIG-1',
        preClearSnapshot: preSnap,
        warningsAcknowledged: true,
        typedConfirmation: 'CLEAR',
        executionSource: 'AI_ASSISTANT',
        nowMs: 1000,
      })
    );

    // 8c. Issue valid token for TRIAL_ACTIVE with pre-clear snapshot and typed CLEAR
    const token = gate.issueAuthorizationToken({
      userId: 'user-1',
      operatorAccessMode: 'TRIAL_ACTIVE',
      sessionId: 'sess-1',
      adapterId: 'adapter-1',
      vehicleSignature: 'VIN-SIG-1',
      preClearSnapshot: preSnap,
      warningsAcknowledged: true,
      typedConfirmation: 'CLEAR',
      executionSource: 'DIRECT_UI_CONFIRMATION',
      nowMs: 1000,
    });
    assert.equal(token.consumed, false);

    // 8d. Consume token once -> succeeds; second consumption -> throws
    const consumed = gate.validateAndConsumeToken({
      tokenId: token.tokenId,
      userId: 'user-1',
      sessionId: 'sess-1',
      adapterId: 'adapter-1',
      vehicleSignature: 'VIN-SIG-1',
      executionSource: 'DIRECT_UI_CONFIRMATION',
      nowMs: 2000,
    });
    assert.equal(consumed.consumed, true);

    assert.throws(
      () =>
        gate.validateAndConsumeToken({
          tokenId: token.tokenId,
          userId: 'user-1',
          sessionId: 'sess-1',
          adapterId: 'adapter-1',
          vehicleSignature: 'VIN-SIG-1',
          executionSource: 'DIRECT_UI_CONFIRMATION',
          nowMs: 2500,
        }),
      /already been consumed/
    );

    // 8e. Expired token (>60s) -> throws
    const token2 = gate.issueAuthorizationToken({
      userId: 'user-1',
      operatorAccessMode: 'ADMIN',
      sessionId: 'sess-1',
      adapterId: 'adapter-1',
      vehicleSignature: 'VIN-SIG-1',
      preClearSnapshot: preSnap,
      warningsAcknowledged: true,
      typedConfirmation: 'CLEAR',
      executionSource: 'DIRECT_UI_CONFIRMATION',
      nowMs: 1000,
    });
    assert.throws(
      () =>
        gate.validateAndConsumeToken({
          tokenId: token2.tokenId,
          userId: 'user-1',
          sessionId: 'sess-1',
          adapterId: 'adapter-1',
          vehicleSignature: 'VIN-SIG-1',
          executionSource: 'DIRECT_UI_CONFIRMATION',
          nowMs: 70_000,
        }),
      /expired/
    );
  });

  await runTest('9. Outbound command allowlist blocks unauthorized Mode 04, Mode 08, and UDS write services while preserving bench isolation', () => {
    assert.equal(ELM327_INIT_SEQUENCE[0], 'ATZ');
    assert.equal(ELM327_INIT_SEQUENCE.includes('ATH1'), true);

    // Block raw Mode 04 without token
    const raw04 = validateOutboundObdCommand('04');
    assert.equal(raw04.allowed, false);

    // Block Mode 08 actuator control and UDS write services (0x2E, 0x27, 0x31, 0x34)
    assert.equal(validateOutboundObdCommand('0801').allowed, false);
    assert.equal(validateOutboundObdCommand('2EF190').allowed, false);
    assert.equal(validateOutboundObdCommand('2701').allowed, false);
    assert.equal(validateOutboundObdCommand('3101FF00').allowed, false);
    assert.equal(validateOutboundObdCommand('340044').allowed, false);

    // Verify physical ECU bench hardware remains strictly locked to SOFTWARE_SIMULATION_ONLY
    const benchBoundary = inspectBenchHardwareAbstractionStatus();
    assert.equal(benchBoundary.mode, 'SOFTWARE_SIMULATION_ONLY');
    assert.equal(benchBoundary.isPhysicalHardwareConnected, false);

    // Verify voice command parser blocks spoken Mode 04 clear requests
    const voiceBlocked = parseAndExecuteVoiceCommand('clear obd mode 04 codes', [], {
      setVoltage: () => {},
      resetLab: () => {},
      attachProbeToPin: () => {},
      setPowerSupplyOutput: () => {},
      switchTab: () => {},
    });
    assert.equal(voiceBlocked.matched, true);
    assert.equal(voiceBlocked.status, 'FAILED');
  });

  await runTest('10. End-to-End Controller connect -> scan -> protected Mode 04 clear clears Stored/Pending while Mode 0A Permanent remains', async () => {
    resetObdPersistenceForTests();
    const controller = new ObdDiagnosticController();
    await controller.connectAndInitialize('DETERMINISTIC_SIMULATION_ADAPTER', {
      preferredProtocolCode: '0',
    });

    const snapBefore = controller.getSnapshot();
    assert.equal(snapBefore.connectionState, 'ECU_RESPONDING');
    assert.equal(snapBefore.storedDtcs.length, 3, 'Should have 3 stored DTCs across 7E8 and 7E9');
    assert.equal(snapBefore.pendingDtcs.length, 1, 'Should have 1 pending DTC');
    assert.equal(snapBefore.permanentDtcs.length, 1, 'Should have 1 permanent Mode 0A DTC (P0420)');

    // Capture pre-clear snapshot
    const preSnap = await controller.capturePreClearSnapshot();
    assert.ok(preSnap.snapshotId.startsWith('snap-m04-'));

    // Issue single-use Mode 04 token and execute clear
    const token = controller.issueMode04Token({
      userId: 'engineer-1',
      operatorAccessMode: 'ADMIN',
      warningsAcknowledged: true,
      typedConfirmation: 'CLEAR',
      executionSource: 'DIRECT_UI_CONFIRMATION',
    });

    const audit = await controller.executeAuthorizedMode04Clear({
      tokenId: token.tokenId,
      userId: 'engineer-1',
      executionSource: 'DIRECT_UI_CONFIRMATION',
    });
    assert.equal(audit.verificationPassed, true);
    assert.equal(audit.postClearStoredDtcCodes.length, 0, 'Mode 03 Stored DTCs must be cleared');
    assert.equal(audit.postClearPendingDtcCodes.length, 0, 'Mode 07 Pending DTCs must be cleared');
    assert.equal(
      audit.postClearPermanentDtcCodes.length,
      1,
      'Mode 0A Permanent DTC (P0420) must remain after Mode 04 clear'
    );

    await controller.disconnect();
  });

  await runTest('11. Privacy Redaction scrubs full VINs, partial VINs, Mode 09 hex VIN streams, and license plates; Frame Chunker enforces <48 KB chunks', () => {
    const rawDiagnosticText =
      'Customer VIN: 1HGCM82633A004352 and partial VIN: 1HGCM82633A plus Mode 09 stream 49 02 01 31 48 47 43 4D 38 32 36 33 33 41 30 30 34 33 35 32 on PLATE: ABC-1234';
    const redacted = scrubSensitiveDataForCloud(rawDiagnosticText);

    assert.equal(redacted.sanitizedText.includes('1HGCM82633A004352'), false);
    assert.equal(redacted.sanitizedText.includes('[REDACTED_VIN]'), true);
    assert.equal(redacted.sanitizedText.includes('[REDACTED_MODE09_VIN_HEX]'), true);
    assert.equal(redacted.sanitizedText.includes('[REDACTED_PLATE]'), true);
    assert.equal(maskVinForPersistence('1HGCM82633A004352'), '1HGCM82633A******');

    // Generate 350 frame log entries and verify chunk partitioning (<=120 frames and <=48 KB per chunk)
    const frames: ObdRawFrameEntry[] = Array.from({ length: 350 }, (_, idx) => ({
      seq: idx + 1,
      timestampMs: 1000 + idx * 50,
      direction: 'RX',
      payload: '7E8 04 41 0C 0D 48 >',
    }));

    const chunks = partitionFrameEntriesIntoChunks('obd-sess-chunk-test', frames);
    assert.equal(chunks.length, 3, '350 frames @ max 120 frames/chunk must produce 3 chunks');
    for (const chunk of chunks) {
      assert.ok(chunk.entryCount <= 120);
      assert.ok(chunk.byteEstimate <= 48_000);
    }

    const aiPayload = buildPrivacySafeObdAiPayload({
      id: 'obd-sess-1',
      ownerId: 'user-1',
      title: 'Session VIN 1HGCM82633A004352',
      adapterId: 'sim-1',
      adapterName: 'Sim Adapter',
      transportType: 'DETERMINISTIC_SIMULATION_ADAPTER',
      protocolCode: 'A6',
      protocolName: 'ISO 15765-4 CAN (11 bit ID, 500 kbaud)',
      redactedVinMask: '1HG***********352',
      supplyVoltageV: 14.1,
      storedDtcCount: 0,
      pendingDtcCount: 0,
      permanentDtcCount: 0,
      storedDtcs: [],
      pendingDtcs: [],
      permanentDtcs: [],
      freezeFrames: [],
      latestLiveMetrics: {},
      mode04AuditCount: 0,
      frameChunkCount: 1,
      startedAtMs: 1000,
      updatedAtMs: 2000,
      schemaVersion: 2,
    });
    assert.equal(
      aiPayload.formattedPrompt.includes('1HGCM82633A004352'),
      false,
      'AI payload must never contain unredacted 17-character VIN'
    );
  });

  await runTest('12. Permissions-Policy headers and NavigationDrawer structure preservation', () => {
    const apiAppSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/server/createApiApp.ts'),
      'utf8'
    );
    const vercelJsonSrc = fs.readFileSync(
      path.join(process.cwd(), 'vercel.json'),
      'utf8'
    );
    const drawerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/NavigationDrawer.tsx'),
      'utf8'
    );

    assert.ok(
      apiAppSrc.includes('usb=(self), serial=(self), bluetooth=(self)'),
      'createApiApp.ts must allow first-party WebUSB, Web Serial, and Web Bluetooth'
    );
    assert.ok(
      vercelJsonSrc.includes('usb=(self), serial=(self), bluetooth=(self)'),
      'vercel.json must allow first-party WebUSB, Web Serial, and Web Bluetooth'
    );
    assert.ok(
      drawerSrc.includes('w-[316px] sm:w-[338px]'),
      'NavigationDrawer width and structure must remain unchanged'
    );
  });

  await runTest('13. OBD-II to Virtual Bench Replay Bridge maps multi-ECU DTCs to exact 16-pin MNA faults without coercing missing PIDs', async () => {
    resetObdPersistenceForTests();
    const controller = new ObdDiagnosticController();
    await controller.connectAndInitialize('DETERMINISTIC_SIMULATION_ADAPTER', {
      preferredProtocolCode: '0',
    });
    await controller.runAdaptivePollCycle();

    const snap = controller.getSnapshot();
    const p0171 = snap.storedDtcs.find((d) => d.code === 'P0171');
    const p0301 = snap.storedDtcs.find((d) => d.code === 'P0301');
    const p0700 = snap.storedDtcs.find((d) => d.code === 'P0700' && d.ecuHeader === '7E9');
    assert.ok(p0171, 'P0171 must be present in simulated stored DTCs');
    assert.ok(p0301, 'P0301 must be present in simulated stored DTCs');
    assert.ok(p0700, 'P0700 from TCM 7E9 must be present in simulated stored DTCs');

    const p0171Replay = buildDtcBenchReplayPayload(p0171, snap, 'BENCH_LAB');
    assert.equal(p0171Replay.synthesizedScenario.focusPinId, 'ecu-pin-15');
    assert.equal(p0171Replay.synthesizedScenario.faultsToInject[0].pinId, 'ecu-pin-15');
    assert.equal(p0171Replay.targetDestination, 'BENCH_LAB');

    const p0301Replay = buildDtcBenchReplayPayload(p0301, snap, 'THREE_D_TWIN');
    assert.equal(p0301Replay.synthesizedScenario.focusPinId, 'ecu-pin-10');
    assert.equal(p0301Replay.targetDestination, 'THREE_D_TWIN');

    const p0700Replay = buildDtcBenchReplayPayload(p0700, snap, 'BENCH_LAB');
    assert.equal(p0700Replay.synthesizedScenario.focusPinId, 'ecu-pin-13');
    assert.equal(p0700Replay.triggerDtc?.ecuHeader, '7E9');

    // Verify CKP (P0335), VBAT Low (P0562), CAN Bus Off (U0001), and fallback DTC mappings
    assert.equal(resolveDtcToBenchMapping('P0335').ckpSignalLost, true);
    assert.equal(resolveDtcToBenchMapping('P0562').psuVoltageOverride, 10.2);
    assert.equal(resolveDtcToBenchMapping('U0001').focusPinId, 'ecu-pin-13');
    assert.equal(resolveDtcToBenchMapping('B1234').confidence, 'SUBSYSTEM_FALLBACK');

    await controller.disconnect();
  });

  await runTest('14. Mode 02 Freeze-Frame Replay & Live Telemetry Sync solve cleanly through MNA while keeping bench hardware SOFTWARE_SIMULATION_ONLY', async () => {
    resetObdPersistenceForTests();
    const controller = new ObdDiagnosticController();
    await controller.connectAndInitialize('DETERMINISTIC_SIMULATION_ADAPTER', {
      preferredProtocolCode: '0',
    });
    const ff0 = await controller.queryFreezeFrame(0);
    await controller.runAdaptivePollCycle();
    const snap = controller.getSnapshot();

    const ffReplay = buildFreezeFrameBenchReplayPayload(ff0, snap, 'BENCH_LAB');
    assert.equal(ffReplay.sourceType, 'FREEZE_FRAME_REPLAY');
    assert.equal(ffReplay.freezeFrameNumber, 0);
    assert.equal(ffReplay.synthesizedScenario.rpmOverride.rpm, 2150);

    const ectOverride = ffReplay.synthesizedScenario.componentOverrides?.find(
      (o) => o.componentId === 'comp-ect'
    );
    const mapOverride = ffReplay.synthesizedScenario.componentOverrides?.find(
      (o) => o.componentId === 'comp-map'
    );
    assert.equal(ectOverride?.state.tempCelsius, 91);
    assert.equal(mapOverride?.state.pressureKpa, 58);

    // Solve replayed scenario through the MNA circuit solver
    const replayedComponents = DEFAULT_BENCH_COMPONENTS.map((comp) => {
      const ov = ffReplay.synthesizedScenario.componentOverrides?.find(
        (o) => o.componentId === comp.id
      );
      return ov ? { ...comp, state: { ...comp.state, ...ov.state } } : comp;
    });
    const replayedFaults = ffReplay.synthesizedScenario.faultsToInject.map((f) => ({
      pinId: f.pinId,
      faultType: f.faultType,
      description: f.description,
      timestamp: Date.now(),
    }));
    const solution = solveCircuit(
      {
        voltageSetting: ffReplay.synthesizedScenario.psuOverride?.voltageSetting ?? 12.6,
        currentLimit: 5.0,
        isOutputEnabled: true,
        preset: 'CUSTOM',
      },
      DEFAULT_ECU_PINS,
      replayedFaults,
      DEFAULT_WIRES,
      replayedComponents,
      {
        mode: 'V_DC',
        redProbe: {
          attachedToPinId: ffReplay.synthesizedScenario.focusPinId,
          attachedLabel: ffReplay.synthesizedScenario.focusPinLabel,
        },
        blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND' },
        isPowered: true,
        rangeAuto: true,
        holdValue: false,
      },
      { rpm: ffReplay.synthesizedScenario.rpmOverride.rpm, isInjectorFiring: true }
    );
    assert.equal(solution.solverStatus, 'VALID');
    assert.ok(Number.isFinite(solution.nodeVoltages[ffReplay.synthesizedScenario.focusPinId]));

    // Live Telemetry Sync creates a zero-fault nominal harness payload
    const liveSync = buildLiveTelemetrySyncPayload(snap, 'BENCH_LAB');
    assert.equal(liveSync.sourceType, 'LIVE_TELEMETRY_SYNC');
    assert.equal(liveSync.synthesizedScenario.faultsToInject.length, 0);
    assert.equal(liveSync.synthesizedScenario.rpmOverride.rpm, 848);

    // Confirm physical bench hardware remains strictly locked to SOFTWARE_SIMULATION_ONLY
    const benchBoundary = inspectBenchHardwareAbstractionStatus();
    assert.equal(benchBoundary.mode, 'SOFTWARE_SIMULATION_ONLY');
    assert.equal(benchBoundary.isPhysicalHardwareConnected, false);

    await controller.disconnect();
  });

  await runTest('15. ISO-TP Negative Response (0x7F), Colon/CF Sequencing & Multi-Record Mode 06 UASID Scaling', () => {
    // 15a. Negative Response Code (0x7F 22 31 Request Out of Range)
    const nrcRes = parseElm327Response('22F190', '7E8 03 7F 22 31 >', 18);
    assert.equal(nrcRes.ecuFrames.length, 1);
    assert.equal(nrcRes.ecuFrames[0].modeHex, '7F');
    assert.equal(nrcRes.ecuFrames[0].negativeResponse?.serviceIdHex, '22');
    assert.equal(nrcRes.ecuFrames[0].negativeResponse?.nrcHex, '31');
    assert.equal(nrcRes.negativeResponses?.[0]?.description, 'Request Out of Range');

    // 15b. Colon-indexed multiframe lines arriving out of order must reassemble cleanly by seqIndex
    const colonRes = parseElm327Response(
      '0902',
      '014\r\n2: 41 30 30 34 33 35 32\r\n0: 49 02 01 31 48 47\r\n1: 43 4D 38 32 36 33 33 >',
      22
    );
    assert.equal(colonRes.ecuFrames[0]?.isMultiframe, true);
    assert.ok(colonRes.ecuFrames[0]?.dataBytes.length >= 17);

    // 15c. CAN DTC explicit count handles padded trailing bytes cleanly
    const paddedDtcRes = parseElm327Response('03', '7E8 06 43 02 01 71 03 01 00 >', 15);
    const paddedDtcs = decodeDtcCommandResult('03', paddedDtcRes);
    assert.deepEqual(
      paddedDtcs.map((d) => d.code),
      ['P0171', 'P0301']
    );

    // 15d. Multi-record Mode 06 with UASID physical units
    const multiM06 = parseElm327Response(
      '0601',
      '7E8 10 12 46 01 01 05 01 90\r\n7E8 21 00 64 03 E8 02 10 00\r\n7E8 22 1E 00 0A 00 32 00 00 >',
      24
    );
    const parsedM06 = decodeMode06Results(multiM06);
    assert.equal(parsedM06.length, 2, 'Both 8-byte Mode 06 monitor records must decode');
    assert.equal(parsedM06[0].unit, 'mV');
    assert.equal(parsedM06[0].measuredValue, 400);
    assert.equal(parsedM06[1].unit, 'ms');
    assert.equal(parsedM06[1].measuredValue, 30);
  });

  await runTest('16. Bi-directional Bench MNA -> Simulated OBD-II ECU loop updates live PIDs & clears repaired DTCs', async () => {
    resetObdPersistenceForTests();
    const controller = new ObdDiagnosticController();
    await controller.connectAndInitialize('DETERMINISTIC_SIMULATION_ADAPTER', {
      preferredProtocolCode: '0',
    });

    // Inject active bench fault P0122 & elevated RPM -> simulated OBD reflects fault immediately
    const syncedFault = controller.syncBenchStateToSimulatedObd({
      supplyVoltageV: 13.9,
      rpm: 2450,
      throttlePct: 48,
      mapKpa: 64,
      coolantTempC: 92,
      activeDtcCodes: ['P0122'],
    });
    assert.equal(syncedFault, true);
    await controller.refreshAllDtcs();
    await controller.runAdaptivePollCycle();
    const faultySnap = controller.getSnapshot();
    assert.deepEqual(
      faultySnap.storedDtcs.map((d) => d.code),
      ['P0122']
    );
    assert.equal(faultySnap.liveMetrics['010C'].value, 2450);

    // Repair bench -> clear active DTCs -> simulated ECU stored/pending DTCs resolve
    controller.syncBenchStateToSimulatedObd({
      supplyVoltageV: 14.1,
      rpm: 850,
      throttlePct: 20,
      mapKpa: 42,
      coolantTempC: 85,
      activeDtcCodes: [],
    });
    await controller.refreshAllDtcs();
    await controller.runAdaptivePollCycle();
    const repairedSnap = controller.getSnapshot();
    assert.equal(repairedSnap.storedDtcs.length, 0);
    assert.equal(repairedSnap.liveMetrics['010C'].value, 850);

    await controller.disconnect();
  });

  await runTest('17. Extended SAE J1979 PIDs (0122/0123/0124/0151) & I/M Readiness Bitmask Decoder', () => {
    const frpDirect = parseElm327Response('0123', '7E8 04 41 23 01 40 >', 12);
    const decodedFrpDirect = decodePidCommandResult('0123', frpDirect);
    assert.equal(decodedFrpDirect.status, 'AVAILABLE');
    assert.equal(decodedFrpDirect.value, 3200);

    const lambdaRes = parseElm327Response('0124', '7E8 06 41 24 80 00 80 00 >', 12);
    const decodedLambda = decodePidCommandResult('0124', lambdaRes);
    assert.equal(decodedLambda.status, 'AVAILABLE');
    assert.equal(decodedLambda.value, 1);

    const fuelTypeRes = parseElm327Response('0151', '7E8 03 41 51 04 >', 10);
    const decodedFuel = decodePidCommandResult('0151', fuelTypeRes);
    assert.equal(decodedFuel.status, 'AVAILABLE');
    assert.equal(decodedFuel.value, 'Diesel');

    const readiness = decodeObdReadinessMonitors([0x82, 0x07, 0x65, 0x01]);
    assert.equal(readiness.milOn, true);
    assert.equal(readiness.dtcCount, 2);
    assert.equal(readiness.sparkOrCompression, 'SPARK');
    assert.ok(readiness.monitors.some((m) => m.name === 'Misfire' && m.supported && m.complete));
  });

  await runTest('18. ISO-14229 UDS (0x10/0x19/0x22), KOEO Active Control Safety Interlock & WebUSB/J2534 Bridge', async () => {
    resetObdPersistenceForTests();
    const controller = new ObdDiagnosticController();
    await controller.connectAndInitialize('DETERMINISTIC_SIMULATION_ADAPTER', {
      preferredProtocolCode: '0',
    });

    // UDS 0x22 F187 OEM Part Number & F190 VIN
    const partDid = await controller.readUdsDid('F187');
    assert.equal(partDid.ok, true);
    assert.equal(partDid.asciiValue, '89661-02K40');

    const vinDid = await controller.readUdsDid('F190');
    assert.equal(vinDid.ok, true);
    assert.ok(vinDid.asciiValue && vinDid.asciiValue.length === 17);

    // UDS 0x10 03 + 0x19 02 Extended Status Mask DTC Scan
    controller.syncBenchStateToSimulatedObd({ activeDtcCodes: ['P0335', 'U0100'] });
    const udsDtcs = await controller.scanUdsExtendedDtcs('FF');
    assert.equal(udsDtcs.ok, true);
    assert.equal(udsDtcs.dtcs.length, 2);
    assert.equal(udsDtcs.dtcs[0].flags.confirmedDtc, true);
    assert.equal(udsDtcs.dtcs[0].flags.testFailed, true);

    // Strict Safety Interlock rejects AI/voice/moving vehicle, permits stationary KOEO Direct UI
    const aiDenied = evaluateUdsActiveControlSafety({
      serviceIdHex: '2F',
      executionSource: 'AI_ASSISTANT',
      explicitConfirmation: true,
      ignitionOn: true,
      vehicleSpeedKmh: 0,
      engineRpm: 0,
    });
    assert.equal(aiDenied.allowed, false);

    const movingDenied = evaluateUdsActiveControlSafety({
      serviceIdHex: '31',
      executionSource: 'DIRECT_UI_CONFIRMATION',
      explicitConfirmation: true,
      ignitionOn: true,
      vehicleSpeedKmh: 28,
      engineRpm: 1600,
    });
    assert.equal(movingDenied.allowed, false);

    const koeoAllowed = evaluateUdsActiveControlSafety({
      serviceIdHex: '2F',
      executionSource: 'DIRECT_UI_CONFIRMATION',
      explicitConfirmation: true,
      ignitionOn: true,
      vehicleSpeedKmh: 0,
      engineRpm: 0,
    });
    assert.equal(koeoAllowed.allowed, true);

    // J2534 Transport cleanly fails with explicit boundary notice when no host bridge / WebUSB is present
    const j2534 = new WebUsbJ2534BridgeTransport();
    assert.equal(j2534.transportType, 'WEB_USB_J2534_BRIDGE');
    await assert.rejects(() => j2534.connect(), /WebUSB|J2534/);

    await controller.disconnect();
  });

  console.log(`\nOBD-II Bluetooth Diagnostic Suite Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
