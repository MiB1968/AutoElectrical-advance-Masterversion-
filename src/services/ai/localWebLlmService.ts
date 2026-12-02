/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Local AI (WebGPU + WebLLM) Manager (Master Developer Instruction v1.1, Section 9).
 * - Capability-based quantized model profiles for Android & Desktop
 * - Explicit download size disclosure & user consent gate
 * - Documented storage budget (MAX_LOCAL_MODEL_STORAGE_BUDGET_MB = 2500 MB)
 * - Persistent preferred model profile & first-time onboarding gate
 * - Streaming token generation with device-calibrated chunking & clean abort
 * - Real browser Cache API / WebLLM cache purge & storage metering
 * - 3 execution states: LOCAL_WEBGPU_INFERENCE -> LOCAL_FALLBACK_EXPLAINER -> DATABASE_ONLY
 * - A failed model load NEVER crashes the app; always drops cleanly to DATABASE_ONLY.
 */

export type LocalAiExecutionState =
  | 'LOCAL_WEBGPU_INFERENCE'
  | 'LOCAL_FALLBACK_EXPLAINER'
  | 'DATABASE_ONLY';

export type LocalAiLifecyclePhase =
  | 'STANDBY'
  | 'LOADING'
  | 'WARMING'
  | 'READY'
  | 'STREAMING'
  | 'UNSUPPORTED'
  | 'ERROR';

export type DevicePlatformClass = 'ANDROID_MOBILE' | 'LAPTOP_TABLET' | 'DESKTOP_WORKSTATION';

export type LocalAiOnboardingChoice = 'COMPLETED' | 'SKIPPED';

export type LocalAiSetupModalMode = 'ONBOARDING' | 'MANAGER';

export type LocalAiSetupModalTab = 'SETUP' | 'CACHE';

export type AiEngineStatusCode =
  | 'INITIALIZING'
  | 'READY'
  | 'STREAMING'
  | 'ERROR'
  | 'OFFLINE_DB'
  | 'STANDBY';

export interface AiEngineStatusReadout {
  state: AiEngineStatusCode;
  glyph: string;
  shortLabel: string;
  fullLabel: string;
  detailText: string;
}

export interface CachedModelDiskUsage {
  profileId: string;
  modelId: string;
  displayName: string;
  shortLabel: string;
  isCached: boolean;
  isLoadedInGpu: boolean;
  cachedBytes: number;
  cachedMb: number;
  estimatedDownloadMb: number;
  cacheEntryCount: number;
  bucketNames: string[];
}

export interface LocalModelProfile {
  profileId: string;
  modelId: string;
  displayName: string;
  shortLabel: string;
  quantization: string;
  targetPlatforms: DevicePlatformClass[];
  downloadSizeMb: number;
  storageBudgetMb: number;
  minMemoryGb: number;
  streamChunkSize: number;
  ramTierLabelEN: string;
  ramTierLabelTL: string;
  notes: string;
  notesTL: string;
}

export const MAX_LOCAL_MODEL_STORAGE_BUDGET_MB = 2500;
export const CONSENT_STORAGE_KEY = 'autolab_local_llm_consent_v1';
export const LOCAL_AI_ONBOARDING_STORAGE_KEY = 'autolab_local_llm_onboarding_v1';
export const LOCAL_AI_PREFERRED_PROFILE_STORAGE_KEY = 'autolab_local_llm_preferred_profile_v1';

export const LOCAL_MODEL_PROFILES: readonly LocalModelProfile[] = [
  {
    profileId: 'android-compact-q4',
    modelId: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
    displayName: 'SmolLM2 360M (Android Compact Q4)',
    shortLabel: 'SmolLM2 360M',
    quantization: 'q4f16_1',
    targetPlatforms: ['ANDROID_MOBILE', 'LAPTOP_TABLET', 'DESKTOP_WORKSTATION'],
    downloadSizeMb: 240,
    storageBudgetMb: 450,
    minMemoryGb: 2,
    streamChunkSize: 8,
    ramTierLabelEN: '2–4 GB RAM · Mobile & Compact',
    ramTierLabelTL: '2–4 GB RAM · Mobile at Compact',
    notes: 'Ultra-compact quantized model designed for Android browsers with WebGPU.',
    notesTL: 'Magaan at mabilis na modelo para sa Android o mababang RAM na device na may WebGPU.',
  },
  {
    profileId: 'balanced-q4',
    modelId: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    displayName: 'Qwen 2.5 1.5B (Balanced Q4)',
    shortLabel: 'Qwen 2.5 1.5B',
    quantization: 'q4f16_1',
    targetPlatforms: ['LAPTOP_TABLET', 'DESKTOP_WORKSTATION'],
    downloadSizeMb: 950,
    storageBudgetMb: 1400,
    minMemoryGb: 4,
    streamChunkSize: 4,
    ramTierLabelEN: '4–8 GB RAM · Laptop & Tablet',
    ramTierLabelTL: '4–8 GB RAM · Laptop at Tablet',
    notes: 'Balanced technical explainer for laptops and tablets with 4GB+ unified memory.',
    notesTL: 'Balanseng teknikal na gabay para sa mga laptop at tablet na may 4GB+ na memory.',
  },
  {
    profileId: 'desktop-pro-q4',
    modelId: 'Llama-3.2-3B-Instruct-q4f16_1-MLC',
    displayName: 'Llama 3.2 3B (Desktop Workstation Q4)',
    shortLabel: 'Llama 3.2 3B',
    quantization: 'q4f16_1',
    targetPlatforms: ['DESKTOP_WORKSTATION'],
    downloadSizeMb: 1850,
    storageBudgetMb: 2400,
    minMemoryGb: 6,
    streamChunkSize: 1,
    ramTierLabelEN: '8 GB+ RAM · Desktop Workstation',
    ramTierLabelTL: '8 GB+ RAM · Desktop Workstation',
    notes: 'High-clarity local explainer for desktop browsers with dedicated WebGPU.',
    notesTL: 'Pinakamalinaw na lokal na paliwanag para sa desktop workstation na may dedikadong WebGPU.',
  },
] as const;

export interface LocalDeviceCapabilityReport {
  platformClass: DevicePlatformClass;
  webGpuApiPresent: boolean;
  webGpuAdapterAvailable: boolean;
  estimatedDeviceMemoryGb: number;
  availableStorageMb: number | null;
  estimatedUsageMb: number | null;
  recommendedProfile: LocalModelProfile;
  withinStorageBudget: boolean;
}

export interface LocalAiRuntimeStatus {
  executionState: LocalAiExecutionState;
  lifecyclePhase: LocalAiLifecyclePhase;
  activeProfileId: string | null;
  activeModelId: string | null;
  preferredProfileId: string | null;
  isLoading: boolean;
  isStreaming: boolean;
  loadProgress: number;
  progressPercent: number;
  progressStageText: string | null;
  lastError: string | null;
  consentedProfileIds: string[];
  cachedProfileIds: string[];
  cachedModelUsages: CachedModelDiskUsage[];
  totalModelCacheBytes: number;
  totalModelCacheMb: number;
  storageBudgetMb: number;
  estimatedUsageMb: number | null;
  availableStorageMb: number | null;
  webGpuAvailable: boolean | null;
  lastTestedAt: string | null;
}

export interface LocalModelStreamParams {
  prompt: string;
  systemPrompt?: string;
  maxTokens?: number;
  chunkSize?: number;
  onChunk?: (delta: string, accumulated: string) => void;
  signal?: AbortSignal;
}

export interface LocalModelStreamResult {
  ok: boolean;
  text: string;
  aborted?: boolean;
  error?: string;
}

export interface LocalModelHandle {
  explain: (prompt: string) => Promise<string>;
  explainStream?: (params: LocalModelStreamParams) => Promise<LocalModelStreamResult>;
  abortGeneration?: () => void;
  unload?: () => Promise<void>;
}

export type LocalModelLoaderFn = (profile: LocalModelProfile) => Promise<LocalModelHandle>;

export interface LocalCachePurgeResult {
  ok: boolean;
  clearedProfiles: string[];
  deletedCacheBuckets: number;
  freedBytes: number;
  freedMb: number;
  error?: string;
}

const memoryConsentSet = new Set<string>();
let memoryOnboardingState: LocalAiOnboardingChoice | null = null;
let memoryPreferredProfileId: string | null = null;

let activeModelHandle: ({ profile: LocalModelProfile } & LocalModelHandle) | null = null;
let modelLifecycleQueue: Promise<void> = Promise.resolve();

function runWithLifecycleLock<T>(operation: () => Promise<T>): Promise<T> {
  const next = modelLifecycleQueue.then(operation, operation);
  modelLifecycleQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function createEmptyModelUsages(): CachedModelDiskUsage[] {
  return LOCAL_MODEL_PROFILES.map((profile) => ({
    profileId: profile.profileId,
    modelId: profile.modelId,
    displayName: profile.displayName,
    shortLabel: profile.shortLabel,
    isCached: false,
    isLoadedInGpu: false,
    cachedBytes: 0,
    cachedMb: 0,
    estimatedDownloadMb: profile.downloadSizeMb,
    cacheEntryCount: 0,
    bucketNames: [],
  }));
}

function createInitialRuntimeStatus(): LocalAiRuntimeStatus {
  return {
    executionState: 'DATABASE_ONLY',
    lifecyclePhase: 'STANDBY',
    activeProfileId: null,
    activeModelId: null,
    preferredProfileId: null,
    isLoading: false,
    isStreaming: false,
    loadProgress: 0,
    progressPercent: 0,
    progressStageText: null,
    lastError: null,
    consentedProfileIds: [],
    cachedProfileIds: [],
    cachedModelUsages: createEmptyModelUsages(),
    totalModelCacheBytes: 0,
    totalModelCacheMb: 0,
    storageBudgetMb: MAX_LOCAL_MODEL_STORAGE_BUDGET_MB,
    estimatedUsageMb: null,
    availableStorageMb: null,
    webGpuAvailable: null,
    lastTestedAt: null,
  };
}

let runtimeStatus: LocalAiRuntimeStatus = createInitialRuntimeStatus();

let customLoaderForTests: LocalModelLoaderFn | null = null;

/**
 * Normalizes progress values from either 0..1 fractions (WebLLM) or 0..100 percentages
 * into a strictly clamped integer percentage (0..100) and fraction (0..1).
 */
export function normalizeLoadProgressPercent(rawProgress: number): number {
  if (!Number.isFinite(rawProgress) || rawProgress <= 0) return 0;
  if (rawProgress <= 1) {
    return Math.min(100, Math.max(0, Math.round(rawProgress * 100)));
  }
  return Math.min(100, Math.max(0, Math.round(rawProgress)));
}

/**
 * Computes device-calibrated streaming flush cadence so mobile/low-RAM GPUs batch
 * UI updates while desktop workstations stream token-by-token smoothly.
 */
export function getRecommendedStreamChunkSize(
  platformClass: DevicePlatformClass,
  deviceMemoryGb: number
): number {
  if (platformClass === 'ANDROID_MOBILE' || deviceMemoryGb < 4) {
    return 8;
  }
  if (platformClass === 'DESKTOP_WORKSTATION' && deviceMemoryGb >= 8) {
    return 1;
  }
  return 4;
}

export function getLocalModelProfileById(profileId: string | null | undefined): LocalModelProfile | null {
  if (!profileId) return null;
  return LOCAL_MODEL_PROFILES.find((p) => p.profileId === profileId) || null;
}

/**
 * Maps runtime status into a clean, text-first AI Engine Status readout for the
 * BenchLaboratoryStatusBar (Initializing, Ready, Streaming, Error, Offline DB, Standby).
 */
export function deriveAiEngineStatusReadout(
  status: LocalAiRuntimeStatus,
  lang: 'EN' | 'TL' = 'EN'
): AiEngineStatusReadout {
  const activeProfile = getLocalModelProfileById(status.activeProfileId);
  const modelLabel = activeProfile?.shortLabel || status.activeModelId || 'WebGPU';

  if (status.isLoading || status.lifecyclePhase === 'LOADING' || status.lifecyclePhase === 'WARMING') {
    const pct = normalizeLoadProgressPercent(status.progressPercent);
    return {
      state: 'INITIALIZING',
      glyph: '◎',
      shortLabel: `Initializing ${pct}%`,
      fullLabel: `AI Engine: Initializing ${pct}%`,
      detailText:
        status.progressStageText ||
        (lang === 'TL'
          ? `Inihahanda ang lokal na AI engine (${pct}%).`
          : `Initializing offline LLM engine (${pct}%).`),
    };
  }

  if (status.isStreaming || status.lifecyclePhase === 'STREAMING') {
    return {
      state: 'STREAMING',
      glyph: '▸',
      shortLabel: 'Streaming',
      fullLabel: `AI Engine: Streaming · ${modelLabel}`,
      detailText:
        lang === 'TL'
          ? `Kasalukuyang nag-i-stream ng lokal na paliwanag gamit ang ${modelLabel}.`
          : `Streaming offline diagnostic response from ${modelLabel}.`,
    };
  }

  if (status.executionState === 'LOCAL_WEBGPU_INFERENCE' || status.lifecyclePhase === 'READY') {
    return {
      state: 'READY',
      glyph: '●',
      shortLabel: `Ready · ${modelLabel}`,
      fullLabel: `AI Engine: Ready · ${modelLabel}`,
      detailText:
        lang === 'TL'
          ? `Handa na ang ${modelLabel} sa WebGPU para sa offline inference.`
          : `${modelLabel} is loaded in WebGPU and ready for offline inference.`,
    };
  }

  if (status.lifecyclePhase === 'ERROR' && status.lastError) {
    return {
      state: 'ERROR',
      glyph: '✕',
      shortLabel: 'Error',
      fullLabel: 'AI Engine: Error',
      detailText: status.lastError,
    };
  }

  if (status.lifecyclePhase === 'UNSUPPORTED' || status.webGpuAvailable === false) {
    return {
      state: 'OFFLINE_DB',
      glyph: '▲',
      shortLabel: 'Offline DB',
      fullLabel: 'AI Engine: Offline DB',
      detailText:
        lang === 'TL'
          ? 'Walang WebGPU sa browser na ito — gamit ang instant Offline Knowledge DB.'
          : 'WebGPU unavailable — running on instant deterministic Offline Knowledge DB.',
    };
  }

  return {
    state: 'STANDBY',
    glyph: '◇',
    shortLabel: 'Standby',
    fullLabel: 'AI Engine: Standby',
    detailText:
      lang === 'TL'
        ? 'Naka-standby ang offline LLM engine. Pindutin para mag-setup o mag-manage ng cache.'
        : 'Offline LLM engine on standby. Click to configure local models or manage cache.',
  };
}

function hydrateConsent(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed)) {
          parsed.forEach((id) => memoryConsentSet.add(id));
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistConsent(): void {
  runtimeStatus = {
    ...runtimeStatus,
    consentedProfileIds: Array.from(memoryConsentSet),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(Array.from(memoryConsentSet)));
    }
  } catch {
    // Ignore storage write errors
  }
}

export function grantModelDownloadConsent(profileId: string): void {
  hydrateConsent();
  memoryConsentSet.add(profileId);
  persistConsent();
  notifyLocalAiStatus();
}

export function revokeModelDownloadConsent(profileId: string): void {
  hydrateConsent();
  memoryConsentSet.delete(profileId);
  persistConsent();
  notifyLocalAiStatus();
}

export function hasModelDownloadConsent(profileId: string): boolean {
  hydrateConsent();
  return memoryConsentSet.has(profileId);
}

export function getLocalAiOnboardingChoice(): LocalAiOnboardingChoice | null {
  if (memoryOnboardingState) return memoryOnboardingState;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LOCAL_AI_ONBOARDING_STORAGE_KEY);
      if (raw === 'COMPLETED' || raw === 'SKIPPED') {
        memoryOnboardingState = raw;
        return raw;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function hasCompletedLocalAiOnboarding(): boolean {
  return getLocalAiOnboardingChoice() !== null;
}

export function markLocalAiOnboardingCompleted(choice: LocalAiOnboardingChoice): void {
  memoryOnboardingState = choice;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_AI_ONBOARDING_STORAGE_KEY, choice);
    }
  } catch {
    // Ignore storage write errors
  }
}

export function resetLocalAiOnboardingState(): void {
  memoryOnboardingState = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LOCAL_AI_ONBOARDING_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write errors
  }
}

export function getPreferredLocalModelProfileId(): string | null {
  if (memoryPreferredProfileId && getLocalModelProfileById(memoryPreferredProfileId)) {
    return memoryPreferredProfileId;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LOCAL_AI_PREFERRED_PROFILE_STORAGE_KEY);
      if (raw && getLocalModelProfileById(raw)) {
        memoryPreferredProfileId = raw;
        return raw;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function setPreferredLocalModelProfileId(profileId: string | null): void {
  const valid = profileId && getLocalModelProfileById(profileId) ? profileId : null;
  memoryPreferredProfileId = valid;
  runtimeStatus = {
    ...runtimeStatus,
    preferredProfileId: valid,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      if (valid) {
        localStorage.setItem(LOCAL_AI_PREFERRED_PROFILE_STORAGE_KEY, valid);
      } else {
        localStorage.removeItem(LOCAL_AI_PREFERRED_PROFILE_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage write errors
  }
  notifyLocalAiStatus();
}

export function detectPlatformClass(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  deviceMemoryGb: number = typeof navigator !== 'undefined' && 'deviceMemory' in navigator
    ? Number((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4)
    : 4
): DevicePlatformClass {
  if (/android|mobile/i.test(userAgent)) {
    return 'ANDROID_MOBILE';
  }
  if (deviceMemoryGb >= 8 && !/tablet|ipad/i.test(userAgent)) {
    return 'DESKTOP_WORKSTATION';
  }
  return 'LAPTOP_TABLET';
}

export function selectRecommendedModelProfile(
  platformClass: DevicePlatformClass,
  deviceMemoryGb: number
): LocalModelProfile {
  if (platformClass === 'ANDROID_MOBILE' || deviceMemoryGb < 4) {
    return LOCAL_MODEL_PROFILES[0];
  }
  if (platformClass === 'DESKTOP_WORKSTATION' && deviceMemoryGb >= 8) {
    return LOCAL_MODEL_PROFILES[2];
  }
  return LOCAL_MODEL_PROFILES[1];
}

function roundMb(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

async function measureCachedResponseBytes(response: Response | undefined): Promise<number> {
  if (!response) return 0;
  try {
    const contentLengthHeader =
      response.headers && typeof response.headers.get === 'function'
        ? response.headers.get('content-length')
        : null;
    if (contentLengthHeader) {
      const parsed = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
    const target = typeof response.clone === 'function' ? response.clone() : response;
    if (target.body && typeof target.body.getReader === 'function') {
      const reader = target.body.getReader();
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && typeof value.byteLength === 'number') {
            totalBytes += value.byteLength;
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (totalBytes > 0) return totalBytes;
    } else if (typeof target.blob === 'function') {
      const blob = await target.blob();
      if (blob && typeof blob.size === 'number' && blob.size > 0) {
        return blob.size;
      }
    }
  } catch {
    // Ignore opaque or unreadable cache entry size
  }
  return 0;
}

export async function inspectCachedLocalModels(): Promise<{
  cachedProfileIds: string[];
  cachedModelUsages: CachedModelDiskUsage[];
  totalModelCacheBytes: number;
  totalModelCacheMb: number;
  estimatedUsageMb: number | null;
  availableStorageMb: number | null;
}> {
  const cachedSet = new Set<string>();
  let estimatedUsageMb: number | null = null;
  let availableStorageMb: number | null = null;

  const usageMap = new Map<
    string,
    {
      bytes: number;
      entries: number;
      buckets: Set<string>;
    }
  >();
  for (const profile of LOCAL_MODEL_PROFILES) {
    usageMap.set(profile.profileId, { bytes: 0, entries: 0, buckets: new Set<string>() });
  }

  let totalModelCacheBytes = 0;

  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') {
        estimatedUsageMb = Math.max(0, Math.round(est.usage / (1024 * 1024)));
      }
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        availableStorageMb = Math.max(0, Math.floor((est.quota - est.usage) / (1024 * 1024)));
      }
    } catch {
      // Ignore storage estimate failure
    }
  }

  // Probe WebLLM Cache API buckets and sum exact per-model disk bytes
  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    try {
      const cacheNames = await caches.keys();
      const webllmBuckets = cacheNames.filter((name) => /webllm|mlc/i.test(name));
      for (const bucketName of webllmBuckets) {
        try {
          const cache = await caches.open(bucketName);
          const requests = await cache.keys();
          for (const req of requests) {
            const urlLower = req.url.toLowerCase();
            const matchedResponse =
              typeof cache.match === 'function' ? await cache.match(req) : undefined;
            const entryBytes = await measureCachedResponseBytes(matchedResponse);
            totalModelCacheBytes += entryBytes;

            for (const profile of LOCAL_MODEL_PROFILES) {
              const modelSlug = profile.modelId.toLowerCase();
              const shortSlug = profile.modelId.split('-MLC')[0].toLowerCase();
              if (urlLower.includes(modelSlug) || urlLower.includes(shortSlug)) {
                cachedSet.add(profile.profileId);
                const tracker = usageMap.get(profile.profileId);
                if (tracker) {
                  tracker.bytes += entryBytes;
                  tracker.entries += 1;
                  tracker.buckets.add(bucketName);
                }
              }
            }
          }
        } catch {
          // Ignore individual bucket read failure
        }
      }
    } catch {
      // Ignore CacheStorage inspection error
    }
  }

  if (runtimeStatus.activeProfileId) {
    cachedSet.add(runtimeStatus.activeProfileId);
  }

  const cachedModelUsages: CachedModelDiskUsage[] = LOCAL_MODEL_PROFILES.map((profile) => {
    const tracker = usageMap.get(profile.profileId);
    const isCached = cachedSet.has(profile.profileId);
    const bytes = tracker?.bytes ?? 0;
    return {
      profileId: profile.profileId,
      modelId: profile.modelId,
      displayName: profile.displayName,
      shortLabel: profile.shortLabel,
      isCached,
      isLoadedInGpu:
        runtimeStatus.executionState === 'LOCAL_WEBGPU_INFERENCE' &&
        runtimeStatus.activeProfileId === profile.profileId,
      cachedBytes: bytes,
      cachedMb: roundMb(bytes),
      estimatedDownloadMb: profile.downloadSizeMb,
      cacheEntryCount: tracker?.entries ?? 0,
      bucketNames: tracker ? Array.from(tracker.buckets) : [],
    };
  });

  const cachedProfileIds = Array.from(cachedSet);
  const totalModelCacheMb = roundMb(totalModelCacheBytes);

  runtimeStatus = {
    ...runtimeStatus,
    cachedProfileIds,
    cachedModelUsages,
    totalModelCacheBytes,
    totalModelCacheMb,
    estimatedUsageMb,
    availableStorageMb: availableStorageMb ?? runtimeStatus.availableStorageMb,
  };
  notifyLocalAiStatus();

  return {
    cachedProfileIds,
    cachedModelUsages,
    totalModelCacheBytes,
    totalModelCacheMb,
    estimatedUsageMb,
    availableStorageMb,
  };
}

export async function inspectLocalAiCapabilities(overrides?: {
  userAgent?: string;
  deviceMemoryGb?: number;
  availableStorageMb?: number | null;
  webGpuAdapterAvailable?: boolean;
}): Promise<LocalDeviceCapabilityReport> {
  const deviceMemoryGb =
    overrides?.deviceMemoryGb ??
    (typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? Number((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4)
      : 4);
  const platformClass = detectPlatformClass(overrides?.userAgent, deviceMemoryGb);
  const recommendedProfile = selectRecommendedModelProfile(platformClass, deviceMemoryGb);

  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as Record<string, unknown>) : {};
  const gpu = nav.gpu as { requestAdapter?: () => Promise<unknown> } | undefined;
  const webGpuApiPresent =
    overrides?.webGpuAdapterAvailable !== undefined
      ? overrides.webGpuAdapterAvailable
      : Boolean(gpu && typeof gpu.requestAdapter === 'function');
  let webGpuAdapterAvailable = overrides?.webGpuAdapterAvailable ?? false;

  if (overrides?.webGpuAdapterAvailable === undefined && webGpuApiPresent && gpu?.requestAdapter) {
    try {
      const adapter = await gpu.requestAdapter();
      webGpuAdapterAvailable = Boolean(adapter);
    } catch {
      webGpuAdapterAvailable = false;
    }
  }

  let availableStorageMb: number | null =
    overrides?.availableStorageMb !== undefined ? overrides.availableStorageMb : null;
  let estimatedUsageMb: number | null = null;
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') {
        estimatedUsageMb = Math.max(0, Math.round(est.usage / (1024 * 1024)));
      }
      if (
        availableStorageMb === null &&
        typeof est.quota === 'number' &&
        typeof est.usage === 'number'
      ) {
        availableStorageMb = Math.max(0, Math.floor((est.quota - est.usage) / (1024 * 1024)));
      }
    } catch {
      // Ignore estimate errors
    }
  }

  const withinStorageBudget =
    recommendedProfile.storageBudgetMb <= MAX_LOCAL_MODEL_STORAGE_BUDGET_MB &&
    (availableStorageMb === null || availableStorageMb >= recommendedProfile.storageBudgetMb);

  const nextLifecycle: LocalAiLifecyclePhase =
    runtimeStatus.executionState === 'LOCAL_WEBGPU_INFERENCE'
      ? runtimeStatus.isStreaming
        ? 'STREAMING'
        : 'READY'
      : runtimeStatus.isLoading
        ? runtimeStatus.lifecyclePhase
        : !webGpuAdapterAvailable
          ? 'UNSUPPORTED'
          : runtimeStatus.lastError
            ? 'ERROR'
            : 'STANDBY';

  runtimeStatus = {
    ...runtimeStatus,
    webGpuAvailable: webGpuAdapterAvailable,
    estimatedUsageMb,
    availableStorageMb,
    lifecyclePhase: nextLifecycle,
  };
  notifyLocalAiStatus();

  return {
    platformClass,
    webGpuApiPresent,
    webGpuAdapterAvailable,
    estimatedDeviceMemoryGb: deviceMemoryGb,
    availableStorageMb,
    estimatedUsageMb,
    recommendedProfile,
    withinStorageBudget,
  };
}

export function getLocalAiRuntimeStatus(): LocalAiRuntimeStatus {
  hydrateConsent();
  const preferredProfileId = getPreferredLocalModelProfileId();
  return {
    ...runtimeStatus,
    preferredProfileId,
    consentedProfileIds: Array.from(memoryConsentSet),
    cachedProfileIds: [...runtimeStatus.cachedProfileIds],
    cachedModelUsages: runtimeStatus.cachedModelUsages.map((u) => ({
      ...u,
      bucketNames: [...u.bucketNames],
    })),
  };
}

export function setLocalModelLoaderForTests(loader: LocalModelLoaderFn | null): void {
  customLoaderForTests = loader;
}

export async function resetLocalAiServiceForTests(): Promise<void> {
  if (activeModelHandle?.unload) {
    try {
      await activeModelHandle.unload();
    } catch {
      // Ignore cleanup errors
    }
  }
  activeModelHandle = null;
  customLoaderForTests = null;
  memoryConsentSet.clear();
  memoryOnboardingState = null;
  memoryPreferredProfileId = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CONSENT_STORAGE_KEY);
      localStorage.removeItem(LOCAL_AI_ONBOARDING_STORAGE_KEY);
      localStorage.removeItem(LOCAL_AI_PREFERRED_PROFILE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  runtimeStatus = createInitialRuntimeStatus();
  notifyLocalAiStatus();
}

export const DEFAULT_WEBLLM_INIT_TIMEOUT_MS = 180_000;
export const DEFAULT_WEBLLM_INFERENCE_TIMEOUT_MS = 45_000;

const statusListeners = new Set<(status: LocalAiRuntimeStatus) => void>();
const modalRequestListeners = new Set<
  (mode: LocalAiSetupModalMode, initialTab?: LocalAiSetupModalTab) => void
>();

function notifyLocalAiStatus(): void {
  const snapshot = getLocalAiRuntimeStatus();
  statusListeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeLocalAiStatus(
  listener: (status: LocalAiRuntimeStatus) => void
): () => void {
  statusListeners.add(listener);
  listener(getLocalAiRuntimeStatus());
  return () => {
    statusListeners.delete(listener);
  };
}

export function requestOpenLocalAiSetupModal(
  mode: LocalAiSetupModalMode = 'MANAGER',
  initialTab: LocalAiSetupModalTab = 'SETUP'
): void {
  modalRequestListeners.forEach((listener) => {
    try {
      listener(mode, initialTab);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeLocalAiModalRequests(
  listener: (mode: LocalAiSetupModalMode, initialTab?: LocalAiSetupModalTab) => void
): () => void {
  modalRequestListeners.add(listener);
  return () => {
    modalRequestListeners.delete(listener);
  };
}

async function unloadLocalWebGpuModelUnlocked(): Promise<void> {
  if (activeModelHandle?.unload) {
    try {
      await activeModelHandle.unload();
    } catch {
      // Ignore cleanup errors
    }
  }
  activeModelHandle = null;
  runtimeStatus = {
    ...runtimeStatus,
    executionState: 'DATABASE_ONLY',
    lifecyclePhase: runtimeStatus.webGpuAvailable === false ? 'UNSUPPORTED' : 'STANDBY',
    activeProfileId: null,
    activeModelId: null,
    isLoading: false,
    isStreaming: false,
    loadProgress: 0,
    progressPercent: 0,
    progressStageText: null,
  };
  notifyLocalAiStatus();
}

export function unloadLocalWebGpuModel(): Promise<void> {
  return runWithLifecycleLock(unloadLocalWebGpuModelUnlocked);
}

function deleteIndexedDbAsync(dbName: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(dbName);
      const timer = setTimeout(resolve, 1500);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      req.onsuccess = done;
      req.onerror = done;
      req.onblocked = done;
    } catch {
      resolve();
    }
  });
}

/**
 * Deletes actual WebLLM / CacheStorage model weights (not just terminating the worker),
 * unloads GPU memory if active, and refreshes browser storage metrics.
 */
export function purgeLocalModelCache(
  profileId?: string
): Promise<LocalCachePurgeResult> {
  return runWithLifecycleLock(() => purgeLocalModelCacheUnlocked(profileId));
}

async function purgeLocalModelCacheUnlocked(
  profileId?: string
): Promise<LocalCachePurgeResult> {
  const targetProfiles = profileId
    ? LOCAL_MODEL_PROFILES.filter((p) => p.profileId === profileId)
    : [...LOCAL_MODEL_PROFILES];

  if (targetProfiles.length === 0) {
    return {
      ok: false,
      clearedProfiles: [],
      deletedCacheBuckets: 0,
      freedBytes: 0,
      freedMb: 0,
      error: `Unknown local model profile: ${profileId}`,
    };
  }

  // Measure pre-purge cached bytes so we can report accurate reclaimed space
  const beforeInspection = await inspectCachedLocalModels();
  const beforeBytes = profileId
    ? beforeInspection.cachedModelUsages.find((u) => u.profileId === profileId)?.cachedBytes ?? 0
    : beforeInspection.totalModelCacheBytes;

  // Unload active worker if its model is being purged
  if (
    runtimeStatus.activeProfileId &&
    targetProfiles.some((p) => p.profileId === runtimeStatus.activeProfileId)
  ) {
    await unloadLocalWebGpuModelUnlocked();
  }

  let deletedCacheBuckets = 0;
  const clearedProfileIds = targetProfiles.map((p) => p.profileId);

  try {
    // 1. Reclaim WebLLM / MLC IndexedDB stores directly on main thread without importing heavy @mlc-ai/web-llm
    if (
      !profileId &&
      typeof indexedDB !== 'undefined' &&
      typeof (indexedDB as unknown as { databases?: () => Promise<Array<{ name?: string }>> }).databases ===
        'function'
    ) {
      try {
        const dbs = await (
          indexedDB as unknown as { databases: () => Promise<Array<{ name?: string }>> }
        ).databases();
        for (const dbInfo of dbs) {
          if (dbInfo.name && /webllm|mlc/i.test(dbInfo.name)) {
            await deleteIndexedDbAsync(dbInfo.name);
          }
        }
      } catch {
        // Ignore browsers without indexedDB.databases() support
      }
    }

    // 2. Sweep matching CacheStorage entries directly so disk space is actually reclaimed
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      const bucketNames = await caches.keys();
      for (const bucketName of bucketNames) {
        if (!/webllm|mlc/i.test(bucketName)) continue;

        if (!profileId) {
          const deleted = await caches.delete(bucketName);
          if (deleted) deletedCacheBuckets += 1;
          continue;
        }

        try {
          const cache = await caches.open(bucketName);
          const keys = await cache.keys();
          let deletedAnyInBucket = false;
          for (const req of keys) {
            const urlLower = req.url.toLowerCase();
            const matchesTarget = targetProfiles.some((p) => {
              const full = p.modelId.toLowerCase();
              const slug = p.modelId.split('-MLC')[0].toLowerCase();
              return urlLower.includes(full) || urlLower.includes(slug);
            });
            if (matchesTarget) {
              const removed = await cache.delete(req);
              if (removed) deletedAnyInBucket = true;
            }
          }
          const remaining = await cache.keys();
          if (remaining.length === 0) {
            await caches.delete(bucketName);
            deletedCacheBuckets += 1;
          } else if (deletedAnyInBucket) {
            deletedCacheBuckets += 1;
          }
        } catch {
          // Ignore individual bucket delete errors
        }
      }
    }

    // Remove cleared profiles from cachedProfileIds & refresh estimate
    const remainingCached = runtimeStatus.cachedProfileIds.filter(
      (id) => !clearedProfileIds.includes(id)
    );
    runtimeStatus = {
      ...runtimeStatus,
      cachedProfileIds: remainingCached,
      lastError: null,
    };
    notifyLocalAiStatus();
    const afterInspection = await inspectCachedLocalModels();
    const afterBytes = profileId
      ? afterInspection.cachedModelUsages.find((u) => u.profileId === profileId)?.cachedBytes ?? 0
      : afterInspection.totalModelCacheBytes;
    const freedBytes = Math.max(0, beforeBytes - afterBytes);

    return {
      ok: true,
      clearedProfiles: clearedProfileIds,
      deletedCacheBuckets,
      freedBytes,
      freedMb: roundMb(freedBytes),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      clearedProfiles: [],
      deletedCacheBuckets,
      freedBytes: 0,
      freedMb: 0,
      error: message,
    };
  }
}

/**
 * Loads a quantized local model after verifying:
 * 1) Explicit user consent for the model download size
 * 2) Storage budget compliance
 * 3) Real worker initialization + inference self-test (with timeout & crash recovery)
 * On ANY failure, drops gracefully to DATABASE_ONLY without throwing an unhandled crash.
 */
export function loadLocalWebGpuModel(
  profileId: string,
  options?: {
    availableStorageMb?: number | null;
    initTimeoutMs?: number;
    inferenceTimeoutMs?: number;
  }
): Promise<{
  ok: boolean;
  executionState: LocalAiExecutionState;
  error?: string;
  requiresConsent?: boolean;
  downloadSizeMb?: number;
}> {
  return runWithLifecycleLock(() => loadLocalWebGpuModelUnlocked(profileId, options));
}

async function loadLocalWebGpuModelUnlocked(
  profileId: string,
  options?: {
    availableStorageMb?: number | null;
    initTimeoutMs?: number;
    inferenceTimeoutMs?: number;
  }
): Promise<{
  ok: boolean;
  executionState: LocalAiExecutionState;
  error?: string;
  requiresConsent?: boolean;
  downloadSizeMb?: number;
}> {
  const profile = LOCAL_MODEL_PROFILES.find((p) => p.profileId === profileId);
  if (!profile) {
    return {
      ok: false,
      executionState: 'DATABASE_ONLY',
      error: `Unknown local model profile: ${profileId}`,
    };
  }

  if (!hasModelDownloadConsent(profile.profileId)) {
    return {
      ok: false,
      executionState: 'DATABASE_ONLY',
      requiresConsent: true,
      downloadSizeMb: profile.downloadSizeMb,
      error: `Explicit user consent is required before downloading ${profile.displayName} (~${profile.downloadSizeMb} MB).`,
    };
  }

  if (
    profile.storageBudgetMb > MAX_LOCAL_MODEL_STORAGE_BUDGET_MB ||
    (typeof options?.availableStorageMb === 'number' &&
      options.availableStorageMb < profile.storageBudgetMb)
  ) {
    runtimeStatus = {
      ...runtimeStatus,
      executionState: 'DATABASE_ONLY',
      lifecyclePhase: 'ERROR',
      lastError: `Insufficient storage for ${profile.displayName} (requires ${profile.storageBudgetMb} MB within ${MAX_LOCAL_MODEL_STORAGE_BUDGET_MB} MB budget).`,
      lastTestedAt: new Date().toISOString(),
    };
    notifyLocalAiStatus();
    return {
      ok: false,
      executionState: 'DATABASE_ONLY',
      error: runtimeStatus.lastError || undefined,
    };
  }

  // Persist selected model preference right as the technician commits to loading it
  setPreferredLocalModelProfileId(profile.profileId);

  // Cleanly unload any previously loaded worker before starting a new one
  if (activeModelHandle?.unload) {
    await unloadLocalWebGpuModelUnlocked();
  }

  const initTimeoutMs = options?.initTimeoutMs ?? DEFAULT_WEBLLM_INIT_TIMEOUT_MS;
  const inferenceTimeoutMs = options?.inferenceTimeoutMs ?? DEFAULT_WEBLLM_INFERENCE_TIMEOUT_MS;

  runtimeStatus = {
    ...runtimeStatus,
    lifecyclePhase: 'LOADING',
    isLoading: true,
    isStreaming: false,
    loadProgress: 0.05,
    progressPercent: 5,
    progressStageText: `Initializing ${profile.shortLabel}...`,
    lastError: null,
  };
  notifyLocalAiStatus();

  let workerRef: Worker | null = null;

  try {
    if (customLoaderForTests) {
      const handle = await customLoaderForTests(profile);
      activeModelHandle = { profile, ...handle };
      const cachedSet = new Set([...runtimeStatus.cachedProfileIds, profile.profileId]);
      runtimeStatus = {
        ...runtimeStatus,
        executionState: 'LOCAL_WEBGPU_INFERENCE',
        lifecyclePhase: 'READY',
        activeProfileId: profile.profileId,
        activeModelId: profile.modelId,
        preferredProfileId: profile.profileId,
        isLoading: false,
        isStreaming: false,
        loadProgress: 1,
        progressPercent: 100,
        progressStageText: `${profile.shortLabel} ready`,
        cachedProfileIds: Array.from(cachedSet),
        webGpuAvailable: true,
        lastError: null,
        lastTestedAt: new Date().toISOString(),
      };
      notifyLocalAiStatus();
      return { ok: true, executionState: 'LOCAL_WEBGPU_INFERENCE' };
    }

    if (typeof Worker === 'undefined') {
      throw new Error(
        'Web Worker / WebGPU runtime unavailable in this environment; continuing in Database-Only mode.'
      );
    }

    const worker = new Worker(new URL('../../workers/webLlmWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef = worker;

    const terminateOnCrash = (reason: string) => {
      try {
        worker.terminate();
      } catch {
        // Ignore terminate error
      }
      if (activeModelHandle?.profile.profileId === profile.profileId) {
        activeModelHandle = null;
        runtimeStatus = {
          ...runtimeStatus,
          executionState: 'DATABASE_ONLY',
          lifecyclePhase: 'ERROR',
          activeProfileId: null,
          activeModelId: null,
          isLoading: false,
          isStreaming: false,
          loadProgress: 0,
          progressPercent: 0,
          progressStageText: null,
          lastError: reason,
          lastTestedAt: new Date().toISOString(),
        };
        notifyLocalAiStatus();
      }
    };

    await new Promise<void>((resolve, reject) => {
      const reqId = `init-${Date.now()}`;
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`WebLLM worker initialization timed out after ${initTimeoutMs}ms.`));
      }, initTimeoutMs);

      const onMessage = (ev: MessageEvent) => {
        const msg = ev.data;
        if (!msg || msg.requestId !== reqId) return;
        if (msg.type === 'PROGRESS') {
          const pct =
            typeof msg.progressPercent === 'number'
              ? normalizeLoadProgressPercent(msg.progressPercent)
              : normalizeLoadProgressPercent(Number(msg.progress || 0));
          const stageText = String(msg.statusText || `Loading ${profile.shortLabel}...`);
          const isWarming = pct >= 90 || /shader|self-test|compil|finish/i.test(stageText);
          runtimeStatus = {
            ...runtimeStatus,
            lifecyclePhase: isWarming ? 'WARMING' : 'LOADING',
            loadProgress: pct / 100,
            progressPercent: pct,
            progressStageText: stageText,
          };
          notifyLocalAiStatus();
        } else if (msg.type === 'READY') {
          cleanup();
          resolve();
        } else if (msg.type === 'ERROR') {
          cleanup();
          reject(new Error(msg.error || 'WebLLM worker failed to initialize.'));
        }
      };

      const onError = (ev: ErrorEvent) => {
        cleanup();
        reject(new Error(ev.message || 'WebLLM worker crashed during initialization.'));
      };

      const onMessageError = () => {
        cleanup();
        reject(new Error('WebLLM worker message deserialization error.'));
      };

      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        worker.removeEventListener('messageerror', onMessageError);
      };

      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      worker.postMessage({ type: 'INIT_MODEL', requestId: reqId, modelId: profile.modelId });
    });

    worker.addEventListener('error', (ev: ErrorEvent) => {
      terminateOnCrash(
        ev.message || 'WebLLM worker runtime crashed; fell back to Database-Only mode.'
      );
    });

    let currentStreamReqId: string | null = null;
    const defaultSystemPrompt =
      'You are an automotive electronics bench assistant. Explain ONLY the provided database evidence verbatim; never invent pinouts, voltages, resistances, or frequencies.';

    activeModelHandle = {
      profile,
      explain: async (prompt: string) =>
        new Promise<string>((resolve, reject) => {
          const reqId = `gen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const timer = setTimeout(() => {
            cleanup();
            terminateOnCrash(`Local WebLLM inference timed out after ${inferenceTimeoutMs}ms.`);
            reject(new Error(`Local WebLLM inference timed out after ${inferenceTimeoutMs}ms.`));
          }, inferenceTimeoutMs);

          const onMessage = (ev: MessageEvent) => {
            const msg = ev.data;
            if (!msg || msg.requestId !== reqId) return;
            if (msg.type === 'RESULT') {
              cleanup();
              resolve(String(msg.text || ''));
            } else if (msg.type === 'ERROR') {
              cleanup();
              reject(new Error(msg.error || 'Local WebLLM inference error.'));
            }
          };

          const onError = (ev: ErrorEvent) => {
            cleanup();
            reject(new Error(ev.message || 'WebLLM worker error during inference.'));
          };

          const cleanup = () => {
            clearTimeout(timer);
            worker.removeEventListener('message', onMessage);
            worker.removeEventListener('error', onError);
          };

          worker.addEventListener('message', onMessage);
          worker.addEventListener('error', onError);
          worker.postMessage({
            type: 'GENERATE',
            requestId: reqId,
            systemPrompt: defaultSystemPrompt,
            userPrompt: prompt,
          });
        }),
      explainStream: async (streamParams: LocalModelStreamParams) =>
        new Promise<LocalModelStreamResult>((resolve) => {
          const reqId = `stream-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          currentStreamReqId = reqId;
          let latestText = '';
          let settled = false;

          const finish = (result: LocalModelStreamResult) => {
            if (settled) return;
            settled = true;
            if (currentStreamReqId === reqId) {
              currentStreamReqId = null;
            }
            cleanup();
            resolve(result);
          };

          const timer = setTimeout(() => {
            worker.postMessage({
              type: 'ABORT_GENERATION',
              requestId: `abort-${Date.now()}`,
              targetRequestId: reqId,
            });
            finish({
              ok: false,
              text: latestText,
              error: `Local WebLLM streaming timed out after ${inferenceTimeoutMs}ms.`,
            });
          }, inferenceTimeoutMs);

          const onAbortSignal = () => {
            worker.postMessage({
              type: 'ABORT_GENERATION',
              requestId: `abort-${Date.now()}`,
              targetRequestId: reqId,
            });
          };

          const onMessage = (ev: MessageEvent) => {
            const msg = ev.data;
            if (!msg || msg.requestId !== reqId) return;
            if (msg.type === 'STREAM_CHUNK') {
              const delta = String(msg.delta || '');
              latestText = String(msg.text || latestText + delta);
              streamParams.onChunk?.(delta, latestText);
            } else if (msg.type === 'STREAM_DONE') {
              const finalText = String(msg.text || latestText).trim();
              finish({ ok: true, text: finalText });
            } else if (msg.type === 'STREAM_ABORTED') {
              finish({ ok: false, text: String(msg.text || latestText).trim(), aborted: true });
            } else if (msg.type === 'ERROR') {
              finish({
                ok: false,
                text: latestText,
                error: String(msg.error || 'Local WebLLM streaming error.'),
              });
            }
          };

          const onError = (ev: ErrorEvent) => {
            finish({
              ok: false,
              text: latestText,
              error: ev.message || 'WebLLM worker error during streaming.',
            });
          };

          const cleanup = () => {
            clearTimeout(timer);
            worker.removeEventListener('message', onMessage);
            worker.removeEventListener('error', onError);
            streamParams.signal?.removeEventListener('abort', onAbortSignal);
          };

          if (streamParams.signal?.aborted) {
            finish({ ok: false, text: '', aborted: true });
            return;
          }

          streamParams.signal?.addEventListener('abort', onAbortSignal, { once: true });
          worker.addEventListener('message', onMessage);
          worker.addEventListener('error', onError);
          worker.postMessage({
            type: 'GENERATE_STREAM',
            requestId: reqId,
            systemPrompt: streamParams.systemPrompt || defaultSystemPrompt,
            userPrompt: streamParams.prompt,
            maxTokens: streamParams.maxTokens ?? 320,
            chunkSize: streamParams.chunkSize ?? profile.streamChunkSize,
          });
        }),
      abortGeneration: () => {
        if (currentStreamReqId) {
          worker.postMessage({
            type: 'ABORT_GENERATION',
            requestId: `abort-${Date.now()}`,
            targetRequestId: currentStreamReqId,
          });
        }
      },
      unload: async () => {
        const reqId = `unload-${Date.now()}`;
        try {
          await new Promise<void>((resolve) => {
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              worker.removeEventListener('message', onMsg);
              worker.removeEventListener('error', done);
              resolve();
            };
            const onMsg = (ev: MessageEvent) => {
              const msg = ev.data;
              if (msg && msg.requestId === reqId && (msg.type === 'UNLOADED' || msg.type === 'ERROR')) {
                done();
              }
            };
            const timer = setTimeout(done, 1500);
            worker.addEventListener('message', onMsg);
            worker.addEventListener('error', done);
            worker.postMessage({ type: 'UNLOAD', requestId: reqId });
          });
        } catch {
          // Ignore unload handshake failure prior to terminate
        } finally {
          worker.terminate();
        }
      },
    };

    const cachedSet = new Set([...runtimeStatus.cachedProfileIds, profile.profileId]);
    runtimeStatus = {
      ...runtimeStatus,
      executionState: 'LOCAL_WEBGPU_INFERENCE',
      lifecyclePhase: 'READY',
      activeProfileId: profile.profileId,
      activeModelId: profile.modelId,
      preferredProfileId: profile.profileId,
      isLoading: false,
      isStreaming: false,
      loadProgress: 1,
      progressPercent: 100,
      progressStageText: `${profile.shortLabel} ready`,
      cachedProfileIds: Array.from(cachedSet),
      webGpuAvailable: true,
      lastError: null,
      lastTestedAt: new Date().toISOString(),
    };
    notifyLocalAiStatus();
    void inspectCachedLocalModels();

    return { ok: true, executionState: 'LOCAL_WEBGPU_INFERENCE' };
  } catch (err: unknown) {
    if (workerRef) {
      try {
        workerRef.terminate();
      } catch {
        // Ignore terminate error
      }
    }
    activeModelHandle = null;
    const message = err instanceof Error ? err.message : String(err);
    const isUnsupported = /webgpu|navigator\.gpu|unavailable/i.test(message);
    runtimeStatus = {
      ...runtimeStatus,
      executionState: 'DATABASE_ONLY',
      lifecyclePhase: isUnsupported ? 'UNSUPPORTED' : 'ERROR',
      activeProfileId: null,
      activeModelId: null,
      isLoading: false,
      isStreaming: false,
      loadProgress: 0,
      progressPercent: 0,
      progressStageText: null,
      webGpuAvailable: isUnsupported ? false : runtimeStatus.webGpuAvailable,
      lastError: message,
      lastTestedAt: new Date().toISOString(),
    };
    notifyLocalAiStatus();
    return {
      ok: false,
      executionState: 'DATABASE_ONLY',
      error: message,
    };
  }
}

export function getActiveLocalExplainer(): ((prompt: string) => Promise<string>) | null {
  return activeModelHandle ? activeModelHandle.explain : null;
}

export function abortActiveLocalGeneration(): void {
  activeModelHandle?.abortGeneration?.();
}

/**
 * Streams a grounded explanation from the active Local WebLLM worker with device-calibrated
 * chunking and clean abort recovery. Falls back cleanly if only non-streaming explain() is provided.
 */
export async function streamActiveLocalExplanation(
  params: LocalModelStreamParams
): Promise<LocalModelStreamResult> {
  if (!activeModelHandle) {
    return { ok: false, text: '', error: 'No local WebGPU model is loaded.' };
  }

  const handle = activeModelHandle;
  const deviceChunkSize =
    params.chunkSize ??
    handle.profile.streamChunkSize ??
    getRecommendedStreamChunkSize(detectPlatformClass(), 4);

  runtimeStatus = {
    ...runtimeStatus,
    lifecyclePhase: 'STREAMING',
    isStreaming: true,
  };
  notifyLocalAiStatus();

  let hadStreamError = false;
  try {
    if (handle.explainStream) {
      const result = await handle.explainStream({
        ...params,
        chunkSize: deviceChunkSize,
      });
      if (!result.ok && !result.aborted && result.error) {
        hadStreamError = true;
        runtimeStatus = {
          ...runtimeStatus,
          lifecyclePhase: 'ERROR',
          lastError: result.error,
          isStreaming: false,
        };
      }
      return result;
    }

    // Fallback path for test harnesses or handles exposing explain() only: chunk words deterministically
    if (params.signal?.aborted) {
      return { ok: false, text: '', aborted: true };
    }
    const fullText = (await handle.explain(params.prompt)).trim();
    if (!fullText) {
      hadStreamError = true;
      const errMsg = 'Local model returned empty text.';
      runtimeStatus = {
        ...runtimeStatus,
        lifecyclePhase: 'ERROR',
        lastError: errMsg,
        isStreaming: false,
      };
      return { ok: false, text: '', error: errMsg };
    }
    const tokens = fullText.split(/(\s+)/);
    let accumulated = '';
    for (let i = 0; i < tokens.length; i += deviceChunkSize) {
      if (params.signal?.aborted) {
        return { ok: false, text: accumulated.trim(), aborted: true };
      }
      const delta = tokens.slice(i, i + deviceChunkSize).join('');
      accumulated += delta;
      params.onChunk?.(delta, accumulated);
    }
    return { ok: true, text: accumulated.trim() };
  } catch (err: unknown) {
    hadStreamError = true;
    const message = err instanceof Error ? err.message : String(err);
    runtimeStatus = {
      ...runtimeStatus,
      lifecyclePhase: 'ERROR',
      lastError: message,
      isStreaming: false,
    };
    return {
      ok: false,
      text: '',
      error: message,
    };
  } finally {
    runtimeStatus = {
      ...runtimeStatus,
      lifecyclePhase: hadStreamError
        ? 'ERROR'
        : runtimeStatus.executionState === 'LOCAL_WEBGPU_INFERENCE'
          ? 'READY'
          : 'STANDBY',
      isStreaming: false,
    };
    notifyLocalAiStatus();
  }
}
