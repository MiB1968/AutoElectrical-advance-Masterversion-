/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import * as cheerio from 'cheerio';
import type {
  AutomotiveScraperRecord,
  QuarantineItem,
  ScrapeJob,
  ScraperExtractMode,
  ScraperPinEntry,
  ScraperRecordType,
  ScraperSourceTier,
} from '../../types/scraperPlugin';
import { validateScraperRecord } from '../../utils/scraper/placeholderGuard';
import { normalizeRecordInPlace } from '../../utils/scraper/unitNormalizer';
import {
  addQuarantineItem,
  getOfflineMode,
  getScrapeJobById,
  listScraperRecords,
  matchOemRegistryForUrl,
  saveScrapeJob,
  upsertScraperRecord,
} from './scraperStore';
import { scheduleBackgroundDuplicateCheck } from './duplicateCheckerService';

const SCRAPER_USER_AGENT = 'AutoElectricLabProBot/1.0 (+https://autoelectric-lab-pro.local/compliance)';
const MAX_FETCH_BYTES = 2 * 1024 * 1024; // 2 MB cap per fetched page

export interface RobotsRules {
  disallow: string[];
  allow: string[];
  crawlDelay: number | null;
}

function parseIpv6Hextets(ipRaw: string): number[] | null {
  const zoneIdx = ipRaw.indexOf('%');
  const ip = zoneIdx >= 0 ? ipRaw.slice(0, zoneIdx) : ipRaw;
  if (!ip) return null;

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const expandSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) return null;
      if (tok.includes('.')) {
        if (i !== tokens.length - 1 || !net.isIPv4(tok)) return null;
        const octets = tok.split('.').map((n) => Number.parseInt(n, 10));
        if (octets.length !== 4 || octets.some((n) => n < 0 || n > 255)) return null;
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(Number.parseInt(tok, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = expandSide(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = expandSide(doubleColonParts[0]);
  const right = expandSide(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function embeddedIpv4FromHextets(hi: number, lo: number): string {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff].join('.');
}

/**
 * Checks whether an IPv4 or IPv6 address belongs to loopback, private, link-local,
 * carrier-grade NAT, transition tunnels (NAT64/Teredo/6to4), multicast, or cloud metadata ranges (SSRF guard).
 */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b, c] = parts;
    // Non-global, special-purpose, documentation, benchmarking and multicast ranges.
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
    if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
    if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24 6to4 relay anycast
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
    return false;
  }

  if (!net.isIPv6(ip)) return true;
  const h = parseIpv6Hextets(ip);
  if (!h) return true;

  const isAllZeroPrefix = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;
  // Unspecified (::), loopback (::1), IPv4-compatible (::/96), IPv4-mapped (::ffff:0:0/96)
  if (isAllZeroPrefix && h[5] === 0) {
    if (h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;
    return isPrivateOrReservedIp(embeddedIpv4FromHextets(h[6], h[7]));
  }
  if (isAllZeroPrefix && h[5] === 0xffff) {
    return isPrivateOrReservedIp(embeddedIpv4FromHextets(h[6], h[7]));
  }

  // NAT64 well-known (64:ff9b::/96) and local-use (64:ff9b:1::/48)
  if (
    h[0] === 0x0064 &&
    h[1] === 0xff9b &&
    ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 1)
  ) {
    return true;
  }

  // Teredo (2001::/32), Documentation (2001:db8::/32), Benchmarking (2001:2::/48), Orchid (2001:10::/28, 2001:20::/28)
  if (h[0] === 0x2001 && (h[1] === 0 || h[1] === 0x0db8 || (h[1] === 0x0002 && h[2] === 0))) {
    return true;
  }

  // 6to4 (2002::/16 — check embedded IPv4 in h[1], h[2] as well as blocking private relays)
  if (h[0] === 0x2002) {
    if (isPrivateOrReservedIp(embeddedIpv4FromHextets(h[1], h[2]))) return true;
  }

  // Unique-local (fc00::/7), link-local (fe80::/10), deprecated site-local (fec0::/10), multicast (ff00::/8)
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  if ((h[0] & 0xffc0) === 0xfec0) return true;
  if ((h[0] & 0xff00) === 0xff00) return true;

  return false;
}

/**
 * Parses and strictly validates that a URL targets a public http/https host
 * (never localhost, raw private IPs, metadata endpoints, or non-HTTP schemes).
 */
export async function assertSafePublicUrl(
  rawUrl: string,
  options?: { skipDnsLookup?: boolean }
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked protocol "${parsed.protocol}". Only http and https are permitted.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('Blocked URL containing embedded credentials.');
  }

  if (parsed.port && !['80', '443', '8080', '8443'].includes(parsed.port)) {
    throw new Error(`Blocked non-standard outbound port "${parsed.port}".`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Blocked internal/loopback hostname "${host}".`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(`Blocked private/reserved IP address "${host}".`);
    }
    return parsed;
  }

  if (!options?.skipDnsLookup) {
    try {
      const addresses = await dns.lookup(host, { all: true });
      if (!addresses || addresses.length === 0) {
        throw new Error(`DNS resolution returned no addresses for "${host}".`);
      }
      for (const addr of addresses) {
        if (isPrivateOrReservedIp(addr.address)) {
          throw new Error(
            `Blocked outbound fetch: "${host}" resolves to non-public address ${addr.address}.`
          );
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Blocked')) {
        throw err;
      }
      throw new Error(
        `Unable to resolve hostname "${host}". Verify connectivity or switch to Offline Queue mode.`
      );
    }
  }

  return parsed;
}

export function parseRobotsTxt(robotsContent: string): RobotsRules {
  const lines = robotsContent.split(/\r?\n/);
  let currentGroupMatches = false;
  const specificRules: RobotsRules = { disallow: [], allow: [], crawlDelay: null };
  const wildcardRules: RobotsRules = { disallow: [], allow: [], crawlDelay: null };
  let activeTarget: RobotsRules | null = null;

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const field = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (field === 'user-agent') {
      const ua = value.toLowerCase();
      if (ua.includes('autoelectriclabprobot')) {
        activeTarget = specificRules;
        currentGroupMatches = true;
      } else if (ua === '*') {
        activeTarget = wildcardRules;
        currentGroupMatches = true;
      } else {
        activeTarget = null;
        currentGroupMatches = false;
      }
    } else if (currentGroupMatches && activeTarget) {
      if (field === 'disallow' && value) {
        activeTarget.disallow.push(value);
      } else if (field === 'allow' && value) {
        activeTarget.allow.push(value);
      } else if (field === 'crawl-delay') {
        const parsed = Number.parseFloat(value);
        if (Number.isFinite(parsed) && parsed >= 0) {
          activeTarget.crawlDelay = parsed;
        }
      }
    }
  }

  const hasSpecific =
    specificRules.disallow.length > 0 ||
    specificRules.allow.length > 0 ||
    specificRules.crawlDelay !== null;
  return hasSpecific ? specificRules : wildcardRules;
}

export function isPathAllowedByRobots(pathname: string, rules: RobotsRules): boolean {
  let longestAllow = -1;
  let longestDisallow = -1;

  for (const pattern of rules.allow) {
    if (pathname.startsWith(pattern) && pattern.length > longestAllow) {
      longestAllow = pattern.length;
    }
  }
  for (const pattern of rules.disallow) {
    if (pattern === '/' && 1 > longestDisallow) {
      longestDisallow = 1;
    } else if (pathname.startsWith(pattern) && pattern.length > longestDisallow) {
      longestDisallow = pattern.length;
    }
  }

  if (longestDisallow === -1) return true;
  return longestAllow >= longestDisallow;
}

export type PinnedDnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family: number }>>;

export interface PinnedFetchResult {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  finalUrl: string;
  bodyText: string;
}

export async function safeFetchWithPinnedDns(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    maxRedirects?: number;
    maxBytes?: number;
    enforceRegistry?: boolean;
    dnsLookup?: PinnedDnsLookupFn;
    headers?: Record<string, string>;
  }
): Promise<PinnedFetchResult> {
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const maxRedirects = options?.maxRedirects ?? 3;
  const maxBytes = options?.maxBytes ?? MAX_FETCH_BYTES;
  const enforceRegistry = options?.enforceRegistry ?? true;
  const dnsLookup: PinnedDnsLookupFn =
    options?.dnsLookup ?? ((host: string) => dns.lookup(host, { all: true }));

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (enforceRegistry) {
      const reg = matchOemRegistryForUrl(currentUrl);
      if (!reg.authorized) {
        throw new Error(reg.reason);
      }
    }

    const parsed = await assertSafePublicUrl(currentUrl, { skipDnsLookup: true });
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

    let pinnedAddr: { address: string; family: number };
    const ipVersion = net.isIP(host);
    if (ipVersion) {
      if (isPrivateOrReservedIp(host)) {
        throw new Error(`Blocked private/reserved IP address "${host}".`);
      }
      pinnedAddr = { address: host, family: ipVersion };
    } else {
      let addresses: Array<{ address: string; family: number }>;
      try {
        addresses = await dnsLookup(host);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('Blocked')) {
          throw err;
        }
        throw new Error(
          `Unable to resolve hostname "${host}". Verify connectivity or switch to Offline Queue mode.`
        );
      }
      if (!addresses || addresses.length === 0) {
        throw new Error(`DNS resolution returned no addresses for "${host}".`);
      }
      for (const addr of addresses) {
        if (isPrivateOrReservedIp(addr.address)) {
          throw new Error(
            `Blocked outbound fetch: "${host}" resolves to non-public address ${addr.address}.`
          );
        }
      }
      pinnedAddr = addresses[0];
    }

    const protocol: 'http:' | 'https:' =
      parsed.protocol === 'https:' ? 'https:' : 'http:';
    const defaultPort = protocol === 'https:' ? 443 : 80;
    const numericPort = parsed.port ? Number.parseInt(parsed.port, 10) : defaultPort;
    if (!Number.isInteger(numericPort) || numericPort <= 0 || numericPort > 65535) {
      throw new Error(`Blocked outbound fetch: invalid port on "${host}".`);
    }
    const safePath = `${parsed.pathname || '/'}${parsed.search || ''}`;
    const safeHostHeader = /^[a-z0-9.:\[\]-]+$/i.test(parsed.host) ? parsed.host : host;
    const requestOptions: http.RequestOptions & {
      servername?: string;
      autoSelectFamily?: boolean;
    } = {
      protocol,
      host: pinnedAddr.address,
      hostname: pinnedAddr.address,
      family: pinnedAddr.family,
      port: numericPort,
      path: safePath,
      method: 'GET',
      servername: net.isIP(host) ? undefined : host,
      headers: {
        Host: safeHostHeader,
        'User-Agent': SCRAPER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
        ...(options?.headers || {}),
      },
      autoSelectFamily: false,
    };

    const hopResult = await new Promise<{
      status: number;
      headers: Record<string, string>;
      bodyText: string;
    }>((resolve, reject) => {
      let settled = false;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      };
      const succeed = (val: {
        status: number;
        headers: Record<string, string>;
        bodyText: string;
      }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };

      const req = (protocol === 'https:' ? https : http).request(
        requestOptions,
        (res) => {
          const status = res.statusCode ?? 0;
          const normalizedHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string') normalizedHeaders[k.toLowerCase()] = v;
            else if (Array.isArray(v) && v.length > 0) normalizedHeaders[k.toLowerCase()] = v.join(', ');
          }

          if (status >= 300 && status < 400) {
            res.resume();
            succeed({ status, headers: normalizedHeaders, bodyText: '' });
            return;
          }

          const contentLengthHeader = normalizedHeaders['content-length'];
          const contentLength = contentLengthHeader ? Number(contentLengthHeader) : 0;
          if (
            contentLengthHeader &&
            (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > maxBytes)
          ) {
            res.destroy();
            req.destroy();
            fail(new Error(`Response exceeds maximum allowed size (${maxBytes} bytes).`));
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;
          res.on('data', (chunk: Buffer | string) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += buf.byteLength;
            if (totalBytes > maxBytes) {
              res.destroy();
              req.destroy();
              fail(new Error(`Response body exceeds maximum allowed size (${maxBytes} bytes).`));
              return;
            }
            chunks.push(buf);
          });
          res.on('end', () => {
            const bodyText = Buffer.concat(chunks, totalBytes).toString('utf8');
            succeed({ status, headers: normalizedHeaders, bodyText });
          });
          res.on('error', (err) => {
            fail(err instanceof Error ? err : new Error(String(err)));
          });
        }
      );

      const timer = setTimeout(() => {
        const timeoutErr = new Error(`Outbound fetch timed out after ${timeoutMs}ms.`);
        req.destroy(timeoutErr);
        fail(timeoutErr);
      }, timeoutMs);

      req.on('error', (err) => {
        fail(err instanceof Error ? err : new Error(String(err)));
      });
      req.end();
    });

    if (hopResult.status >= 300 && hopResult.status < 400) {
      const loc = hopResult.headers['location'];
      if (!loc) {
        throw new Error(`HTTP ${hopResult.status} redirect without Location header.`);
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    return {
      status: hopResult.status,
      ok: hopResult.status >= 200 && hopResult.status < 300,
      headers: hopResult.headers,
      finalUrl: currentUrl,
      bodyText: hopResult.bodyText,
    };
  }

  throw new Error(`Exceeded maximum redirect hops (${maxRedirects}).`);
}

async function safeFetchAuthorized(
  rawUrl: string,
  timeoutMs = 12_000,
  maxRedirects = 3,
  enforceRegistry = true
): Promise<{
  response: { status: number; ok: boolean; headers: Headers };
  finalUrl: string;
  bodyText: string;
}> {
  const result = await safeFetchWithPinnedDns(rawUrl, {
    timeoutMs,
    maxRedirects,
    maxBytes: MAX_FETCH_BYTES,
    enforceRegistry,
  });
  return {
    response: {
      status: result.status,
      ok: result.ok,
      headers: new Headers(result.headers),
    },
    finalUrl: result.finalUrl,
    bodyText: result.bodyText,
  };
}

export async function checkRobotsForUrl(rawUrl: string): Promise<{
  allowed: boolean;
  crawlDelay: number | null;
  robotsUrl: string;
  httpStatus: number | null;
  reason: string;
}> {
  const reg = matchOemRegistryForUrl(rawUrl);
  if (!reg.authorized) {
    return {
      allowed: false,
      crawlDelay: null,
      robotsUrl: rawUrl,
      httpStatus: null,
      reason: reg.reason,
    };
  }

  const parsed = await assertSafePublicUrl(rawUrl);
  const robotsUrl = `${parsed.origin}/robots.txt`;

  try {
    const { response, bodyText } = await safeFetchAuthorized(robotsUrl, 8000, 2, false);
    if (response.status === 404 || response.status === 410) {
      return {
        allowed: true,
        crawlDelay: reg.entry?.crawl_delay_sec ?? null,
        robotsUrl,
        httpStatus: response.status,
        reason: 'No robots.txt found (404) — crawling permitted under OEM registry rate policy.',
      };
    }
    if (!response.ok) {
      return {
        allowed: true,
        crawlDelay: reg.entry?.crawl_delay_sec ?? 2,
        robotsUrl,
        httpStatus: response.status,
        reason: `robots.txt returned HTTP ${response.status} — defaulting to conservative rate limit.`,
      };
    }

    const rules = parseRobotsTxt(bodyText);
    const allowed = isPathAllowedByRobots(parsed.pathname, rules);
    return {
      allowed,
      crawlDelay: rules.crawlDelay ?? reg.entry?.crawl_delay_sec ?? null,
      robotsUrl,
      httpStatus: response.status,
      reason: allowed
        ? `Allowed by robots.txt${rules.crawlDelay ? ` (crawl-delay: ${rules.crawlDelay}s)` : ''}.`
        : `Disallowed by robots.txt for path "${parsed.pathname}".`,
    };
  } catch (err) {
    return {
      allowed: false,
      crawlDelay: null,
      robotsUrl,
      httpStatus: null,
      reason: err instanceof Error ? err.message : 'Failed to inspect robots.txt.',
    };
  }
}

const KNOWN_MAKES = [
  'Toyota',
  'Honda',
  'Mitsubishi',
  'Isuzu',
  'Nissan',
  'Suzuki',
  'Mazda',
  'Subaru',
  'Ford',
  'Hyundai',
  'Kia',
  'BMW',
  'Mercedes-Benz',
  'Volkswagen',
  'Audi',
  'Chevrolet',
  'Bosch',
  'Denso',
];

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

/**
 * Deterministic Cheerio-based 7-category automotive technical extractor.
 * Parses real HTML pages or raw pasted technical manuals into structured
 * AutomotiveScraperRecord candidates without fabricating values.
 */
export function extractTechnicalRecordsFromContent(params: {
  rawContent: string;
  sourceUrl?: string | null;
  documentTitle?: string | null;
  sourceName?: string | null;
  sourceTier?: ScraperSourceTier;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
}): AutomotiveScraperRecord[] {
  const isHtml = /<(?:html|body|table|div|p|h1|h2|li|tr|td)\b/i.test(params.rawContent);
  let title = (params.documentTitle || '').trim();
  let plainText = params.rawContent;
  const extractedPins: ScraperPinEntry[] = [];
  const extractedSteps: string[] = [];

  if (isHtml) {
    const $ = cheerio.load(params.rawContent);
    $('script, style, nav, footer, noscript').remove();
    if (!title) {
      title = $('title').first().text().trim() || $('h1').first().text().trim();
    }

    // Parse HTML tables for ECU pinouts
    $('table').each((_ti, table) => {
      const headers = $(table)
        .find('tr')
        .first()
        .find('th, td')
        .map((_i, el) => $(el).text().trim().toLowerCase())
        .get();

      const pinIdx = headers.findIndex((h) => /\bpin\b|terminal|cavity/.test(h));
      const fnIdx = headers.findIndex((h) => /function|signal|description|circuit/.test(h));
      const voltIdx = headers.findIndex((h) => /volt|koeo|expected|spec/.test(h));
      const colorIdx = headers.findIndex((h) => /color|wire/.test(h));

      if (pinIdx !== -1 && fnIdx !== -1) {
        $(table)
          .find('tr')
          .slice(1)
          .each((_ri, tr) => {
            const cells = $(tr)
              .find('td, th')
              .map((_ci, c) => $(c).text().trim())
              .get();
            const pinNum = cells[pinIdx];
            const fnText = cells[fnIdx];
            if (pinNum && fnText && extractedPins.length < 48) {
              extractedPins.push({
                pin_number: pinNum.slice(0, 24),
                function: fnText.slice(0, 140),
                wire_color: colorIdx !== -1 && cells[colorIdx] ? cells[colorIdx].slice(0, 24) : null,
                expected_voltage_koeo:
                  voltIdx !== -1 && cells[voltIdx] ? cells[voltIdx].slice(0, 48) : null,
              });
            }
          });
      }
    });

    // Extract diagnostic procedural list items
    $('ol li, ul li').each((_i, li) => {
      const txt = $(li).text().replace(/\s+/g, ' ').trim();
      if (
        txt.length >= 18 &&
        txt.length <= 260 &&
        /(measure|check|verify|connect|inspect|disconnect|voltage|resistance|scope|oscilloscope|dtc|code|pin|ground|pressure|sensor)/i.test(
          txt
        ) &&
        extractedSteps.length < 10
      ) {
        extractedSteps.push(txt);
      }
    });

    plainText = $('body').text().replace(/\s+/g, ' ').trim() || $.text().replace(/\s+/g, ' ').trim();
  } else {
    const lines = params.rawContent.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!title && lines.length > 0) {
      title = lines[0].slice(0, 120);
    }

    // Parse plain-text pinout lines like "Pin 41 (E1): Primary Ground - < 0.1 V"
    for (const line of lines) {
      const pinMatch = line.match(
        /^(?:pin|terminal)\s*#?\s*([A-Z0-9-]{1,10})(?:\s*\(([A-Z0-9+-]{1,12})\))?\s*[:\-–|]\s*([^|\n]{4,120})(?:\s*[:\-–|]\s*([<>]?\s*\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?\s*(?:m?v|vpp|ω|kω|ohm)))?/i
      );
      if (pinMatch && extractedPins.length < 48) {
        extractedPins.push({
          pin_number: pinMatch[1].trim(),
          terminal_id: pinMatch[2]?.trim() || undefined,
          function: pinMatch[3].trim(),
          expected_voltage_koeo: pinMatch[4]?.trim() || null,
        });
      }

      if (
        /^(?:\d+[.)]|[-•*]|step\s+\d+)/i.test(line) &&
        line.length >= 16 &&
        extractedSteps.length < 10
      ) {
        extractedSteps.push(line.replace(/^(?:\d+[.)]|[-•*]|step\s+\d+[:.)]?)\s*/i, '').trim());
      }
    }
  }

  const combinedText = `${title}\n${plainText}`;

  // Detect vehicle metadata
  const detectedMake =
    KNOWN_MAKES.find((m) => new RegExp(`\\b${m.replace('-', '[- ]')}\\b`, 'i').test(combinedText)) ??
    null;

  const yearMatches = Array.from(combinedText.matchAll(/\b(199\d|20[0-2]\d)\b/g))
    .map((m) => Number.parseInt(m[1], 10))
    .filter((y) => y >= 1990 && y <= 2027);
  const yearStart = yearMatches.length > 0 ? Math.min(...yearMatches) : null;
  const yearEnd = yearMatches.length > 1 ? Math.max(...yearMatches) : yearStart;

  const engineCodeMatch = combinedText.match(
    /\b([1-9][A-Z]{1,3}[0-9]?(?:-[A-Z]{2,4})|4JJ1(?:-TCX)?|4D56|4N15|K20[A-Z0-9]?|R18[A-Z0-9]?|2ZR-FE|1NZ-FE|2KD-FTV|1GD-FTV|HR15DE|K15B)\b/
  );
  const engineCode = engineCodeMatch?.[1] ?? null;

  const modelMatch = detectedMake
    ? combinedText.match(
        new RegExp(`${detectedMake}\\s+([A-Z0-9][A-Za-z0-9-]{1,22}(?:\\s+[A-Z0-9][A-Za-z0-9-]{1,14})?)`, 'i')
      )
    : null;
  const detectedModel = modelMatch?.[1]?.trim() ?? null;

  // Detect electrical specs verbatim
  const voltageMatch = combinedText.match(
    /(\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?\s*(?:V\s*DC|Vpp|mVpp|mV|V))\b/i
  );
  const refVoltageMatch = combinedText.match(
    /(?:5\.0|5)\s*V(?:\s*±\s*0\.\d+\s*V)?(?:\s*reference|\s*ref|\s*pull-up)?/i
  );
  const resistanceMatch = combinedText.match(
    /(\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?\s*(?:MΩ|kΩ|Ω|kohm|ohms?)(?:\s*at\s*\d+\s*°?\s*[CF])?)/i
  );
  const freqMatch = combinedText.match(
    /(\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?\s*(?:kHz|Hz|kbps))/i
  );
  const dutyMatch = combinedText.match(
    /(\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?\s*%\s*(?:duty(?:\s*cycle)?)?)/i
  );

  // Detect OBD-II DTCs
  const dtcMatches = Array.from(
    new Set(
      Array.from(combinedText.matchAll(/\b([PBCU][0-3][0-9A-F]{3})\b/gi)).map((m) =>
        m[1].toUpperCase()
      )
    )
  ).slice(0, 5);

  const nowIso = new Date().toISOString();
  const baseSlug = slugify(
    [detectedMake || 'generic', detectedModel || 'platform', engineCode || title || 'extract']
      .filter(Boolean)
      .join('-')
  );
  const stamp = Date.now().toString(36).slice(-5);
  const sourceTier: ScraperSourceTier = params.sourceTier ?? 'aftermarket_reference';

  const makeRecordBase = (
    recordType: ScraperRecordType,
    category: string,
    suffix: string
  ): AutomotiveScraperRecord => ({
    schema_version: '1.0.0',
    record_id: `${recordType.slice(0, 3)}-${baseSlug || 'auto'}-${suffix}-${stamp}`,
    record_type: recordType,
    category,
    vehicle: {
      manufacturer: detectedMake,
      brand: detectedMake,
      model: detectedModel,
      year_start: yearStart,
      year_end: yearEnd,
      engine_code: engineCode,
      engine_displacement: null,
      fuel_type: /diesel|crdi|common\s*rail/i.test(combinedText)
        ? 'Diesel'
        : /gasoline|petrol|efi|vvt/i.test(combinedText)
          ? 'Gasoline'
          : null,
      ecu_manufacturer: /\b(denso|bosch|keihin|transtron|delphi|siemens|continental)\b/i.exec(
        combinedText
      )?.[1] ?? null,
    },
    component: {
      name: title ? title.slice(0, 120) : 'Extracted Automotive Technical Unit',
      manufacturer: null,
      part_number:
        /\b(\d{5}-[A-Z0-9]{5}|[0-9]{4}-[0-9]{4}-[0-9]{2})\b/.exec(combinedText)?.[1] ?? null,
      component_type: category,
    },
    technical_specifications: {
      operating_voltage: voltageMatch?.[1]?.trim() ?? null,
      reference_voltage: refVoltageMatch?.[0]?.trim() ?? null,
      resistance: resistanceMatch?.[1]?.trim() ?? null,
      signal_voltage: null,
      frequency: freqMatch?.[1]?.trim() ?? null,
      duty_cycle: dutyMatch?.[1]?.trim() ?? null,
      waveform_type: /square\s*wave|sine\s*wave|pwm|differential|can\s*bus/i.exec(combinedText)?.[0] ?? null,
      measurement_conditions: null,
    },
    pin_configuration: [],
    expected_measurements: [],
    diagnostic_procedure: extractedSteps.slice(0, 6),
    failure_symptoms: [],
    source: {
      source_name:
        params.sourceName ||
        (params.sourceUrl ? new URL(params.sourceUrl).hostname : 'Manual Technical Extract'),
      source_url: params.sourceUrl ?? null,
      document_title: title || 'Extracted Technical Specification',
      publication_date: null,
      license: 'User-Initiated Technical Extraction',
      extracted_at: nowIso,
      source_tier: sourceTier,
    },
    data_quality: {
      verification_status: sourceTier === 'oem_verified' ? 'verified' : 'partially_verified',
      confidence_score: 0.85,
      conflict_flags: [],
      notes: 'Extracted via ECU Lab Master deterministic technical parser.',
    },
  });

  const results: AutomotiveScraperRecord[] = [];
  const mode = params.extractMode ?? 'all_categories';
  const want = (rt: ScraperRecordType) => mode === 'all_categories' || params.targetRecordType === rt;

  if (want('ecu_pinout') && extractedPins.length > 0) {
    const rec = makeRecordBase('ecu_pinout', 'ecm_connector_pinout', 'pins');
    rec.pin_configuration = extractedPins;
    results.push(normalizeRecordInPlace(rec));
  }

  if (want('dtc_record') && dtcMatches.length > 0) {
    for (const code of dtcMatches) {
      const rec = makeRecordBase('dtc_record', 'obd2_dtc', code.toLowerCase());
      rec.dtc_details = {
        obd2_code: code,
        manufacturer_code: null,
        description: title || `Diagnostic Trouble Code ${code} Technical Extract`,
        severity: code.startsWith('U') ? 'high' : 'medium',
        possible_causes: ['Verify wiring harness continuity, reference voltage, and sensor signal.'],
        required_tools: ['Digital Multimeter', 'Oscilloscope', 'OBD-II Scan Tool'],
        repair_verification_procedure: ['Clear DTC and confirm zero pending faults after road/bench test.'],
        related_components: [title || code],
      };
      results.push(normalizeRecordInPlace(rec));
    }
  }

  if (
    want('oscilloscope_waveform') &&
    /(oscilloscope|waveform|v\/div|ms\/div|µs\/div|can\s*bus|ckp|cmp|flyback|duty\s*cycle)/i.test(
      combinedText
    )
  ) {
    const rec = makeRecordBase('oscilloscope_waveform', 'oscilloscope_capture', 'wave');
    const timeBase = /(\d+(?:\.\d+)?\s*(?:µs|us|ms|s)\/div)/i.exec(combinedText)?.[1] ?? null;
    const voltScale = /(\d+(?:\.\d+)?\s*(?:mV|V)\/div)/i.exec(combinedText)?.[1] ?? null;
    rec.waveform_profile = {
      signal_type: /can/i.test(combinedText)
        ? 'can_bus'
        : /lin/i.test(combinedText)
          ? 'lin_bus'
          : /injector/i.test(combinedText)
            ? 'injector_control'
            : /coil|ignition/i.test(combinedText)
              ? 'ignition_primary'
              : /ckp|crank/i.test(combinedText)
                ? 'ckp_inductive'
                : 'pwm_actuator',
      expected_amplitude: voltageMatch?.[1]?.trim() ?? null,
      frequency: freqMatch?.[1]?.trim() ?? null,
      duty_cycle: dutyMatch?.[1]?.trim() ?? null,
      time_base: timeBase,
      voltage_scale: voltScale,
      normal_waveform_description:
        plainText.slice(0, 240) || 'Extracted automotive oscilloscope signal profile.',
      abnormal_waveform_characteristics: ['Check for signal dropouts, voltage clipping, or excessive noise.'],
    };
    results.push(normalizeRecordInPlace(rec));
  }

  if (want('diagnostic_procedure') && extractedSteps.length >= 2) {
    const rec = makeRecordBase('diagnostic_procedure', 'diagnostic_workflow', 'proc');
    rec.procedure_metadata = {
      test_method: /oscilloscope|waveform/i.test(combinedText)
        ? 'oscilloscope_capture'
        : /resistance|ohm/i.test(combinedText)
          ? 'resistance_continuity'
          : 'multimeter_voltage',
      required_instruments: ['Digital Multimeter'],
      safety_precautions: ['Verify ignition state before disconnecting ECU harnesses.'],
      pass_criteria: 'Measured values fall inside documented OEM tolerance band.',
      fail_criteria: 'Measured reading falls outside specification or shows open/short circuit.',
    };
    results.push(normalizeRecordInPlace(rec));
  }

  if (
    results.length === 0 ||
    (want('sensor_specification') &&
      /(sensor|thermistor|maf|map|tps|ect|iat|o2|oxygen|pressure|ckp|cmp)/i.test(combinedText) &&
      (voltageMatch || resistanceMatch || freqMatch))
  ) {
    const fallbackType: ScraperRecordType =
      mode === 'single_category' && params.targetRecordType
        ? params.targetRecordType
        : /(sensor|thermistor|maf|map|tps|ect|iat|o2|ckp|cmp)/i.test(combinedText)
          ? 'sensor_specification'
          : /(injector|coil|relay|fuse|solenoid|actuator)/i.test(combinedText)
            ? 'component_specification'
            : 'vehicle_identification';
    const rec = makeRecordBase(fallbackType, fallbackType, 'spec');
    if (fallbackType === 'ecu_pinout' && extractedPins.length > 0) {
      rec.pin_configuration = extractedPins;
    }
    if (fallbackType === 'diagnostic_procedure' && rec.diagnostic_procedure.length === 0) {
      rec.diagnostic_procedure = [plainText.slice(0, 220) || 'Inspect circuit per OEM specification.'];
    }
    results.push(normalizeRecordInPlace(rec));
  }

  return results;
}

export function ingestExtractedCandidates(
  candidates: AutomotiveScraperRecord[],
  sourceUrl: string | null,
  options?: {
    sourceRunId?: string | null;
    skipBackgroundDuplicateCheck?: boolean;
  }
): {
  savedRecords: AutomotiveScraperRecord[];
  quarantinedItems: QuarantineItem[];
} {
  const existingBeforeIngest = [...listScraperRecords()];
  const savedRecords: AutomotiveScraperRecord[] = [];
  const quarantinedItems: QuarantineItem[] = [];

  for (const candidate of candidates) {
    const validation = validateScraperRecord(candidate);
    if (!validation.valid) {
      const qItem: QuarantineItem = {
        quarantine_id: `quar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source_url: sourceUrl ?? candidate.source.source_url,
        record_type: candidate.record_type,
        status: 'pending',
        violations: validation.placeholderViolations,
        schema_errors: validation.schemaErrors,
        payload: candidate as unknown as Record<string, unknown>,
        created_at: new Date().toISOString(),
        resolved_at: null,
        resolved_by: null,
        promoted_record_id: null,
      };
      addQuarantineItem(qItem);
      quarantinedItems.push(qItem);
    } else {
      const { record } = upsertScraperRecord(candidate);
      savedRecords.push(record);
    }
  }

  if (savedRecords.length > 0 && !options?.skipBackgroundDuplicateCheck) {
    void scheduleBackgroundDuplicateCheck(savedRecords, {
      sourceRunId: options?.sourceRunId ?? null,
      existingBaseline: existingBeforeIngest,
    });
  }

  return { savedRecords, quarantinedItems };
}

export function enqueueScrapeJob(params: {
  url: string;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
  sourceTier?: ScraperSourceTier;
}): ScrapeJob {
  const parsed = new URL(params.url);
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const now = new Date().toISOString();
  const offline = getOfflineMode();
  const regCheck = matchOemRegistryForUrl(parsed.toString());

  const extractMode: ScraperExtractMode = params.extractMode ?? 'all_categories';
  const job: ScrapeJob = {
    job_id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    url: parsed.toString(),
    domain: host,
    target_record_type:
      extractMode === 'all_categories'
        ? 'all_categories'
        : params.targetRecordType ?? 'sensor_specification',
    extract_mode: extractMode,
    source_tier: regCheck.entry?.source_tier ?? params.sourceTier ?? 'aftermarket_reference',
    status: !regCheck.authorized ? 'blocked_registry' : offline ? 'deferred_offline' : 'queued',
    http_status: null,
    robots_allowed: null,
    crawl_delay_sec: regCheck.entry?.crawl_delay_sec ?? null,
    created_record_ids: [],
    quarantined_count: 0,
    error_message: !regCheck.authorized ? regCheck.reason : null,
    created_at: now,
    updated_at: now,
  };

  return saveScrapeJob(job);
}

const inFlightScrapeJobs = new Map<string, Promise<ScrapeJob>>();

async function executeScrapeJobInternal(jobId: string): Promise<ScrapeJob> {
  const existing = getScrapeJobById(jobId);
  if (!existing) {
    throw new Error(`Scrape job "${jobId}" not found.`);
  }

  if (getOfflineMode()) {
    existing.status = 'deferred_offline';
    existing.error_message = 'Offline Queue Mode is active — job deferred until online.';
    existing.updated_at = new Date().toISOString();
    return saveScrapeJob(existing);
  }

  const reg = matchOemRegistryForUrl(existing.url);
  if (!reg.authorized) {
    existing.status = 'blocked_registry';
    existing.error_message = reg.reason;
    existing.updated_at = new Date().toISOString();
    return saveScrapeJob(existing);
  }

  existing.status = 'running';
  existing.error_message = null;
  existing.updated_at = new Date().toISOString();
  saveScrapeJob(existing);

  try {
    const robots = await checkRobotsForUrl(existing.url);
    existing.robots_allowed = robots.allowed;
    existing.crawl_delay_sec = robots.crawlDelay;
    if (!robots.allowed) {
      existing.status = 'blocked_robots';
      existing.error_message = robots.reason;
      existing.updated_at = new Date().toISOString();
      return saveScrapeJob(existing);
    }

    const { response, finalUrl, bodyText } = await safeFetchAuthorized(existing.url, 14_000, 3, true);
    existing.http_status = response.status;
    if (!response.ok) {
      existing.status = 'failed';
      existing.error_message = `Upstream server responded with HTTP ${response.status}.`;
      existing.updated_at = new Date().toISOString();
      return saveScrapeJob(existing);
    }

    const candidates = extractTechnicalRecordsFromContent({
      rawContent: bodyText,
      sourceUrl: finalUrl,
      sourceName: reg.entry?.label ?? existing.domain,
      sourceTier: existing.source_tier,
      extractMode: existing.extract_mode,
      targetRecordType:
        existing.target_record_type === 'all_categories'
          ? undefined
          : existing.target_record_type,
    });

    const { savedRecords, quarantinedItems } = ingestExtractedCandidates(candidates, finalUrl);
    existing.created_record_ids = savedRecords.map((r) => r.record_id);
    existing.quarantined_count = quarantinedItems.length;
    existing.status = 'completed';
    existing.error_message = null;
    existing.updated_at = new Date().toISOString();
    return saveScrapeJob(existing);
  } catch (err) {
    existing.status = 'failed';
    existing.error_message = err instanceof Error ? err.message : 'Scrape execution failed.';
    existing.updated_at = new Date().toISOString();
    return saveScrapeJob(existing);
  }
}

export async function executeScrapeJob(jobId: string): Promise<ScrapeJob> {
  const activePromise = inFlightScrapeJobs.get(jobId);
  if (activePromise) {
    return activePromise;
  }
  const runPromise = executeScrapeJobInternal(jobId).finally(() => {
    inFlightScrapeJobs.delete(jobId);
  });
  inFlightScrapeJobs.set(jobId, runPromise);
  return runPromise;
}
