/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  AdminTrialAuditSummary,
  ClientTrialAuditEvent,
  ClientTrialPinRecord,
  fetchAdminTrialPinsList,
  fetchTrialDeviceStatus,
  getAdminPinToken,
  PublicTrialDeviceUsage,
  redeemTrialPinClient,
  setActiveTrialToken,
  setAdminPinToken,
  subscribeAdminSessionChanges,
  subscribeTrialLockEvents,
} from '../services/trialPinClientService';
import { useAuth } from './AuthContext';
import { isVerifiedOwnerEmail, isVerifiedSuperAdminEmail } from '../constants/branding';
import {
  type ExecutiveUserProfile,
  fetchExecutiveMe,
} from '../services/executiveAuthClientService';

export type AccessCapabilityMode =
  | 'ADMIN'
  | 'TRIAL_ACTIVE'
  | 'TRIAL_EXPIRED'
  | 'TRIAL_REVOKED'
  | 'UNLICENSED';

export type AccessModalTab = 'TRIAL_PIN' | 'ADMIN_GEN';

interface TrialAccessContextValue {
  accessReady: boolean;
  accessMode: AccessCapabilityMode;
  trialRecord: ClientTrialPinRecord | null;
  expiresAtMs: number | null;
  remainingSeconds: number | null;
  isLowTimeWarning: boolean;
  activeDeviceCount: number;
  activeTotalActivations: number;
  activeUsageHistory: PublicTrialDeviceUsage[];
  hasActiveProAccess: boolean;
  isBenchEntryAuthorized: boolean;
  canUseAi: boolean;
  canUseExports: boolean;
  isAdminUnlocked: boolean;
  isMasterAdminOrOwner: boolean;
  isSuperAdmin: boolean;
  executiveProfile: ExecutiveUserProfile | null;
  refreshExecutiveRole: () => Promise<void>;
  adminAuditTrials: ClientTrialPinRecord[];
  adminAuditLog: ClientTrialAuditEvent[];
  adminAuditSummary: AdminTrialAuditSummary | null;
  adminAuditServerSkewMs: number;
  adminAuditLoading: boolean;
  adminAuditError: string | null;
  refreshAdminAuditData: () => Promise<void>;
  lockNotice: string | null;
  isModalOpen: boolean;
  initialModalTab: AccessModalTab;
  openAccessModal: (options?: { tab?: AccessModalTab; notice?: string }) => void;
  closeAccessModal: () => void;
  clearLockNotice: () => void;
  redeemTrialPin: (pin: string, deviceLabel?: string) => Promise<{
    newlyActivated: boolean;
    trial: ClientTrialPinRecord;
  }>;
  refreshAccessStatus: () => Promise<void>;
  markAdminSessionActive: (active: boolean) => void;
  enterBenchAsAdmin: () => void;
  lockBenchSession: () => void;
}

const TrialAccessContext = createContext<TrialAccessContextValue>({
  accessReady: false,
  accessMode: 'UNLICENSED',
  trialRecord: null,
  expiresAtMs: null,
  remainingSeconds: null,
  isLowTimeWarning: false,
  activeDeviceCount: 0,
  activeTotalActivations: 0,
  activeUsageHistory: [],
  hasActiveProAccess: false,
  isBenchEntryAuthorized: false,
  canUseAi: false,
  canUseExports: false,
  isAdminUnlocked: false,
  isMasterAdminOrOwner: false,
  isSuperAdmin: false,
  executiveProfile: null,
  refreshExecutiveRole: async () => {},
  adminAuditTrials: [],
  adminAuditLog: [],
  adminAuditSummary: null,
  adminAuditServerSkewMs: 0,
  adminAuditLoading: false,
  adminAuditError: null,
  refreshAdminAuditData: async () => {},
  lockNotice: null,
  isModalOpen: false,
  initialModalTab: 'TRIAL_PIN',
  openAccessModal: () => {},
  closeAccessModal: () => {},
  clearLockNotice: () => {},
  redeemTrialPin: async () => {
    throw new Error('TrialAccessProvider not mounted');
  },
  refreshAccessStatus: async () => {},
  markAdminSessionActive: () => {},
  enterBenchAsAdmin: () => {},
  lockBenchSession: () => {},
});

export function formatTrialCountdown(totalSeconds: number | null): string {
  if (totalSeconds === null || totalSeconds <= 0) return '00:00:00';
  const days = Math.floor(totalSeconds / 86400);
  const hrs = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  const hms = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

const TrialCountdownContext = createContext<number | null>(null);

export const TrialAccessProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user: googleUser, authReady: firebaseAuthReady } = useAuth();
  const isGoogleSignedIn = Boolean(googleUser && googleUser.emailVerified);
  const isOwnerGoogleAccount = Boolean(
    googleUser &&
      googleUser.emailVerified &&
      (isVerifiedOwnerEmail(googleUser.email) || isVerifiedSuperAdminEmail(googleUser.email))
  );
  const [executiveProfile, setExecutiveProfile] = useState<ExecutiveUserProfile | null>(null);
  const [executiveRoleReady, setExecutiveRoleReady] = useState<boolean>(false);
  const [accessReady, setAccessReady] = useState(false);
  const [accessMode, setAccessMode] = useState<AccessCapabilityMode>('UNLICENSED');
  const [trialRecord, setTrialRecord] = useState<ClientTrialPinRecord | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [serverSkewMs, setServerSkewMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [liveRemainingSeconds, setLiveRemainingSeconds] = useState<number | null>(null);
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(() => Boolean(getAdminPinToken()));
  const [adminEnteredBench, setAdminEnteredBench] = useState(false);
  const [isManuallyLocked, setIsManuallyLocked] = useState(false);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [initialModalTab, setInitialModalTab] = useState<AccessModalTab>('TRIAL_PIN');
  const [adminAuditTrials, setAdminAuditTrials] = useState<ClientTrialPinRecord[]>([]);
  const [adminAuditLog, setAdminAuditLog] = useState<ClientTrialAuditEvent[]>([]);
  const [adminAuditSummary, setAdminAuditSummary] = useState<AdminTrialAuditSummary | null>(null);
  const [adminAuditServerSkewMs, setAdminAuditServerSkewMs] = useState(0);
  const [adminAuditLoading, setAdminAuditLoading] = useState(false);
  const [adminAuditError, setAdminAuditError] = useState<string | null>(null);

  const computeRemaining = useCallback(
    (targetExpiryMs: number | null, skewMs: number): number | null => {
      if (!targetExpiryMs) return null;
      const estimatedServerNow = Date.now() + skewMs;
      return Math.max(0, Math.floor((targetExpiryMs - estimatedServerNow) / 1000));
    },
    []
  );

  const refreshAccessStatus = useCallback(async () => {
    try {
      // 1. Check Master Admin in-memory PIN session
      if (getAdminPinToken()) {
        setIsAdminUnlocked(true);
        setAccessMode('ADMIN');
        setTrialRecord(null);
        setExpiresAtMs(null);
        setRemainingSeconds(null);
        setLockNotice(null);
        return;
      }

      // 2. Check 8-digit Trial PIN status bound to this single workstation
      const trialStatus = await fetchTrialDeviceStatus();
      const skew = trialStatus.serverNowMs - Date.now();
      setServerSkewMs(skew);
      setTrialRecord(trialStatus.trial);

      if (
        trialStatus.accessState === 'TRIAL_ACTIVE' &&
        trialStatus.hasAccess &&
        Boolean(trialStatus.trialToken) &&
        trialStatus.trial?.expiresAtMs
      ) {
        setAccessMode('TRIAL_ACTIVE');
        setExpiresAtMs(trialStatus.trial.expiresAtMs);
        setRemainingSeconds(computeRemaining(trialStatus.trial.expiresAtMs, skew));
        setLockNotice(null);
      } else if (trialStatus.accessState === 'TRIAL_EXPIRED') {
        setAccessMode('TRIAL_EXPIRED');
        setExpiresAtMs(trialStatus.trial?.expiresAtMs ?? null);
        setRemainingSeconds(0);
      } else if (trialStatus.accessState === 'TRIAL_REVOKED') {
        setAccessMode('TRIAL_REVOKED');
        setExpiresAtMs(trialStatus.trial?.expiresAtMs ?? null);
        setRemainingSeconds(0);
      } else {
        setAccessMode('UNLICENSED');
        setExpiresAtMs(null);
        setRemainingSeconds(null);
      }
    } catch {
      // Non-fatal offline tolerance: keep existing client state unless expired
    } finally {
      setAccessReady(true);
    }
  }, [computeRemaining]);

  useEffect(() => {
    void refreshAccessStatus();
  }, [refreshAccessStatus]);

  // Listen for server 403 TRIAL_EXPIRED / TRIAL_REVOKED events on any AI route
  useEffect(() => {
    return subscribeTrialLockEvents((code, message) => {
      setAccessMode(code === 'TRIAL_REVOKED' ? 'TRIAL_REVOKED' : 'TRIAL_EXPIRED');
      setRemainingSeconds(0);
      setLockNotice(message);
      setInitialModalTab('TRIAL_PIN');
      setIsModalOpen(false);
    });
  }, []);

  // Keep React admin session state in sync if in-memory admin token is cleared on 401/expiry/revocation
  useEffect(() => {
    return subscribeAdminSessionChanges((unlocked) => {
      setIsAdminUnlocked(unlocked);
      if (!unlocked) {
        setAdminEnteredBench(false);
        setAdminAuditTrials([]);
        setAdminAuditLog([]);
        setAdminAuditSummary(null);
        void refreshAccessStatus();
      } else {
        setAccessMode('ADMIN');
        setLockNotice(null);
      }
    });
  }, [refreshAccessStatus]);

  // 1-second live countdown ticker isolated to TrialCountdownContext (prevents 1Hz root App re-renders)
  useEffect(() => {
    if (accessMode !== 'TRIAL_ACTIVE' || !expiresAtMs) {
      setLiveRemainingSeconds(null);
      return;
    }

    const tick = () => {
      const rem = computeRemaining(expiresAtMs, serverSkewMs);
      setLiveRemainingSeconds(rem);
      if (rem !== null && rem <= 0) {
        setRemainingSeconds(0);
        setActiveTrialToken(null);
        setAccessMode('TRIAL_EXPIRED');
        setLockNotice(
          'Your trial PIN session has expired. AI tools and local exports are now locked.'
        );
        setIsModalOpen(false);
      }
    };

    const initialRem = computeRemaining(expiresAtMs, serverSkewMs);
    setRemainingSeconds(initialRem);
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [accessMode, computeRemaining, expiresAtMs, serverSkewMs]);

  const openAccessModal = useCallback(
    (options?: { tab?: AccessModalTab; notice?: string }) => {
      if (options?.tab) {
        setInitialModalTab(options.tab);
      } else if (accessMode === 'ADMIN') {
        setInitialModalTab('ADMIN_GEN');
      } else {
        setInitialModalTab('TRIAL_PIN');
      }
      if (options?.notice) {
        setLockNotice(options.notice);
      }
      setIsModalOpen(true);
    },
    [accessMode]
  );

  const closeAccessModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const clearLockNotice = useCallback(() => {
    setLockNotice(null);
  }, []);

  const redeemTrialPin = useCallback(
    async (pin: string, deviceLabel?: string) => {
      const res = await redeemTrialPinClient(pin, deviceLabel);
      const skew = res.serverNowMs - Date.now();
      setServerSkewMs(skew);
      setTrialRecord(res.trial);
      setExpiresAtMs(res.trial.expiresAtMs);
      setRemainingSeconds(computeRemaining(res.trial.expiresAtMs, skew));
      setAccessMode('TRIAL_ACTIVE');
      setIsManuallyLocked(false);
      setLockNotice(null);
      return {
        newlyActivated: res.newlyActivated,
        trial: res.trial,
      };
    },
    [computeRemaining]
  );

  const refreshAdminAuditData = useCallback(async () => {
    setAdminAuditLoading(true);
    setAdminAuditError(null);
    try {
      const snapshot = await fetchAdminTrialPinsList();
      setAdminAuditTrials(snapshot.trials);
      setAdminAuditLog(snapshot.auditLog);
      setAdminAuditSummary(snapshot.summary);
      setAdminAuditServerSkewMs(snapshot.serverNowMs - Date.now());
      setIsAdminUnlocked(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to load admin audit log.';
      setAdminAuditError(message);
      if (message.toLowerCase().includes('expired') || message.toLowerCase().includes('unlock')) {
        setIsAdminUnlocked(false);
        setAdminAuditTrials([]);
        setAdminAuditLog([]);
        setAdminAuditSummary(null);
      }
    } finally {
      setAdminAuditLoading(false);
    }
  }, []);

  const markAdminSessionActive = useCallback(
    (active: boolean) => {
      setIsAdminUnlocked(active);
      if (!active) {
        setAdminPinToken(null);
        setAdminEnteredBench(false);
        setAdminAuditTrials([]);
        setAdminAuditLog([]);
        setAdminAuditSummary(null);
        setAdminAuditError(null);
        void refreshAccessStatus();
      } else {
        setAccessMode('ADMIN');
        setLockNotice(null);
      }
    },
    [refreshAccessStatus]
  );

  const enterBenchAsAdmin = useCallback(() => {
    setIsManuallyLocked(false);
    setAdminEnteredBench(true);
    setAccessMode('ADMIN');
    setLockNotice(null);
    setIsModalOpen(false);
  }, []);

  const lockBenchSession = useCallback(() => {
    setIsManuallyLocked(true);
    setAdminEnteredBench(false);
    setIsModalOpen(false);
  }, []);

  const isLowTimeWarning =
    accessMode === 'TRIAL_ACTIVE' &&
    remainingSeconds !== null &&
    remainingSeconds > 0 &&
    remainingSeconds < 1800;

  const activeDeviceCount = trialRecord?.totalDevicesUsed ?? (trialRecord?.boundDeviceId ? 1 : 0);
  const activeTotalActivations = trialRecord?.totalActivations ?? (trialRecord?.activatedAtMs ? 1 : 0);
  const activeUsageHistory = useMemo(
    () => trialRecord?.usageHistory ?? [],
    [trialRecord?.usageHistory]
  );

  const refreshExecutiveRole = useCallback(async () => {
    if (!isGoogleSignedIn) {
      setExecutiveProfile(null);
      setExecutiveRoleReady(true);
      return;
    }
    try {
      const profile = await fetchExecutiveMe();
      setExecutiveProfile(profile);
    } catch {
      // Offline / transient network tolerance: preserve existing role snapshot
    } finally {
      setExecutiveRoleReady(true);
    }
  }, [isGoogleSignedIn]);

  useEffect(() => {
    setExecutiveRoleReady(!isGoogleSignedIn);
    void refreshExecutiveRole();
  }, [isGoogleSignedIn, googleUser?.uid, refreshExecutiveRole]);

  useEffect(() => {
    if (isGoogleSignedIn && executiveProfile?.accessStatus !== 'SUSPENDED') {
      setIsManuallyLocked(false);
      setLockNotice(null);
    } else if (isGoogleSignedIn && executiveProfile?.accessStatus === 'SUSPENDED') {
      setLockNotice(
        'Access for this Gmail account has been suspended by the Super Admin. Sign in with an approved Gmail account.'
      );
    }
  }, [isGoogleSignedIn, executiveProfile?.accessStatus]);

  const isSuperAdmin = Boolean(
    isGoogleSignedIn &&
      (executiveProfile?.isSuperAdmin || isVerifiedSuperAdminEmail(googleUser?.email))
  );
  const isExecutiveSuspended = Boolean(
    isGoogleSignedIn && executiveProfile?.accessStatus === 'SUSPENDED' && !isSuperAdmin
  );
  const isPromotedGmailAdmin = Boolean(
    isGoogleSignedIn && !isExecutiveSuspended && executiveProfile?.isAdmin
  );

  const effectiveIsAdmin = Boolean(isAdminUnlocked || isSuperAdmin || isPromotedGmailAdmin);
  const effectiveAccessMode: AccessCapabilityMode = isExecutiveSuspended
    ? 'TRIAL_REVOKED'
    : effectiveIsAdmin
      ? 'ADMIN'
      : isGoogleSignedIn
        ? 'TRIAL_ACTIVE'
        : accessMode;

  const hasActiveProAccess =
    (isGoogleSignedIn && !isExecutiveSuspended) ||
    effectiveAccessMode === 'ADMIN' ||
    (effectiveAccessMode === 'TRIAL_ACTIVE' && (remainingSeconds === null || remainingSeconds > 0));

  // Executive Edition: Verified personal Gmail sign-in enters directly (no PIN required) unless suspended by Super Admin
  const isBenchEntryAuthorized =
    !isManuallyLocked &&
    !isExecutiveSuspended &&
    (isGoogleSignedIn ||
      (effectiveAccessMode === 'ADMIN' && adminEnteredBench) ||
      (effectiveAccessMode === 'TRIAL_ACTIVE' && (remainingSeconds === null || remainingSeconds > 0)));

  const isMasterAdminOrOwner = Boolean(
    !isExecutiveSuspended &&
      (isSuperAdmin || effectiveIsAdmin || effectiveAccessMode === 'ADMIN' || isOwnerGoogleAccount)
  );

  // Lock AI & Exports strictly when not holding active verified account or PIN access
  const canUseAi = hasActiveProAccess;
  const canUseExports = hasActiveProAccess;
  const effectiveAccessReady =
    accessReady && firebaseAuthReady && (!isGoogleSignedIn || executiveRoleReady);

  const value = useMemo<TrialAccessContextValue>(
    () => ({
      accessReady: effectiveAccessReady,
      accessMode: effectiveAccessMode,
      trialRecord,
      expiresAtMs,
      remainingSeconds,
      isLowTimeWarning,
      activeDeviceCount,
      activeTotalActivations,
      activeUsageHistory,
      hasActiveProAccess,
      isBenchEntryAuthorized,
      canUseAi,
      canUseExports,
      isAdminUnlocked: effectiveIsAdmin,
      isMasterAdminOrOwner,
      isSuperAdmin,
      executiveProfile,
      refreshExecutiveRole,
      adminAuditTrials,
      adminAuditLog,
      adminAuditSummary,
      adminAuditServerSkewMs,
      adminAuditLoading,
      adminAuditError,
      refreshAdminAuditData,
      lockNotice,
      isModalOpen,
      initialModalTab,
      openAccessModal,
      closeAccessModal,
      clearLockNotice,
      redeemTrialPin,
      refreshAccessStatus,
      markAdminSessionActive,
      enterBenchAsAdmin,
      lockBenchSession,
    }),
    [
      effectiveAccessReady,
      effectiveAccessMode,
      trialRecord,
      expiresAtMs,
      remainingSeconds,
      isLowTimeWarning,
      activeDeviceCount,
      activeTotalActivations,
      activeUsageHistory,
      hasActiveProAccess,
      isBenchEntryAuthorized,
      canUseAi,
      canUseExports,
      effectiveIsAdmin,
      isMasterAdminOrOwner,
      isSuperAdmin,
      executiveProfile,
      refreshExecutiveRole,
      adminAuditTrials,
      adminAuditLog,
      adminAuditSummary,
      adminAuditServerSkewMs,
      adminAuditLoading,
      adminAuditError,
      refreshAdminAuditData,
      lockNotice,
      isModalOpen,
      initialModalTab,
      openAccessModal,
      closeAccessModal,
      clearLockNotice,
      redeemTrialPin,
      refreshAccessStatus,
      markAdminSessionActive,
      enterBenchAsAdmin,
      lockBenchSession,
    ]
  );

  return (
    <TrialAccessContext.Provider value={value}>
      <TrialCountdownContext.Provider value={liveRemainingSeconds}>
        {children}
      </TrialCountdownContext.Provider>
    </TrialAccessContext.Provider>
  );
};

export function useTrialAccess(): TrialAccessContextValue {
  return useContext(TrialAccessContext);
}

export function useTrialCountdown(): number | null {
  return useContext(TrialCountdownContext);
}
