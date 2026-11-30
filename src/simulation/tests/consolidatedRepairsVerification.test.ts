/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

process.env.NODE_ENV = 'test';

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

import {
  approveKnowledgeEntry,
  clearVerifiedKnowledgeStoreForTests,
  getAllVerifiedKnowledgeEntries,
  migrateLegacyAutoApprovedKnowledgeEntries,
  rejectKnowledgeEntry,
  saveVerifiedKnowledgeEntry,
  searchLocalFirstKnowledge,
  synchronizeKnowledgeEntries,
} from '../../services/ai/localKnowledgeDB';
import {
  approveAdaptiveKnowledgeItem,
  captureAdaptiveKnowledge,
  resetAdaptiveKnowledgeEngineForTests,
  retrieveAdaptiveKnowledge,
} from '../../services/ai/adaptiveKnowledgeEngine';
import {
  resolveFirebaseProjectId,
  resetFirebaseAuthCacheForTests,
  setJwksFetcherForTests,
} from '../../server/services/firebaseAuthMiddleware';
import {
  createTrialPinRecord,
  redeemTrialPin,
  resetTrialStoreForTests,
  setTrialStoreFilePathForTests,
  verifyMasterAdminPinAndIssueToken,
} from '../../server/services/trialPinService';
import { resetAdminMasterPinServiceForTests } from '../../server/services/adminMasterPinService';
import { createScraperPluginRouter } from '../../server/scraperPlugin/scraperPluginRouter';
import {
  getJsonArchiveById,
  listScraperRecords,
  resetScraperStoreForTests,
  saveJsonArchive,
} from '../../server/scraperPlugin/scraperStore';
import { createEmptyTokenLedger } from '../../utils/scraper/tokenCounter';
import {
  assertSafePublicUrl,
  isPrivateOrReservedIp,
  safeFetchWithPinnedDns,
} from '../../server/scraperPlugin/scraperEngine';
import {
  evaluateUnifiedGatewayExecution,
  resetGeminiFreeTierGatewayForTests,
  setEmergencyCloudShutoff,
} from '../../server/services/geminiFreeTierGateway';
import { QuotaManager } from '../../server/services/quotaManager';
import { createAutoelectricApiApp } from '../../server/createApiApp';
import { getSqlDb, isSqlConfigured } from '../../db/index';
import { syncScraperSnapshotToSql } from '../../db/scraperAndGatewayRepo';
import { inspectBenchHardwareAbstractionStatus } from '../../services/benchHardwareAbstractionLayer';

function base64UrlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function createSignedTestFirebaseJwt(params: {
  privateKey: crypto.KeyObject;
  kid: string;
  projectId: string;
  uid: string;
  email: string;
  emailVerified: boolean;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: params.kid }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: `https://securetoken.google.com/${params.projectId}`,
      aud: params.projectId,
      sub: params.uid,
      user_id: params.uid,
      email: params.email,
      email_verified: params.emailVerified,
      auth_time: nowSec - 10,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), params.privateKey);
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function withEphemeralServer<T>(
  app: express.Express,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind ephemeral HTTP server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Anti-poisoning: caller-supplied APPROVED/VALID bypass is stripped and pending entries are excluded from retrieval & sync', async () => {
  await clearVerifiedKnowledgeStoreForTests();
  try {
    const saveRes = await saveVerifiedKnowledgeEntry({
      lang: 'EN',
      subject: 'Bosch ME17.9.11 5V VREF Pin 5 check',
      tokens: ['bosch', 'me17', 'vref', 'pin5', '5v'],
      originalQuestion: 'How to verify Bosch ME17 5V VREF on Pin 5?',
      rawAnswer:
        'Measure DC voltage between ECU Pin 5 (VREF) and sensor ground with KL15 ON; nominal specification is 5.0V +/- 0.15V.',
      safetyWarning: 'Never apply 12V battery voltage to the 5V sensor reference rail.',
      rootCauseSummary: 'Shorted TPS or MAP sensor pulls 5V VREF down below 4.5V.',
      verificationStep: 'Unplug sensors one at a time until Pin 5 restores to 5.0V.',
      sourceTier: 'HYDROGEN',
      confidence: 0.94,
      references: ['OEM Bench Trainer Manual Section 4.2'],
      ecuProvenanceTier: 'VERIFIED_OEM',
      // Attempted caller-supplied bypass flags:
      reviewStatus: 'APPROVED',
      evidenceStatus: 'VALID',
      approvedBy: 'spoofed-ai-self-approver',
      approvedRole: 'ADMIN',
      approvalEvidence: 'bypassed-evidence',
      syncStatus: 'SYNCED_CLOUD',
    });

    assert.equal(saveRes.saved, true);
    assert.equal(saveRes.bypassBlocked, true);
    assert.ok(saveRes.record);
    assert.equal(saveRes.record.reviewStatus, 'AWAITING_REVIEW');
    assert.equal(saveRes.record.evidenceStatus, 'UNVERIFIED');
    assert.equal(saveRes.record.approvedBy, undefined);
    assert.equal(saveRes.record.syncStatus, 'LOCAL_ONLY');
    assert.equal(saveRes.record.rejectedAutoApprovalAttempt, true);

    // Pending entry must NOT enter trusted local retrieval
    const pendingHit = await searchLocalFirstKnowledge({
      query: 'Bosch ME17 5V VREF Pin 5 check',
      lang: 'EN',
    });
    assert.equal(pendingHit, null);

    // Sync must skip unverified entries
    const syncBeforeApproval = await synchronizeKnowledgeEntries();
    assert.equal(syncBeforeApproval.syncedCount, 0);
    assert.equal(syncBeforeApproval.totalApproved, 0);
    assert.ok(syncBeforeApproval.skippedUnverifiedCount >= 1);

    // Adaptive Knowledge Engine default retrieval also excludes AI drafts until approved
    resetAdaptiveKnowledgeEngineForTests();
    const captured = captureAdaptiveKnowledge({
      title: 'CAN High termination resistance verification',
      content: 'With battery disconnected, measure 60 ohms across Pin 6 and Pin 14.',
      origin: 'AI_ASSISTED_DRAFT',
      ecuIdentity: {
        manufacturer: 'Toyota',
        partNumber: '89661-02K40',
        componentName: 'ECM',
      },
      sourceDocument: 'Captured Bench Session',
      testConditions: 'KL30 OFF, battery negative disconnected',
      tags: ['can', '60ohm'],
      actor: 'ai-capture',
    });
    assert.equal(captured.captured, true);
    assert.equal(captured.item?.lifecycleStatus, 'CAPTURED');
    assert.equal(
      retrieveAdaptiveKnowledge({ query: '60 ohms CAN High' }).length,
      0,
      'CAPTURED AI items must not enter default trusted retrieval'
    );
    assert.equal(
      retrieveAdaptiveKnowledge({ query: '60 ohms CAN High', includeUnverified: true }).length,
      1
    );
  } finally {
    await clearVerifiedKnowledgeStoreForTests();
    resetAdaptiveKnowledgeEngineForTests();
  }
});

test('Knowledge approval RBAC: rejects Trial/Technician/weak-evidence and accepts verified PIN_ADMIN or FIREBASE_ADMIN', async () => {
  await clearVerifiedKnowledgeStoreForTests();
  try {
    const saveRes = await saveVerifiedKnowledgeEntry({
      lang: 'EN',
      subject: 'CAN bus 60 Ohm ISO 11898 resistance',
      tokens: ['can', 'can_h', 'can_l', '60ohm', 'termination'],
      originalQuestion: 'What is normal CAN bus resistance?',
      rawAnswer: 'A healthy dual-terminated CAN bus measures 60 Ohms between CAN_H and CAN_L with power OFF.',
      safetyWarning: 'Never measure resistance on an energized circuit.',
      rootCauseSummary: 'One missing 120 Ohm terminator yields 120 Ohms.',
      verificationStep: 'Power off KL30/KL15, wait 60s, measure resistance across CAN_H and CAN_L.',
      sourceTier: 'HYDROGEN',
      confidence: 0.92,
      references: ['ISO 11898-2'],
      ecuProvenanceTier: 'UNIVERSAL_TRAINER',
    });
    assert.equal(saveRes.saved, true);
    const recordId = saveRes.record!.id;

    // Unauthorized role (TRIAL_PIN) rejected
    await assert.rejects(
      () =>
        approveKnowledgeEntry(recordId, 'Verified on bench multimeter', {
          actorId: 'trial:trial_123',
          role: 'TRIAL_PIN',
          isAdminVerified: true,
        }),
      /Forbidden/i
    );

    // Unverified flag rejected even if role claims ADMIN
    await assert.rejects(
      () =>
        approveKnowledgeEntry(recordId, 'Verified on bench multimeter', {
          actorId: 'spoof-admin',
          role: 'ADMIN',
          isAdminVerified: false,
        }),
      /Forbidden/i
    );

    // Missing or too-short verification evidence rejected
    await assert.rejects(
      () =>
        approveKnowledgeEntry(recordId, 'ok', {
          actorId: 'pin-admin:master',
          role: 'PIN_ADMIN',
          isAdminVerified: true,
        }),
      /Verification evidence/i
    );

    // Authorized FIREBASE_ADMIN with real evidence succeeds
    const approved = await approveKnowledgeEntry(
      recordId,
      'Confirmed 60.2 ohms with Fluke 87V on Toyota ECM trainer harness.',
      {
        actorId: 'rubenllego12@gmail.com',
        role: 'FIREBASE_ADMIN',
        isAdminVerified: true,
      }
    );
    assert.ok(approved);
    assert.equal(approved.reviewStatus, 'APPROVED');
    assert.equal(approved.evidenceStatus, 'VALID');
    assert.equal(approved.approvedRole, 'FIREBASE_ADMIN');

    const trustedHit = await searchLocalFirstKnowledge({
      query: 'normal CAN bus resistance 60 Ohm',
      lang: 'EN',
    });
    assert.ok(trustedHit);
    assert.equal(trustedHit.record.id, recordId);

    const syncAfter = await synchronizeKnowledgeEntries();
    assert.equal(syncAfter.syncedCount, 1);
    assert.equal(syncAfter.totalApproved, 1);

    // Unauthorized reject attempt blocked
    await assert.rejects(
      () =>
        rejectKnowledgeEntry(recordId, 'Bad note', {
          actorId: 'student-1',
          role: 'STUDENT',
          isAdminVerified: false,
        }),
      /Forbidden/i
    );
  } finally {
    await clearVerifiedKnowledgeStoreForTests();
    resetAdaptiveKnowledgeEngineForTests();
  }
});

test('Adaptive approval RBAC: non-Admin technician cannot self-promote to VERIFIED OEM', () => {
  resetAdaptiveKnowledgeEngineForTests();
  try {
    const cap = captureAdaptiveKnowledge({
      title: 'Denso ECU KL15 Wakeup Current',
      content: 'Nominal KL15 wakeup current draw is 180mA at 12.6V.',
      origin: 'TECHNICIAN_SESSION_OUTCOME',
      ecuIdentity: { manufacturer: 'Denso', partNumber: '275800-1234', componentName: 'ECM' },
      sourceDocument: 'Bench Log #44',
      testConditions: '12.6V regulated bench PSU',
      actor: 'tech-user',
    });
    assert.equal(cap.captured, true);
    const id = cap.item!.id;

    const denied = approveAdaptiveKnowledgeItem({
      id,
      targetStatus: 'VERIFIED',
      approverActor: 'tech-user',
      approverRole: 'TECHNICIAN',
    });
    assert.equal(denied.ok, false);
    assert.match(denied.error || '', /Only an Administrator/i);

    const allowed = approveAdaptiveKnowledgeItem({
      id,
      targetStatus: 'VERIFIED',
      approverActor: 'Master Admin',
      approverRole: 'ADMIN',
      reviewNote: 'Verified against Denso factory sheet',
    });
    assert.equal(allowed.ok, true);
    assert.equal(allowed.item?.lifecycleStatus, 'VERIFIED');
  } finally {
    resetAdaptiveKnowledgeEngineForTests();
  }
});

test('Legacy AI-generated auto-approved records are safely downgraded to AWAITING_REVIEW until human-verified', async () => {
  await clearVerifiedKnowledgeStoreForTests();
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const mockStorageMap = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => mockStorageMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mockStorageMap.set(k, v);
    },
    removeItem: (k: string) => {
      mockStorageMap.delete(k);
    },
  };

  try {
    const legacyRecord = {
      id: 'vk-legacy-auto-approved-1',
      normalizedKey: 'legacy|crank|p0335',
      lang: 'EN',
      subject: 'Legacy auto-approved P0335 crank sensor note',
      tokens: ['legacy', 'crank', 'p0335'],
      originalQuestion: 'What causes P0335?',
      rawAnswer: 'Crankshaft position sensor signal intermittent.',
      safetyWarning: 'Disconnect battery before unplugging harness.',
      rootCauseSummary: 'Reluctor wheel gap out of spec.',
      verificationStep: 'Inspect CKP waveform with scope.',
      sourceTier: 'ONLINE_AI_VERIFIED',
      confidence: 0.9,
      savedAtMs: Date.now() - 10_000,
      reviewStatus: 'APPROVED', // Legacy unverified auto-approval!
      evidenceStatus: 'VALID',
      syncStatus: 'SYNCED_CLOUD',
      // Missing approvedBy, approvedRole, approvalEvidence!
    };
    mockStorageMap.set('autolab_pro_verified_knowledge_mirror_v1', JSON.stringify([legacyRecord]));

    // Trigger clear in-memory cache without clearing localStorage mirror? Reset mirrorHydrated via helper:
    // Calling getAllVerifiedKnowledgeEntries reads from localStorage mirror on first hydration,
    // so reset store first, then inject localStorage before calling getAllVerifiedKnowledgeEntries().
    await clearVerifiedKnowledgeStoreForTests();
    mockStorageMap.set('autolab_pro_verified_knowledge_mirror_v1', JSON.stringify([legacyRecord]));

    const entries = await getAllVerifiedKnowledgeEntries();
    const migrated = entries.find((e) => e.id === 'vk-legacy-auto-approved-1');
    assert.ok(migrated);
    assert.equal(migrated.reviewStatus, 'AWAITING_REVIEW');
    assert.equal(migrated.evidenceStatus, 'UNVERIFIED');
    assert.equal(migrated.syncStatus, 'LOCAL_ONLY');
    assert.equal(migrated.originProvenance, 'LEGACY_UNVERIFIED');
    assert.ok(migrated.legacyDowngradedAtMs);

    // Must not appear in trusted search or cloud sync until human admin approves
    const searchRes = await searchLocalFirstKnowledge({ query: 'P0335 crank sensor', lang: 'EN' });
    assert.equal(searchRes, null);

    // Idempotent second run produces 0 additional migrations
    const secondRun = await migrateLegacyAutoApprovedKnowledgeEntries();
    assert.equal(secondRun.migratedCount, 0);
  } finally {
    await clearVerifiedKnowledgeStoreForTests();
    if (originalLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      (globalThis as Record<string, unknown>).localStorage = originalLocalStorage;
    }
  }
});

test('Scraper governance RBAC: blocks unauthenticated, Trial PIN, and non-admin Firebase; allows Master Admin PIN and Verified Firebase Admin', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-repair-auth-'));
  const trialFile = path.join(tmpDir, 'trials.json');
  const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
  const prevHmac = process.env.VECL_LICENSE_HMAC_SECRET;

  process.env.VECL_ADMIN_MASTER_PIN = 'TestMasterPin1234';
  process.env.VECL_LICENSE_HMAC_SECRET = 'test-hmac-secret-at-least-32-chars-long-001';
  setTrialStoreFilePathForTests(trialFile);
  resetTrialStoreForTests();
  resetAdminMasterPinServiceForTests();
  resetScraperStoreForTests();
  resetFirebaseAuthCacheForTests();

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as { n: string; e: string; kty: string };
  const kid = 'test-admin-key-1';
  setJwksFetcherForTests(async () => ({
    maxAgeSec: 300,
    keys: [{ kid, kty: jwk.kty, alg: 'RS256', use: 'sig', n: jwk.n, e: jwk.e }],
  }));

  try {
    const projectId = resolveFirebaseProjectId();
    assert.ok(projectId, 'Expected Firebase projectId from firebase-applet-config.json');

    // Mint Trial PIN token
    const createdTrial = createTrialPinRecord({ durationHours: 3, notes: 'RBAC test' });
    const redeemed = await redeemTrialPin({
      rawPin: createdTrial.plainPin,
      deviceId: 'test-workstation-001',
      deviceLabel: 'Bench PC',
    });
    const trialToken = redeemed.trialToken;

    // Mint Master Admin PIN token
    const adminSession = verifyMasterAdminPinAndIssueToken('TestMasterPin1234');
    const adminToken = adminSession.adminToken;

    // Mint non-admin Firebase token & verified owner Firebase Admin token
    const studentJwt = createSignedTestFirebaseJwt({
      privateKey,
      kid,
      projectId,
      uid: 'uid-student-01',
      email: 'student@example.com',
      emailVerified: true,
    });
    const ownerAdminJwt = createSignedTestFirebaseJwt({
      privateKey,
      kid,
      projectId,
      uid: 'uid-owner-admin',
      email: 'rubenllego12@gmail.com',
      emailVerified: true,
    });

    const app = express();
    app.use('/api/scraper', createScraperPluginRouter());

    await withEphemeralServer(app, async (baseUrl) => {
      // 1. Unauthenticated -> 401
      const unauthRes = await fetch(`${baseUrl}/api/scraper/rotation/skip-target`, {
        method: 'POST',
      });
      assert.equal(unauthRes.status, 401);

      // 2. Trial PIN -> 403 FORBIDDEN_ADMIN_ONLY on governance routes
      const trialSkipRes = await fetch(`${baseUrl}/api/scraper/rotation/skip-target`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${trialToken}`,
          'x-vecl-device-id': 'test-workstation-001',
        },
      });
      assert.equal(trialSkipRes.status, 403);
      const trialBody = (await trialSkipRes.json()) as { code?: string };
      assert.equal(trialBody.code, 'FORBIDDEN_ADMIN_ONLY');

      const trialLedgerReset = await fetch(`${baseUrl}/api/scraper/token-ledger/reset`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${trialToken}`,
          'x-vecl-device-id': 'test-workstation-001',
        },
      });
      assert.equal(trialLedgerReset.status, 403);

      // 3. Verified non-admin Firebase user -> 403 FORBIDDEN_ADMIN_ONLY
      const studentRegistryRes = await fetch(`${baseUrl}/api/scraper/oem-registry`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${studentJwt}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          domain: 'test-oem.example.org',
          label: 'Unauthorized Test',
          manufacturer_family: 'Test',
          source_tier: 'oem_verified',
        }),
      });
      assert.equal(studentRegistryRes.status, 403);

      // 4. Master Admin PIN -> 200 OK
      const adminPinSkipRes = await fetch(`${baseUrl}/api/scraper/rotation/skip-target`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(adminPinSkipRes.status, 200);

      // 5. Verified Firebase Admin (rubenllego12@gmail.com) -> 200 OK
      const firebaseAdminResetRes = await fetch(`${baseUrl}/api/scraper/token-ledger/reset`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerAdminJwt}` },
      });
      assert.equal(firebaseAdminResetRes.status, 200);
    });
  } finally {
    resetFirebaseAuthCacheForTests();
    resetTrialStoreForTests();
    setTrialStoreFilePathForTests(null);
    resetAdminMasterPinServiceForTests();
    resetScraperStoreForTests();
    if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
    else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
    if (prevHmac === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
    else process.env.VECL_LICENSE_HMAC_SECRET = prevHmac;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SSRF and DNS-rebinding guard blocks private IPv4/IPv6-mapped hex forms and non-public DNS resolutions', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('10.12.0.5'), true);
  assert.equal(isPrivateOrReservedIp('100.64.10.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:7f00:1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:a9fe:a9fe'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);

  await assert.rejects(
    () => assertSafePublicUrl('http://169.254.169.254/latest/meta-data/', { skipDnsLookup: true }),
    /Blocked private\/reserved IP/i
  );
  await assert.rejects(
    () => assertSafePublicUrl('http://[::ffff:7f00:1]/internal', { skipDnsLookup: true }),
    /Blocked private\/reserved IP/i
  );
  await assert.rejects(
    () => assertSafePublicUrl('file:///etc/passwd', { skipDnsLookup: true }),
    /Only http and https are permitted/i
  );

  // Socket-pinned DNS rebinding block on public-looking OEM domain resolving to loopback/metadata IP
  await assert.rejects(
    () =>
      safeFetchWithPinnedDns('https://charm.li/Toyota/2020/Corolla/ECM', {
        enforceRegistry: false,
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    /Blocked outbound fetch/i
  );
  await assert.rejects(
    () =>
      safeFetchWithPinnedDns('https://charm.li/Toyota/2020/Corolla/ECM', {
        enforceRegistry: false,
        dnsLookup: async () => [{ address: '::ffff:a9fe:a9fe', family: 6 }],
      }),
    /Blocked outbound fetch/i
  );
});

test('Unified Gemini Gateway emergency shutoff + paid-model block + API-key failover', async () => {
  const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
  const prevHmac = process.env.VECL_LICENSE_HMAC_SECRET;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  process.env.VECL_ADMIN_MASTER_PIN = 'TestMasterPin1234';
  process.env.VECL_LICENSE_HMAC_SECRET = 'test-hmac-secret-at-least-32-chars-long-001';
  process.env.GEMINI_API_KEY = 'dummy-free-tier-test-key-0001';

  resetGeminiFreeTierGatewayForTests();
  resetAdminMasterPinServiceForTests();

  try {
    // 1. Prohibited paid model is always rejected
    const paidCheck = evaluateUnifiedGatewayExecution({
      modelId: 'gemini-2.5-pro',
      prompt: 'Check injector resistance',
      actor: 'test-user',
    });
    assert.equal(paidCheck.allowed, false);
    assert.equal(paidCheck.statusCode, 403);
    assert.equal(paidCheck.code, 'PAID_MODEL_PROHIBITED');
    assert.equal(paidCheck.fallbackToLocalAi, true);

    // 2. Emergency shutoff blocks all unified gateway executions
    setEmergencyCloudShutoff({
      active: true,
      reason: 'Emergency shutoff verification',
      actor: 'Master Admin',
    });
    const shutoffCheck = evaluateUnifiedGatewayExecution({
      modelId: 'gemini-3.1-flash-lite',
      prompt: 'Check P0300 misfire steps',
      actor: 'test-user',
    });
    assert.equal(shutoffCheck.allowed, false);
    assert.equal(shutoffCheck.statusCode, 503);
    assert.equal(shutoffCheck.code, 'CLOUD_SHUTOFF_ACTIVE');
    assert.equal(shutoffCheck.fallbackToLocalAi, true);

    // Verify HTTP endpoint enforcement through createAutoelectricApiApp
    const adminSession = verifyMasterAdminPinAndIssueToken('TestMasterPin1234');
    const apiApp = createAutoelectricApiApp();
    await withEphemeralServer(apiApp, async (baseUrl) => {
      const toggleRes = await fetch(`${baseUrl}/api/autoelectric/admin/ai/shutoff`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminSession.adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ active: true, reason: 'HTTP route verification' }),
      });
      assert.equal(toggleRes.status, 200);

      // Clear shutoff via authenticated admin route
      const clearRes = await fetch(`${baseUrl}/api/autoelectric/admin/ai/shutoff`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminSession.adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ active: false }),
      });
      assert.equal(clearRes.status, 200);
    });

    const clearedCheck = evaluateUnifiedGatewayExecution({
      modelId: 'gemini-3.1-flash-lite',
      prompt: 'Verify VREF pin 5 procedure',
      actor: 'test-user',
    });
    assert.equal(clearedCheck.allowed, true);
    assert.equal(clearedCheck.statusCode, 200);

    // 3. Multi-key failover via QuotaManager
    const qm = new QuotaManager({
      keys: [
        { id: 'gemini-key-1', apiKey: 'k1', priority: 1, rpmLimit: 10 },
        { id: 'gemini-key-2', apiKey: 'k2', priority: 2, rpmLimit: 10 },
      ],
      endpoints: [{ id: 'gemini-3.1-flash-lite', model: 'gemini-3.1-flash-lite', rpmLimit: 12, priority: 1 }],
    });
    const firstPlan = qm.acquirePlan('gemini-3.1-flash-lite');
    assert.equal(firstPlan.selected?.keyId, 'gemini-key-1');

    qm.recordFailure(
      { keyId: 'gemini-key-1', endpointId: 'gemini-3.1-flash-lite' },
      { category: 'RATE_LIMITED', statusCode: 429, retryAfterSec: 30, scope: 'KEY' }
    );
    const failoverPlan = qm.acquirePlan('gemini-3.1-flash-lite');
    assert.equal(failoverPlan.selected?.keyId, 'gemini-key-2');
    assert.equal(failoverPlan.switchedFromKeyId, 'gemini-key-1');
  } finally {
    resetGeminiFreeTierGatewayForTests();
    resetAdminMasterPinServiceForTests();
    if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
    else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
    if (prevHmac === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
    else process.env.VECL_LICENSE_HMAC_SECRET = prevHmac;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
  }
});

test('Offline DB JSON fallback and SOFTWARE_SIMULATION_ONLY hardware lockout remain intact', async () => {
  resetScraperStoreForTests();
  try {
    // SQL disabled in sandbox -> graceful null & no throw on sync hook
    assert.equal(isSqlConfigured(), false);
    assert.equal(getSqlDb(), null);
    await syncScraperSnapshotToSql({
      version: 2,
      offline_mode: false,
      records: listScraperRecords(),
      jobs: [],
      oem_registry: [],
      quarantine: [],
      conflicts: [],
      auto_search_runs: [],
      token_ledger: createEmptyTokenLedger(),
      rotation_state: {
        ai_rotation_index: 0,
        curated_target_index: 0,
        total_one_click_runs: 0,
        last_run_at: null,
      },
      json_archives: [],
      duplicate_flags: [],
    });

    // Offline JSON archive fallback works cleanly
    const nowIso = new Date().toISOString();
    const sampleRecord = listScraperRecords()[0];
    const tokenTotals = {
      prompt_tokens: 100,
      candidates_tokens: 50,
      thoughts_tokens: 0,
      tool_use_prompt_tokens: 0,
      cached_content_tokens: 0,
      total_tokens: 150,
    };
    const saved = saveJsonArchive(
      {
        archive_id: 'archive_verify_01',
        run_id: 'run_verify_01',
        filename: 'verify_01.json',
        created_at: nowIso,
        target_id: 'toyota-corolla-2020',
        target_label: '2020 Toyota Corolla ECM Pinout',
        query: 'Toyota 2020 Corolla ECM pinout',
        rotated_model: 'gemini-3.1-flash-lite',
        fallback_models_tried: [],
        note: 'information duplication',
        category_counts: {
          oem: 1,
          aftermarket: 0,
          unverified: 0,
        },
        duplicate_count: 0,
        saved_record_ids: sampleRecord ? [sampleRecord.record_id] : [],
        quarantined_count: 0,
        token_totals: tokenTotals,
      },
      {
        schema_version: '1.0',
        archive_id: 'archive_verify_01',
        run_id: 'run_verify_01',
        generated_at: nowIso,
        note: 'information duplication',
        automation_mode: 'one_button_free_tier_rotation',
        rotated_free_tier_ai: 'gemini-3.1-flash-lite',
        fallback_models_tried: [],
        target: {
          target_id: 'toyota-corolla-2020',
          label: '2020 Toyota Corolla ECM Pinout',
          query: 'Toyota 2020 Corolla ECM pinout',
          make: 'Toyota',
          model: 'Corolla',
          year: 2020,
          engine_code: '2ZR-FE',
        },
        summary: 'Verification archive',
        category_counts: {
          oem: 1,
          aftermarket: 0,
          unverified: 0,
        },
        duplicate_count: 0,
        token_usage: {
          totals: tokenTotals,
          stages: [],
        },
        discovered_sources: [],
        categories: {
          OEM: sampleRecord ? [sampleRecord] : [],
          'Aftermarket information': [],
          Unverified: [],
        },
      }
    );
    assert.equal(saved.archive_id, 'archive_verify_01');
    const fetchedArchive = getJsonArchiveById('archive_verify_01');
    assert.ok(fetchedArchive?.document);
    assert.equal(fetchedArchive?.document?.note, 'information duplication');

    // Hardware abstraction strictly locked to SOFTWARE_SIMULATION_ONLY
    const hwStatus = inspectBenchHardwareAbstractionStatus();
    assert.equal(hwStatus.mode, 'SOFTWARE_SIMULATION_ONLY');
    assert.equal(hwStatus.isPhysicalHardwareConnected, false);
    assert.equal(hwStatus.measurementOriginLabel, 'SIMULATED_BENCH_VALUE');
    for (const transport of hwStatus.transports) {
      assert.equal(transport.isConnected, false);
      assert.equal(transport.browserApiAvailable, false);
    }
  } finally {
    resetScraperStoreForTests();
  }
});
