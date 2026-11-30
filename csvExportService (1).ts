/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import JSZip from 'jszip';
import type {
  AutomotiveScraperRecord,
  CsvBrandNode,
  CsvDatabaseTree,
  CsvFileEntry,
  CsvFilePreview,
  CsvManufacturerNode,
  CsvModelNode,
  CsvYearNode,
  ScraperRecordType,
} from '../../types/scraperPlugin';

const CATEGORY_CSV_FILENAMES: Record<ScraperRecordType, string> = {
  vehicle_identification: 'vehicle_identification.csv',
  ecu_pinout: 'ecu_pinout.csv',
  sensor_specification: 'sensor_specification.csv',
  oscilloscope_waveform: 'oscilloscope_waveform.csv',
  component_specification: 'component_specification.csv',
  dtc_record: 'dtc_record.csv',
  diagnostic_procedure: 'diagnostic_procedure.csv',
};

export function sanitizeCsvPathSegment(raw: string | null | undefined, fallback: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/\0/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\.\.+/g, '')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

/**
 * RFC 4180 CSV cell serializer with spreadsheet formula-injection neutralization.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = typeof value === 'string' ? value : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function serializeCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

export function resolveCsvHierarchyForRecord(record: AutomotiveScraperRecord): {
  brand: string;
  manufacturer: string;
  model: string;
  year: string;
} {
  const rawManufacturer = record.vehicle.manufacturer?.trim() || null;
  const rawBrand = record.vehicle.brand?.trim() || rawManufacturer || 'Generic_Automotive';
  const manufacturer = sanitizeCsvPathSegment(rawManufacturer || rawBrand, 'Generic_OEM');
  const brand = sanitizeCsvPathSegment(rawBrand, 'Generic_Automotive');
  const model = sanitizeCsvPathSegment(record.vehicle.model, 'Universal_Platform');

  let yearLabel = 'Unspecified_Year';
  if (record.vehicle.year_start && record.vehicle.year_end) {
    yearLabel =
      record.vehicle.year_start === record.vehicle.year_end
        ? String(record.vehicle.year_start)
        : `${record.vehicle.year_start}-${record.vehicle.year_end}`;
  } else if (record.vehicle.year_start) {
    yearLabel = String(record.vehicle.year_start);
  }
  const year = sanitizeCsvPathSegment(yearLabel, 'Unspecified_Year');
  return { brand, manufacturer, model, year };
}

function buildCategoryCsvTable(
  recordType: ScraperRecordType,
  items: AutomotiveScraperRecord[]
): { headers: string[]; rows: string[][] } {
  const baseHeaders = [
    'record_id',
    'brand',
    'manufacturer',
    'model',
    'year_range',
    'engine_code',
    'component_name',
    'source_tier',
    'verification_status',
    'source_url',
  ];

  const baseCells = (r: AutomotiveScraperRecord): string[] => {
    const h = resolveCsvHierarchyForRecord(r);
    return [
      r.record_id,
      h.brand,
      h.manufacturer,
      h.model,
      h.year,
      r.vehicle.engine_code ?? '',
      r.component.name ?? '',
      r.source.source_tier,
      r.data_quality.verification_status,
      r.source.source_url ?? '',
    ];
  };

  if (recordType === 'ecu_pinout') {
    const headers = [
      ...baseHeaders,
      'connector_id',
      'pin_number',
      'terminal_id',
      'wire_color',
      'function',
      'expected_voltage_koeo',
      'expected_voltage_idle',
    ];
    const rows: string[][] = [];
    for (const r of items) {
      if (r.pin_configuration.length === 0) {
        rows.push([...baseCells(r), '', '', '', '', '', '', '']);
      } else {
        for (const p of r.pin_configuration) {
          rows.push([
            ...baseCells(r),
            p.connector_id ?? '',
            p.pin_number ?? p.pin ?? '',
            p.terminal_id ?? p.terminal ?? '',
            p.wire_color ?? '',
            p.function ?? '',
            p.expected_voltage_koeo ?? p.expected_voltage ?? '',
            p.expected_voltage_idle ?? '',
          ]);
        }
      }
    }
    return { headers, rows };
  }

  if (recordType === 'dtc_record') {
    const headers = [...baseHeaders, 'obd2_code', 'severity', 'description', 'possible_causes'];
    const rows = items.map((r) => [
      ...baseCells(r),
      r.dtc_details?.obd2_code ?? '',
      r.dtc_details?.severity ?? '',
      r.dtc_details?.description ?? '',
      (r.dtc_details?.possible_causes ?? []).join(' | '),
    ]);
    return { headers, rows };
  }

  if (recordType === 'oscilloscope_waveform') {
    const headers = [
      ...baseHeaders,
      'signal_type',
      'amplitude',
      'frequency',
      'time_base',
      'voltage_scale',
      'normal_waveform',
    ];
    const rows = items.map((r) => [
      ...baseCells(r),
      r.waveform_profile?.signal_type ?? '',
      r.waveform_profile?.expected_amplitude ?? '',
      r.waveform_profile?.frequency ?? r.technical_specifications.frequency ?? '',
      r.waveform_profile?.time_base ?? '',
      r.waveform_profile?.voltage_scale ?? '',
      r.waveform_profile?.normal_waveform_description ?? '',
    ]);
    return { headers, rows };
  }

  const headers = [
    ...baseHeaders,
    'operating_voltage',
    'reference_voltage',
    'resistance',
    'signal_voltage',
    'frequency',
    'measurement_conditions',
  ];
  const rows = items.map((r) => [
    ...baseCells(r),
    r.technical_specifications.operating_voltage ?? '',
    r.technical_specifications.reference_voltage ?? '',
    r.technical_specifications.resistance ?? '',
    r.technical_specifications.signal_voltage ?? '',
    r.technical_specifications.frequency ?? '',
    r.technical_specifications.measurement_conditions ?? '',
  ]);
  return { headers, rows };
}

export interface CompiledCsvBundle {
  tree: CsvDatabaseTree;
  filesByPath: Map<
    string,
    { content: string; headers: string[]; rows: string[][] }
  >;
}

export function compileCsvDatabaseInMemory(records: AutomotiveScraperRecord[]): CompiledCsvBundle {
  const filesByPath = new Map<string, { content: string; headers: string[]; rows: string[][] }>();

  // Group records by Brand -> Manufacturer -> Model -> Year -> RecordType
  const grouped = new Map<
    string,
    Map<string, Map<string, Map<string, Map<ScraperRecordType, AutomotiveScraperRecord[]>>>>
  >();

  for (const rec of records) {
    const h = resolveCsvHierarchyForRecord(rec);
    if (!grouped.has(h.brand)) grouped.set(h.brand, new Map());
    const mfrMap = grouped.get(h.brand)!;
    if (!mfrMap.has(h.manufacturer)) mfrMap.set(h.manufacturer, new Map());
    const modelMap = mfrMap.get(h.manufacturer)!;
    if (!modelMap.has(h.model)) modelMap.set(h.model, new Map());
    const yearMap = modelMap.get(h.model)!;
    if (!yearMap.has(h.year)) yearMap.set(h.year, new Map());
    const typeMap = yearMap.get(h.year)!;
    if (!typeMap.has(rec.record_type)) typeMap.set(rec.record_type, []);
    typeMap.get(rec.record_type)!.push(rec);
  }

  const masterHeaders = [
    'brand',
    'manufacturer',
    'model',
    'year',
    'record_type',
    'relative_path',
    'row_count',
  ];
  const masterRows: string[][] = [];
  const brands: CsvBrandNode[] = [];
  let totalFiles = 0;
  let totalRows = 0;

  for (const [brand, mfrMap] of Array.from(grouped.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const manufacturers: CsvManufacturerNode[] = [];
    let brandRows = 0;

    for (const [manufacturer, modelMap] of Array.from(mfrMap.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    )) {
      const models: CsvModelNode[] = [];
      let mfrRows = 0;

      for (const [model, yearMap] of Array.from(modelMap.entries()).sort((a, b) =>
        a[0].localeCompare(b[0])
      )) {
        const years: CsvYearNode[] = [];
        let modelRows = 0;

        for (const [year, typeMap] of Array.from(yearMap.entries()).sort((a, b) =>
          a[0].localeCompare(b[0])
        )) {
          const files: CsvFileEntry[] = [];
          let yearRows = 0;

          for (const [recordType, list] of Array.from(typeMap.entries()).sort((a, b) =>
            a[0].localeCompare(b[0])
          )) {
            const filename = CATEGORY_CSV_FILENAMES[recordType];
            const relativePath = `${brand}/${manufacturer}/${model}/${year}/${filename}`;
            const table = buildCategoryCsvTable(recordType, list);
            const content = serializeCsv(table.headers, table.rows);
            const sizeBytes = Buffer.byteLength(content, 'utf-8');

            filesByPath.set(relativePath, {
              content,
              headers: table.headers,
              rows: table.rows,
            });
            files.push({
              record_type: recordType,
              filename,
              relative_path: relativePath,
              row_count: table.rows.length,
              size_bytes: sizeBytes,
            });
            masterRows.push([
              brand,
              manufacturer,
              model,
              year,
              recordType,
              relativePath,
              String(table.rows.length),
            ]);
            yearRows += table.rows.length;
            totalFiles += 1;
            totalRows += table.rows.length;
          }

          years.push({ year, files, total_rows: yearRows });
          modelRows += yearRows;
        }

        models.push({ model, years, total_rows: modelRows });
        mfrRows += modelRows;
      }

      manufacturers.push({ manufacturer, models, total_rows: mfrRows });
      brandRows += mfrRows;
    }

    brands.push({ brand, manufacturers, total_rows: brandRows });
  }

  const masterContent = serializeCsv(masterHeaders, masterRows);
  const globalIndexPath = 'global_master_index.csv';
  filesByPath.set(globalIndexPath, {
    content: masterContent,
    headers: masterHeaders,
    rows: masterRows,
  });

  const globalIndex: CsvFileEntry = {
    record_type: 'global_master_index',
    filename: globalIndexPath,
    relative_path: globalIndexPath,
    row_count: masterRows.length,
    size_bytes: Buffer.byteLength(masterContent, 'utf-8'),
  };

  return {
    tree: {
      total_files: totalFiles + 1,
      total_rows: totalRows,
      global_index: globalIndex,
      brands,
      generated_at: new Date().toISOString(),
    },
    filesByPath,
  };
}

export function previewCompiledCsvFile(
  records: AutomotiveScraperRecord[],
  relativePath: string,
  maxRows = 50
): CsvFilePreview | null {
  if (!relativePath || relativePath.includes('..') || relativePath.includes('\0')) {
    return null;
  }
  const bundle = compileCsvDatabaseInMemory(records);
  const file = bundle.filesByPath.get(relativePath);
  if (!file) return null;

  return {
    relative_path: relativePath,
    headers: file.headers,
    rows: file.rows.slice(0, maxRows),
    total_rows: file.rows.length,
    truncated: file.rows.length > maxRows,
  };
}

export async function buildCompiledCsvZipBuffer(
  records: AutomotiveScraperRecord[]
): Promise<Buffer> {
  const bundle = compileCsvDatabaseInMemory(records);
  const zip = new JSZip();
  for (const [relativePath, file] of bundle.filesByPath.entries()) {
    zip.file(relativePath, file.content);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
