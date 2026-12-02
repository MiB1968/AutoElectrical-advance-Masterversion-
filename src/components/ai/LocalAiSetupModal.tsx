/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Download,
  HardDrive,
  RefreshCw,
  X,
} from 'lucide-react';
import type { BilingualLang } from '../../types/aiAssistant';
import { persistBilingualLang } from '../../utils/bilingualStorage';
import {
  LocalAiCacheManagerTab,
  formatBytesCompact,
} from './LocalAiCacheManagerTab';
import {
  LOCAL_MODEL_PROFILES,
  MAX_LOCAL_MODEL_STORAGE_BUDGET_MB,
  getLocalAiRuntimeStatus,
  getLocalModelProfileById,
  getPreferredLocalModelProfileId,
  grantModelDownloadConsent,
  inspectCachedLocalModels,
  inspectLocalAiCapabilities,
  loadLocalWebGpuModel,
  markLocalAiOnboardingCompleted,
  purgeLocalModelCache,
  resetLocalAiOnboardingState,
  setPreferredLocalModelProfileId,
  subscribeLocalAiStatus,
  unloadLocalWebGpuModel,
  type LocalAiRuntimeStatus,
  type LocalAiSetupModalMode,
  type LocalAiSetupModalTab,
  type LocalDeviceCapabilityReport,
} from '../../services/ai/localWebLlmService';
import {
  createEmptyOfflineVoiceCacheStats,
  inspectOfflineVoiceCacheUsage,
  purgeOfflineVoiceCache,
  type OfflineVoiceCacheDiskStats,
  type VoiceCacheCategory,
} from '../../services/offlineVoiceService';

export interface LocalAiSetupModalProps {
  isOpen: boolean;
  mode: LocalAiSetupModalMode;
  initialTab?: LocalAiSetupModalTab;
  lang: BilingualLang;
  onChangeLang: (lang: BilingualLang) => void;
  onClose: () => void;
}

const COPY = {
  EN: {
    onboardingTitle: 'First-Time Offline Local AI Setup',
    managerTitle: 'Local AI Engine & Model Cache Manager',
    subtitle:
      'Run quantized models directly on your device WebGPU so diagnostics stay fluent even without internet.',
    tabSetup: 'Setup Guide',
    tabCache: 'Model Cache Manager',
    hardwareAudit: 'Device Readiness Audit',
    webGpuLabel: 'WebGPU Engine',
    webGpuReady: '● Available',
    webGpuMissing: '✕ Unavailable',
    webGpuChecking: 'Checking...',
    deviceTierLabel: 'Detected Hardware',
    storageLabel: 'Browser Storage',
    storageUnknown: 'Estimate unavailable',
    guideTitle: 'Bilingual Setup Guide & RAM Requirements',
    guideIntro:
      'Each offline model uses 4-bit quantization (q4f16_1) so it loads inside your browser GPU without freezing your bench simulator. Pick the tier that matches your device RAM:',
    guideTiers: [
      {
        ram: '2–4 GB RAM',
        device: 'Android / Compact Mobile',
        model: 'SmolLM2 360M (~240 MB)',
        summary: 'Fastest startup and smallest memory footprint for phones and entry-level laptops.',
      },
      {
        ram: '4–8 GB RAM',
        device: 'Laptop / Tablet',
        model: 'Qwen 2.5 1.5B (~950 MB)',
        summary: 'Balanced technical detail and steady response speed for unified-memory laptops.',
      },
      {
        ram: '8 GB+ RAM',
        device: 'Desktop Workstation',
        model: 'Llama 3.2 3B (~1,850 MB)',
        summary: 'Highest diagnostic clarity for desktop browsers with dedicated WebGPU memory.',
      },
    ],
    autoMatchPrefix: 'Device Match',
    autoDownloadBtn: 'Download Recommended Model',
    autoActiveBtn: 'Recommended Model Active',
    autoWebGpuLockedHint: 'Enable WebGPU in a supported browser to start this download.',
    modelSectionTitle: 'Or Choose a Specific Offline Model',
    modelSectionHint:
      'Auto-recommended for your device RAM. Downloads once and caches in your browser for offline reuse.',
    recommendedTag: 'Recommended',
    activeTag: 'Loaded in GPU',
    cachedTag: 'Cached Offline',
    webGpuGuideTitle: 'WebGPU Not Detected — Instant Offline DB Still Works',
    webGpuGuideBody:
      'Your browser does not currently expose a WebGPU adapter. AutoElectric Lab Pro’s 2,080+ record deterministic Offline Knowledge DB and safety engine remain 100% active right now.',
    webGpuGuideSteps: [
      'Desktop: Use Google Chrome 113+, Microsoft Edge 113+, or Brave with Hardware Acceleration enabled.',
      'Android: Use Chrome for Android on an Adreno/Mali/Xclipse GPU device with WebGPU enabled.',
      'After switching browsers, click Re-check Hardware below to unlock local WebLLM downloads.',
    ],
    recheckBtn: 'Re-check Hardware',
    downloadBtn: 'Download & Enable Local AI',
    switchLoadBtn: 'Load Selected Model',
    alreadyActiveBtn: 'Model Active · Done',
    backToSetupBtn: 'Back to Setup Guide',
    skipBtn: 'Use Instant Offline DB Only',
    minimizeBtn: 'Minimize While Downloading',
    closeBtn: 'Close',
    purgingNotice: 'Clearing cached model shards from browser Cache API...',
    purgeDonePrefix: 'Cache cleared.',
    resetGuideDone: 'First-time setup prompt will appear on next AI Drawer open.',
    consentNote:
      'Downloads stay inside your browser Cache Storage (max 2,500 MB budget) and run strictly off the main UI thread.',
  },
  TL: {
    onboardingTitle: 'Unang Setup ng Offline Local AI',
    managerTitle: 'Local AI Engine at Model Cache Manager',
    subtitle:
      'Patakbuhin ang quantized AI model nang direkta sa WebGPU ng iyong device para tuloy-tuloy ang diagnostics kahit walang internet.',
    tabSetup: 'Gabay sa Setup',
    tabCache: 'Model Cache Manager',
    hardwareAudit: 'Pagsusuri ng Device Readiness',
    webGpuLabel: 'WebGPU Engine',
    webGpuReady: '● Handa (Available)',
    webGpuMissing: '✕ Walang WebGPU',
    webGpuChecking: 'Sinusuri...',
    deviceTierLabel: 'Natukoy na Hardware',
    storageLabel: 'Storage ng Browser',
    storageUnknown: 'Walang estimate',
    guideTitle: 'Gabay sa Setup at Kinakailangang RAM',
    guideIntro:
      'Gumagamit ang bawat offline model ng 4-bit quantization (q4f16_1) para hindi bumagal o mag-crash ang iyong bench simulator. Piliin ang tier na akma sa RAM ng device mo:',
    guideTiers: [
      {
        ram: '2–4 GB RAM',
        device: 'Android / Compact Mobile',
        model: 'SmolLM2 360M (~240 MB)',
        summary: 'Pinakamabilis mag-load at pinakamagaan sa memory para sa cellphone at lumang laptop.',
      },
      {
        ram: '4–8 GB RAM',
        device: 'Laptop / Tablet',
        model: 'Qwen 2.5 1.5B (~950 MB)',
        summary: 'Balanseng teknikal na paliwanag at bilis para sa karaniwang laptop at tablet.',
      },
      {
        ram: '8 GB+ RAM',
        device: 'Desktop Workstation',
        model: 'Llama 3.2 3B (~1,850 MB)',
        summary: 'Pinakamalinaw na gabay sa pag-aayos para sa desktop na may malakas na WebGPU.',
      },
    ],
    autoMatchPrefix: 'Akma sa Device Mo',
    autoDownloadBtn: 'I-download ang Rekomendado',
    autoActiveBtn: 'Aktibo na ang Rekomendadong Model',
    autoWebGpuLockedHint: 'Magbukas sa browser na may WebGPU para simulan ang download.',
    modelSectionTitle: 'O Pumili ng Ibang Offline Model',
    modelSectionHint:
      'Awtomatikong inirerekomenda ayon sa RAM ng device mo. Isang beses lang ida-download at ise-save sa browser cache.',
    recommendedTag: 'Rekomendado',
    activeTag: 'Aktibo sa GPU',
    cachedTag: 'Naka-Cache Offline',
    webGpuGuideTitle: 'Walang WebGPU — Aktibo Pa Rin ang Instant Offline DB',
    webGpuGuideBody:
      'Walang WebGPU adapter na natukoy sa browser na ito. Tuloy-tuloy pa ring gumagana ang 2,080+ verified records ng Offline Knowledge DB at safety engine kahit walang local model.',
    webGpuGuideSteps: [
      'Desktop: Gumamit ng Google Chrome 113+, Microsoft Edge 113+, o Brave na naka-ON ang Hardware Acceleration.',
      'Android: Gumamit ng Chrome for Android sa device na may suportadong GPU at WebGPU.',
      'Pagkatapos magpalit ng browser, pindutin ang Suriin Ulit sa ibaba.',
    ],
    recheckBtn: 'Suriin Ulit ang Hardware',
    downloadBtn: 'I-download at I-enable ang Local AI',
    switchLoadBtn: 'I-load ang Napiling Model',
    alreadyActiveBtn: 'Aktibo na · Tapos',
    backToSetupBtn: 'Bumalik sa Gabay sa Setup',
    skipBtn: 'Gamitin Muna ang Offline DB Lang',
    minimizeBtn: 'I-minimize Habang Nagda-download',
    closeBtn: 'Isara',
    purgingNotice: 'Binubura ang cached model files sa browser Cache API...',
    purgeDonePrefix: 'Malinis na ang cache.',
    resetGuideDone: 'Lalabas muli ang first-time setup sa susunod na bukas ng AI Drawer.',
    consentNote:
      'Ang download ay naka-save lang sa browser Cache Storage (hanggang 2,500 MB budget) at tumatakbo sa hiwalay na Web Worker.',
  },
} as const;

function formatPlatformLabel(
  platformClass: LocalDeviceCapabilityReport['platformClass'],
  ramGb: number
): string {
  if (platformClass === 'ANDROID_MOBILE') {
    return `Android / Mobile · ~${ramGb} GB RAM`;
  }
  if (platformClass === 'DESKTOP_WORKSTATION') {
    return `Desktop Workstation · ~${ramGb} GB RAM`;
  }
  return `Laptop / Tablet · ~${ramGb} GB RAM`;
}

export const LocalAiSetupModal: React.FC<LocalAiSetupModalProps> = ({
  isOpen,
  mode,
  initialTab = 'SETUP',
  lang,
  onChangeLang,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<LocalAiSetupModalTab>(initialTab);
  const [status, setStatus] = useState<LocalAiRuntimeStatus>(() => getLocalAiRuntimeStatus());
  const [voiceCacheStats, setVoiceCacheStats] = useState<OfflineVoiceCacheDiskStats>(() =>
    createEmptyOfflineVoiceCacheStats()
  );
  const [capability, setCapability] = useState<LocalDeviceCapabilityReport | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    () => getPreferredLocalModelProfileId() || LOCAL_MODEL_PROFILES[1].profileId
  );
  const [isPurging, setIsPurging] = useState(false);
  const [purgingProfileId, setPurgingProfileId] = useState<string | null>(null);
  const [purgingVoiceTarget, setPurgingVoiceTarget] = useState<VoiceCacheCategory | 'ALL' | null>(
    null
  );
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const t = COPY[lang];

  const runHardwareAudit = useCallback(async () => {
    setIsAuditing(true);
    try {
      const [cap, , voiceStats] = await Promise.all([
        inspectLocalAiCapabilities(),
        inspectCachedLocalModels(),
        inspectOfflineVoiceCacheUsage(),
      ]);
      setCapability(cap);
      setVoiceCacheStats(voiceStats);
      const savedPref = getPreferredLocalModelProfileId();
      setSelectedProfileId(savedPref || cap.recommendedProfile.profileId);
    } finally {
      setIsAuditing(false);
    }
  }, []);

  useEffect(() => {
    return subscribeLocalAiStatus(setStatus);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setActionNotice(null);
      setPurgingProfileId(null);
      setPurgingVoiceTarget(null);
      return;
    }
    setActiveTab(initialTab);
    void runHardwareAudit();
  }, [isOpen, initialTab, runHardwareAudit]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (mode === 'ONBOARDING') {
          markLocalAiOnboardingCompleted('SKIPPED');
        }
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, mode, onClose]);

  const handleToggleLang = (next: BilingualLang) => {
    persistBilingualLang(next);
    onChangeLang(next);
  };

  const handleSelectProfile = (profileId: string) => {
    setSelectedProfileId(profileId);
    setPreferredLocalModelProfileId(profileId);
    setActionNotice(null);
  };

  const triggerDownloadForProfile = async (profileId: string) => {
    setActionNotice(null);
    const target = getLocalModelProfileById(profileId) || LOCAL_MODEL_PROFILES[0];
    setSelectedProfileId(target.profileId);
    setPreferredLocalModelProfileId(target.profileId);
    grantModelDownloadConsent(target.profileId);

    const res = await loadLocalWebGpuModel(target.profileId, {
      availableStorageMb: capability?.availableStorageMb ?? undefined,
    });

    if (res.ok) {
      markLocalAiOnboardingCompleted('COMPLETED');
      setActionNotice(
        lang === 'TL'
          ? `Handa na ang ${target.shortLabel} para sa offline streaming diagnostics.`
          : `${target.shortLabel} is loaded and ready for offline streaming diagnostics.`
      );
    } else if (res.error) {
      setActionNotice(res.error);
    }
  };

  const handleSkipOnboarding = () => {
    markLocalAiOnboardingCompleted('SKIPPED');
    onClose();
  };

  const handleUnloadGpu = async () => {
    setActionNotice(null);
    await unloadLocalWebGpuModel();
    await inspectCachedLocalModels();
    setActionNotice(
      lang === 'TL'
        ? 'Na-unload na ang modelo mula sa GPU memory. Nananatiling naka-cache ang files sa browser.'
        : 'Model unloaded from GPU memory. Cached files remain available for fast reload.'
    );
  };

  const handlePurgeModel = async (profileId: string) => {
    const profile = getLocalModelProfileById(profileId);
    setIsPurging(true);
    setPurgingProfileId(profileId);
    setActionNotice(t.purgingNotice);
    try {
      const result = await purgeLocalModelCache(profileId);
      await runHardwareAudit();
      if (result.ok) {
        const freedLabel = result.freedMb > 0 ? `${result.freedMb.toFixed(1)} MB` : '0.0 MB';
        setActionNotice(
          lang === 'TL'
            ? `Nabura na ang ${profile?.shortLabel || profileId} mula sa Cache API (${freedLabel} ang nalinis).`
            : `Purged ${profile?.shortLabel || profileId} from browser Cache API (${freedLabel} reclaimed).`
        );
      } else {
        setActionNotice(result.error || 'Unable to purge model cache.');
      }
    } finally {
      setIsPurging(false);
      setPurgingProfileId(null);
    }
  };

  const handlePurgeAllModels = async () => {
    setIsPurging(true);
    setPurgingProfileId(null);
    setActionNotice(t.purgingNotice);
    try {
      const result = await purgeLocalModelCache();
      await runHardwareAudit();
      if (result.ok) {
        const freedLabel = result.freedMb > 0 ? `${result.freedMb.toFixed(1)} MB` : '0.0 MB';
        setActionNotice(
          lang === 'TL'
            ? `${t.purgeDonePrefix} ${freedLabel} ang nalinis (${result.deletedCacheBuckets} cache bucket).`
            : `${t.purgeDonePrefix} Reclaimed ${freedLabel} across ${result.deletedCacheBuckets} cache bucket(s).`
        );
      } else {
        setActionNotice(result.error || 'Unable to clear browser cache.');
      }
    } finally {
      setIsPurging(false);
    }
  };

  const handlePurgeVoiceCache = async (target: VoiceCacheCategory | 'ALL') => {
    setPurgingVoiceTarget(target);
    setActionNotice(
      lang === 'TL'
        ? 'Binubura ang offline voice audio at synthesized voice assets...'
        : 'Deleting offlineVoiceService audio cache and synthesized voice assets...'
    );
    try {
      const result = await purgeOfflineVoiceCache(target);
      const refreshedVoice = await inspectOfflineVoiceCacheUsage();
      setVoiceCacheStats(refreshedVoice);
      if (result.ok) {
        const freedLabel = formatBytesCompact(result.freedBytes);
        setActionNotice(
          lang === 'TL'
            ? `Nalinis na ang voice cache (${freedLabel} ang nabura, ${result.deletedEntries} item).`
            : `Voice cache cleared (${freedLabel} reclaimed across ${result.deletedEntries} item(s)).`
        );
      } else {
        setActionNotice(result.error || 'Unable to clear voice audio cache.');
      }
    } finally {
      setPurgingVoiceTarget(null);
    }
  };

  const handleResetFirstTimeGuide = () => {
    resetLocalAiOnboardingState();
    setActionNotice(t.resetGuideDone);
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const selectedProfile = getLocalModelProfileById(selectedProfileId) || LOCAL_MODEL_PROFILES[1];
  const recommendedProfile = capability?.recommendedProfile || LOCAL_MODEL_PROFILES[1];
  const recommendedId = recommendedProfile.profileId;
  const isSelectedAlreadyLoaded =
    status.executionState === 'LOCAL_WEBGPU_INFERENCE' &&
    status.activeProfileId === selectedProfile.profileId;
  const isRecommendedAlreadyLoaded =
    status.executionState === 'LOCAL_WEBGPU_INFERENCE' &&
    status.activeProfileId === recommendedProfile.profileId;
  const webGpuReady = capability ? capability.webGpuAdapterAvailable : status.webGpuAvailable;
  const estimatedUsageMb = status.estimatedUsageMb ?? capability?.estimatedUsageMb ?? null;
  const availableStorageMb = status.availableStorageMb ?? capability?.availableStorageMb ?? null;
  const storageUsagePct =
    estimatedUsageMb !== null
      ? Math.min(100, Math.round((estimatedUsageMb / MAX_LOCAL_MODEL_STORAGE_BUDGET_MB) * 100))
      : 0;
  const cachedCount = status.cachedModelUsages.filter(
    (u) => u.isCached || u.cachedBytes > 0
  ).length;
  const totalCombinedCacheBytes = status.totalModelCacheBytes + voiceCacheStats.totalBytes;

  return createPortal(
    <div
      data-testid="local-ai-setup-modal-backdrop"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 sm:p-5"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (mode === 'ONBOARDING') {
            markLocalAiOnboardingCompleted('SKIPPED');
          }
          onClose();
        }
      }}
    >
      <div
        data-testid="local-ai-setup-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="local-ai-setup-modal-title"
        className="w-full max-w-[700px] max-h-[92dvh] flex flex-col rounded-xl border border-[#384550] bg-[#111820] text-[#F0F0ED] shadow-[0_24px_64px_rgba(0,0,0,0.75)] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#384550] bg-[#18222C] shrink-0">
          <div className="min-w-0 space-y-1">
            <h2
              id="local-ai-setup-modal-title"
              className="font-hud text-xl font-bold tracking-wide text-[#F0F0ED] leading-tight text-balance"
            >
              {mode === 'ONBOARDING' ? t.onboardingTitle : t.managerTitle}
            </h2>
            <p className="font-body text-[13px] text-[#AEB9C4] leading-snug max-w-[54ch]">
              {t.subtitle}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Bilingual EN / TL Segmented Control */}
            <div
              role="group"
              aria-label="Local AI setup language"
              className="inline-flex items-center rounded-md border border-[#384550] bg-[#111820] p-0.5"
            >
              <button
                type="button"
                data-testid="local-ai-modal-lang-en"
                onClick={() => handleToggleLang('EN')}
                aria-pressed={lang === 'EN'}
                className={`min-h-[32px] px-2.5 rounded text-xs font-mono font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58] ${
                  lang === 'EN'
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/75'
                    : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                data-testid="local-ai-modal-lang-tl"
                onClick={() => handleToggleLang('TL')}
                aria-pressed={lang === 'TL'}
                className={`min-h-[32px] px-2.5 rounded text-xs font-mono font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58] ${
                  lang === 'TL'
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/75'
                    : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent'
                }`}
              >
                TL
              </button>
            </div>

            <button
              type="button"
              data-testid="local-ai-setup-close-btn"
              onClick={() => {
                if (mode === 'ONBOARDING' && !status.isLoading) {
                  markLocalAiOnboardingCompleted('SKIPPED');
                }
                onClose();
              }}
              aria-label={t.closeBtn}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:border-[#B58A58]/70 hover:text-[#F0F0ED] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs: Setup Guide | Model Cache Manager */}
        <div
          role="tablist"
          aria-label="Local AI modal sections"
          className="flex flex-wrap items-center gap-1.5 px-4 sm:px-5 py-2.5 border-b border-[#384550] bg-[#18222C] shrink-0"
        >
          <button
            id="local-ai-tab-setup"
            type="button"
            role="tab"
            data-testid="local-ai-tab-setup"
            aria-selected={activeTab === 'SETUP'}
            onClick={() => setActiveTab('SETUP')}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-md font-mono text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58] ${
              activeTab === 'SETUP'
                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/75'
                : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent hover:bg-[#202B35]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#B58A58]" aria-hidden="true" />
            <span>{t.tabSetup}</span>
          </button>

          <button
            id="local-ai-tab-cache"
            type="button"
            role="tab"
            data-testid="local-ai-tab-cache"
            aria-selected={activeTab === 'CACHE'}
            onClick={() => {
              setActiveTab('CACHE');
              void Promise.all([
                inspectCachedLocalModels(),
                inspectOfflineVoiceCacheUsage().then(setVoiceCacheStats),
              ]);
            }}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-md font-mono text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58] ${
              activeTab === 'CACHE'
                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/75'
                : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent hover:bg-[#202B35]'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5 text-[#B8C1CA]" aria-hidden="true" />
            <span>{t.tabCache}</span>
            {(cachedCount > 0 || totalCombinedCacheBytes > 0 || voiceCacheStats.totalEntries > 0) && (
              <span className="text-[10.5px] text-[#B58A58]">
                ·{' '}
                {totalCombinedCacheBytes > 0
                  ? formatBytesCompact(totalCombinedCacheBytes)
                  : `${cachedCount + voiceCacheStats.totalEntries}`}
              </span>
            )}
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {activeTab === 'SETUP' ? (
            <div
              role="tabpanel"
              aria-labelledby="local-ai-tab-setup"
              className="space-y-5"
            >
              {/* Section 1: Hardware & Storage Readiness Strip */}
              <section aria-label={t.hardwareAudit} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-hud text-sm font-semibold tracking-wide text-[#F0F0ED]">
                    {t.hardwareAudit}
                  </h3>
                  <button
                    type="button"
                    onClick={() => void runHardwareAudit()}
                    disabled={isAuditing}
                    className="inline-flex items-center gap-1.5 text-xs font-mono text-[#B58A58] hover:text-[#F0F0ED] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isAuditing ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{t.recheckBtn}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#303D48] rounded-lg border border-[#384550] bg-[#18222C]">
                  <div className="p-3 space-y-1">
                    <div className="text-[11px] font-mono text-[#AEB9C4]">{t.webGpuLabel}</div>
                    <div
                      data-testid="local-ai-webgpu-status"
                      className={`text-xs font-mono font-semibold ${
                        isAuditing || webGpuReady === null
                          ? 'text-[#AEB9C4]'
                          : webGpuReady
                            ? 'text-[#7BC4A3]'
                            : 'text-[#E4BA75]'
                      }`}
                    >
                      {isAuditing || webGpuReady === null
                        ? t.webGpuChecking
                        : webGpuReady
                          ? t.webGpuReady
                          : t.webGpuMissing}
                    </div>
                  </div>

                  <div className="p-3 space-y-1 min-w-0">
                    <div className="text-[11px] font-mono text-[#AEB9C4] whitespace-nowrap">
                      {t.deviceTierLabel}
                    </div>
                    <div className="text-xs font-mono font-semibold text-[#F0F0ED] tabular-nums whitespace-nowrap truncate">
                      {capability
                        ? formatPlatformLabel(
                            capability.platformClass,
                            capability.estimatedDeviceMemoryGb
                          )
                        : t.webGpuChecking}
                    </div>
                  </div>

                  <div className="p-3 space-y-1.5 min-w-0">
                    <div className="text-[11px] font-mono text-[#AEB9C4] whitespace-nowrap">
                      {t.storageLabel}
                    </div>
                    <div className="text-xs font-mono font-semibold text-[#F0F0ED] tabular-nums whitespace-nowrap">
                      {estimatedUsageMb !== null
                        ? `${estimatedUsageMb.toLocaleString()} / ${MAX_LOCAL_MODEL_STORAGE_BUDGET_MB.toLocaleString()} MB`
                        : availableStorageMb !== null
                          ? `${availableStorageMb.toLocaleString()} MB free`
                          : t.storageUnknown}
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#111820] overflow-hidden">
                      <div
                        className="h-full bg-[#B58A58] transition-transform duration-200 origin-left"
                        style={{ transform: `scaleX(${Math.max(0.03, storageUsagePct / 100)})` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Non-WebGPU Compatibility Guide */}
                {!isAuditing && webGpuReady === false && (
                  <div
                    data-testid="local-ai-webgpu-fallback-guide"
                    className="rounded-lg border border-[#D2A052]/55 bg-[#D2A052]/10 p-3.5 space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        className="w-4 h-4 text-[#D2A052] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="space-y-1.5 min-w-0">
                        <h4 className="font-hud text-sm font-semibold text-[#E4BA75]">
                          {t.webGpuGuideTitle}
                        </h4>
                        <p className="font-body text-xs text-[#F0F0ED] leading-relaxed">
                          {t.webGpuGuideBody}
                        </p>
                        <ul className="list-disc pl-4 space-y-1 font-body text-xs text-[#AEB9C4]">
                          {t.webGpuGuideSteps.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Section 2: Bilingual RAM Requirements Guide & Device Auto-Downloader */}
              <section
                data-testid="local-ai-bilingual-setup-guide"
                aria-label={t.guideTitle}
                className="rounded-lg border border-[#384550] bg-[#18222C] overflow-hidden"
              >
                <div className="px-4 py-3.5 border-b border-[#303D48] space-y-1">
                  <h3 className="font-hud text-sm font-semibold tracking-wide text-[#F0F0ED]">
                    {t.guideTitle}
                  </h3>
                  <p className="font-body text-xs text-[#AEB9C4] leading-relaxed">
                    {t.guideIntro}
                  </p>
                </div>

                {/* 3-Tier RAM Requirements Matrix */}
                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#303D48]">
                  {t.guideTiers.map((tier, idx) => {
                    const correspondingProfile = LOCAL_MODEL_PROFILES[idx];
                    const isMatchedTier = correspondingProfile?.profileId === recommendedId;
                    return (
                      <div
                        key={tier.ram}
                        className={`p-3 space-y-1 ${isMatchedTier ? 'bg-[#263440]' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#B58A58] tabular-nums">
                            {tier.ram}
                          </span>
                          {isMatchedTier && (
                            <span className="font-mono text-[10px] font-semibold text-[#7BC4A3]">
                              ★ {t.recommendedTag}
                            </span>
                          )}
                        </div>
                        <div className="font-hud text-xs font-semibold text-[#F0F0ED]">
                          {tier.model}
                        </div>
                        <div className="font-mono text-[10.5px] text-[#8795A2]">{tier.device}</div>
                        <p className="font-body text-[11.5px] text-[#AEB9C4] leading-snug pt-0.5">
                          {tier.summary}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Auto-Matched Device Capability Downloader Strip */}
                <div className="px-4 py-3 border-t border-[#303D48] bg-[#202B35] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-mono text-[11px] text-[#AEB9C4]">
                      {t.autoMatchPrefix}:{' '}
                      <span className="text-[#F0F0ED] font-semibold whitespace-nowrap">
                        {recommendedProfile.shortLabel}
                      </span>{' '}
                      <span className="tabular-nums text-[#B58A58] whitespace-nowrap">
                        (~{recommendedProfile.downloadSizeMb} MB)
                      </span>
                    </div>
                    {webGpuReady === false && (
                      <div className="font-body text-[11px] text-[#E4BA75]">
                        {t.autoWebGpuLockedHint}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="local-ai-auto-download-btn"
                    disabled={status.isLoading || webGpuReady === false}
                    onClick={() => {
                      if (isRecommendedAlreadyLoaded) {
                        markLocalAiOnboardingCompleted('COMPLETED');
                        onClose();
                      } else {
                        void triggerDownloadForProfile(recommendedProfile.profileId);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-md border border-[#B58A58]/75 bg-[#263440] hover:bg-[#303D48] disabled:opacity-50 text-[#F0F0ED] font-mono text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58]"
                  >
                    <Download className="w-3.5 h-3.5 text-[#B58A58]" aria-hidden="true" />
                    <span>
                      {isRecommendedAlreadyLoaded
                        ? t.autoActiveBtn
                        : `${t.autoDownloadBtn} (${recommendedProfile.shortLabel})`}
                    </span>
                  </button>
                </div>
              </section>

              {/* Section 3: Manual Model Selector */}
              <section aria-label={t.modelSectionTitle} className="space-y-2.5">
                <div>
                  <h3 className="font-hud text-sm font-semibold tracking-wide text-[#F0F0ED]">
                    {t.modelSectionTitle}
                  </h3>
                  <p className="font-body text-xs text-[#AEB9C4] mt-0.5">{t.modelSectionHint}</p>
                </div>

                <div className="divide-y divide-[#303D48] rounded-lg border border-[#384550] bg-[#18222C] overflow-hidden">
                  {LOCAL_MODEL_PROFILES.map((profile) => {
                    const isSelected = selectedProfile.profileId === profile.profileId;
                    const isRecommended = recommendedId === profile.profileId;
                    const isActive =
                      status.executionState === 'LOCAL_WEBGPU_INFERENCE' &&
                      status.activeProfileId === profile.profileId;
                    const isCached = status.cachedProfileIds.includes(profile.profileId);

                    return (
                      <button
                        key={profile.profileId}
                        type="button"
                        data-testid={`local-ai-profile-${profile.profileId}`}
                        aria-pressed={isSelected}
                        disabled={status.isLoading}
                        onClick={() => handleSelectProfile(profile.profileId)}
                        className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#B58A58] ${
                          isSelected ? 'bg-[#263440]' : 'hover:bg-[#202B35]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-hud text-[15px] font-bold text-[#F0F0ED]">
                                {profile.shortLabel}
                              </span>
                              <span className="font-mono text-[11px] text-[#AEB9C4] tabular-nums">
                                ~{profile.downloadSizeMb} MB
                              </span>
                              <span aria-hidden="true" className="text-[#4A5A67]">
                                ·
                              </span>
                              <span className="font-mono text-[11px] text-[#AEB9C4]">
                                {lang === 'TL' ? profile.ramTierLabelTL : profile.ramTierLabelEN}
                              </span>
                            </div>

                            <p className="font-body text-xs text-[#AEB9C4] leading-relaxed">
                              {lang === 'TL' ? profile.notesTL : profile.notes}
                            </p>

                            <div className="flex items-center gap-2 flex-wrap font-mono text-[11px] pt-0.5">
                              <span className="text-[#8795A2]">{profile.quantization}</span>
                              {isRecommended && (
                                <>
                                  <span aria-hidden="true" className="text-[#4A5A67]">
                                    ·
                                  </span>
                                  <span className="text-[#B58A58] font-semibold">
                                    ★ {t.recommendedTag}
                                  </span>
                                </>
                              )}
                              {isActive && (
                                <>
                                  <span aria-hidden="true" className="text-[#4A5A67]">
                                    ·
                                  </span>
                                  <span className="text-[#7BC4A3] font-semibold">
                                    ● {t.activeTag}
                                  </span>
                                </>
                              )}
                              {!isActive && isCached && (
                                <>
                                  <span aria-hidden="true" className="text-[#4A5A67]">
                                    ·
                                  </span>
                                  <span className="text-[#B8C1CA]">{t.cachedTag}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div
                            aria-hidden="true"
                            className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                              isSelected
                                ? 'border-[#B58A58] bg-[#B58A58] text-[#111820]'
                                : 'border-[#4A5A67] bg-transparent'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={2.75} />}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <p className="font-body text-[11.5px] text-[#8795A2]">{t.consentNote}</p>
            </div>
          ) : (
            <LocalAiCacheManagerTab
              status={status}
              voiceCacheStats={voiceCacheStats}
              mode={mode}
              lang={lang}
              isAuditing={isAuditing}
              isPurging={isPurging}
              purgingProfileId={purgingProfileId}
              purgingVoiceTarget={purgingVoiceTarget}
              onRefreshCache={() => void runHardwareAudit()}
              onUnloadGpu={() => void handleUnloadGpu()}
              onPurgeModel={(profileId) => void handlePurgeModel(profileId)}
              onPurgeAllModels={() => void handlePurgeAllModels()}
              onPurgeVoiceCache={(target) => void handlePurgeVoiceCache(target)}
              onResetFirstTimeGuide={handleResetFirstTimeGuide}
            />
          )}

          {/* Live Download & Shader Compilation Progress (always visible across tabs) */}
          {status.isLoading && (
            <section
              data-testid="local-ai-download-progress"
              aria-live="polite"
              className="rounded-lg border border-[#6D9FC4]/55 bg-[#6D9FC4]/12 p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 font-mono text-xs">
                <span className="text-[#F0F0ED] truncate">
                  {status.progressStageText || `Loading ${selectedProfile.shortLabel}...`}
                </span>
                <span className="font-bold text-[#96BEDD] tabular-nums shrink-0">
                  {status.progressPercent}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#111820] overflow-hidden">
                <div
                  className="h-full bg-[#6D9FC4] transition-transform duration-200 origin-left"
                  style={{
                    transform: `scaleX(${Math.max(0.03, status.progressPercent / 100)})`,
                  }}
                />
              </div>
            </section>
          )}

          {/* Action Feedback / Error Line */}
          {(actionNotice || status.lastError) && (
            <div
              role="status"
              data-testid="local-ai-action-notice"
              className={`rounded-lg border px-3.5 py-2.5 font-mono text-xs leading-relaxed ${
                status.lastError && !actionNotice
                  ? 'border-[#CF6464]/60 bg-[#CF6464]/12 text-[#E59292]'
                  : 'border-[#384550] bg-[#18222C] text-[#AEB9C4]'
              }`}
            >
              {actionNotice || status.lastError}
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 px-5 py-3.5 border-t border-[#384550] bg-[#18222C] shrink-0">
          {status.isLoading ? (
            <button
              type="button"
              data-testid="local-ai-minimize-btn"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-md border border-[#384550] bg-[#202B35] hover:border-[#B58A58]/70 text-xs font-mono font-semibold text-[#F0F0ED] whitespace-nowrap cursor-pointer"
            >
              {t.minimizeBtn}
            </button>
          ) : (
            <button
              type="button"
              data-testid="local-ai-skip-btn"
              onClick={handleSkipOnboarding}
              className="min-h-[40px] px-4 py-2 rounded-md border border-[#384550] bg-[#202B35] hover:border-[#B8C1CA]/60 text-xs font-mono font-semibold text-[#AEB9C4] hover:text-[#F0F0ED] whitespace-nowrap cursor-pointer"
            >
              {mode === 'ONBOARDING' ? t.skipBtn : t.closeBtn}
            </button>
          )}

          {activeTab === 'SETUP' ? (
            <button
              type="button"
              data-testid="local-ai-primary-action-btn"
              disabled={status.isLoading || webGpuReady === false}
              onClick={() => {
                if (isSelectedAlreadyLoaded) {
                  markLocalAiOnboardingCompleted('COMPLETED');
                  onClose();
                } else {
                  void triggerDownloadForProfile(selectedProfile.profileId);
                }
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2 rounded-md bg-[#B58A58] hover:bg-[#C39866] disabled:bg-[#263440] disabled:text-[#8795A2] text-[#111820] font-mono text-xs font-bold whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0F0ED]"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {isSelectedAlreadyLoaded
                  ? t.alreadyActiveBtn
                  : mode === 'ONBOARDING'
                    ? t.downloadBtn
                    : t.switchLoadBtn}
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="local-ai-back-to-setup-btn"
              onClick={() => setActiveTab('SETUP')}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2 rounded-md border border-[#B58A58]/70 bg-[#263440] hover:bg-[#303D48] text-[#F0F0ED] font-mono text-xs font-bold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58]"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#B58A58]" aria-hidden="true" />
              <span>{t.backToSetupBtn}</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
