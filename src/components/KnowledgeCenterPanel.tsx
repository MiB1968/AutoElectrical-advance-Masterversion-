/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState, useMemo } from 'react';
import {
  Search,
  BookOpen,
  ExternalLink,
  ShieldCheck,
  Filter,
  Car,
  Layers,
  Database,
  Download,
  Upload,
  Clock,
  Globe,
  History,
} from 'lucide-react';
import {
  loadAutomotiveKnowledgeCatalog,
  searchAutomotiveKnowledge,
  exportCatalogToJson,
  importCatalogFromJson,
  importOemManufacturersFromCsv,
} from '../services/automotiveKnowledgeService';
import { SYSTEM_CATEGORIES } from '../data/automotiveKnowledgeSeed';
import { SystemCategoryId } from '../types/automotiveKnowledge';
import { playCockpitTabDetent, playRotaryEncoderTick } from '../utils/audioFeedback';
import { resolveLatestOemKnowledgeTimestamp } from '../utils/oemCountingMonitor';
import { fetchPaginatedScraperHistory } from '../services/scraperPluginClient';
import { INITIAL_SCRAPER_HISTORY_RUNS } from '../data/scraperPluginSeed';
import { OemCountingMonitor } from './OemCountingMonitor';
import { EcuScraperPluginStudio } from './scraper/EcuScraperPluginStudio';
import { ScraperHistoryModal } from './scraper/ScraperHistoryModal';

export type KnowledgeCenterView = 'DIRECTORY' | 'SCRAPER_PLUGINS';

interface KnowledgeCenterPanelProps {
  onSelectVehicleContext?: (make: string, model: string) => void;
  initialView?: KnowledgeCenterView;
  viewNonce?: number;
}

export const KnowledgeCenterPanel: React.FC<KnowledgeCenterPanelProps> = ({
  onSelectVehicleContext,
  initialView = 'DIRECTORY',
  viewNonce = 0,
}) => {
  const [activeView, setActiveView] = useState<KnowledgeCenterView>(initialView);
  const [catalog, setCatalog] = useState(() => loadAutomotiveKnowledgeCatalog());
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyCount, setHistoryCount] = useState<number>(INITIAL_SCRAPER_HISTORY_RUNS.length);
  const [scraperSyncNonce, setScraperSyncNonce] = useState(0);
  const [openDuplicateDrawerNonce, setOpenDuplicateDrawerNonce] = useState(0);

  useEffect(() => {
    setActiveView(initialView);
  }, [initialView, viewNonce]);

  const refreshHistoryCount = async () => {
    try {
      const res = await fetchPaginatedScraperHistory({ page: 1, pageSize: 1 });
      setHistoryCount(res.total_items);
    } catch {
      // Keep current count gracefully
    }
  };

  useEffect(() => {
    void refreshHistoryCount();
  }, [scraperSyncNonce]);
  const lastUpdatedMeta = useMemo(
    () => resolveLatestOemKnowledgeTimestamp({ catalogGeneratedAt: catalog.generatedAt }),
    [catalog.generatedAt]
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMake, setSelectedMake] = useState<string>('all');
  const [selectedModel, setSelectedModel] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [importExportStatus, setImportExportStatus] = useState<string | null>(null);

  const sortedManufacturers = useMemo(
    () => [...catalog.manufacturers].sort((a, b) => a.make.localeCompare(b.make)),
    [catalog.manufacturers]
  );

  const selectedManufacturerRecord = useMemo(() => {
    if (selectedMake === 'all') return null;
    return (
      catalog.manufacturers.find(
        (m) => m.slug.toLowerCase() === selectedMake.toLowerCase()
      ) ?? null
    );
  }, [catalog.manufacturers, selectedMake]);

  const availableModels = useMemo(() => {
    if (selectedMake === 'all') {
      return catalog.vehicles.map((v) => v.model);
    }
    return catalog.vehicles
      .filter((v) => v.makeSlug.toLowerCase() === selectedMake.toLowerCase())
      .map((v) => v.model);
  }, [catalog, selectedMake]);

  const searchResults = useMemo(() => {
    return searchAutomotiveKnowledge({
      query: searchQuery,
      make: selectedMake,
      model: selectedModel,
      systemCategoryId: selectedCategory as SystemCategoryId | 'all',
      verifiedOnly,
    });
  }, [catalog, searchQuery, selectedMake, selectedModel, selectedCategory, verifiedOnly]);

  const handleExport = () => {
    const jsonStr = exportCatalogToJson();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `automotive_knowledge_index_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setImportExportStatus('Catalog exported successfully.');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isCsv = file.name.toLowerCase().endsWith('.csv');
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        if (isCsv) {
          const res = importOemManufacturersFromCsv(content);
          if (res.success) {
            setCatalog(loadAutomotiveKnowledgeCatalog());
            setImportExportStatus(
              `Imported ${res.addedCount} new OEM manufacturers (${res.duplicateCount} duplicates skipped, ${res.totalManufacturers} unique makes saved).`
            );
          } else {
            setImportExportStatus(`CSV import failed: ${res.error}`);
          }
        } else {
          const res = importCatalogFromJson(content);
          if (res.success) {
            setCatalog(loadAutomotiveKnowledgeCatalog());
            setImportExportStatus(
              `Catalog merged cleanly: ${res.count} repair references (${res.duplicatesSkipped ?? 0} duplicates skipped).`
            );
          } else {
            setImportExportStatus(`Import failed: ${res.error}`);
          }
        }
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#111820] text-[#F0F0ED] overflow-y-auto p-3.5 sm:p-5 lg:p-6">
      {/* Compact Header Banner + Studio Switcher */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-4 mb-4 border-b border-[#384550]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[#B58A58] text-[11px] font-mono uppercase tracking-widest mb-0.5">
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span>Automotive Knowledge Index &amp; ECU Scraper Master Plugins</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#F0F0ED]">
            OEM Metadata &amp; Service Knowledge Center
          </h1>
          <p className="text-xs sm:text-sm text-[#AEB9C4] mt-0.5 max-w-2xl">
            {activeView === 'SCRAPER_PLUGINS'
              ? '7-category automotive extractor, bulk CSV URL queue, OEM allowlist governance, anti-placeholder quarantine, and hierarchical ZIP export.'
              : `Search indexed service manuals, Dual-OEM fuse/relay layouts, and ${catalog.manufacturers.length} deduplicated OEM manufacturer directories with verified provenance.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            role="tablist"
            aria-label="Knowledge Center Studio Mode"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#384550] bg-[#18222C] p-1"
          >
            <button
              type="button"
              role="tab"
              data-testid="knowledge-view-directory"
              aria-selected={activeView === 'DIRECTORY'}
              onClick={() => {
                playCockpitTabDetent();
                setActiveView('DIRECTORY');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition cursor-pointer ${
                activeView === 'DIRECTORY'
                  ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/75'
                  : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 text-[#B8C1CA]" />
              <span>OEM Directory</span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="knowledge-view-scraper-plugins"
              aria-selected={activeView === 'SCRAPER_PLUGINS'}
              onClick={() => {
                playCockpitTabDetent();
                setActiveView('SCRAPER_PLUGINS');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition cursor-pointer ${
                activeView === 'SCRAPER_PLUGINS'
                  ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/75'
                  : 'text-[#AEB9C4] hover:text-[#F0F0ED] border border-transparent'
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-[#4D9A78]" />
              <span>ECU Scraper Master Plugins</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="knowledge-open-scraper-history"
            onClick={() => {
              playCockpitTabDetent();
              setHistoryModalOpen(true);
            }}
            className="flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 font-mono text-xs font-semibold rounded-lg bg-[#202B35] border border-[#384550] text-[#F0F0ED] hover:border-[#B58A58]/70 hover:bg-[#263440] transition cursor-pointer whitespace-nowrap"
          >
            <History className="h-3.5 w-3.5 text-[#B58A58]" />
            <span>Scraper History</span>
            <span className="tabular-nums text-[11px] text-[#AEB9C4]">({historyCount})</span>
          </button>

          {activeView === 'DIRECTORY' && (
            <>
              <button
                type="button"
                onClick={() => {
                  playCockpitTabDetent();
                  handleExport();
                }}
                className="flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#202B35] border border-[#384550] text-[#B8C1CA] hover:text-[#F0F0ED] hover:border-[#B58A58]/70 hover:bg-[#263440] transition cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-[#B8C1CA]" />
                <span>Export JSON</span>
              </button>

              <label className="flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#202B35] border border-[#384550] text-[#4D9A78] hover:border-[#4D9A78]/70 hover:bg-[#263440] transition cursor-pointer whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" />
                <span>Import JSON / CSV</span>
                <input type="file" accept=".json,.csv" onChange={handleImportFile} className="hidden" />
              </label>
            </>
          )}
        </div>
      </div>

      {activeView === 'SCRAPER_PLUGINS' ? (
        <EcuScraperPluginStudio
          onSelectVehicleContext={onSelectVehicleContext}
          externalRefreshNonce={scraperSyncNonce}
          openDuplicateDrawerNonce={openDuplicateDrawerNonce}
          onHistoryCountChange={setHistoryCount}
        />
      ) : (
        <>
          {importExportStatus && (
            <div className="my-4 p-3 rounded-lg bg-[#18222C] border border-[#6D9FC4]/40 text-xs text-[#6D9FC4] font-mono">
              {importExportStatus}
            </div>
          )}

      {/* Live OEM Information Counting Monitor & Dual-OEM Correlation Table */}
      <OemCountingMonitor
        catalog={catalog}
        selectedMake={selectedMake}
        selectedModel={selectedModel}
        searchQuery={searchQuery}
        onSelectBrandFilter={(makeSlug) => {
          setSelectedMake(makeSlug);
          setSelectedModel('all');
        }}
        onSelectVehicleRow={(row) => {
          const isSame =
            selectedMake.toLowerCase() === row.makeSlug &&
            selectedModel.toLowerCase() === row.model.toLowerCase();
          if (isSame) {
            setSelectedMake('all');
            setSelectedModel('all');
          } else {
            setSelectedMake(row.makeSlug);
            setSelectedModel(row.model);
          }
        }}
        onLaunchBenchContext={onSelectVehicleContext}
      />

      {/* Search & Filter Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 my-6">
        {/* Search Bar */}
        <div className="sm:col-span-2 relative">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#8795A2]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search vehicle, engine, DTC, component, or topic..."
            className="w-full h-10 pl-10 pr-4 bg-[#18222C] border border-[#384550] rounded-lg text-sm text-[#F0F0ED] placeholder-[#8795A2] focus:outline-none focus:border-[#B58A58]"
          />
        </div>

        {/* Make Filter */}
        <div className="relative">
          <select
            aria-label="Filter by manufacturer"
            data-testid="knowledge-make-select"
            value={selectedMake}
            onChange={(e) => {
              setSelectedMake(e.target.value);
              setSelectedModel('all');
            }}
            className="w-full h-10 px-3 bg-[#18222C] border border-[#384550] rounded-lg text-sm text-[#F0F0ED] focus:outline-none focus:border-[#B58A58]"
          >
            <option value="all">
              All Manufacturers ({sortedManufacturers.length})
            </option>
            {sortedManufacturers.map((m) => (
              <option key={m.id} value={m.slug}>
                {m.make}
              </option>
            ))}
          </select>
        </div>

        {/* Model Filter */}
        <div className="relative">
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="w-full h-10 px-3 bg-[#18222C] border border-[#384550] rounded-lg text-sm text-[#F0F0ED] focus:outline-none focus:border-[#B58A58]"
          >
            <option value="all">All Models</option>
            {Array.from(new Set(availableModels)).map((modelName) => (
              <option key={modelName} value={modelName}>
                {modelName}
              </option>
            ))}
          </select>
        </div>

        {/* System Category Filter */}
        <div className="relative">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full h-10 px-3 bg-[#18222C] border border-[#384550] rounded-lg text-sm text-[#F0F0ED] focus:outline-none focus:border-[#B58A58]"
          >
            <option value="all">All System Categories</option>
            {SYSTEM_CATEGORIES.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Category Filter Tabs & Verified Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 mb-6 min-w-0">
        <div className="flex min-w-0 max-w-full items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => {
              playRotaryEncoderTick();
              setSelectedCategory('all');
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-[#263440] border border-[#B58A58] text-[#F0F0ED] font-bold'
                : 'bg-[#18222C] border border-[#384550] text-[#AEB9C4] hover:text-[#F0F0ED]'
            }`}
          >
            All Systems
          </button>
          {SYSTEM_CATEGORIES.slice(0, 6).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                playRotaryEncoderTick();
                setSelectedCategory(cat.id);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === cat.id
                  ? 'bg-[#263440] border border-[#B58A58] text-[#F0F0ED] font-bold'
                  : 'bg-[#18222C] border border-[#384550] text-[#AEB9C4] hover:text-[#F0F0ED]'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={verifiedOnly}
            onChange={(e) => setVerifiedOnly(e.target.checked)}
            className="rounded bg-[#18222C] border-[#384550] accent-[#B58A58] focus:ring-0 h-4 w-4"
          />
          <span className="text-xs font-medium text-[#AEB9C4]">Verified OEM Sources Only</span>
        </label>
      </div>

      {/* Results Count & Statistics */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#AEB9C4] mb-4">
        <span>Showing {searchResults.length} indexed repair references</span>
        <span>
          Catalog Version: {catalog.schemaVersion} ({catalog.statistics.manufacturerCount} OEM makes · {catalog.statistics.referenceCount} records)
        </span>
      </div>

      {/* Reference Results Grid */}
      {searchResults.length === 0 ? (
        selectedManufacturerRecord && selectedManufacturerRecord.catalogUrl ? (
          <div
            data-testid="oem-directory-manufacturer-card"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-xl border border-[#384550] bg-[#18222C] mb-8"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#202B35] text-[#B58A58] border border-[#B58A58]/40">
                  OEM Directory Indexed
                </span>
                <span className="text-xs font-mono text-[#AEB9C4]">
                  ID: {selectedManufacturerRecord.id}
                </span>
              </div>
              <h3 className="text-lg font-bold text-[#F0F0ED]">
                {selectedManufacturerRecord.make} — StartMyCar OEM Model Directory
              </h3>
              <p className="text-xs text-[#AEB9C4] max-w-2xl leading-relaxed">
                Saved in the local OEM knowledge database without duplication. Deep fuse-box cavity maps are not fabricated until individual model diagrams are ingested.
              </p>
            </div>
            <a
              href={selectedManufacturerRecord.catalogUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#202B35] border border-[#B58A58]/60 text-[#F0F0ED] hover:bg-[#263440] transition whitespace-nowrap shrink-0"
            >
              <span>Open OEM Model Index</span>
              <ExternalLink className="h-3.5 w-3.5 text-[#B58A58]" />
            </a>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 px-4 rounded-xl border border-[#384550] bg-[#18222C] text-center my-auto">
            <Database className="h-12 w-12 text-[#8795A2] mb-3 opacity-60" />
            <p className="text-base font-semibold text-[#F0F0ED]">Reference not available in the current database.</p>
            <p className="text-xs text-[#AEB9C4] mt-1 max-w-md">
              Try adjusting your search filters or select a different manufacturer/model from the catalog.
            </p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-12">
          {searchResults.map((scored) => {
            const { reference } = scored;
            return (
              <div
                key={reference.id}
                className="flex flex-col justify-between p-5 rounded-xl border border-[#384550] bg-[#202B35] hover:border-[#B58A58]/70 transition"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#18222C] text-[#B8C1CA] border border-[#384550]">
                      {reference.make} {reference.model}
                    </span>
                    <span className="text-xs font-mono text-[#AEB9C4]">{reference.years}</span>
                  </div>

                  <h3 className="text-base font-bold text-[#F0F0ED] mb-2 leading-snug">
                    {reference.title}
                  </h3>

                  <p className="text-xs text-[#AEB9C4] line-clamp-3 mb-4 leading-relaxed">
                    {reference.summary}
                  </p>
                </div>

                <div>
                  <div className="flex items-center gap-2 text-[11px] text-[#AEB9C4] mb-4 pt-3 border-t border-[#384550] font-mono">
                    <span>Source: {reference.source.sourceName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{reference.source.pageCount ? `${reference.source.pageCount} pages` : 'Metadata'}</span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {onSelectVehicleContext && (
                      <button
                        type="button"
                        onClick={() => onSelectVehicleContext(reference.make, reference.model)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#263440] border border-[#B58A58]/60 text-[#F0F0ED] hover:border-[#B58A58] transition cursor-pointer"
                      >
                        <Car className="h-3.5 w-3.5 text-[#B58A58]" />
                        <span>Select Vehicle</span>
                      </button>
                    )}

                    {reference.source.originalUrl && (
                      <a
                        href={reference.source.originalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#18222C] border border-[#384550] text-[#F0F0ED] hover:border-[#B8C1CA] transition ml-auto"
                      >
                        <span>Source Link</span>
                        <ExternalLink className="h-3.5 w-3.5 text-[#AEB9C4]" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Knowledge Center Footer — Compiled OEM Database Timestamp */}
      <footer
        aria-label="Knowledge Center database metadata"
        className="mt-auto pt-4 pb-2 border-t border-[#384550] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#AEB9C4]"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums">
          <span>OEM Knowledge Database</span>
          <span aria-hidden="true">·</span>
          <span>Schema v{catalog.schemaVersion}</span>
          <span aria-hidden="true">·</span>
          <span>{catalog.statistics.manufacturerCount} Manufacturers</span>
          <span aria-hidden="true">·</span>
          <span>{catalog.statistics.referenceCount} Records</span>
        </div>

        <div
          data-testid="knowledge-center-last-updated"
          title={
            lastUpdatedMeta.sources.length > 0
              ? lastUpdatedMeta.sources.map((s) => `${s.label}: ${s.iso}`).join('\n')
              : 'Compiled OEM knowledge metadata timestamp'
          }
          className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[#AEB9C4] whitespace-nowrap"
        >
          <Clock className="h-3.5 w-3.5 text-[#B58A58] shrink-0" aria-hidden="true" />
          <span>Last updated:</span>
          {lastUpdatedMeta.latestIso ? (
            <time dateTime={lastUpdatedMeta.latestIso} className="text-[#F0F0ED] font-semibold">
              {lastUpdatedMeta.formattedUtc}
            </time>
          ) : (
            <span className="text-[#F0F0ED] font-semibold">Unavailable</span>
          )}
        </div>
      </footer>
        </>
      )}

      <ScraperHistoryModal
        isOpen={historyModalOpen}
        onClose={() => setHistoryModalOpen(false)}
        onDataChanged={async () => {
          setScraperSyncNonce((n) => n + 1);
          await refreshHistoryCount();
        }}
        onOpenDuplicateReview={() => {
          setActiveView('SCRAPER_PLUGINS');
          setOpenDuplicateDrawerNonce((n) => n + 1);
        }}
      />
    </div>
  );
};
