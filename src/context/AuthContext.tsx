/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  db,
  ensureFirebaseInitializedFromServer,
  firebaseAuth,
  googleAuthProvider,
  isFirebaseConfigured,
  resolvedFirebaseConfig,
  subscribeFirebaseInit,
} from '../lib/firebase';
import {
  cancelScheduledBenchSyncRetries,
  CloudSyncStatusSnapshot,
  flushQueuedBenchSync,
  getSyncStatusSnapshot,
  handleFirestoreError,
  OperationType,
  promoteLocalWorkstationFaultSequencesToUser,
  subscribeSyncStatus,
} from '../services/benchStorageService';

import {
  clearCachedWorkspaceAccessToken,
  getCachedWorkspaceAccessToken,
  signInForGoogleWorkspace,
} from '../services/googleWorkspaceAuth';

export interface AuthErrorDetails {
  code: string;
  message: string;
  hostname?: string;
  consoleAuthorizedDomainsUrl?: string | null;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  authError: string | null;
  authErrorDetails: AuthErrorDetails | null;
  clearAuthError: () => void;
  workspaceToken: string | null;
  needsWorkspaceAuth: boolean;
  syncStatus: CloudSyncStatusSnapshot;
  signInWithGoogle: () => Promise<string | null>;
  connectGoogleWorkspace: (forceConsent?: boolean) => Promise<string | null>;
  signOutUser: () => Promise<void>;
  invalidateWorkspaceToken: () => void;
  retryCloudSync: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  authReady: true,
  isSigningIn: false,
  authError: null,
  authErrorDetails: null,
  clearAuthError: () => {},
  workspaceToken: null,
  needsWorkspaceAuth: true,
  syncStatus: getSyncStatusSnapshot(),
  signInWithGoogle: async () => null,
  connectGoogleWorkspace: async () => null,
  signOutUser: async () => {},
  invalidateWorkspaceToken: () => {},
  retryCloudSync: async () => {},
});

async function ensureUserProfileDocument(user: User): Promise<void> {
  if (!db || !user.uid || !user.email || !user.emailVerified) return;
  const profilePath = `users/${user.uid}`;
  const profileRef = doc(db, 'users', user.uid);
  const cleanEmail = user.email.trim().slice(0, 254);
  const cleanDisplayName = user.displayName ? user.displayName.trim().slice(0, 120) : undefined;

  try {
    const existingSnap = await getDoc(profileRef);
    if (existingSnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      };
      if (cleanDisplayName !== undefined) {
        updatePayload.displayName = cleanDisplayName;
      }
      await updateDoc(profileRef, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        uid: user.uid,
        email: cleanEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanDisplayName !== undefined) {
        createPayload.displayName = cleanDisplayName;
      }
      await setDoc(profileRef, createPayload);
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, profilePath);
    } catch {
      // Non-fatal: offline IndexedDB storage remains operational
    }
  }
}

const SAFE_FIREBASE_PROJECT_ID_REGEX = /^[a-z0-9-]+$/;

export function buildFirebaseAuthorizedDomainsConsoleUrl(
  projectIdOverride?: string
): string | null {
  const candidate = (projectIdOverride ?? resolvedFirebaseConfig.projectId ?? '').trim();
  if (!candidate || !SAFE_FIREBASE_PROJECT_ID_REGEX.test(candidate)) {
    return null;
  }
  return `https://console.firebase.google.com/project/${candidate}/authentication/settings`;
}

export function formatFirebaseAuthErrorDetails(
  err: unknown,
  hostnameOverride?: string,
  projectIdOverride?: string
): AuthErrorDetails {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const hostname =
    hostnameOverride ||
    (typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this host');

  if (code === 'auth/popup-closed-by-user') {
    return {
      code,
      message: 'Google Sign-In popup was closed before completing authentication.',
    };
  }
  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      message: 'A newer Google Sign-In popup superseded the previous request. Please try again.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code,
      message: 'Browser blocked the Google Sign-In popup. Allow popups for this site and try again.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      message: 'Network unavailable for Google Sign-In. Offline IndexedDB bench mode remains active.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      hostname,
      consoleAuthorizedDomainsUrl: buildFirebaseAuthorizedDomainsConsoleUrl(projectIdOverride),
      message: `Domain "${hostname}" is not yet authorized in Firebase Authentication. Add it under Firebase Console → Authentication → Settings → Authorized domains.`,
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      message: 'Google Sign-In provider is not enabled in Firebase Authentication for this project.',
    };
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return {
      code,
      message: 'An account already exists with this email under a different sign-in provider.',
    };
  }
  if (code === 'auth/invalid-api-key' || code === 'auth/app-not-authorized') {
    return {
      code,
      message: 'Firebase client API key or OAuth origin was rejected. Verify firebase-applet-config.json and authorized origins.',
    };
  }
  if (code === 'auth/internal-error' || code === 'auth/web-storage-unsupported') {
    return {
      code,
      hostname,
      message: 'Browser blocked cross-origin sign-in storage or Firebase returned an internal error. Allow popups and cookies for Google Sign-In and try again.',
    };
  }
  if (code === 'auth/timeout') {
    return {
      code,
      hostname,
      message: 'Google Sign-In popup timed out or did not finish. Allow popups for this site and click Sign in with Google again.',
    };
  }
  if (code === 'auth/user-disabled') {
    return {
      code,
      message: 'This Google account has been disabled in Firebase Authentication.',
    };
  }
  return {
    code: code || 'auth/unknown',
    message: err instanceof Error ? err.message : 'Google Sign-In failed.',
  };
}

export function formatFirebaseAuthError(err: unknown, hostnameOverride?: string): string {
  return formatFirebaseAuthErrorDetails(err, hostnameOverride).message;
}

const REDIRECT_PENDING_STORAGE_KEY = 'vecl_google_redirect_pending';
const POPUP_SIGNIN_TIMEOUT_MS = 120_000;
const REDIRECT_RESULT_TIMEOUT_MS = 8_000;
const AUTH_READY_FALLBACK_TIMEOUT_MS = 6_000;

function raceTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutErrorCode: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      const err = new Error(`Authentication timed out (${timeoutErrorCode}).`) as Error & { code?: string };
      err.code = timeoutErrorCode;
      reject(err);
    }, timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Firebase Authentication, Firestore Cloud Sync & In-Memory Google Workspace OAuth Context.
 * Supports Google Sign-In alongside Trial PIN / Master Admin PIN modes.
 */
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [activeAuth, setActiveAuth] = useState<Auth | null>(() => firebaseAuth);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorDetails, setAuthErrorDetails] = useState<AuthErrorDetails | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(() =>
    getCachedWorkspaceAccessToken()
  );
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatusSnapshot>(() => getSyncStatusSnapshot());
  const inFlightSyncByUidRef = useRef<Map<string, Promise<void>>>(new Map());

  useEffect(() => {
    const unsubSync = subscribeSyncStatus(setSyncStatus);
    return () => unsubSync();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unsubInit = subscribeFirebaseInit((nextAuth) => {
      if (!cancelled && nextAuth) {
        setActiveAuth(nextAuth);
      }
    });

    if (firebaseAuth) {
      setActiveAuth(firebaseAuth);
    } else {
      void ensureFirebaseInitializedFromServer().then((ok) => {
        if (cancelled) return;
        if (ok && firebaseAuth) {
          setActiveAuth(firebaseAuth);
        } else {
          setAuthReady(true);
        }
      });
    }

    return () => {
      cancelled = true;
      unsubInit();
    };
  }, []);

  const syncSignedInUserBench = useCallback(async (signedInUser: User): Promise<void> => {
    if (!signedInUser.emailVerified) {
      const msg =
        'Signed in, but this Google account email is not verified. Firestore cloud sync requires a verified email; local IndexedDB storage remains active.';
      setAuthError(msg);
      setAuthErrorDetails({ code: 'auth/email-not-verified', message: msg });
      return;
    }
    const existingInFlight = inFlightSyncByUidRef.current.get(signedInUser.uid);
    if (existingInFlight) {
      return existingInFlight;
    }
    setAuthError(null);
    setAuthErrorDetails(null);
    const run = (async () => {
      await ensureUserProfileDocument(signedInUser).catch(() => {});
      await promoteLocalWorkstationFaultSequencesToUser(signedInUser.uid).catch(() => 0);
      await flushQueuedBenchSync(signedInUser.uid).catch(() => {});
    })().finally(() => {
      inFlightSyncByUidRef.current.delete(signedInUser.uid);
    });
    inFlightSyncByUidRef.current.set(signedInUser.uid, run);
    return run;
  }, []);

  useEffect(() => {
    if (!activeAuth) {
      return;
    }

    let cancelled = false;
    let redirectPending = false;
    try {
      const rawPending = window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY);
      if (rawPending) {
        const ts = Number(rawPending);
        if (Number.isFinite(ts) && Date.now() - ts < 5 * 60_000) {
          redirectPending = true;
          setIsSigningIn(true);
        }
        window.sessionStorage.removeItem(REDIRECT_PENDING_STORAGE_KEY);
      }
    } catch {
      // Ignore sessionStorage restrictions
    }

    // Complete any pending mobile/PWA redirect sign-in cleanly on mount without hanging
    void raceTimeout(getRedirectResult(activeAuth), REDIRECT_RESULT_TIMEOUT_MS, 'auth/timeout')
      .then((redirectCred) => {
        if (cancelled) return;
        if (redirectCred?.user) {
          setUser(redirectCred.user);
          void syncSignedInUserBench(redirectCred.user);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const errCode =
          err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
        // Ignore redirect timeout unless we explicitly knew a redirect was in progress
        if (errCode === 'auth/timeout' && !redirectPending) {
          return;
        }
        const details = formatFirebaseAuthErrorDetails(err);
        setAuthError(details.message);
        setAuthErrorDetails(details);
      })
      .finally(() => {
        if (!cancelled && redirectPending) {
          setIsSigningIn(false);
        }
      });

    const authReadyFallbackTimer = window.setTimeout(() => {
      if (!cancelled) {
        setAuthReady(true);
      }
    }, AUTH_READY_FALLBACK_TIMEOUT_MS);

    const unsubscribe = onAuthStateChanged(activeAuth, (nextUser) => {
      if (cancelled) return;
      window.clearTimeout(authReadyFallbackTimer);
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setIsSigningIn(false);
        void syncSignedInUserBench(nextUser);
      } else {
        clearCachedWorkspaceAccessToken();
        setWorkspaceToken(null);
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(authReadyFallbackTimer);
      unsubscribe();
    };
  }, [activeAuth, syncSignedInUserBench]);

  useEffect(() => {
    if (!user?.uid || typeof window === 'undefined') return;
    const handleOnline = () => {
      void flushQueuedBenchSync(user.uid).catch(() => {});
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user?.uid]);

  const signInWithGoogle = useCallback(async (): Promise<string | null> => {
    setAuthError(null);
    setAuthErrorDetails(null);

    if (!isFirebaseConfigured || !firebaseAuth) {
      setIsSigningIn(true);
      const hydrated = await ensureFirebaseInitializedFromServer();
      setIsSigningIn(false);
      if (!hydrated || !firebaseAuth) {
        const msg =
          'Google Sign-In needs Firebase Web credentials on the server (set FIREBASE_WEB_API_KEY or FIREBASE_APPLET_CONFIG_JSON in Vercel Environment Variables, then redeploy).';
        setAuthError(msg);
        setAuthErrorDetails({
          code: 'auth/not-configured',
          message: msg,
          consoleAuthorizedDomainsUrl:
            'https://console.firebase.google.com/project/gen-lang-client-0979131562/settings/general',
        });
        return null;
      }
      setActiveAuth(firebaseAuth);
    }

    const authClient = firebaseAuth;
    if (!authClient) {
      const msg =
        'Google Sign-In client could not be initialized. Offline local bench mode remains available.';
      setAuthError(msg);
      setAuthErrorDetails({ code: 'auth/not-configured', message: msg });
      return null;
    }

    setIsSigningIn(true);
    try {
      const credential = await raceTimeout(
        signInWithPopup(authClient, googleAuthProvider),
        POPUP_SIGNIN_TIMEOUT_MS,
        'auth/timeout'
      );
      const signedInUser = credential.user;
      setUser(signedInUser);
      // Sync Firestore profile non-blocking so slow/offline Firestore long-polling never stalls sign-in UI
      void syncSignedInUserBench(signedInUser);
      const idToken = await raceTimeout(signedInUser.getIdToken(), 10_000, 'auth/timeout').catch(() => null);
      return idToken;
    } catch (err: unknown) {
      // If Firebase Auth already populated currentUser right as the popup closed, adopt it cleanly
      if (authClient.currentUser) {
        const recoveredUser = authClient.currentUser;
        setUser(recoveredUser);
        void syncSignedInUserBench(recoveredUser);
        const recoveredToken = await raceTimeout(recoveredUser.getIdToken(), 10_000, 'auth/timeout').catch(() => null);
        return recoveredToken;
      }
      const errCode =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
      // Automatic redirect fallback for Android browsers, installed PWAs, or strict popup blockers
      if (
        errCode === 'auth/popup-blocked' ||
        errCode === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          try {
            window.sessionStorage.setItem(REDIRECT_PENDING_STORAGE_KEY, String(Date.now()));
          } catch {
            // Ignore sessionStorage restrictions
          }
          await signInWithRedirect(authClient, googleAuthProvider);
          return null;
        } catch (redirectErr: unknown) {
          try {
            window.sessionStorage.removeItem(REDIRECT_PENDING_STORAGE_KEY);
          } catch {
            // Ignore
          }
          const redirectDetails = formatFirebaseAuthErrorDetails(redirectErr);
          setAuthError(redirectDetails.message);
          setAuthErrorDetails(redirectDetails);
          return null;
        }
      }
      const details = formatFirebaseAuthErrorDetails(err);
      setAuthError(details.message);
      setAuthErrorDetails(details);
      return null;
    } finally {
      setIsSigningIn(false);
    }
  }, [syncSignedInUserBench]);

  const connectGoogleWorkspace = useCallback(
    async (forceConsent = false): Promise<string | null> => {
      if (!isFirebaseConfigured || !firebaseAuth) {
        await ensureFirebaseInitializedFromServer();
      }
      if (!isFirebaseConfigured || !firebaseAuth) {
        const msg =
          'Google Workspace OAuth is not configured in this environment. Offline local exports remain active.';
        setAuthError(msg);
        setAuthErrorDetails({ code: 'auth/not-configured', message: msg });
        return null;
      }
      setActiveAuth(firebaseAuth);
      setIsSigningIn(true);
      setAuthError(null);
      setAuthErrorDetails(null);
      try {
        const result = await signInForGoogleWorkspace(forceConsent);
        setUser(result.user);
        void syncSignedInUserBench(result.user);
        setWorkspaceToken(result.accessToken);
        if (!result.accessToken) {
          const msg =
            'Signed in with Google, but no Workspace OAuth access token was returned. Please retry and approve Workspace permissions.';
          setAuthError(msg);
          setAuthErrorDetails({ code: 'auth/missing-workspace-token', message: msg });
        }
        return result.accessToken;
      } catch (err: unknown) {
        const details = formatFirebaseAuthErrorDetails(err);
        setAuthError(details.message);
        setAuthErrorDetails(details);
        return null;
      } finally {
        setIsSigningIn(false);
      }
    },
    [syncSignedInUserBench]
  );

  const signOutUser = useCallback(async () => {
    cancelScheduledBenchSyncRetries(user?.uid);
    setAuthError(null);
    setAuthErrorDetails(null);
    clearCachedWorkspaceAccessToken();
    setWorkspaceToken(null);
    if (!firebaseAuth) {
      setUser(null);
      return;
    }
    try {
      await signOut(firebaseAuth);
      setUser(null);
    } catch (err: unknown) {
      const details = formatFirebaseAuthErrorDetails(err);
      setAuthError(details.message);
      setAuthErrorDetails(details);
    }
  }, [user?.uid]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setAuthErrorDetails(null);
  }, []);

  const invalidateWorkspaceToken = useCallback(() => {
    clearCachedWorkspaceAccessToken();
    setWorkspaceToken(null);
  }, []);

  const retryCloudSync = useCallback(async () => {
    if (!user?.uid) return;
    await flushQueuedBenchSync(user.uid, true);
  }, [user?.uid]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      isSigningIn,
      authError,
      authErrorDetails,
      clearAuthError,
      workspaceToken,
      needsWorkspaceAuth: !workspaceToken,
      syncStatus,
      signInWithGoogle,
      connectGoogleWorkspace,
      signOutUser,
      invalidateWorkspaceToken,
      retryCloudSync,
    }),
    [
      user,
      authReady,
      isSigningIn,
      authError,
      authErrorDetails,
      clearAuthError,
      workspaceToken,
      syncStatus,
      signInWithGoogle,
      connectGoogleWorkspace,
      signOutUser,
      invalidateWorkspaceToken,
      retryCloudSync,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
