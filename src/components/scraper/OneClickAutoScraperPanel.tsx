/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  FileJson,
  RefreshCw,
  SkipForward,
  X,
  Zap,
} from 'lucide-react';
import {
  INFORMATION_DUPLICATION_NOTE,
  type ScraperJsonArchiveDocument,
  type ScraperJsonArchiveEntry,
} from '../../types/scraperPlugin';
import {
  downloadJsonArchiveFile,
  fetchJsonArchiveDocument,
} from '../../services/scraperPluginClient';
import {
  getOneClickScraperState,
  refreshOneClickRotationStatus,
  runOneClickAutoScrapeNow,
  skipOneClickTarget,
  subscribeOneClickScraper,
  type OneClickScraperState,
} from '../../services/oneClickScraperBus';
import { formatTokenCount } from '../../utils/scraper/tokenCounter';

interface OneClickAutoScraperPanelProps {
  offlineMode: boolean;
  onRefreshAll: () => Promise<void>;
  onJumpToTab: (tab: 'RECORDS' | 'QUEUE' | 'QUARANTINE') => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const OneClickAutoScraperPanel: React.FC<OneClickAutoScraperPanelProps> = ({
  offlineMode,
  onRefreshAll,
  onJumpToTab,
}) => {
  const [busState, setBusState] = useState<OneClickScraperState>(() => getOneClickScraperState());
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    entry: ScraperJsonArchiveEntry;
    document: ScraperJsonArchiveDocument;
  } | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  useEffect(() => {
    const unsub = subscribeOneClickScraper(setBusState);
    void refreshOneClickRotationStatus();
    return unsub;
  }, []);

  const handleRunOneClick = async () => {
    setPreviewError(null);
    try {
      await runOneClickAutoScrapeNow({ autoQueueOemUrls: true });
      await onRefreshAll();
    } catch {
      // Error surfaced cleanly via busState.lastError
    }
  };

  const handleDownload = async (entry: ScraperJsonArchiveEntry) => {
    setDownloadingId(entry.archive_id);
    setPreviewError(null);
    try {
      await downloadJsonArchiveFile(entry.archive_id, entry.filename);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to download JSON file.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handlePreview = async (entry: ScraperJsonArchiveEntry) => {
    setPreviewLoadingId(entry.archive_id);
    setPreviewError(null);
    setCopiedJson(false);
    try {
      if (
        busState.lastResult &&
        busState.lastResult.archive.archive_id === entry.archive_id &&
        busState.lastResult.document
      ) {
        setPreviewDoc({
          entry: busState.lastResult.archive,
          document: busState.lastResult.document,
        });
      } else {
        const res = await fetchJsonArchiveDocument(entry.archive_id);
        setPreviewDoc(res);
      }
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to load JSON archive preview.');
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleCopyPreview = async () => {
    if (!previewDoc) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(previewDoc.document, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const rot = busState.rotationStatus;
  const lastRun = busState.lastResult?.run ?? null;
  const lastArchive = busState.lastResult?.archive ?? null;
  const archives = busState.jsonArchives;

  return (
    <div data-testid="one-click-auto-scraper-panel" className="space-y-4">
      {/* Primary One-Button Automation Command Panel */}
      <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm sm:text-base font-bold text-[#F0F0ED]">
              One-Button Free-Tier AI Rotation Auto-Scraper
            </h3>
            <p className="text-xs text-[#AEB9C4] leading-relaxed">
              Every press rotates to the next free-tier AI model and curated OEM vehicle target,
              gathers{' '}
              <span className="text-[#4D9A78] font-medium">OEM</span>,{' '}
              <span className="text-[#D2A052] font-medium">Aftermarket information</span>, and{' '}
              <span className="text-[#B8C1CA] font-medium">Unverified</span> records, stamps{' '}
              <span className="font-mono text-[#B58A58]">
                &quot;{INFORMATION_DUPLICATION_NOTE}&quot;
              </span>
              , flags duplicate matches, saves to the local database, and archives a downloadable
              JSON file.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busState.isRunning}
              onClick={() => void skipOneClickTarget()}
              data-testid="one-click-skip-target-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-3 py-2.5 font-mono text-xs text-[#F0F0ED] hover:border-[#B58A58]/60 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              <SkipForward className="h-3.5 w-3.5 text-[#B8C1CA]" />
              <span>Skip Target</span>
            </button>

            <button
              type="button"
              disabled={busState.isRunning || offlineMode}
              onClick={() => void handleRunOneClick()}
              data-testid="studio-one-click-autoscrape-btn"
              className="inline-flex items-center gap-2 rounded-lg border border-[#B58A58]/80 bg-[#263440] px-4 py-2.5 font-mono text-xs font-bold text-[#F0F0ED] hover:border-[#B58A58] hover:bg-[#2F3F4D] disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              {busState.isRunning ? (
                <RefreshCw className="h-4 w-4 animate-spin text-[#B58A58]" />
              ) : (
                <Zap className="h-4 w-4 text-[#B58A58]" />
              )}
              <span>{busState.isRunning ? 'Auto-Scraping OEM...' : 'Run Auto-Scraper'}</span>
            </button>
          </div>
        </div>

        {/* Next Target & Designated Free-Tier Rotation Lineup */}
        {rot && (
          <div className="space-y-3 pt-3 border-t border-[#384550]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-xs">
              <div className="min-w-0">
                <span className="text-[#8795A2]">Next Curated OEM Target </span>
                <span className="tabular-nums text-[#B58A58]">
                  ({rot.curated_target_index + 1}/{rot.total_curated_targets})
                </span>
                <span className="text-[#8795A2]"> · </span>
                <span className="text-[#F0F0ED] font-semibold">{rot.next_target.label}</span>
              </div>
              <div className="text-[11px] text-[#AEB9C4] tabular-nums shrink-0">
                Runs completed: {rot.total_one_click_runs} · Saved JSON files:{' '}
                {rot.total_json_archives}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#384550] rounded-lg border border-[#384550] bg-[#111820]">
              {rot.models.map((slot) => (
                <div key={slot.model} className="px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-[#F0F0ED] font-semibold truncate">{slot.model}</span>
                    <span
                      className={`shrink-0 ${
                        slot.in_cooldown
                          ? 'text-[#D2A052]'
                          : slot.is_next
                            ? 'text-[#4D9A78] font-semibold'
                            : 'text-[#AEB9C4]'
                      }`}
                    >
                      {slot.in_cooldown
                        ? `Cooldown ${slot.cooldown_remaining_sec}s`
                        : slot.is_next
                          ? 'Next Up'
                          : 'Ready'}
                    </span>
                  </div>
                  <div className="font-mono text-[10.5px] text-[#8795A2] tabular-nums">
                    Free Tier · {slot.requests_last_60s}/{slot.soft_rpm_limit} req/min
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {busState.lastError && (
          <div className="rounded-lg border border-[#CF6464]/50 bg-[#2D1A1E] px-3.5 py-2.5 font-mono text-xs text-[#F0CACA]">
            {busState.lastError}
          </div>
        )}

        {previewError && (
          <div className="rounded-lg border border-[#D2A052]/50 bg-[#2A2318] px-3.5 py-2.5 font-mono text-xs text-[#E8C98C]">
            {previewError}
          </div>
        )}

        {/* Latest One-Click Run Summary (3 Categories + Duplication + JSON Actions) */}
        {lastRun && lastArchive && (
          <div className="pt-3 border-t border-[#384550] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="font-mono text-xs text-[#AEB9C4]">
                <span className="text-[#4D9A78] font-semibold">Saved to Local DB &amp; JSON</span>
                <span> · Model: </span>
                <span className="text-[#F0F0ED]">{lastArchive.rotated_model}</span>
                <span> · Note: </span>
                <span className="text-[#B58A58]">{lastArchive.note}</span>
                <span> · Tokens: </span>
                <span className="text-[#F0F0ED] tabular-nums">
                  {formatTokenCount(lastArchive.token_totals.total_tokens)}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePreview(lastArchive)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-2.5 py-1.5 font-mono text-[11px] text-[#F0F0ED] hover:border-[#B58A58]/60 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5 text-[#B8C1CA]" />
                  <span>Preview JSON</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingId === lastArchive.archive_id}
                  onClick={() => void handleDownload(lastArchive)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#4D9A78]/55 bg-[#192D26] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#9ED4BC] hover:border-[#4D9A78] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToTab('RECORDS')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#384550] bg-[#202B35] px-2.5 py-1.5 font-mono text-[11px] text-[#B8C1CA] hover:border-[#B58A58]/60 hover:text-[#F0F0ED] cursor-pointer whitespace-nowrap"
                >
                  <span>View Records</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#384550] rounded-lg border border-[#384550] bg-[#111820] font-mono">
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#AEB9C4]">1. OEM</div>
                <div className="text-lg font-bold text-[#4D9A78] tabular-nums">
                  {lastArchive.category_counts.oem}
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#AEB9C4]">2. Aftermarket information</div>
                <div className="text-lg font-bold text-[#D2A052] tabular-nums">
                  {lastArchive.category_counts.aftermarket}
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#AEB9C4]">3. Unverified</div>
                <div className="text-lg font-bold text-[#B8C1CA] tabular-nums">
                  {lastArchive.category_counts.unverified}
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#AEB9C4]">Duplicate Matches Flagged</div>
                <div className="text-lg font-bold text-[#6D9FC4] tabular-nums">
                  {lastArchive.duplicate_count}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Local JSON Archive Table */}
      <div
        data-testid="scraper-json-archive-table"
        className="rounded-xl border border-[#384550] bg-[#18222C] p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#F0F0ED] flex items-center gap-2">
              <FileJson className="h-4 w-4 text-[#B58A58]" />
              <span>Local JSON Archive ({archives.length})</span>
            </h3>
            <p className="text-xs text-[#AEB9C4] mt-0.5">
              Every automated run is converted into a structured 3-category JSON file stamped with{' '}
              <span className="font-mono text-[#B58A58]">
                &quot;{INFORMATION_DUPLICATION_NOTE}&quot;
              </span>{' '}
              and saved alongside the local database.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#384550]">
          <table className="w-full text-left font-mono text-[11px] tabular-nums">
            <thead className="bg-[#111820] text-[#8795A2] border-b border-[#384550]">
              <tr>
                <th className="px-3 py-2">JSON File &amp; Target</th>
                <th className="px-3 py-2">Free-Tier AI</th>
                <th className="px-3 py-2 text-right">OEM</th>
                <th className="px-3 py-2 text-right">Aftermarket</th>
                <th className="px-3 py-2 text-right">Unverified</th>
                <th className="px-3 py-2 text-right">Duplicates</th>
                <th className="px-3 py-2 text-right">Tokens</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#384550]/65">
              {archives.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-5 text-center text-[#8795A2]">
                    No automated JSON archives saved yet. Press{' '}
                    <span className="text-[#F0F0ED]">Run Auto-Scraper</span> above or{' '}
                    <span className="text-[#F0F0ED]">Auto-Scrape</span> in the Top Bench Toolbar.
                  </td>
                </tr>
              ) : (
                archives.slice(0, 15).map((entry) => (
                  <tr key={entry.archive_id} className="hover:bg-[#202B35]">
                    <td className="px-3 py-2 max-w-[280px]">
                      <div className="text-[#F0F0ED] font-semibold truncate" title={entry.filename}>
                        {entry.filename}
                      </div>
                      <div className="text-[10.5px] text-[#AEB9C4] truncate">
                        {entry.target_label} · {formatBytes(entry.file_size_bytes)} · Note:{' '}
                        {entry.note}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[#6D9FC4] whitespace-nowrap">
                      {entry.rotated_model}
                    </td>
                    <td className="px-3 py-2 text-right text-[#4D9A78] font-semibold">
                      {entry.category_counts.oem}
                    </td>
                    <td className="px-3 py-2 text-right text-[#D2A052] font-semibold">
                      {entry.category_counts.aftermarket}
                    </td>
                    <td className="px-3 py-2 text-right text-[#B8C1CA]">
                      {entry.category_counts.unverified}
                    </td>
                    <td className="px-3 py-2 text-right text-[#6D9FC4]">
                      {entry.duplicate_count}
                    </td>
                    <td className="px-3 py-2 text-right text-[#F0F0ED]">
                      {formatTokenCount(entry.token_totals.total_tokens)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        disabled={previewLoadingId === entry.archive_id}
                        onClick={() => void handlePreview(entry)}
                        className="inline-flex items-center gap-1 text-[#B8C1CA] hover:text-[#F0F0ED] hover:underline cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingId === entry.archive_id}
                        onClick={() => void handleDownload(entry)}
                        className="inline-flex items-center gap-1 text-[#4D9A78] hover:underline cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>JSON</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* JSON Archive Inspector Modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="JSON Archive Preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111820]/82 p-4"
        >
          <div className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-xl border border-[#384550] bg-[#18222C] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#384550] bg-[#111820]">
              <div className="min-w-0">
                <div className="font-mono text-xs font-bold text-[#F0F0ED] truncate">
                  {previewDoc.entry.filename}
                </div>
                <div className="font-mono text-[10.5px] text-[#AEB9C4] tabular-nums">
                  Note: {previewDoc.document.note} · Model: {previewDoc.document.rotated_free_tier_ai}{' '}
                  · OEM {previewDoc.document.category_counts.oem} · Aftermarket{' '}
                  {previewDoc.document.category_counts.aftermarket} · Unverified{' '}
                  {previewDoc.document.category_counts.unverified}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyPreview()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-2.5 py-1.5 font-mono text-[11px] text-[#F0F0ED] hover:border-[#B58A58]/60 cursor-pointer"
                >
                  {copiedJson ? (
                    <Check className="h-3.5 w-3.5 text-[#4D9A78]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#B8C1CA]" />
                  )}
                  <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownload(previewDoc.entry)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#4D9A78]/55 bg-[#192D26] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#9ED4BC] hover:border-[#4D9A78] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  aria-label="Close JSON preview"
                  onClick={() => setPreviewDoc(null)}
                  className="rounded-lg border border-[#384550] bg-[#202B35] p-1.5 text-[#AEB9C4] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[#AEB9C4] bg-[#111820]">
              {JSON.stringify(previewDoc.document, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
