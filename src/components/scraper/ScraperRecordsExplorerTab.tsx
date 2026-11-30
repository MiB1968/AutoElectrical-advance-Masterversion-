/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Car,
  ClipboardList,
  Cpu,
  ExternalLink,
  Gauge,
  Search,
  Wrench,
} from 'lucide-react';
import {
  INFORMATION_CATEGORIES,
  SCRAPER_RECORD_TYPES,
  SCRAPER_RECORD_TYPE_LABELS,
  type AutomotiveScraperRecord,
  type InformationCategory,
  type ScraperRecordType,
} from '../../types/scraperPlugin';
import { getRecordInformationCategory } from '../../utils/scraper/informationClassifier';
import {
  formatMeasurementForDisplay,
  type UnitDisplaySystem,
} from '../../utils/scraper/unitNormalizer';
import {
  classifyRecordTrust,
  type TrustClassificationTier,
} from '../../utils/scraper/contentClassifier';

interface ScraperRecordsExplorerTabProps {
  records: AutomotiveScraperRecord[];
  loading: boolean;
  onSelectVehicleContext?: (make: string, model: string) => void;
}

const TYPE_ICONS: Record<ScraperRecordType, React.FC<{ className?: string }>> = {
  vehicle_identification: Car,
  ecu_pinout: Cpu,
  sensor_specification: Gauge,
  oscilloscope_waveform: Activity,
  component_specification: Wrench,
  dtc_record: AlertTriangle,
  diagnostic_procedure: ClipboardList,
};

const TRUST_TEXT_CLASSES: Record<TrustClassificationTier, string> = {
  'OEM Verified': 'text-[#4D9A78]',
  Unverified: 'text-[#D2A052]',
  'Low Rating': 'text-[#CF6464]',
};

const INFO_CATEGORY_CLASSES: Record<InformationCategory, string> = {
  OEM: 'text-[#4D9A78]',
  'Aftermarket information': 'text-[#D2A052]',
  Unverified: 'text-[#AEB9C4]',
};

export const ScraperRecordsExplorerTab: React.FC<ScraperRecordsExplorerTabProps> = ({
  records,
  loading,
  onSelectVehicleContext,
}) => {
  const [typeFilter, setTypeFilter] = useState<ScraperRecordType | 'all'>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [trustFilter, setTrustFilter] = useState<TrustClassificationTier | 'all'>('all');
  const [infoCategoryFilter, setInfoCategoryFilter] = useState<InformationCategory | 'all'>('all');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [unitMode, setUnitMode] = useState<UnitDisplaySystem>('dual');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const enriched = useMemo(
    () =>
      records.map((record) => ({
        record,
        classification: classifyRecordTrust(record),
        infoCategory: getRecordInformationCategory(record),
      })),
    [records]
  );

  const brands = useMemo(() => {
    const set = new Set<string>();
    for (const item of enriched) {
      set.add(item.classification.folderPath.brand);
    }
    return Array.from(set).sort();
  }, [enriched]);

  const infoCategoryCounts = useMemo(() => {
    const counts: Record<InformationCategory, number> = {
      OEM: 0,
      'Aftermarket information': 0,
      Unverified: 0,
    };
    let duplicates = 0;
    for (const item of enriched) {
      counts[item.infoCategory] += 1;
      if (item.record.data_quality?.is_duplicate) duplicates += 1;
    }
    return { ...counts, duplicates };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter(({ record, classification, infoCategory }) => {
      if (typeFilter !== 'all' && record.record_type !== typeFilter) return false;
      if (
        brandFilter !== 'all' &&
        classification.folderPath.brand.toLowerCase() !== brandFilter.toLowerCase()
      ) {
        return false;
      }
      if (trustFilter !== 'all' && classification.tier !== trustFilter) return false;
      if (infoCategoryFilter !== 'all' && infoCategory !== infoCategoryFilter) return false;
      if (duplicatesOnly && !record.data_quality?.is_duplicate) return false;
      if (q && !JSON.stringify(record).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [enriched, typeFilter, brandFilter, trustFilter, infoCategoryFilter, duplicatesOnly, query]);

  const activeEntry = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedId) {
      const match = filtered.find((item) => item.record.record_id === selectedId);
      if (match) return match;
    }
    return filtered[0];
  }, [filtered, selectedId]);

  const countsByType = useMemo(() => {
    const counts: Record<string, number> = { all: records.length };
    for (const t of SCRAPER_RECORD_TYPES) {
      counts[t] = records.filter((r) => r.record_type === t).length;
    }
    return counts;
  }, [records]);

  const fmt = (raw: string | null | undefined, specKey?: string) => {
    const pre =
      specKey && activeEntry?.record.technical_specifications.normalized_units
        ? activeEntry.record.technical_specifications.normalized_units[specKey]
        : null;
    return formatMeasurementForDisplay(raw, unitMode, pre);
  };

  return (
    <div className="space-y-4">
      {/* Search, Filters & Unit Display Toggle */}
      <div className="rounded-xl border border-[#384550] bg-[#18222C] p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="relative md:col-span-5">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8795A2]"
            />
            <input
              type="search"
              aria-label="Search extracted automotive technical records"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ECU part number, DTC code, pinout, sensor, CAN waveform..."
              className="w-full rounded-lg border border-[#384550] bg-[#111820] pl-9 pr-3 py-2 text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by OEM Brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="md:col-span-2 rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-2 text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
          >
            <option value="all">All Brands ({brands.length})</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Trust Classification"
            value={trustFilter}
            onChange={(e) => setTrustFilter(e.target.value as TrustClassificationTier | 'all')}
            className="md:col-span-2 rounded-lg border border-[#384550] bg-[#111820] px-2.5 py-2 text-xs text-[#F0F0ED] focus:border-[#B58A58] focus:outline-none cursor-pointer"
          >
            <option value="all">All Trust Tiers</option>
            <option value="OEM Verified">OEM Verified</option>
            <option value="Unverified">Unverified</option>
            <option value="Low Rating">Low Rating</option>
          </select>

          <div
            role="group"
            aria-label="Unit Normalization Display System"
            className="md:col-span-3 grid grid-cols-3 rounded-lg border border-[#384550] bg-[#111820] p-0.5 font-mono text-[11px]"
          >
            {(['dual', 'si', 'imperial'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`scraper-unit-${mode}`}
                aria-pressed={unitMode === mode}
                onClick={() => setUnitMode(mode)}
                className={`rounded-md py-1.5 font-semibold uppercase tracking-wide transition cursor-pointer ${
                  unitMode === mode
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70'
                    : 'text-[#8795A2] hover:text-[#F0F0ED]'
                }`}
              >
                {mode === 'dual' ? 'Dual' : mode === 'si' ? 'SI' : 'Imp'}
              </button>
            ))}
          </div>
        </div>

        {/* 7-Category Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#303D48]">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`px-2.5 py-1.5 rounded-md font-mono text-[11px] tabular-nums transition cursor-pointer ${
              typeFilter === 'all'
                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70 font-semibold'
                : 'text-[#8795A2] hover:text-[#F0F0ED] border border-transparent hover:border-[#384550]'
            }`}
          >
            All Categories ({countsByType.all ?? 0})
          </button>
          {SCRAPER_RECORD_TYPES.map((rt) => {
            const Icon = TYPE_ICONS[rt];
            const isSelected = typeFilter === rt;
            return (
              <button
                key={rt}
                type="button"
                onClick={() => setTypeFilter(rt)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-mono text-[11px] tabular-nums transition cursor-pointer ${
                  isSelected
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70 font-semibold'
                    : 'text-[#8795A2] hover:text-[#F0F0ED] border border-transparent hover:border-[#384550]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{SCRAPER_RECORD_TYPE_LABELS[rt]}</span>
                <span className="text-[#8795A2]">({countsByType[rt] ?? 0})</span>
              </button>
            );
          })}
        </div>

        {/* 3-Category Information Classification & Duplication Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#303D48] font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#8795A2] mr-1">Information Category:</span>
            <button
              type="button"
              onClick={() => setInfoCategoryFilter('all')}
              className={`px-2.5 py-1 rounded-md tabular-nums transition cursor-pointer ${
                infoCategoryFilter === 'all'
                  ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70 font-semibold'
                  : 'text-[#8795A2] hover:text-[#F0F0ED] border border-transparent hover:border-[#384550]'
              }`}
            >
              All ({records.length})
            </button>
            {INFORMATION_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                data-testid={`records-filter-cat-${cat.toLowerCase().replace(/\s+/g, '-')}`}
                onClick={() => setInfoCategoryFilter(cat)}
                className={`px-2.5 py-1 rounded-md tabular-nums transition cursor-pointer ${
                  infoCategoryFilter === cat
                    ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70 font-semibold'
                    : 'text-[#8795A2] hover:text-[#F0F0ED] border border-transparent hover:border-[#384550]'
                }`}
              >
                <span className={INFO_CATEGORY_CLASSES[cat]}>{cat}</span>{' '}
                <span className="text-[#8795A2]">({infoCategoryCounts[cat]})</span>
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-[#AEB9C4] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={duplicatesOnly}
              onChange={(e) => setDuplicatesOnly(e.target.checked)}
              className="accent-[#B58A58]"
            />
            <span className="tabular-nums">
              Duplicates Flagged Only ({infoCategoryCounts.duplicates})
            </span>
          </label>
        </div>
      </div>

      {/* Master-Detail Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left List */}
        <div className="lg:col-span-5 rounded-xl border border-[#384550] bg-[#18222C] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-[#303D48] flex items-center justify-between font-mono text-[11px] text-[#AEB9C4]">
            <span>EXTRACTED RECORDS</span>
            <span className="tabular-nums text-[#F0F0ED] font-semibold">
              {loading ? 'Syncing…' : `${filtered.length} shown`}
            </span>
          </div>

          <div className="divide-y divide-[#303D48] max-h-[560px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#AEB9C4]">
                No technical records match the active filters.
              </div>
            ) : (
              filtered.map(({ record, classification, infoCategory }) => {
                const Icon = TYPE_ICONS[record.record_type];
                const isSelected = activeEntry?.record.record_id === record.record_id;
                const headline = getRecordHeadline(record);
                return (
                  <button
                    key={record.record_id}
                    type="button"
                    onClick={() => setSelectedId(record.record_id)}
                    className={`w-full text-left px-3.5 py-3 transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#263440] border-l-2 border-l-[#B58A58]'
                        : 'hover:bg-[#202B35] border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#B58A58]">
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            {SCRAPER_RECORD_TYPE_LABELS[record.record_type]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs font-semibold text-[#F0F0ED] leading-snug">
                          {headline}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#8795A2]">
                        {classification.folderPath.yearModel}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-[10.5px] text-[#AEB9C4] truncate tabular-nums">
                      {classification.folderPath.brand} · {classification.folderPath.model} ·{' '}
                      <span className={INFO_CATEGORY_CLASSES[infoCategory]}>{infoCategory}</span> ·{' '}
                      {classification.score}%
                      {record.data_quality?.is_duplicate ? (
                        <span className="text-[#D2A052]"> · Duplicate flagged</span>
                      ) : null}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-7 rounded-xl border border-[#384550] bg-[#18222C] p-4 sm:p-5">
          {!activeEntry ? (
            <div className="h-full min-h-[260px] flex items-center justify-center text-xs text-[#AEB9C4]">
              Select a technical record to inspect normalized electrical parameters and provenance.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Record Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-[#303D48]">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] text-[#AEB9C4] tabular-nums">
                    {activeEntry.classification.folderPath.fullPath}
                  </p>
                  <h3 className="mt-1 text-base sm:text-lg font-bold text-[#F0F0ED] leading-tight">
                    {getRecordHeadline(activeEntry.record)}
                  </h3>
                  <p className="mt-1 font-mono text-[11px] tabular-nums">
                    <span className={INFO_CATEGORY_CLASSES[activeEntry.infoCategory]}>
                      {activeEntry.infoCategory}
                    </span>
                    <span className="text-[#384550]"> · </span>
                    <span className={TRUST_TEXT_CLASSES[activeEntry.classification.tier]}>
                      {activeEntry.classification.tier}
                    </span>
                    <span className="text-[#384550]"> · </span>
                    <span className="text-[#8795A2]">
                      Score {activeEntry.classification.score}%
                    </span>
                    <span className="text-[#384550]"> · </span>
                    <span className="text-[#8795A2]">
                      {activeEntry.record.source.source_name || activeEntry.record.source.source_tier}
                    </span>
                  </p>
                  {(activeEntry.record.data_quality?.duplication_note ||
                    activeEntry.record.data_quality?.is_duplicate) && (
                    <p className="mt-1.5 font-mono text-[11px] text-[#D2A052]">
                      {activeEntry.record.data_quality.is_duplicate
                        ? `Duplicate flagged · ${activeEntry.record.data_quality.duplication_note ?? 'information duplication'}${activeEntry.record.data_quality.duplicate_match_reason ? ` — ${activeEntry.record.data_quality.duplicate_match_reason}` : ''}`
                        : `Note: ${activeEntry.record.data_quality.duplication_note}`}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onSelectVehicleContext &&
                    activeEntry.record.vehicle.brand &&
                    activeEntry.record.vehicle.model && (
                      <button
                        type="button"
                        onClick={() =>
                          onSelectVehicleContext(
                            activeEntry.record.vehicle.brand ||
                              activeEntry.record.vehicle.manufacturer ||
                              'Toyota',
                            activeEntry.record.vehicle.model || 'Corolla'
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#B58A58]/70 bg-[#263440] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#F0F0ED] hover:bg-[#303D48] transition cursor-pointer"
                      >
                        <Car className="h-3.5 w-3.5 text-[#B58A58]" />
                        <span>Load Vehicle on Bench</span>
                      </button>
                    )}
                  {activeEntry.record.source.source_url && (
                    <a
                      href={activeEntry.record.source.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#384550] bg-[#111820] px-3 py-1.5 font-mono text-[11px] text-[#AEB9C4] hover:text-[#F0F0ED] hover:border-[#B58A58]/60 transition"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Source</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Vehicle & Component Metadata */}
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 font-mono text-xs">
                <SpecCell
                  label="Vehicle / Engine"
                  value={[
                    activeEntry.record.vehicle.brand || activeEntry.record.vehicle.manufacturer,
                    activeEntry.record.vehicle.model,
                    activeEntry.record.vehicle.engine_code,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Universal Platform'}
                />
                <SpecCell
                  label="ECU / Component"
                  value={
                    activeEntry.record.component.name ||
                    activeEntry.record.vehicle.ecu_model ||
                    '—'
                  }
                />
                <SpecCell
                  label="Part / Connector"
                  value={
                    activeEntry.record.component.part_number ||
                    activeEntry.record.vehicle.ecu_part_number ||
                    activeEntry.record.component.connector_id ||
                    '—'
                  }
                />
              </dl>

              {/* Normalized Electrical Specifications */}
              <div className="space-y-2">
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#B58A58]">
                  Normalized Electrical & Environmental Specifications
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono text-xs">
                  {activeEntry.record.technical_specifications.operating_voltage && (
                    <SpecCell
                      label="Operating Voltage"
                      value={fmt(
                        activeEntry.record.technical_specifications.operating_voltage,
                        'operating_voltage'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.reference_voltage && (
                    <SpecCell
                      label="Reference Voltage"
                      value={fmt(
                        activeEntry.record.technical_specifications.reference_voltage,
                        'reference_voltage'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.signal_voltage && (
                    <SpecCell
                      label="Signal Voltage"
                      value={fmt(
                        activeEntry.record.technical_specifications.signal_voltage,
                        'signal_voltage'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.resistance && (
                    <SpecCell
                      label="Resistance"
                      value={fmt(
                        activeEntry.record.technical_specifications.resistance,
                        'resistance'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.frequency && (
                    <SpecCell
                      label="Frequency"
                      value={fmt(
                        activeEntry.record.technical_specifications.frequency,
                        'frequency'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.duty_cycle && (
                    <SpecCell
                      label="Duty Cycle"
                      value={activeEntry.record.technical_specifications.duty_cycle}
                    />
                  )}
                  {activeEntry.record.technical_specifications.injector_resistance && (
                    <SpecCell
                      label="Injector Coil Resistance"
                      value={fmt(
                        activeEntry.record.technical_specifications.injector_resistance,
                        'injector_resistance'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.current_consumption && (
                    <SpecCell
                      label="Current Draw"
                      value={fmt(
                        activeEntry.record.technical_specifications.current_consumption,
                        'current_consumption'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.ground_voltage_drop_limit && (
                    <SpecCell
                      label="Max Ground Drop"
                      value={fmt(
                        activeEntry.record.technical_specifications.ground_voltage_drop_limit,
                        'ground_voltage_drop_limit'
                      )}
                    />
                  )}
                  {activeEntry.record.technical_specifications.diagnostic_protocol && (
                    <SpecCell
                      label="Diagnostic Protocol"
                      value={activeEntry.record.technical_specifications.diagnostic_protocol}
                    />
                  )}
                  {activeEntry.record.technical_specifications.measurement_conditions && (
                    <div className="sm:col-span-2">
                      <SpecCell
                        label="Measurement Conditions"
                        value={fmt(
                          activeEntry.record.technical_specifications.measurement_conditions,
                          'measurement_conditions'
                        )}
                      />
                    </div>
                  )}
                </dl>
              </div>

              {/* ECU Pinout Matrix */}
              {activeEntry.record.pin_configuration.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#B58A58]">
                    Pinout Matrix ({activeEntry.record.pin_configuration.length} terminals)
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-[#384550]">
                    <table className="w-full text-left font-mono text-[11px] tabular-nums">
                      <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                        <tr>
                          <th className="px-2.5 py-2">Pin</th>
                          <th className="px-2.5 py-2">Terminal</th>
                          <th className="px-2.5 py-2">Function</th>
                          <th className="px-2.5 py-2">Expected Voltage</th>
                          <th className="px-2.5 py-2">Wire</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#303D48] text-[#F0F0ED]">
                        {activeEntry.record.pin_configuration.map((pin, idx) => (
                          <tr
                            key={`${pin.pin_number || pin.pin || idx}-${pin.function}`}
                            className="hover:bg-[#202B35]"
                          >
                            <td className="px-2.5 py-2 font-semibold text-[#B58A58]">
                              {[pin.connector_id, pin.pin_number || pin.pin]
                                .filter(Boolean)
                                .join('-') || String(idx + 1)}
                            </td>
                            <td className="px-2.5 py-2 text-[#AEB9C4]">
                              {pin.terminal_id || pin.terminal || '—'}
                            </td>
                            <td className="px-2.5 py-2">{pin.function}</td>
                            <td className="px-2.5 py-2">
                              {fmt(
                                pin.expected_voltage ||
                                  pin.expected_voltage_koeo ||
                                  pin.expected_voltage_idle
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-[#AEB9C4]">
                              {pin.wire_color || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Expected Measurements Table */}
              {activeEntry.record.expected_measurements.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#4D9A78]">
                    Expected Test Measurements
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-[#384550]">
                    <table className="w-full text-left font-mono text-[11px] tabular-nums">
                      <thead className="bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                        <tr>
                          <th className="px-2.5 py-2">Condition</th>
                          <th className="px-2.5 py-2">Parameter</th>
                          <th className="px-2.5 py-2">Expected Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#303D48] text-[#F0F0ED]">
                        {activeEntry.record.expected_measurements.map((m, idx) => (
                          <tr key={`${m.parameter}-${idx}`} className="hover:bg-[#202B35]">
                            <td className="px-2.5 py-2 text-[#AEB9C4]">{fmt(m.condition)}</td>
                            <td className="px-2.5 py-2">{m.parameter}</td>
                            <td className="px-2.5 py-2 font-semibold text-[#4D9A78]">
                              {fmt(
                                m.unit && !m.expected_value.includes(m.unit)
                                  ? `${m.expected_value} ${m.unit}`
                                  : m.expected_value
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Waveform Profile */}
              {activeEntry.record.waveform_profile && (
                <div className="rounded-lg border border-[#384550] bg-[#111820] p-3 space-y-2.5 text-xs">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#B58A58]">
                    Oscilloscope Waveform Profile ·{' '}
                    {activeEntry.record.waveform_profile.signal_type}
                  </div>
                  <p className="font-mono text-[11px] text-[#AEB9C4] tabular-nums">
                    Amplitude:{' '}
                    {fmt(activeEntry.record.waveform_profile.expected_amplitude)} · Timebase:{' '}
                    {fmt(activeEntry.record.waveform_profile.time_base)} · Voltage Scale:{' '}
                    {fmt(activeEntry.record.waveform_profile.voltage_scale)} · Freq:{' '}
                    {fmt(activeEntry.record.waveform_profile.frequency)}
                  </p>
                  <p className="text-[#F0F0ED] leading-relaxed">
                    {activeEntry.record.waveform_profile.normal_waveform_description}
                  </p>
                  {activeEntry.record.waveform_profile.abnormal_waveform_characteristics.length >
                    0 && (
                    <ul className="list-disc pl-4 space-y-1 text-[#D2A052]">
                      {activeEntry.record.waveform_profile.abnormal_waveform_characteristics.map(
                        (item) => (
                          <li key={item}>{item}</li>
                        )
                      )}
                    </ul>
                  )}
                </div>
              )}

              {/* DTC Details */}
              {activeEntry.record.dtc_details && (
                <div className="rounded-lg border border-[#384550] bg-[#111820] p-3 space-y-2 text-xs">
                  <div className="font-mono text-[11px] font-bold text-[#D2A052]">
                    {activeEntry.record.dtc_details.obd2_code} ·{' '}
                    {activeEntry.record.dtc_details.description}
                  </div>
                  {activeEntry.record.dtc_details.possible_causes.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 text-[#AEB9C4]">
                      {activeEntry.record.dtc_details.possible_causes.map((cause) => (
                        <li key={cause}>{cause}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Diagnostic Procedure Steps */}
              {activeEntry.record.diagnostic_procedure.length > 0 && (
                <div className="rounded-lg border border-[#384550] bg-[#111820] p-3 space-y-1.5 text-xs">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#4D9A78]">
                    Step-by-Step Diagnostic Procedure
                  </div>
                  <ol className="list-decimal pl-4 space-y-1 text-[#AEB9C4]">
                    {activeEntry.record.diagnostic_procedure.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function SpecCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[#384550] bg-[#111820] px-3 py-2">
      <dt className="text-[10px] uppercase tracking-wider text-[#8795A2]">{label}</dt>
      <dd className="mt-0.5 text-xs text-[#F0F0ED] font-medium tabular-nums break-words">
        {value}
      </dd>
    </div>
  );
}

function getRecordHeadline(record: AutomotiveScraperRecord): string {
  if (record.dtc_details?.obd2_code) {
    return `${record.dtc_details.obd2_code} — ${record.dtc_details.description}`;
  }
  if (record.component.name && record.vehicle.model) {
    return `${record.vehicle.brand || record.vehicle.manufacturer || ''} ${record.vehicle.model} — ${record.component.name}`.trim();
  }
  return (
    record.component.name ||
    record.source.document_title ||
    `${record.vehicle.brand || 'Universal'} ${record.record_type}`
  );
}
