/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Cpu,
  Globe,
  GraduationCap,
  Headphones,
  KeyRound,
  Mic,
  MicOff,
  Radio,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { LicenseStatusBadge } from '../billing/LicenseStatusBadge';
import { LocalAiStatusBadge } from './LocalAiStatusBadge';
import type {
  AiRouterStatusSnapshot,
  AiTierId,
  BenchTelemetry,
  BilingualLang,
} from '../../types/aiAssistant';
import {
  AI_TIER_CASCADE,
  getAiRouterStatus,
  subscribeAiRouterStatus,
} from '../../services/ai/aiRouter';

export const BILINGUAL_LANG_STORAGE_KEY = 'vecl_bilingual_lang_v1';

interface BrowserSpeechRecognitionEvent {
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
      isFinal?: boolean;
    };
    length: number;
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function loadPersistedBilingualLang(): BilingualLang {
  if (typeof window === 'undefined') return 'TL';
  try {
    const saved = window.localStorage.getItem(BILINGUAL_LANG_STORAGE_KEY);
    if (saved === 'EN' || saved === 'TL') return saved;
  } catch {
    // Ignore storage access restriction
  }
  return 'TL';
}

export function persistBilingualLang(lang: BilingualLang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BILINGUAL_LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage access restriction
  }
}

interface AiWorkbenchControlBarProps {
  lang: BilingualLang;
  onChangeLang: (lang: BilingualLang) => void;
  telemetry: BenchTelemetry;
  isAssistantOpen: boolean;
  onOpenAssistant: (prefillQuery?: string) => void;
  onVoiceTranscript?: (transcript: string) => void;
  isHandsFreeOpen?: boolean;
  onOpenHandsFreeCoach?: () => void;
  onOpenAcademyCurriculum?: () => void;
  onOpenSubscriptionModal?: () => void;
  onOpenAdminBillingModal?: () => void;
  isAdminUnlocked?: boolean;
}

function getTierBadgeStyle(tier: AiTierId, isOfflineFallback: boolean): string {
  if (tier === 'OFFLINE_AI' || isOfflineFallback) {
    return 'border-[#D2A052]/60 bg-[#D2A052]/12 text-[#E4BA75]';
  }
  if (tier === 'CARBON') {
    return 'border-[#4D9A78]/60 bg-[#4D9A78]/12 text-[#7BC4A3]';
  }
  if (tier === 'HYDROGEN') {
    return 'border-[#6D9FC4]/60 bg-[#6D9FC4]/15 text-[#96BEDD]';
  }
  if (tier === 'ARGON') {
    return 'border-[#B8C1CA]/55 bg-[#263440] text-[#B8C1CA]';
  }
  return 'border-[#B58A58]/60 bg-[#B58A58]/15 text-[#F0F0ED]';
}

export const AiWorkbenchControlBar: React.FC<AiWorkbenchControlBarProps> = ({
  lang,
  onChangeLang,
  telemetry,
  isAssistantOpen,
  onOpenAssistant,
  onVoiceTranscript,
  isHandsFreeOpen = false,
  onOpenHandsFreeCoach,
  onOpenAcademyCurriculum,
  onOpenSubscriptionModal,
  onOpenAdminBillingModal,
  isAdminUnlocked = false,
}) => {
  const [routerSnapshot, setRouterSnapshot] = useState<AiRouterStatusSnapshot>(() =>
    getAiRouterStatus()
  );
  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  useEffect(() => {
    return subscribeAiRouterStatus((next) => {
      setRouterSnapshot(next);
    });
  }, []);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, []);

  const handleToggleLang = useCallback(
    (next: BilingualLang) => {
      persistBilingualLang(next);
      onChangeLang(next);
      setVoiceNotice(null);
    },
    [onChangeLang]
  );

  const handleToggleVoiceMic = useCallback(() => {
    setVoiceNotice(null);
    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      setIsListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNotice(
        lang === 'TL'
          ? 'Walang Web Speech Mic sa browser na ito — i-type ang tanong sa AI Assistant.'
          : 'Web Speech API unavailable in this browser — type your question in the AI Assistant.'
      );
      onOpenAssistant();
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = lang === 'TL' ? 'tl-PH' : 'en-US';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.continuous = false;

      recognition.onstart = () => {
        setIsListening(true);
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognition.onerror = (ev) => {
        setIsListening(false);
        setVoiceNotice(
          lang === 'TL'
            ? `Mic error (${ev.error || 'blocked'}): i-check ang microphone permission.`
            : `Mic error (${ev.error || 'blocked'}): verify microphone permission.`
        );
      };
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          if (onVoiceTranscript) {
            onVoiceTranscript(transcript);
          } else {
            onOpenAssistant(transcript);
          }
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceNotice(
        lang === 'TL'
          ? 'Hindi masimulan ang Voice Mic.'
          : 'Could not start Voice Mic.'
      );
    }
  }, [isListening, lang, onOpenAssistant, onVoiceTranscript]);

  const activeTierMeta =
    AI_TIER_CASCADE.find((t) => t.id === routerSnapshot.activeTier) ||
    AI_TIER_CASCADE[0];

  const badgeTone = getTierBadgeStyle(
    routerSnapshot.activeTier,
    routerSnapshot.isOfflineFallback
  );

  return (
    <div
      data-testid="ai-workbench-control-bar"
      className="w-full shrink-0 border-b border-[#384550] bg-[#18222C] px-2 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      {/* Left: Bilingual Toggle + Voice Mic */}
      <div className="flex items-center gap-2 flex-wrap">
        <div
          className="inline-flex items-center rounded-[3px] border border-[#384550] bg-[#111820] p-0.5"
          role="group"
          aria-label="Assistant language toggle"
        >
          <span className="px-1.5 text-[10px] font-mono text-[#8795A2] hidden sm:inline-flex items-center gap-1">
            <Globe className="w-3 h-3 text-[#B8C1CA]" />
            LANG
          </span>
          <button
            type="button"
            onClick={() => handleToggleLang('TL')}
            aria-pressed={lang === 'TL'}
            className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
              lang === 'TL'
                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70'
                : 'text-[#AEB9C4] hover:text-[#F0F0ED]'
            }`}
          >
            TL
          </button>
          <button
            type="button"
            onClick={() => handleToggleLang('EN')}
            aria-pressed={lang === 'EN'}
            className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
              lang === 'EN'
                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70'
                : 'text-[#AEB9C4] hover:text-[#F0F0ED]'
            }`}
          >
            EN
          </button>
        </div>

        <button
          type="button"
          onClick={handleToggleVoiceMic}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border font-mono text-[11px] font-medium transition-colors cursor-pointer ${
            isListening
              ? 'border-[#CF6464]/80 bg-[#CF6464]/15 text-[#E59292] animate-pulse'
              : 'border-[#384550] bg-[#202B35] text-[#F0F0ED] hover:border-[#B58A58]/70 hover:bg-[#263440]'
          }`}
          title={
            lang === 'TL'
              ? 'Magsalita sa Taglish o English (tl-PH)'
              : 'Speak diagnostic question (en-US)'
          }
        >
          {isListening ? (
            <MicOff className="w-3.5 h-3.5 text-[#CF6464]" />
          ) : (
            <Mic className="w-3.5 h-3.5 text-[#B58A58]" />
          )}
          <span>
            {isListening
              ? lang === 'TL'
                ? 'Nakikinig (tl-PH)...'
                : 'Listening (en-US)...'
              : lang === 'TL'
                ? 'Voice Mic (TL)'
                : 'Voice Mic (EN)'}
          </span>
        </button>

        {onOpenHandsFreeCoach && (
          <button
            type="button"
            onClick={onOpenHandsFreeCoach}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border font-mono text-[11px] font-medium transition-colors cursor-pointer ${
              isHandsFreeOpen
                ? 'border-[#4D9A78] bg-[#4D9A78]/20 text-[#F0F0ED]'
                : 'border-[#4D9A78]/55 bg-[#4D9A78]/12 text-[#7BC4A3] hover:bg-[#4D9A78]/20'
            }`}
            title="Hands-Free Local AI Voice Coach (Natural Taglish — Full System DB)"
          >
            <Headphones className="w-3.5 h-3.5 text-[#4D9A78]" />
            <span>{lang === 'TL' ? 'Hands-Free Coach' : 'Hands-Free Coach'}</span>
          </button>
        )}

        {onOpenAcademyCurriculum && (
          <button
            type="button"
            onClick={onOpenAcademyCurriculum}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border border-[#6D9FC4]/55 bg-[#6D9FC4]/15 text-[#96BEDD] hover:bg-[#6D9FC4]/25 font-mono text-[11px] font-medium transition-colors cursor-pointer"
            title="University 3-Tier Curriculum Matrix & SHA-256 Exam PDF"
          >
            <GraduationCap className="w-3.5 h-3.5 text-[#6D9FC4]" />
            <span>Academy Lab</span>
          </button>
        )}

        {voiceNotice && (
          <span className="text-[11px] font-mono text-[#E4BA75] truncate max-w-[260px]">
            {voiceNotice}
          </span>
        )}
      </div>

      {/* Right: Live AI Tier Status + License Badge + Bench Snapshot + Assistant Button */}
      <div className="flex items-center gap-2 flex-wrap">
        {onOpenSubscriptionModal && (
          <LicenseStatusBadge
            lang={lang}
            onClick={onOpenSubscriptionModal}
          />
        )}

        {onOpenAdminBillingModal && isAdminUnlocked && (
          <button
            type="button"
            onClick={onOpenAdminBillingModal}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border border-[#D2A052]/60 bg-[#D2A052]/12 text-[#E4BA75] hover:bg-[#D2A052]/22 font-mono text-[10.5px] font-semibold cursor-pointer"
            title="Master Admin Offline PIN Generator & GCash/Maya QR Uploader"
          >
            <KeyRound className="w-3 h-3" />
            <span>Admin PIN/QR</span>
          </button>
        )}
        <LocalAiStatusBadge variant="bar" lang={lang} />
        <div
          data-testid="ai-tier-status-badge"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border font-mono text-[11px] ${badgeTone}`}
          title="Fallback cascade: Carbon → Hydrogen → Argon → Flash Lite → Offline AI"
        >
          {routerSnapshot.activeTier === 'OFFLINE_AI' ? (
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
          ) : routerSnapshot.phase === 'ROUTING' || routerSnapshot.phase === 'FALLBACK' ? (
            <Radio className="w-3.5 h-3.5 shrink-0 animate-pulse" />
          ) : (
            <Cpu className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="font-semibold">AI: {activeTierMeta.label}</span>
          <span className="hidden lg:inline text-[10px] opacity-80">
            (Carbon ➔ Hydrogen ➔ Argon ➔ Flash Lite ➔ Offline AI)
          </span>
        </div>

        <div className="hidden md:inline-flex items-center gap-1.5 px-2 py-1 rounded-[3px] border border-[#384550] bg-[#202B35] font-mono text-[10px] text-[#AEB9C4]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#4D9A78] shrink-0" />
          <span>
            PSU {telemetry.isOcpTripped ? 'OCP TRIP' : telemetry.psuEnabled ? `${telemetry.psuVoltageSetting.toFixed(1)}V` : 'OFF'}
            {' · '}
            {telemetry.activeDtcs.length} DTC
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenAssistant()}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-[3px] border font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
            isAssistantOpen
              ? 'border-[#B58A58] bg-[#B58A58]/25 text-[#F0F0ED]'
              : 'border-[#B58A58]/70 bg-[#263440] text-[#F0F0ED] hover:bg-[#303D48]'
          }`}
        >
          <Bot className="w-3.5 h-3.5 text-[#B58A58]" />
          <span>
            {lang === 'TL' ? 'AI Bench Assistant' : 'AI Bench Assistant'}
          </span>
        </button>
      </div>
    </div>
  );
};
