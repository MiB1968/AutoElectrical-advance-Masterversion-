/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import {
  SCRAPER_RECORD_TYPES,
  SCRAPER_RECORD_TYPE_LABELS,
  type ScrapeJob,
  type ScraperExtractMode,
  type ScraperRecordType,
  type ScraperSourceTier,
} from '../../types/scraperPlugin';
import { parseBulkUrlsInput } from '../../utils/scraper/bulkUrlParser';
import {
  checkRobotsPolicy,
  deleteScrapeJobById,
  enqueueBulkScrapeJobs,
  enqueueSingleScrapeJob,
  extractRecordsFromManualContent,
  runQueuedScrapeJobsBatch,
  runScrapeJobById,
  toggleScraperOfflineMode,
} from '../../services/scraperPluginClient';
import { formatTokenCount } from '../../utils/scraper/tokenCounter';

interface ScraperQueueTabProps {
  jobs: ScrapeJob[];
  offlineMode: boolean;
  onRefreshAll: () => Promise<void>;
}

const SAMPLE_MANUAL_HTML = `<h2>Toyota Corolla 2019 2ZR-FE Denso ECM Pinout & CKP Specification</h2>
<table>
  <tr><th>Pin</th><th>Function</th><th>Signal</th><th>Voltage</th><th>Wire</th></tr>
  <tr><td>A14</td><td>CKP+ Crankshaft Position Sensor</td><td>Inductive AC</td><td>1.8 - 6.5 Vpp</td><td>BLK/WHT</td></tr>
  <tr><td>A15</td><td>CKP- Sensor Shield Ground</td><td>Sensor Ground</td><td>0.00 - 0.05 V</td><td>BRN</td></tr>
  <tr><td>B08</td><td>5V Reference Supply (VC)</td><td>DC Reference</td><td>4.95 - 5.05 V</td><td>YEL/GRN</td></tr>
</table>
<p>DTC P0335: Crankshaft Position Sensor A Circuit Malfunction. Nominal coil resistance 1.85 kOhm at 20 °C, rail pressure 320 kPa.</p>`;

export const ScraperQueueTab: React.FC<ScraperQueueTabProps> = ({
  jobs,
  offlineMode,
  onRefreshAll,
}) => {
  const [singleUrl, setSingleUrl] = useState('');
  const [extractMode, setExtractMode] = useState<ScraperExtractMode>('all_categories');
  const [targetRecordType, setTargetRecordType] = useState<ScraperRecordType>('ecu_pinout');
  const [sourceTier, setSourceTier] = useState<ScraperSourceTier>('oem_verified');

  const [bulkText, setBulkText] = useState('');
  const [selectedColumnIndex, setSelectedColumnIndex] = useState<number | 'all'>('all');
  const [manualSourceUrl, setManualSourceUrl] = useState('https://charm.li/Toyota/2019/Corolla/ECM');
  const [manualTitle, setManualTitle] = useState('Toyota Corolla 2ZR-FE ECM Pinout & DTC Extract');
  const [manualContent, setManualContent] = useState('');
  const [useAiExtraction, setUseAiExtraction] = useState(false);

  const [robotsResult, setRobotsResult] = useState<{
    allowed: boolean;
    crawlDelay: number | null;
    robotsUrl: string;
    reason: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  const existingQueueUrls = useMemo(
    () =>
      new Set(
        jobs
          .filter(
            (j) =>
              j.status === 'queued' || j.status === 'running' || j.status === 'deferred_offline'
          )
          .map((j) => j.url.trim().toLowerCase())
      ),
    [jobs]
  );

  const bulkParse = useMemo(
    () =>
      parseBulkUrlsInput(bulkText, {
        existingQueueUrls,
        selectedColumnIndex,
      }),
    [bulkText, existingQueueUrls, selectedColumnIndex]
  );

  const handleCheckRobots = async () => {
    if (!singleUrl.trim()) return;
    setBusyAction('robots');
    setStatusMessage(null);
    try {
      const result = await checkRobotsPolicy(singleUrl.trim());
      setRobotsResult(result);
      setStatusMessage({
        tone: result.allowed ? 'ok' : 'warn',
        text: result.reason,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'robots.txt compliance check failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleEnqueueSingle = async (runImmediately: boolean) => {
    if (!singleUrl.trim()) return;
    setBusyAction(runImmediately ? 'run-single' : 'queue-single');
    setStatusMessage(null);
    try {
      const { job } = await enqueueSingleScrapeJob({
        url: singleUrl.trim(),
        extractMode,
        targetRecordType: extractMode === 'single_category' ? targetRecordType : undefined,
        sourceTier,
      });
      setSingleUrl('');
      let finalJob = job;
      if (runImmediately && job.status === 'queued') {
        const ran = await runScrapeJobById(job.job_id);
        finalJob = ran.job;
      }
      await onRefreshAll();
      setStatusMessage({
        tone:
          finalJob.status === 'completed' || finalJob.status === 'queued'
            ? 'ok'
            : finalJob.status === 'deferred_offline'
            ? 'warn'
            : 'warn',
        text:
          finalJob.status === 'completed'
            ? `Job completed: ${finalJob.created_record_ids.length} verified record(s), ${finalJob.quarantined_count} quarantined.`
            : finalJob.error_message || `Job status: ${finalJob.status}.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to queue scrape job.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = typeof ev.target?.result === 'string' ? ev.target.result : '';
      setBulkText(text);
      setSelectedColumnIndex('all');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleEnqueueBulk = async () => {
    if (bulkParse.validUrls.length === 0) return;
    setBusyAction('bulk');
    setStatusMessage(null);
    try {
      const res = await enqueueBulkScrapeJobs({
        urls: bulkParse.validUrls,
        extractMode,
        targetRecordType: extractMode === 'single_category' ? targetRecordType : undefined,
        sourceTier,
      });
      setBulkText('');
      await onRefreshAll();
      setStatusMessage({
        tone: 'ok',
        text: `Bulk import queued ${res.enqueuedCount} URL(s) (${res.blockedRegistryCount} registry-blocked, ${res.duplicatesSkipped} duplicate skipped).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Bulk URL import failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualExtract = async () => {
    if (!manualContent.trim()) return;
    setBusyAction('manual-extract');
    setStatusMessage(null);
    try {
      const res = await extractRecordsFromManualContent({
        rawContent: manualContent,
        sourceUrl: manualSourceUrl.trim() || undefined,
        documentTitle: manualTitle.trim() || undefined,
        sourceTier,
        extractMode,
        targetRecordType: extractMode === 'single_category' ? targetRecordType : undefined,
        useAiExtraction,
      });
      await onRefreshAll();
      const tokenNote = res.tokenUsage
        ? ` · ${formatTokenCount(res.tokenUsage.total_tokens)} AI tokens counted (In ${formatTokenCount(res.tokenUsage.prompt_tokens)}, Out ${formatTokenCount(res.tokenUsage.candidates_tokens)}, Think ${formatTokenCount(res.tokenUsage.thoughts_tokens)}).`
        : ' · Deterministic local parser (0 AI tokens).';
      setStatusMessage({
        tone: res.savedRecords.length > 0 ? 'ok' : 'warn',
        text: `Extraction complete: ${res.savedRecords.length} record(s) saved to Verified DB, ${res.quarantinedItems.length} routed to Quarantine${tokenNote}`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Manual extraction failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunAllQueued = async () => {
    setBusyAction('run-batch');
    setStatusMessage(null);
    try {
      const res = await runQueuedScrapeJobsBatch();
      await onRefreshAll();
      setStatusMessage({
        tone: 'ok',
        text: `Batch runner processed ${res.processedCount} queued job(s).`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Batch queue run failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleOffline = async () => {
    setBusyAction('offline');
    try {
      const res = await toggleScraperOfflineMode(!offlineMode);
      await onRefreshAll();
      setStatusMessage({
        tone: 'ok',
        text: res.offlineMode
          ? 'Offline Queue Mode enabled: URL jobs defer cleanly without outbound network requests.'
          : 'Live Authorized Fetching enabled for OEM-allowlisted domains.',
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to toggle offline mode.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunJob = async (jobId: string) => {
    setBusyAction(`run-${jobId}`);
    setStatusMessage(null);
    try {
      const { job } = await runScrapeJobById(jobId);
      await onRefreshAll();
      setStatusMessage({
        tone: job.status === 'completed' ? 'ok' : 'warn',
        text:
          job.status === 'completed'
            ? `Job finished: ${job.created_record_ids.length} verified, ${job.quarantined_count} quarantined.`
            : job.error_message || `Job status: ${job.status}`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Job execution failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    setBusyAction(`del-${jobId}`);
    try {
      await deleteScrapeJobById(jobId);
      await onRefreshAll();
    } catch (err) {
      setStatusMessage({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete job.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-4">
      {statusMessage && (
        <div
          role="status"
          className={`rounded-lg border px-3.5 py-2.5 font-mono text-xs ${
            statusMessage.tone === 'ok'
              ? 'border-[#4D9A78]/55 bg-[#4D9A78]/10 text-[#7BC4A3]'
              : statusMessage.tone === 'warn'
              ? 'border-[#D2A052]/55 bg-[#D2A052]/10 text-[#E4BA75]'
              : 'border-[#CF6464]/55 bg-[#CF6464]/10 text-[#E59292]'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Extraction Policy & Offline Mode Bar */}
      <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
          <div>
            <label className="block font-mono text-[10px] uppercase text-[#8795A2] mb-1">
              Extraction Scope
            </label>
            <select
              value={extractMode}
              onChange={(e) => setExtractMode(e.target.value as ScraperExtractMode)}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
            >
              <option value="all_categories">All 7 Technical Categories</option>
              <option value="single_category">Single Target Category</option>
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] uppercase text-[#8795A2] mb-1">
              Target Category
            </label>
            <select
              disabled={extractMode !== 'single_category'}
              value={targetRecordType}
              onChange={(e) => setTargetRecordType(e.target.value as ScraperRecordType)}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] disabled:opacity-50 focus:border-[#B58A58] focus:outline-none cursor-pointer"
            >
              {SCRAPER_RECORD_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {SCRAPER_RECORD_TYPE_LABELS[rt]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-mono text-[10px] uppercase text-[#8795A2] mb-1">
              Source Trust Tier
            </label>
            <select
              value={sourceTier}
              onChange={(e) => setSourceTier(e.target.value as ScraperSourceTier)}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-1.5 text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
            >
              <option value="oem_verified">OEM Verified</option>
              <option value="aftermarket_reference">Aftermarket Reference</option>
              <option value="generic_guidance">Generic Guidance</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          disabled={busyAction === 'offline'}
          onClick={handleToggleOffline}
          className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition cursor-pointer shrink-0 ${
            offlineMode
              ? 'border-[#D2A052]/60 bg-[#D2A052]/10 text-[#E4BA75]'
              : 'border-[#384550] bg-[#111820] text-[#AEB9C4] hover:border-[#B58A58]/70 hover:text-[#F0F0ED]'
          }`}
        >
          <WifiOff className="h-3.5 w-3.5" />
          <span>{offlineMode ? 'Offline Queue: ON' : 'Offline Queue: OFF'}</span>
        </button>
      </div>

      {/* Single URL + Bulk CSV Importer & Manual Extractor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Single URL & Bulk CSV */}
        <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#F0F0ED] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#B58A58]" />
              <span>Authorized URL & robots.txt Queue</span>
            </h3>
            <p className="text-xs text-[#AEB9C4] mt-0.5">
              Only allowlisted OEM and public technical domains are fetched after robots.txt validation.
            </p>
          </div>

          <div className="space-y-2">
            <input
              type="url"
              aria-label="Target OEM documentation URL"
              value={singleUrl}
              onChange={(e) => setSingleUrl(e.target.value)}
              placeholder="https://charm.li/Toyota/2019/Corolla/..."
              className="w-full rounded-lg border border-[#384550] bg-[#111820] px-3 py-2 font-mono text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!singleUrl.trim() || busyAction !== null}
                onClick={handleCheckRobots}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#111820] px-3 py-1.5 font-mono text-xs text-[#AEB9C4] hover:border-[#B8C1CA]/60 hover:text-[#F0F0ED] disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#B8C1CA]" />
                <span>Check robots.txt</span>
              </button>
              <button
                type="button"
                disabled={!singleUrl.trim() || busyAction !== null}
                onClick={() => handleEnqueueSingle(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-3 py-1.5 font-mono text-xs text-[#F0F0ED] hover:border-[#B58A58] disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add to Queue</span>
              </button>
              <button
                type="button"
                disabled={!singleUrl.trim() || busyAction !== null}
                onClick={() => handleEnqueueSingle(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#B58A58]/70 bg-[#263440] px-3 py-1.5 font-mono text-xs font-semibold text-[#F0F0ED] hover:bg-[#303D48] disabled:opacity-50 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 text-[#B58A58]" />
                <span>Queue & Run</span>
              </button>
            </div>
            {robotsResult && (
              <p className="font-mono text-[11px] text-[#AEB9C4] tabular-nums">
                robots.txt: {robotsResult.allowed ? 'ALLOWED' : 'BLOCKED'} · Delay{' '}
                {robotsResult.crawlDelay ?? 0}s · {robotsResult.robotsUrl}
              </p>
            )}
          </div>

          {/* Bulk CSV / Newline Importer */}
          <div className="pt-3.5 border-t border-[#303D48] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#F0F0ED]">
                <FileSpreadsheet className="h-4 w-4 text-[#4D9A78]" />
                <span>Bulk CSV / Multi-URL Importer</span>
              </div>
              <label className="inline-flex items-center gap-1.5 rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1 font-mono text-[11px] text-[#4D9A78] hover:border-[#4D9A78]/60 cursor-pointer">
                <Upload className="h-3 w-3" />
                <span>Load .CSV / .TXT</span>
                <input
                  type="file"
                  accept=".csv,.txt,.tsv"
                  onChange={handleBulkUploadFile}
                  className="hidden"
                />
              </label>
            </div>

            <textarea
              rows={4}
              aria-label="Paste CSV or newline-separated URLs"
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'Paste URLs (one per line) or RFC 4180 CSV rows:\nurl,brand,model\nhttps://charm.li/Toyota/2019/Corolla,Toyota,Corolla'}
              className="w-full rounded-lg border border-[#384550] bg-[#111820] p-2.5 font-mono text-[11px] text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
            />

            {bulkParse.isMultiColumnCsv && bulkParse.detectedColumns.length > 1 && (
              <div className="flex items-center gap-2 font-mono text-[11px] text-[#AEB9C4]">
                <label htmlFor="bulk-url-col-select">URL Column:</label>
                <select
                  id="bulk-url-col-select"
                  value={selectedColumnIndex}
                  onChange={(e) =>
                    setSelectedColumnIndex(
                      e.target.value === 'all' ? 'all' : Number(e.target.value)
                    )
                  }
                  className="rounded border border-[#384550] bg-[#111820] px-2 py-1 text-[11px] text-[#F0F0ED]"
                >
                  <option value="all">All Columns (Auto-Detect URLs)</option>
                  {bulkParse.detectedColumns.map((col) => (
                    <option key={col.index} value={col.index}>
                      {col.header} ({col.urlCount} URLs)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-[11px] text-[#AEB9C4] tabular-nums">
                Valid{' '}
                <span className="text-[#4D9A78] font-semibold">{bulkParse.validUrls.length}</span> ·
                Duplicates{' '}
                <span className="text-[#D2A052] font-semibold">{bulkParse.duplicates.length}</span>{' '}
                · Invalid{' '}
                <span className="text-[#CF6464] font-semibold">
                  {bulkParse.invalidEntries.length}
                </span>
              </p>
              <button
                type="button"
                disabled={bulkParse.validUrls.length === 0 || busyAction !== null}
                onClick={handleEnqueueBulk}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#4D9A78]/55 bg-[#4D9A78]/15 px-3 py-1.5 font-mono text-xs font-semibold text-[#7BC4A3] hover:bg-[#4D9A78]/25 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Queue {bulkParse.validUrls.length} Valid URL(s)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Offline Direct HTML / Technical Spec Extractor */}
        <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4 flex flex-col justify-between space-y-3">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#F0F0ED] flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[#B58A58]" />
                  <span>Direct HTML / Technical Spec Extractor</span>
                </h3>
                <p className="text-xs text-[#AEB9C4] mt-0.5">
                  Paste raw OEM HTML pinout tables, DTC text, or sensor specs to extract, validate against placeholder rules, normalize units, and ingest offline.
                </p>
              </div>
              <button
                type="button"
                data-testid="scraper-load-sample-html-btn"
                onClick={() => setManualContent(SAMPLE_MANUAL_HTML)}
                className="shrink-0 rounded-md border border-[#384550] bg-[#111820] px-2.5 py-1 font-mono text-[11px] text-[#B8C1CA] hover:border-[#B58A58] hover:text-[#F0F0ED] cursor-pointer"
              >
                Load Sample HTML
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-mono text-[10px] uppercase text-[#8795A2] mb-1">
                  Source Provenance URL
                </label>
                <input
                  type="url"
                  value={manualSourceUrl}
                  onChange={(e) => setManualSourceUrl(e.target.value)}
                  className="w-full rounded-lg border border-[#384550] bg-[#111820] px-3 py-1.5 font-mono text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase text-[#8795A2] mb-1">
                  Document Title
                </label>
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#384550] bg-[#111820] px-3 py-1.5 text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-mono text-[10px] uppercase text-[#8795A2] mb-1">
                Raw HTML Pinout Table or Service Manual Excerpt
              </label>
              <textarea
                rows={7}
                value={manualContent}
                onChange={(e) => setManualContent(e.target.value)}
                placeholder="Paste HTML <table> pinout rows, DTC codes (e.g. P0335), voltage/resistance/pressure specs..."
                className="w-full rounded-lg border border-[#384550] bg-[#111820] p-2.5 font-mono text-[11px] text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#303D48]">
            <label className="inline-flex items-center gap-2 font-mono text-[11px] text-[#AEB9C4] cursor-pointer">
              <input
                type="checkbox"
                checked={useAiExtraction}
                onChange={(e) => setUseAiExtraction(e.target.checked)}
                className="rounded border-[#384550] bg-[#111820] accent-[#B58A58]"
              />
              <span>AI-Assisted Extraction (every token counted)</span>
            </label>
            <button
              type="button"
              data-testid="scraper-extract-ingest-btn"
              disabled={!manualContent.trim() || busyAction !== null}
              onClick={handleManualExtract}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#B58A58]/70 bg-[#263440] px-3.5 py-2 font-mono text-xs font-semibold text-[#F0F0ED] hover:bg-[#303D48] disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Play className="h-3.5 w-3.5 text-[#B58A58]" />
              <span>{busyAction === 'manual-extract' ? 'Extracting…' : 'Extract & Ingest'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrape Jobs Queue Table */}
      <div className="rounded-xl border border-[#384550] bg-[#18222C] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#303D48] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#AEB9C4]">
          <span>Scraper Job Queue</span>
          <div className="flex items-center gap-3">
            <span className="tabular-nums text-[#F0F0ED] font-semibold">{jobs.length} jobs</span>
            <button
              type="button"
              disabled={
                offlineMode ||
                busyAction !== null ||
                !jobs.some((j) => j.status === 'queued' || j.status === 'deferred_offline')
              }
              onClick={handleRunAllQueued}
              className="inline-flex items-center gap-1 rounded border border-[#4D9A78]/55 bg-[#4D9A78]/15 px-2.5 py-1 text-[10.5px] font-semibold text-[#7BC4A3] hover:bg-[#4D9A78]/25 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Play className="h-3 w-3" />
              <span>{busyAction === 'run-batch' ? 'Running Batch…' : 'Run All Queued'}</span>
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-[11px] tabular-nums">
            <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
              <tr>
                <th className="px-3 py-2">URL / Domain</th>
                <th className="px-3 py-2">Scope</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Extracted / Quarantined</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303D48]">
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#8795A2]">
                    Queue is empty. Add an authorized OEM URL or import a CSV batch above.
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.job_id} className="hover:bg-[#202B35]">
                    <td className="px-3 py-2 max-w-[320px]">
                      <div className="truncate text-[#F0F0ED]" title={job.url}>
                        {job.url}
                      </div>
                      {job.error_message && (
                        <div className="text-[10px] text-[#D2A052] truncate mt-0.5">
                          {job.error_message}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[#AEB9C4]">
                      {job.target_record_type === 'all_categories'
                        ? 'All 7 Categories'
                        : SCRAPER_RECORD_TYPE_LABELS[job.target_record_type]}
                    </td>
                    <td className="px-3 py-2 uppercase font-semibold">
                      <span
                        className={
                          job.status === 'completed'
                            ? 'text-[#4D9A78]'
                            : job.status === 'failed' ||
                              job.status === 'blocked_robots' ||
                              job.status === 'blocked_registry'
                            ? 'text-[#CF6464]'
                            : job.status === 'running'
                            ? 'text-[#6D9FC4]'
                            : 'text-[#D2A052]'
                        }
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[#AEB9C4]">
                      {job.created_record_ids.length} ok · {job.quarantined_count} quar
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleRunJob(job.job_id)}
                        className="inline-flex items-center gap-1 rounded border border-[#B58A58]/60 bg-[#263440] px-2 py-1 text-[10.5px] text-[#F0F0ED] hover:bg-[#303D48] mr-1.5 cursor-pointer"
                      >
                        <Play className="h-3 w-3 text-[#B58A58]" />
                        <span>Run</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete scrape job ${job.url}`}
                        disabled={busyAction !== null}
                        onClick={() => handleDeleteJob(job.job_id)}
                        className="inline-flex items-center rounded border border-[#384550] bg-[#111820] p-1 text-[#8795A2] hover:text-[#CF6464] hover:border-[#CF6464]/60 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
