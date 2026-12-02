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

let cachedStaticCorpus: OfflineRagChunk[] | null = null;

function getCombinedRagCorpus(): OfflineRagChunk[] {
  if (!cachedStaticCorpus) {
    cachedStaticCorpus = buildStaticCorpus();
  }
  const adaptiveApproved = retrieveAdaptiveKnowledge({
    query: '',
    includeUnverified: false,
  }).slice(0, 200);

  if (adaptiveApproved.length === 0) {
    return cachedStaticCorpus;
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

  return [...cachedStaticCorpus, ...dynamicChunks];
}

export function invalidateOfflineRagCorpusCache(): void {
  cachedStaticCorpus = null;
}

subscribeAdaptiveKnowledgeMutations(invalidateOfflineRagCorpusCache);

/**
 * Air-Gapped BM25 + Entity-Boosted RAG Retriever for Local WebLLM & Database-Only Grounding.
 * Zero network calls, deterministic IDF/BM25 scoring across OEM catalog, waveforms, and approved repairs.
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
  const corpus = getCombinedRagCorpus();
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
  const docTokensList = corpus.map((doc) => tokenize(`${doc.title} ${doc.content}`));
  const totalDocs = corpus.length;
  const avgDocLen =
    docTokensList.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, totalDocs);

  const docFreq = new Map<string, number>();
  for (const tok of queryTokens) {
    let df = 0;
    for (const dToks of docTokensList) {
      if (dToks.includes(tok)) df++;
    }
    docFreq.set(tok, df);
  }

  const makeLower = params.make?.trim().toLowerCase() || '';
  const modelLower = params.model?.trim().toLowerCase() || '';
  const partLower = params.ecuPartNumber?.trim().toLowerCase() || '';

  const scored: OfflineRagMatch[] = [];
  for (let i = 0; i < corpus.length; i++) {
    const doc = corpus[i];
    const dToks = docTokensList[i];
    if (dToks.length === 0) continue;

    const tfMap = new Map<string, number>();
    for (const dt of dToks) {
      tfMap.set(dt, (tfMap.get(dt) ?? 0) + 1);
    }

    let bm25 = 0;
    let matchedTerms = 0;
    for (const qTok of queryTokens) {
      const tf = tfMap.get(qTok) ?? 0;
      if (tf === 0) continue;
      matchedTerms++;
      const df = docFreq.get(qTok) ?? 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      const denom = tf + k1 * (1 - b + b * (dToks.length / avgDocLen));
      bm25 += idf * ((tf * (k1 + 1)) / denom);
    }

    if (matchedTerms === 0 || bm25 <= 0) continue;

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
