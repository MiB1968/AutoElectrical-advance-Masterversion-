/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  plusmn: '±',
  micro: 'µ',
  omega: 'Ω',
  hellip: '...',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
};

const BLOCK_NEWLINE_TAGS = new Set(['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/**
 * Decodes HTML entities in a single regex pass so `&amp;lt;` decodes once to `&lt;`
 * without double-unescaping vulnerabilities.
 */
export function decodeHtmlEntitiesSinglePass(input: string): string {
  if (!input) return '';
  return input.replace(
    /&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z0-9]{2,12}));/gi,
    (full, decStr?: string, hexStr?: string, named?: string) => {
      if (decStr) {
        const cp = Number.parseInt(decStr, 10);
        if (cp > 0 && cp <= 0x10ffff) {
          return cp === 160 ? ' ' : String.fromCodePoint(cp);
        }
        return full;
      }
      if (hexStr) {
        const cp = Number.parseInt(hexStr, 16);
        if (cp > 0 && cp <= 0x10ffff) {
          return cp === 160 ? ' ' : String.fromCodePoint(cp);
        }
        return full;
      }
      if (named) {
        const key = named.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, key)) {
          return NAMED_HTML_ENTITIES[key];
        }
      }
      return full;
    }
  );
}

function findTagName(src: string, gtStart: number): { isClose: boolean; name: string } {
  let i = gtStart + 1;
  while (i < src.length && src[i] <= ' ') i++;
  const isClose = i < src.length && src[i] === '/';
  if (isClose) {
    i++;
    while (i < src.length && src[i] <= ' ') i++;
  }
  const start = i;
  while (i < src.length && /[a-z0-9]/i.test(src[i])) i++;
  return { isClose, name: src.slice(start, i).toLowerCase() };
}

function stripDelimitedTagBlocks(
  input: string,
  tagNames: Set<string>,
  replacement = ' '
): string {
  let out = '';
  let i = 0;
  const lower = input.toLowerCase();
  while (i < input.length) {
    const lt = lower.indexOf('<', i);
    if (lt === -1) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, lt);
    const { isClose, name } = findTagName(lower, lt);
    if (!isClose && tagNames.has(name)) {
      const closeMarker = `</${name}`;
      const closeStart = lower.indexOf(closeMarker, lt + 1);
      if (closeStart === -1) {
        out += replacement;
        break;
      }
      const closeEnd = lower.indexOf('>', closeStart);
      if (closeEnd === -1) {
        out += replacement;
        break;
      }
      out += replacement;
      i = closeEnd + 1;
      continue;
    }
    out += '<';
    i = lt + 1;
  }
  return out;
}

/**
 * Strips `<think>...</think>`, `<reasoning>...</reasoning>`, and `<thought>...</thought>`
 * blocks in O(n) linear time without nested regex backtracking or incomplete tag passes.
 */
export function stripChainOfThoughtLinear(input: string): string {
  if (!input) return '';
  return stripDelimitedTagBlocks(input, new Set(['think', 'reasoning', 'thought']), '');
}

/**
 * Linear O(n) HTML-to-text extractor. Removes script/style/noscript blocks, comments,
 * and tags without regex tag-stripping filters or ReDoS exposure.
 */
export function stripHtmlTagsLinear(
  html: string,
  options?: { preserveLineBreaks?: boolean; tagSeparator?: string }
): string {
  if (!html) return '';
  const preserveLineBreaks = options?.preserveLineBreaks ?? true;
  const tagSeparator = options?.tagSeparator ?? '';

  const withoutHiddenBlocks = stripDelimitedTagBlocks(
    html,
    new Set(['script', 'style', 'noscript']),
    ' '
  );

  let out = '';
  let i = 0;
  const len = withoutHiddenBlocks.length;
  while (i < len) {
    const ch = withoutHiddenBlocks[i];
    if (ch !== '<') {
      if (ch !== '>') {
        out += ch;
      }
      i++;
      continue;
    }

    if (withoutHiddenBlocks.startsWith('<!--', i)) {
      const commentEnd = withoutHiddenBlocks.indexOf('-->', i + 4);
      if (commentEnd === -1) break;
      out += tagSeparator || ' ';
      i = commentEnd + 3;
      continue;
    }

    const closeGt = withoutHiddenBlocks.indexOf('>', i + 1);
    if (closeGt === -1) {
      i++;
      continue;
    }

    const { isClose, name } = findTagName(withoutHiddenBlocks, i);
    if (preserveLineBreaks && ((name === 'br' && !isClose) || (isClose && BLOCK_NEWLINE_TAGS.has(name)))) {
      out += '\n';
    } else if (tagSeparator) {
      out += tagSeparator;
    }
    i = closeGt + 1;
  }

  return out;
}
