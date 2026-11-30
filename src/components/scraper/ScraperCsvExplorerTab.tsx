/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, Folder } from 'lucide-react';
import type {
  CsvBrandNode,
  CsvDatabaseTree,
  CsvFileEntry,
  CsvFilePreview,
} from '../../types/scraperPlugin';
import {
  downloadCsvDatabaseZip,
  fetchCsvFilePreview,
} from '../../services/scraperPluginClient';

interface ScraperCsvExplorerTabProps {
  tree: CsvDatabaseTree | null;
}

export const ScraperCsvExplorerTab: React.FC<ScraperCsvExplorerTabProps> = ({ tree }) => {
  const [selectedPath, setSelectedPath] = useState<string>('global_master_index.csv');
  const [preview, setPreview] = useState<CsvFilePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingPreview(true);
    setError(null);
    fetchCsvFilePreview(selectedPath)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to preview CSV file.');
        }
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPath, tree?.total_rows]);

  const handleDownloadZip = async () => {
    setDownloading(true);
    setError(null);
    try {
      await downloadCsvDatabaseZip();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ZIP package export failed.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#384550] bg-[#18222C] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#F0F0ED] flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#4D9A78]" />
            <span>Hierarchical OEM CSV Database Explorer</span>
          </h3>
          <p className="text-xs text-[#AEB9C4] mt-0.5 font-mono tabular-nums">
            Brand / Manufacturer / Model / Year / category.csv · {tree?.total_files ?? 0} CSV
            files · {tree?.total_rows ?? 0} rows
          </p>
        </div>

        <button
          type="button"
          data-testid="scraper-download-zip-btn"
          disabled={downloading}
          onClick={handleDownloadZip}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#4D9A78]/60 bg-[#4D9A78]/15 px-4 py-2 font-mono text-xs font-semibold text-[#7BC4A3] hover:bg-[#4D9A78]/25 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{downloading ? 'Building ZIP…' : 'Download CSV Database (.ZIP)'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-[#CF6464]/55 bg-[#CF6464]/10 px-3.5 py-2 font-mono text-xs text-[#E59292]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Hierarchical Folder Tree */}
        <div className="lg:col-span-4 rounded-xl border border-[#384550] bg-[#18222C] p-3 max-h-[520px] overflow-y-auto space-y-1">
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#8795A2] pb-2 mb-2 border-b border-[#303D48]">
            Compiled Folder Hierarchy
          </div>
          {!tree ? (
            <p className="text-xs text-[#8795A2] p-2">Loading CSV hierarchy…</p>
          ) : (
            <>
              <CsvFileButton
                file={tree.global_index}
                depth={0}
                selectedPath={selectedPath}
                onSelect={setSelectedPath}
              />
              {tree.brands.map((brandNode) => (
                <BrandBranch
                  key={brandNode.brand}
                  brandNode={brandNode}
                  selectedPath={selectedPath}
                  onSelect={setSelectedPath}
                />
              ))}
            </>
          )}
        </div>

        {/* Live CSV Table Preview */}
        <div className="lg:col-span-8 rounded-xl border border-[#384550] bg-[#18222C] overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-[#303D48] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
            <span className="text-[#B58A58] font-semibold truncate">{selectedPath}</span>
            <span className="text-[#AEB9C4] tabular-nums">
              {loadingPreview
                ? 'Loading preview…'
                : preview
                ? `${preview.total_rows} rows · ${preview.headers.length} columns`
                : '—'}
            </span>
          </div>

          <div className="overflow-x-auto max-h-[470px]">
            {!preview || preview.headers.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8795A2]">
                Select any CSV file from the tree to preview normalized rows.
              </div>
            ) : (
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead className="sticky top-0 bg-[#111820] text-[#8795A2] border-b border-[#303D48]">
                  <tr>
                    {preview.headers.map((h) => (
                      <th key={h} className="px-2.5 py-2 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#303D48] text-[#F0F0ED]">
                  {preview.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[#202B35]">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className="px-2.5 py-1.5 max-w-[260px] truncate"
                          title={cell}
                        >
                          {cell || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function BrandBranch({
  brandNode,
  selectedPath,
  onSelect,
}: {
  brandNode: CsvBrandNode;
  selectedPath: string;
  onSelect: (path: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-1.5 rounded-md px-1.5 py-1.5 text-left font-mono text-[11px] text-[#F0F0ED] hover:bg-[#202B35] cursor-pointer"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8795A2]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8795A2]" />
          )}
          <Folder className="h-3.5 w-3.5 shrink-0 text-[#B58A58]" />
          <span className="truncate font-semibold">{brandNode.brand}</span>
        </span>
        <span className="text-[10px] text-[#8795A2] tabular-nums">{brandNode.total_rows}</span>
      </button>

      {open &&
        brandNode.manufacturers.map((mfr) => (
          <div key={mfr.manufacturer} className="pl-3">
            <div className="px-2 py-1 font-mono text-[10px] text-[#8795A2] truncate">
              {mfr.manufacturer}
            </div>
            {mfr.models.map((mod) => (
              <div key={mod.model} className="pl-2">
                {mod.years.map((yr) => (
                  <div key={yr.year} className="mb-1">
                    <div className="px-2 py-0.5 font-mono text-[10.5px] text-[#AEB9C4] truncate">
                      {mod.model} · {yr.year}
                    </div>
                    {yr.files.map((file) => (
                      <CsvFileButton
                        key={file.relative_path}
                        file={file}
                        depth={2}
                        selectedPath={selectedPath}
                        onSelect={onSelect}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

function CsvFileButton({
  file,
  depth,
  selectedPath,
  onSelect,
}: {
  file: CsvFileEntry;
  depth: number;
  selectedPath: string;
  onSelect: (path: string) => void;
}) {
  const isSelected = selectedPath === file.relative_path;
  return (
    <button
      type="button"
      onClick={() => onSelect(file.relative_path)}
      style={{ paddingLeft: `${depth * 10 + 8}px` }}
      className={`w-full flex items-center justify-between gap-2 rounded-md py-1.5 pr-2 text-left font-mono text-[11px] transition cursor-pointer ${
        isSelected
          ? 'bg-[#263440] text-[#F0F0ED] border-l-2 border-l-[#B58A58] font-semibold'
          : 'text-[#AEB9C4] hover:bg-[#202B35] hover:text-[#F0F0ED]'
      }`}
    >
      <span className="flex items-center gap-1.5 min-w-0">
        <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-[#4D9A78]" />
        <span className="truncate">{file.filename}</span>
      </span>
      <span className="text-[10px] text-[#8795A2] tabular-nums shrink-0">{file.row_count}</span>
    </button>
  );
}
