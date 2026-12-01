/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Privacy Filter (Master Developer Instruction v1.1, Section 10).
 * Free-tier cloud inputs may be used by the provider to improve its products.
 * Strips user identifiers, personal data, customer/owner details, emails, phone numbers,
 * full VINs, license/PIN codes, and tokens before any optional cloud call.
 */

export interface PrivacyScrubResult {
  sanitizedText: string;
  redactedCount: number;
  redactedCategories: string[];
}

const PRIVACY_RULES: ReadonlyArray<{ category: string; regex: RegExp; replacement: string }> = [
  {
    category: 'EMAIL',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[REDACTED_EMAIL]',
  },
  {
    category: 'LICENSE_OR_TOKEN',
    regex: /\b(?:VECL-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}|vecl_(?:trial|admin)_v1\.[A-Za-z0-9._-]+|AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{20,})\b/g,
    replacement: '[REDACTED_CREDENTIAL]',
  },
  {
    category: 'FULL_VIN',
    regex: /\b[A-HJ-NPR-Z0-9]{17}\b/g,
    replacement: '[REDACTED_VIN]',
  },
  {
    category: 'PARTIAL_VIN',
    regex: /\b(?:vin|partial[\s_-]*vin|chassis[\s_-]*no)\s*[:=#]?\s*[A-HJ-NPR-Z0-9*_-]{6,17}\b/gi,
    replacement: '[REDACTED_VIN]',
  },
  {
    category: 'MODE09_HEX_VIN',
    regex: /\b(?:7E[8-9A-F]\s*10\s*14\s*49\s*02|49\s*02\s*01)(?:[\s0-9A-F:|r\n]{6,96})/gi,
    replacement: '[REDACTED_MODE09_VIN_HEX]',
  },
  {
    category: 'LICENSE_PLATE',
    regex: /\b(?:plate|license[\s_-]*plate|reg[\s_-]*no)\s*[:=#]\s*[A-Z0-9-\s]{3,12}\b/gi,
    replacement: '[REDACTED_PLATE]',
  },
  {
    category: 'PHONE',
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g,
    replacement: '[REDACTED_PHONE]',
  },
  {
    category: 'USER_ID',
    regex: /\b(?:uid|user_id|userid|customer|owner)\s*[:=]\s*[^\n,;]{2,64}/gi,
    replacement: '[REDACTED_IDENTIFIER]',
  },
];

export function scrubSensitiveDataForCloud(input: string): PrivacyScrubResult {
  if (!input) {
    return { sanitizedText: '', redactedCount: 0, redactedCategories: [] };
  }

  let sanitizedText = input;
  let redactedCount = 0;
  const categories = new Set<string>();

  for (const rule of PRIVACY_RULES) {
    const matches = sanitizedText.match(rule.regex);
    if (matches && matches.length > 0) {
      redactedCount += matches.length;
      categories.add(rule.category);
      sanitizedText = sanitizedText.replace(rule.regex, rule.replacement);
    }
  }

  return {
    sanitizedText,
    redactedCount,
    redactedCategories: Array.from(categories),
  };
}

/**
 * Masks the unique 6-digit serial portion of a 17-character VIN for safe diagnostic display/persistence.
 * Example: "1HGCM82633A004352" -> "1HGCM82633A******"
 */
export function maskVinForPersistence(rawVin: string | null | undefined): string {
  if (!rawVin) return 'UNAVAILABLE';
  const trimmed = rawVin.trim().toUpperCase();
  if (!trimmed || trimmed === 'UNAVAILABLE') return 'UNAVAILABLE';
  if (trimmed === '[REDACTED_VIN]') return '[REDACTED_VIN]';
  if (/^[A-HJ-NPR-Z0-9]{11}\*{6}$/.test(trimmed)) return trimmed;
  const clean = trimmed.replace(/[^A-Za-z0-9]/g, '');
  if (clean.length < 11) return '[REDACTED_VIN]';
  return `${clean.slice(0, 11)}******`;
}
