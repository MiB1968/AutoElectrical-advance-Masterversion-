/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ExecutiveRole = 'SUPER_ADMIN' | 'ADMIN' | 'MEMBER';
export type ExecutiveAccessStatus = 'ALLOWED' | 'SUSPENDED';

export interface ExecutiveGmailRecord {
  email: string;
  role: 'ADMIN' | 'MEMBER';
  accessStatus: ExecutiveAccessStatus;
  displayName: string | null;
  note: string;
  lastSignInUid: string | null;
  lastSignInAtMs: number | null;
  signInCount: number;
  updatedBy: string;
  updatedAtMs: number;
  createdAtMs: number;
}

export type ExecutiveAuditAction =
  | 'REGISTER_MEMBER'
  | 'PROMOTE_ADMIN'
  | 'DEMOTE_ADMIN'
  | 'SUSPEND_ACCESS'
  | 'RESTORE_ACCESS'
  | 'REMOVE_ENTRY';

export interface ExecutiveGovernanceAuditEvent {
  eventId: string;
  timestampMs: number;
  action: ExecutiveAuditAction;
  targetEmail: string;
  actorEmail: string;
  detail: string;
}

export interface ExecutiveUserAccessResolution {
  authenticated: boolean;
  email: string | null;
  uid: string | null;
  role: ExecutiveRole;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  accessStatus: ExecutiveAccessStatus;
  canAccessBench: boolean;
}

export interface ExecutiveDirectorySnapshotPayload {
  schemaVersion: 1;
  updatedAtMs: number;
  members: ExecutiveGmailRecord[];
  auditLog: ExecutiveGovernanceAuditEvent[];
}

export const DEFAULT_SUPER_ADMIN_EMAILS = [
  'rubenllego12@gmail.com',
  'rubenlleg12@gmail.com',
] as const;

const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EXECUTIVE_MEMBERS = 500;
const MAX_EXECUTIVE_AUDIT_EVENTS = 500;

const membersByEmail = new Map<string, ExecutiveGmailRecord>();
const executiveAuditEvents: ExecutiveGovernanceAuditEvent[] = [];

let isExecutiveStoreLoaded = false;
let customExecutiveStorePath: string | null = null;
let executiveSqlSyncHook: ((payload: ExecutiveDirectorySnapshotPayload) => Promise<void>) | null = null;
let pendingExecutiveSqlSync: Promise<void> = Promise.resolve();

export function normalizeGmailAddress(raw: string | null | undefined): string {
  return String(raw || '').trim().toLowerCase();
}

export function getSuperAdminEmails(env: NodeJS.ProcessEnv = process.env): string[] {
  const combined = new Set<string>(DEFAULT_SUPER_ADMIN_EMAILS);
  const extra = (env.VECL_SUPER_ADMIN_EMAILS || '')
    .split(',')
    .map((s) => normalizeGmailAddress(s))
    .filter((s) => s.length > 3 && EMAIL_VALIDATION_REGEX.test(s));
  for (const email of extra) {
    combined.add(email);
  }
  return Array.from(combined);
}

export function isSuperAdminEmail(
  email: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const clean = normalizeGmailAddress(email);
  if (!clean) return false;
  return getSuperAdminEmails(env).includes(clean);
}

function resolveExecutiveStoreFilePath(): string {
  if (customExecutiveStorePath) return customExecutiveStorePath;
  if (process.env.VECL_EXECUTIVE_DIRECTORY_PATH?.trim()) {
    return path.resolve(process.env.VECL_EXECUTIVE_DIRECTORY_PATH.trim());
  }
  const baseDir = process.env.VECL_DATA_DIR?.trim()
    ? path.resolve(process.env.VECL_DATA_DIR.trim())
    : process.env.VERCEL === '1'
      ? path.join(os.tmpdir(), 'autoelectric-lab-pro-data')
      : path.resolve(process.cwd(), '.data');
  return path.join(baseDir, 'executive-gmail-directory.json');
}

function buildSnapshotPayload(nowMs = Date.now()): ExecutiveDirectorySnapshotPayload {
  return {
    schemaVersion: 1,
    updatedAtMs: nowMs,
    members: Array.from(membersByEmail.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    auditLog: executiveAuditEvents.slice(0, MAX_EXECUTIVE_AUDIT_EVENTS),
  };
}

function persistExecutiveStore(nowMs = Date.now()): void {
  const payload = buildSnapshotPayload(nowMs);
  if (process.env.NODE_ENV !== 'test' && executiveSqlSyncHook) {
    const syncOp = Promise.resolve(executiveSqlSyncHook(payload)).catch((err) => {
      console.warn('[ExecutiveDirectory] PostgreSQL sync failed (non-fatal):', err);
    });
    pendingExecutiveSqlSync = pendingExecutiveSqlSync.then(() => syncOp, () => syncOp);
  }
  try {
    const filePath = resolveExecutiveStoreFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${nowMs}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.warn('[ExecutiveDirectory] Local store write warning:', err);
  }
}

function applySnapshotData(parsed: Partial<ExecutiveDirectorySnapshotPayload> | null | undefined): void {
  if (!parsed || typeof parsed !== 'object') return;
  if (Array.isArray(parsed.members)) {
    for (const item of parsed.members) {
      const email = normalizeGmailAddress(item?.email);
      if (!email || !EMAIL_VALIDATION_REGEX.test(email)) continue;
      if (isSuperAdminEmail(email)) continue;
      membersByEmail.set(email, {
        email,
        role: item.role === 'ADMIN' ? 'ADMIN' : 'MEMBER',
        accessStatus: item.accessStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ALLOWED',
        displayName: typeof item.displayName === 'string' && item.displayName.trim() ? item.displayName.trim().slice(0, 120) : null,
        note: typeof item.note === 'string' ? item.note.trim().slice(0, 160) : '',
        lastSignInUid: typeof item.lastSignInUid === 'string' ? item.lastSignInUid : null,
        lastSignInAtMs: typeof item.lastSignInAtMs === 'number' ? item.lastSignInAtMs : null,
        signInCount: typeof item.signInCount === 'number' && Number.isFinite(item.signInCount) ? Math.max(0, Math.trunc(item.signInCount)) : 0,
        updatedBy: typeof item.updatedBy === 'string' && item.updatedBy.trim() ? item.updatedBy.trim() : 'Super Admin',
        updatedAtMs: typeof item.updatedAtMs === 'number' ? item.updatedAtMs : Date.now(),
        createdAtMs: typeof item.createdAtMs === 'number' ? item.createdAtMs : Date.now(),
      });
    }
  }
  if (Array.isArray(parsed.auditLog)) {
    executiveAuditEvents.length = 0;
    for (const evt of parsed.auditLog) {
      if (evt && typeof evt.eventId === 'string' && typeof evt.targetEmail === 'string') {
        executiveAuditEvents.push(evt);
      }
    }
    executiveAuditEvents.sort((a, b) => b.timestampMs - a.timestampMs);
    if (executiveAuditEvents.length > MAX_EXECUTIVE_AUDIT_EVENTS) {
      executiveAuditEvents.length = MAX_EXECUTIVE_AUDIT_EVENTS;
    }
  }
}

function ensureExecutiveStoreLoaded(): void {
  if (isExecutiveStoreLoaded) return;
  isExecutiveStoreLoaded = true;
  const filePath = resolveExecutiveStoreFilePath();
  if (!fs.existsSync(filePath)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ExecutiveDirectorySnapshotPayload>;
    applySnapshotData(parsed);
  } catch (err) {
    console.warn('[ExecutiveDirectory] Unable to parse directory snapshot:', err);
  }
}

export function setExecutiveDirectoryPathForTests(filePath: string | null): void {
  customExecutiveStorePath = filePath;
  membersByEmail.clear();
  executiveAuditEvents.length = 0;
  isExecutiveStoreLoaded = false;
}

export function resetExecutiveDirectoryForTests(): void {
  membersByEmail.clear();
  executiveAuditEvents.length = 0;
  isExecutiveStoreLoaded = true;
  const filePath = resolveExecutiveStoreFilePath();
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors
  }
}

export function registerExecutiveDirectorySqlSyncHook(
  hook: ((payload: ExecutiveDirectorySnapshotPayload) => Promise<void>) | null
): void {
  executiveSqlSyncHook = hook;
}

export function hydrateExecutiveDirectoryFromSql(
  snapshot: Partial<ExecutiveDirectorySnapshotPayload> | null | undefined
): void {
  ensureExecutiveStoreLoaded();
  if (!snapshot) return;
  applySnapshotData(snapshot);
  isExecutiveStoreLoaded = true;
}

export async function flushPendingExecutiveDirectorySqlSync(): Promise<void> {
  await pendingExecutiveSqlSync.catch(() => {});
}

function appendAuditEvent(evt: Omit<ExecutiveGovernanceAuditEvent, 'eventId'>): void {
  executiveAuditEvents.unshift({
    ...evt,
    eventId: `exec_evt_${crypto.randomBytes(6).toString('hex')}`,
  });
  if (executiveAuditEvents.length > MAX_EXECUTIVE_AUDIT_EVENTS) {
    executiveAuditEvents.length = MAX_EXECUTIVE_AUDIT_EVENTS;
  }
}

export function resolveExecutiveUserAccess(user: {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  displayName?: string | null;
}, nowMs = Date.now()): ExecutiveUserAccessResolution {
  ensureExecutiveStoreLoaded();
  const cleanEmail = normalizeGmailAddress(user.email);
  const uid = typeof user.uid === 'string' && user.uid.trim() ? user.uid.trim() : null;

  if (!uid || !cleanEmail || !user.emailVerified) {
    return {
      authenticated: false,
      email: cleanEmail || null,
      uid,
      role: 'MEMBER',
      isSuperAdmin: false,
      isAdmin: false,
      accessStatus: 'SUSPENDED',
      canAccessBench: false,
    };
  }

  if (isSuperAdminEmail(cleanEmail)) {
    return {
      authenticated: true,
      email: cleanEmail,
      uid,
      role: 'SUPER_ADMIN',
      isSuperAdmin: true,
      isAdmin: true,
      accessStatus: 'ALLOWED',
      canAccessBench: true,
    };
  }

  let rec = membersByEmail.get(cleanEmail);
  let changed = false;
  if (!rec) {
    if (membersByEmail.size < MAX_EXECUTIVE_MEMBERS) {
      rec = {
        email: cleanEmail,
        role: 'MEMBER',
        accessStatus: 'ALLOWED',
        displayName: user.displayName ? user.displayName.trim().slice(0, 120) : null,
        note: 'Self-registered Gmail account',
        lastSignInUid: uid,
        lastSignInAtMs: nowMs,
        signInCount: 1,
        updatedBy: 'Google Sign-In',
        updatedAtMs: nowMs,
        createdAtMs: nowMs,
      };
      membersByEmail.set(cleanEmail, rec);
      appendAuditEvent({
        timestampMs: nowMs,
        action: 'REGISTER_MEMBER',
        targetEmail: cleanEmail,
        actorEmail: cleanEmail,
        detail: 'Signed in via verified Gmail account (Member role).',
      });
      changed = true;
    } else {
      return {
        authenticated: true,
        email: cleanEmail,
        uid,
        role: 'MEMBER',
        isSuperAdmin: false,
        isAdmin: false,
        accessStatus: 'ALLOWED',
        canAccessBench: true,
      };
    }
  } else {
    const recentSignIn = rec.lastSignInAtMs !== null && nowMs - rec.lastSignInAtMs < 60_000;
    if (!recentSignIn || rec.lastSignInUid !== uid) {
      rec.lastSignInUid = uid;
      rec.lastSignInAtMs = nowMs;
      rec.signInCount += 1;
      if (user.displayName?.trim() && !rec.displayName) {
        rec.displayName = user.displayName.trim().slice(0, 120);
      }
      changed = true;
    }
  }

  if (changed) {
    persistExecutiveStore(nowMs);
  }

  const allowed = rec.accessStatus === 'ALLOWED';
  const role: ExecutiveRole = rec.role === 'ADMIN' ? 'ADMIN' : 'MEMBER';
  return {
    authenticated: true,
    email: cleanEmail,
    uid,
    role,
    isSuperAdmin: false,
    isAdmin: allowed && role === 'ADMIN',
    accessStatus: rec.accessStatus,
    canAccessBench: allowed,
  };
}

export function isEmailPromotedAdmin(email: string | null | undefined): boolean {
  ensureExecutiveStoreLoaded();
  const clean = normalizeGmailAddress(email);
  if (!clean) return false;
  if (isSuperAdminEmail(clean)) return true;
  const rec = membersByEmail.get(clean);
  return Boolean(rec && rec.role === 'ADMIN' && rec.accessStatus === 'ALLOWED');
}

export function setExecutiveMemberRole(params: {
  targetEmail: string;
  role: 'ADMIN' | 'MEMBER';
  accessStatus?: ExecutiveAccessStatus;
  note?: string;
  actorEmail: string;
  nowMs?: number;
}): ExecutiveGmailRecord {
  ensureExecutiveStoreLoaded();
  const nowMs = params.nowMs ?? Date.now();
  const targetEmail = normalizeGmailAddress(params.targetEmail);
  const actorEmail = normalizeGmailAddress(params.actorEmail) || 'super-admin';

  if (!targetEmail || targetEmail.length > 254 || !EMAIL_VALIDATION_REGEX.test(targetEmail)) {
    throw new Error('INVALID_EMAIL_ADDRESS');
  }
  if (isSuperAdminEmail(targetEmail)) {
    throw new Error('CANNOT_MODIFY_SUPER_ADMIN');
  }

  const existing = membersByEmail.get(targetEmail);
  const nextRole: 'ADMIN' | 'MEMBER' = params.role === 'ADMIN' ? 'ADMIN' : 'MEMBER';
  const nextStatus: ExecutiveAccessStatus =
    params.accessStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ALLOWED';
  const nextNote =
    typeof params.note === 'string'
      ? params.note.trim().slice(0, 160)
      : existing?.note || (nextRole === 'ADMIN' ? 'Promoted by Super Admin' : '');

  const updated: ExecutiveGmailRecord = existing
    ? {
        ...existing,
        role: nextRole,
        accessStatus: nextStatus,
        note: nextNote,
        updatedBy: actorEmail,
        updatedAtMs: nowMs,
      }
    : {
        email: targetEmail,
        role: nextRole,
        accessStatus: nextStatus,
        displayName: null,
        note: nextNote,
        lastSignInUid: null,
        lastSignInAtMs: null,
        signInCount: 0,
        updatedBy: actorEmail,
        updatedAtMs: nowMs,
        createdAtMs: nowMs,
      };

  membersByEmail.set(targetEmail, updated);

  if (existing && existing.accessStatus !== nextStatus) {
    appendAuditEvent({
      timestampMs: nowMs,
      action: nextStatus === 'SUSPENDED' ? 'SUSPEND_ACCESS' : 'RESTORE_ACCESS',
      targetEmail,
      actorEmail,
      detail: `${targetEmail} access ${nextStatus === 'SUSPENDED' ? 'suspended' : 'restored'} by Super Admin.`,
    });
  }
  if (!existing || existing.role !== nextRole) {
    appendAuditEvent({
      timestampMs: nowMs,
      action: nextRole === 'ADMIN' ? 'PROMOTE_ADMIN' : 'DEMOTE_ADMIN',
      targetEmail,
      actorEmail,
      detail:
        nextRole === 'ADMIN'
          ? `Promoted ${targetEmail} to Executive Admin.`
          : existing
            ? `Changed ${targetEmail} to standard Gmail Member.`
            : `Pre-registered ${targetEmail} as Gmail Member.`,
    });
  }

  persistExecutiveStore(nowMs);
  return updated;
}

export function removeExecutiveMember(params: {
  targetEmail: string;
  actorEmail: string;
  nowMs?: number;
}): { removed: boolean } {
  ensureExecutiveStoreLoaded();
  const nowMs = params.nowMs ?? Date.now();
  const targetEmail = normalizeGmailAddress(params.targetEmail);
  const actorEmail = normalizeGmailAddress(params.actorEmail) || 'super-admin';

  if (!targetEmail || !EMAIL_VALIDATION_REGEX.test(targetEmail)) {
    throw new Error('INVALID_EMAIL_ADDRESS');
  }
  if (isSuperAdminEmail(targetEmail)) {
    throw new Error('CANNOT_MODIFY_SUPER_ADMIN');
  }

  const existed = membersByEmail.delete(targetEmail);
  if (existed) {
    appendAuditEvent({
      timestampMs: nowMs,
      action: 'REMOVE_ENTRY',
      targetEmail,
      actorEmail,
      detail: `Removed ${targetEmail} from Executive team directory.`,
    });
    persistExecutiveStore(nowMs);
  }
  return { removed: existed };
}

export function getExecutiveDirectorySnapshot(): {
  superAdminEmails: string[];
  members: ExecutiveGmailRecord[];
  auditLog: ExecutiveGovernanceAuditEvent[];
  serverNowMs: number;
} {
  ensureExecutiveStoreLoaded();
  const nowMs = Date.now();
  const snap = buildSnapshotPayload(nowMs);
  return {
    superAdminEmails: getSuperAdminEmails(),
    members: snap.members,
    auditLog: snap.auditLog,
    serverNowMs: nowMs,
  };
}
