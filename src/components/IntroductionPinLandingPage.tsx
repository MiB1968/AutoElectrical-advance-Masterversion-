/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Delete,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  APP_ACADEMY_BANNER_SRC,
  APP_HERO_BANNER_SRC,
  APP_LOGO_SRC,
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
  playPinKeypadClick,
  playSystemLockSound,
  subscribeUiSoundPreference,
  toggleUiSoundEnabled,
} from '../utils/audioFeedback';
import { useAuth } from '../context/AuthContext';
import { useTrialAccess } from '../context/TrialAccessContext';
import {
  getDefaultWorkstationLabel,
  getOrCreateWorkstationDeviceId,
} from '../services/licenseClientService';
import {
  AdminPinConfigStatus,
  changeAdminMasterPinClient,
  ClientTrialPinRecord,
  fetchAdminPinConfigStatus,
  fetchAdminTrialPinsList,
  formatTrialDurationLabel,
  generateAdminTrialPinClient,
  loginAdminMasterPinClient,
  logoutAdminSessionClient,
  resetAdminTrialDeviceClient,
  revokeAdminTrialPinClient,
  setAdminPinToken,
  setupFirstRunAdminPinClient,
  TRIAL_DURATION_PRESETS,
  TrialDurationHours,
} from '../services/trialPinClientService';

type LandingGateTab = 'PIN_ENTRY' | 'ADMIN_MASTER';

const KEYPAD_KEYS: ReadonlyArray<{ label: string; value: string; aria: string }> = [
  { label: '1', value: '1', aria: 'Digit 1' },
  { label: '2', value: '2', aria: 'Digit 2' },
  { label: '3', value: '3', aria: 'Digit 3' },
  { label: '4', value: '4', aria: 'Digit 4' },
  { label: '5', value: '5', aria: 'Digit 5' },
  { label: '6', value: '6', aria: 'Digit 6' },
  { label: '7', value: '7', aria: 'Digit 7' },
  { label: '8', value: '8', aria: 'Digit 8' },
  { label: '9', value: '9', aria: 'Digit 9' },
  { label: 'Clear', value: 'CLEAR', aria: 'Clear all PIN digits' },
  { label: '0', value: '0', aria: 'Digit 0' },
  { label: 'Del', value: 'BACKSPACE', aria: 'Delete last digit' },
];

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

function formatShortTime(ms: number | null): string {
  if (!ms) return 'Not activated';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const IntroductionPinLandingPage: React.FC = () => {
  const shouldReduceMotion = useReducedMotion();
  const {
    signInWithGoogle,
    isSigningIn,
    authError,
    authErrorDetails,
    clearAuthError,
  } = useAuth();
  const {
    accessMode,
    trialRecord,
    lockNotice,
    isAdminUnlocked,
    isMasterAdminOrOwner,
    clearLockNotice,
    redeemTrialPin,
    markAdminSessionActive,
    enterBenchAsAdmin,
  } = useTrialAccess();

  const [landingStage, setLandingStage] = useState<'WELCOME_INTRO' | 'PIN_GATE'>(() =>
    accessMode === 'TRIAL_EXPIRED' || accessMode === 'TRIAL_REVOKED' || Boolean(lockNotice)
      ? 'PIN_GATE'
      : 'WELCOME_INTRO'
  );
  const [activeTab, setActiveTab] = useState<LandingGateTab>('PIN_ENTRY');
  const [logoFailed, setLogoFailed] = useState(false);
  const [crestFailed, setCrestFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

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

  // Technician 8-digit PIN state + Voice Assistance & Cooldown Lockout
  const [pinDigits, setPinDigits] = useState('');
  const [showTechnicianPin, setShowTechnicianPin] = useState(false);
  const [voicePromptsEnabled, setVoicePromptsEnabled] = useState(true);
  const [voiceStatusCaption, setVoiceStatusCaption] = useState(
    'Welcome to AutoElectric Lab Pro. Your intelligent automotive electronics bench laboratory is ready.'
  );
  const [welcomeAudioPlayed, setWelcomeAudioPlayed] = useState(false);
  const [failedPinAttempts, setFailedPinAttempts] = useState(0);
  const [pinCooldownUntilMs, setPinCooldownUntilMs] = useState<number>(0);
  const [cooldownNowMs, setCooldownNowMs] = useState<number>(() => Date.now());
  const [deviceLabel, setDeviceLabel] = useState(() => getDefaultWorkstationLabel());
  const pinInputRef = useRef<HTMLInputElement>(null);

  const speakSafeLandingPrompt = useCallback(
    (safeMessage: string) => {
      setVoiceStatusCaption(safeMessage);
      if (
        !voicePromptsEnabled ||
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
    },
    [voicePromptsEnabled]
  );

  // Attempt non-intrusive welcome greeting on startup; fallback button remains available if browser blocks autoplay
  useEffect(() => {
    if (landingStage !== 'WELCOME_INTRO' || welcomeAudioPlayed) return;
    const ok = speakSafeLandingPrompt(
      'Welcome to AutoElectric Lab Pro. Your intelligent automotive electronics bench laboratory is ready.'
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
    if (pinCooldownUntilMs <= Date.now()) return;
    const timer = window.setInterval(() => {
      setCooldownNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [pinCooldownUntilMs]);

  const pinCooldownRemainingSec = Math.max(0, Math.ceil((pinCooldownUntilMs - cooldownNowMs) / 1000));

  // Admin Master state
  const [adminConfig, setAdminConfig] = useState<AdminPinConfigStatus | null>(null);
  const [adminConfigLoading, setAdminConfigLoading] = useState(false);
  const [adminConfigError, setAdminConfigError] = useState<string | null>(null);
  const [masterPinInput, setMasterPinInput] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [showMasterPin, setShowMasterPin] = useState(false);
  const [showChangePinForm, setShowChangePinForm] = useState(false);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [newPinConfirm, setNewPinConfirm] = useState('');
  const [trialDurationHours, setTrialDurationHours] = useState<TrialDurationHours>(4);
  const [trialNotes, setTrialNotes] = useState('');
  const [generatedPinBanner, setGeneratedPinBanner] = useState<{
    formattedPin: string;
    plainPin: string;
    durationHours: number;
  } | null>(null);
  const [adminTrials, setAdminTrials] = useState<ClientTrialPinRecord[]>([]);
  const masterPinInputRef = useRef<HTMLInputElement>(null);

  const workstationId = getOrCreateWorkstationDeviceId();

  const loadAdminConfigAndList = useCallback(async () => {
    setAdminConfigLoading(true);
    setAdminConfigError(null);
    try {
      const cfg = await fetchAdminPinConfigStatus();
      setAdminConfig(cfg);
      if (isAdminUnlocked) {
        try {
          const list = await fetchAdminTrialPinsList();
          setAdminTrials(list.trials);
        } catch {
          // Non-fatal if trial registry list fails temporarily while unlocked
        }
      }
    } catch (err: unknown) {
      setAdminConfigError(
        err instanceof Error
          ? err.message
          : 'Unable to reach server Master Admin configuration endpoint.'
      );
    } finally {
      setAdminConfigLoading(false);
    }
  }, [isAdminUnlocked]);

  const [uiSfxEnabled, setUiSfxEnabledState] = useState<boolean>(() => isUiSoundEnabled());

  useEffect(() => {
    return subscribeUiSoundPreference(setUiSfxEnabledState);
  }, []);

  useEffect(() => {
    void loadAdminConfigAndList();
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [loadAdminConfigAndList]);

  useEffect(() => {
    if (authError || lockNotice || accessMode === 'TRIAL_EXPIRED' || accessMode === 'TRIAL_REVOKED') {
      setLandingStage('PIN_GATE');
    }
  }, [authError, lockNotice, accessMode]);

  const handleEnterLaboratoryToPinGate = useCallback(
    (targetTab: LandingGateTab = 'PIN_ENTRY') => {
      playCockpitTabDetent();
      setActiveTab(targetTab);
      setLandingStage('PIN_GATE');
      speakSafeLandingPrompt(
        targetTab === 'ADMIN_MASTER'
          ? 'Admin Master console active. Enter your administrator credentials.'
          : 'Secure PIN console ready. Please enter your eight-digit access code.'
      );
      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          document.getElementById('pin-verification-gate')?.scrollIntoView({
            behavior: shouldReduceMotion ? 'auto' : 'smooth',
            block: 'start',
          });
          if (targetTab === 'PIN_ENTRY' && window.matchMedia('(min-width: 1024px)').matches) {
            pinInputRef.current?.focus({ preventScroll: true });
          }
        });
      }
    },
    [shouldReduceMotion, speakSafeLandingPrompt]
  );

  useEffect(() => {
    if (
      landingStage === 'PIN_GATE' &&
      activeTab === 'PIN_ENTRY' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 1024px)').matches
    ) {
      pinInputRef.current?.focus({ preventScroll: true });
    }
  }, [activeTab, landingStage]);

  const handleKeypadPress = (value: string) => {
    if (pinCooldownRemainingSec > 0) return;
    setErrorMsg(null);
    if (value === 'CLEAR') {
      playPinKeypadClick('clear');
      setPinDigits('');
      speakSafeLandingPrompt('PIN entry cleared.');
      pinInputRef.current?.focus();
      return;
    }
    if (value === 'BACKSPACE') {
      playPinKeypadClick('backspace');
      setPinDigits((prev) => prev.slice(0, -1));
      pinInputRef.current?.focus();
      return;
    }
    if (/^\d$/.test(value)) {
      playPinKeypadClick('digit');
      setPinDigits((prev) => {
        if (prev.length >= 8) return prev;
        const next = prev + value;
        // Announce count milestone only — NEVER speak the PIN digits!
        if (next.length === 4) {
          speakSafeLandingPrompt('Four of eight digits entered.');
        } else if (next.length === 8) {
          speakSafeLandingPrompt('All eight digits entered. Select Verify PIN to unlock the laboratory.');
        }
        return next;
      });
    }
  };

  const handleVerifyPinAndEnter = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (pinCooldownRemainingSec > 0) {
      playSystemLockSound('error');
      setErrorMsg(`Security cooldown active. Please wait ${pinCooldownRemainingSec}s before retrying.`);
      return;
    }
    if (pinDigits.length !== 8) {
      playSystemLockSound('error');
      setErrorMsg('Enter all 8 numeric digits issued by your Admin Master.');
      speakSafeLandingPrompt('Incomplete PIN. Please enter all eight digits.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await redeemTrialPin(pinDigits, deviceLabel);
      playAccessGrantedChime();
      speakSafeLandingPrompt('Authentication verified. Initializing AutoElectric Lab Pro workstation.');
      setFailedPinAttempts(0);
      clearLockNotice();
      setPinDigits('');
    } catch (err: unknown) {
      playSystemLockSound('error');
      const nextFails = failedPinAttempts + 1;
      setFailedPinAttempts(nextFails);
      if (nextFails >= 5) {
        const until = Date.now() + 15_000;
        setPinCooldownUntilMs(until);
        setCooldownNowMs(Date.now());
        speakSafeLandingPrompt(
          'Multiple unsuccessful PIN attempts detected. Keypad locked for fifteen seconds.'
        );
      } else {
        speakSafeLandingPrompt(
          'PIN verification failed. Please confirm your active code with the Admin Master.'
        );
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'PIN verification failed. Confirm the 8-digit PIN with your Admin Master.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFirstRunAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleaned = masterPinInput.replace(/\D/g, '');
    const confirmCleaned = setupPinConfirm.replace(/\D/g, '');
    if (cleaned.length < 6 || cleaned.length > 12) {
      playSystemLockSound('error');
      setErrorMsg('Master Admin PIN must be 6 to 12 numeric digits.');
      return;
    }
    if (cleaned !== confirmCleaned) {
      playSystemLockSound('error');
      setErrorMsg('Confirmation PIN does not match.');
      return;
    }
    setLoading(true);
    try {
      await setupFirstRunAdminPinClient(cleaned);
      playAccessGrantedChime();
      setMasterPinInput('');
      setSetupPinConfirm('');
      setShowMasterPin(false);
      setAdminConfig({
        masterEnvConfigured: false,
        adminClaimed: true,
        setupEnabled: false,
        pinInitialized: true,
      });
      markAdminSessionActive(true);
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg('Master Admin PIN configured. Generate an 8-digit trial PIN or enter the bench lab.');
    } catch (err: unknown) {
      playSystemLockSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to configure Master Admin PIN.');
    } finally {
      setLoading(false);
    }
  };

  const submitAdminMasterLogin = async (enterBenchDirectly = false) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const trimmed = masterPinInput.trim();
    if (!trimmed) {
      playSystemLockSound('error');
      setErrorMsg('Enter the Master Admin PIN.');
      masterPinInputRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      await loginAdminMasterPinClient(trimmed);
      playAccessGrantedChime();
      setMasterPinInput('');
      setShowMasterPin(false);
      markAdminSessionActive(true);
      if (enterBenchDirectly) {
        enterBenchAsAdmin();
        return;
      }
      try {
        const list = await fetchAdminTrialPinsList();
        setAdminTrials(list.trials);
      } catch {
        // Admin is authenticated even if initial trial list fetch hiccups
      }
      setSuccessMsg('Admin Master authenticated. Generate trial PINs below or click Enter Bench Lab.');
    } catch (err: unknown) {
      playSystemLockSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Incorrect Master Admin PIN.');
      void loadAdminConfigAndList();
    } finally {
      setLoading(false);
    }
  };

  const handleAdminMasterLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitAdminMasterLogin(false);
  };

  const handleChangeMasterPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanedNew = newPinInput.replace(/\D/g, '');
    const cleanedConfirm = newPinConfirm.replace(/\D/g, '');
    if (!currentPinInput.trim()) {
      playSystemLockSound('error');
      setErrorMsg('Enter your current Master Admin PIN.');
      return;
    }
    if (cleanedNew.length < 6 || cleanedNew.length > 12) {
      playSystemLockSound('error');
      setErrorMsg('New Master Admin PIN must be 6 to 12 numeric digits.');
      return;
    }
    if (cleanedNew !== cleanedConfirm) {
      playSystemLockSound('error');
      setErrorMsg('New Master Admin PIN confirmation does not match.');
      return;
    }
    setLoading(true);
    try {
      await changeAdminMasterPinClient(currentPinInput.trim(), cleanedNew);
      playAccessGrantedChime();
      setCurrentPinInput('');
      setNewPinInput('');
      setNewPinConfirm('');
      setShowChangePinForm(false);
      setSuccessMsg('Master Admin PIN updated. Earlier sessions have been invalidated.');
    } catch (err: unknown) {
      playSystemLockSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update Master Admin PIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleGeneratePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await generateAdminTrialPinClient({
        durationHours: trialDurationHours,
        unusedExpiryHours: 72,
        notes: trialNotes.trim() || undefined,
      });
      setGeneratedPinBanner({
        formattedPin: res.formattedPin,
        plainPin: res.plainPin,
        durationHours: res.trial.durationHours,
      });
      setTrialNotes('');
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg(
        `Issued ${res.formattedPin} (${formatTrialDurationLabel(res.trial.durationHours, 'full')} single-device trial PIN).`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate 8-digit trial PIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleRevoke = async (rec: ClientTrialPinRecord) => {
    const nextRevoked = rec.status !== 'REVOKED';
    setLoading(true);
    setErrorMsg(null);
    try {
      await revokeAdminTrialPinClient(
        rec.trialId,
        nextRevoked,
        nextRevoked ? 'Revoked by Admin Master' : undefined
      );
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg(nextRevoked ? 'Trial PIN revoked.' : 'Trial PIN restored.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update PIN status.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetDevice = async (trialId: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await resetAdminTrialDeviceClient(trialId);
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg('Device binding cleared (0/1). Ready for technician login.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset device binding.');
    } finally {
      setLoading(false);
    }
  };

  const handleLockAdmin = () => {
    playSystemLockSound('lock');
    void logoutAdminSessionClient();
    setAdminPinToken(null);
    markAdminSessionActive(false);
    setAdminTrials([]);
    setGeneratedPinBanner(null);
    setShowChangePinForm(false);
    setCurrentPinInput('');
    setNewPinInput('');
    setNewPinConfirm('');
    setSuccessMsg('Admin Master session locked and token revoked.');
    void loadAdminConfigAndList();
  };

  const handleCopyPin = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setSuccessMsg(`Copied PIN ${value} to clipboard.`);
    } catch {
      setErrorMsg('Clipboard unavailable in this browser.');
    }
  };

  const handleUseGeneratedPinInEntry = (plainPin: string) => {
    setPinDigits(plainPin);
    setActiveTab('PIN_ENTRY');
    setErrorMsg(null);
    setSuccessMsg('PIN loaded. Click "Verify PIN & Enter Bench Lab" to start the timed session.');
  };

  const pinSlots = Array.from({ length: 8 }, (_, idx) => pinDigits[idx] ?? '');
  const isExpiredOrRevoked = accessMode === 'TRIAL_EXPIRED' || accessMode === 'TRIAL_REVOKED';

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
              onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'PIN_GATE' && activeTab === 'PIN_ENTRY' ? 'text-white underline decoration-[#155EEF] decoration-2' : ''
              }`}
            >
              PIN Entry
            </button>
            <a
              href="#bench-modules"
              onClick={() => playCockpitTabDetent()}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
            >
              Studios &amp; Modules
            </a>
            <button
              type="button"
              onClick={() => handleEnterLaboratoryToPinGate('ADMIN_MASTER')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'PIN_GATE' && activeTab === 'ADMIN_MASTER' ? 'text-[#7CB3FF] underline decoration-[#155EEF] decoration-2' : ''
              }`}
            >
              Admin Master
            </button>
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
                onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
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
                  setActiveTab((prev) => (prev === 'ADMIN_MASTER' ? 'PIN_ENTRY' : 'ADMIN_MASTER'));
                }}
                className="whitespace-nowrap shrink-0 rounded-md border border-[#1C2E54] bg-[#0D162B] px-2.5 sm:px-4 py-2 text-xs font-semibold text-[#F1F5FB] transition-colors hover:border-[#155EEF] hover:bg-[#12203E] cursor-pointer min-h-[40px]"
              >
                {activeTab === 'ADMIN_MASTER' ? 'Technician PIN' : 'Admin Master'}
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
                  PIN-authenticated virtual laboratory workstation.
                </p>

                {/* Primary Enter Laboratory + Welcome Audio Fallback + Skip Intro Row */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    data-testid="enter-laboratory-btn"
                    onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                    className="aelp-enter-cta inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-lg px-6 py-3 font-hud text-sm font-bold uppercase tracking-[0.12em] cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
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
                        'Welcome to AutoElectric Lab Pro. Your intelligent automotive electronics bench laboratory is ready.'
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
                    onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg border border-[#1C2E54] bg-[#080F20]/95 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#9EB0C9] hover:border-[#C5D0E0]/60 hover:text-white transition-colors cursor-pointer"
                  >
                    <span>Skip Introduction</span>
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
                    <span className="text-[#7CB3FF] font-semibold">PIN AUTH REQUIRED</span>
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

        {/* Asymmetric Two-Column Hero & PIN Gate (Revealed upon clicking ENTER LABORATORY) */}
        <section
          id="pin-verification-gate"
          className={
            landingStage === 'PIN_GATE'
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start'
              : 'hidden'
          }
        >
          {/* Left Column: Introduction & Strict Access Policy */}
          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: 'easeOut' }}
            className="lg:col-span-6 space-y-6 pt-1"
          >
            <p className="text-xs font-medium text-[#9EB0C9] tracking-wide">
              RAMTi · Electrical Lab Pro · Remastered Executive Edition · PIN-Gated Workstation
            </p>

            <h1
              className="font-hud font-bold tracking-tight text-[#F1F5FB] leading-[1.08]"
              style={{
                fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)',
                textWrap: 'balance',
              }}
            >
              Verify Your Access PIN to Enter the Bench Lab
            </h1>

            <p className="max-w-[58ch] text-base text-[#9EB0C9] leading-relaxed">
              Entry into RAMTi Electrical Lab Pro Remastered Executive Edition is restricted. Technicians require an 8-digit verification PIN issued by the Admin Master (or verified Google Sign-In) before accessing the programmable ECU power supply, Modified Nodal Analysis circuit solver, oscilloscope, 3D harness twin, PCB optical scanner, and diagnostic reports.
            </p>

            {/* Hairline Key-Value Policy Table (Zero Cards-Within-Cards) */}
            <div className="border-t border-[#1C2E54] pt-5 space-y-3.5 text-sm">
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#1C2E54]/70 pb-3">
                <span className="font-medium text-[#9EB0C9]">Access Rule</span>
                <span className="font-mono text-xs sm:text-sm text-[#F1F5FB]">
                  Verified 8-digit Admin PIN required prior to entry
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#1C2E54]/70 pb-3">
                <span className="font-medium text-[#9EB0C9]">Trial Window</span>
                <span className="font-mono text-xs sm:text-sm text-[#F1F5FB] tabular-nums">
                  3h–6h or 30d / 3m / 6m / 1y from first login
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#1C2E54]/70 pb-3">
                <span className="font-medium text-[#9EB0C9]">Workstation Lock</span>
                <span className="font-mono text-xs sm:text-sm text-[#F1F5FB] tabular-nums">
                  Single device limit ({workstationId.slice(0, 14)}...)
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
            <div
              data-testid="landing-status-badge"
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs backdrop-blur-md transition-colors ${
                isExpiredOrRevoked
                  ? 'border-[#FF4D62]/60 bg-[#2C1219]/90 text-[#FFD5DC]'
                  : isAdminUnlocked
                    ? 'border-[#20D997]/60 bg-[#0A2620]/90 text-[#B8F5DF]'
                    : 'border-[#1C2E54] bg-[#0D162B]/90 text-[#F1F5FB]'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                {isExpiredOrRevoked ? (
                  <AlertTriangle className="h-4 w-4 text-[#FF4D62] shrink-0" aria-hidden="true" />
                ) : isAdminUnlocked ? (
                  <Unlock className="h-4 w-4 text-[#20D997] shrink-0" aria-hidden="true" />
                ) : (
                  <Lock className="h-4 w-4 text-[#FFB547] shrink-0" aria-hidden="true" />
                )}
                <span>
                  {accessMode === 'TRIAL_REVOKED'
                    ? 'Bench Lab Locked · Trial PIN Revoked'
                    : accessMode === 'TRIAL_EXPIRED'
                      ? 'Bench Lab Locked · Trial Session Expired'
                      : isAdminUnlocked
                        ? 'Admin Master Verified · Ready to Enter Bench Lab'
                        : 'Bench Lab Locked · Verification Required'}
                </span>
              </span>
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#C5D0E0] tabular-nums">
                {trialRecord?.maskedPin ? trialRecord.maskedPin : 'AES/SHA-256'}
              </span>
            </div>

            {/* Instant Google Account Sign-In with Firestore Cloud Sync */}
            <div className="space-y-2">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => {
                  setErrorMsg(null);
                  clearAuthError();
                  void signInWithGoogle();
                }}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#1C2E54] bg-[#0D162B] px-4 py-2.5 text-sm font-semibold text-[#F1F5FB] hover:bg-[#12203E] hover:border-[#155EEF] disabled:opacity-60 transition cursor-pointer"
              >
                <LogIn className={`h-4 w-4 ${isSigningIn ? 'animate-pulse text-[#20D997]' : 'text-[#155EEF]'}`} aria-hidden="true" />
                <span>
                  {isSigningIn
                    ? 'Processing Google Sign-In...'
                    : 'Sign in with Google · Enter Bench Lab & Cloud Sync'}
                </span>
              </button>
              {authError && (
                <div
                  role="status"
                  data-testid="google-signin-inline-status"
                  className="rounded-md border border-[#CF6464]/55 bg-[#2C181A]/90 px-3 py-2 text-[11.5px] text-[#F2D5D5] flex items-start gap-2"
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-[#CF6464] shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-snug">{authError}</span>
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px] font-mono text-[#6C809E]">
                <span className="h-px flex-1 bg-[#1C2E54]" />
                <span>OR USE 8-DIGIT PIN / ADMIN MASTER</span>
                <span className="h-px flex-1 bg-[#1C2E54]" />
              </div>
            </div>

            {/* Segmented Mode Tabs (Technician PIN & Admin Master) */}
            <div
              role="tablist"
              aria-label="Verification method"
              className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#1C2E54] bg-[#05070D] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'PIN_ENTRY'}
                onClick={() => {
                  setActiveTab('PIN_ENTRY');
                  setErrorMsg(null);
                }}
                className={`min-h-[40px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === 'PIN_ENTRY'
                    ? 'bg-[#102B68] text-white border border-[#155EEF]'
                    : 'text-[#6C809E] hover:text-[#F1F5FB]'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5 text-[#7CB3FF]" aria-hidden="true" />
                <span>Technician PIN</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ADMIN_MASTER'}
                onClick={() => {
                  setActiveTab('ADMIN_MASTER');
                  setErrorMsg(null);
                  void loadAdminConfigAndList();
                }}
                className={`min-h-[40px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === 'ADMIN_MASTER'
                    ? 'bg-[#102B68] text-[#7CB3FF] border border-[#155EEF]'
                    : 'text-[#6C809E] hover:text-[#F1F5FB]'
                }`}
              >
                {isAdminUnlocked ? (
                  <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Admin Master</span>
              </button>
            </div>

            {/* Feedback & Lock Alerts */}
            {(lockNotice || errorMsg || authError) && (
              <div
                role="alert"
                className="rounded-lg border border-[#CF6464]/60 bg-[#2C181A] px-3.5 py-2.5 text-xs text-[#F2D5D5] space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="h-4 w-4 text-[#CF6464] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span className="leading-relaxed">{errorMsg || authError || lockNotice}</span>
                </div>

                {!errorMsg &&
                  authErrorDetails?.code === 'auth/unauthorized-domain' &&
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
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-[#4D9A78]/55 bg-[#152822] px-3.5 py-2.5 text-xs text-[#CBE8DA]"
              >
                <CheckCircle2 className="h-4 w-4 text-[#4D9A78] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* TAB 1: TECHNICIAN 8-DIGIT PIN ENTRY */}
            {activeTab === 'PIN_ENTRY' && (
              <form onSubmit={handleVerifyPinAndEnter} className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <label
                      htmlFor="landing-pin-input"
                      className="block text-sm font-semibold text-[#F0F0ED]"
                    >
                      8-Digit Access PIN
                    </label>
                    <p className="text-xs text-[#AEB9C4] mt-0.5">
                      Type on your keyboard, paste XXXX-XXXX, or tap the numeric keypad below.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid="toggle-show-technician-pin-btn"
                      onClick={() => setShowTechnicianPin((v) => !v)}
                      aria-pressed={showTechnicianPin}
                      className="inline-flex items-center gap-1 rounded-md border border-[#1C2E54] bg-[#05070D] px-2 py-1 font-mono text-[10.5px] font-semibold text-[#F1F5FB] hover:border-[#155EEF] cursor-pointer"
                    >
                      {showTechnicianPin ? (
                        <EyeOff className="h-3.5 w-3.5 text-[#7CB3FF]" />
                      ) : (
                        <Eye className="h-3.5 w-3.5 text-[#7CB3FF]" />
                      )}
                      <span>{showTechnicianPin ? 'Hide PIN' : 'Show PIN'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoicePromptsEnabled((v) => !v)}
                      aria-pressed={voicePromptsEnabled}
                      title={voicePromptsEnabled ? 'Mute PIN voice guidance' : 'Enable PIN voice guidance'}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10.5px] font-semibold cursor-pointer ${
                        voicePromptsEnabled
                          ? 'border-[#155EEF]/70 bg-[#102B68]/70 text-[#7CB3FF]'
                          : 'border-[#1C2E54] bg-[#05070D] text-[#6C809E]'
                      }`}
                    >
                      {voicePromptsEnabled ? (
                        <Volume2 className="h-3.5 w-3.5" />
                      ) : (
                        <VolumeX className="h-3.5 w-3.5" />
                      )}
                      <span>Voice</span>
                    </button>
                  </div>
                </div>

                {/* Accessible Text Alternative for Voice Guidance & Failed-Attempt Status */}
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center justify-between gap-2 rounded-md border border-[#1C2E54] bg-[#05070D]/95 px-3 py-1.5 font-mono text-[10.5px] text-[#9EB0C9]"
                >
                  <span className="truncate">{voiceStatusCaption}</span>
                  {failedPinAttempts > 0 && (
                    <span className="shrink-0 text-[#FFB547] font-bold tabular-nums">
                      {pinCooldownRemainingSec > 0
                        ? `LOCK ${pinCooldownRemainingSec}s`
                        : `Attempts: ${failedPinAttempts}/5`}
                    </span>
                  )}
                </div>

                {/* 8-Slot Segmented Readout with Show/Hide PIN Masking */}
                <div
                  className="grid grid-cols-9 items-center gap-1.5"
                  onClick={() => pinInputRef.current?.focus()}
                >
                  {pinSlots.slice(0, 4).map((digit, i) => (
                    <motion.div
                      key={i}
                      animate={
                        shouldReduceMotion
                          ? undefined
                          : digit
                            ? { scale: [1, 1.04, 1] }
                            : undefined
                      }
                      transition={{ duration: 0.14 }}
                      className={`flex h-12 items-center justify-center rounded-lg border font-mono text-xl font-bold tabular-nums transition-all backdrop-blur-sm ${
                        digit
                          ? 'border-[#155EEF] bg-[#102B68] text-white shadow-[0_0_12px_rgba(21,94,239,0.28)]'
                          : 'border-[#1C2E54] bg-[#05070D]/90 text-[#6C809E]'
                      }`}
                    >
                      {digit ? (showTechnicianPin ? digit : '●') : '•'}
                    </motion.div>
                  ))}
                  <div className="flex items-center justify-center font-mono text-lg text-[#6C809E]">
                    —
                  </div>
                  {pinSlots.slice(4, 8).map((digit, i) => (
                    <motion.div
                      key={i + 4}
                      animate={
                        shouldReduceMotion
                          ? undefined
                          : digit
                            ? { scale: [1, 1.04, 1] }
                            : undefined
                      }
                      transition={{ duration: 0.14 }}
                      className={`flex h-12 items-center justify-center rounded-lg border font-mono text-xl font-bold tabular-nums transition-all backdrop-blur-sm ${
                        digit
                          ? 'border-[#155EEF] bg-[#102B68] text-white shadow-[0_0_12px_rgba(21,94,239,0.28)]'
                          : 'border-[#1C2E54] bg-[#05070D]/90 text-[#6C809E]'
                      }`}
                    >
                      {digit ? (showTechnicianPin ? digit : '●') : '•'}
                    </motion.div>
                  ))}
                </div>

                {/* Direct Keyboard / Paste Input */}
                <input
                  id="landing-pin-input"
                  ref={pinInputRef}
                  type={showTechnicianPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  disabled={pinCooldownRemainingSec > 0}
                  value={pinDigits}
                  onChange={(e) => {
                    const next = e.target.value.replace(/\D/g, '').slice(0, 8);
                    if (next.length > pinDigits.length) {
                      playPinKeypadClick('digit');
                    } else if (next.length < pinDigits.length) {
                      playPinKeypadClick('backspace');
                    }
                    setPinDigits(next);
                    setErrorMsg(null);
                  }}
                  placeholder="Enter or paste 8-digit PIN (e.g. 48291736)"
                  className="w-full rounded-lg border border-[#1C2E54] bg-[#05070D]/95 px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#F1F5FB] placeholder:text-[#6C809E] focus:border-[#155EEF] focus:outline-none backdrop-blur-sm"
                />

                {/* Tactile 3x4 Glass Keypad */}
                <div className="grid grid-cols-3 gap-2">
                  {KEYPAD_KEYS.map((key) => (
                    <motion.button
                      key={key.value}
                      type="button"
                      aria-label={key.aria}
                      whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
                      transition={{ duration: 0.08 }}
                      onClick={() => handleKeypadPress(key.value)}
                      className={`min-h-[46px] rounded-lg border font-mono text-sm font-semibold transition-all cursor-pointer flex items-center justify-center backdrop-blur-sm ${
                        key.value === 'CLEAR' || key.value === 'BACKSPACE'
                          ? 'border-[#1C2E54] bg-[#080F20] text-[#9EB0C9] hover:border-[#FFB547]/70 hover:text-[#FFB547]'
                          : 'border-[#1C2E54] bg-[#0D162B] text-[#F1F5FB] hover:border-[#155EEF] hover:bg-[#12203E]'
                      }`}
                    >
                      {key.value === 'BACKSPACE' ? (
                        <Delete className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        key.label
                      )}
                    </motion.button>
                  ))}
                </div>

                {/* Workstation Label + Submit */}
                <div className="space-y-3 pt-1">
                  <label className="block">
                    <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[#9EB0C9]">
                      <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Workstation Name (Single-Device Binding)</span>
                    </span>
                    <input
                      type="text"
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      maxLength={80}
                      className="w-full rounded-md border border-[#1C2E54] bg-[#05070D] px-3 py-2 text-xs text-[#F1F5FB] focus:border-[#155EEF] focus:outline-none"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={loading || pinDigits.length !== 8}
                    className="w-full min-h-[48px] rounded-md bg-[#155EEF] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#256FF5] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(21,94,239,0.28)]"
                  >
                    <span>
                      {loading ? 'Verifying PIN...' : 'Verify PIN & Enter Bench Lab'}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setSuccessMsg(null);
                        setActiveTab('ADMIN_MASTER');
                      }}
                      className="text-xs text-[#9EB0C9] hover:text-[#7CB3FF] transition-colors cursor-pointer"
                    >
                      Have a Master Admin PIN?{' '}
                      <span className="underline text-[#7CB3FF] font-medium">
                        Switch to Admin Master Login
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* TAB 2: ADMIN MASTER CONSOLE */}
            {activeTab === 'ADMIN_MASTER' && (
              <div className="space-y-4">
                {!isAdminUnlocked ? (
                  adminConfig === null ? (
                    adminConfigError ? (
                      <div className="space-y-3 rounded-md border border-[#CF6464]/60 bg-[#2C181A] p-4">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#F2D5D5]">
                          <AlertTriangle className="h-4 w-4 text-[#CF6464] shrink-0" aria-hidden="true" />
                          <span>Unable to Load Admin PIN Status</span>
                        </div>
                        <p className="text-xs text-[#F2D5D5]/90 leading-relaxed">{adminConfigError}</p>
                        <button
                          type="button"
                          onClick={() => void loadAdminConfigAndList()}
                          disabled={adminConfigLoading}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#CF6464]/60 bg-[#111820] px-3 py-1.5 font-mono text-xs font-semibold text-[#F2D5D5] hover:bg-[#202B35] cursor-pointer"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${adminConfigLoading ? 'animate-spin' : ''}`} />
                          <span>Retry Server Check</span>
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-md border border-[#384550] bg-[#111820] px-4 py-5 text-center font-mono text-xs text-[#AEB9C4]">
                        Checking server Master Admin PIN status...
                      </div>
                    )
                  ) : adminConfig.setupEnabled && !adminConfig.pinInitialized ? (
                    <form onSubmit={handleFirstRunAdminSetup} className="space-y-3.5">
                      <div>
                        <h2 className="text-sm font-semibold text-[#B58A58]">
                          First-Run Master Admin PIN Setup
                        </h2>
                        <p className="text-xs text-[#AEB9C4] mt-1">
                          No Master Admin PIN has been claimed on this server yet. Choose a 6–12 digit Master PIN so you can generate 3h–1y trial PINs for technicians.
                        </p>
                      </div>
                      <div
                        role="status"
                        aria-live="polite"
                        className="flex items-center justify-between gap-2 rounded-md border border-[#1C2E54] bg-[#05070D]/95 px-3 py-1.5 font-mono text-[10.5px] text-[#9EB0C9]"
                      >
                        <span>
                          {masterPinInput.length > 0
                            ? `PIN Digits Entered: ${masterPinInput.length}/12`
                            : 'Enter 6–12 numeric digits to claim Master PIN'}
                        </span>
                        <span className={masterPinInput.length >= 6 && masterPinInput === setupPinConfirm ? 'text-[#20D997] font-bold' : 'text-[#7CB3FF]'}>
                          {masterPinInput.length >= 6 ? 'VALID LENGTH' : '6+ DIGITS'}
                        </span>
                      </div>
                      <div className="space-y-2.5">
                        <div className="relative">
                          <input
                            type={showMasterPin ? 'text' : 'password'}
                            name="vecl-admin-setup-pin"
                            inputMode="numeric"
                            autoComplete="new-password"
                            value={masterPinInput}
                            onChange={(e) => {
                              setMasterPinInput(e.target.value.replace(/\D/g, '').slice(0, 12));
                              setErrorMsg(null);
                            }}
                            placeholder="Choose Master Admin PIN (6–12 digits)"
                            className="w-full rounded-md border border-[#384550] bg-[#111820] pl-3.5 pr-10 py-2.5 font-mono text-sm text-[#F0F0ED] placeholder:text-[#8795A2] focus:border-[#B58A58] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowMasterPin((v) => !v)}
                            aria-label={showMasterPin ? 'Hide Master PIN' : 'Show Master PIN'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
                          >
                            {showMasterPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        <input
                          type={showMasterPin ? 'text' : 'password'}
                          name="vecl-admin-setup-pin-confirm"
                          inputMode="numeric"
                          autoComplete="new-password"
                          value={setupPinConfirm}
                          onChange={(e) => {
                            setSetupPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 12));
                            setErrorMsg(null);
                          }}
                          placeholder="Confirm Master Admin PIN"
                          className="w-full rounded-md border border-[#384550] bg-[#111820] px-3.5 py-2.5 font-mono text-sm text-[#F0F0ED] placeholder:text-[#8795A2] focus:border-[#B58A58] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full min-h-[46px] rounded-md bg-[#B58A58] px-4 py-2.5 text-sm font-bold text-[#111820] transition-colors hover:bg-[#C69B69] disabled:opacity-50 cursor-pointer"
                      >
                        {loading ? 'Saving Master PIN...' : 'Claim Master Admin PIN'}
                      </button>
                    </form>
                  ) : !adminConfig.pinInitialized ? (
                    <div className="space-y-3 rounded-md border border-[#D2A052]/55 bg-[#262016] p-4">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#D2A052]">
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Master Admin PIN Not Configured</span>
                      </div>
                      <p className="text-xs text-[#F0F0ED] leading-relaxed">
                        First-run web PIN setup is disabled in this environment and no server Master Admin PIN secret is configured yet. Set the Master Admin PIN in your server environment settings and restart the server.
                      </p>
                      <button
                        type="button"
                        onClick={() => void loadAdminConfigAndList()}
                        disabled={adminConfigLoading}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#D2A052]/60 bg-[#111820] px-3 py-1.5 font-mono text-xs font-semibold text-[#D2A052] hover:bg-[#202B35] cursor-pointer"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${adminConfigLoading ? 'animate-spin' : ''}`} />
                        <span>Re-check Server Config</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleAdminMasterLogin} className="space-y-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-semibold text-[#F0F0ED]">
                            Admin Master Verification
                          </h2>
                          <p className="text-xs text-[#AEB9C4] mt-1">
                            Enter the Master Admin PIN to issue 8-digit trial PINs (3h to 1 year) or open the bench lab directly as administrator.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowMasterPin((v) => !v)}
                          aria-pressed={showMasterPin}
                          className="shrink-0 inline-flex items-center gap-1 rounded-md border border-[#1C2E54] bg-[#05070D] px-2 py-1 font-mono text-[10.5px] font-semibold text-[#F1F5FB] hover:border-[#155EEF] cursor-pointer"
                        >
                          {showMasterPin ? (
                            <EyeOff className="h-3.5 w-3.5 text-[#7CB3FF]" />
                          ) : (
                            <Eye className="h-3.5 w-3.5 text-[#7CB3FF]" />
                          )}
                          <span>{showMasterPin ? 'Hide PIN' : 'Show PIN'}</span>
                        </button>
                      </div>

                      {adminConfig.envPinPolicyError && (
                        <div className="rounded-md border border-[#D2A052]/55 bg-[#262016] p-3 text-xs text-[#F0DFBE] leading-relaxed space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-[#D2A052]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Strict Production Secret Policy Notice</span>
                          </div>
                          <p>
                            {adminConfig.envPinPolicyError === 'ADMIN_ENV_PIN_TOO_WEAK'
                              ? 'Your server Master Admin PIN secret is shorter than the 10-character minimum required in strict production mode. Update your Master Admin PIN secret to at least 10 characters (or disable strict secrets mode) and restart the server.'
                              : 'Your server signing secret is missing or under 32 characters in strict production mode. Configure a 32+ character signing secret (or disable strict secrets mode) and restart the server.'}
                          </p>
                        </div>
                      )}

                      {/* Live Visual Master PIN Input Indicator Strip */}
                      <div
                        data-testid="master-pin-indicator"
                        className="space-y-2 rounded-lg border border-[#1C2E54] bg-[#05070D]/95 p-3"
                        onClick={() => masterPinInputRef.current?.focus()}
                      >
                        <div
                          role="status"
                          aria-live="polite"
                          className="flex items-center justify-between gap-2 font-mono text-[10.5px]"
                        >
                          <span className="text-[#9EB0C9]">
                            {masterPinInput.trim().length > 0
                              ? `Master PIN input active (${masterPinInput.length} chars entered)`
                              : 'Type or paste Master Admin PIN below'}
                          </span>
                          <span
                            className={`font-bold tabular-nums ${
                              masterPinInput.trim().length >= 10
                                ? 'text-[#20D997]'
                                : masterPinInput.trim().length > 0
                                  ? 'text-[#7CB3FF]'
                                  : 'text-[#6C809E]'
                            }`}
                          >
                            {masterPinInput.trim().length > 0
                              ? `${masterPinInput.trim().length} CHARS · READY`
                              : 'EMPTY'}
                          </span>
                        </div>
                        <div className="grid grid-cols-12 gap-1">
                          {Array.from({ length: 12 }, (_, idx) => {
                            const ch = masterPinInput[idx] ?? '';
                            const filled = Boolean(ch);
                            return (
                              <div
                                key={idx}
                                className={`flex h-9 items-center justify-center rounded border font-mono text-sm font-bold tabular-nums transition-all ${
                                  filled
                                    ? 'border-[#155EEF] bg-[#102B68] text-white shadow-[0_0_8px_rgba(21,94,239,0.28)]'
                                    : 'border-[#1C2E54] bg-[#080F20] text-[#4E617E]'
                                }`}
                              >
                                {filled ? (showMasterPin ? ch : '●') : '•'}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="relative">
                        <input
                          ref={masterPinInputRef}
                          type={showMasterPin ? 'text' : 'password'}
                          name="vecl-admin-master-pin"
                          autoComplete="off"
                          spellCheck={false}
                          value={masterPinInput}
                          onChange={(e) => {
                            setMasterPinInput(e.target.value);
                            setErrorMsg(null);
                          }}
                          placeholder="Enter Master Admin PIN"
                          className="w-full rounded-md border border-[#1C2E54] bg-[#05070D] pl-3.5 pr-20 py-2.5 font-mono text-sm text-[#F1F5FB] placeholder:text-[#6C809E] focus:border-[#155EEF] focus:outline-none"
                        />
                        {masterPinInput.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setMasterPinInput('');
                              setErrorMsg(null);
                              masterPinInputRef.current?.focus();
                            }}
                            className="absolute right-10 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 font-mono text-[10px] text-[#9EB0C9] hover:text-white cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowMasterPin((v) => !v)}
                          aria-label={showMasterPin ? 'Hide Master PIN' : 'Show Master PIN'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9EB0C9] hover:text-white cursor-pointer"
                        >
                          {showMasterPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>

                      {errorMsg && (
                        <div
                          role="alert"
                          data-testid="master-pin-inline-error"
                          className="rounded-md border border-[#CF6464]/60 bg-[#2C181A] px-3 py-2 text-xs text-[#F2D5D5] flex items-start gap-2"
                        >
                          <AlertTriangle className="h-4 w-4 text-[#CF6464] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{errorMsg}</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="submit"
                          disabled={loading || !masterPinInput.trim()}
                          className="w-full min-h-[46px] rounded-md bg-[#155EEF] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#256FF5] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {loading ? 'Verifying...' : 'Unlock Admin Generator'}
                        </button>
                        <button
                          type="button"
                          disabled={loading || !masterPinInput.trim()}
                          onClick={() => void submitAdminMasterLogin(true)}
                          className="w-full min-h-[46px] rounded-md border border-[#20D997]/65 bg-[#0A2620] px-4 py-2.5 text-sm font-bold text-[#B8F5DF] transition-colors hover:bg-[#0F352D] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <span>Login &amp; Enter Lab</span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </form>
                  )
                ) : (
                  <div className="space-y-4">
                    {/* Admin Quick Entry + Lock Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C2E54]">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[#20D997]">
                        <Unlock className="h-4 w-4" aria-hidden="true" />
                        <span>Admin Master Verified</span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            playAccessGrantedChime();
                            enterBenchAsAdmin();
                          }}
                          className="min-h-[38px] rounded-md bg-[#155EEF] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#256FF5] cursor-pointer flex items-center gap-1.5"
                        >
                          <span>Enter Bench Lab</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {!adminConfig?.masterEnvConfigured && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowChangePinForm((v) => !v);
                              setErrorMsg(null);
                            }}
                            className="min-h-[38px] rounded-md border border-[#1C2E54] bg-[#0D162B] px-3 py-1.5 text-xs font-medium text-[#7CB3FF] hover:border-[#155EEF] cursor-pointer"
                          >
                            {showChangePinForm ? 'Cancel PIN Change' : 'Change PIN'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleLockAdmin}
                          className="min-h-[38px] rounded-md border border-[#1C2E54] bg-[#0D162B] px-3 py-1.5 text-xs font-medium text-[#9EB0C9] hover:text-white cursor-pointer"
                        >
                          Lock
                        </button>
                      </div>
                    </div>

                    {showChangePinForm && !adminConfig?.masterEnvConfigured && (
                      <form
                        onSubmit={handleChangeMasterPin}
                        className="rounded-lg border border-[#155EEF]/55 bg-[#05070D] p-3.5 space-y-2.5"
                      >
                        <div className="text-xs font-semibold text-[#7CB3FF]">
                          Update Claimed Master Admin PIN
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="password"
                            value={currentPinInput}
                            onChange={(e) => setCurrentPinInput(e.target.value)}
                            placeholder="Current PIN"
                            className="rounded-md border border-[#1C2E54] bg-[#080F20] px-3 py-2 font-mono text-xs text-[#F1F5FB] focus:border-[#155EEF] focus:outline-none"
                          />
                          <input
                            type="password"
                            inputMode="numeric"
                            value={newPinInput}
                            onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
                            placeholder="New PIN (6–12 digits)"
                            className="rounded-md border border-[#1C2E54] bg-[#080F20] px-3 py-2 font-mono text-xs text-[#F1F5FB] focus:border-[#155EEF] focus:outline-none"
                          />
                          <input
                            type="password"
                            inputMode="numeric"
                            value={newPinConfirm}
                            onChange={(e) => setNewPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 12))}
                            placeholder="Confirm new PIN"
                            className="rounded-md border border-[#1C2E54] bg-[#080F20] px-3 py-2 font-mono text-xs text-[#F1F5FB] focus:border-[#155EEF] focus:outline-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={loading}
                          className="min-h-[36px] rounded-md bg-[#155EEF] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#256FF5] disabled:opacity-50 cursor-pointer"
                        >
                          {loading ? 'Updating PIN...' : 'Save New Master PIN'}
                        </button>
                      </form>
                    )}

                    {/* Issue New 8-Digit Trial PIN */}
                    <form onSubmit={handleGeneratePin} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#F1F5FB]">
                          Generate 8-Digit Technician PIN
                        </span>
                        <span className="text-[11px] font-mono text-[#9EB0C9]">
                          Single device · Starts on login
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        {TRIAL_DURATION_PRESETS.map((preset) => (
                          <button
                            key={preset.hours}
                            type="button"
                            onClick={() => setTrialDurationHours(preset.hours)}
                            title={preset.fullLabel}
                            className={`min-h-[38px] rounded-md border px-2 font-mono text-xs font-bold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                              trialDurationHours === preset.hours
                                ? 'border-[#155EEF] bg-[#102B68] text-white'
                                : 'border-[#1C2E54] bg-[#05070D] text-[#9EB0C9] hover:text-white'
                            }`}
                          >
                            {preset.fullLabel}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={trialNotes}
                          onChange={(e) => setTrialNotes(e.target.value)}
                          placeholder="Technician / Bay note (optional)"
                          maxLength={100}
                          className="flex-1 rounded-md border border-[#1C2E54] bg-[#05070D] px-3 py-2 text-xs text-[#F1F5FB] placeholder:text-[#6C809E] focus:border-[#155EEF] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={loading}
                          className="min-h-[40px] rounded-md bg-[#155EEF] px-4 py-2 text-xs font-bold text-white hover:bg-[#256FF5] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Issue PIN</span>
                        </button>
                      </div>
                    </form>

                    {/* Newly Issued PIN Readout */}
                    {generatedPinBanner && (
                      <div className="rounded-lg border border-[#155EEF]/70 bg-[#102B68]/55 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between text-xs text-[#C5D0E0]">
                          <span>
                            Issued {formatTrialDurationLabel(generatedPinBanner.durationHours, 'full')} PIN
                          </span>
                          <span className="font-mono">Single Device Only</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-2xl font-bold tracking-wider text-white tabular-nums">
                            {generatedPinBanner.formattedPin}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleCopyPin(generatedPinBanner.formattedPin)}
                              className="min-h-[36px] rounded-md border border-[#1C2E54] bg-[#0D162B] px-3 py-1.5 text-xs font-medium text-[#F1F5FB] hover:border-[#155EEF] cursor-pointer flex items-center gap-1.5"
                            >
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUseGeneratedPinInEntry(generatedPinBanner.plainPin)
                              }
                              className="min-h-[36px] rounded-md bg-[#155EEF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#256FF5] cursor-pointer"
                            >
                              Use PIN
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Issued Trial PINs List */}
                    <div className="space-y-2 border-t border-[#384550] pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#F0F0ED]">
                          Issued Trial PIN Registry ({adminTrials.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => void loadAdminConfigAndList()}
                          className="text-xs text-[#B58A58] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          <span>Refresh</span>
                        </button>
                      </div>

                      {adminTrials.length === 0 ? (
                        <p className="text-xs text-[#AEB9C4] py-2">
                          No 8-digit trial PINs issued yet.
                        </p>
                      ) : (
                        <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                          {adminTrials.slice(0, 10).map((rec) => (
                            <div
                              key={rec.trialId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#384550] bg-[#111820] px-3 py-2 text-xs font-mono tabular-nums"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-[#F0F0ED]">{rec.maskedPin}</span>
                                  <span className="text-[#AEB9C4]">
                                    {formatTrialDurationLabel(rec.durationHours, 'short')}
                                  </span>
                                  <span
                                    className={
                                      rec.status === 'ACTIVE'
                                        ? 'text-[#4D9A78]'
                                        : rec.status === 'UNUSED'
                                          ? 'text-[#6D9FC4]'
                                          : 'text-[#CF6464]'
                                    }
                                  >
                                    {rec.status}
                                  </span>
                                </div>
                                <div className="text-[10.5px] text-[#8795A2] font-body truncate">
                                  {rec.notes || rec.boundDeviceLabel || 'Unbound'} · Exp:{' '}
                                  {formatShortTime(rec.expiresAtMs)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 font-body">
                                {rec.boundDeviceId && (
                                  <button
                                    type="button"
                                    onClick={() => void handleResetDevice(rec.trialId)}
                                    className="rounded border border-[#384550] bg-[#202B35] px-2 py-1 text-[11px] text-[#F0F0ED] hover:border-[#B58A58] cursor-pointer flex items-center gap-1"
                                    title="Reset single-device binding"
                                  >
                                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                    <span>Reset</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleToggleRevoke(rec)}
                                  className="rounded border border-[#384550] bg-[#202B35] px-2 py-1 text-[11px] text-[#CF6464] hover:border-[#CF6464] cursor-pointer"
                                >
                                  {rec.status === 'REVOKED' ? 'Restore' : 'Revoke'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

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
                Side-by-side diagnostic studios and 15 flat-vector hardware modules unlocked upon Admin PIN verification.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-[#9EB0C9]">
              <Clock className="h-3.5 w-3.5 text-[#155EEF]" aria-hidden="true" />
              <span>Full Pro access active for assigned duration (3h–1y) once verified</span>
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
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="scenario_lookup"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="ai_diagnostic_studio"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="bench_fault_isolation"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="harness_ecu_pinouts"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="pcb_scanners"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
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
