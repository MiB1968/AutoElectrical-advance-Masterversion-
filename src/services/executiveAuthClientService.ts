/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { firebaseAuth } from '../lib/firebase';

export type ClientExecutiveRole = 'SUPER_ADMIN' | 'ADMIN' | 'MEMBER';
export type ClientExecutiveAccessStatus = 'ALLOWED' | 'SUSPENDED';

export interface ExecutiveUserProfile {
  authenticated: boolean;
  email: string | null;
  uid: string | null;
  role: ClientExecutiveRole;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  accessStatus: ClientExecutiveAccessStatus;
  canAccessBench: boolean;
}

export interface ExecutiveDirectoryMember {
  email: string;
  role: 'ADMIN' | 'MEMBER';
  accessStatus: ClientExecutiveAccessStatus;
  displayName: string | null;
  note: string;
  lastSignInUid: string | null;
  lastSignInAtMs: number | null;
  signInCount: number;
  updatedBy: string;
  updatedAtMs: number;
  createdAtMs: number;
}

export interface ExecutiveDirectoryAuditEvent {
  eventId: string;
  timestampMs: number;
  action:
    | 'REGISTER_MEMBER'
    | 'PROMOTE_ADMIN'
    | 'DEMOTE_ADMIN'
    | 'SUSPEND_ACCESS'
    | 'RESTORE_ACCESS'
    | 'REMOVE_ENTRY';
  targetEmail: string;
  actorEmail: string;
  detail: string;
}

export interface ExecutiveDirectorySnapshotResponse {
  status: 'SUCCESS';
  superAdminEmails: string[];
  members: ExecutiveDirectoryMember[];
  auditLog: ExecutiveDirectoryAuditEvent[];
  serverNowMs: number;
}

async function getVerifiedGoogleBearer(forceRefresh = false): Promise<string | null> {
  if (!firebaseAuth?.currentUser) return null;
  try {
    return await firebaseAuth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function fetchExecutiveMe(): Promise<ExecutiveUserProfile | null> {
  const token = await getVerifiedGoogleBearer(false);
  if (!token) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), 8_000)
      : null;
  try {
    const res = await fetch('/api/autoelectric/executive/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { profile?: ExecutiveUserProfile };
    return data.profile ?? null;
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function fetchExecutiveDirectory(): Promise<ExecutiveDirectorySnapshotResponse> {
  const token = await getVerifiedGoogleBearer(false);
  if (!token) {
    throw new Error('Sign in with your Super Admin Gmail account first.');
  }
  const res = await fetch('/api/autoelectric/executive/users', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ExecutiveDirectorySnapshotResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to load Gmail team directory (${res.status}).`);
  }
  return data as ExecutiveDirectorySnapshotResponse;
}

export async function updateExecutiveUserRoleClient(params: {
  email: string;
  role: 'ADMIN' | 'MEMBER';
  accessStatus?: ClientExecutiveAccessStatus;
  note?: string;
}): Promise<ExecutiveDirectorySnapshotResponse> {
  const token = await getVerifiedGoogleBearer(false);
  if (!token) {
    throw new Error('Sign in with your Super Admin Gmail account first.');
  }
  const res = await fetch('/api/autoelectric/executive/users/role', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ExecutiveDirectorySnapshotResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to update Gmail role (${res.status}).`);
  }
  return data as ExecutiveDirectorySnapshotResponse;
}

export async function removeExecutiveUserClient(
  email: string
): Promise<ExecutiveDirectorySnapshotResponse> {
  const token = await getVerifiedGoogleBearer(false);
  if (!token) {
    throw new Error('Sign in with your Super Admin Gmail account first.');
  }
  const res = await fetch('/api/autoelectric/executive/users/remove', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ExecutiveDirectorySnapshotResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to remove Gmail entry (${res.status}).`);
  }
  return data as ExecutiveDirectorySnapshotResponse;
}
