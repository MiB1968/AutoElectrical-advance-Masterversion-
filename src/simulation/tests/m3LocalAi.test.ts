/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import {
  LOCAL_MODEL_PROFILES,
  MAX_LOCAL_MODEL_STORAGE_BUDGET_MB,
  deriveAiEngineStatusReadout,
  detectPlatformClass,
  getActiveLocalExplainer,
  getLocalAiOnboardingChoice,
  getLocalAiRuntimeStatus,
  getPreferredLocalModelProfileId,
  getRecommendedStreamChunkSize,
  grantModelDownloadConsent,
  hasCompletedLocalAiOnboarding,
  inspectCachedLocalModels,
  inspectLocalAiCapabilities,
  loadLocalWebGpuModel,
  markLocalAiOnboardingCompleted,
  normalizeLoadProgressPercent,
  purgeLocalModelCache,
  requestOpenLocalAiSetupModal,
  resetLocalAiOnboardingState,
  resetLocalAiServiceForTests,
  selectRecommendedModelProfile,
  setLocalModelLoaderForTests,
  setPreferredLocalModelProfileId,
  streamActiveLocalExplanation,
  subscribeLocalAiModalRequests,
  subscribeLocalAiStatus,
} from '../../services/ai/localWebLlmService';
import { runUnifiedAiOrchestrator } from '../../services/ai/unifiedAiOrchestrator';
import {
  OFFLINE_VOICE_AUDIO_CACHE_NAME,
  SYNTHESIZED_VOICE_ASSETS_CACHE_NAME,
  inspectOfflineVoiceCacheUsage,
  purgeOfflineVoiceCache,
} from '../../services/offlineVoiceService';
import {
  resetVoiceInteractionCacheMemorySync,
  saveVoiceInteractionCache,
} from '../../services/ai/voiceInteractionCache';

async function runM3LocalAiTests(): Promise<void> {
  console.log('\n=== M3 LOCAL AI (WEBGPU / WEBLLM PROFILES, STREAMING, CACHE & ONBOARDING) SUITE ===');
  await resetLocalAiServiceForTests();

  // 1. Capability-based profile selection for Android vs Laptop vs Desktop
  const androidClass = detectPlatformClass('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/128', 4);
  assert.equal(androidClass, 'ANDROID_MOBILE');
  const androidProfile = selectRecommendedModelProfile(androidClass, 4);
  assert.equal(androidProfile.profileId, 'android-compact-q4');
  assert.ok(androidProfile.downloadSizeMb <= 300, 'Android compact model must stay small');

  const desktopClass = detectPlatformClass('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128', 16);
  assert.equal(desktopClass, 'DESKTOP_WORKSTATION');
  const desktopProfile = selectRecommendedModelProfile(desktopClass, 16);
  assert.equal(desktopProfile.profileId, 'desktop-pro-q4');
  assert.ok(desktopProfile.storageBudgetMb <= MAX_LOCAL_MODEL_STORAGE_BUDGET_MB);
  console.log('  PASS: 1. Capability-based model profiles select compact Android vs Desktop models within budget');

  // 2. Explicit user consent is required before downloading any model
  const blockedWithoutConsent = await loadLocalWebGpuModel('android-compact-q4');
  assert.equal(blockedWithoutConsent.ok, false);
  assert.equal(blockedWithoutConsent.requiresConsent, true);
  assert.equal(blockedWithoutConsent.downloadSizeMb, 240);
  assert.equal(blockedWithoutConsent.executionState, 'DATABASE_ONLY');
  console.log('  PASS: 2. Download consent gate blocks unconsented downloads and reports size');

  // 3. Storage budget enforcement rejects download when available storage is insufficient
  grantModelDownloadConsent('desktop-pro-q4');
  const insufficientStorage = await loadLocalWebGpuModel('desktop-pro-q4', {
    availableStorageMb: 500,
  });
  assert.equal(insufficientStorage.ok, false);
  assert.equal(insufficientStorage.executionState, 'DATABASE_ONLY');
  assert.ok(insufficientStorage.error?.includes('Insufficient storage'));
  console.log('  PASS: 3. Storage budget guard prevents exceeding device quota');

  // 4. Forced model load failure drops gracefully to DATABASE_ONLY without crashing
  grantModelDownloadConsent('android-compact-q4');
  setLocalModelLoaderForTests(async () => {
    throw new Error('Simulated WebGPU OOM / shader compilation failure');
  });
  const forcedFailure = await loadLocalWebGpuModel('android-compact-q4');
  assert.equal(forcedFailure.ok, false);
  assert.equal(forcedFailure.executionState, 'DATABASE_ONLY');
  assert.equal(getLocalAiRuntimeStatus().executionState, 'DATABASE_ONLY');
  assert.equal(getActiveLocalExplainer(), null);

  // Database search & orchestrator remain 100% usable after forced load failure
  const dbResAfterFail = await runUnifiedAiOrchestrator({
    query: 'Toyota Hilux fuse relay electrical',
    make: 'toyota',
    allowLocalLlm: true,
    localExplainerFn: getActiveLocalExplainer() || undefined,
  });
  assert.equal(dbResAfterFail.executionMode, 'DATABASE_ONLY');
  assert.equal(dbResAfterFail.hasEvidenceGap, false);
  assert.ok(dbResAfterFail.sources.length > 0);
  console.log('  PASS: 4. Forced model load failure drops cleanly to DATABASE_ONLY without crashing');

  // 5. Successful local model load transitions to LOCAL_WEBGPU_INFERENCE and powers orchestrator
  setLocalModelLoaderForTests(async (profile) => ({
    explain: async () =>
      `Local ${profile.displayName} explanation: Refer to verified Toyota Hilux fuse and relay catalog record.`,
  }));
  const loaded = await loadLocalWebGpuModel('android-compact-q4');
  assert.equal(loaded.ok, true);
  assert.equal(loaded.executionState, 'LOCAL_WEBGPU_INFERENCE');
  assert.equal(getLocalAiRuntimeStatus().lifecyclePhase, 'READY');
  assert.equal(getLocalAiRuntimeStatus().progressPercent, 100);
  const localRes = await runUnifiedAiOrchestrator({
    query: 'Toyota Hilux fuse relay electrical',
    make: 'toyota',
    allowLocalLlm: true,
    localExplainerFn: getActiveLocalExplainer() || undefined,
  });
  assert.equal(localRes.executionMode, 'LOCAL_WEBGPU_LLM');
  assert.ok(localRes.answer.includes('SmolLM2 360M'));

  const capReport = await inspectLocalAiCapabilities({
    userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    deviceMemoryGb: 4,
    availableStorageMb: 2000,
    webGpuAdapterAvailable: true,
  });
  assert.equal(capReport.withinStorageBudget, true);
  assert.equal(LOCAL_MODEL_PROFILES.length, 3);
  console.log('  PASS: 5. Local WebGPU runtime integrates with Unified AI Orchestrator cleanly');

  // 6. Progress normalization handles 0..1 fractions & 0..100 integers consistently
  assert.equal(normalizeLoadProgressPercent(0), 0);
  assert.equal(normalizeLoadProgressPercent(0.426), 43);
  assert.equal(normalizeLoadProgressPercent(1), 100);
  assert.equal(normalizeLoadProgressPercent(68), 68);
  assert.equal(normalizeLoadProgressPercent(145), 100);
  assert.equal(normalizeLoadProgressPercent(-12), 0);
  assert.equal(normalizeLoadProgressPercent(Number.NaN), 0);
  console.log('  PASS: 6. Progress normalization eliminates 0..1 vs 0..100 scale mismatches');

  // 7. Device-calibrated streaming chunk cadence
  assert.equal(getRecommendedStreamChunkSize('ANDROID_MOBILE', 4), 8);
  assert.equal(getRecommendedStreamChunkSize('LAPTOP_TABLET', 3), 8);
  assert.equal(getRecommendedStreamChunkSize('LAPTOP_TABLET', 6), 4);
  assert.equal(getRecommendedStreamChunkSize('DESKTOP_WORKSTATION', 16), 1);
  console.log('  PASS: 7. Device-calibrated streaming chunk size adapts across mobile, tablet, and desktop');

  // 8. Onboarding state & persistent preferred model selection
  await resetLocalAiServiceForTests();
  assert.equal(hasCompletedLocalAiOnboarding(), false);
  assert.equal(getLocalAiOnboardingChoice(), null);
  markLocalAiOnboardingCompleted('SKIPPED');
  assert.equal(hasCompletedLocalAiOnboarding(), true);
  assert.equal(getLocalAiOnboardingChoice(), 'SKIPPED');
  resetLocalAiOnboardingState();
  assert.equal(hasCompletedLocalAiOnboarding(), false);

  setPreferredLocalModelProfileId('desktop-pro-q4');
  assert.equal(getPreferredLocalModelProfileId(), 'desktop-pro-q4');
  setPreferredLocalModelProfileId('nonexistent-model-id');
  assert.equal(getPreferredLocalModelProfileId(), null);
  console.log('  PASS: 8. Onboarding gate and preferred model selection persist and validate cleanly');

  // 9. Streaming generation emits incremental chunks, tracks lifecycle phases, and supports abort
  grantModelDownloadConsent('balanced-q4');
  const observedPhases: string[] = [];
  const unsubStatus = subscribeLocalAiStatus((s) => observedPhases.push(s.lifecyclePhase));
  setLocalModelLoaderForTests(async () => ({
    explain: async () => 'Verify 5V VREF on Pin 5 before probing TPS Pin 7.',
    explainStream: async ({ onChunk, signal }) => {
      const parts = ['Verify 5V VREF ', 'on Pin 5 ', 'before probing TPS Pin 7.'];
      let acc = '';
      for (const part of parts) {
        if (signal?.aborted) {
          return { ok: false, text: acc.trim(), aborted: true };
        }
        acc += part;
        onChunk?.(part, acc);
      }
      return { ok: true, text: acc.trim() };
    },
  }));
  const loadedBalanced = await loadLocalWebGpuModel('balanced-q4');
  assert.equal(loadedBalanced.ok, true);

  const receivedChunks: string[] = [];
  const streamRes = await streamActiveLocalExplanation({
    prompt: 'P0122 Pin 7',
    onChunk: (delta) => receivedChunks.push(delta),
  });
  assert.equal(streamRes.ok, true);
  assert.equal(receivedChunks.length, 3);
  assert.ok(streamRes.text.includes('Verify 5V VREF'));
  assert.ok(observedPhases.includes('STREAMING'));
  assert.equal(getLocalAiRuntimeStatus().lifecyclePhase, 'READY');

  // Pre-aborted signal short-circuits cleanly
  const abortCtrl = new AbortController();
  abortCtrl.abort();
  const abortedRes = await streamActiveLocalExplanation({
    prompt: 'P0122 Pin 7',
    signal: abortCtrl.signal,
  });
  assert.equal(abortedRes.ok, false);
  assert.equal(abortedRes.aborted, true);
  unsubStatus();
  console.log('  PASS: 9. Grounded local streaming emits chunks and honors abort signals cleanly');

  // 10. Real cache purge unloads GPU model and removes matching WebLLM CacheStorage buckets
  const mockBuckets = new Map<string, string[]>([
    ['webllm/model', ['https://cdn.example/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/params_shard_0.bin']],
    ['webllm/wasm', ['https://cdn.example/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/model.wasm']],
    ['app-static-v1', ['https://localhost/index.html']],
  ]);
  const originalCaches = (globalThis as unknown as { caches?: unknown }).caches;
  (globalThis as unknown as { caches: unknown }).caches = {
    keys: async () => Array.from(mockBuckets.keys()),
    delete: async (name: string) => mockBuckets.delete(name),
    open: async (name: string) => ({
      keys: async () => (mockBuckets.get(name) || []).map((url) => ({ url })),
      delete: async (req: { url: string }) => {
        const list = mockBuckets.get(name) || [];
        const next = list.filter((u) => u !== req.url);
        mockBuckets.set(name, next);
        return next.length !== list.length;
      },
    }),
  };

  try {
    const purgeResult = await purgeLocalModelCache();
    assert.equal(purgeResult.ok, true);
    assert.equal(purgeResult.deletedCacheBuckets, 2);
    assert.equal(mockBuckets.has('webllm/model'), false);
    assert.equal(mockBuckets.has('webllm/wasm'), false);
    assert.equal(mockBuckets.has('app-static-v1'), true, 'Non-WebLLM app caches must remain untouched');
    assert.equal(getLocalAiRuntimeStatus().executionState, 'DATABASE_ONLY');
    assert.equal(getLocalAiRuntimeStatus().cachedProfileIds.length, 0);
  } finally {
    if (originalCaches === undefined) {
      delete (globalThis as unknown as { caches?: unknown }).caches;
    } else {
      (globalThis as unknown as { caches?: unknown }).caches = originalCaches;
    }
  }
  console.log('  PASS: 10. Real cache purge unloads GPU and removes only WebLLM CacheStorage buckets');

  // 11. Synced modal request bus dispatches ONBOARDING & MANAGER events with optional initialTab
  const modalEvents: Array<{ mode: string; tab?: string }> = [];
  const unsubModal = subscribeLocalAiModalRequests((mode, tab) => modalEvents.push({ mode, tab }));
  requestOpenLocalAiSetupModal('ONBOARDING', 'SETUP');
  requestOpenLocalAiSetupModal('MANAGER', 'CACHE');
  unsubModal();
  assert.deepEqual(modalEvents, [
    { mode: 'ONBOARDING', tab: 'SETUP' },
    { mode: 'MANAGER', tab: 'CACHE' },
  ]);
  console.log('  PASS: 11. Modal request bus synchronizes status indicators and tab routing across drawers');

  // 12. AI Engine Status readout derivation for BenchLaboratoryStatusBar (Initializing, Ready, Streaming, Error, Offline DB, Standby)
  const baseStatus = getLocalAiRuntimeStatus();
  const standbyReadout = deriveAiEngineStatusReadout({
    ...baseStatus,
    lifecyclePhase: 'STANDBY',
    executionState: 'DATABASE_ONLY',
    isLoading: false,
    isStreaming: false,
    webGpuAvailable: true,
    lastError: null,
  });
  assert.equal(standbyReadout.state, 'STANDBY');
  assert.equal(standbyReadout.fullLabel, 'AI Engine: Standby');

  const initReadout = deriveAiEngineStatusReadout({
    ...baseStatus,
    lifecyclePhase: 'LOADING',
    isLoading: true,
    progressPercent: 48,
  });
  assert.equal(initReadout.state, 'INITIALIZING');
  assert.equal(initReadout.fullLabel, 'AI Engine: Initializing 48%');

  const readyReadout = deriveAiEngineStatusReadout({
    ...baseStatus,
    lifecyclePhase: 'READY',
    executionState: 'LOCAL_WEBGPU_INFERENCE',
    activeProfileId: 'android-compact-q4',
    isLoading: false,
    isStreaming: false,
  });
  assert.equal(readyReadout.state, 'READY');
  assert.ok(readyReadout.fullLabel.includes('Ready'));
  assert.ok(readyReadout.fullLabel.includes('SmolLM2 360M'));

  const streamingReadout = deriveAiEngineStatusReadout({
    ...baseStatus,
    lifecyclePhase: 'STREAMING',
    executionState: 'LOCAL_WEBGPU_INFERENCE',
    activeProfileId: 'balanced-q4',
    isStreaming: true,
  });
  assert.equal(streamingReadout.state, 'STREAMING');
  assert.ok(streamingReadout.fullLabel.includes('Streaming'));

  const errorReadout = deriveAiEngineStatusReadout({
    ...baseStatus,
    lifecyclePhase: 'ERROR',
    executionState: 'DATABASE_ONLY',
    lastError: 'Shader compile OOM',
  });
  assert.equal(errorReadout.state, 'ERROR');
  assert.equal(errorReadout.fullLabel, 'AI Engine: Error');

  const offlineDbReadout = deriveAiEngineStatusReadout({
    ...baseStatus,
    lifecyclePhase: 'UNSUPPORTED',
    executionState: 'DATABASE_ONLY',
    webGpuAvailable: false,
  });
  assert.equal(offlineDbReadout.state, 'OFFLINE_DB');
  assert.equal(offlineDbReadout.fullLabel, 'AI Engine: Offline DB');
  console.log('  PASS: 12. AI Engine Status readout cleanly maps Initializing, Ready, Streaming, Error, Offline DB, and Standby');

  // 13. Cache API per-model disk usage inspection and single-model purge freedMb calculation
  const MB = 1024 * 1024;
  const seededBuckets = new Map<string, Map<string, number>>([
    [
      'webllm/model',
      new Map([
        ['https://cdn.example/SmolLM2-360M-Instruct-q4f16_1-MLC/params_shard_0.bin', 120 * MB],
        ['https://cdn.example/SmolLM2-360M-Instruct-q4f16_1-MLC/params_shard_1.bin', 120 * MB],
        ['https://cdn.example/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/params_shard_0.bin', 450 * MB],
      ]),
    ],
    [
      'webllm/wasm',
      new Map([['https://cdn.example/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/model.wasm', 50 * MB]]),
    ],
  ]);

  const savedCachesRef = (globalThis as unknown as { caches?: unknown }).caches;
  (globalThis as unknown as { caches: unknown }).caches = {
    keys: async () => Array.from(seededBuckets.keys()),
    delete: async (name: string) => seededBuckets.delete(name),
    open: async (name: string) => ({
      keys: async () => Array.from(seededBuckets.get(name)?.keys() || []).map((url) => ({ url })),
      match: async (req: { url: string }) => {
        const size = seededBuckets.get(name)?.get(req.url);
        if (size === undefined) return undefined;
        return {
          headers: {
            get: (k: string) => (k.toLowerCase() === 'content-length' ? String(size) : null),
          },
        };
      },
      delete: async (req: { url: string }) => seededBuckets.get(name)?.delete(req.url) ?? false,
    }),
  };

  try {
    const inspected = await inspectCachedLocalModels();
    assert.equal(inspected.totalModelCacheMb, 740);
    const smolUsage = inspected.cachedModelUsages.find((u) => u.profileId === 'android-compact-q4');
    const qwenUsage = inspected.cachedModelUsages.find((u) => u.profileId === 'balanced-q4');
    assert.equal(smolUsage?.cachedMb, 240);
    assert.equal(smolUsage?.cacheEntryCount, 2);
    assert.equal(qwenUsage?.cachedMb, 500);
    assert.equal(qwenUsage?.cacheEntryCount, 2);

    // Purge only SmolLM2 and verify Qwen stays cached with accurate freedMb
    const singlePurge = await purgeLocalModelCache('android-compact-q4');
    assert.equal(singlePurge.ok, true);
    assert.equal(singlePurge.freedMb, 240);

    const afterSingle = await inspectCachedLocalModels();
    assert.equal(afterSingle.totalModelCacheMb, 500);
    assert.equal(afterSingle.cachedProfileIds.includes('android-compact-q4'), false);
    assert.equal(afterSingle.cachedProfileIds.includes('balanced-q4'), true);

    // Purge all remaining stored models
    const fullPurge = await purgeLocalModelCache();
    assert.equal(fullPurge.ok, true);
    assert.equal(fullPurge.freedMb, 500);
    assert.equal(getLocalAiRuntimeStatus().totalModelCacheMb, 0);
  } finally {
    if (savedCachesRef === undefined) {
      delete (globalThis as unknown as { caches?: unknown }).caches;
    } else {
      (globalThis as unknown as { caches?: unknown }).caches = savedCachesRef;
    }
  }
  console.log('  PASS: 13. Cache API inspection measures per-model MB accurately and targeted/global purge reclaims disk space');

  // 14. offlineVoiceService audio cache, synthesized voice assets & cached voice replies disk stats + targeted/full purge
  resetVoiceInteractionCacheMemorySync();
  const KB = 1024;
  const voiceBuckets = new Map<string, Map<string, number>>([
    [
      OFFLINE_VOICE_AUDIO_CACHE_NAME,
      new Map([
        ['https://autolab.local/offline-voice/audio/step-confirm-1.wav', 640 * KB],
        ['https://autolab.local/offline-voice/audio/p0122-guide.wav', 384 * KB],
      ]),
    ],
    [
      SYNTHESIZED_VOICE_ASSETS_CACHE_NAME,
      new Map([
        ['https://autolab.local/offline-voice/synthesized/utterance-en-vref.json', 128 * KB],
        ['https://autolab.local/offline-voice/synthesized/utterance-tl-tps.json', 128 * KB],
      ]),
    ],
    [
      'webllm/model',
      new Map([
        ['https://cdn.example/SmolLM2-360M-Instruct-q4f16_1-MLC/params_shard_0.bin', 240 * MB],
      ]),
    ],
  ]);

  const savedCachesForVoice = (globalThis as unknown as { caches?: unknown }).caches;
  (globalThis as unknown as { caches: unknown }).caches = {
    keys: async () => Array.from(voiceBuckets.keys()),
    delete: async (name: string) => voiceBuckets.delete(name),
    open: async (name: string) => ({
      keys: async () => Array.from(voiceBuckets.get(name)?.keys() || []).map((url) => ({ url })),
      match: async (req: { url: string }) => {
        const size = voiceBuckets.get(name)?.get(req.url);
        if (size === undefined) return undefined;
        return {
          headers: {
            get: (k: string) => (k.toLowerCase() === 'content-length' ? String(size) : null),
          },
        };
      },
      delete: async (req: { url: string }) => voiceBuckets.get(name)?.delete(req.url) ?? false,
    }),
  };

  try {
    await saveVoiceInteractionCache({
      channel: 'VOICE_COACH',
      lang: 'EN',
      query: 'What is P0122 TPS low input?',
      intent: 'DIAGNOSTIC_QUERY',
      spokenText: 'P0122 indicates TPS signal below 0.2V. Verify 5V VREF first.',
      displayText: 'P0122 TPS low input',
      whyTip: 'Check 5V VREF before replacing sensor.',
      matchedSource: 'AutoLabPro_VerifiedKnowledge',
      sourceOrigin: 'LOCAL_VOICE_BRAIN',
      confidence: 0.92,
    });

    const beforeVoice = await inspectOfflineVoiceCacheUsage();
    assert.equal(beforeVoice.audioCache.entryCount, 2);
    assert.equal(beforeVoice.audioCache.totalKb, 1024);
    assert.equal(beforeVoice.synthesizedAssets.entryCount, 2);
    assert.equal(beforeVoice.synthesizedAssets.totalKb, 256);
    assert.equal(beforeVoice.interactionTranscripts.entryCount, 1);
    assert.ok(beforeVoice.interactionTranscripts.totalBytes > 0);
    assert.equal(beforeVoice.totalEntries, 5);

    // Delete only AUDIO_CACHE -> synthesized assets & replies remain intact
    const audioPurge = await purgeOfflineVoiceCache('AUDIO_CACHE');
    assert.equal(audioPurge.ok, true);
    assert.equal(audioPurge.deletedEntries, 2);
    assert.equal(audioPurge.freedKb, 1024);

    const midVoice = await inspectOfflineVoiceCacheUsage();
    assert.equal(midVoice.audioCache.entryCount, 0);
    assert.equal(midVoice.synthesizedAssets.entryCount, 2);
    assert.equal(midVoice.interactionTranscripts.entryCount, 1);
    assert.equal(voiceBuckets.has('webllm/model'), true, 'WebLLM model cache must stay untouched');

    // Purge ALL remaining voice caches -> drops to 0 while keeping WebLLM cache intact
    const allVoicePurge = await purgeOfflineVoiceCache('ALL');
    assert.equal(allVoicePurge.ok, true);
    assert.equal(allVoicePurge.deletedEntries, 3);
    assert.ok(allVoicePurge.freedBytes > 256 * KB);

    const afterVoice = await inspectOfflineVoiceCacheUsage();
    assert.equal(afterVoice.totalEntries, 0);
    assert.equal(afterVoice.totalBytes, 0);
    assert.equal(voiceBuckets.has('webllm/model'), true, 'Purging voice cache must never delete LLM weights');
  } finally {
    if (savedCachesForVoice === undefined) {
      delete (globalThis as unknown as { caches?: unknown }).caches;
    } else {
      (globalThis as unknown as { caches?: unknown }).caches = savedCachesForVoice;
    }
    resetVoiceInteractionCacheMemorySync();
  }
  console.log('  PASS: 14. offlineVoiceService audio cache, synthesized assets, and cached voice replies measure and purge cleanly without touching LLM caches');

  await resetLocalAiServiceForTests();
  console.log('\nM3 Local AI Suite Summary: 14 passed, 0 failed\n');
}

runM3LocalAiTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

