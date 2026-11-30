/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React from 'react';
import { Cpu, HardDrive, RefreshCw, Trash2, Volume2 } from 'lucide-react';
import type { BilingualLang } from '../../types/aiAssistant';
import {
  LOCAL_MODEL_PROFILES,
  MAX_LOCAL_MODEL_STORAGE_BUDGET_MB,
  type LocalAiRuntimeStatus,
  type LocalAiSetupModalMode,
} from '../../services/ai/localWebLlmService';
import type {
  OfflineVoiceCacheDiskStats,
  VoiceCacheCategory,
} from '../../services/offlineVoiceService';

export interface LocalAiCacheManagerTabProps {
  status: LocalAiRuntimeStatus;
  voiceCacheStats: OfflineVoiceCacheDiskStats;
  mode: LocalAiSetupModalMode;
  lang: BilingualLang;
  isAuditing: boolean;
  isPurging: boolean;
  purgingProfileId: string | null;
  purgingVoiceTarget: VoiceCacheCategory | 'ALL' | null;
  onRefreshCache: () => void;
  onUnloadGpu: () => void;
  onPurgeModel: (profileId: string) => void;
  onPurgeAllModels: () => void;
  onPurgeVoiceCache: (target: VoiceCacheCategory | 'ALL') => void;
  onResetFirstTimeGuide: () => void;
}

const CACHE_COPY = {
  EN: {
    heading: 'Model & Voice Cache Manager',
    subheading:
      'Inspect browser Cache API & IndexedDB disk usage for downloaded offline LLM models and offlineVoiceService audio/synthesized assets, and reclaim storage in one click.',
    refreshBtn: 'Refresh Usage',
    cachedModelsLabel: 'Cached Assets',
    cacheApiDiskLabel: 'Total Offline Cache',
    storageBudgetLabel: 'Storage Budget',
    freeSpacePrefix: 'Free quota',
    freeSpaceUnknown: 'Quota estimate unavailable',
    listHeading: 'Downloaded Offline LLM Models (Cache API)',
    statusLoaded: '● Loaded in GPU',
    statusCached: '● Cached Offline',
    statusNotCached: '○ Not Downloaded',
    filesUnit: 'cached files',
    fileUnit: 'cached file',
    estDownloadPrefix: 'Est. download',
    unloadBtn: 'Unload GPU',
    purgeSingleBtn: 'Purge',
    purgingSingleBtn: 'Purging...',
    deleteBtn: 'Delete',
    deletingBtn: 'Deleting...',
    emptyTitle: 'No offline LLM models stored in browser Cache API',
    emptyBody:
      'Switch to the Setup Guide tab to download a RAM-matched quantized model. Cached weights will appear here with live disk usage.',
    purgeAllTitle: 'Reclaim Model Storage',
    purgeAllDesc:
      'Removes all cached WebLLM/MLC model weights and shader shards from the browser Cache API. Your diagnostic logs and built-in Offline Knowledge DB stay untouched.',
    purgeAllBtn: 'Purge All Stored Models',
    purgeAllEmptyBtn: 'No Stored Models to Purge',
    purgingAllBtn: 'Purging Models...',
    voiceSectionHeading: 'Offline Voice Audio Cache & Synthesized Assets',
    voiceSectionHint:
      'Audio clips, synthesized speech assets, and cached bilingual voice replies managed by offlineVoiceService.',
    voiceStatusStored: '● Cached',
    voiceStatusEmpty: '○ Empty',
    voiceItemsPlural: 'items',
    voiceItemSingular: 'item',
    voiceEmptyNote:
      'No cached voice audio clips or synthesized voice assets stored yet. Synthesized utterances and cached replies will appear here automatically.',
    voicePurgeAllTitle: 'Clear Voice Audio & Synthesized Assets',
    voicePurgeAllDesc:
      'Deletes all offlineVoiceService audio cache buckets, synthesized voice assets, and cached voice replies without affecting downloaded LLM models.',
    voicePurgeAllBtn: 'Purge All Voice Cache',
    voicePurgeAllEmptyBtn: 'No Voice Cache to Clear',
    voicePurgingAllBtn: 'Clearing Voice Cache...',
    resetGuideBtn: 'Reset First-Time Prompt',
  },
  TL: {
    heading: 'Model at Voice Cache Manager',
    subheading:
      'Suriin ang sakop na disk space sa browser Cache API at IndexedDB ng bawat offline LLM model at offlineVoiceService audio/synthesized assets, at burahin nang isang pindot lang.',
    refreshBtn: 'I-refresh ang Usage',
    cachedModelsLabel: 'Naka-Cache na Assets',
    cacheApiDiskLabel: 'Kabuuang Offline Cache',
    storageBudgetLabel: 'Limit ng Storage',
    freeSpacePrefix: 'Libreng quota',
    freeSpaceUnknown: 'Walang estimate ng quota',
    listHeading: 'Disk Usage ng Bawat Offline LLM Model (Cache API)',
    statusLoaded: '● Aktibo sa GPU',
    statusCached: '● Naka-Cache Offline',
    statusNotCached: '○ Hindi Pa Na-download',
    filesUnit: 'cached files',
    fileUnit: 'cached file',
    estDownloadPrefix: 'Tinatayang laki',
    unloadBtn: 'I-unload sa GPU',
    purgeSingleBtn: 'Burahin',
    purgingSingleBtn: 'Binubura...',
    deleteBtn: 'Burahin',
    deletingBtn: 'Binubura...',
    emptyTitle: 'Walang naka-save na offline LLM model sa browser Cache API',
    emptyBody:
      'Pumunta sa Gabay sa Setup tab para mag-download ng model na akma sa RAM ng iyong device. Lalabas dito ang eksaktong disk usage nito.',
    purgeAllTitle: 'Palawakin ang Model Storage',
    purgeAllDesc:
      'Binubura ang lahat ng naka-cache na WebLLM/MLC model weights sa browser Cache API. Mananatiling ligtas ang mga saved diagnostic logs at Offline Knowledge DB.',
    purgeAllBtn: 'Burahin Lahat ng Stored Models',
    purgeAllEmptyBtn: 'Walang Stored Models na Buburahin',
    purgingAllBtn: 'Binubura ang Models...',
    voiceSectionHeading: 'Offline Voice Audio Cache at Synthesized Assets',
    voiceSectionHint:
      'Mga audio clip, synthesized voice asset, at naka-cache na bilingual voice reply na hawak ng offlineVoiceService.',
    voiceStatusStored: '● Naka-Cache',
    voiceStatusEmpty: '○ Walang Laman',
    voiceItemsPlural: 'items',
    voiceItemSingular: 'item',
    voiceEmptyNote:
      'Wala pang naka-cache na voice audio clip o synthesized voice asset. Awtomatikong lalabas dito ang mga nagamit na voice asset.',
    voicePurgeAllTitle: 'Linisin ang Voice Audio at Synthesized Assets',
    voicePurgeAllDesc:
      'Binubura ang lahat ng offlineVoiceService audio cache, synthesized voice assets, at cached voice replies nang hindi ginagalaw ang LLM models.',
    voicePurgeAllBtn: 'Burahin Lahat ng Voice Cache',
    voicePurgeAllEmptyBtn: 'Walang Voice Cache na Buburahin',
    voicePurgingAllBtn: 'Binubura ang Voice Cache...',
    resetGuideBtn: 'I-reset ang Unang Gabay',
  },
} as const;

function formatMb(mb: number): string {
  if (!Number.isFinite(mb) || mb <= 0) return '0.0 MB';
  if (mb >= 100) return `${Math.round(mb).toLocaleString()} MB`;
  return `${mb.toFixed(1)} MB`;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 KB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 100) return `${Math.round(mb).toLocaleString()} MB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
}

export const LocalAiCacheManagerTab: React.FC<LocalAiCacheManagerTabProps> = ({
  status,
  voiceCacheStats,
  mode,
  lang,
  isAuditing,
  isPurging,
  purgingProfileId,
  purgingVoiceTarget,
  onRefreshCache,
  onUnloadGpu,
  onPurgeModel,
  onPurgeAllModels,
  onPurgeVoiceCache,
  onResetFirstTimeGuide,
}) => {
  const t = CACHE_COPY[lang];
  const usages =
    status.cachedModelUsages.length > 0
      ? status.cachedModelUsages
      : LOCAL_MODEL_PROFILES.map((p) => ({
          profileId: p.profileId,
          modelId: p.modelId,
          displayName: p.displayName,
          shortLabel: p.shortLabel,
          isCached: status.cachedProfileIds.includes(p.profileId),
          isLoadedInGpu:
            status.executionState === 'LOCAL_WEBGPU_INFERENCE' &&
            status.activeProfileId === p.profileId,
          cachedBytes: 0,
          cachedMb: 0,
          estimatedDownloadMb: p.downloadSizeMb,
          cacheEntryCount: 0,
          bucketNames: [],
        }));

  const cachedModelCount = usages.filter((u) => u.isCached || u.cachedBytes > 0).length;
  const totalModelCacheMb = status.totalModelCacheMb;
  const hasStoredModels = cachedModelCount > 0 || status.totalModelCacheBytes > 0;

  const voiceBuckets = [
    voiceCacheStats.audioCache,
    voiceCacheStats.synthesizedAssets,
    voiceCacheStats.interactionTranscripts,
  ];
  const hasStoredVoiceCache = voiceCacheStats.totalEntries > 0 || voiceCacheStats.totalBytes > 0;

  const totalCombinedBytes = status.totalModelCacheBytes + voiceCacheStats.totalBytes;
  const totalCombinedMb = totalCombinedBytes / (1024 * 1024);
  const budgetRatio = Math.min(
    1,
    Math.max(0, totalCombinedMb / MAX_LOCAL_MODEL_STORAGE_BUDGET_MB)
  );
  const isAnyPurgeRunning = isPurging || purgingVoiceTarget !== null;

  return (
    <div
      data-testid="local-ai-cache-manager-panel"
      role="tabpanel"
      aria-labelledby="local-ai-tab-cache"
      className="space-y-5"
    >
      {/* Top Heading + Refresh Action */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-hud text-sm font-semibold tracking-wide text-[#CFE0F5]">
            {t.heading}
          </h3>
          <p className="font-body text-xs text-[#91A4BD] mt-0.5 leading-relaxed">
            {t.subheading}
          </p>
        </div>
        <button
          type="button"
          data-testid="local-ai-cache-refresh-btn"
          onClick={onRefreshCache}
          disabled={isAuditing || isAnyPurgeRunning}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-md border border-[#203653] bg-[#0A1220] hover:border-[#19C8F5]/60 text-xs font-mono text-[#19C8F5] hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isAuditing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{t.refreshBtn}</span>
        </button>
      </div>

      {/* 3-Column Combined Cache API + Voice Storage Telemetry Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#203653] rounded-lg border border-[#203653] bg-[#0A1220]">
        <div className="p-3 space-y-0.5">
          <div className="text-[11px] font-mono text-[#91A4BD] whitespace-nowrap">
            {t.cachedModelsLabel}
          </div>
          <div
            data-testid="local-ai-cache-count"
            className="text-sm font-mono font-bold text-[#EAF3FF] tabular-nums"
          >
            {cachedModelCount} / {LOCAL_MODEL_PROFILES.length}
          </div>
          <div className="text-[10.5px] font-mono text-[#7E95B3] tabular-nums">
            Voice: {voiceCacheStats.totalEntries}{' '}
            {voiceCacheStats.totalEntries === 1 ? t.voiceItemSingular : t.voiceItemsPlural}
          </div>
        </div>

        <div className="p-3 space-y-0.5">
          <div className="text-[11px] font-mono text-[#91A4BD] whitespace-nowrap">
            {t.cacheApiDiskLabel}
          </div>
          <div
            data-testid="local-ai-cache-total-mb"
            className={`text-sm font-mono font-bold tabular-nums ${
              hasStoredModels || hasStoredVoiceCache ? 'text-[#19C8F5]' : 'text-[#91A4BD]'
            }`}
          >
            {totalCombinedBytes > 0 ? formatBytesCompact(totalCombinedBytes) : '0.0 MB'}
          </div>
          <div className="text-[10.5px] font-mono text-[#7E95B3] tabular-nums truncate">
            LLM: {formatMb(totalModelCacheMb)} · Voice: {formatBytesCompact(voiceCacheStats.totalBytes)}
          </div>
        </div>

        <div className="p-3 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#91A4BD]">
            <span className="whitespace-nowrap">{t.storageBudgetLabel}</span>
            <span className="tabular-nums text-[#CFE0F5] whitespace-nowrap">
              {Math.round(budgetRatio * 100)}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#050A12] overflow-hidden">
            <div
              className="h-full bg-[#19C8F5] transition-transform duration-200 origin-left"
              style={{ transform: `scaleX(${Math.max(0.02, budgetRatio)})` }}
            />
          </div>
          <div className="text-[10.5px] font-mono text-[#7E95B3] tabular-nums truncate">
            {status.availableStorageMb !== null
              ? `${t.freeSpacePrefix}: ${status.availableStorageMb.toLocaleString()} MB`
              : t.freeSpaceUnknown}
          </div>
        </div>
      </div>

      {/* Section A: Per-Model Offline LLM Disk Usage Breakdown */}
      <section aria-label={t.listHeading} className="space-y-2.5">
        <h4 className="font-hud text-xs font-semibold tracking-wide text-[#91A4BD]">
          {t.listHeading}
        </h4>

        <div className="divide-y divide-[#203653] rounded-lg border border-[#203653] bg-[#0A1220] overflow-hidden">
          {usages.map((item) => {
            const isItemCached = item.isCached || item.cachedBytes > 0;
            const isPurgingThis = isPurging && purgingProfileId === item.profileId;
            const itemPct = Math.min(
              100,
              Math.round((item.cachedMb / MAX_LOCAL_MODEL_STORAGE_BUDGET_MB) * 100)
            );

            return (
              <div
                key={item.profileId}
                data-testid={`local-ai-cache-row-${item.profileId}`}
                className="px-4 py-3.5 space-y-2"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-hud text-[14.5px] font-bold text-[#EAF3FF]">
                        {item.shortLabel}
                      </span>
                      <span aria-hidden="true" className="text-[#4B6382]">
                        ·
                      </span>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          item.isLoadedInGpu
                            ? 'text-[#20D889]'
                            : isItemCached
                              ? 'text-[#19C8F5]'
                              : 'text-[#7E95B3]'
                        }`}
                      >
                        {item.isLoadedInGpu
                          ? t.statusLoaded
                          : isItemCached
                            ? t.statusCached
                            : t.statusNotCached}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap font-mono text-[11px] text-[#7E95B3]">
                      <span className="truncate max-w-[290px]">{item.modelId}</span>
                      {item.cacheEntryCount > 0 && (
                        <>
                          <span aria-hidden="true" className="text-[#4B6382]">
                            ·
                          </span>
                          <span className="tabular-nums text-[#91A4BD]">
                            {item.cacheEntryCount}{' '}
                            {item.cacheEntryCount === 1 ? t.fileUnit : t.filesUnit}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <div className="text-left sm:text-right">
                      <div
                        data-testid={`local-ai-cache-size-${item.profileId}`}
                        className={`font-mono text-xs font-bold tabular-nums ${
                          isItemCached ? 'text-[#EAF3FF]' : 'text-[#7E95B3]'
                        }`}
                      >
                        {formatMb(item.cachedMb)}
                      </div>
                      <div className="font-mono text-[10px] text-[#7E95B3] tabular-nums">
                        {t.estDownloadPrefix}: ~{item.estimatedDownloadMb} MB
                      </div>
                    </div>

                    {item.isLoadedInGpu && (
                      <button
                        type="button"
                        data-testid={`local-ai-cache-unload-${item.profileId}`}
                        onClick={onUnloadGpu}
                        disabled={status.isLoading || isAnyPurgeRunning}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md border border-[#203653] bg-[#0E192A] hover:border-[#19C8F5]/60 text-[11px] font-mono text-[#CFE0F5] whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Cpu className="w-3 h-3 text-[#19C8F5]" aria-hidden="true" />
                        <span>{t.unloadBtn}</span>
                      </button>
                    )}

                    {isItemCached && (
                      <button
                        type="button"
                        data-testid={`local-ai-cache-purge-${item.profileId}`}
                        onClick={() => onPurgeModel(item.profileId)}
                        disabled={status.isLoading || isAnyPurgeRunning}
                        aria-label={`${t.purgeSingleBtn} ${item.shortLabel}`}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md border border-[#FF4D62]/50 bg-[#1B0A0F] hover:border-[#FF4D62] text-[11px] font-mono font-semibold text-[#FF9EA9] hover:text-white whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>{isPurgingThis ? t.purgingSingleBtn : t.purgeSingleBtn}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isItemCached && (
                  <div className="h-1 w-full rounded-full bg-[#050A12] overflow-hidden">
                    <div
                      className="h-full bg-[#19C8F5]/85 transition-transform duration-200 origin-left"
                      style={{ transform: `scaleX(${Math.max(0.03, itemPct / 100)})` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!hasStoredModels && (
          <div
            data-testid="local-ai-cache-empty-state"
            className="rounded-lg border border-[#203653] bg-[#08101C] px-4 py-3 text-xs font-body text-[#91A4BD] space-y-0.5"
          >
            <div className="font-hud text-[13px] font-semibold text-[#CFE0F5]">{t.emptyTitle}</div>
            <p className="leading-relaxed">{t.emptyBody}</p>
          </div>
        )}

        {/* One-Click Global Model Purge Bar */}
        <div
          aria-label={t.purgeAllTitle}
          className="rounded-lg border border-[#FF4D62]/40 bg-[#140A0E] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-hud text-[13.5px] font-semibold text-[#FFD1D7]">
              {t.purgeAllTitle}
            </div>
            <p className="font-body text-xs text-[#C7A9B0] leading-relaxed">{t.purgeAllDesc}</p>
          </div>

          <button
            type="button"
            data-testid="local-ai-cache-purge-all-btn"
            onClick={onPurgeAllModels}
            disabled={status.isLoading || isAnyPurgeRunning || !hasStoredModels}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-md bg-[#FF4D62] hover:bg-[#FF334B] disabled:bg-[#2A171D] disabled:text-[#8E6A72] text-white font-mono text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {isPurging && !purgingProfileId
                ? t.purgingAllBtn
                : hasStoredModels
                  ? `${t.purgeAllBtn} (${formatMb(totalModelCacheMb)})`
                  : t.purgeAllEmptyBtn}
            </span>
          </button>
        </div>
      </section>

      {/* Section B: offlineVoiceService Audio Cache & Synthesized Voice Assets */}
      <section
        data-testid="local-ai-voice-cache-section"
        aria-label={t.voiceSectionHeading}
        className="pt-4 border-t border-[#203653] space-y-2.5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#19C8F5] shrink-0" aria-hidden="true" />
              <h4 className="font-hud text-sm font-semibold tracking-wide text-[#CFE0F5]">
                {t.voiceSectionHeading}
              </h4>
            </div>
            <p className="font-body text-xs text-[#91A4BD] mt-0.5 leading-relaxed">
              {t.voiceSectionHint}
            </p>
          </div>

          <div
            data-testid="voice-cache-total-size"
            className={`font-mono text-xs font-bold tabular-nums whitespace-nowrap shrink-0 pt-0.5 ${
              hasStoredVoiceCache ? 'text-[#19C8F5]' : 'text-[#7E95B3]'
            }`}
          >
            {formatBytesCompact(voiceCacheStats.totalBytes)}
          </div>
        </div>

        <div className="divide-y divide-[#203653] rounded-lg border border-[#203653] bg-[#0A1220] overflow-hidden">
          {voiceBuckets.map((bucket) => {
            const hasBucketData = bucket.entryCount > 0 || bucket.totalBytes > 0;
            const isDeletingBucket =
              purgingVoiceTarget === bucket.category || purgingVoiceTarget === 'ALL';
            const label = lang === 'TL' ? bucket.labelTL : bucket.labelEN;
            const desc = lang === 'TL' ? bucket.descriptionTL : bucket.descriptionEN;

            return (
              <div
                key={bucket.category}
                data-testid={`voice-cache-row-${bucket.category}`}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-hud text-[14px] font-bold text-[#EAF3FF]">
                      {label}
                    </span>
                    <span aria-hidden="true" className="text-[#4B6382]">
                      ·
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        hasBucketData ? 'text-[#20D889]' : 'text-[#7E95B3]'
                      }`}
                    >
                      {hasBucketData ? t.voiceStatusStored : t.voiceStatusEmpty}
                    </span>
                    <span aria-hidden="true" className="text-[#4B6382]">
                      ·
                    </span>
                    <span
                      data-testid={`voice-cache-count-${bucket.category}`}
                      className="font-mono text-[11px] text-[#91A4BD] tabular-nums"
                    >
                      {bucket.entryCount}{' '}
                      {bucket.entryCount === 1 ? t.voiceItemSingular : t.voiceItemsPlural}
                    </span>
                  </div>
                  <p className="font-body text-xs text-[#91A4BD] leading-snug">{desc}</p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                  <span
                    data-testid={`voice-cache-size-${bucket.category}`}
                    className={`font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
                      hasBucketData ? 'text-[#EAF3FF]' : 'text-[#7E95B3]'
                    }`}
                  >
                    {formatBytesCompact(bucket.totalBytes)}
                  </span>

                  <button
                    type="button"
                    data-testid={`voice-cache-purge-${bucket.category}`}
                    onClick={() => onPurgeVoiceCache(bucket.category)}
                    disabled={isAnyPurgeRunning || !hasBucketData}
                    aria-label={`${t.deleteBtn} ${label}`}
                    className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md border border-[#FF4D62]/50 bg-[#1B0A0F] hover:border-[#FF4D62] disabled:border-[#203653] disabled:bg-[#0D1524] disabled:text-[#657995] text-[11px] font-mono font-semibold text-[#FF9EA9] hover:text-white whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>{isDeletingBucket ? t.deletingBtn : t.deleteBtn}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {!hasStoredVoiceCache && (
          <div
            data-testid="voice-cache-empty-state"
            className="rounded-lg border border-[#203653] bg-[#08101C] px-4 py-2.5 text-xs font-body text-[#91A4BD]"
          >
            {t.voiceEmptyNote}
          </div>
        )}

        {/* One-Click Purge All Voice Audio & Synthesized Assets */}
        <div className="rounded-lg border border-[#203653] bg-[#0B1424] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="font-hud text-[13.5px] font-semibold text-[#EAF3FF]">
              {t.voicePurgeAllTitle}
            </div>
            <p className="font-body text-xs text-[#91A4BD] leading-relaxed">
              {t.voicePurgeAllDesc}
            </p>
          </div>

          <button
            type="button"
            data-testid="voice-cache-purge-all-btn"
            onClick={() => onPurgeVoiceCache('ALL')}
            disabled={isAnyPurgeRunning || !hasStoredVoiceCache}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-md border border-[#FF4D62]/60 bg-[#230E15] hover:bg-[#33131E] disabled:border-[#203653] disabled:bg-[#0D1524] disabled:text-[#657995] text-[#FFB3BD] hover:text-white font-mono text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4D62]"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {purgingVoiceTarget === 'ALL'
                ? t.voicePurgingAllBtn
                : hasStoredVoiceCache
                  ? `${t.voicePurgeAllBtn} (${formatBytesCompact(voiceCacheStats.totalBytes)})`
                  : t.voicePurgeAllEmptyBtn}
            </span>
          </button>
        </div>
      </section>

      {mode === 'MANAGER' && (
        <div className="flex items-center justify-end pt-1">
          <button
            type="button"
            data-testid="local-ai-reset-onboarding-btn"
            onClick={onResetFirstTimeGuide}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#91A4BD] hover:text-[#EAF3FF] whitespace-nowrap cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.resetGuideBtn}</span>
          </button>
        </div>
      )}
    </div>
  );
};
