/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, BarChart3, PieChart as PieChartIcon, RefreshCw } from 'lucide-react';
import type {
  AutomotiveScraperRecord,
  DuplicateSimilarityFlag,
  QuarantineItem,
  ScraperAnalyticsSummary,
} from '../../types/scraperPlugin';
import { computeScraperAnalytics } from '../../utils/scraper/contentSimilarity';

interface ScraperAnalyticsTabProps {
  analytics: ScraperAnalyticsSummary | null;
  records: AutomotiveScraperRecord[];
  quarantine: QuarantineItem[];
  duplicateFlags: DuplicateSimilarityFlag[];
  savedHistoryRuns: number;
  scanningDuplicates: boolean;
  onOpenDuplicateDrawer: () => void;
  onTriggerDuplicateScan: () => Promise<void>;
}

const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: '#18222C',
  border: '1px solid #384550',
  borderRadius: '8px',
  color: '#F0F0ED',
  fontSize: '12px',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
};

export const ScraperAnalyticsTab: React.FC<ScraperAnalyticsTabProps> = ({
  analytics,
  records,
  quarantine,
  duplicateFlags,
  savedHistoryRuns,
  scanningDuplicates,
  onOpenDuplicateDrawer,
  onTriggerDuplicateScan,
}) => {
  const [barMode, setBarMode] = useState<'totals' | 'by_category'>('by_category');

  const data = useMemo<ScraperAnalyticsSummary>(() => {
    if (analytics && analytics.total_records === records.length) {
      return analytics;
    }
    return computeScraperAnalytics({
      records,
      quarantine,
      duplicateFlags,
      savedHistoryRuns,
    });
  }, [analytics, records, quarantine, duplicateFlags, savedHistoryRuns]);

  const totalSourceSample = data.verified_sources_count + data.unverified_sources_count;
  const oemVsAftermarketTotal = data.oem_count + data.aftermarket_count;
  const oemSharePct =
    oemVsAftermarketTotal > 0 ? Math.round((data.oem_count / oemVsAftermarketTotal) * 100) : 0;

  return (
    <div data-testid="scraper-analytics-tab" className="space-y-4">
      {/* Top 4 KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4">
          <div className="font-mono text-[11px] text-[#AEB9C4]">Scraped Database Records</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F0F0ED]">
            {data.total_records}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#8795A2] tabular-nums">
            OEM {data.oem_count} · Aftermarket {data.aftermarket_count} · Unverified {data.unverified_count}
          </div>
        </div>

        <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4">
          <div className="font-mono text-[11px] text-[#AEB9C4]">OEM vs. Aftermarket Split</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#4D9A78]">
            {oemSharePct}% OEM
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#8795A2] tabular-nums">
            {data.oem_count} OEM records vs. {data.aftermarket_count} Aftermarket records
          </div>
        </div>

        <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4">
          <div className="font-mono text-[11px] text-[#AEB9C4]">Verified Source Integrity</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#6D9FC4]">
            {data.verified_percentage}%
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#8795A2] tabular-nums">
            {data.verified_sources_count} Verified · {data.unverified_sources_count} Unverified sources
          </div>
        </div>

        <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4 flex flex-col justify-between">
          <div>
            <div className="font-mono text-[11px] text-[#AEB9C4]">Similarity Duplicates (&gt;= 75%)</div>
            <div
              className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                data.open_duplicate_flags > 0 ? 'text-[#D2A052]' : 'text-[#4D9A78]'
              }`}
            >
              {data.open_duplicate_flags} Open
            </div>
          </div>
          <div className="mt-2 flex items-center gap-2">
            {data.open_duplicate_flags > 0 ? (
              <button
                type="button"
                onClick={onOpenDuplicateDrawer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D2A052]/60 bg-[#2A2318] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#E8C98C] hover:bg-[#362C1D] cursor-pointer"
              >
                <AlertTriangle className="h-3 w-3" />
                <span>Identify Duplicates</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={scanningDuplicates}
                onClick={() => void onTriggerDuplicateScan()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#202B35] px-2.5 py-1 font-mono text-[11px] text-[#F0F0ED] hover:border-[#B58A58]/60 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${scanningDuplicates ? 'animate-spin text-[#B58A58]' : ''}`} />
                <span>{scanningDuplicates ? 'Scanning...' : 'Scan DB Now'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recharts 2-Column Visualization Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Bar Chart: OEM vs. Aftermarket Records Scraped */}
        <section
          data-testid="analytics-bar-chart-card"
          className="rounded-xl border border-[#384550] bg-[#18222C] p-4 flex flex-col"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 mb-3 border-b border-[#384550]">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-[#F0F0ED]">
                <BarChart3 className="h-4 w-4 text-[#4D9A78] shrink-0" />
                <h3>OEM vs. Aftermarket Records Scraped</h3>
              </div>
              <p className="text-xs text-[#AEB9C4] mt-0.5">
                Comparison of authoritative OEM records against Tier-1 aftermarket technical references.
              </p>
            </div>

            <div className="inline-flex items-center rounded-lg border border-[#384550] bg-[#111820] p-0.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => setBarMode('by_category')}
                className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                  barMode === 'by_category'
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70 font-semibold'
                    : 'text-[#AEB9C4] hover:text-white'
                }`}
              >
                By Category
              </button>
              <button
                type="button"
                onClick={() => setBarMode('totals')}
                className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                  barMode === 'totals'
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70 font-semibold'
                    : 'text-[#AEB9C4] hover:text-white'
                }`}
              >
                Totals
              </button>
            </div>
          </div>

          <div className="w-full h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              {barMode === 'by_category' ? (
                <BarChart
                  data={data.oem_vs_aftermarket_by_category}
                  margin={{ top: 10, right: 12, left: -12, bottom: 24 }}
                >
                  <CartesianGrid stroke="#384550" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#AEB9C4', fontSize: 11 }}
                    axisLine={{ stroke: '#384550' }}
                    tickLine={false}
                    interval={0}
                    angle={-18}
                    textAnchor="end"
                    height={48}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#AEB9C4', fontSize: 11 }}
                    axisLine={{ stroke: '#384550' }}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP_STYLE}
                    cursor={{ fill: 'rgba(181, 138, 88, 0.08)' }}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: '12px', paddingTop: '6px', color: '#F0F0ED' }}
                  />
                  <Bar
                    dataKey="oem"
                    name="OEM Records"
                    fill="#4D9A78"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="aftermarket"
                    name="Aftermarket Records"
                    fill="#D2A052"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              ) : (
                <BarChart
                  data={data.oem_vs_aftermarket_totals}
                  margin={{ top: 16, right: 20, left: -8, bottom: 8 }}
                >
                  <CartesianGrid stroke="#384550" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#F0F0ED', fontSize: 12, fontWeight: 600 }}
                    axisLine={{ stroke: '#384550' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#AEB9C4', fontSize: 11 }}
                    axisLine={{ stroke: '#384550' }}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP_STYLE}
                    cursor={{ fill: 'rgba(181, 138, 88, 0.08)' }}
                  />
                  <Bar dataKey="count" name="Records Scraped" radius={[6, 6, 0, 0]} maxBarSize={76}>
                    {data.oem_vs_aftermarket_totals.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </section>

        {/* Pie Chart: Distribution of Verified vs. Unverified Sources */}
        <section
          data-testid="analytics-pie-chart-card"
          className="rounded-xl border border-[#384550] bg-[#18222C] p-4 flex flex-col"
        >
          <div className="pb-3 mb-3 border-b border-[#384550]">
            <div className="flex items-center gap-2 text-sm font-bold text-[#F0F0ED]">
              <PieChartIcon className="h-4 w-4 text-[#6D9FC4] shrink-0" />
              <h3>Verified vs. Unverified Sources Distribution</h3>
            </div>
            <p className="text-xs text-[#AEB9C4] mt-0.5">
              Share of database sources verified against OEM/reference criteria versus unverified or pending quarantine entries.
            </p>
          </div>

          <div className="w-full h-[240px] relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.verified_vs_unverified_sources}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={94}
                  paddingAngle={3}
                  stroke="#111820"
                  strokeWidth={2}
                >
                  {data.verified_vs_unverified_sources.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={CHART_TOOLTIP_STYLE}
                  formatter={(value: unknown, name: unknown) => [
                    `${String(value)} sources`,
                    String(name),
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>

            {/* Center Donut Metric Readout */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-2xl font-bold tabular-nums text-[#F0F0ED]">
                {totalSourceSample}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#AEB9C4]">
                Total Sources
              </span>
            </div>
          </div>

          {/* Explicit Numeric Breakdown Legend (Zero Color-Only Dependence) */}
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            {data.verified_vs_unverified_sources.map((slice) => (
              <div
                key={slice.name}
                className="flex items-center justify-between rounded-lg border border-[#384550] bg-[#202B35] px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: slice.fill }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-[#F0F0ED] truncate">
                    {slice.name} Sources
                  </span>
                </div>
                <div className="font-mono text-xs tabular-nums text-right shrink-0">
                  <strong className="text-[#F0F0ED]">{slice.value}</strong>
                  <span className="ml-1.5 text-[#AEB9C4]">({slice.percentage}%)</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Category Distribution Breakdown Table */}
      <section className="rounded-xl border border-[#384550] bg-[#18222C] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#384550] flex items-center justify-between gap-2">
          <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[#AEB9C4]">
            Technical Category Breakdown (OEM · Aftermarket · Unverified)
          </h3>
          <span className="font-mono text-[11px] text-[#8795A2] tabular-nums">
            {data.saved_history_runs} saved history runs
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#384550] bg-[#111820] font-mono text-[11px] text-[#8795A2]">
                <th className="py-2.5 px-4 font-semibold">Technical Category</th>
                <th className="py-2.5 px-4 font-semibold text-right">OEM</th>
                <th className="py-2.5 px-4 font-semibold text-right">Aftermarket</th>
                <th className="py-2.5 px-4 font-semibold text-right">Unverified</th>
                <th className="py-2.5 px-4 font-semibold text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#384550]/65 font-mono tabular-nums">
              {data.oem_vs_aftermarket_by_category.map((row) => (
                <tr key={row.record_type} className="hover:bg-[#202B35]">
                  <td className="py-2 px-4 font-sans font-medium text-[#F0F0ED]">{row.label}</td>
                  <td className="py-2 px-4 text-right text-[#4D9A78] font-semibold">{row.oem}</td>
                  <td className="py-2 px-4 text-right text-[#D2A052] font-semibold">
                    {row.aftermarket}
                  </td>
                  <td className="py-2 px-4 text-right text-[#B8C1CA]">{row.unverified}</td>
                  <td className="py-2 px-4 text-right text-[#F0F0ED] font-bold">{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
