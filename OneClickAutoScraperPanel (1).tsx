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
      <div className="rounded-xl border border-[#1E3350] bg-[#08111F] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm sm:text-base font-bold text-[#EAF3FF]">
              One-Button Free-Tier AI Rotation Auto-Scraper
            </h3>
            <p className="text-xs text-[#91A4BD] leading-relaxed">
              Every press rotates to the next free-tier AI model and curated OEM vehicle target,
              gathers{' '}
              <span className="text-[#20D889] font-medium">OEM</span>,{' '}
              <span className="text-[#FFB020] font-medium">Aftermarket information</span>, and{' '}
              <span className="text-[#CBD5E1] font-medium">Unverified</span> records, stamps{' '}
              <span className="font-mono text-[#7EE2FF]">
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2.5 font-mono text-xs text-[#CFE0F5] hover:border-[#19C8F5]/60 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              <SkipForward className="h-3.5 w-3.5 text-[#7EE2FF]" />
              <span>Skip Target</span>
            </button>

            <button
              type="button"
              disabled={busState.isRunning || offlineMode}
              onClick={() => void handleRunOneClick()}
              data-testid="studio-one-click-autoscrape-btn"
              className="inline-flex items-center gap-2 rounded-lg border border-[#19C8F5]/80 bg-[#0D2B4A] px-4 py-2.5 font-mono text-xs font-bold text-[#EAF3FF] hover:bg-[#13385F] disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              {busState.isRunning ? (
                <RefreshCw className="h-4 w-4 animate-spin text-[#7EE2FF]" />
              ) : (
                <Zap className="h-4 w-4 text-[#7EE2FF]" />
              )}
              <span>{busState.isRunning ? 'Auto-Scraping OEM...' : 'Run Auto-Scraper'}</span>
            </button>
          </div>
        </div>

        {/* Next Target & Designated Free-Tier Rotation Lineup */}
        {rot && (
          <div className="space-y-3 pt-3 border-t border-[#172842]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-xs">
              <div className="min-w-0">
                <span className="text-[#7D92AE]">Next Curated OEM Target </span>
                <span className="tabular-nums text-[#7EE2FF]">
                  ({rot.curated_target_index + 1}/{rot.total_curated_targets})
                </span>
                <span className="text-[#566C8B]"> · </span>
                <span className="text-[#EAF3FF] font-semibold">{rot.next_target.label}</span>
              </div>
              <div className="text-[11px] text-[#8FA4C0] tabular-nums shrink-0">
                Runs completed: {rot.total_one_click_runs} · Saved JSON files:{' '}
                {rot.total_json_archives}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#172842] rounded-lg border border-[#172842] bg-[#050A14]">
              {rot.models.map((slot) => (
                <div key={slot.model} className="px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-[#EAF3FF] font-semibold truncate">{slot.model}</span>
                    <span
                      className={`shrink-0 ${
                        slot.in_cooldown
                          ? 'text-[#FFB020]'
                          : slot.is_next
                            ? 'text-[#20D889] font-semibold'
                            : 'text-[#8FA4C0]'
                      }`}
                    >
                      {slot.in_cooldown
                        ? `Cooldown ${slot.cooldown_remaining_sec}s`
                        : slot.is_next
                          ? 'Next Up'
                          : 'Ready'}
                    </span>
                  </div>
                  <div className="font-mono text-[10.5px] text-[#7D92AE] tabular-nums">
                    Free Tier · {slot.requests_last_60s}/{slot.soft_rpm_limit} req/min
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {busState.lastError && (
          <div className="rounded-lg border border-[#FF4D62]/45 bg-[#260D14] px-3.5 py-2.5 font-mono text-xs text-[#FCA5A5]">
            {busState.lastError}
          </div>
        )}

        {previewError && (
          <div className="rounded-lg border border-[#FFB020]/45 bg-[#231908] px-3.5 py-2.5 font-mono text-xs text-[#FCD34D]">
            {previewError}
          </div>
        )}

        {/* Latest One-Click Run Summary (3 Categories + Duplication + JSON Actions) */}
        {lastRun && lastArchive && (
          <div className="pt-3 border-t border-[#172842] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="font-mono text-xs text-[#91A4BD]">
                <span className="text-[#20D889] font-semibold">Saved to Local DB &amp; JSON</span>
                <span> · Model: </span>
                <span className="text-[#EAF3FF]">{lastArchive.rotated_model}</span>
                <span> · Note: </span>
                <span className="text-[#7EE2FF]">{lastArchive.note}</span>
                <span> · Tokens: </span>
                <span className="text-[#EAF3FF] tabular-nums">
                  {formatTokenCount(lastArchive.token_totals.total_tokens)}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePreview(lastArchive)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#223857] bg-[#050A14] px-2.5 py-1.5 font-mono text-[11px] text-[#CFE0F5] hover:border-[#19C8F5]/60 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5 text-[#7EE2FF]" />
                  <span>Preview JSON</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingId === lastArchive.archive_id}
                  onClick={() => void handleDownload(lastArchive)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#20D889]/55 bg-[#09241A] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#86EFAC] hover:border-[#20D889] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToTab('RECORDS')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#223857] bg-[#050A14] px-2.5 py-1.5 font-mono text-[11px] text-[#7EE2FF] hover:border-[#19C8F5]/60 cursor-pointer whitespace-nowrap"
                >
                  <span>View Records</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#172842] rounded-lg border border-[#172842] bg-[#050A14] font-mono">
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#8FA4C0]">1. OEM</div>
                <div className="text-lg font-bold text-[#20D889] tabular-nums">
                  {lastArchive.category_counts.oem}
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#8FA4C0]">2. Aftermarket information</div>
                <div className="text-lg font-bold text-[#FFB020] tabular-nums">
                  {lastArchive.category_counts.aftermarket}
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#8FA4C0]">3. Unverified</div>
                <div className="text-lg font-bold text-[#CBD5E1] tabular-nums">
                  {lastArchive.category_counts.unverified}
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px] text-[#8FA4C0]">Duplicate Matches Flagged</div>
                <div className="text-lg font-bold text-[#7EE2FF] tabular-nums">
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
        className="rounded-xl border border-[#1E3350] bg-[#08111F] p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#EAF3FF] flex items-center gap-2">
              <FileJson className="h-4 w-4 text-[#7EE2FF]" />
              <span>Local JSON Archive ({archives.length})</span>
            </h3>
            <p className="text-xs text-[#8FA4C0] mt-0.5">
              Every automated run is converted into a structured 3-category JSON file stamped with{' '}
              <span className="font-mono text-[#7EE2FF]">
                &quot;{INFORMATION_DUPLICATION_NOTE}&quot;
              </span>{' '}
              and saved alongside the local database.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#172842]">
          <table className="w-full text-left font-mono text-[11px] tabular-nums">
            <thead className="bg-[#050A14] text-[#7D92AE] border-b border-[#172842]">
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
            <tbody className="divide-y divide-[#15253E]">
              {archives.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-5 text-center text-[#7D92AE]">
                    No automated JSON archives saved yet. Press{' '}
                    <span className="text-[#EAF3FF]">Run Auto-Scraper</span> above or{' '}
                    <span className="text-[#EAF3FF]">Auto-Scrape</span> in the Top Bench Toolbar.
                  </td>
                </tr>
              ) : (
                archives.slice(0, 15).map((entry) => (
                  <tr key={entry.archive_id} className="hover:bg-[#0C192D]">
                    <td className="px-3 py-2 max-w-[280px]">
                      <div className="text-[#EAF3FF] font-semibold truncate" title={entry.filename}>
                        {entry.filename}
                      </div>
                      <div className="text-[10.5px] text-[#8FA4C0] truncate">
                        {entry.target_label} · {formatBytes(entry.file_size_bytes)} · Note:{' '}
                        {entry.note}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[#7EE2FF] whitespace-nowrap">
                      {entry.rotated_model}
                    </td>
                    <td className="px-3 py-2 text-right text-[#20D889] font-semibold">
                      {entry.category_counts.oem}
                    </td>
                    <td className="px-3 py-2 text-right text-[#FFB020] font-semibold">
                      {entry.category_counts.aftermarket}
                    </td>
                    <td className="px-3 py-2 text-right text-[#CBD5E1]">
                      {entry.category_counts.unverified}
                    </td>
                    <td className="px-3 py-2 text-right text-[#7EE2FF]">
                      {entry.duplicate_count}
                    </td>
                    <td className="px-3 py-2 text-right text-[#EAF3FF]">
                      {formatTokenCount(entry.token_totals.total_tokens)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        disabled={previewLoadingId === entry.archive_id}
                        onClick={() => void handlePreview(entry)}
                        className="inline-flex items-center gap-1 text-[#7EE2FF] hover:underline cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingId === entry.archive_id}
                        onClick={() => void handleDownload(entry)}
                        className="inline-flex items-center gap-1 text-[#20D889] hover:underline cursor-pointer"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-xl border border-[#1E3350] bg-[#08111F] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#172842] bg-[#050A14]">
              <div className="min-w-0">
                <div className="font-mono text-xs font-bold text-[#EAF3FF] truncate">
                  {previewDoc.entry.filename}
                </div>
                <div className="font-mono text-[10.5px] text-[#8FA4C0] tabular-nums">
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#223857] bg-[#08111F] px-2.5 py-1.5 font-mono text-[11px] text-[#CFE0F5] hover:border-[#19C8F5]/60 cursor-pointer"
                >
                  {copiedJson ? (
                    <Check className="h-3.5 w-3.5 text-[#20D889]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#7EE2FF]" />
                  )}
                  <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownload(previewDoc.entry)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#20D889]/55 bg-[#09241A] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#86EFAC] hover:border-[#20D889] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  aria-label="Close JSON preview"
                  onClick={() => setPreviewDoc(null)}
                  className="rounded-lg border border-[#223857] bg-[#08111F] p-1.5 text-[#91A4BD] hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[#CFE0F5] bg-[#050A14]">
              {JSON.stringify(previewDoc.document, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
