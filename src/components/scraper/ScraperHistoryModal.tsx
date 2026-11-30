/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  History,
  RefreshCw,
  RotateCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  INFORMATION_DUPLICATION_NOTE,
  type AutoSearchRunResult,
} from '../../types/scraperPlugin';
import {
  deleteScraperHistoryEntry,
  downloadJsonArchiveFile,
  fetchPaginatedScraperHistory,
  rescrapeScraperHistoryEntry,
} from '../../services/scraperPluginClient';
import { INITIAL_SCRAPER_HISTORY_RUNS } from '../../data/scraperPluginSeed';
import { formatTokenCount } from '../../utils/scraper/tokenCounter';

interface ScraperHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataChanged?: () => void | Promise<void>;
  onOpenDuplicateReview?: () => void;
}

const PAGE_SIZE = 6;

function isSafeHttpUrl(url: string | null | undefined): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function formatRunDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatVehicleHeadline(run: AutoSearchRunResult): string {
  const v = run.vehicle_context;
  const parts = [v?.year ? String(v.year) : null, v?.make, v?.model, v?.engine_code].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'Multi-Vehicle OEM Target';
}

export const ScraperHistoryModal: React.FC<ScraperHistoryModalProps> = ({
  isOpen,
  onClose,
  onDataChanged,
  onOpenDuplicateReview,
}) => {
  const [items, setItems] = useState<AutoSearchRunResult[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [busyRescrapeId, setBusyRescrapeId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{
    tone: 'info' | 'success' | 'warning' | 'error';
    text: string;
    hasDuplicates?: boolean;
  } | null>(null);

  const loadHistory = useCallback(
    async (targetPage: number, queryStr: string) => {
      setLoading(true);
      try {
        const res = await fetchPaginatedScraperHistory({
          page: targetPage,
          pageSize: PAGE_SIZE,
          q: queryStr,
        });
        setItems(res.items);
        setPage(res.page);
        setTotalPages(res.total_pages);
        setTotalItems(res.total_items);
      } catch {
        // Fallback to local seed history if backend is temporarily unreachable
        const q = queryStr.trim().toLowerCase();
        const filtered = q
          ? INITIAL_SCRAPER_HISTORY_RUNS.filter((r) =>
              `${r.query} ${r.summary} ${r.vehicle_context?.make ?? ''} ${r.vehicle_context?.model ?? ''}`
                .toLowerCase()
                .includes(q)
            )
          : INITIAL_SCRAPER_HISTORY_RUNS;
        const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        const safePage = Math.max(1, Math.min(pages, targetPage));
        const start = (safePage - 1) * PAGE_SIZE;
        setItems(filtered.slice(start, start + PAGE_SIZE));
        setPage(safePage);
        setTotalPages(pages);
        setTotalItems(filtered.length);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    void loadHistory(page, activeQuery);
  }, [isOpen, page, activeQuery, loadHistory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setActiveQuery(searchInput.trim());
  };

  const handleConfirmDelete = async (run: AutoSearchRunResult) => {
    setBusyDeleteId(run.run_id);
    setBannerMessage(null);
    try {
      await deleteScraperHistoryEntry(run.run_id);
      setConfirmDeleteId(null);
      if (expandedRunId === run.run_id) {
        setExpandedRunId(null);
      }
      setBannerMessage({
        tone: 'info',
        text: `Removed history entry "${formatVehicleHeadline(run)}". All saved database records were kept intact.`,
      });
      await loadHistory(page, activeQuery);
      await onDataChanged?.();
    } catch (err) {
      setBannerMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete scraper history entry.',
      });
    } finally {
      setBusyDeleteId(null);
    }
  };

  const handleRescrape = async (run: AutoSearchRunResult) => {
    setBusyRescrapeId(run.run_id);
    setBannerMessage(null);
    try {
      const result = await rescrapeScraperHistoryEntry(run.run_id);
      const dupOpen = result.duplicates?.openCount ?? 0;
      setBannerMessage({
        tone: dupOpen > 0 ? 'warning' : 'success',
        text: `Re-scrape completed via ${result.run.rotated_model || 'free-tier AI'}: ${result.savedRecords.length} record(s) saved, ${formatTokenCount(result.run.token_totals.total_tokens)} tokens counted.${
          dupOpen > 0 ? ` ${dupOpen} potential duplicate(s) flagged at >=75% similarity.` : ''
        }`,
        hasDuplicates: dupOpen > 0,
      });
      setPage(1);
      await loadHistory(1, activeQuery);
      await onDataChanged?.();
    } catch (err) {
      setBannerMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Re-scrape failed.',
      });
    } finally {
      setBusyRescrapeId(null);
    }
  };

  const rangeStart = totalItems === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalItems, page * PAGE_SIZE);

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="scraper-history-modal-title"
      data-testid="scraper-history-modal"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#111820]/84 p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col w-full max-w-4xl max-h-[88vh] rounded-xl border border-[#384550] bg-[#18222C] text-[#F0F0ED] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#384550] bg-[#202B35]">
          <div className="flex items-center gap-2.5 min-w-0">
            <History className="h-5 w-5 text-[#B58A58] shrink-0" />
            <div className="min-w-0">
              <h2
                id="scraper-history-modal-title"
                className="text-base sm:text-lg font-bold tracking-tight text-[#F0F0ED] truncate"
              >
                OEM Scraper History
              </h2>
              <p className="text-xs text-[#AEB9C4]">
                Paginated archive of saved OEM scraping results — inspect details, re-scrape targets, or remove run logs without deleting saved records.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scraper History modal"
            data-testid="scraper-history-close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#384550] bg-[#18222C] text-[#AEB9C4] hover:text-white hover:border-[#B58A58]/70 transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Refresh Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-5 py-3 border-b border-[#384550] bg-[#18222C]">
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 flex-1">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-[#8795A2] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Filter saved OEM runs by vehicle, engine code, query, or AI model..."
                data-testid="scraper-history-search"
                className="w-full rounded-lg border border-[#384550] bg-[#111820] pl-8 pr-3 py-1.5 text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:outline-none focus:border-[#B58A58]/75"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg border border-[#B58A58]/60 bg-[#263440] px-3 py-1.5 font-mono text-xs font-semibold text-[#F0F0ED] hover:border-[#B58A58] transition cursor-pointer whitespace-nowrap"
            >
              Filter
            </button>
            {activeQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setActiveQuery('');
                  setPage(1);
                }}
                className="rounded-lg border border-[#384550] px-2.5 py-1.5 font-mono text-xs text-[#AEB9C4] hover:text-white cursor-pointer"
              >
                Clear
              </button>
            )}
          </form>

          <div className="flex items-center gap-3 text-xs font-mono text-[#AEB9C4] tabular-nums shrink-0">
            <span>{totalItems} saved runs</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadHistory(page, activeQuery)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-2.5 py-1.5 text-[11px] text-[#F0F0ED] hover:border-[#B58A58]/60 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin text-[#B58A58]' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Status Feedback Banner */}
        {bannerMessage && (
          <div
            data-testid="scraper-history-banner"
            className={`mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs ${
              bannerMessage.tone === 'error'
                ? 'border-[#CF6464]/50 bg-[#2D1A1E] text-[#F0CACA]'
                : bannerMessage.tone === 'warning'
                  ? 'border-[#D2A052]/50 bg-[#2A2318] text-[#E8C98C]'
                  : bannerMessage.tone === 'success'
                    ? 'border-[#4D9A78]/50 bg-[#192D26] text-[#9ED4BC]'
                    : 'border-[#6D9FC4]/50 bg-[#1B2A38] text-[#B9D6EC]'
            }`}
          >
            <span>{bannerMessage.text}</span>
            {bannerMessage.hasDuplicates && onOpenDuplicateReview && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDuplicateReview();
                }}
                className="rounded-md border border-[#D2A052]/65 bg-[#362C1B] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#F0F0ED] hover:bg-[#443722] cursor-pointer"
              >
                Identify Duplicates
              </button>
            )}
          </div>
        )}

        {/* Paginated List Body */}
        <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-2.5">
          {loading && items.length === 0 ? (
            <div className="py-12 text-center font-mono text-xs text-[#AEB9C4]">
              Loading saved OEM scraping history...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-[#384550] bg-[#202B35] py-12 px-4 text-center">
              <p className="text-sm font-semibold text-[#F0F0ED]">No saved OEM scraping entries match your filter.</p>
              <p className="mt-1 text-xs text-[#AEB9C4]">
                Run the One-Button Automatic OEM Scraper or AI Auto-Search to populate new history snapshots.
              </p>
            </div>
          ) : (
            items.map((run) => {
              const isExpanded = expandedRunId === run.run_id;
              const isConfirmingDelete = confirmDeleteId === run.run_id;
              const isRescraping = busyRescrapeId === run.run_id;
              const isDeleting = busyDeleteId === run.run_id;
              const cat = run.category_counts ?? { oem: 0, aftermarket: 0, unverified: 0 };

              return (
                <article
                  key={run.run_id}
                  data-testid={`history-entry-${run.run_id}`}
                  className="rounded-xl border border-[#384550] bg-[#202B35] transition hover:border-[#B8C1CA]/55"
                >
                  <div className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="text-sm font-bold text-[#F0F0ED] truncate">
                          {formatVehicleHeadline(run)}
                        </span>
                        <span className="font-mono text-[11px] text-[#8795A2] tabular-nums inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#B58A58]" />
                          {formatRunDate(run.completed_at || run.started_at)}
                        </span>
                        {run.rotated_model && (
                          <span className="font-mono text-[11px] text-[#AEB9C4] inline-flex items-center gap-1">
                            <Cpu className="h-3 w-3 text-[#4D9A78]" />
                            {run.rotated_model}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#AEB9C4] line-clamp-1" title={run.query}>
                        {run.query}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[#AEB9C4]">
                        <span>
                          OEM: <strong className="text-[#4D9A78]">{cat.oem}</strong>
                        </span>
                        <span>
                          Aftermarket: <strong className="text-[#D2A052]">{cat.aftermarket}</strong>
                        </span>
                        <span>
                          Unverified: <strong className="text-[#B8C1CA]">{cat.unverified}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Tokens:{' '}
                          <strong className="text-[#6D9FC4]">
                            {formatTokenCount(run.token_totals?.total_tokens ?? 0)}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Sources:{' '}
                          <strong className="text-[#F0F0ED]">{run.discovered_sources?.length ?? 0}</strong>
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons: View Details, Re-scrape, Delete */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`history-view-${run.run_id}`}
                        onClick={() =>
                          setExpandedRunId((prev) => (prev === run.run_id ? null : run.run_id))
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                          isExpanded
                            ? 'border-[#B58A58]/75 bg-[#263440] text-[#F0F0ED]'
                            : 'border-[#384550] bg-[#18222C] text-[#AEB9C4] hover:border-[#B58A58]/60 hover:text-[#F0F0ED]'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid={`history-rescrape-${run.run_id}`}
                        disabled={Boolean(busyRescrapeId) || isDeleting}
                        onClick={() => void handleRescrape(run)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#4D9A78]/50 bg-[#192D26] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#9ED4BC] hover:bg-[#1F382F] disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                      >
                        <RotateCw className={`h-3.5 w-3.5 ${isRescraping ? 'animate-spin' : ''}`} />
                        <span>{isRescraping ? 'Re-scraping...' : 'Re-scrape'}</span>
                      </button>

                      {!isConfirmingDelete ? (
                        <button
                          type="button"
                          data-testid={`history-delete-${run.run_id}`}
                          disabled={isDeleting || isRescraping}
                          onClick={() => setConfirmDeleteId(run.run_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#CF6464]/45 bg-[#2D1A1E] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#F0CACA] hover:bg-[#3A2126] disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#CF6464]/60 bg-[#2D1A1E] px-2 py-1">
                          <span className="text-[11px] text-[#F0CACA]">Remove log only?</span>
                          <button
                            type="button"
                            data-testid={`history-confirm-delete-${run.run_id}`}
                            disabled={isDeleting}
                            onClick={() => void handleConfirmDelete(run)}
                            className="rounded bg-[#CF6464] px-2 py-0.5 font-mono text-[11px] font-bold text-[#111820] hover:bg-[#DF7777] cursor-pointer"
                          >
                            {isDeleting ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-[#384550] px-2 py-0.5 font-mono text-[11px] text-[#AEB9C4] hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Expanded Inspection Pane */}
                  {isExpanded && (
                    <div
                      data-testid={`history-details-${run.run_id}`}
                      className="border-t border-[#384550] bg-[#111820] px-4 py-3.5 space-y-3 text-xs"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-[#8795A2]">
                            Engineering Summary
                          </div>
                          <p className="text-[#F0F0ED] leading-relaxed">
                            {run.summary || 'No summary captured for this run.'}
                          </p>
                          <div className="font-mono text-[11px] text-[#AEB9C4]">
                            Note: <span className="text-[#D2A052]">{run.duplication_note || INFORMATION_DUPLICATION_NOTE}</span>
                            {' · '}Run ID: <span className="text-[#B8C1CA]">{run.run_id}</span>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-[#8795A2]">
                            Exact Token Usage Breakdown
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                            <div className="rounded-lg border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                              <div className="text-[10px] text-[#8795A2]">Prompt</div>
                              <div className="text-xs font-bold text-[#F0F0ED]">
                                {formatTokenCount(run.token_totals?.prompt_tokens ?? 0)}
                              </div>
                            </div>
                            <div className="rounded-lg border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                              <div className="text-[10px] text-[#8795A2]">Output</div>
                              <div className="text-xs font-bold text-[#4D9A78]">
                                {formatTokenCount(run.token_totals?.candidates_tokens ?? 0)}
                              </div>
                            </div>
                            <div className="rounded-lg border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                              <div className="text-[10px] text-[#8795A2]">Thinking</div>
                              <div className="text-xs font-bold text-[#6D9FC4]">
                                {formatTokenCount(run.token_totals?.thoughts_tokens ?? 0)}
                              </div>
                            </div>
                            <div className="rounded-lg border border-[#384550] bg-[#18222C] px-2.5 py-1.5">
                              <div className="text-[10px] text-[#8795A2]">Tool Search</div>
                              <div className="text-xs font-bold text-[#D2A052]">
                                {formatTokenCount(run.token_totals?.tool_use_prompt_tokens ?? 0)}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {Array.isArray(run.discovered_sources) && run.discovered_sources.length > 0 && (
                        <div>
                          <div className="font-mono text-[10px] uppercase tracking-wider text-[#8795A2] mb-1.5">
                            Discovered Web Sources ({run.discovered_sources.length})
                          </div>
                          <div className="space-y-1">
                            {run.discovered_sources.map((src, idx) => (
                              <div
                                key={`${src.url}-${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#384550] bg-[#18222C] px-3 py-1.5"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium text-[#F0F0ED]">{src.title}</span>
                                  <span className="ml-2 font-mono text-[11px] text-[#8795A2]">
                                    ({src.domain} · {src.oem_authorized ? 'OEM Allowlisted' : src.source_tier})
                                  </span>
                                </div>
                                {isSafeHttpUrl(src.url) && (
                                  <a
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-mono text-[11px] text-[#6D9FC4] hover:underline shrink-0"
                                  >
                                    <span>Source</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#384550]">
                        <span className="font-mono text-[11px] text-[#AEB9C4]">
                          Saved Records Linked: <strong className="text-[#F0F0ED]">{run.saved_record_ids?.length ?? 0}</strong>
                          {' · '}Deleting this entry keeps all saved database records intact.
                        </span>

                        {run.json_archive_id && (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadJsonArchiveFile(
                                run.json_archive_id!,
                                run.json_archive_filename || undefined
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B58A58]/60 bg-[#263440] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#F0F0ED] hover:border-[#B58A58] cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5 text-[#B58A58]" />
                            <span>Download JSON Archive</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-[#384550] bg-[#202B35]">
          <div className="font-mono text-xs text-[#AEB9C4] tabular-nums">
            Showing <strong className="text-[#F0F0ED]">{rangeStart}</strong>–
            <strong className="text-[#F0F0ED]">{rangeEnd}</strong> of{' '}
            <strong className="text-[#F0F0ED]">{totalItems}</strong> saved OEM scraping entries
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="scraper-history-prev"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#384550] bg-[#18222C] px-2.5 py-1.5 font-mono text-xs text-[#F0F0ED] hover:border-[#B58A58]/60 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            <span
              data-testid="scraper-history-page-indicator"
              className="font-mono text-xs text-[#AEB9C4] tabular-nums px-2"
            >
              Page <strong className="text-[#F0F0ED]">{page}</strong> of{' '}
              <strong className="text-[#F0F0ED]">{totalPages}</strong>
            </span>

            <button
              type="button"
              data-testid="scraper-history-next"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#384550] bg-[#18222C] px-2.5 py-1.5 font-mono text-xs text-[#F0F0ED] hover:border-[#B58A58]/60 disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
