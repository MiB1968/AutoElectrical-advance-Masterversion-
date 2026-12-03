/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Copy,
  Cpu,
  Crown,
  ExternalLink,
  FileDown,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  APP_ACADEMY_BANNER_SRC,
  APP_HERO_BANNER_SRC,
  APP_RAMTI_CREST_SRC,
  CREATOR_CREDENTIALS,
  RAMTI_SUBTITLE_INLINE,
} from '../constants/branding';
import {
  RAMTI_CORE_AND_HARDWARE_ICONS,
  RamtiModuleIcon,
  RamtiStudioVisualCard,
  RamtiVectorEmblem,
} from './icons/RamtiBrandAssets';
import {
  isUiSoundEnabled,
  playAccessGrantedChime,
  playCockpitTabDetent,
  subscribeUiSoundPreference,
  toggleUiSoundEnabled,
} from '../utils/audioFeedback';
import { useAuth } from '../context/AuthContext';
import { useTrialAccess } from '../context/TrialAccessContext';
import {
  checkFirebaseDomainAuthorization,
  type FirebaseDomainAuthCheckResult,
} from '../lib/firebase';
import { getOrCreateWorkstationDeviceId } from '../services/licenseClientService';

const LAB_CAPABILITIES = [
  {
    number: '01',
    title: 'MNA Electrical Bench',
    detail:
      '0–30V programmable KL30/KL15 power supply, OCP protection, fault injection matrix, and live Digital Multimeter probing.',
  },
  {
    number: '02',
    title: 'Oscilloscope & Signal Lab',
    detail:
      'Dual-channel waveform capture for injector MOSFET flyback, 60-2 CKP/CMP crank timing, PWM actuators, and CAN bus telemetry.',
  },
  {
    number: '03',
    title: '3D ECU Twin & PCB Vision',
    detail:
      'Explodable ECU enclosure, interactive harness topology map, and SMD board optical inspection with thermal tracking.',
  },
  {
    number: '04',
    title: 'Grounded OEM Diagnostics',
    detail:
      'VIN recall decoding via NHTSA, step-by-step DTC isolation playbooks, offline PH fault database, and printable repair reports.',
  },
] as const;

export const IntroductionPinLandingPage: React.FC = () => {
  const shouldReduceMotion = useReducedMotion();
  const {
    user,
    signInWithGoogle,
    signOutUser,
    isSigningIn,
    authError,
    authErrorDetails,
    clearAuthError,
  } = useAuth();
  const {
    accessMode,
    lockNotice,
    isMasterAdminOrOwner,
    isSuperAdmin,
    executiveProfile,
    clearLockNotice,
    enterBenchAsAdmin,
  } = useTrialAccess();

  const [landingStage, setLandingStage] = useState<'WELCOME_INTRO' | 'PIN_GATE'>(() =>
    accessMode === 'TRIAL_REVOKED' || Boolean(lockNotice) ? 'PIN_GATE' : 'WELCOME_INTRO'
  );
  const [logoFailed, setLogoFailed] = useState(false);
  const [crestFailed, setCrestFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [domainCheck, setDomainCheck] = useState<FirebaseDomainAuthCheckResult | null>(null);
  const [welcomeAudioPlayed, setWelcomeAudioPlayed] = useState(false);
  const [uiSfxEnabled, setUiSfxEnabledState] = useState<boolean>(() => isUiSoundEnabled());
  const gmailSignInBtnRef = useRef<HTMLButtonElement>(null);
  const workstationId = getOrCreateWorkstationDeviceId();

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return subscribeUiSoundPreference(setUiSfxEnabledState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const verifyDomain = async () => {
      const res = await checkFirebaseDomainAuthorization();
      if (cancelled) return;
      setDomainCheck(res);
      if (res.checked && res.authorized && authErrorDetails?.code === 'auth/unauthorized-domain') {
        clearAuthError();
      }
    };
    void verifyDomain();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      void verifyDomain();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [authErrorDetails?.code, clearAuthError]);

  const liveClockLabel = new Date(clockTick).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const liveDateLabel = new Date(clockTick).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const handleCopyUnauthorizedDomain = useCallback(async (hostname: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(hostname);
      }
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2200);
    } catch {
      setCopiedDomain(false);
    }
  }, []);

  const speakSafeLandingPrompt = useCallback((safeMessage: string) => {
    if (
      !isUiSoundEnabled() ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      return false;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(safeMessage);
      utter.rate = 0.98;
      utter.pitch = 0.96;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (landingStage !== 'WELCOME_INTRO' || welcomeAudioPlayed) return;
    const ok = speakSafeLandingPrompt(
      'Welcome to AutoElectric Lab Pro. Sign in with your Gmail account to enter the executive workstation.'
    );
    if (ok) {
      setWelcomeAudioPlayed(true);
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore speech cancel error
        }
      }
    };
  }, [landingStage, welcomeAudioPlayed, speakSafeLandingPrompt]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    if (authError || lockNotice || accessMode === 'TRIAL_REVOKED') {
      setLandingStage('PIN_GATE');
    }
  }, [authError, lockNotice, accessMode]);

  const handleEnterLaboratoryToPinGate = useCallback(() => {
    playCockpitTabDetent();
    setLandingStage('PIN_GATE');
    speakSafeLandingPrompt(
      'Executive Gmail verification ready. Sign in with your verified Google account to enter.'
    );
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        document.getElementById('pin-verification-gate')?.scrollIntoView({
          behavior: shouldReduceMotion ? 'auto' : 'smooth',
          block: 'start',
        });
        if (window.matchMedia('(min-width: 1024px)').matches) {
          gmailSignInBtnRef.current?.focus({ preventScroll: true });
        }
      });
    }
  }, [shouldReduceMotion, speakSafeLandingPrompt]);

  useEffect(() => {
    if (
      landingStage === 'PIN_GATE' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 1024px)').matches
    ) {
      gmailSignInBtnRef.current?.focus({ preventScroll: true });
    }
  }, [landingStage]);

  const isSuspended =
    executiveProfile?.accessStatus === 'SUSPENDED' || accessMode === 'TRIAL_REVOKED';

  return (
    <div className="relative isolate min-h-[100dvh] w-full overflow-x-hidden aelp-luxury-shell text-[#F1F5FB] font-body flex flex-col">
      {/* Solid Non-Glowing Obsidian & Midnight Navy Textured Engineering Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="hud-cover-backdrop-scrim" />
      </div>

      {/* Strict 3-Zone Top Bar — RAMTi Remastered Executive Edition Header */}
      <header className="sticky top-0 z-30 w-full border-b border-[#1C2E54] bg-[#05070D]/95 backdrop-blur-[20px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] overflow-hidden"
        >
          <div className="h-full w-1/2 bg-gradient-to-r from-transparent via-[#155EEF]/85 to-transparent animate-hud-laser-sweep" />
        </div>
        <div className="mx-auto flex max-w-[1340px] min-w-0 items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 py-2.5 sm:py-3">
          {/* Zone 1: Clean single-line RAMTi Remastered Executive wordmark */}
          <button
            type="button"
            onClick={() => {
              playCockpitTabDetent();
              setLandingStage('WELCOME_INTRO');
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: shouldReduceMotion ? 'auto' : 'smooth' });
              }
            }}
            className="flex shrink-0 items-center gap-2 sm:gap-3 text-left text-[#F1F5FB] focus-visible:outline-2 focus-visible:outline-[#155EEF] cursor-pointer"
          >
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#155EEF]/55 bg-[#080F20] shadow-[0_4px_12px_rgba(5,7,13,0.75)]">
              {!logoFailed ? (
                <img
                  src={APP_RAMTI_CREST_SRC}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-full w-full object-contain p-0.5"
                />
              ) : (
                <RamtiVectorEmblem size={26} variant="flat-white" className="relative z-10" />
              )}
            </div>
            <div className="leading-none">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="font-hud text-xs sm:text-sm font-extrabold tracking-[0.2em] text-[#C5D0E0]">
                  RAMTi
                </span>
                <span className="text-[#1C2E54] hidden sm:inline">|</span>
                <span className="sm:hidden font-hud text-[13.5px] font-bold tracking-wide text-[#F1F5FB]">
                  Electrical Lab
                </span>
                <span className="hidden sm:inline font-hud text-[15px] lg:text-base font-bold tracking-wide text-[#F1F5FB]">
                  Electrical Lab Pro
                </span>
                <span className="hidden md:inline rounded border border-[#155EEF]/60 bg-[#102B68]/65 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-[#DCE8FF]">
                  REMASTERED
                </span>
              </div>
              <span className="hidden 2xl:block mt-0.5 font-body text-[10px] tracking-[0.12em] text-[#9EB0C9]">
                {RAMTI_SUBTITLE_INLINE}
              </span>
            </div>
          </button>

          {/* Zone 2: Concise single-line navigation links (Desktop lg+) */}
          <nav
            aria-label="Landing sections"
            className="hidden lg:flex items-center gap-4 xl:gap-5 text-[13px] font-medium text-[#9EB0C9]"
          >
            <button
              type="button"
              onClick={() => {
                playCockpitTabDetent();
                setLandingStage('WELCOME_INTRO');
              }}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'WELCOME_INTRO' ? 'text-white underline decoration-[#155EEF] decoration-2' : ''
              }`}
            >
              Introduction
            </button>
            <button
              type="button"
              onClick={() => handleEnterLaboratoryToPinGate()}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'PIN_GATE' ? 'text-white underline decoration-[#155EEF] decoration-2' : ''
              }`}
            >
              Gmail Sign-In
            </button>
            <a
              href="#bench-modules"
              onClick={() => playCockpitTabDetent()}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
            >
              Studios &amp; Modules
            </a>
          </nav>

          {/* Zone 3: Live System Status Telemetry + Audio Switch + Primary Action */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden xl:flex items-center divide-x divide-[#1C2E54] rounded-lg border border-[#1C2E54] bg-[#080F20] px-2 py-1.5 font-mono text-[10.5px] text-[#C5D0E0] tabular-nums">
              <span className="flex items-center gap-1.5 pr-2.5 text-[#20D997] font-semibold">
                <span className="h-2 w-2 rounded-full bg-[#20D997]" aria-hidden="true" />
                System Online
              </span>
              <span className="px-2.5">{liveClockLabel}</span>
              <span className="pl-2.5 text-[#9EB0C9]">{liveDateLabel}</span>
            </div>
            <button
              type="button"
              onClick={() => toggleUiSoundEnabled()}
              aria-pressed={uiSfxEnabled}
              aria-label={uiSfxEnabled ? 'Mute cockpit tactile sound effects' : 'Enable cockpit tactile sound effects'}
              title={uiSfxEnabled ? 'Cockpit Tactile Audio: ON (Click to mute)' : 'Cockpit Tactile Audio: MUTED (Click to enable)'}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                uiSfxEnabled
                  ? 'border-[#155EEF]/60 bg-[#0D162B] text-[#7CB3FF] hover:border-[#155EEF]'
                  : 'border-[#1C2E54] bg-[#080F20] text-[#6C809E] hover:text-[#F1F5FB]'
              }`}
            >
              {uiSfxEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            </button>
            {landingStage === 'WELCOME_INTRO' ? (
              <button
                type="button"
                onClick={() => handleEnterLaboratoryToPinGate()}
                className="aelp-enter-cta whitespace-nowrap shrink-0 rounded-md px-3 sm:px-4 py-2 text-xs font-bold uppercase tracking-wider cursor-pointer min-h-[40px] inline-flex items-center gap-1.5"
              >
                <span>Enter Laboratory</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  playCockpitTabDetent();
                  setLandingStage('WELCOME_INTRO');
                }}
                className="whitespace-nowrap shrink-0 rounded-md border border-[#1C2E54] bg-[#0D162B] px-2.5 sm:px-4 py-2 text-xs font-semibold text-[#F1F5FB] transition-colors hover:border-[#155EEF] hover:bg-[#12203E] cursor-pointer min-h-[40px]"
              >
                Introduction
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1220px] flex-1 px-4 sm:px-6 py-6 sm:py-8 space-y-8 sm:space-y-10">
        {/* ====================================================================
            EXPERIENCE A — PROFESSIONAL INTRODUCTION / WELCOME STAGE (PRE-PIN)
            Appears FIRST on launch before transitioning to the PIN Auth Gate
           ==================================================================== */}
        {landingStage === 'WELCOME_INTRO' && (
          <motion.section
            data-testid="welcome-introduction-stage"
            aria-label="AutoElectric Lab Pro Introduction"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="aelp-instrument-panel relative overflow-hidden rounded-2xl p-6 sm:p-8 lg:p-10"
          >
            <div className="dso-alloy-top-rail" aria-hidden="true" />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              {/* Left 7 Cols: Executive Automotive Laboratory Identity & Enter Action */}
              <div className="lg:col-span-7 space-y-5">
                <div className="inline-flex flex-wrap items-center gap-2 rounded-md border border-[#1C2E54] bg-[#080F20]/95 px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#C5D0E0]">
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-[#155EEF]" aria-hidden="true" />
                  <span>RAMTi Electrical Lab Pro · Remastered Executive Edition</span>
                </div>

                <h2
                  className="font-hud font-bold tracking-tight text-[#F1F5FB] leading-[1.06]"
                  style={{
                    fontSize: 'clamp(2.1rem, 3.9vw, 3.45rem)',
                    textWrap: 'balance',
                  }}
                >
                  Advanced Automotive Electrical Diagnostic Workstation
                </h2>

                <p className="max-w-[60ch] text-sm sm:text-base text-[#9EB0C9] leading-relaxed">
                  Diagnose · Analyze · Simulate · Repair. Unifying real-time Modified Nodal Analysis (MNA) circuit physics,
                  dual-channel digital storage oscilloscopes with 118 OEM reference waveforms, a closed-loop
                  3D Engine Management System digital twin, and optical PCB component diagnostics inside a
                  private Gmail-authenticated executive laboratory workstation.
                </p>

                {/* Primary Enter Laboratory + Welcome Audio Fallback + Skip Intro Row */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    data-testid="enter-laboratory-btn"
                    onClick={() => handleEnterLaboratoryToPinGate()}
                    className="aelp-enter-cta inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-lg px-6 py-3 font-hud text-sm font-bold uppercase tracking-[0.12em] cursor-pointer"
                  >
                    <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Enter Laboratory</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    data-testid="play-welcome-audio-btn"
                    onClick={() => {
                      playAccessGrantedChime();
                      setWelcomeAudioPlayed(true);
                      speakSafeLandingPrompt(
                        'Welcome to AutoElectric Lab Pro. Sign in with your Gmail account to begin diagnostics.'
                      );
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[#1C2E54] bg-[#0D162B]/95 px-4 py-3 text-xs font-semibold text-[#F1F5FB] hover:border-[#155EEF] hover:bg-[#12203E] transition-colors cursor-pointer"
                  >
                    <Volume2 className="h-4 w-4 text-[#155EEF]" aria-hidden="true" />
                    <span>Welcome Audio</span>
                  </button>

                  <button
                    type="button"
                    data-testid="skip-introduction-btn"
                    disabled={isSigningIn}
                    onClick={() => {
                      handleEnterLaboratoryToPinGate();
                      clearLockNotice();
                      clearAuthError();
                      void signInWithGoogle();
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg border border-[#1C2E54] bg-[#080F20]/95 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#9EB0C9] hover:border-[#C5D0E0]/60 hover:text-white disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <span>{isSigningIn ? 'Signing In...' : 'Sign In Now'}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* Subtle Oscilloscope Signal & PCB Trace Strip */}
                <div className="aelp-alloy-subpanel rounded-xl p-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] text-[#6C809E] mb-1">
                    <span>LIVE SPLASH SIGNAL PREVIEW · CKP 60-2 &amp; INJECTOR FLYBACK</span>
                    <span className="text-[#20D997] font-semibold">SIMULATED WAVEFORM</span>
                  </div>
                  <svg
                    viewBox="0 0 520 44"
                    preserveAspectRatio="none"
                    className="h-10 w-full rounded bg-[#05070D] border border-[#1C2E54]"
                    aria-hidden="true"
                  >
                    <line x1="0" y1="22" x2="520" y2="22" stroke="#12203E" strokeWidth="1" strokeDasharray="3 3" />
                    <path
                      d="M0 24 L28 24 L34 10 L40 34 L46 24 L82 24 L88 8 L94 36 L100 24 L145 24 L150 4 L156 32 L164 20 L185 24 L235 24 L242 10 L248 34 L254 24 L308 24 L314 5 L320 33 L328 21 L365 24 L415 24 L422 9 L428 35 L434 24 L480 24 L486 6 L492 32 L520 24"
                      fill="none"
                      stroke="#155EEF"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                {/* Laboratory Scope & Integrity Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 font-mono text-[10.5px]">
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#6C809E] uppercase text-[9px]">Physics Solver</div>
                    <div className="text-[#F1F5FB] font-bold mt-0.5">MNA 0–30V / OCP</div>
                  </div>
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#6C809E] uppercase text-[9px]">OEM Reference</div>
                    <div className="text-[#20D997] font-bold mt-0.5">118 Scope Guides</div>
                  </div>
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#6C809E] uppercase text-[9px]">Digital Twin</div>
                    <div className="text-[#C5D0E0] font-bold mt-0.5">3D EFI / 4-Cyl Rig</div>
                  </div>
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#6C809E] uppercase text-[9px]">Environment</div>
                    <div className="text-[#7CB3FF] font-bold mt-0.5">Virtual Simulation</div>
                  </div>
                </div>
              </div>

              {/* Right 5 Cols: Official RAMTi Remastered Executive Emblem Pedestal */}
              <div className="lg:col-span-5 flex flex-col items-center justify-center">
                <div className="aelp-alloy-subpanel relative w-full max-w-[390px] overflow-hidden rounded-2xl p-4 sm:p-5 shadow-2xl">
                  {!crestFailed ? (
                    <img
                      src={APP_RAMTI_CREST_SRC}
                      alt="RAMTi Electrical Lab Pro — Remastered Executive Edition"
                      onError={() => setCrestFailed(true)}
                      className="w-full max-h-[300px] object-contain mx-auto rounded-xl"
                    />
                  ) : (
                    <div className="py-10 flex items-center justify-center">
                      <RamtiVectorEmblem size={110} variant="flat-white" showWordmark showSubtitle />
                    </div>
                  )}
                  <div className="mt-3 flex items-center justify-between border-t border-[#1C2E54] pt-2.5 font-mono text-[10px] text-[#9EB0C9]">
                    <span>RAMTi REMASTERED EXECUTIVE</span>
                    <span className="text-[#7CB3FF] font-semibold">EXECUTIVE GMAIL ACCESS</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.section>
        )}

        {/* Top Cover Banner #1 — Contained Without Cropping */}
        {!bannerFailed && (
          <motion.div
            data-testid="landing-top-cover-banner"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.2, ease: 'easeOut' }}
            className="overflow-hidden rounded-xl border border-[#1C2E54] bg-[#05070D] shadow-2xl"
          >
            <img
              src={APP_HERO_BANNER_SRC}
              alt="RAMTi Electrical Lab Pro — Remastered Executive Edition: Diagnose, Analyze, Simulate, Repair"
              onError={() => setBannerFailed(true)}
              className="w-full max-h-[420px] object-contain object-center block mx-auto"
            />
          </motion.div>
        )}

        {/* Asymmetric Two-Column Hero & Executive Gmail Auth Gate (Revealed upon clicking ENTER LABORATORY) */}
        <section
          id="pin-verification-gate"
          className={
            landingStage === 'PIN_GATE'
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start'
              : 'hidden'
          }
        >
          {/* Left Column: Introduction & Executive Gmail Access Policy */}
          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: 'easeOut' }}
            className="lg:col-span-6 space-y-6 pt-1"
          >
            <p className="text-xs font-medium text-[#9EB0C9] tracking-wide">
              RAMTi · Electrical Lab Pro · Remastered Executive Edition · Direct Gmail Authentication
            </p>

            <h1
              className="font-hud font-bold tracking-tight text-[#F1F5FB] leading-[1.08]"
              style={{
                fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)',
                textWrap: 'balance',
              }}
            >
              Sign In with Your Gmail Account to Enter
            </h1>

            <p className="max-w-[58ch] text-base text-[#9EB0C9] leading-relaxed">
              This private Executive Edition uses verified personal Gmail accounts — no 8-digit PIN or Master PIN is required. Each authorized team member signs in with their own Google account, and only the Super Admin can appoint or revoke Admins.
            </p>

            {/* Hairline Key-Value Executive Policy Table */}
            <div
              data-testid="super-admin-role-policy"
              className="border-t border-[#1C2E54] pt-5 space-y-3.5 text-sm"
            >
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#1C2E54]/70 pb-3">
                <span className="font-medium text-[#9EB0C9]">Access Mode</span>
                <span className="font-mono text-xs sm:text-sm text-[#20D997]">
                  Personal Gmail Account · Zero PIN Required
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#1C2E54]/70 pb-3">
                <span className="font-medium text-[#9EB0C9]">Super Admin Authority</span>
                <span className="font-mono text-xs sm:text-sm text-[#F1F5FB]">
                  Exclusively controlled by Owner (appoints Admins)
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#1C2E54]/70 pb-3">
                <span className="font-medium text-[#9EB0C9]">Workstation Profile</span>
                <span className="font-mono text-xs sm:text-sm text-[#F1F5FB] tabular-nums">
                  Synced per Gmail ({workstationId.slice(0, 14)}...)
                </span>
              </div>
            </div>

            {/* Direct Download for Principal System Architecture Blueprint PDF (Visible Exclusively to Owner / Master Admin) */}
            {isMasterAdminOrOwner && (
              <div
                data-testid="master-admin-blueprint-download-zone"
                className="pt-1 flex flex-wrap items-center gap-3"
              >
                <button
                  type="button"
                  data-testid="download-system-blueprint-pdf-btn"
                  onClick={() => {
                    void import('../services/systemBlueprintPdfService').then((m) =>
                      m.generateSystemBlueprintPdf()
                    );
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#155EEF]/70 bg-[#0D162B] px-4 py-2 text-xs font-semibold text-[#F1F5FB] hover:border-[#155EEF] hover:bg-[#12203E] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="h-4 w-4 text-[#155EEF]" aria-hidden="true" />
                  <span>Download System Blueprint (PDF)</span>
                </button>
                <a
                  href="/AutoElectric_Lab_PRO_System_Blueprint.pdf"
                  download="AutoElectric_Lab_PRO_System_Blueprint.pdf"
                  className="font-mono text-xs text-[#9EB0C9] hover:text-[#7CB3FF] underline underline-offset-4 whitespace-nowrap"
                >
                  Direct A4 PDF File
                </a>
              </div>
            )}
          </motion.div>

          {/* Right Column: Primary Focal Anchor — 30px Glassmorphic RAMTi PIN Verification Gate Console */}
          <motion.div
            data-testid="landing-pin-glass-console"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: shouldReduceMotion ? 0 : 0.36,
              delay: 0.06,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative overflow-hidden lg:col-span-6 rounded-2xl border border-[#1C2E54] bg-[#080F20]/90 p-5 sm:p-6 space-y-5 backdrop-blur-[30px] shadow-[0_24px_72px_rgba(2,4,10,0.92)]"
          >
            {/* Top electric blue laser hairline accent */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#155EEF] to-transparent"
            />

            {/* Centered Primary RAMTi Trademark Emblem Flanked by Symmetrical Circuit Trace Wings & Telemetry Readouts */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-[#1C2E54]/80 pt-1 pb-2">
              {/* Left Decorative Circuit Trace Wing */}
              <div
                data-testid="ramti-emblem-left-wing"
                aria-hidden="true"
                className="hidden sm:flex flex-col items-end justify-center gap-1.5 pr-1 select-none"
              >
                <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#7CB3FF] tabular-nums">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#155EEF]" />
                  <span>MNA · 16-BIT DSP</span>
                </div>
                <svg
                  viewBox="0 0 140 44"
                  className="w-full max-w-[145px] h-11 overflow-visible"
                  fill="none"
                >
                  <path
                    d="M4 10 H66 L84 22 H136"
                    stroke="#155EEF"
                    strokeWidth="1.4"
                    strokeOpacity="0.85"
                  />
                  <path
                    d="M16 24 H54 L68 34 H126"
                    stroke="#C5D0E0"
                    strokeWidth="1.1"
                    strokeOpacity="0.45"
                  />
                  <path
                    d="M32 38 H92 L104 28 H136"
                    stroke="#155EEF"
                    strokeWidth="1.1"
                    strokeDasharray="3 3"
                    strokeOpacity="0.55"
                  />
                  <circle cx="4" cy="10" r="2.6" fill="#155EEF" />
                  <circle cx="16" cy="24" r="2.2" fill="#C5D0E0" />
                  <circle cx="32" cy="38" r="2.2" fill="#155EEF" />
                  <circle cx="136" cy="22" r="2.8" fill="#F1F5FB" />
                </svg>
                <div className="font-mono text-[9px] tracking-[0.12em] text-[#6C809E] tabular-nums">
                  VREF: 5.00V · LOCK
                </div>
              </div>

              {/* Center Primary RAMTi Emblem */}
              <div className="flex flex-col items-center justify-center shrink-0">
                <RamtiVectorEmblem
                  size={56}
                  variant="flat-white"
                  showWordmark
                  showSubtitle
                />
              </div>

              {/* Right Decorative Circuit Trace Wing */}
              <div
                data-testid="ramti-emblem-right-wing"
                aria-hidden="true"
                className="hidden sm:flex flex-col items-start justify-center gap-1.5 pl-1 select-none"
              >
                <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#7CB3FF] tabular-nums">
                  <span>ISO 11898 · CAN-FD</span>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#155EEF]" />
                </div>
                <svg
                  viewBox="0 0 140 44"
                  className="w-full max-w-[145px] h-11 overflow-visible"
                  fill="none"
                >
                  <path
                    d="M136 10 H74 L56 22 H4"
                    stroke="#155EEF"
                    strokeWidth="1.4"
                    strokeOpacity="0.85"
                  />
                  <path
                    d="M124 24 H86 L72 34 H14"
                    stroke="#C5D0E0"
                    strokeWidth="1.1"
                    strokeOpacity="0.45"
                  />
                  <path
                    d="M108 38 H48 L36 28 H4"
                    stroke="#155EEF"
                    strokeWidth="1.1"
                    strokeDasharray="3 3"
                    strokeOpacity="0.55"
                  />
                  <circle cx="136" cy="10" r="2.6" fill="#155EEF" />
                  <circle cx="124" cy="24" r="2.2" fill="#C5D0E0" />
                  <circle cx="108" cy="38" r="2.2" fill="#155EEF" />
                  <circle cx="4" cy="22" r="2.8" fill="#F1F5FB" />
                </svg>
                <div className="font-mono text-[9px] tracking-[0.12em] text-[#6C809E] tabular-nums">
                  SYNC: 500kbps · OK
                </div>
              </div>
            </div>

            {/* Explicit Gate Status Badge (Text + Icon, never color alone) */}
            {/* Executive Gmail Access Gate Console */}
            <div data-testid="executive-gmail-gate" className="space-y-4">
              {/* Gate Status Badge */}
              <div
                data-testid="landing-status-badge"
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs backdrop-blur-md transition-colors ${
                  isSuspended
                    ? 'border-[#FF4D62]/60 bg-[#2C1219]/90 text-[#FFD5DC]'
                    : user?.emailVerified
                      ? 'border-[#20D997]/60 bg-[#0A2620]/90 text-[#B8F5DF]'
                      : 'border-[#1C2E54] bg-[#0D162B]/90 text-[#F1F5FB]'
                }`}
              >
                <span className="flex items-center gap-2 font-medium">
                  {isSuspended ? (
                    <AlertTriangle className="h-4 w-4 text-[#FF4D62] shrink-0" aria-hidden="true" />
                  ) : isSuperAdmin ? (
                    <Crown className="h-4 w-4 text-[#20D997] shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-[#20D997] shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {isSuspended
                      ? 'Bench Lab Suspended · Contact Super Admin'
                      : user?.emailVerified
                        ? `Signed in: ${user.email}`
                        : 'Executive Edition · Gmail Account Sign-In'}
                  </span>
                </span>
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#20D997] tabular-nums">
                  NO PIN NEEDED
                </span>
              </div>

              {/* Active Signed-In Gmail Controls (e.g. if session was locked or suspended) */}
              {user && (
                <div className="rounded-xl border border-[#1C2E54] bg-[#05070D]/90 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-white truncate">
                      {user.email}
                    </div>
                    <div className="font-mono text-[10.5px] text-[#9EB0C9]">
                      Role:{' '}
                      <span className="text-[#7CB3FF] font-bold">
                        {isSuperAdmin
                          ? 'SUPER ADMIN'
                          : executiveProfile?.isAdmin
                            ? 'ADMIN'
                            : isSuspended
                              ? 'SUSPENDED'
                              : 'GMAIL MEMBER'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isSuspended && user.emailVerified && (
                      <button
                        type="button"
                        onClick={() => {
                          playAccessGrantedChime();
                          clearLockNotice();
                          enterBenchAsAdmin();
                        }}
                        className="min-h-[38px] rounded-md bg-[#155EEF] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#256FF5] cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <span>Enter Bench Lab</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void signOutUser()}
                      className="min-h-[38px] rounded-md border border-[#1C2E54] bg-[#0D162B] px-3 py-1.5 text-xs font-medium text-[#F2D5D5] hover:border-[#CF6464] cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Switch Gmail</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Google / Gmail Sign-In Action */}
              <div className="space-y-3">
                <button
                  ref={gmailSignInBtnRef}
                  type="button"
                  disabled={isSigningIn}
                  data-testid="executive-google-signin-btn"
                  onClick={() => {
                    clearLockNotice();
                    clearAuthError();
                    void signInWithGoogle();
                  }}
                  className="aelp-enter-cta flex w-full min-h-[52px] items-center justify-center gap-2.5 rounded-xl px-5 py-3 text-sm sm:text-base font-bold text-white disabled:opacity-60 transition cursor-pointer shadow-[0_8px_24px_rgba(21,94,239,0.34)]"
                >
                  <LogIn
                    className={`h-5 w-5 ${isSigningIn ? 'animate-pulse text-[#20D997]' : 'text-white'}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isSigningIn
                      ? 'Processing Google Sign-In...'
                      : 'Sign in with Gmail · Enter Executive Bench Lab'}
                  </span>
                </button>

                {domainCheck?.checked &&
                  !domainCheck.authorized &&
                  authErrorDetails?.code !== 'auth/unauthorized-domain' && (
                    <div
                      role="status"
                      data-testid="preflight-domain-guidance"
                      className="rounded-lg border border-[#F59E0B]/60 bg-[#271C0B]/95 px-3.5 py-2.5 text-xs text-[#FDE68A] space-y-2"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle
                          className="h-4 w-4 text-[#F59E0B] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span className="leading-relaxed">
                          One-time Firebase setup needed for{' '}
                          <strong className="font-mono text-white">{domainCheck.hostname}</strong>:
                          copy this domain and add it under{' '}
                          <strong>Authorized domains</strong> in Firebase Console so Google Sign-In
                          is permitted on this URL.
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyUnauthorizedDomain(domainCheck.hostname)}
                          className="min-h-[38px] px-3 py-1.5 rounded-md border border-[#F59E0B]/60 bg-[#3B2A10] hover:bg-[#4A3514] font-mono text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{copiedDomain ? 'Domain Copied' : `Copy ${domainCheck.hostname}`}</span>
                        </button>
                        {domainCheck.consoleAuthorizedDomainsUrl && (
                          <a
                            href={domainCheck.consoleAuthorizedDomainsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-md border border-[#6D9FC4]/65 bg-[#18222C] hover:bg-[#202B35] font-mono text-[11px] font-semibold text-[#7CB3FF] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open Firebase Authorized Domains</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                {(lockNotice || authError) && (
                  <div
                    role="alert"
                    data-testid="google-signin-inline-status"
                    className="rounded-lg border border-[#CF6464]/60 bg-[#2C181A] px-3.5 py-2.5 text-xs text-[#F2D5D5] space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="h-4 w-4 text-[#CF6464] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span className="leading-relaxed">{authError || lockNotice}</span>
                    </div>

                    {authErrorDetails?.code === 'auth/unauthorized-domain' &&
                      authErrorDetails.hostname && (
                        <div
                          data-testid="unauthorized-domain-recovery"
                          className="pt-2 border-t border-[#CF6464]/35 space-y-2"
                        >
                          <div className="font-mono text-[11px] text-[#F0F0ED] break-all tabular-nums">
                            {authErrorDetails.hostname}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyUnauthorizedDomain(authErrorDetails.hostname!)
                              }
                              data-testid="copy-unauthorized-domain-btn"
                              className="min-h-[40px] px-3 py-1.5 rounded-md border border-[#CF6464]/60 bg-[#3B1E21] hover:bg-[#4B272B] font-mono text-[11px] font-semibold text-[#F0F0ED] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{copiedDomain ? 'Domain Copied' : 'Copy Domain'}</span>
                            </button>

                            {authErrorDetails.consoleAuthorizedDomainsUrl && (
                              <a
                                href={authErrorDetails.consoleAuthorizedDomainsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid="open-firebase-auth-settings-link"
                                className="min-h-[40px] px-3 py-1.5 rounded-md border border-[#6D9FC4]/55 bg-[#18222C] hover:bg-[#202B35] font-mono text-[11px] font-semibold text-[#6D9FC4] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                              >
                                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Open Firebase Settings</span>
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={clearAuthError}
                              className="min-h-[40px] px-2.5 py-1.5 font-mono text-[11px] text-[#F2D5D5]/85 hover:text-white underline cursor-pointer whitespace-nowrap"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      )}

                    {authErrorDetails?.code === 'auth/not-configured' && (
                      <div
                        data-testid="firebase-config-recovery"
                        className="pt-2 border-t border-[#CF6464]/35 space-y-2 text-[11px]"
                      >
                        <div className="font-mono text-[#F0F0ED]/90">
                          Project: <span className="text-[#7CB3FF]">gen-lang-client-0979131562</span> · Set env var{' '}
                          <span className="text-[#20D997]">FIREBASE_WEB_API_KEY</span> in Vercel &amp; redeploy.
                        </div>
                        {authErrorDetails.consoleAuthorizedDomainsUrl && (
                          <a
                            href={authErrorDetails.consoleAuthorizedDomainsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[36px] px-3 py-1.5 rounded-md border border-[#6D9FC4]/55 bg-[#18222C] hover:bg-[#202B35] font-mono text-[11px] font-semibold text-[#6D9FC4] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy Web API Key from Firebase Console</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Super Admin Role Hierarchy Notice */}
              <div className="rounded-xl border border-[#1C2E54] bg-[#05070D]/90 p-3.5 space-y-1.5 text-xs text-[#9EB0C9]">
                <div className="flex items-center gap-2 font-semibold text-[#F1F5FB]">
                  <Crown className="h-3.5 w-3.5 text-[#20D997]" aria-hidden="true" />
                  <span>Individual Gmail Login · Super Admin Role Control</span>
                </div>
                <p className="leading-relaxed text-[11.5px]">
                  Everyone logs in directly using their personal Google/Gmail account. Once inside, the Super Admin selects who becomes an Admin via the top bar governance console.
                </p>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Equal 50/50 Side-by-Side Split: RAMTi Specialized Studios + Core Navigation & Hardware Instrument Iconography */}
        <section id="bench-modules" className="border-t border-[#1C2E54] pt-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-hud text-xl font-bold text-[#F1F5FB]">
                RAMTi Specialized Studios &amp; Hardware Instrument Suite
              </h2>
              <p className="text-sm text-[#9EB0C9]">
                Side-by-side diagnostic studios and 15 flat-vector hardware modules unlocked directly upon Gmail sign-in.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-[#9EB0C9]">
              <Clock className="h-3.5 w-3.5 text-[#155EEF]" aria-hidden="true" />
              <span>Executive Edition · Individual Gmail Access · Super Admin Controlled</span>
            </div>
          </div>

          {/* 50/50 Desktop Two-Column Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left 50%: RAMTi Specialized Studios & Bench Workstation (6 Branded Studio Visual Cards) */}
            <div className="lg:col-span-6 flex flex-col rounded-xl border border-[#1C2E54] bg-[#080F20]/94 p-4 backdrop-blur-md space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C2E54]/80 pb-2">
                <span className="font-hud text-xs font-bold uppercase tracking-[0.16em] text-[#7CB3FF]">
                  RAMTi Specialized Studios &amp; Bench Workstation
                </span>
                <span className="font-mono text-[11px] text-[#9EB0C9]">
                  6 Specialized Studio Modules
                </span>
              </div>

              <div
                data-testid="landing-ramti-studios-grid"
                className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 flex-1 content-between"
              >
                <RamtiStudioVisualCard
                  studio="academy_lab"
                  onClick={() => handleEnterLaboratoryToPinGate()}
                />
                <RamtiStudioVisualCard
                  studio="scenario_lookup"
                  onClick={() => handleEnterLaboratoryToPinGate()}
                />
                <RamtiStudioVisualCard
                  studio="ai_diagnostic_studio"
                  onClick={() => handleEnterLaboratoryToPinGate()}
                />
                <RamtiStudioVisualCard
                  studio="bench_fault_isolation"
                  onClick={() => handleEnterLaboratoryToPinGate()}
                />
                <RamtiStudioVisualCard
                  studio="harness_ecu_pinouts"
                  onClick={() => handleEnterLaboratoryToPinGate()}
                />
                <RamtiStudioVisualCard
                  studio="pcb_scanners"
                  onClick={() => handleEnterLaboratoryToPinGate()}
                />
              </div>
            </div>

            {/* Right 50%: Core Navigation & Hardware Instrument Iconography (15 Flat-Vector Modules) */}
            <div
              data-testid="landing-ramti-module-icons-grid"
              className="lg:col-span-6 flex flex-col rounded-xl border border-[#1C2E54] bg-[#080F20]/94 p-4 backdrop-blur-md space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C2E54]/80 pb-2">
                <span className="font-hud text-xs font-bold uppercase tracking-[0.16em] text-[#C5D0E0]">
                  Core Navigation &amp; Hardware Instrument Iconography
                </span>
                <span className="font-mono text-[11px] text-[#9EB0C9]">
                  15 Specialized Flat-Vector Modules
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 flex-1 content-between">
                {RAMTI_CORE_AND_HARDWARE_ICONS.slice(0, 15).map((mod) => (
                  <div
                    key={mod.id}
                    className="flex items-center gap-2.5 rounded-lg border border-[#1C2E54]/90 bg-[#0D162B]/95 px-2.5 py-2.5"
                  >
                    <RamtiModuleIcon name={mod.id} size={22} />
                    <div className="min-w-0">
                      <div className="truncate font-hud text-xs font-bold text-[#F1F5FB]">
                        {mod.label}
                      </div>
                      <div className="truncate font-mono text-[9.5px] text-[#9EB0C9]">
                        {mod.subtitle}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {LAB_CAPABILITIES.map((item) => (
              <article
                key={item.number}
                className="rounded-lg border border-[#1C2E54] bg-[#0D162B]/95 p-4 space-y-2"
              >
                <div className="font-mono text-xs font-semibold text-[#155EEF] tabular-nums">
                  {item.number}.
                </div>
                <h3 className="font-hud text-base font-bold text-[#F1F5FB]">
                  {item.title}
                </h3>
                <p className="text-xs text-[#9EB0C9] leading-relaxed">
                  {item.detail}
                </p>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1C2E54] bg-[#080F20]/95 backdrop-blur-sm py-4 px-4 sm:px-6 text-xs text-[#9EB0C9]">
        <div className="mx-auto flex max-w-[1220px] flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            RAMTi · Electrical Lab Pro · Remastered Executive Edition · {CREATOR_CREDENTIALS.shortOrg} · Lead Architect:{' '}
            {CREATOR_CREDENTIALS.leaders[0]?.name}
          </span>
          <span className="font-mono text-[11px] tabular-nums">
            Workstation ID: {workstationId}
          </span>
        </div>
      </footer>

      {/* Bottom Cover Banner #2 — Placed at Very Bottom Below Footer & Contained Without Cropping */}
      <div
        data-testid="landing-bottom-cover-banner"
        className="w-full border-t border-[#1C2E54]/85 bg-[#05070D] px-4 sm:px-6 py-5"
      >
        <div className="mx-auto max-w-[1220px] overflow-hidden rounded-xl border border-[#1C2E54] bg-[#05070D] shadow-2xl">
          <img
            src={APP_ACADEMY_BANNER_SRC}
            alt="RAMTi Electrical Lab Pro — Remastered Executive Workshop Environment"
            className="w-full max-h-[420px] object-contain object-center block mx-auto"
          />
        </div>
      </div>
    </div>
  );
};
