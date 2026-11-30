/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  INFORMATION_DUPLICATION_NOTE,
  SCRAPER_RECORD_TYPE_LABELS,
  type AutomotiveScraperRecord,
  type DuplicateFlagStatus,
  type DuplicateSimilarityFlagWithRecords,
} from '../../types/scraperPlugin';
import { getRecordInformationCategory } from '../../utils/scraper/informationClassifier';

interface DuplicateAlertBannerProps {
  openCount: number;
  thresholdPercent: number;
  scanning: boolean;
  onIdentifyDuplicates: () => void;
  onRescanDatabase: () => Promise<void>;
}

/**
 * Explicit "Identify Duplicates" alert banner displayed in the scraper results UI
 * whenever the background content-similarity checker flags potential duplicates (>= 75%).
 */
export const DuplicateAlertBanner: React.FC<DuplicateAlertBannerProps> = ({
  openCount,
  thresholdPercent,
  scanning,
  onIdentifyDuplicates,
  onRescanDatabase,
}) => {
  if (openCount <= 0) {
    return null;
  }

  return (
    <div
      role="alert"
      data-testid="identify-duplicates-banner"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#D2A052]/55 bg-[#2A2318] px-4 py-3 text-[#E8C98C]"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle className="h-5 w-5 text-[#D2A052] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-bold text-[#F0F0ED]">
            Potential Content Duplicates Detected ({openCount} flagged at &gt;= {thresholdPercent}% similarity)
          </div>
          <p className="text-xs text-[#E8C98C]/90 mt-0.5">
            The background similarity checker matched newly scraped data against existing database records. Review side-by-side to keep both, dismiss, or delete duplicate copies.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={scanning}
          onClick={() => void onRescanDatabase()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D2A052]/45 bg-[#201A10] px-2.5 py-1.5 font-mono text-xs text-[#E8C98C] hover:border-[#D2A052]/75 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
          <span>Rescan</span>
        </button>

        <button
          type="button"
          data-testid="identify-duplicates-btn"
          onClick={onIdentifyDuplicates}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#D2A052] px-3.5 py-1.5 font-mono text-xs font-bold text-[#111820] hover:bg-[#DEB26B] transition cursor-pointer whitespace-nowrap"
        >
          <Copy className="h-3.5 w-3.5" />
          <span>Identify Duplicates</span>
        </button>
      </div>
    </div>
  );
};

interface DuplicateReviewDrawerProps {
  isOpen: boolean;
  items: DuplicateSimilarityFlagWithRecords[];
  thresholdPercent: number;
  lastScannedAt: string | null;
  scanning: boolean;
  onClose: () => void;
  onRescanDatabase: () => Promise<void>;
  onResolveFlag: (
    flagId: string,
    action: Exclude<DuplicateFlagStatus, 'open'>
  ) => Promise<void>;
}

function isSafeHttpUrl(url: string | null | undefined): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function renderRecordColumn(
  title: string,
  accentClass: string,
  record: AutomotiveScraperRecord | null,
  fallbackId: string
) {
  if (!record) {
    return (
      <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5">
        <div className={`font-mono text-[11px] font-bold uppercase tracking-wider ${accentClass}`}>
          {title}
        </div>
        <p className="mt-2 text-xs text-[#AEB9C4]">
          Record <span className="font-mono text-[#F0F0ED]">{fallbackId}</span> is no longer present in the database.
        </p>
      </div>
    );
  }

  const infoCat = getRecordInformationCategory(record);
  const vehicleLine = [
    record.vehicle?.year_start,
    record.vehicle?.brand || record.vehicle?.manufacturer,
    record.vehicle?.model,
    record.vehicle?.engine_code,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#384550]">
        <span className={`font-mono text-[11px] font-bold uppercase tracking-wider ${accentClass}`}>
          {title}
        </span>
        <span className="font-mono text-[10.5px] text-[#8795A2] truncate max-w-[180px]" title={record.record_id}>
          {record.record_id}
        </span>
      </div>

      <div className="space-y-1.5">
        <div>
          <div className="font-mono text-[10px] text-[#8795A2]">Component</div>
          <div className="font-semibold text-[#F0F0ED]">{record.component?.name || '—'}</div>
          {record.component?.part_number && (
            <div className="font-mono text-[11px] text-[#AEB9C4]">
              Part #: {record.component.part_number}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="font-mono text-[10px] text-[#8795A2]">Vehicle &amp; Engine</div>
            <div className="text-[#F0F0ED]">{vehicleLine || '—'}</div>
          </div>
          <div>
            <div className="font-mono text-[10px] text-[#8795A2]">Type / Category</div>
            <div className="text-[#F0F0ED]">
              {SCRAPER_RECORD_TYPE_LABELS[record.record_type]} ·{' '}
              <span
                className={
                  infoCat === 'OEM'
                    ? 'text-[#4D9A78] font-semibold'
                    : infoCat === 'Aftermarket information'
                      ? 'text-[#D2A052] font-semibold'
                      : 'text-[#B8C1CA]'
                }
              >
                {infoCat}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="font-mono text-[10px] text-[#8795A2]">Verification</div>
            <div className="font-mono text-[11px] text-[#F0F0ED]">
              {record.data_quality?.verification_status} ({Math.round((record.data_quality?.confidence_score ?? 0) * 100)}%)
            </div>
          </div>
          <div>
            <div className="font-mono text-[10px] text-[#8795A2]">Pins / DTC</div>
            <div className="font-mono text-[11px] text-[#F0F0ED] tabular-nums">
              {record.pin_configuration?.length ?? 0} pins · {record.dtc_details?.obd2_code || 'No DTC'}
            </div>
          </div>
        </div>

        <div>
          <div className="font-mono text-[10px] text-[#8795A2]">Key Electrical Specs</div>
          <div className="font-mono text-[11px] text-[#AEB9C4] space-y-0.5 mt-0.5">
            {record.technical_specifications?.operating_voltage && (
              <div>Op V: {record.technical_specifications.operating_voltage}</div>
            )}
            {record.technical_specifications?.reference_voltage && (
              <div>Ref V: {record.technical_specifications.reference_voltage}</div>
            )}
            {record.technical_specifications?.resistance && (
              <div>Res: {record.technical_specifications.resistance}</div>
            )}
            {record.technical_specifications?.signal_voltage && (
              <div>Sig: {record.technical_specifications.signal_voltage}</div>
            )}
            {!record.technical_specifications?.operating_voltage &&
              !record.technical_specifications?.reference_voltage &&
              !record.technical_specifications?.resistance &&
              !record.technical_specifications?.signal_voltage && <div className="text-[#8795A2]">—</div>}
          </div>
        </div>

        <div className="pt-1.5 border-t border-[#384550] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-[10px] text-[#8795A2]">Source</div>
            <div className="truncate text-[11px] text-[#AEB9C4]" title={record.source?.source_name || ''}>
              {record.source?.source_name || 'Local Record'}
            </div>
          </div>
          {isSafeHttpUrl(record.source?.source_url) && (
            <a
              href={record.source.source_url!}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#6D9FC4] hover:underline shrink-0"
            >
              <span>Open</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {record.data_quality?.duplication_note && (
          <div className="font-mono text-[10.5px] text-[#D2A052]">
            Note: {record.data_quality.duplication_note || INFORMATION_DUPLICATION_NOTE}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Side-by-side Duplicate Review Drawer comparing newly scraped records against
 * existing database records matched at >= 75% content similarity.
 */
export const DuplicateReviewDrawer: React.FC<DuplicateReviewDrawerProps> = ({
  isOpen,
  items,
  thresholdPercent,
  lastScannedAt,
  scanning,
  onClose,
  onRescanDatabase,
  onResolveFlag,
}) => {
  const [selectedFlagId, setSelectedFlagId] = useState<string | null>(null);
  const [busyFlagId, setBusyFlagId] = useState<string | null>(null);
  const [confirmDeleteFlagId, setConfirmDeleteFlagId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (items.length > 0 && (!selectedFlagId || !items.some((i) => i.flag.flag_id === selectedFlagId))) {
      setSelectedFlagId(items[0].flag.flag_id);
    } else if (items.length === 0) {
      setSelectedFlagId(null);
    }
  }, [isOpen, items, selectedFlagId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeEntry = items.find((i) => i.flag.flag_id === selectedFlagId) ?? items[0] ?? null;

  const handleAction = async (flagId: string, action: Exclude<DuplicateFlagStatus, 'open'>) => {
    setBusyFlagId(flagId);
    setStatusMessage(null);
    try {
      await onResolveFlag(flagId, action);
      setConfirmDeleteFlagId(null);
      setStatusMessage(
        action === 'duplicate_deleted'
          ? 'Deleted duplicate record copy and resolved flag.'
          : action === 'kept_both'
            ? 'Marked pair as reviewed — both records kept in the database.'
            : 'Dismissed similarity flag.'
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to resolve duplicate flag.');
    } finally {
      setBusyFlagId(null);
    }
  };

  const drawerNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-review-drawer-title"
      data-testid="duplicate-review-drawer"
      className="fixed inset-0 z-[9999] flex justify-end bg-[#111820]/82"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col w-full max-w-3xl h-full border-l border-[#384550] bg-[#111820] text-[#F0F0ED] shadow-2xl overflow-hidden">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#384550] bg-[#18222C]">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="h-5 w-5 text-[#D2A052] shrink-0" />
            <div className="min-w-0">
              <h2
                id="duplicate-review-drawer-title"
                className="text-base font-bold tracking-tight text-[#F0F0ED] truncate"
              >
                Side-by-Side Duplicate Review
              </h2>
              <p className="text-xs text-[#AEB9C4] font-mono tabular-nums">
                Threshold: &gt;= {thresholdPercent}% content similarity · {items.length} open flag(s)
                {lastScannedAt ? ` · Last scan ${new Date(lastScannedAt).toLocaleTimeString()}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={scanning}
              onClick={() => void onRescanDatabase()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-2.5 py-1.5 font-mono text-xs text-[#F0F0ED] hover:border-[#B58A58]/60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin text-[#B58A58]' : ''}`} />
              <span>{scanning ? 'Scanning...' : 'Rescan DB'}</span>
            </button>

            <button
              type="button"
              aria-label="Close Duplicate Review drawer"
              data-testid="duplicate-review-close"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="mx-5 mt-3 rounded-lg border border-[#6D9FC4]/50 bg-[#1B2A38] px-3.5 py-2 text-xs text-[#B9D6EC]">
            {statusMessage}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {items.length === 0 || !activeEntry ? (
            <div className="rounded-xl border border-[#384550] bg-[#18222C] py-12 px-6 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-[#4D9A78] mx-auto" />
              <div className="text-sm font-bold text-[#F0F0ED]">
                No Open Duplicate Flags (&gt;= {thresholdPercent}% similarity)
              </div>
              <p className="text-xs text-[#AEB9C4] max-w-md mx-auto">
                The background similarity checker runs automatically after every new scrape. You can also trigger a full database scan above at any time.
              </p>
            </div>
          ) : (
            <>
              {/* Flag Selector Strip */}
              <div className="space-y-1.5">
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#8795A2]">
                  Flagged Duplicate Pairs ({items.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {items.map((entry) => {
                    const isSelected = entry.flag.flag_id === activeEntry.flag.flag_id;
                    const label =
                      entry.new_record?.component?.name ||
                      entry.existing_record?.component?.name ||
                      entry.flag.new_record_id;
                    return (
                      <button
                        key={entry.flag.flag_id}
                        type="button"
                        onClick={() => {
                          setSelectedFlagId(entry.flag.flag_id);
                          setConfirmDeleteFlagId(null);
                        }}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition cursor-pointer ${
                          isSelected
                            ? 'border-[#D2A052] bg-[#2A2318] text-[#F0F0ED] font-semibold'
                            : 'border-[#384550] bg-[#18222C] text-[#AEB9C4] hover:border-[#B58A58]/60 hover:text-white'
                        }`}
                      >
                        <span className="font-mono font-bold tabular-nums text-[#D2A052]">
                          {entry.flag.similarity_score}%
                        </span>
                        <span className="truncate max-w-[200px]">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Similarity Summary Banner */}
              <div className="rounded-xl border border-[#D2A052]/50 bg-[#2A2318] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-bold text-[#F0F0ED] tabular-nums">
                    {activeEntry.flag.similarity_score}% Content Similarity Match
                  </div>
                  <div className="text-xs text-[#E8C98C] mt-0.5">{activeEntry.flag.reason}</div>
                </div>
                <div className="font-mono text-[11px] text-[#D2A052]">
                  Matched: {activeEntry.flag.matched_fields.join(', ') || 'Multiple fields'}
                </div>
              </div>

              {/* Side-by-Side Comparison Grid */}
              <div
                data-testid="duplicate-side-by-side-grid"
                className="grid grid-cols-1 md:grid-cols-2 gap-3"
              >
                {renderRecordColumn(
                  'Newly Scraped Record',
                  'text-[#D2A052]',
                  activeEntry.new_record,
                  activeEntry.flag.new_record_id
                )}
                {renderRecordColumn(
                  'Existing Database Record',
                  'text-[#4D9A78]',
                  activeEntry.existing_record,
                  activeEntry.flag.existing_record_id
                )}
              </div>

              {/* Field-by-Field Similarity Matrix */}
              {activeEntry.flag.field_comparisons.length > 0 && (
                <div className="rounded-xl border border-[#384550] bg-[#18222C] overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-[#384550] font-mono text-[11px] font-semibold uppercase tracking-wider text-[#AEB9C4]">
                    Field-by-Field Similarity Breakdown
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#384550] bg-[#111820] font-mono text-[10.5px] text-[#8795A2]">
                          <th className="py-2 px-3">Field</th>
                          <th className="py-2 px-3">New Record</th>
                          <th className="py-2 px-3">Existing Record</th>
                          <th className="py-2 px-3 text-right">Match</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#384550]/65">
                        {activeEntry.flag.field_comparisons.map((row) => (
                          <tr key={row.field} className="align-top">
                            <td className="py-2 px-3 font-medium text-[#F0F0ED] whitespace-nowrap">
                              {row.label}
                            </td>
                            <td className="py-2 px-3 text-[#AEB9C4] max-w-[200px] break-words">
                              {row.new_value}
                            </td>
                            <td className="py-2 px-3 text-[#AEB9C4] max-w-[200px] break-words">
                              {row.existing_value}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <span
                                className={
                                  row.matched ? 'text-[#D2A052] font-bold' : 'text-[#8795A2]'
                                }
                              >
                                {row.similarity}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Resolution Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#384550]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="duplicate-keep-both-btn"
                    disabled={busyFlagId === activeEntry.flag.flag_id}
                    onClick={() => void handleAction(activeEntry.flag.flag_id, 'kept_both')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#4D9A78]/50 bg-[#192D26] px-3 py-1.5 font-mono text-xs font-semibold text-[#9ED4BC] hover:bg-[#1F382F] cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Keep Both</span>
                  </button>

                  <button
                    type="button"
                    data-testid="duplicate-dismiss-btn"
                    disabled={busyFlagId === activeEntry.flag.flag_id}
                    onClick={() => void handleAction(activeEntry.flag.flag_id, 'dismissed')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-3 py-1.5 font-mono text-xs font-semibold text-[#F0F0ED] hover:border-[#B58A58]/60 cursor-pointer"
                  >
                    <span>Dismiss Flag</span>
                  </button>
                </div>

                {confirmDeleteFlagId !== activeEntry.flag.flag_id ? (
                  <button
                    type="button"
                    data-testid="duplicate-delete-copy-btn"
                    disabled={busyFlagId === activeEntry.flag.flag_id}
                    onClick={() => setConfirmDeleteFlagId(activeEntry.flag.flag_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CF6464]/50 bg-[#2D1A1E] px-3 py-1.5 font-mono text-xs font-semibold text-[#F0CACA] hover:bg-[#3A2126] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Duplicate Copy</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-[#CF6464]/65 bg-[#2D1A1E] px-3 py-1.5">
                    <span className="text-xs text-[#F0CACA]">Delete newly scraped copy?</span>
                    <button
                      type="button"
                      data-testid="duplicate-confirm-delete-btn"
                      disabled={busyFlagId === activeEntry.flag.flag_id}
                      onClick={() =>
                        void handleAction(activeEntry.flag.flag_id, 'duplicate_deleted')
                      }
                      className="rounded bg-[#CF6464] px-2.5 py-0.5 font-mono text-xs font-bold text-[#111820] hover:bg-[#DF7777] cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteFlagId(null)}
                      className="rounded border border-[#384550] px-2 py-0.5 font-mono text-xs text-[#AEB9C4] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(drawerNode, document.body) : drawerNode;
};
