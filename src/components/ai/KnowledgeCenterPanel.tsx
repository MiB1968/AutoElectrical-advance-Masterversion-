/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  getBenchAuthorizationAuditLog,
  type BenchAuthorizationAuditEntry,
} from '../../services/benchActionAuthorizationSystem';
import {
  approveKnowledgeEntry,
  getAllVerifiedKnowledgeEntries,
  getKnowledgeCenterStats,
  rejectKnowledgeEntry,
  subscribeVerifiedKnowledgeUpdates,
  synchronizeKnowledgeEntries,
  type KnowledgeAdminAuthContext,
} from '../../services/ai/localKnowledgeDB';
import { useAuth } from '../../context/AuthContext';
import { useTrialAccess } from '../../context/TrialAccessContext';
import { getAdminPinToken } from '../../services/trialPinClientService';
import type { BilingualLang, VerifiedKnowledgeRecord } from '../../types/aiAssistant';

export type KnowledgeFilterTab = 'ALL' | 'APPROVED' | 'AWAITING_REVIEW' | 'CONFLICT_FLAGGED';
export type KnowledgePanelSection = 'KNOWLEDGE_CENTER' | 'SAFETY_AUDIT';

export interface KnowledgeCenterPanelProps {
  compact?: boolean;
  lang?: BilingualLang;
  initialSection?: KnowledgePanelSection;
  hideSectionSwitcher?: boolean;
  onStatsChange?: (stats: {
    totalRecords: number;
    approvedCount: number;
    awaitingReviewCount: number;
    conflictCount: number;
    rejectedCount: number;
    syncedCloudCount: number;
    totalReuseHits: number;
    auditCount: number;
  }) => void;
}

export const KnowledgeCenterPanel: React.FC<KnowledgeCenterPanelProps> = ({
  compact = false,
  lang = 'EN',
  initialSection = 'KNOWLEDGE_CENTER',
  hideSectionSwitcher = false,
  onStatsChange,
}) => {
  const { user } = useAuth();
  const { accessMode, isMasterAdminOrOwner } = useTrialAccess();
  const [section, setSection] = useState<KnowledgePanelSection>(initialSection);
  const [records, setRecords] = useState<VerifiedKnowledgeRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<KnowledgeFilterTab>('ALL');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [evidenceByRecordId, setEvidenceByRecordId] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [auditEntries, setAuditEntries] = useState<BenchAuthorizationAuditEntry[]>([]);
  const [stats, setStats] = useState({
    totalRecords: 0,
    approvedCount: 0,
    awaitingReviewCount: 0,
    conflictCount: 0,
    rejectedCount: 0,
    syncedCloudCount: 0,
    totalReuseHits: 0,
  });

  const adminAuth = useMemo<KnowledgeAdminAuthContext>(() => {
    const isPinAdmin = Boolean(getAdminPinToken()) || accessMode === 'ADMIN';
    const isFirebaseAdmin = Boolean(user?.emailVerified && isMasterAdminOrOwner);
    const isAdminVerified = isPinAdmin || isFirebaseAdmin;
    return {
      actorId: user?.email || (isPinAdmin ? 'Master Admin PIN' : 'Guest Technician'),
      role: isPinAdmin ? 'PIN_ADMIN' : isFirebaseAdmin ? 'FIREBASE_ADMIN' : 'TRIAL_PIN',
      isAdminVerified,
    };
  }, [accessMode, isMasterAdminOrOwner, user?.email, user?.emailVerified]);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const refreshData = useCallback(async () => {
    try {
      const [nextRecords, nextStats] = await Promise.all([
        getAllVerifiedKnowledgeEntries(),
        getKnowledgeCenterStats(),
      ]);
      const nextAudits = [...getBenchAuthorizationAuditLog()];
      setRecords(nextRecords);
      setStats(nextStats);
      setAuditEntries(nextAudits);
      onStatsChange?.({
        ...nextStats,
        auditCount: nextAudits.length,
      });
    } finally {
      setIsLoading(false);
    }
  }, [onStatsChange]);

  useEffect(() => {
    void refreshData();
    return subscribeVerifiedKnowledgeUpdates(() => {
      void refreshData();
    });
  }, [refreshData]);

  const handleApprove = async (id: string) => {
    setActionError(null);
    const evidenceNote = (evidenceByRecordId[id] || '').trim();
    try {
      await approveKnowledgeEntry(id, evidenceNote, adminAuth);
      setEvidenceByRecordId((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await refreshData();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Admin verification and evidence note are required.'
      );
    }
  };

  const handleReject = async (id: string) => {
    setActionError(null);
    const reasonNote =
      (evidenceByRecordId[id] || '').trim() || 'Rejected by Admin in Knowledge Center';
    try {
      await rejectKnowledgeEntry(id, reasonNote, adminAuth);
      await refreshData();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Admin authorization is required to reject entries.'
      );
    }
  };

  const handleSync = async () => {
    const result = await synchronizeKnowledgeEntries();
    await refreshData();
    setSyncNotice(
      result.syncedCount > 0
        ? `Synchronized ${result.syncedCount} Admin-verified entry(s) (${result.totalApproved} approved, ${result.skippedUnverifiedCount} unverified withheld).`
        : `All ${result.totalApproved} Admin-verified entries are synchronized (${result.skippedUnverifiedCount} unverified withheld locally).`
    );
  };

  const filteredRecords = useMemo(() => {
    return records.filter((rec) => {
      const status = rec.reviewStatus || 'AWAITING_REVIEW';
      if (filterTab === 'APPROVED' && status !== 'APPROVED') return false;
      if (filterTab === 'AWAITING_REVIEW' && status !== 'AWAITING_REVIEW') return false;
      if (
        filterTab === 'CONFLICT_FLAGGED' &&
        status !== 'CONFLICT_FLAGGED' &&
        rec.classification !== 'CONFLICTING_INFORMATION'
      ) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      return (
        rec.subject.toLowerCase().includes(q) ||
        rec.rootCauseSummary.toLowerCase().includes(q) ||
        rec.tokens.some((t) => t.toLowerCase().includes(q)) ||
        (rec.originalQuestion && rec.originalQuestion.toLowerCase().includes(q))
      );
    });
  }, [records, filterTab, searchQuery]);

  return (
    <div
      data-testid="knowledge-center-panel"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#111820] text-[#F0F0ED]"
    >
      {!hideSectionSwitcher && (
        <div className="px-3.5 py-2 border-b border-[#384550] bg-[#18222C] flex items-center justify-between gap-2 shrink-0">
          <div
            className="inline-flex items-center rounded border border-[#384550] bg-[#111820] p-0.5"
            role="tablist"
            aria-label="Knowledge and Safety View"
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === 'KNOWLEDGE_CENTER'}
              onClick={() => setSection('KNOWLEDGE_CENTER')}
              className={`px-2.5 py-1 rounded text-[10.5px] font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                section === 'KNOWLEDGE_CENTER'
                  ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]'
                  : 'text-[#8795A2] hover:text-[#AEB9C4] border border-transparent'
              }`}
            >
              <Database className="w-3 h-3 text-[#B8C1CA]" />
              <span>Verified DB</span>
              <span className="tabular-nums text-[#AEB9C4]">{stats.totalRecords}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'SAFETY_AUDIT'}
              onClick={() => setSection('SAFETY_AUDIT')}
              className={`px-2.5 py-1 rounded text-[10.5px] font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                section === 'SAFETY_AUDIT'
                  ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]'
                  : 'text-[#8795A2] hover:text-[#AEB9C4] border border-transparent'
              }`}
            >
              <ShieldCheck className="w-3 h-3 text-[#B8C1CA]" />
              <span>Safety Audit</span>
              <span className="tabular-nums text-[#AEB9C4]">{auditEntries.length}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleSync()}
            className="px-2.5 py-1 rounded border border-[#4D9A78]/60 bg-[#202B35] hover:bg-[#263440] font-mono text-[10px] font-semibold text-[#4D9A78] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Sync DB</span>
          </button>
        </div>
      )}

      {section === 'KNOWLEDGE_CENTER' ? (
        <div
          className={`flex-1 overflow-y-auto flex flex-col gap-3 ${
            compact ? 'p-3.5' : 'p-4'
          }`}
        >
          {/* Compact Quantitative Metrics Grid */}
          <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`}>
            <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
              <div className="font-mono text-[10px] text-[#AEB9C4]">Approved Local</div>
              <div className="text-lg font-mono font-semibold text-[#4D9A78] tabular-nums">
                {stats.approvedCount}
              </div>
              <div className="text-[10px] text-[#8795A2]">Served in trusted cache</div>
            </div>
            <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
              <div className="font-mono text-[10px] text-[#AEB9C4]">Awaiting Review</div>
              <div className="text-lg font-mono font-semibold text-[#D2A052] tabular-nums">
                {stats.awaitingReviewCount}
              </div>
              <div className="text-[10px] text-[#8795A2]">Excluded until verified</div>
            </div>
            <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
              <div className="font-mono text-[10px] text-[#AEB9C4]">Conflicts Flagged</div>
              <div className="text-lg font-mono font-semibold text-[#CF6464] tabular-nums">
                {stats.conflictCount}
              </div>
              <div className="text-[10px] text-[#8795A2]">Overwrite protected</div>
            </div>
            <div className="rounded border border-[#384550] bg-[#202B35] p-2.5">
              <div className="font-mono text-[10px] text-[#AEB9C4]">Offline Reuse Hits</div>
              <div className="text-lg font-mono font-semibold text-[#6D9FC4] tabular-nums">
                {stats.totalReuseHits}
              </div>
              <div className="text-[10px] text-[#8795A2] tabular-nums">
                {stats.syncedCloudCount} Cloud-Synced
              </div>
            </div>
          </div>

          {!adminAuth.isAdminVerified && (
            <div className="px-3 py-2 rounded border border-[#D2A052]/60 bg-[#18222C] text-[#D2A052] text-[11px] flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Read-only view: Admin PIN or verified Firebase Admin sign-in with verification
                evidence is required to approve or reject knowledge records.
              </span>
            </div>
          )}

          {actionError && (
            <div className="px-3 py-2 rounded border border-[#CF6464]/70 bg-[#202B35] text-[#CF6464] text-[11px] flex items-center justify-between gap-2">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="font-mono text-[10px] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Search & Segmented Filter Bar */}
          <div className="rounded border border-[#384550] bg-[#202B35] p-2.5 space-y-2">
            <div className="flex items-center gap-2 border-b border-[#384550] pb-2">
              <Search className="w-3.5 h-3.5 text-[#B8C1CA] shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search verified knowledge database"
                placeholder={
                  lang === 'TL'
                    ? 'Mag-search ng DTC, pinout, o diagnostic answer...'
                    : 'Search saved answers, DTCs, pinouts, or symptoms...'
                }
                className="bg-transparent text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:outline-none w-full font-sans"
              />
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div
                className="inline-flex items-center gap-1 flex-wrap"
                role="group"
                aria-label="Filter knowledge records"
              >
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'APPROVED', label: 'Approved' },
                    { id: 'AWAITING_REVIEW', label: 'Review' },
                    { id: 'CONFLICT_FLAGGED', label: 'Conflicts' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`px-2 py-1 rounded text-[10px] font-mono font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                      filterTab === tab.id
                        ? 'bg-[#263440] border border-[#B58A58] text-[#F0F0ED]'
                        : 'bg-[#18222C] border border-[#384550] text-[#8795A2] hover:text-[#AEB9C4]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {hideSectionSwitcher && (
                <button
                  type="button"
                  onClick={() => void handleSync()}
                  className="px-2.5 py-1 rounded border border-[#4D9A78]/60 bg-[#18222C] hover:bg-[#263440] font-mono text-[10px] font-semibold text-[#4D9A78] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Sync DB</span>
                </button>
              )}
            </div>
          </div>

          {syncNotice && (
            <div className="px-3 py-2 rounded border border-[#4D9A78]/65 bg-[#18222C] text-[#4D9A78] text-[11px] flex items-center justify-between gap-2">
              <span>{syncNotice}</span>
              <button
                type="button"
                onClick={() => setSyncNotice(null)}
                className="font-mono text-[10px] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {isLoading ? (
            <div className="rounded border border-[#384550] bg-[#202B35] p-5 text-center font-mono text-xs text-[#8795A2]">
              Loading AutoLabPro Verified Knowledge DB...
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="rounded border border-[#384550] bg-[#202B35] p-5 text-center text-xs text-[#AEB9C4] leading-relaxed">
              {lang === 'TL'
                ? 'Wala pang naka-save na tugma sa filter. Kapag sumagot ang AI sa bagong tanong, ise-stage ito bilang Awaiting Review para sa Admin verification.'
                : 'No knowledge records match the current filter. New AI responses stage as Awaiting Review and remain excluded from trusted cache until verified by an Admin.'}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filteredRecords.map((rec) => {
                const status = rec.reviewStatus || 'AWAITING_REVIEW';
                return (
                  <article
                    key={rec.id}
                    className="rounded border border-[#384550] bg-[#202B35] p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="min-w-0 space-y-0.5">
                        <h3 className="text-xs font-semibold text-[#F0F0ED] leading-snug">
                          {rec.subject}
                        </h3>
                        <div className="font-mono text-[10px] text-[#AEB9C4] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span
                            className={
                              status === 'APPROVED'
                                ? 'text-[#4D9A78] font-semibold'
                                : status === 'REJECTED' || status === 'CONFLICT_FLAGGED'
                                  ? 'text-[#CF6464] font-semibold'
                                  : 'text-[#D2A052] font-semibold'
                            }
                          >
                            {status.replace(/_/g, ' ')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#B8C1CA]">
                            {(rec.classification || 'UNIVERSAL_TRAINER_KNOWLEDGE').replace(/_/g, ' ')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">v{rec.version || 1}</span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.technicalCategory || 'GENERAL_BENCH'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.evidenceStatus || 'UNVERIFIED'}</span>
                        </div>
                      </div>

                      {adminAuth.isAdminVerified && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {status !== 'APPROVED' && (
                            <button
                              type="button"
                              onClick={() => void handleApprove(rec.id)}
                              className="px-2 py-1 rounded border border-[#4D9A78]/65 bg-[#18222C] hover:bg-[#263440] font-mono text-[10px] font-semibold text-[#4D9A78] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                          )}
                          {status !== 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => void handleReject(rec.id)}
                              className="px-2 py-1 rounded border border-[#CF6464]/70 bg-[#18222C] hover:bg-[#263440] font-mono text-[10px] text-[#CF6464] cursor-pointer whitespace-nowrap"
                            >
                              Reject
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {adminAuth.isAdminVerified && status !== 'APPROVED' && (
                      <div className="pt-1">
                        <input
                          type="text"
                          value={evidenceByRecordId[rec.id] || ''}
                          onChange={(e) =>
                            setEvidenceByRecordId((prev) => ({
                              ...prev,
                              [rec.id]: e.target.value,
                            }))
                          }
                          aria-label={`Verification evidence for ${rec.subject}`}
                          placeholder="Required Admin verification evidence (e.g., Verified on bench DMM + OEM EWD p.42)"
                          className="w-full rounded border border-[#384550] bg-[#18222C] px-2.5 py-1 text-[11px] text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
                        />
                      </div>
                    )}

                    {rec.conflictReason && (
                      <div className="p-2 rounded bg-[#18222C] border border-[#CF6464]/65 text-[#CF6464] text-[10.5px] flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{rec.conflictReason}</span>
                      </div>
                    )}

                    <div className="text-[11.5px] text-[#F0F0ED] font-sans leading-relaxed">
                      <span className="font-semibold text-[#AEB9C4]">Root Cause: </span>
                      {rec.rootCauseSummary}
                    </div>
                    <div className="text-[11px] text-[#D2A052] font-sans">
                      <span className="font-semibold">Safety: </span>
                      {rec.safetyWarning}
                    </div>
                    <div className="text-[11px] text-[#4D9A78] font-sans">
                      <span className="font-semibold">Verify: </span>
                      {rec.verificationStep}
                    </div>

                    {rec.approvedBy && rec.approvalEvidence && (
                      <div className="text-[10.5px] text-[#AEB9C4] font-mono bg-[#18222C] border border-[#384550] rounded px-2 py-1">
                        Verified by {rec.approvedBy} ({rec.approvedRole || 'ADMIN'}):{' '}
                        {rec.approvalEvidence}
                      </div>
                    )}

                    <div className="flex items-center justify-between font-mono text-[10px] text-[#8795A2] pt-1.5 border-t border-[#384550] flex-wrap gap-2">
                      <span>
                        {rec.ecuApplicability?.isUniversalTrainer !== false
                          ? 'Universal Trainer'
                          : `${rec.ecuApplicability?.brandKey || 'OEM'} ${rec.ecuApplicability?.modelName || ''}`}
                      </span>
                      <span className="tabular-nums">
                        {rec.hitCount || 0}× hits · {rec.syncStatus || 'LOCAL_ONLY'}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div
          className={`flex-1 overflow-y-auto flex flex-col gap-2.5 ${
            compact ? 'p-3.5' : 'p-4'
          }`}
        >
          <p className="text-xs text-[#AEB9C4] font-sans leading-relaxed">
            Every AI, voice command, macro step, and bench operation passes through the centralized
            Bench Action Authorization System (
            <span className="font-mono text-[#D2A052]">ALLOW | CONFIRM | BLOCK</span>).
          </p>
          {auditEntries.length === 0 ? (
            <div className="rounded border border-[#384550] bg-[#202B35] p-5 text-center font-mono text-xs text-[#8795A2]">
              No bench authorization events recorded in this session yet.
            </div>
          ) : (
            auditEntries.map((entry) => (
              <div
                key={entry.id}
                className="rounded border border-[#384550] bg-[#202B35] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[10px]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`font-bold ${
                        entry.decision === 'ALLOW'
                          ? 'text-[#4D9A78]'
                          : entry.decision === 'CONFIRM'
                            ? 'text-[#D2A052]'
                            : 'text-[#CF6464]'
                      }`}
                    >
                      {entry.decision}
                    </span>
                    <span aria-hidden="true" className="text-[#384550]">·</span>
                    <span className="font-semibold text-[#F0F0ED]">{entry.actionType}</span>
                    <span aria-hidden="true" className="text-[#384550]">·</span>
                    <span className="text-[#8795A2]">{entry.environmentMode}</span>
                  </div>
                  <span className="text-[#8795A2] tabular-nums">
                    {new Date(entry.timestampMs).toLocaleTimeString()}
                  </span>
                </div>
                <div className="text-[11px] text-[#F0F0ED] font-sans">
                  Command: <code className="font-mono text-[#D2A052]">{entry.commandText}</code>
                </div>
                <div className="text-[10.5px] text-[#AEB9C4] font-sans">{entry.details}</div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
