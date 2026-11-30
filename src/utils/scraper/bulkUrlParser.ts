/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export type BulkDelimiterMode = 'auto' | 'comma' | 'semicolon' | 'newline';

export interface CsvColumnSummary {
  index: number;
  header: string;
  urlCount: number;
}

export interface DuplicateUrlEntry {
  url: string;
  reason: 'Duplicate in pasted batch' | 'Already in scrape queue';
}

export interface InvalidUrlEntry {
  raw: string;
  reason: string;
}

export interface ParsedBulkUrlsResult {
  validUrls: string[];
  duplicates: DuplicateUrlEntry[];
  invalidEntries: InvalidUrlEntry[];
  detectedColumns: CsvColumnSummary[];
  isMultiColumnCsv: boolean;
  totalTokensScanned: number;
}

const HEADER_KEYWORDS = new Set([
  'url',
  'urls',
  'link',
  'links',
  'website',
  'websites',
  'source',
  'source_url',
  'target',
  'target_url',
  'href',
  'address',
  'brand',
  'model',
  'year',
  'notes',
  'category',
  'title',
  'description',
]);

function parseCsvRow(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function sanitizeCandidateUrl(rawToken: string): {
  cleaned: string;
  url: string | null;
  reason: string | null;
} {
  let token = rawToken
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^["'`(<[\s]+/, '')
    .replace(/["'`)>\].,;:\s]+$/, '')
    .trim();

  if (!token) {
    return { cleaned: '', url: null, reason: 'Empty token' };
  }

  if (HEADER_KEYWORDS.has(token.toLowerCase())) {
    return { cleaned: token, url: null, reason: 'Header label' };
  }

  // Upgrade bare domain-like strings (e.g. "www.picoauto.com/library/...") to https://
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(token)) {
    if (/^(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z]{2,})(?:\/|$)/i.test(token)) {
      token = `https://${token}`;
    } else {
      return { cleaned: token, url: null, reason: 'Not an HTTP(S) URL' };
    }
  }

  try {
    const parsed = new URL(token);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { cleaned: token, url: null, reason: `Unsupported protocol (${parsed.protocol})` };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { cleaned: token, url: null, reason: 'Missing public domain suffix' };
    }
    return { cleaned: token, url: parsed.toString(), reason: null };
  } catch {
    return { cleaned: token, url: null, reason: 'Malformed URL syntax' };
  }
}

export function parseBulkUrlsInput(
  rawInput: string,
  options?: {
    delimiterMode?: BulkDelimiterMode;
    selectedColumnIndex?: number | 'all';
    existingQueueUrls?: Set<string>;
  }
): ParsedBulkUrlsResult {
  const delimiterMode = options?.delimiterMode ?? 'auto';
  const selectedColumnIndex = options?.selectedColumnIndex ?? 'all';
  const existingQueueUrls = options?.existingQueueUrls ?? new Set<string>();

  const normalizedText = (rawInput || '').replace(/^\uFEFF/, '').trim();
  if (!normalizedText) {
    return {
      validUrls: [],
      duplicates: [],
      invalidEntries: [],
      detectedColumns: [],
      isMultiColumnCsv: false,
      totalTokensScanned: 0,
    };
  }

  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  let resolvedDelimiter: ',' | ';' | '\t' | null = null;
  if (delimiterMode === 'comma') {
    resolvedDelimiter = ',';
  } else if (delimiterMode === 'semicolon') {
    resolvedDelimiter = ';';
  } else if (delimiterMode === 'auto') {
    const sample = lines.slice(0, 5);
    const commaScore = sample.reduce((acc, l) => acc + (l.split(',').length - 1), 0);
    const semiScore = sample.reduce((acc, l) => acc + (l.split(';').length - 1), 0);
    const tabScore = sample.reduce((acc, l) => acc + (l.split('\t').length - 1), 0);
    if (tabScore > 0 && tabScore >= commaScore && tabScore >= semiScore) {
      resolvedDelimiter = '\t';
    } else if (semiScore > 0 && semiScore > commaScore) {
      resolvedDelimiter = ';';
    } else if (commaScore > 0) {
      resolvedDelimiter = ',';
    }
  }

  const candidateTokens: string[] = [];
  const detectedColumns: CsvColumnSummary[] = [];
  let isMultiColumnCsv = false;

  if (resolvedDelimiter && delimiterMode !== 'newline') {
    const parsedRows = lines.map((line) => parseCsvRow(line, resolvedDelimiter!));
    const maxCols = parsedRows.reduce((m, r) => Math.max(m, r.length), 0);
    if (maxCols > 1) {
      isMultiColumnCsv = true;
      const firstRow = parsedRows[0] ?? [];
      const firstRowIsHeader = firstRow.some((cell) =>
        HEADER_KEYWORDS.has(cell.toLowerCase().replace(/\s+/g, '_'))
      );
      const dataRows = firstRowIsHeader ? parsedRows.slice(1) : parsedRows;

      for (let col = 0; col < maxCols; col++) {
        let urlCount = 0;
        for (const row of dataRows) {
          const cell = row[col] ?? '';
          if (sanitizeCandidateUrl(cell).url) {
            urlCount += 1;
          }
        }
        detectedColumns.push({
          index: col,
          header: firstRowIsHeader && firstRow[col] ? firstRow[col] : `Column ${col + 1}`,
          urlCount,
        });
      }

      const urlColumns = detectedColumns.filter((c) => c.urlCount > 0).map((c) => c.index);
      for (const row of dataRows) {
        if (selectedColumnIndex !== 'all') {
          const val = row[selectedColumnIndex] ?? '';
          if (val.trim()) candidateTokens.push(val);
        } else if (urlColumns.length > 0) {
          for (const colIdx of urlColumns) {
            const val = row[colIdx] ?? '';
            if (val.trim()) candidateTokens.push(val);
          }
        } else {
          for (const cell of row) {
            if (cell.trim()) candidateTokens.push(cell);
          }
        }
      }
    } else {
      for (const row of parsedRows) {
        for (const cell of row) {
          if (cell.trim()) candidateTokens.push(cell);
        }
      }
    }
  } else {
    for (const line of lines) {
      candidateTokens.push(line);
    }
  }

  const validUrls: string[] = [];
  const duplicates: DuplicateUrlEntry[] = [];
  const invalidEntries: InvalidUrlEntry[] = [];
  const seenBatch = new Set<string>();

  for (const raw of candidateTokens) {
    const res = sanitizeCandidateUrl(raw);
    if (!res.url) {
      if (res.reason && res.reason !== 'Empty token' && res.reason !== 'Header label') {
        invalidEntries.push({ raw: res.cleaned || raw, reason: res.reason });
      }
      continue;
    }

    const dedupeKey = res.url.trim().toLowerCase();
    if (seenBatch.has(dedupeKey)) {
      duplicates.push({ url: res.url, reason: 'Duplicate in pasted batch' });
      continue;
    }
    if (existingQueueUrls.has(dedupeKey)) {
      duplicates.push({ url: res.url, reason: 'Already in scrape queue' });
      seenBatch.add(dedupeKey);
      continue;
    }

    seenBatch.add(dedupeKey);
    validUrls.push(res.url);
  }

  return {
    validUrls,
    duplicates,
    invalidEntries,
    detectedColumns,
    isMultiColumnCsv,
    totalTokensScanned: candidateTokens.length,
  };
}
