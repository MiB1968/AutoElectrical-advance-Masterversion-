/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { loadAutomotiveKnowledgeCatalog } from '../automotiveKnowledgeService';
import { getAllOscilloscopeWaveforms } from '../oscilloscopeWaveformKnowledgeService';
import {
  retrieveAdaptiveKnowledge,
  subscribeAdaptiveKnowledgeMutations,
} from './adaptiveKnowledgeEngine';

export interface OfflineRagChunk {
  id: string;
  sourceStore: 'OEM_CATALOG' | 'ADAPTIVE_VERIFIED' | 'WAVEFORM_LIBRARY';
  title: string;
  citation: string;
  content: string;
  specsText: string;
  make?: string;
  model?: string;
  ecuPartNumber?: string;
}

export interface OfflineRagMatch {
  chunk: OfflineRagChunk;
  score: number;
}

export interface OfflineRagResult {
  matches: OfflineRagMatch[];
  formattedContextBlock: string;
  evidenceStrings: string[];
  indexedCount: number;
}

const TOKEN_SPLIT_RE = /[^a-z0-9._-]+/g;
const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'what',
  'how',
  'why',
  'when',
  'where',
  'are',
  'was',
  'has',
  'have',
  'into',
  'check',
  'test',
  'how',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(TOKEN_SPLIT_RE)
    .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok));
}

function buildStaticCorpus(): OfflineRagChunk[] {
  const chunks: OfflineRagChunk[] = [];
  const catalog = loadAutomotiveKnowledgeCatalog();

  for (const ref of catalog.repairReferences) {
    if (ref.deletedAt || !ref.verified) continue;
    const specsText = (ref.electricalSpecs || [])
      .map((s) =>
        [
          s.pinNumber ? `Pin ${s.pinNumber}` : '',
          s.signalName || '',
          s.voltageRange || '',
          s.resistanceRange || '',
          s.frequencyRange || '',
          s.testCondition ? `(${s.testCondition})` : '',
        ]
          .filter(Boolean)
          .join(' ')
      )
      .join(' | ');

    const citation = ref.provenance
      ? `${ref.provenance.sourceDocument} (${ref.provenance.pageOrSection}, Rev: ${ref.provenance.revision})`
      : `${ref.make} ${ref.model} OEM Catalog`;

    chunks.push({
      id: `oem:${ref.id}`,
      sourceStore: 'OEM_CATALOG',
      title: `${ref.make} ${ref.model} (${ref.years}) — ${ref.title}`,
      citation,
      content: `${ref.summary} ${specsText} ${ref.ecuIdentity?.partNumber || ''} ${(ref.tags || []).join(' ')}`,
      specsText,
      make: ref.make,
      model: ref.model,
      ecuPartNumber: ref.ecuIdentity?.partNumber || undefined,
    });
  }

  for (const wf of getAllOscilloscopeWaveforms()) {
    const dtcList = (wf.faultyComparison?.associatedDtcs || []).join(', ');
    const voltageSpecs = (wf.knownGood?.extractedVoltageSpecs || []).join(', ');
    const freqSpecs = (wf.knownGood?.extractedFrequencyOrTimingSpecs || []).join(', ');
    const specsText = [voltageSpecs, freqSpecs, wf.signalFamily || '']
      .filter(Boolean)
      .join(' | ');
    chunks.push({
      id: `wf:${wf.id}`,
      sourceStore: 'WAVEFORM_LIBRARY',
      title: `${wf.title} (${wf.signalFamily})`,
      citation: `${wf.provenance?.sourceSite || 'OEM Waveform Reference Library'} [${wf.id}]`,
      content: `${wf.purposeSummary} ${wf.knownGood?.knownGoodSummary || ''} ${wf.faultyComparison?.goodVsFaultyDiagnosticRule || ''} DTCs: ${dtcList} ${wf.knownGood?.testSetupSummary || ''} ${specsText}`,
      specsText: `${specsText} ${dtcList}`.trim(),
    });
  }

  return chunks;
}

interface Bm25Posting {
  docIdx: number;
  tf: number;
}

interface InvertedBm25Index {
  corpus: OfflineRagChunk[];
  docLengths: number[];
  avgDocLen: number;
  postings: Map<string, Bm25Posting[]>;
  adaptiveSignature: string;
}

let cachedStaticCorpus: OfflineRagChunk[] | null = null;
let cachedCombinedBm25Index: InvertedBm25Index | null = null;

function buildInvertedBm25Index(
  corpus: OfflineRagChunk[],
  adaptiveSignature: string
): InvertedBm25Index {
  const postings = new Map<string, Bm25Posting[]>();
  const docLengths = new Array<number>(corpus.length);
  let totalTokens = 0;

  for (let docIdx = 0; docIdx < corpus.length; docIdx++) {
    const doc = corpus[docIdx];
    const dToks = tokenize(`${doc.title} ${doc.content}`);
    docLengths[docIdx] = dToks.length;
    totalTokens += dToks.length;
    if (dToks.length === 0) continue;

    const tfMap = new Map<string, number>();
    for (const dt of dToks) {
      tfMap.set(dt, (tfMap.get(dt) ?? 0) + 1);
    }
    for (const [term, tf] of tfMap.entries()) {
      let list = postings.get(term);
      if (!list) {
        list = [];
        postings.set(term, list);
      }
      list.push({ docIdx, tf });
    }
  }

  return {
    corpus,
    docLengths,
    avgDocLen: totalTokens / Math.max(1, corpus.length),
    postings,
    adaptiveSignature,
  };
}

function getCombinedBm25Index(): InvertedBm25Index {
  if (!cachedStaticCorpus) {
    cachedStaticCorpus = buildStaticCorpus();
  }
  const adaptiveApproved = retrieveAdaptiveKnowledge({
    query: '',
    includeUnverified: false,
  }).slice(0, 200);

  const adaptiveSignature =
    adaptiveApproved.length === 0
      ? ''
      : adaptiveApproved.map(({ item }) => `${item.id}:${item.version}`).join('|');

  if (cachedCombinedBm25Index && cachedCombinedBm25Index.adaptiveSignature === adaptiveSignature) {
    return cachedCombinedBm25Index;
  }

  const dynamicChunks: OfflineRagChunk[] = adaptiveApproved.map(({ item }) => ({
    id: `adaptive:${item.id}`,
    sourceStore: 'ADAPTIVE_VERIFIED',
    title: item.title,
    citation: `${item.sourceDocument || 'Verified Technician Capture'} (Rev ${item.version})`,
    content: `${item.content} ${(item.tags || []).join(' ')} ${item.ecuIdentity?.partNumber || ''}`,
    specsText: item.content,
    make: item.make,
    model: item.model,
    ecuPartNumber: item.ecuIdentity?.partNumber || undefined,
  }));

  const combinedCorpus =
    dynamicChunks.length === 0 ? cachedStaticCorpus : [...cachedStaticCorpus, ...dynamicChunks];
  cachedCombinedBm25Index = buildInvertedBm25Index(combinedCorpus, adaptiveSignature);
  return cachedCombinedBm25Index;
}

export function invalidateOfflineRagCorpusCache(): void {
  cachedStaticCorpus = null;
  cachedCombinedBm25Index = null;
}

subscribeAdaptiveKnowledgeMutations(invalidateOfflineRagCorpusCache);

/**
 * Air-Gapped BM25 + Entity-Boosted RAG Retriever for Local WebLLM & Database-Only Grounding.
 * Zero network calls, deterministic IDF/BM25 scoring using a precomputed inverted posting index.
 */
export function retrieveOfflineRagContext(params: {
  query: string;
  make?: string;
  model?: string;
  ecuPartNumber?: string;
  topK?: number;
  maxChars?: number;
}): OfflineRagResult {
  const queryTokens = Array.from(new Set(tokenize(params.query)));
  const index = getCombinedBm25Index();
  const { corpus, docLengths, avgDocLen, postings } = index;
  const topK = Math.max(1, Math.min(8, params.topK ?? 4));
  const maxChars = Math.max(400, params.maxChars ?? 1800);

  if (queryTokens.length === 0 || corpus.length === 0) {
    return {
      matches: [],
      formattedContextBlock: '',
      evidenceStrings: [],
      indexedCount: corpus.length,
    };
  }

  const k1 = 1.4;
  const b = 0.72;
  const totalDocs = corpus.length;
  const bm25Scores = new Map<number, number>();

  for (const qTok of queryTokens) {
    const docPostings = postings.get(qTok);
    if (!docPostings || docPostings.length === 0) continue;
    const df = docPostings.length;
    const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
    for (const { docIdx, tf } of docPostings) {
      const denom = tf + k1 * (1 - b + b * (docLengths[docIdx] / avgDocLen));
      const score = idf * ((tf * (k1 + 1)) / denom);
      bm25Scores.set(docIdx, (bm25Scores.get(docIdx) ?? 0) + score);
    }
  }

  const makeLower = params.make?.trim().toLowerCase() || '';
  const modelLower = params.model?.trim().toLowerCase() || '';
  const partLower = params.ecuPartNumber?.trim().toLowerCase() || '';

  const scored: OfflineRagMatch[] = [];
  for (const [docIdx, bm25] of bm25Scores.entries()) {
    if (bm25 <= 0) continue;
    const doc = corpus[docIdx];

    // Exact entity metadata boost
    let entityBoost = 1.0;
    if (partLower && doc.ecuPartNumber?.toLowerCase() === partLower) {
      entityBoost += 1.5;
    }
    if (makeLower && doc.make?.toLowerCase().includes(makeLower)) {
      entityBoost += 0.35;
    }
    if (modelLower && doc.model?.toLowerCase().includes(modelLower)) {
      entityBoost += 0.45;
    }
    if (doc.sourceStore === 'ADAPTIVE_VERIFIED') {
      entityBoost += 0.2;
    }

    scored.push({
      chunk: doc,
      score: Number((bm25 * entityBoost).toFixed(4)),
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const topMatches = scored.slice(0, topK);

  let budgetRemaining = maxChars;
  const contextLines: string[] = [];
  const evidenceStrings: string[] = [];

  for (const m of topMatches) {
    const entry = `[${m.chunk.sourceStore} · Score ${m.score}] ${m.chunk.title}\nSpecs: ${m.chunk.specsText || m.chunk.content.slice(0, 220)}\nSource: ${m.chunk.citation}`;
    if (entry.length > budgetRemaining && contextLines.length > 0) break;
    contextLines.push(entry);
    evidenceStrings.push(`${m.chunk.title} ${m.chunk.content} ${m.chunk.specsText}`);
    budgetRemaining -= entry.length;
  }

  return {
    matches: topMatches,
    formattedContextBlock: contextLines.join('\n---\n'),
    evidenceStrings,
    indexedCount: corpus.length,
  };
}
