/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Crown,
  Mail,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  type ExecutiveDirectoryAuditEvent,
  type ExecutiveDirectoryMember,
  fetchExecutiveDirectory,
  removeExecutiveUserClient,
  updateExecutiveUserRoleClient,
} from '../../services/executiveAuthClientService';
import { useAuth } from '../../context/AuthContext';
import { useTrialAccess } from '../../context/TrialAccessContext';

export interface SuperAdminAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SuperAdminAccessModal: React.FC<SuperAdminAccessModalProps> = ({
  isOpen,
  onClose,
}) => {
  const titleId = useId();
  const { user } = useAuth();
  const { isSuperAdmin } = useTrialAccess();

  const [loading, setLoading] = useState(false);
  const [savingEmail, setSavingEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [superAdminEmails, setSuperAdminEmails] = useState<string[]>([]);
  const [members, setMembers] = useState<ExecutiveDirectoryMember[]>([]);
  const [auditLog, setAuditLog] = useState<ExecutiveDirectoryAuditEvent[]>([]);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'MEMBER'>('ADMIN');
  const [inviteNote, setInviteNote] = useState('');

  const loadDirectory = useCallback(async () => {
    if (!isOpen || !isSuperAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const snap = await fetchExecutiveDirectory();
      setSuperAdminEmails(snap.superAdminEmails);
      setMembers(snap.members);
      setAuditLog(snap.auditLog);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Gmail directory.');
    } finally {
      setLoading(false);
    }
  }, [isOpen, isSuperAdmin]);

  useEffect(() => {
    if (isOpen && isSuperAdmin) {
      void loadDirectory();
    }
  }, [isOpen, isSuperAdmin, loadDirectory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleAssignGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setErrorMsg('Enter a valid Gmail address.');
      return;
    }
    setSavingEmail(cleaned);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const snap = await updateExecutiveUserRoleClient({
        email: cleaned,
        role: inviteRole,
        accessStatus: 'ALLOWED',
        note: inviteNote.trim() || undefined,
      });
      setSuperAdminEmails(snap.superAdminEmails);
      setMembers(snap.members);
      setAuditLog(snap.auditLog);
      setInviteEmail('');
      setInviteNote('');
      setSuccessMsg(
        inviteRole === 'ADMIN'
          ? `Appointed ${cleaned} as Executive Admin.`
          : `Added ${cleaned} as approved Gmail Member.`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to assign Gmail role.');
    } finally {
      setSavingEmail(null);
    }
  };

  const handleUpdateMember = async (
    rec: ExecutiveDirectoryMember,
    nextRole: 'ADMIN' | 'MEMBER',
    nextStatus: 'ALLOWED' | 'SUSPENDED'
  ) => {
    setSavingEmail(rec.email);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const snap = await updateExecutiveUserRoleClient({
        email: rec.email,
        role: nextRole,
        accessStatus: nextStatus,
        note: rec.note,
      });
      setSuperAdminEmails(snap.superAdminEmails);
      setMembers(snap.members);
      setAuditLog(snap.auditLog);
      setSuccessMsg(
        nextStatus === 'SUSPENDED'
          ? `Suspended bench access for ${rec.email}.`
          : `Updated ${rec.email} -> ${nextRole} (${nextStatus}).`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update member role.');
    } finally {
      setSavingEmail(null);
    }
  };

  const handleRemoveMember = async (email: string) => {
    setSavingEmail(email);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const snap = await removeExecutiveUserClient(email);
      setSuperAdminEmails(snap.superAdminEmails);
      setMembers(snap.members);
      setAuditLog(snap.auditLog);
      setSuccessMsg(`Removed ${email} from team directory.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove entry.');
    } finally {
      setSavingEmail(null);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="super-admin-access-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-2xl border border-[#1C2E54] bg-[#080F20] text-[#F1F5FB] shadow-2xl overflow-hidden">
        {/* Top Header */}
        <header className="flex items-center justify-between gap-3 border-b border-[#1C2E54] bg-[#05070D] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#20D997]/60 bg-[#0A2620] text-[#20D997] shrink-0">
              <Crown className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="font-hud text-sm sm:text-base font-bold text-white truncate">
                Super Admin · Gmail Admin Governance
              </h2>
              <p className="text-[11px] font-mono text-[#9EB0C9] truncate">
                Signed in: {user?.email || 'Not verified'} · Only Super Admin appoints Admins
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDirectory()}
              disabled={loading || !isSuperAdmin}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#1C2E54] bg-[#0D162B] px-3 text-xs font-medium text-[#C5D0E0] hover:border-[#155EEF] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Super Admin console"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#1C2E54] bg-[#0D162B] text-[#9EB0C9] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!isSuperAdmin ? (
            <div className="rounded-lg border border-[#CF6464]/60 bg-[#2C181A] p-4 text-xs text-[#F2D5D5] flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[#CF6464] shrink-0 mt-0.5" />
              <span>
                Restricted: Only the Super Admin owner Gmail account can appoint or revoke Admins.
              </span>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#CF6464]/60 bg-[#2C181A] px-3.5 py-2.5 text-xs text-[#F2D5D5] flex items-start gap-2"
                >
                  <AlertTriangle className="h-4 w-4 text-[#CF6464] shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  className="rounded-lg border border-[#20D997]/55 bg-[#0A2620] px-3.5 py-2.5 text-xs text-[#B8F5DF] flex items-start gap-2"
                >
                  <CheckCircle2 className="h-4 w-4 text-[#20D997] shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* Super Admin Accounts Banner */}
              <div className="rounded-xl border border-[#20D997]/40 bg-[#0A2620]/50 px-4 py-3 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#20D997]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Executive Super Admin Authority</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {superAdminEmails.map((email) => (
                    <span
                      key={email}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#20D997]/50 bg-[#05070D] px-2.5 py-1 font-mono text-[11px] text-white"
                    >
                      <Crown className="h-3 w-3 text-[#20D997]" />
                      <span>{email}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Appoint Admin / Add Gmail User Form */}
              <form
                onSubmit={handleAssignGmail}
                className="rounded-xl border border-[#1C2E54] bg-[#05070D] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#F1F5FB]">
                    <UserPlus className="h-4 w-4 text-[#155EEF]" />
                    <span>Assign Gmail Role (Appoint Admin or Approve Member)</span>
                  </div>
                  <span className="font-mono text-[10px] text-[#7CB3FF]">NO PIN REQUIRED</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5 relative">
                    <Mail className="h-3.5 w-3.5 text-[#6C809E] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="user.name@gmail.com"
                      className="w-full min-h-[40px] rounded-md border border-[#1C2E54] bg-[#080F20] pl-8 pr-3 text-xs text-white placeholder:text-[#6C809E] focus:border-[#155EEF] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      aria-label="Assigned Role"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value === 'ADMIN' ? 'ADMIN' : 'MEMBER')}
                      className="w-full min-h-[40px] rounded-md border border-[#1C2E54] bg-[#080F20] px-2.5 text-xs font-semibold text-white focus:border-[#155EEF] focus:outline-none"
                    >
                      <option value="ADMIN">Admin (Full Controls)</option>
                      <option value="MEMBER">Member (Bench Access)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4 flex gap-2">
                    <input
                      type="text"
                      value={inviteNote}
                      onChange={(e) => setInviteNote(e.target.value)}
                      placeholder="Note / Name (optional)"
                      maxLength={80}
                      className="flex-1 min-w-0 min-h-[40px] rounded-md border border-[#1C2E54] bg-[#080F20] px-2.5 text-xs text-white placeholder:text-[#6C809E] focus:border-[#155EEF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={Boolean(savingEmail)}
                      className="shrink-0 min-h-[40px] rounded-md bg-[#155EEF] px-3.5 text-xs font-bold text-white hover:bg-[#256FF5] disabled:opacity-50 cursor-pointer"
                    >
                      {savingEmail ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </div>
              </form>

              {/* Team Gmail Directory */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C5D0E0]">
                    <Users className="h-4 w-4 text-[#7CB3FF]" />
                    <span>Signed-In &amp; Assigned Gmail Accounts ({members.length})</span>
                  </div>
                  <span className="font-mono text-[10.5px] text-[#9EB0C9]">
                    Admins: {members.filter((m) => m.role === 'ADMIN' && m.accessStatus === 'ALLOWED').length}
                  </span>
                </div>

                {members.length === 0 ? (
                  <div className="rounded-xl border border-[#1C2E54] bg-[#05070D] px-4 py-6 text-center text-xs text-[#9EB0C9]">
                    No additional Gmail accounts have signed in or been added yet. Add a teammate&apos;s Gmail above or promote users once they sign in.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {members.map((rec) => {
                      const busy = savingEmail === rec.email;
                      const isAdmin = rec.role === 'ADMIN';
                      const isSuspended = rec.accessStatus === 'SUSPENDED';
                      return (
                        <div
                          key={rec.email}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-[#1C2E54] bg-[#05070D] px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-white truncate">
                                {rec.email}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                  isAdmin
                                    ? 'bg-[#102B68] text-[#7CB3FF] border border-[#155EEF]/60'
                                    : 'bg-[#18222C] text-[#AEB9C4] border border-[#384550]'
                                }`}
                              >
                                {rec.role}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                  isSuspended
                                    ? 'bg-[#2C181A] text-[#CF6464] border border-[#CF6464]/50'
                                    : 'bg-[#0A2620] text-[#20D997] border border-[#20D997]/40'
                                }`}
                              >
                                {rec.accessStatus}
                              </span>
                            </div>
                            <div className="font-mono text-[10.5px] text-[#8EA2BD]">
                              {rec.displayName ? `${rec.displayName} · ` : ''}
                              {rec.note ? `${rec.note} · ` : ''}
                              Sign-ins: {rec.signInCount}
                              {rec.lastSignInAtMs
                                ? ` · Last: ${new Date(rec.lastSignInAtMs).toLocaleDateString()}`
                                : ' · Invited (not signed in yet)'}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdateMember(
                                  rec,
                                  isAdmin ? 'MEMBER' : 'ADMIN',
                                  rec.accessStatus
                                )
                              }
                              className={`inline-flex h-8 items-center gap-1 rounded border px-2.5 font-mono text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                                isAdmin
                                  ? 'border-[#384550] bg-[#18222C] text-[#C5D0E0] hover:border-[#FFB547] hover:text-[#FFB547]'
                                  : 'border-[#155EEF]/70 bg-[#102B68] text-[#7CB3FF] hover:bg-[#155EEF] hover:text-white'
                              }`}
                            >
                              <Shield className="h-3 w-3" />
                              <span>{isAdmin ? 'Demote Member' : 'Make Admin'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdateMember(
                                  rec,
                                  rec.role,
                                  isSuspended ? 'ALLOWED' : 'SUSPENDED'
                                )
                              }
                              className={`inline-flex h-8 items-center gap-1 rounded border px-2.5 font-mono text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                                isSuspended
                                  ? 'border-[#20D997]/60 bg-[#0A2620] text-[#20D997]'
                                  : 'border-[#CF6464]/50 bg-[#2C181A] text-[#F2D5D5]'
                              }`}
                            >
                              <Ban className="h-3 w-3" />
                              <span>{isSuspended ? 'Restore' : 'Suspend'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRemoveMember(rec.email)}
                              aria-label={`Remove ${rec.email}`}
                              title="Remove entry"
                              className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#384550] bg-[#111820] text-[#9EB0C9] hover:border-[#CF6464] hover:text-[#CF6464] cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent Governance Audit Log */}
              {auditLog.length > 0 && (
                <div className="space-y-1.5 border-t border-[#1C2E54] pt-3">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#8EA2BD]">
                    Recent Super Admin Role Changes
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1 font-mono text-[10.5px]">
                    {auditLog.slice(0, 20).map((evt) => (
                      <div
                        key={evt.eventId}
                        className="flex items-center justify-between gap-2 rounded bg-[#05070D] px-2.5 py-1.5 text-[#C5D0E0]"
                      >
                        <span className="truncate">{evt.detail}</span>
                        <span className="shrink-0 text-[#6C809E]">
                          {new Date(evt.timestampMs).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
