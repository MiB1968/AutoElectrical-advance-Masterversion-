/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState } from 'react';
import type { BilingualLang } from '../../types/aiAssistant';
import {
  getLocalAiRuntimeStatus,
  getLocalModelProfileById,
  requestOpenLocalAiSetupModal,
  subscribeLocalAiStatus,
  type LocalAiRuntimeStatus,
} from '../../services/ai/localWebLlmService';

export interface LocalAiStatusBadgeProps {
  lang?: BilingualLang;
  variant?: 'compact' | 'drawer' | 'bar';
  onClick?: () => void;
  className?: string;
}

interface BadgePresentation {
  glyph: string;
  label: string;
  compactLabel: string;
  toneClass: string;
  tooltip: string;
}

function deriveBadgePresentation(
  status: LocalAiRuntimeStatus,
  lang: BilingualLang
): BadgePresentation {
  const activeProfile = getLocalModelProfileById(status.activeProfileId);
  const preferredProfile = getLocalModelProfileById(status.preferredProfileId);

  if (status.isLoading || status.lifecyclePhase === 'LOADING' || status.lifecyclePhase === 'WARMING') {
    const pct = Math.max(0, Math.min(100, Math.round(status.progressPercent)));
    const isWarming = status.lifecyclePhase === 'WARMING';
    return {
      glyph: isWarming ? '◎' : '↓',
      label: isWarming
        ? lang === 'TL'
          ? `Warming GPU ${pct}%`
          : `Warming GPU ${pct}%`
        : lang === 'TL'
          ? `Local AI ${pct}%`
          : `Local AI ${pct}%`,
      compactLabel: `AI ${pct}%`,
      toneClass:
        'border-[#19C8F5]/65 bg-[#081A2C] text-[#7BE3FF] hover:border-[#19C8F5] hover:text-white',
      tooltip:
        status.progressStageText ||
        (lang === 'TL'
          ? `Nida-download ang lokal na AI model (${pct}%). Pindutin para buksan ang Local AI Manager.`
          : `Downloading local AI model (${pct}%). Click to inspect Local AI Manager.`),
    };
  }

  if (status.executionState === 'LOCAL_WEBGPU_INFERENCE') {
    const modelShort = activeProfile?.shortLabel || 'WebGPU';
    const isStreaming = status.isStreaming || status.lifecyclePhase === 'STREAMING';
    return {
      glyph: isStreaming ? '▸' : '●',
      label: isStreaming
        ? lang === 'TL'
          ? `Streaming · ${modelShort}`
          : `Streaming · ${modelShort}`
        : `Local · ${modelShort}`,
      compactLabel: isStreaming ? 'Local ▸' : 'Local OK',
      toneClass:
        'border-[#20D889]/55 bg-[#071D17] text-[#5EF0B1] hover:border-[#20D889] hover:text-white',
      tooltip:
        lang === 'TL'
          ? `Aktibo ang Lokal na WebGPU AI (${activeProfile?.displayName || status.activeModelId}). Pindutin para magpalit o mag-clear ng cache.`
          : `Local WebGPU AI active (${activeProfile?.displayName || status.activeModelId}). Click to switch models or manage cache.`,
    };
  }

  if (status.lifecyclePhase === 'UNSUPPORTED' || status.webGpuAvailable === false) {
    return {
      glyph: '▲',
      label: lang === 'TL' ? 'Offline DB' : 'Offline DB',
      compactLabel: 'Local DB',
      toneClass:
        'border-[#FFB020]/50 bg-[#1B1508] text-[#FFD07A] hover:border-[#FFB020] hover:text-white',
      tooltip:
        lang === 'TL'
          ? 'Walang WebGPU sa browser na ito — aktibo ang instant Offline Knowledge DB. Pindutin para sa gabay.'
          : 'WebGPU unavailable in this browser — instant Offline Knowledge DB active. Click for setup guide.',
    };
  }

  if (status.lifecyclePhase === 'ERROR' && status.lastError) {
    return {
      glyph: '✕',
      label: lang === 'TL' ? 'Local AI Error' : 'Local AI Retry',
      compactLabel: 'AI Retry',
      toneClass:
        'border-[#FF4D62]/55 bg-[#200B11] text-[#FF99A6] hover:border-[#FF4D62] hover:text-white',
      tooltip: status.lastError,
    };
  }

  return {
    glyph: '◇',
    label: preferredProfile
      ? `Local AI · ${preferredProfile.shortLabel}`
      : lang === 'TL'
        ? 'Local AI Setup'
        : 'Local AI Setup',
    compactLabel: 'Local AI',
    toneClass:
      'border-[#203653] bg-[#0A1220] text-[#CFE0F5] hover:border-[#19C8F5]/60 hover:text-white',
    tooltip:
      lang === 'TL'
        ? 'Buksan ang Local Llama / WebLLM Offline Setup at Cache Manager'
        : 'Open Local Llama / WebLLM Offline Setup & Cache Manager',
  };
}

export const LocalAiStatusBadge: React.FC<LocalAiStatusBadgeProps> = ({
  lang = 'EN',
  variant = 'drawer',
  onClick,
  className = '',
}) => {
  const [status, setStatus] = useState<LocalAiRuntimeStatus>(() => getLocalAiRuntimeStatus());

  useEffect(() => {
    return subscribeLocalAiStatus(setStatus);
  }, []);

  const presentation = deriveBadgePresentation(status, lang);

  const handleClick = () => {
    if (onClick) {
      onClick();
    } else {
      requestOpenLocalAiSetupModal('MANAGER');
    }
  };

  if (variant === 'compact') {
    return (
      <button
        type="button"
        data-testid="local-ai-status-badge-compact"
        data-local-ai-phase={status.lifecyclePhase}
        data-local-ai-progress={status.progressPercent}
        onClick={handleClick}
        title={presentation.tooltip}
        aria-label={`${presentation.label}. ${presentation.tooltip}`}
        className={`inline-flex items-center gap-1.5 min-h-[36px] lg:min-h-[30px] px-2 sm:px-2.5 border-l border-[#203653] font-mono text-[10px] font-semibold tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#19C8F5] ${presentation.toneClass} ${className}`}
      >
        <span aria-hidden="true">{presentation.glyph}</span>
        <span>{presentation.compactLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid={variant === 'bar' ? 'local-ai-status-badge-bar' : 'local-ai-status-badge-drawer'}
      data-local-ai-phase={status.lifecyclePhase}
      data-local-ai-progress={status.progressPercent}
      onClick={handleClick}
      title={presentation.tooltip}
      aria-label={`${presentation.label}. ${presentation.tooltip}`}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-mono text-[10.5px] font-semibold tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#19C8F5] ${presentation.toneClass} ${className}`}
    >
      <span aria-hidden="true">{presentation.glyph}</span>
      <span className="truncate max-w-[165px]">{presentation.label}</span>
    </button>
  );
};
