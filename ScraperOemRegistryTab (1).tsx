/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useState } from 'react';
import { Globe, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { OemRegistryEntry, ScraperSourceTier } from '../../types/scraperPlugin';
import {
  deleteOemRegistryDomain,
  testUrlAgainstOemRegistry,
  upsertOemRegistryDomain,
} from '../../services/scraperPluginClient';

interface ScraperOemRegistryTabProps {
  domains: OemRegistryEntry[];
  onRefreshAll: () => Promise<void>;
}

export const ScraperOemRegistryTab: React.FC<ScraperOemRegistryTabProps> = ({
  domains,
  onRefreshAll,
}) => {
  const [testUrl, setTestUrl] = useState('https://charm.li/Toyota/2019/Corolla/');
  const [testResult, setTestResult] = useState<{
    allowed: boolean;
    reason: string;
  } | null>(null);

  const [newDomain, setNewDomain] = useState('');
  const [label, setLabel] = useState('');
  const [manufacturerFamily, setManufacturerFamily] = useState('');
  const [sourceTier, setSourceTier] = useState<ScraperSourceTier>('oem_verified');
  const [prefixes, setPrefixes] = useState('/');
  const [maxRps, setMaxRps] = useState('0.5');
  const [crawlDelaySec, setCrawlDelaySec] = useState('2');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const handleTestUrl = async () => {
    if (!testUrl.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await testUrlAgainstOemRegistry(testUrl.trim());
      setTestResult({ allowed: Boolean(res.authorized), reason: res.reason });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Allowlist test failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim() || !label.trim() || !manufacturerFamily.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await upsertOemRegistryDomain({
        domain: newDomain.trim().toLowerCase(),
        label: label.trim(),
        manufacturer_family: manufacturerFamily.trim(),
        source_tier: sourceTier,
        allowed_path_prefixes: prefixes
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
        requests_per_second: Number.parseFloat(maxRps) || 0.5,
        crawl_delay_sec: Number.parseFloat(crawlDelaySec) || 2,
        enabled: true,
        notes: notes.trim(),
      });
      setNewDomain('');
      setLabel('');
      setManufacturerFamily('');
      setPrefixes('/');
      setNotes('');
      await onRefreshAll();
      setFeedback({ tone: 'ok', text: 'Authorized OEM domain saved to registry.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save domain.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async (entry: OemRegistryEntry) => {
    setBusy(true);
    setFeedback(null);
    try {
      await upsertOemRegistryDomain({
        domain: entry.domain,
        label: entry.label,
        manufacturer_family: entry.manufacturer_family,
        source_tier: entry.source_tier,
        allowed_path_prefixes: entry.allowed_path_prefixes,
        requests_per_second: entry.requests_per_second,
        crawl_delay_sec: entry.crawl_delay_sec,
        enabled: !entry.enabled,
        notes: entry.notes,
      });
      await onRefreshAll();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to toggle domain state.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (domain: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await deleteOemRegistryDomain(domain);
      await onRefreshAll();
      setFeedback({ tone: 'ok', text: `Removed ${domain} from allowlist.` });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to remove domain.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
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

      {/* URL Allowlist Tester */}
      <div className="rounded-xl border border-[#1E3350] bg-[#08111F] p-4 space-y-2.5">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#20D889]" />
          <span>URL Allowlist Governance Tester</span>
        </h3>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            aria-label="Test URL against OEM allowlist"
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            placeholder="https://nhtsa.gov/..."
            className="flex-1 rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 font-mono text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
          />
          <button
            type="button"
            data-testid="scraper-test-allowlist-btn"
            disabled={busy || !testUrl.trim()}
            onClick={handleTestUrl}
            className="rounded-lg border border-[#19C8F5]/60 bg-[#0E2946] px-4 py-2 font-mono text-xs font-semibold text-[#7EE2FF] hover:bg-[#13365B] disabled:opacity-50 cursor-pointer shrink-0"
          >
            Test Authorization
          </button>
        </div>
        {testResult && (
          <p
            data-testid="scraper-allowlist-result"
            className={`font-mono text-xs ${
              testResult.allowed ? 'text-[#20D889]' : 'text-[#FF4D62]'
            }`}
          >
            {testResult.allowed ? 'AUTHORIZED' : 'DENIED'} · {testResult.reason}
          </p>
        )}
      </div>

      {/* Authorized Domain Table */}
      <div className="rounded-xl border border-[#1E3350] bg-[#08111F] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#172842] flex items-center justify-between font-mono text-[11px] text-[#8FA4C0]">
          <span>AUTHORIZED OEM & PUBLIC TECHNICAL DOMAINS</span>
          <span className="tabular-nums text-[#EAF3FF] font-semibold">
            {domains.filter((d) => d.enabled).length} / {domains.length} active
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-[11px] tabular-nums">
            <thead className="bg-[#050A14] text-[#8FA4C0] border-b border-[#172842]">
              <tr>
                <th className="px-3 py-2">Domain</th>
                <th className="px-3 py-2">Publisher / OEM Family</th>
                <th className="px-3 py-2">Path Prefixes</th>
                <th className="px-3 py-2">Rate Limit</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#15253E]">
              {domains.map((entry) => (
                <tr key={entry.domain} className="hover:bg-[#0C192D]">
                  <td className="px-3 py-2 font-semibold text-[#7EE2FF]">{entry.domain}</td>
                  <td className="px-3 py-2">
                    <div className="text-[#EAF3FF]">{entry.label}</div>
                    <div className="text-[10px] text-[#8FA4C0]">
                      {entry.manufacturer_family} · {entry.source_tier}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-[#9FB2CC]">
                    {entry.allowed_path_prefixes.join(', ')}
                  </td>
                  <td className="px-3 py-2 text-[#CFE0F5]">
                    {entry.requests_per_second} RPS · {entry.crawl_delay_sec ?? 2}s
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleEnabled(entry)}
                      className={`rounded border px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                        entry.enabled
                          ? 'border-[#20D889]/55 bg-[#09241A] text-[#86EFAC]'
                          : 'border-[#2A3F5F] bg-[#050A14] text-[#8FA4C0]'
                      }`}
                    >
                      {entry.enabled ? 'ENABLED' : 'PAUSED'}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      aria-label={`Remove ${entry.domain}`}
                      disabled={busy}
                      onClick={() => handleDelete(entry.domain)}
                      className="inline-flex items-center rounded border border-[#2A3F5F] bg-[#050A14] p-1 text-[#91A4BD] hover:text-[#FF4D62] hover:border-[#FF4D62]/60 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Register Authorized OEM Domain Form */}
      <form
        onSubmit={handleAddDomain}
        className="rounded-xl border border-[#1E3350] bg-[#08111F] p-4 space-y-3"
      >
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Globe className="h-4 w-4 text-[#19C8F5]" />
          <span>Register Authorized OEM Domain</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          <input
            type="text"
            required
            placeholder="Domain (e.g. serviceinfo.gm.com)"
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            className="rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 font-mono text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
          />
          <input
            type="text"
            required
            placeholder="Display Label (e.g. GM Service Information)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
          />
          <input
            type="text"
            required
            placeholder="Manufacturer Family (e.g. General Motors)"
            value={manufacturerFamily}
            onChange={(e) => setManufacturerFamily(e.target.value)}
            className="rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
          />
          <select
            aria-label="Domain Source Tier"
            value={sourceTier}
            onChange={(e) => setSourceTier(e.target.value as ScraperSourceTier)}
            className="rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none cursor-pointer"
          >
            <option value="oem_verified">OEM Verified</option>
            <option value="aftermarket_reference">Aftermarket Reference</option>
            <option value="generic_guidance">Generic Guidance</option>
          </select>
          <input
            type="text"
            placeholder="Allowed Path Prefixes (e.g. /, /library)"
            value={prefixes}
            onChange={(e) => setPrefixes(e.target.value)}
            className="rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 font-mono text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              step="0.1"
              min="0.1"
              max="5"
              aria-label="Requests Per Second"
              value={maxRps}
              onChange={(e) => setMaxRps(e.target.value)}
              placeholder="Max RPS"
              className="rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 font-mono text-xs tabular-nums text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
            />
            <input
              type="number"
              step="1"
              min="1"
              max="30"
              aria-label="Crawl Delay Seconds"
              value={crawlDelaySec}
              onChange={(e) => setCrawlDelaySec(e.target.value)}
              placeholder="Delay sec"
              className="rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 font-mono text-xs tabular-nums text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
            />
          </div>
          <input
            type="text"
            placeholder="Governance notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="sm:col-span-2 lg:col-span-3 rounded-lg border border-[#223857] bg-[#050A14] px-3 py-2 text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#20D889]/55 bg-[#09241A] px-3.5 py-2 font-mono text-xs font-semibold text-[#86EFAC] hover:bg-[#0D3225] disabled:opacity-50 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Authorized Domain</span>
        </button>
      </form>
    </div>
  );
};
