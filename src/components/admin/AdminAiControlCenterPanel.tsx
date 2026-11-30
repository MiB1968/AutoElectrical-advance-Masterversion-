/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  KeyRound,
  PowerOff,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { LOCAL_MODEL_PROFILES, getLocalAiRuntimeStatus } from '../../services/ai/localWebLlmService';

interface AdminAiOverviewPayload {
  gateway: {
    cloudShutoffActive: boolean;
    shutoffReason: string | null;
    totalRequestsToday: number;
    dailyQuotaLimit: number;
    requestsInLastMinute: number;
    rpmLimit: number;
    blockedPaidAttempts: number;
    blockedUnallowlistedAttempts: number;
    privacyRedactionsCount: number;
    privacyRuleNotice: string;
    allowlist: Array<{
      modelId: string;
      displayName: string;
      enabled: boolean;
      freeTierEligibilityVerified: boolean;
      verifiedByAdmin: string | null;
      verifiedAt: string | null;
      verificationNotes: string;
      rpmLimit: number;
      rpdLimit: number;
    }>;
    credentialRotation: {
      rotationIntervalDays: number;
      lastRotatedAt: string | null;
      nextDueAt: string | null;
      isConfigured: boolean;
      keyFingerprintMasked: string;
      checklistSteps: string[];
      rotationHistory: Array<{ rotatedAt: string; actor: string; note: string }>;
    };
  };
  knowledgeAnalytics: {
    totalCaptured: number;
    pendingReviewCount: number;
    conflictCount: number;
    trustedCount: number;
  };
  knowledgeQueue: {
    pendingReview: Array<{
      id: string;
      title: string;
      content: string;
      lifecycleStatus: string;
      sourceDocument: string;
      conflict?: { reason: string; conflictingRecordId: string };
    }>;
    conflicts: Array<{
      id: string;
      title: string;
      conflict?: { reason: string; conflictingRecordId: string };
    }>;
  };
  auditLog: Array<{
    id: string;
    timestamp: string;
    actor: string;
    action: string;
    target: string;
    outcome: string;
    detail: string;
  }>;
}

export interface AdminAiControlCenterPanelProps {
  adminToken: string;
}

export const AdminAiControlCenterPanel: React.FC<AdminAiControlCenterPanelProps> = ({
  adminToken,
}) => {
  const [data, setData] = useState<AdminAiOverviewPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dailyLimitInput, setDailyLimitInput] = useState('200');
  const [rotationNote, setRotationNote] = useState('');
  const localStatus = getLocalAiRuntimeStatus();

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminToken}`,
  };

  const fetchOverview = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/autoelectric/admin/ai/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setData(json as AdminAiOverviewPayload);
      setDailyLimitInput(String(json.gateway.dailyQuotaLimit));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load Admin AI Control Center.');
    } finally {
      setBusy(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const handleToggleModel = async (modelId: string, nextEnabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/autoelectric/admin/ai/allowlist', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          modelId,
          enabled: nextEnabled,
          freeTierEligibilityVerified: nextEnabled,
          verificationNotes: nextEnabled
            ? 'Admin verified free-tier eligibility in Control Center'
            : 'Disabled by administrator',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      await fetchOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update allowlist.');
      setBusy(false);
    }
  };

  const handleToggleShutoff = async (nextActive: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/autoelectric/admin/ai/shutoff', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          active: nextActive,
          reason: nextActive ? 'Emergency cloud shutoff triggered in Admin AI Control Center' : '',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      await fetchOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update shutoff state.');
      setBusy(false);
    }
  };

  const handleUpdateQuota = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/autoelectric/admin/ai/quota', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dailyQuotaLimit: Number(dailyLimitInput) || 200 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      await fetchOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update quota limits.');
      setBusy(false);
    }
  };

  const handleRecordRotation = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/autoelectric/admin/ai/credential-rotation', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          note: rotationNote || 'Completed 8-step manual key rotation checklist',
          intervalDays: 90,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      setRotationNote('');
      await fetchOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to log credential rotation.');
      setBusy(false);
    }
  };

  const handleKnowledgeAction = async (id: string, action: 'approve' | 'reject') => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/autoelectric/admin/ai/knowledge/${action}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(
          action === 'approve'
            ? { id, targetStatus: 'VERIFIED', reviewNote: 'Verified by Master Admin' }
            : { id, targetStatus: 'REJECTED', reason: 'Rejected in Admin Control Center' }
        ),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      await fetchOverview();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Failed to ${action} record.`);
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="admin-ai-control-center"
      className="flex flex-col gap-4 text-[#F0F0ED] font-mono text-xs"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#303D48] pb-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#B58A58]" />
          <h3 className="font-bold uppercase tracking-wider text-[#F0F0ED]">
            Admin AI Control Center (Free-Tier Enforced)
          </h3>
        </div>
        <button
          type="button"
          onClick={() => void fetchOverview()}
          disabled={busy}
          className="px-2.5 py-1 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] inline-flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 text-[#B8C1CA] ${busy ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-2.5 rounded border border-[#CF6464]/55 bg-[#CF6464]/12 text-[#E59292]">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Core: Privacy Policy Notice + Emergency Cloud Shutoff */}
          <div className="p-3 rounded-lg border border-[#D2A052]/55 bg-[#D2A052]/10 text-[#E4BA75] text-[11px]">
            {data.gateway.privacyRuleNotice}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Cloud Shutoff & Quota Monitor */}
            <div className="p-3 rounded-lg border border-[#384550] bg-[#18222C] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#F0F0ED] uppercase">Cloud Shutoff & Quota</span>
                <button
                  type="button"
                  onClick={() => void handleToggleShutoff(!data.gateway.cloudShutoffActive)}
                  disabled={busy}
                  className={`px-2.5 py-1 rounded border font-bold inline-flex items-center gap-1 cursor-pointer ${
                    data.gateway.cloudShutoffActive
                      ? 'border-[#4D9A78]/65 bg-[#4D9A78]/20 hover:bg-[#4D9A78]/30 text-[#7BC4A3]'
                      : 'border-[#CF6464]/65 bg-[#CF6464]/20 hover:bg-[#CF6464]/30 text-[#E59292]'
                  }`}
                >
                  <PowerOff className="w-3 h-3" />
                  <span>
                    {data.gateway.cloudShutoffActive ? 'Re-Open Cloud' : 'Emergency Shutoff'}
                  </span>
                </button>
              </div>
              <div className="text-[11px] text-[#AEB9C4] space-y-1">
                <div>
                  Status:{' '}
                  <strong className={data.gateway.cloudShutoffActive ? 'text-[#CF6464]' : 'text-[#4D9A78]'}>
                    {data.gateway.cloudShutoffActive ? 'SHUT OFF' : 'ACTIVE (ALLOWLISTED ONLY)'}
                  </strong>
                </div>
                <div>
                  Daily Usage: {data.gateway.totalRequestsToday} / {data.gateway.dailyQuotaLimit} RPD | RPM:{' '}
                  {data.gateway.requestsInLastMinute} / {data.gateway.rpmLimit}
                </div>
                <div>
                  Blocked Paid Attempts: {data.gateway.blockedPaidAttempts} | Privacy Redactions:{' '}
                  {data.gateway.privacyRedactionsCount}
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={dailyLimitInput}
                  onChange={(e) => setDailyLimitInput(e.target.value)}
                  className="w-24 px-2 py-1 rounded bg-[#111820] border border-[#384550] text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none"
                  aria-label="Daily RPD Limit"
                />
                <button
                  type="button"
                  onClick={() => void handleUpdateQuota()}
                  disabled={busy}
                  className="px-2.5 py-1 rounded border border-[#B58A58]/65 bg-[#263440] hover:bg-[#303D48] text-[#F0F0ED] cursor-pointer"
                >
                  Save Daily Cap
                </button>
              </div>
            </div>

            {/* Local WebGPU Model Profiles */}
            <div className="p-3 rounded-lg border border-[#384550] bg-[#18222C] space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[#F0F0ED] uppercase">
                <Cpu className="w-3.5 h-3.5 text-[#B8C1CA]" />
                <span>Local WebGPU AI ({localStatus.executionState})</span>
              </div>
              <div className="text-[11px] text-[#8795A2]">
                Storage Budget: {localStatus.storageBudgetMb} MB max · Explicit download consent required.
              </div>
              <div className="space-y-1">
                {LOCAL_MODEL_PROFILES.map((p) => (
                  <div
                    key={p.profileId}
                    className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-[#111820] border border-[#303D48] text-[#F0F0ED]"
                  >
                    <span>{p.displayName}</span>
                    <span className="text-[#96BEDD]">~{p.downloadSizeMb} MB</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Core: Gemini Free-Tier Model Allowlist (Default Disabled) */}
          <div className="p-3 rounded-lg border border-[#384550] bg-[#18222C] space-y-2">
            <div className="font-bold text-[#F0F0ED] uppercase">
              Gemini Free-Tier Model Allowlist (Default Disabled · Paid Models Permanently Blocked)
            </div>
            <div className="space-y-1.5">
              {data.gateway.allowlist.map((entry) => (
                <div
                  key={entry.modelId}
                  className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-[#111820] border border-[#303D48]"
                >
                  <div>
                    <div className="font-semibold text-[#F0F0ED]">{entry.displayName}</div>
                    <div className="text-[10px] text-[#8795A2]">{entry.verificationNotes}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleModel(entry.modelId, !entry.enabled)}
                    className={`px-2.5 py-1 rounded border font-bold cursor-pointer ${
                      entry.enabled
                        ? 'border-[#4D9A78]/65 bg-[#4D9A78]/20 hover:bg-[#4D9A78]/30 text-[#7BC4A3]'
                        : 'bg-[#202B35] border-[#384550] hover:bg-[#263440] text-[#AEB9C4]'
                    }`}
                  >
                    {entry.enabled ? 'Enabled (Disable)' : 'Verify Free-Tier & Enable'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Core: Knowledge Verification Queue & Conflict Manager */}
          <div className="p-3 rounded-lg border border-[#384550] bg-[#18222C] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#F0F0ED] uppercase">
                Knowledge Verification Queue ({data.knowledgeAnalytics.pendingReviewCount} pending ·{' '}
                {data.knowledgeAnalytics.conflictCount} conflicts)
              </span>
              <span className="text-[#7BC4A3]">Trusted: {data.knowledgeAnalytics.trustedCount}</span>
            </div>
            {data.knowledgeQueue.pendingReview.length === 0 ? (
              <div className="text-[#8795A2] text-[11px]">No pending captured items awaiting review.</div>
            ) : (
              <div className="space-y-1.5">
                {data.knowledgeQueue.pendingReview.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-[#111820] border border-[#303D48]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F0F0ED] truncate">{item.title}</div>
                      {item.conflict && (
                        <div className="text-[10px] text-[#E4BA75] flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-[#D2A052]" /> {item.conflict.reason}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleKnowledgeAction(item.id, 'approve')}
                        disabled={busy}
                        className="px-2 py-1 rounded border border-[#4D9A78]/65 bg-[#4D9A78]/20 hover:bg-[#4D9A78]/30 text-[#7BC4A3] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleKnowledgeAction(item.id, 'reject')}
                        disabled={busy}
                        className="px-2 py-1 rounded border border-[#CF6464]/65 bg-[#CF6464]/20 hover:bg-[#CF6464]/30 text-[#E59292] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3 h-3" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Secondary: Credential Rotation (90-day checklist) & Audit Log */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg border border-[#384550] bg-[#18222C] space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[#F0F0ED] uppercase">
                <KeyRound className="w-3.5 h-3.5 text-[#B58A58]" />
                <span>Credential Rotation ({data.gateway.credentialRotation.rotationIntervalDays}d)</span>
              </div>
              <div className="text-[11px] text-[#AEB9C4]">
                Key: {data.gateway.credentialRotation.keyFingerprintMasked}
              </div>
              <ol className="text-[10px] text-[#8795A2] space-y-0.5 list-none">
                {data.gateway.credentialRotation.checklistSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={rotationNote}
                  onChange={(e) => setRotationNote(e.target.value)}
                  placeholder="Rotation note..."
                  className="flex-1 px-2 py-1 rounded bg-[#111820] border border-[#384550] text-[#F0F0ED] placeholder:text-[#8795A2] focus:border-[#B58A58] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleRecordRotation()}
                  disabled={busy}
                  className="px-2.5 py-1 rounded border border-[#D2A052]/65 bg-[#D2A052]/15 hover:bg-[#D2A052]/25 text-[#E4BA75] font-semibold cursor-pointer"
                >
                  Log Rotation
                </button>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-[#384550] bg-[#18222C] space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[#F0F0ED] uppercase">
                <ShieldAlert className="w-3.5 h-3.5 text-[#6D9FC4]" />
                <span>Backend Audit Trail ({data.auditLog.length})</span>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1 text-[10px]">
                {data.auditLog.slice(0, 15).map((entry) => (
                  <div key={entry.id} className="p-1.5 rounded bg-[#111820] border border-[#303D48]">
                    <span className="text-[#96BEDD] font-bold">{entry.action}</span> · <span className="text-[#F0F0ED]">{entry.target}</span>{' '}
                    <span className="text-[#8795A2]">({entry.actor})</span>
                    <div className="text-[#AEB9C4]">{entry.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
