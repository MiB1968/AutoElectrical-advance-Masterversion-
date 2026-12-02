/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';

function loadFirebaseAppletConfig(): FirebaseAppletConfigShape {
  const meta = import.meta as unknown as {
    glob?: (
      pattern: string,
      opts: { eager: boolean }
    ) => Record<string, { default?: FirebaseAppletConfigShape } | FirebaseAppletConfigShape>;
  };
  if (typeof meta.glob === 'function') {
    const matched = meta.glob('../../firebase-applet-config.json', { eager: true });
    const entry = Object.values(matched)[0];
    if (entry && typeof entry === 'object') {
      return ('default' in entry && entry.default
        ? entry.default
        : entry) as FirebaseAppletConfigShape;
    }
  }

  if (typeof process !== 'undefined' && typeof process.getBuiltinModule === 'function') {
    try {
      const fs = process.getBuiltinModule('fs') as typeof import('node:fs') | undefined;
      const path = process.getBuiltinModule('path') as typeof import('node:path') | undefined;
      if (fs && path) {
        const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
        if (fs.existsSync(cfgPath)) {
          return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfigShape;
        }
      }
    } catch {
      // Fall back to empty unconfigured state when firebase-applet-config.json is absent
    }
  }

  return {};
}

const firebaseAppletConfig: FirebaseAppletConfigShape = loadFirebaseAppletConfig();

interface FirebaseAppletConfigShape {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface FirebaseAuthProviderInfo {
  providerId?: string | null;
  email?: string | null;
}

export interface FirebaseCurrentUserSnapshot {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  isAnonymous?: boolean | null;
  tenantId?: string | null;
  providerData?: FirebaseAuthProviderInfo[];
}

export interface FirebaseAuthHandle {
  currentUser: FirebaseCurrentUserSnapshot | null;
}

const FIRESTORE_DATABASE_ID_REGEX = /^[a-z][a-z0-9-]{2,62}$/;

export function sanitizeFirestoreDatabaseId(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed === '(default)') return '(default)';
  if (FIRESTORE_DATABASE_ID_REGEX.test(trimmed)) return trimmed;
  return '(default)';
}

export function deriveProjectIdFromAuthDomain(authDomain: string | undefined | null): string {
  const clean = String(authDomain || '').trim().toLowerCase();
  if (!clean) return '';
  const match = clean.match(/^([a-z0-9-]+)\.(?:firebaseapp\.com|web\.app)$/);
  return match ? match[1] : '';
}

export function resolveFirebaseClientConfig(fileCfg: FirebaseAppletConfigShape) {
  const authDomain = (fileCfg.authDomain || '').trim();
  const projectId =
    (fileCfg.projectId || '').trim() || deriveProjectIdFromAuthDomain(authDomain) || '';

  return {
    projectId,
    appId: (fileCfg.appId || '').trim(),
    apiKey: (fileCfg.apiKey || '').trim(),
    authDomain,
    firestoreDatabaseId: sanitizeFirestoreDatabaseId(fileCfg.firestoreDatabaseId),
    storageBucket: (fileCfg.storageBucket || '').trim(),
    messagingSenderId: (fileCfg.messagingSenderId || '').trim(),
  };
}

export let resolvedFirebaseConfig = resolveFirebaseClientConfig(
  firebaseAppletConfig as FirebaseAppletConfigShape
);

export let isFirebaseConfigured = Boolean(
  resolvedFirebaseConfig.apiKey && resolvedFirebaseConfig.projectId
);

let app: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;

export let db = firestoreInstance as unknown as Firestore;

/**
 * Live Firebase Auth instance when running in a configured browser environment.
 */
export let firebaseAuth: Auth | null = authInstance;

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Typed auth snapshot handle (backed by live Firebase Auth when available,
 * with a safe null-user fallback for headless tests).
 */
export let auth: Auth | FirebaseAuthHandle = authInstance ?? { currentUser: null };

const firebaseInitListeners = new Set<(authInst: Auth | null) => void>();

export function subscribeFirebaseInit(listener: (authInst: Auth | null) => void): () => void {
  firebaseInitListeners.add(listener);
  return () => {
    firebaseInitListeners.delete(listener);
  };
}

function initializeBrowserFirebaseInstances(): void {
  if (!isFirebaseConfigured || typeof window === 'undefined') return;
  if (!app) {
    app = getApps().length ? getApps()[0] : initializeApp(resolvedFirebaseConfig);
  }
  if (!authInstance) {
    try {
      authInstance = getAuth(app);
    } catch {
      authInstance = null;
    }
  }
  if (!firestoreInstance) {
    try {
      firestoreInstance = initializeFirestore(
        app,
        { experimentalForceLongPolling: true },
        resolvedFirebaseConfig.firestoreDatabaseId
      );
    } catch {
      firestoreInstance = getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId);
    }
  }
  db = firestoreInstance as Firestore;
  firebaseAuth = authInstance;
  auth = authInstance ?? { currentUser: null };
}

initializeBrowserFirebaseInstances();

let runtimeConfigFetchPromise: Promise<boolean> | null = null;

/**
 * Applies a public Firebase Web SDK configuration fetched at runtime (for git-driven deploys
 * where firebase-applet-config.json was supplied via server configuration) and initializes Auth + Firestore.
 */
export function applyRuntimeFirebaseConfig(cfg: FirebaseAppletConfigShape | null | undefined): boolean {
  if (!cfg || typeof cfg !== 'object') return isFirebaseConfigured;
  const candidate = resolveFirebaseClientConfig(cfg);
  if (!candidate.apiKey || !candidate.projectId) {
    return isFirebaseConfigured;
  }
  if (isFirebaseConfigured && firebaseAuth) {
    return true;
  }
  resolvedFirebaseConfig = candidate;
  isFirebaseConfigured = true;
  initializeBrowserFirebaseInstances();
  for (const listener of firebaseInitListeners) {
    try {
      listener(firebaseAuth);
    } catch {
      // Ignore subscriber failure
    }
  }
  return Boolean(isFirebaseConfigured && firebaseAuth);
}

/**
 * Ensures Firebase Web SDK is initialized in the browser by loading public client config from
 * `/api/autoelectric/auth/config` if build-time `firebase-applet-config.json` was unavailable.
 */
export async function ensureFirebaseInitializedFromServer(): Promise<boolean> {
  if (isFirebaseConfigured && firebaseAuth) return true;
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return isFirebaseConfigured;
  }
  if (!runtimeConfigFetchPromise) {
    runtimeConfigFetchPromise = (async () => {
      try {
        const res = await fetch('/api/autoelectric/auth/config', {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!res.ok) return isFirebaseConfigured;
        const data = (await res.json().catch(() => ({}))) as {
          configured?: boolean;
          config?: FirebaseAppletConfigShape | null;
        };
        if (data?.configured && data.config) {
          return applyRuntimeFirebaseConfig(data.config);
        }
      } catch {
        // Non-fatal in offline mode
      }
      return isFirebaseConfigured;
    })().finally(() => {
      runtimeConfigFetchPromise = null;
    });
  }
  return runtimeConfigFetchPromise;
}

export interface FirestoreConnectionCheckResult {
  reachable: boolean;
  offline: boolean;
  permissionDenied: boolean;
  quotaExceeded: boolean;
  databaseId: string;
  errorMessage?: string;
}

export interface FirebaseTargetSummary {
  configured: boolean;
  projectId: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  currentHostname: string;
  consoleAuthorizedDomainsUrl: string | null;
  consoleFirestoreUrl: string | null;
  consoleQuotaUpgradeUrl: string | null;
}

export interface VerifiedAuthUserResult {
  authenticated: boolean;
  emailVerified: boolean;
  user: FirebaseCurrentUserSnapshot | null;
  reason?: 'UNAUTHENTICATED' | 'EMAIL_NOT_VERIFIED';
}

const SAFE_PROJECT_ID_PATTERN = /^[a-z0-9-]+$/;

/**
 * Returns a safe, sanitized summary of the active Firebase project, custom Firestore database,
 * current browser hostname, and direct Firebase Console remediation links.
 */
export function getFirebaseTargetSummary(hostnameOverride?: string): FirebaseTargetSummary {
  const projectId = resolvedFirebaseConfig.projectId || '';
  const firestoreDatabaseId = resolvedFirebaseConfig.firestoreDatabaseId || '(default)';
  const currentHostname =
    hostnameOverride ||
    (typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'localhost');
  const hasSafeProject = Boolean(projectId && SAFE_PROJECT_ID_PATTERN.test(projectId));
  const safeDbEncoded = encodeURIComponent(firestoreDatabaseId);

  return {
    configured: isFirebaseConfigured,
    projectId,
    authDomain: resolvedFirebaseConfig.authDomain || '',
    firestoreDatabaseId,
    storageBucket: resolvedFirebaseConfig.storageBucket || '',
    currentHostname,
    consoleAuthorizedDomainsUrl: hasSafeProject
      ? `https://console.firebase.google.com/project/${projectId}/authentication/settings`
      : null,
    consoleFirestoreUrl: hasSafeProject
      ? `https://console.firebase.google.com/project/${projectId}/firestore/databases/${safeDbEncoded}/data`
      : null,
    consoleQuotaUpgradeUrl: hasSafeProject
      ? `https://console.firebase.google.com/project/${projectId}/firestore/databases/${safeDbEncoded}/data?openUpgradeDialog=true`
      : null,
  };
}

/**
 * Verifies whether the active Firebase Auth session satisfies our hardened Firestore security rules
 * (authenticated user with a verified email address).
 */
export function getVerifiedAuthUser(
  authHandle: Auth | FirebaseAuthHandle = auth
): VerifiedAuthUserResult {
  const currentUser = authHandle?.currentUser ?? null;
  if (!currentUser || !currentUser.uid) {
    return {
      authenticated: false,
      emailVerified: false,
      user: null,
      reason: 'UNAUTHENTICATED',
    };
  }
  if (!currentUser.emailVerified) {
    return {
      authenticated: true,
      emailVerified: false,
      user: currentUser,
      reason: 'EMAIL_NOT_VERIFIED',
    };
  }
  return {
    authenticated: true,
    emailVerified: true,
    user: currentUser,
  };
}

export async function validateFirestoreConnection(): Promise<FirestoreConnectionCheckResult> {
  const databaseId = resolvedFirebaseConfig.firestoreDatabaseId || '(default)';
  if (!isFirebaseConfigured || !firestoreInstance) {
    return {
      reachable: false,
      offline: false,
      permissionDenied: false,
      quotaExceeded: false,
      databaseId,
      errorMessage: 'Firebase is not configured for this environment.',
    };
  }
  try {
    await getDocFromServer(doc(firestoreInstance, 'test', 'connection'));
    return {
      reachable: true,
      offline: false,
      permissionDenied: false,
      quotaExceeded: false,
      databaseId,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        reachable: false,
        offline: true,
        permissionDenied: false,
        quotaExceeded: false,
        databaseId,
        errorMessage: message,
      };
    }
    if (
      code === 'resource-exhausted' ||
      message.includes('Quota exceeded') ||
      message.includes('Free daily read units')
    ) {
      return {
        reachable: false,
        offline: false,
        permissionDenied: false,
        quotaExceeded: true,
        databaseId,
        errorMessage: message,
      };
    }
    if (
      code === 'permission-denied' ||
      message.includes('Missing or insufficient permissions') ||
      message.includes('permission-denied')
    ) {
      // Expected against default-deny /test/connection rule: proves custom Firestore server is reachable
      return {
        reachable: true,
        offline: false,
        permissionDenied: true,
        quotaExceeded: false,
        databaseId,
      };
    }
    return {
      reachable: false,
      offline: false,
      permissionDenied: false,
      quotaExceeded: false,
      databaseId,
      errorMessage: message,
    };
  }
}

if (typeof window !== 'undefined' && isFirebaseConfigured && firestoreInstance) {
  void validateFirestoreConnection();
}
