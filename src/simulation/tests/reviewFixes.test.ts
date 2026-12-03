/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

// Regression tests for the deep-review fixes: strict secrets policy, lab-report ECDSA signatures,
// global PIN throttling and weak master-PIN rejection.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isStrictProductionSecrets } from '../../server/services/secretsPolicy';

// --- secrets policy
assert.equal(isStrictProductionSecrets({ NODE_ENV: 'production' } as any), true);
assert.equal(isStrictProductionSecrets({ NODE_ENV: 'production', VECL_STRICT_PRODUCTION_SECRETS: 'false' } as any), false);
assert.equal(isStrictProductionSecrets({ NODE_ENV: 'development' } as any), false);
assert.equal(isStrictProductionSecrets({ VECL_STRICT_PRODUCTION_SECRETS: 'true' } as any), true);
console.log('PASS secretsPolicy');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-'));
process.env.VECL_DATA_DIR = dir;

(async () => {
  // --- lab report signature round trip (server sign -> WebCrypto verify)
  const crypto = await import('node:crypto');
  const lic = await import('../../server/services/offlineLicenseCrypto');
  lic.setOfflineLicenseDataDirForTests(dir);
  const hash = crypto.createHash('sha256').update('report-payload').digest('hex');
  const sig = lic.signLabReportHash(hash, 1_700_000_000_000);
  const jwk = lic.getPublicVerificationKeyJwk();
  const key = await crypto.subtle.importKey('jwk', jwk as any, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const b = Buffer.from(sig.signature.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const input = `AELP-LAB-REPORT-v1|${sig.sha256Hash}|${sig.signedAtMs}`;
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b, new TextEncoder().encode(input)), true);
  const tampered = `AELP-LAB-REPORT-v1|${'0'.repeat(64)}|${sig.signedAtMs}`;
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b, new TextEncoder().encode(tampered)), false);
  assert.throws(() => lic.signLabReportHash('nothex'), /INVALID_LAB_REPORT_HASH/);
  console.log('PASS lab report ECDSA sign/verify + tamper + bad hash, keyId', sig.keyId);

  // --- malformed operator JWK must throw, never silently replaced (non-strict and strict)
  lic.setOfflineLicenseDataDirForTests(dir + '-2');
  process.env.AELP_LICENSE_SIGNING_PRIVATE_KEY_JWK = '{not json';
  assert.throws(() => lic.getPublicVerificationKeyJwk(), /OFFLINE_LICENSE_JWK_INVALID/);
  process.env.NODE_ENV = 'production';
  process.env.AELP_LICENSE_SIGNING_PRIVATE_KEY_JWK = '{"kty":"EC","crv":"P-256"}garbage';
  assert.throws(() => lic.getPublicVerificationKeyJwk(), /OFFLINE_LICENSE_JWK_INVALID/);

  // Verify /api/billing/public-key returns structured 503 JSON without HTML stack trace
  const http = await import('node:http');
  const { createAutoelectricApiApp } = await import('../../server/createApiApp');
  const apiApp = createAutoelectricApiApp();
  const srv = http.createServer(apiApp);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  try {
    const addr = srv.address();
    assert.ok(addr && typeof addr !== 'string');
    const badRes = await fetch(`http://127.0.0.1:${addr.port}/api/billing/public-key`);
    assert.equal(badRes.status, 503);
    const badBody = (await badRes.json()) as { status?: string; code?: string };
    assert.equal(badBody.status, 'ERROR');
    assert.equal(badBody.code, 'OFFLINE_LICENSE_KEY_UNAVAILABLE');
  } finally {
    srv.close();
  }
  delete process.env.AELP_LICENSE_SIGNING_PRIVATE_KEY_JWK;
  console.log('PASS malformed JWK fails loudly and /api/billing/public-key returns structured 503 JSON');

  // --- strict production: missing HMAC secret must refuse
  process.env.NODE_ENV = 'production';
  const trial = await import('../../server/services/trialPinService');
  trial.setTrialStoreFilePathForTests(path.join(dir, 'vecl-trials.store.json'));
  // global limiters
  let blocked = 0;
  for (let i = 0; i < 45; i++) {
    if (!trial.checkAdminPinRateLimit(`ip-${i}`).allowed) blocked++;
  }
  assert.equal(blocked, 5); // 40 global budget across rotating IPs
  let tblocked = 0;
  for (let i = 0; i < 310; i++) {
    if (!trial.checkTrialRedeemGlobalRateLimit().allowed) tblocked++;
  }
  assert.equal(tblocked, 10);
  console.log('PASS global admin (40/15min) and trial (300/5min) budgets hold across rotating IPs');

  // weak env admin PIN rejected in production
  process.env.VECL_ADMIN_MASTER_PIN = '1234';
  assert.throws(() => trial.verifyMasterAdminPinAndIssueToken('1234'), /ADMIN_ENV_PIN_TOO_WEAK/);
  assert.throws(() => {
    process.env.VECL_ADMIN_MASTER_PIN = 'correct-horse-9';
    trial.verifyMasterAdminPinAndIssueToken('correct-horse-9');
  }, /LICENSE_HMAC_SECRET_MISSING_OR_WEAK/);
  console.log('PASS production refuses to mint tokens without a 32+ char HMAC secret');

  process.env.VECL_LICENSE_HMAC_SECRET = 'x'.repeat(48);
  assert.ok(trial.verifyMasterAdminPinAndIssueToken('correct-horse-9').adminToken);
  console.log('PASS weak env PIN rejected in production; strong PIN accepted');

  // --- Remastered Phase 0-5 core physics, AI safety, PCB MNA & DB fast-fail checks
  const { CircuitNetwork } = await import('../../simulation/electrical/CircuitNetwork');
  const net = new CircuitNetwork();
  net.addVoltageSource('vs', 'vbat', 'gnd', 12.6, 0.01);
  net.addResistor('r1', 'vbat', 'load', 100);
  net.addResistor('r2', 'load', 'chassis-gnd', 100);
  const netSol = net.solve();
  assert.equal(netSol.solverStatus, 'VALID');
  assert.ok(Math.abs((netSol.nodeVoltages['load'] ?? 0) - 6.3) < 0.05);

  const {
    DEFAULT_BENCH_COMPONENTS,
    DEFAULT_ECU_PINS,
    DEFAULT_WIRES,
    solveCircuit,
  } = await import('../../simulation/ecu/BenchCircuitSolver');
  const psuOn = { voltageSetting: 12.6, currentLimit: 5.0, isOutputEnabled: true, preset: '12V_BENCH' as const };
  const dmmVdc = {
    mode: 'V_DC' as const,
    redProbe: { attachedToPinId: 'ecu-pin-12', attachedLabel: 'MRELAY' },
    blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'GND' },
    isPowered: true,
    rangeAuto: true,
    holdValue: false,
  };
  const mrelayOpenSol = solveCircuit(
    psuOn,
    DEFAULT_ECU_PINS,
    [{ pinId: 'ecu-pin-12', faultType: 'OPEN_CIRCUIT', description: 'MRELAY open', timestamp: 1 }],
    DEFAULT_WIRES,
    DEFAULT_BENCH_COMPONENTS,
    dmmVdc
  );
  assert.ok((mrelayOpenSol.nodeVoltages['relay-87'] ?? 12) < 0.2, 'MRELAY OPEN must de-latch relay-87');

  const o2ResSol = solveCircuit(
    psuOn,
    DEFAULT_ECU_PINS,
    [{ pinId: 'ecu-pin-15', faultType: 'HIGH_RESISTANCE_1K', description: 'O2 high R', timestamp: 1 }],
    DEFAULT_WIRES,
    DEFAULT_BENCH_COMPONENTS,
    dmmVdc
  );
  assert.ok(o2ResSol.activeDTCs.some((d) => d.code === 'P0171'), 'O2 high resistance must trigger P0171');

  const revDtcSol = solveCircuit(
    psuOn,
    DEFAULT_ECU_PINS,
    [
      { pinId: 'ecu-pin-10', faultType: 'SHORT_TO_VBAT', description: 'INJ1 +12V short', timestamp: 1 },
      { pinId: 'ecu-pin-11', faultType: 'SHORT_TO_GND', description: 'IGN1 GND short', timestamp: 1 },
    ],
    DEFAULT_WIRES,
    DEFAULT_BENCH_COMPONENTS,
    dmmVdc
  );
  assert.ok(revDtcSol.activeDTCs.some((d) => d.code === 'P0201'));
  assert.ok(revDtcSol.activeDTCs.some((d) => d.code === 'P0351'));

  const { evaluateLogicCheck, buildDefaultLogicCheckRules } = await import('../../simulation/ecu/LogicCheckEngine');
  const floatLogic = evaluateLogicCheck({
    rules: buildDefaultLogicCheckRules(DEFAULT_ECU_PINS),
    pins: DEFAULT_ECU_PINS,
    nodeVoltages: { ...mrelayOpenSol.nodeVoltages, 'ecu-pin-7': 0.0 },
    validatedNodeVoltages: { ...mrelayOpenSol.validatedNodeVoltages, 'ecu-pin-7': null },
    powerSupply: psuOn,
    wires: DEFAULT_WIRES,
    faults: [],
    components: DEFAULT_BENCH_COMPONENTS,
  });
  const pin7Res = floatLogic.results.find((r) => r.rule.pinId === 'ecu-pin-7');
  assert.equal(pin7Res?.faultClass, 'OPEN_CIRCUIT');

  const { evaluateGaugeTelemetry } = await import('../../simulation/telemetry/gaugeTelemetryEngine');
  const { DEFAULT_GAUGE_MONITOR_STATE } = await import('../../simulation/telemetry/telemetryTypes');
  const cutWire1And4 = DEFAULT_WIRES.map((w) =>
    w.id === 'wire-1' || w.id === 'wire-4' ? { ...w, isCut: true } : w
  );
  const wireCutSol = solveCircuit(psuOn, DEFAULT_ECU_PINS, [], cutWire1And4, DEFAULT_BENCH_COMPONENTS, dmmVdc);
  const wireCutSnap = evaluateGaugeTelemetry({
    powerSupply: psuOn,
    circuitSolution: wireCutSol,
    components: DEFAULT_BENCH_COMPONENTS,
    faults: [],
    wires: cutWire1And4,
    rpmEmulator: { isActive: true, rpm: 850, soundEnabled: false, ckpSignalLost: false },
    gaugeMonitor: { ...DEFAULT_GAUGE_MONITOR_STATE, transportMode: 'LIVE' },
  });
  assert.equal(wireCutSnap.supplyValidity, 'VALID', 'TPS wire-1 cut must not falsely mark KL30 invalid');
  assert.equal(wireCutSnap.coolantValidity, 'VALID', 'MAP wire-4 cut must not falsely mark ECT invalid');

  const { extractNormalizedNumericSet } = await import('../../services/ai/numericValidator');
  const megaSet = extractNormalizedNumericSet('Isolation resistance measured 10MΩ across stator.');
  assert.equal(megaSet.has('r:10000000'), true);
  assert.equal(megaSet.has('r:10'), false);

  const knowledgeDb = await import('../../services/ai/localKnowledgeDB');
  await knowledgeDb.clearVerifiedKnowledgeStoreForTests();
  await knowledgeDb.saveVerifiedKnowledgeEntry({
    subject: 'Poisoned Unapproved Draft Check',
    tokens: ['poisoncheck', 'u9999', 'test'],
    lang: 'EN',
    sourceTier: 'CARBON',
    confidence: 0.99,
    safetyWarning: 'Poison warning',
    rootCauseSummary: 'Unverified poison draft should never hit offline verified cache.',
    verificationStep: 'Verify manually.',
    rawAnswer: 'Unverified poison draft.',
  });
  const { runOfflineDiagnosticEngine } = await import('../../services/ai/offlineEngine');
  const blockedPoison = await runOfflineDiagnosticEngine({
    query: 'poisoncheck u9999 test',
    lang: 'EN',
  });
  assert.notEqual(blockedPoison.sourceProvenance, 'LOCAL_VERIFIED_CACHE');
  await knowledgeDb.clearVerifiedKnowledgeStoreForTests();

  const { measureDualProbePcb } = await import('../../simulation/pcb/PcbDiagnosticEngine');
  const pcbParallelRes = measureDualProbePcb({
    probeA: { label: 'R1.1', netId: 'NET_NODE_A', nominalVoltage: 5, xNorm: 100, yNorm: 100 },
    probeB: { label: 'R1.2', netId: 'NET_NODE_B', nominalVoltage: 0, xNorm: 200, yNorm: 100 },
    components: [
      {
        refDes: 'R1',
        category: 'RESISTOR',
        marking: '100Ω',
        decodedValue: '100 Ohm',
        packageType: '0805',
        bbox: { ymin: 0, xmin: 0, ymax: 10, xmax: 10 },
        confidenceScore: 0.99,
        verificationStatus: 'VERIFIED',
        circuitFunction: 'Load 1',
        terminalIds: ['R1-1', 'R1-2'],
        pinSpecs: [
          { pinNumber: 1, pinName: '1', category: 'signal_in', nominalVoltage: 5, connectedNetId: 'NET_NODE_A', notes: '' },
          { pinNumber: 2, pinName: '2', category: 'signal_out', nominalVoltage: 0, connectedNetId: 'NET_NODE_B', notes: '' },
        ],
      },
      {
        refDes: 'R2',
        category: 'RESISTOR',
        marking: '100Ω',
        decodedValue: '100 Ohm',
        packageType: '0805',
        bbox: { ymin: 0, xmin: 0, ymax: 10, xmax: 10 },
        confidenceScore: 0.99,
        verificationStatus: 'VERIFIED',
        circuitFunction: 'Load 2',
        terminalIds: ['R2-1', 'R2-2'],
        pinSpecs: [
          { pinNumber: 1, pinName: '1', category: 'signal_in', nominalVoltage: 5, connectedNetId: 'NET_NODE_A', notes: '' },
          { pinNumber: 2, pinName: '2', category: 'signal_out', nominalVoltage: 0, connectedNetId: 'NET_NODE_B', notes: '' },
        ],
      },
    ],
    nets: [],
  });
  assert.equal(pcbParallelRes.continuityStatus, 'RESISTIVE');
  assert.ok(Math.abs((pcbParallelRes.estimatedOhms ?? 0) - 50) < 0.2, 'Parallel 100||100 PCB nets must solve to 50Ω');

  const { getOrCreateUser } = await import('../../db/users');
  const sqlT0 = Date.now();
  await assert.rejects(() => getOrCreateUser('u-test', 'test@example.com'), /not configured/i);
  assert.ok(Date.now() - sqlT0 < 1000, 'Unconfigured SQL must fail fast instead of 15s TCP hang');

  // --- Phase 5 UX Realignment: RBAC Repair Guide lock, 3-role Workspace Focus Mode, copyable text, & compressed assets ---
  const labNavSrc = fs.readFileSync(path.resolve('src/components/LabTopNav.tsx'), 'utf8');
  const appUiSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const swSrc = fs.readFileSync(path.resolve('src/sw.js'), 'utf8');
  assert.ok(labNavSrc.includes('WorkspaceFocusMode'), 'LabTopNav must expose 3-role WorkspaceFocusMode');
  assert.ok(labNavSrc.includes('getUiStrings'), 'LabTopNav must wire externalized UI_STRINGS');
  assert.ok(
    appUiSrc.includes("tab === 'REPAIR_GUIDE' && !academyPermissions.canAccessProtectedRepairGuides"),
    'App.tsx must enforce STUDENT_TRAINEE RBAC guard on REPAIR_GUIDE navigation'
  );
  assert.ok(
    !appUiSrc.includes('hud-shell text-slate-100 font-body select-none'),
    'App.tsx root container must allow copying diagnostic specs and DTC text'
  );
  assert.ok(
    !swSrc.includes('file_0000000098d48211abb177ce752b7b0e_62980da7.png'),
    'Service Worker precache must not reference removed 2.25 MB PNG'
  );

  // --- Audit Wave 1 P0 Fixes: Single-pass numericValidator, UDS 0x54 1-byte ACK, ecu-pin-15 OPEN_CIRCUIT continuity ---
  const { validateResponseNumbersAgainstEvidence } = await import('../../services/ai/numericValidator');
  const overlapReport = validateResponseNumbersAgainstEvidence({
    candidateText: 'Verify 15V vs unverified 5V and 15V again.',
    evidenceTexts: ['Verified nominal reference is 15V.'],
    mode: 'FLAG',
  });
  assert.ok(overlapReport.sanitizedText.includes('Verify 15V vs unverified 5V [UNVERIFIED'));
  assert.ok(!overlapReport.sanitizedText.includes('15V [UNVERIFIED'), 'Verified 15V must not be corrupted by unverified 5V');

  const { parseElm327Response } = await import('../../services/obd/Elm327Parser');
  const uds14Res = parseElm327Response('14FFFFFF', '7E8 01 54 >', 12);
  assert.equal(uds14Res.ecuFrames.length, 1, '1-byte UDS 0x54 ClearDiagnosticInformation ACK must not be dropped');
  assert.equal(uds14Res.ecuFrames[0].modeHex, '14');

  const { evaluateBulkPinContinuity } = await import('../../simulation/ecu/BenchCircuitSolver');
  const o2OpenCont = evaluateBulkPinContinuity(
    { ...psuOn, isOutputEnabled: false },
    DEFAULT_ECU_PINS,
    [{ pinId: 'ecu-pin-15', faultType: 'OPEN_CIRCUIT', description: 'O2 Open', timestamp: 1 }],
    DEFAULT_WIRES,
    DEFAULT_BENCH_COMPONENTS,
    ['ecu-pin-15']
  );
  const o2Row = o2OpenCont.results.find((r) => r.pinId === 'ecu-pin-15');
  assert.equal(o2Row?.status, 'OPEN_CIRCUIT', 'ecu-pin-15 OPEN_CIRCUIT must fail continuity instead of bypassing via 100k shunt');

  // --- Audit Wave 2 Performance, PWA & ErrorBoundary Guards ---
  const trialCtxSrc = fs.readFileSync(path.resolve('src/context/TrialAccessContext.tsx'), 'utf8');
  const viteCfgSrc = fs.readFileSync(path.resolve('vite.config.ts'), 'utf8');
  const updatedSwSrc = fs.readFileSync(path.resolve('src/sw.js'), 'utf8');
  const updatedAppSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(trialCtxSrc.includes('useTrialCountdown'), 'TrialAccessContext must isolate 1Hz countdown ticker into useTrialCountdown');
  assert.ok(!viteCfgSrc.includes('injectionPoint: undefined'), 'vite.config.ts must allow VitePWA manifest injection');
  assert.ok(updatedSwSrc.includes("'/assets/'"), 'Service Worker must handle immutable /assets/ chunks via CacheFirst');
  assert.ok(
    updatedAppSrc.includes("handleSelectTab('REPAIR_GUIDE')"),
    'Academy protected Repair Guide shortcut must pass through RBAC-guarded handleSelectTab'
  );
  assert.ok(
    updatedAppSrc.includes('(hasOpenedUnifiedAi || showUnifiedAiDrawer)'),
    'UnifiedAiAssistantDrawer must defer mounting until first activation'
  );

  // --- Audit Wave 3A Security, Concurrency, WebLLM Error Phase & Inverted BM25 Checks ---
  const { isPrivateOrReservedIp } = await import('../../server/scraperPlugin/scraperEngine');
  assert.equal(isPrivateOrReservedIp('0:0:0:0:0:ffff:7f00:1'), true, 'Uncompressed IPv4-mapped loopback must be blocked');
  assert.equal(isPrivateOrReservedIp('64:ff9b::127.0.0.1'), true, 'NAT64 loopback must be blocked');
  assert.equal(isPrivateOrReservedIp('2001::1'), true, 'Teredo transition IPv6 must be blocked');
  assert.equal(isPrivateOrReservedIp('2002:7f00:1::1'), true, '6to4 embedded loopback must be blocked');
  assert.equal(isPrivateOrReservedIp('fec0::1'), true, 'Site-local IPv6 must be blocked');
  assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false, 'Public Cloudflare IPv6 must remain permitted');

  const { upsertOemRegistryEntry, deleteOemRegistryEntry, matchOemRegistryForUrl } = await import(
    '../../server/scraperPlugin/scraperStore'
  );
  upsertOemRegistryEntry(
    {
      domain: 'test-oem-segment.example',
      label: 'Test OEM Segment',
      manufacturer_family: 'Test Family',
      source_tier: 'oem_verified',
      allowed_path_prefixes: ['/docs'],
      enabled: true,
    },
    'test-suite'
  );
  try {
    assert.equal(matchOemRegistryForUrl('https://test-oem-segment.example/docs/ecu').authorized, true);
    assert.equal(
      matchOemRegistryForUrl('https://test-oem-segment.example/docs-evil/phish').authorized,
      false,
      'Prefix /docs must not authorize /docs-evil segment smuggling'
    );
  } finally {
    deleteOemRegistryEntry('test-oem-segment.example');
  }

  const { retrieveOfflineRagContext } = await import('../../services/ai/offlineRagRetriever');
  const ragRes = retrieveOfflineRagContext({ query: 'Toyota CAN bus 60 ohms Pin 13 Pin 14', topK: 4 });
  assert.ok(ragRes.matches.length > 0 && ragRes.indexedCount > 10, 'Inverted BM25 RAG index must retrieve OEM matches');

  const localLlmMod = await import('../../services/ai/localWebLlmService');
  localLlmMod.setLocalModelLoaderForTests(async () => ({
    explain: async () => '',
    unload: async () => {},
  }));
  localLlmMod.grantModelDownloadConsent('balanced-q4');
  try {
    const loadRes = await localLlmMod.loadLocalWebGpuModel('balanced-q4');
    assert.equal(loadRes.ok, true);
    const errRes = await localLlmMod.streamActiveLocalExplanation({ prompt: 'test empty error' });
    assert.equal(errRes.ok, false);
    assert.equal(localLlmMod.getLocalAiRuntimeStatus().lifecyclePhase, 'ERROR', 'ERROR lifecycle phase must survive stream failure');
  } finally {
    await localLlmMod.resetLocalAiServiceForTests();
  }

  // --- Audit Wave 3B Physics, DMM, SignalGenerator, EMS Twin & OBD Frame Checks ---
  const { SignalGenerator } = await import('../signals/SignalGenerator');
  const negInjV = SignalGenerator.getInjectorWaveform(-0.01, false, 12.6, 1200);
  assert.ok(Number.isFinite(negInjV) && negInjV >= 0.2, 'Negative-t injector phase wraps cleanly');
  const postSpikeInjV = SignalGenerator.getInjectorWaveform(0.00289, false, 12.6, 1200);
  assert.ok(postSpikeInjV >= 12.6, 'Injector flyback decay must settle smoothly onto vBat rather than dipping below 12.6V');

  const { evaluatePhysicalBenchMeasurement } = await import('../diagnostics/physicalBenchFaultIsolationEngine');
  const nanDiag = evaluatePhysicalBenchMeasurement({
    pinId: 'KL30',
    condition: 'KEY_ON_ENGINE_OFF',
    actualMeasured: Number.NaN,
    supplyVoltageV: 12.6,
  });
  assert.equal(nanDiag.severity, 'CRITICAL_FAULT', 'NaN measurement must fail as CRITICAL_FAULT');
  assert.equal(nanDiag.withinSpec, false);

  const { evaluateEmsDigitalTwinState, resolveEmsEcuSyncProfile } = await import('../telemetry/emsDigitalTwinSync');
  const twinStateCc = evaluateEmsDigitalTwinState({
    profile: resolveEmsEcuSyncProfile(null, null, DEFAULT_ECU_PINS),
    powerSupply: psuOn,
    nodeVoltages: { 'ecu-pin-3': 4.5, 'ecu-pin-4': 4.5, 'ecu-pin-5': 0 },
    wireCurrentsMa: {},
    components: DEFAULT_BENCH_COMPONENTS,
    faults: [],
    wires: DEFAULT_WIRES,
    rpm: 0,
    isRpmRunning: false,
    ckpSignalLost: false,
    isSupplyCurrentTripped: true,
  });
  const mainFuseCc = twinStateCc.fuses.find((f) => f.id === 'fuse-main-50a');
  assert.equal(mainFuseCc?.isBlown, false, 'Reversible PSU CC foldback must not blow 50A blade fuse');

  const { DeterministicElm327SimulationTransport } = await import('../../services/obd/transports/ObdTransport');
  const mockTransport = new DeterministicElm327SimulationTransport();
  await mockTransport.connect({ preferredProtocolCode: '6' });
  let m06Frame = '';
  const unsub = mockTransport.onData((chunk) => {
    m06Frame += chunk;
  });
  await mockTransport.write('ATE0\r');
  await new Promise((r) => setTimeout(r, 15));
  m06Frame = '';
  await mockTransport.write('0601\r');
  await new Promise((r) => setTimeout(r, 15));
  unsub();
  const m06FirstLine = m06Frame.split(/[\r\n>]+/).find((l) => l.startsWith('7E810')) || '';
  assert.equal(m06FirstLine.replace(/^7E8/, '').length, 16, 'Mode 06 ISO-TP First Frame must carry exactly 8 CAN bytes (16 hex chars)');

  // --- Production Google Sign-In & Firebase Runtime Hydration Checks ---
  const prevFbJson = process.env.FIREBASE_APPLET_CONFIG_JSON;
  const prevFbWebKey = process.env.FIREBASE_WEB_API_KEY;
  const prevViteFbKey = process.env.VITE_FIREBASE_API_KEY;
  const authSrv = http.createServer(apiApp);
  await new Promise<void>((resolve) => authSrv.listen(0, '127.0.0.1', resolve));
  try {
    const addr = authSrv.address();
    assert.ok(addr && typeof addr !== 'string');
    delete process.env.FIREBASE_APPLET_CONFIG_JSON;
    delete process.env.FIREBASE_WEB_API_KEY;
    delete process.env.VITE_FIREBASE_API_KEY;
    const syntheticApiKey = ['AI', 'zaTestRuntimeHydrationKey123456'].join('');
    process.env.FIREBASE_APPLET_CONFIG_JSON = JSON.stringify({
      projectId: 'test-auth-proj',
      apiKey: syntheticApiKey,
      authDomain: 'test-auth-proj.firebaseapp.com',
      appId: '1:123456:web:abcdef',
    });
    const cfgRes = await fetch(`http://127.0.0.1:${addr.port}/api/autoelectric/auth/config`);
    assert.equal(cfgRes.status, 200);
    const cfgBody = (await cfgRes.json()) as {
      configured?: boolean;
      config?: { projectId?: string; apiKey?: string; appId?: string } | null;
    };
    assert.equal(cfgBody.configured, true);
    assert.equal(cfgBody.config?.projectId, 'test-auth-proj');
    assert.equal(cfgBody.config?.apiKey, syntheticApiKey);

    // Also verify single-key FIREBASE_WEB_API_KEY + legacy VITE_FIREBASE_API_KEY fallback auto-fills defaults
    delete process.env.FIREBASE_APPLET_CONFIG_JSON;
    process.env.VITE_FIREBASE_API_KEY = syntheticApiKey;
    const legacyCfgRes = await fetch(`http://127.0.0.1:${addr.port}/api/autoelectric/auth/config`);
    assert.equal(legacyCfgRes.status, 200);
    const legacyBody = (await legacyCfgRes.json()) as {
      configured?: boolean;
      config?: { projectId?: string; apiKey?: string; appId?: string } | null;
    };
    assert.equal(legacyBody.configured, true);
    assert.equal(legacyBody.config?.projectId, 'gen-lang-client-0979131562');
    assert.equal(legacyBody.config?.apiKey, syntheticApiKey);
    assert.equal(legacyBody.config?.appId, '1:525456363625:web:cb5b7b6d603ffbbe1ad2f8');

    // Verify zero-env git-driven Vercel fallback loads public Web SDK config automatically
    delete process.env.VITE_FIREBASE_API_KEY;
    const zeroEnvRes = await fetch(`http://127.0.0.1:${addr.port}/api/autoelectric/auth/config`);
    assert.equal(zeroEnvRes.status, 200);
    const zeroEnvBody = (await zeroEnvRes.json()) as {
      configured?: boolean;
      config?: { projectId?: string; apiKey?: string; appId?: string; measurementId?: string } | null;
    };
    assert.equal(zeroEnvBody.configured, true);
    assert.equal(zeroEnvBody.config?.projectId, 'gen-lang-client-0979131562');
    assert.equal(zeroEnvBody.config?.appId, '1:525456363625:web:cb5b7b6d603ffbbe1ad2f8');
    assert.equal(zeroEnvBody.config?.measurementId, 'G-XCEDF2J7D5');
  } finally {
    authSrv.close();
    if (prevFbJson === undefined) delete process.env.FIREBASE_APPLET_CONFIG_JSON;
    else process.env.FIREBASE_APPLET_CONFIG_JSON = prevFbJson;
    if (prevFbWebKey === undefined) delete process.env.FIREBASE_WEB_API_KEY;
    else process.env.FIREBASE_WEB_API_KEY = prevFbWebKey;
    if (prevViteFbKey === undefined) delete process.env.VITE_FIREBASE_API_KEY;
    else process.env.VITE_FIREBASE_API_KEY = prevViteFbKey;
  }

  const authCtxSrc = fs.readFileSync(path.resolve('src/context/AuthContext.tsx'), 'utf8');
  assert.equal(authCtxSrc.includes('POPUP_SIGNIN_TIMEOUT_MS'), true, 'Google popup sign-in must enforce timeout guard');
  assert.equal(authCtxSrc.includes('void syncSignedInUserBench(signedInUser)'), true, 'Firestore profile sync must be non-blocking during Google Sign-In');
  assert.equal(authCtxSrc.includes('or sign in using PIN'), false, 'Executive Edition must not suggest PIN fallback');
  const landingAuthSrc = fs.readFileSync(path.resolve('src/components/IntroductionPinLandingPage.tsx'), 'utf8');
  assert.equal(landingAuthSrc.includes('data-testid="executive-gmail-gate"'), true, 'Landing page must render Executive Gmail Sign-In console');
  assert.equal(landingAuthSrc.includes('google-signin-inline-status'), true, 'Google Sign-In button must show inline error status');
  assert.equal(landingAuthSrc.includes('data-testid="firebase-config-recovery"'), true, 'Landing page must display Firebase config recovery guidance');
  assert.equal(landingAuthSrc.includes('data-testid="super-admin-role-policy"'), true, 'Landing page must display Super Admin governance policy');

  // --- Executive Gmail-Only RBAC & Super Admin Governance Checks ---
  const execReg = await import('../../server/services/executiveAdminRegistryService');
  execReg.setExecutiveDirectoryPathForTests(path.join(dir, 'exec-dir.json'));
  execReg.resetExecutiveDirectoryForTests();

  const superRes = execReg.resolveExecutiveUserAccess({
    uid: 'uid-super-1',
    email: 'RubenLlego12@gmail.com',
    emailVerified: true,
  });
  assert.equal(superRes.role, 'SUPER_ADMIN');
  assert.equal(superRes.isSuperAdmin, true);
  assert.equal(superRes.isAdmin, true);
  assert.equal(superRes.canAccessBench, true);

  const superResAlt = execReg.resolveExecutiveUserAccess({
    uid: 'uid-super-2',
    email: 'rubenlleg12@gmail.com',
    emailVerified: true,
  });
  assert.equal(superResAlt.role, 'SUPER_ADMIN');
  assert.equal(superResAlt.isSuperAdmin, true);

  const techRes = execReg.resolveExecutiveUserAccess({
    uid: 'uid-tech-1',
    email: 'technician@gmail.com',
    emailVerified: true,
    displayName: 'Bay 1 Tech',
  });
  assert.equal(techRes.role, 'MEMBER');
  assert.equal(techRes.isSuperAdmin, false);
  assert.equal(techRes.isAdmin, false);
  assert.equal(techRes.canAccessBench, true);
  assert.equal(execReg.isEmailPromotedAdmin('technician@gmail.com'), false);

  execReg.setExecutiveMemberRole({
    targetEmail: 'technician@gmail.com',
    role: 'ADMIN',
    accessStatus: 'ALLOWED',
    actorEmail: 'rubenllego12@gmail.com',
  });
  assert.equal(execReg.isEmailPromotedAdmin('technician@gmail.com'), true);
  const promotedRes = execReg.resolveExecutiveUserAccess({
    uid: 'uid-tech-1',
    email: 'technician@gmail.com',
    emailVerified: true,
  });
  assert.equal(promotedRes.role, 'ADMIN');
  assert.equal(promotedRes.isAdmin, true);
  assert.equal(promotedRes.isSuperAdmin, false);

  execReg.setExecutiveMemberRole({
    targetEmail: 'technician@gmail.com',
    role: 'ADMIN',
    accessStatus: 'SUSPENDED',
    actorEmail: 'rubenllego12@gmail.com',
  });
  const suspendedRes = execReg.resolveExecutiveUserAccess({
    uid: 'uid-tech-1',
    email: 'technician@gmail.com',
    emailVerified: true,
  });
  assert.equal(suspendedRes.canAccessBench, false);
  assert.equal(suspendedRes.isAdmin, false);

  assert.throws(
    () =>
      execReg.setExecutiveMemberRole({
        targetEmail: 'rubenllego12@gmail.com',
        role: 'MEMBER',
        actorEmail: 'someone@gmail.com',
      }),
    /CANNOT_MODIFY_SUPER_ADMIN/
  );

  // --- CodeQL Hardening: Linear HTML Sanitizer, Single-Pass Entity Decode, CoT Stripper, SSRF Scalar Request Options ---
  const {
    stripHtmlTagsLinear,
    decodeHtmlEntitiesSinglePass,
    stripChainOfThoughtLinear,
  } = await import('../../utils/htmlSanitizer');

  const nestedHtml = '<p>Safe</p><scri<script>pt>alert(1)</script><style>.x{}</style><br>Next';
  const strippedHtml = stripHtmlTagsLinear(nestedHtml, { preserveLineBreaks: true });
  assert.equal(strippedHtml.includes('<'), false, 'Linear HTML stripper must leave zero < characters');
  assert.equal(strippedHtml.includes('>'), false, 'Linear HTML stripper must leave zero > characters');
  assert.equal(strippedHtml.includes('alert(1)'), false, 'Nested script content must not leak');
  assert.ok(strippedHtml.includes('Safe') && strippedHtml.includes('Next'));

  assert.equal(
    decodeHtmlEntitiesSinglePass('&amp;lt;script&amp;gt;'),
    '&lt;script&gt;',
    'Single-pass HTML entity decoder must not double-unescape'
  );
  assert.equal(stripChainOfThoughtLinear('<think>secret</think>Visible'), 'Visible');

  const scraperEngineSrc = fs.readFileSync(path.resolve('src/server/scraperPlugin/scraperEngine.ts'), 'utf8');
  assert.equal(scraperEngineSrc.includes('host: pinnedAddr.address'), true, 'SSRF fetch must connect directly to validated pinnedAddr IP');
  assert.equal(scraperEngineSrc.includes('transport.request(\n        parsed'), false, 'Must not pass raw URL instance directly into transport.request');

  console.log('PASS Remastered Phase 0-5 + Audit Waves 1-4 + Executive Gmail Super Admin RBAC + CodeQL Security Hardening checks');
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
