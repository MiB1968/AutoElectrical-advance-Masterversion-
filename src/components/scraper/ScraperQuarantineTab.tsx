/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, Trash2 } from 'lucide-react';
import {
  SCRAPER_RECORD_TYPE_LABELS,
  type QuarantineItem,
  type ScraperRecordType,
  type SpecConflict,
} from '../../types/scraperPlugin';
import {
  promoteQuarantineEntry,
  purgeQuarantineEntry,
  resolveSpecConflictEntry,
} from '../../services/scraperPluginClient';

interface ScraperQuarantineTabProps {
  quarantine: QuarantineItem[];
  conflicts: SpecConflict[];
  onRefreshAll: () => Promise<void>;
}

export const ScraperQuarantineTab: React.FC<ScraperQuarantineTabProps> = ({
  quarantine,
  conflicts,
  onRefreshAll,
}) => {
  const [statusFilter, setStatusFilter] = useState<'pending' | 'promoted' | 'purged' | 'all'>(
    'pending'
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorJson, setEditorJson] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const filteredQuarantine = useMemo(() => {
    if (statusFilter === 'all') return quarantine;
    return quarantine.filter((q) => q.status === statusFilter);
  }, [quarantine, statusFilter]);

  const activeItem = useMemo(() => {
    if (filteredQuarantine.length === 0) return null;
    if (selectedId) {
      const match = filteredQuarantine.find((q) => q.quarantine_id === selectedId);
      if (match) return match;
    }
    return filteredQuarantine[0];
  }, [filteredQuarantine, selectedId]);

  const selectItem = (item: QuarantineItem) => {
    setSelectedId(item.quarantine_id);
    setEditorJson(JSON.stringify(item.payload, null, 2));
    setFeedback(null);
  };

  const currentJsonValue = useMemo(() => {
    if (!activeItem) return '';
    if (selectedId === activeItem.quarantine_id && editorJson) return editorJson;
    return JSON.stringify(activeItem.payload, null, 2);
  }, [activeItem, selectedId, editorJson]);

  const handlePromote = async () => {
    if (!activeItem) return;
    setBusy(true);
    setFeedback(null);
    try {
      const parsed = JSON.parse(currentJsonValue) as Record<string, unknown>;
      await promoteQuarantineEntry(activeItem.quarantine_id, parsed);
      setEditorJson('');
      setSelectedId(null);
      await onRefreshAll();
      setFeedback({
        tone: 'ok',
        text: 'Record passed anti-placeholder & schema validation and was promoted to Verified DB.',
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to promote quarantined record.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePurge = async (quarantineId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await purgeQuarantineEntry(quarantineId);
      setEditorJson('');
      setSelectedId(null);
      await onRefreshAll();
      setFeedback({ tone: 'ok', text: 'Quarantined record purged.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Purge failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (
    conflictId: string,
    resolution: 'resolved_keep_existing' | 'resolved_use_incoming'
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await resolveSpecConflictEntry(conflictId, resolution);
      await onRefreshAll();
      setFeedback({
        tone: 'ok',
        text:
          resolution === 'resolved_use_incoming'
            ? 'Conflict resolved: incoming specification applied.'
            : 'Conflict resolved: existing verified specification retained.',
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Conflict resolution failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const openConflicts = useMemo(() => conflicts.filter((c) => c.status === 'open'), [conflicts]);

  const formatRecordType = (rt: string) =>
    rt in SCRAPER_RECORD_TYPE_LABELS ? SCRAPER_RECORD_TYPE_LABELS[rt as ScraperRecordType] : rt;

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-3.5 py-2 font-mono text-xs ${
            feedback.tone === 'ok'
              ? 'border-[#20D889]/50 bg-[#072017] text-[#86EFAC]'
              : 'border-[#FF4D62]/50 bg-[#260D14] text-[#FFA8B2]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Quarantine Console */}
      <div className="rounded-xl border border-[#1E3350] bg-[#08111F] p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-[#172842]">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#FFB020]" />
              <span>Anti-Placeholder & Schema Quarantine Console</span>
            </h3>
            <p className="text-xs text-[#8FA4C0] mt-0.5">
              Records containing TBD, N/A, P0000, example.com, or incomplete electrical fields are isolated here before entering the verified database.
            </p>
          </div>
          <div className="flex items-center gap-1 font-mono text-[11px]">
            {(['pending', 'promoted', 'purged', 'all'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status);
                  setSelectedId(null);
                  setEditorJson('');
                }}
                className={`rounded-md px-2.5 py-1 uppercase transition cursor-pointer ${
                  statusFilter === status
                    ? 'bg-[#102844] text-[#7EE2FF] border border-[#19C8F5]/55 font-semibold'
                    : 'text-[#8FA4C0] hover:text-[#EAF3FF] border border-transparent'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded-lg border border-[#172842] bg-[#050A14] divide-y divide-[#15253E] max-h-[420px] overflow-y-auto">
            {filteredQuarantine.length === 0 ? (
              <div className="p-5 text-center text-xs text-[#7D92AE]">
                No {statusFilter === 'all' ? '' : statusFilter} quarantine entries.
              </div>
            ) : (
              filteredQuarantine.map((item) => {
                const isSelected = activeItem?.quarantine_id === item.quarantine_id;
                return (
                  <button
                    key={item.quarantine_id}
                    type="button"
                    onClick={() => selectItem(item)}
                    className={`w-full text-left px-3 py-2.5 transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F233D] border-l-2 border-l-[#FFB020]'
                        : 'hover:bg-[#0B1729] border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="text-[#7EE2FF] font-semibold">
                        {formatRecordType(item.record_type)}
                      </span>
                      <span className="uppercase text-[10px] text-[#FFB020]">{item.status}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#EAF3FF] truncate">
                      {item.source_url || item.quarantine_id}
                    </p>
                    <p className="mt-1 font-mono text-[10.5px] text-[#FF4D62] tabular-nums">
                      {item.violations.length + item.schema_errors.length} issue(s) ·{' '}
                      {item.violations[0]?.field_path || item.schema_errors[0] || 'schema'}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-7 space-y-3">
            {!activeItem ? (
              <div className="rounded-lg border border-[#172842] bg-[#050A14] p-6 text-center text-xs text-[#7D92AE]">
                Select a quarantined record to inspect violations, repair fields, and promote to the verified database.
              </div>
            ) : (
              <>
                <div className="rounded-lg border border-[#FF4D62]/40 bg-[#1B0B12] p-3 space-y-1.5">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#FFA8B2] font-semibold">
                    Detected Integrity Violations
                  </div>
                  <ul className="space-y-1 font-mono text-[11px] text-[#FFD0D6]">
                    {activeItem.violations.map((v, idx) => (
                      <li key={`${v.field_path}-${idx}`}>
                        <span className="text-[#FF7D8D]">{v.field_path}</span>: {v.reason}{' '}
                        {v.value ? `("${v.value}")` : ''}
                      </li>
                    ))}
                    {activeItem.schema_errors.map((errMsg, idx) => (
                      <li key={`schema-${idx}`}>
                        <span className="text-[#FF7D8D]">schema</span>: {errMsg}
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <label
                    htmlFor="quarantine-json-editor"
                    className="block font-mono text-[10px] uppercase text-[#8FA4C0] mb-1"
                  >
                    Repair Record JSON (replace placeholder values then Validate & Promote)
                  </label>
                  <textarea
                    id="quarantine-json-editor"
                    rows={12}
                    value={currentJsonValue}
                    onChange={(e) => {
                      setSelectedId(activeItem.quarantine_id);
                      setEditorJson(e.target.value);
                    }}
                    className="w-full rounded-lg border border-[#223857] bg-[#050A14] p-3 font-mono text-[11px] text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
                  />
                </div>

                {activeItem.status === 'pending' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePromote}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#20D889]/60 bg-[#09241A] px-3.5 py-2 font-mono text-xs font-semibold text-[#86EFAC] hover:bg-[#0D3225] disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Validate & Promote to Verified DB</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePurge(activeItem.quarantine_id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF4D62]/50 bg-[#260D14] px-3 py-2 font-mono text-xs text-[#FFA8B2] hover:bg-[#34111B] disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Purge</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Specification Conflicts Resolver */}
      <div className="rounded-xl border border-[#1E3350] bg-[#08111F] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#172842]">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-[#FFB020]" />
            <span>Cross-Source Specification Conflicts</span>
          </h3>
          <span className="font-mono text-[11px] text-[#FFB020] tabular-nums">
            {openConflicts.length} open
          </span>
        </div>

        {conflicts.length === 0 ? (
          <p className="text-xs text-[#8FA4C0]">No specification conflicts logged.</p>
        ) : (
          <div className="space-y-2.5">
            {conflicts.map((conflict) => (
              <div
                key={conflict.conflict_id}
                className="rounded-lg border border-[#172842] bg-[#050A14] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="text-[#EAF3FF] font-semibold">
                    {conflict.existing_record_id} ·{' '}
                    <span className="text-[#7EE2FF]">{conflict.field_path}</span>
                  </span>
                  <span
                    className={
                      conflict.status === 'open' ? 'text-[#FFB020]' : 'text-[#20D889]'
                    }
                  >
                    {conflict.status.toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono text-xs">
                  <div className="rounded border border-[#1E3350] bg-[#08111F] p-2.5">
                    <div className="text-[10px] uppercase text-[#7D92AE]">
                      Existing Verified Value
                    </div>
                    <div className="mt-1 text-[#EAF3FF] font-semibold tabular-nums">
                      {conflict.existing_value}
                    </div>
                    <div className="mt-1 text-[10px] text-[#7D92AE] truncate">
                      {conflict.existing_source}
                    </div>
                  </div>
                  <div className="rounded border border-[#FFB020]/40 bg-[#18130A] p-2.5">
                    <div className="text-[10px] uppercase text-[#FFB020]">Incoming Value</div>
                    <div className="mt-1 text-[#FDE68A] font-semibold tabular-nums">
                      {conflict.incoming_value}
                    </div>
                    <div className="mt-1 text-[10px] text-[#B8A068] truncate">
                      {conflict.incoming_source}
                    </div>
                  </div>
                </div>

                {conflict.status === 'open' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleResolveConflict(conflict.conflict_id, 'resolved_keep_existing')
                      }
                      className="rounded-md border border-[#223857] bg-[#0B1729] px-3 py-1.5 font-mono text-[11px] text-[#CFE0F5] hover:border-[#19C8F5] cursor-pointer"
                    >
                      Keep Existing
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleResolveConflict(conflict.conflict_id, 'resolved_use_incoming')
                      }
                      className="rounded-md border border-[#FFB020]/55 bg-[#231908] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#FCD34D] hover:bg-[#31230B] cursor-pointer"
                    >
                      Use Incoming
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
