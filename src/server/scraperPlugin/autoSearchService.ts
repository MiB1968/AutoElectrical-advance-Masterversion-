/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { ThinkingLevel, Type, type Schema } from '@google/genai';
import {
  SCRAPER_RECORD_TYPES,
  type AutoSearchDiscoveredSource,
  type AutoSearchRunResult,
  type AutomotiveScraperRecord,
  type QuarantineItem,
  type ScraperExtractMode,
  type ScraperRecordType,
  type ScraperSourceTier,
  type TokenUsageBreakdown,
} from '../../types/scraperPlugin';
import {
  buildPreflightTokenCount,
  checkTokenBudget,
  estimateTokensDeterministic,
  extractExactUsageFromGeminiResponse,
  sumBilledTokenBreakdowns,
  type GeminiUsageMetadataLike,
} from '../../utils/scraper/tokenCounter';
import { normalizeRecordInPlace } from '../../utils/scraper/unitNormalizer';
import { classifyGeminiError } from '../services/geminiErrorClassifier';
import {
  evaluateUnifiedGatewayExecution,
  isProhibitedPaidModel,
  recordUnifiedGatewayOutcome,
} from '../services/geminiFreeTierGateway';
import {
  getGeminiClientForApiKey,
  recordRouteAttemptStart,
  recordRouteFailure,
  recordRouteSuccess,
  selectFreeTierRoutes,
} from '../services/geminiFreeTierRouter';
import { loadConfiguredGeminiKeysFromEnv } from '../services/quotaManager';
import {
  assertSafePublicUrl,
  enqueueScrapeJob,
  ingestExtractedCandidates,
} from './scraperEngine';
import {
  matchOemRegistryForUrl,
  recordScraperTokenBreakdown,
  saveAutoSearchRun,
} from './scraperStore';

export const AUTO_SCRAPER_MODEL = 'gemini-4-hydrogen';

export interface AutoSearchRequestInput {
  query: string;
  vehicleMake?: string | null;
  vehicleModel?: string | null;
  vehicleYear?: number | null;
  engineCode?: string | null;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
  maxSources?: number;
  autoIngest?: boolean;
  autoQueueDiscoveredUrls?: boolean;
  maxTokenBudget?: number | null;
}

export interface AutoSearchEstimateResult {
  model: string;
  search_prompt_tokens: number;
  estimated_stage2_input_tokens: number;
  estimated_total_run_tokens_low: number;
  estimated_total_run_tokens_high: number;
  accounting_source: 'gemini_count_tokens_api' | 'deterministic_bpe_estimate';
  latency_ms: number;
  prompt_preview: string;
}

function resolveAvailableGeminiApiKey(): string | null {
  const keys = loadConfiguredGeminiKeysFromEnv(process.env);
  if (keys.length > 0 && keys[0].apiKey) {
    return keys[0].apiKey;
  }
  const direct = (process.env.GEMINI_API_KEY || '').trim();
  return direct || null;
}

function slugifyId(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function buildAutomatedSearchPrompt(input: AutoSearchRequestInput): string {
  const scopeText =
    input.extractMode === 'single_category' && input.targetRecordType
      ? `Focus strictly on extracting "${input.targetRecordType}" technical data.`
      : 'Extract any verified technical specifications across all 7 categories (vehicle_identification, ecu_pinout, sensor_specification, oscilloscope_waveform, component_specification, dtc_record, diagnostic_procedure).';

  const vehicleBits = [
    input.vehicleMake ? `Make: ${input.vehicleMake}` : null,
    input.vehicleModel ? `Model: ${input.vehicleModel}` : null,
    input.vehicleYear ? `Year: ${input.vehicleYear}` : null,
    input.engineCode ? `Engine Code: ${input.engineCode}` : null,
  ].filter(Boolean);

  return [
    'Perform a live automotive electrical & ECU engineering web search for verified OEM or trusted technical service data.',
    `Search Query: ${input.query.trim()}`,
    vehicleBits.length > 0 ? `Vehicle Context: ${vehicleBits.join(' | ')}` : null,
    scopeText,
    'Return ONLY factual, verifiable engineering values found in authoritative sources: exact pin numbers, terminal IDs, wire colors, KOEO/idle voltages, resistance specs (Ohms/kOhm), frequencies (Hz/kHz), pressure (kPa/psi), oscilloscope time-base/voltage scales, OBD-II DTC definitions, and step-by-step diagnostic procedures.',
    'Do NOT invent placeholder values such as TBD, N/A, Unknown, or P0000. If a specific spec is not documented in search results, omit it explicitly.',
  ]
    .filter(Boolean)
    .join('\n');
}

const STRUCTURED_RECORDS_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    executive_summary: {
      type: Type.STRING,
      description: 'Concise 2-3 sentence technical summary of the verified findings.',
    },
    records: {
      type: Type.ARRAY,
      description: 'Extracted structured automotive technical records (1 to 6 records).',
      items: {
        type: Type.OBJECT,
        properties: {
          record_type: {
            type: Type.STRING,
            description:
              'One of: vehicle_identification, ecu_pinout, sensor_specification, oscilloscope_waveform, component_specification, dtc_record, diagnostic_procedure',
          },
          category: { type: Type.STRING },
          manufacturer: { type: Type.STRING },
          model: { type: Type.STRING },
          year_start: { type: Type.INTEGER },
          year_end: { type: Type.INTEGER },
          engine_code: { type: Type.STRING },
          ecu_manufacturer: { type: Type.STRING },
          component_name: { type: Type.STRING },
          part_number: { type: Type.STRING },
          operating_voltage: { type: Type.STRING },
          reference_voltage: { type: Type.STRING },
          resistance: { type: Type.STRING },
          signal_voltage: { type: Type.STRING },
          frequency: { type: Type.STRING },
          duty_cycle: { type: Type.STRING },
          waveform_type: { type: Type.STRING },
          measurement_conditions: { type: Type.STRING },
          pins: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                pin_number: { type: Type.STRING },
                terminal_id: { type: Type.STRING },
                wire_color: { type: Type.STRING },
                function: { type: Type.STRING },
                expected_voltage_koeo: { type: Type.STRING },
              },
              required: ['pin_number', 'function'],
            },
          },
          dtc_code: { type: Type.STRING },
          dtc_description: { type: Type.STRING },
          dtc_causes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          waveform_signal_type: { type: Type.STRING },
          waveform_amplitude: { type: Type.STRING },
          waveform_time_base: { type: Type.STRING },
          waveform_voltage_scale: { type: Type.STRING },
          waveform_description: { type: Type.STRING },
          diagnostic_procedure: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          failure_symptoms: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          source_url: { type: Type.STRING },
          source_title: { type: Type.STRING },
          confidence_score: { type: Type.NUMBER },
        },
        required: ['record_type', 'component_name'],
      },
    },
  },
  required: ['executive_summary', 'records'],
};

interface RawAiExtractedRecord {
  record_type?: string;
  category?: string;
  manufacturer?: string;
  model?: string;
  year_start?: number;
  year_end?: number;
  engine_code?: string;
  ecu_manufacturer?: string;
  component_name?: string;
  part_number?: string;
  operating_voltage?: string;
  reference_voltage?: string;
  resistance?: string;
  signal_voltage?: string;
  frequency?: string;
  duty_cycle?: string;
  waveform_type?: string;
  measurement_conditions?: string;
  pins?: Array<{
    pin_number?: string;
    terminal_id?: string;
    wire_color?: string;
    function?: string;
    expected_voltage_koeo?: string;
  }>;
  dtc_code?: string;
  dtc_description?: string;
  dtc_causes?: string[];
  waveform_signal_type?: string;
  waveform_amplitude?: string;
  waveform_time_base?: string;
  waveform_voltage_scale?: string;
  waveform_description?: string;
  diagnostic_procedure?: string[];
  failure_symptoms?: string[];
  source_url?: string;
  source_title?: string;
  confidence_score?: number;
}

function cleanStr(val: unknown, maxLen = 240): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (/^(?:null|undefined|none|n\/a|tbd|unknown|not\s+specified)$/i.test(trimmed)) {
    return null;
  }
  return trimmed.slice(0, maxLen);
}

function safeValidHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeWaveformSignalType(
  raw: string | null
): NonNullable<AutomotiveScraperRecord['waveform_profile']>['signal_type'] {
  const s = (raw || '').toLowerCase();
  if (s.includes('can')) return 'can_bus';
  if (s.includes('lin')) return 'lin_bus';
  if (s.includes('inject')) return 'injector_control';
  if (s.includes('ignit') || s.includes('coil')) return 'ignition_primary';
  if (s.includes('cmp') && s.includes('ckp')) return 'ckp_cmp_sync';
  if (s.includes('cmp') || s.includes('cam')) return 'cmp_hall';
  if (s.includes('hall')) return 'ckp_hall';
  if (s.includes('ckp') || s.includes('crank')) return 'ckp_inductive';
  if (s.includes('o2') || s.includes('oxygen')) return 'oxygen_sensor';
  if (s.includes('maf') || s.includes('map')) return 'maf_map_signal';
  if (s.includes('alt') || s.includes('ripple')) return 'alternator_ripple';
  return 'pwm_actuator';
}

export function mapAiExtractedRecordsToCanonical(
  rawRecords: RawAiExtractedRecord[],
  context: {
    query: string;
    vehicleMake?: string | null;
    vehicleModel?: string | null;
    vehicleYear?: number | null;
    engineCode?: string | null;
    discoveredSources: AutoSearchDiscoveredSource[];
    fallbackSourceUrl?: string | null;
    fallbackSourceName?: string | null;
  }
): AutomotiveScraperRecord[] {
  const nowIso = new Date().toISOString();
  const stamp = Date.now().toString(36).slice(-5);
  const defaultSource = context.discoveredSources[0] ?? null;
  const results: AutomotiveScraperRecord[] = [];

  for (let i = 0; i < rawRecords.length && results.length < 8; i++) {
    const raw = rawRecords[i];
    const rtCandidate = String(raw.record_type || '').trim() as ScraperRecordType;
    const recordType: ScraperRecordType = SCRAPER_RECORD_TYPES.includes(rtCandidate)
      ? rtCandidate
      : 'sensor_specification';

    const make = cleanStr(raw.manufacturer, 80) ?? cleanStr(context.vehicleMake, 80);
    const model = cleanStr(raw.model, 80) ?? cleanStr(context.vehicleModel, 80);
    const engineCode = cleanStr(raw.engine_code, 48) ?? cleanStr(context.engineCode, 48);
    const yearStart =
      typeof raw.year_start === 'number' && raw.year_start >= 1980 && raw.year_start <= 2030
        ? Math.trunc(raw.year_start)
        : context.vehicleYear ?? null;
    const yearEnd =
      typeof raw.year_end === 'number' && raw.year_end >= 1980 && raw.year_end <= 2030
        ? Math.trunc(raw.year_end)
        : yearStart;

    const chosenUrl =
      safeValidHttpUrl(raw.source_url) ??
      defaultSource?.url ??
      safeValidHttpUrl(context.fallbackSourceUrl);

    const matchedSource = chosenUrl
      ? context.discoveredSources.find((s) => s.url === chosenUrl) ?? null
      : defaultSource;
    const registryCheck = chosenUrl ? matchOemRegistryForUrl(chosenUrl) : null;
    const sourceTier: ScraperSourceTier =
      matchedSource?.source_tier ??
      registryCheck?.entry?.source_tier ??
      'ai_interpretation';

    const componentName =
      cleanStr(raw.component_name, 140) ??
      cleanStr(raw.dtc_code, 40) ??
      context.query.slice(0, 120);

    const slug = slugifyId(
      [make || 'auto', model || 'ecu', engineCode || componentName || 'spec'].join('-')
    );

    const pins = Array.isArray(raw.pins)
      ? raw.pins
          .filter((p) => cleanStr(p?.pin_number, 24) && cleanStr(p?.function, 140))
          .slice(0, 48)
          .map((p) => ({
            pin_number: cleanStr(p.pin_number, 24)!,
            terminal_id: cleanStr(p.terminal_id, 24) ?? undefined,
            wire_color: cleanStr(p.wire_color, 32),
            function: cleanStr(p.function, 140)!,
            expected_voltage_koeo: cleanStr(p.expected_voltage_koeo, 48),
          }))
      : [];

    const steps = Array.isArray(raw.diagnostic_procedure)
      ? raw.diagnostic_procedure
          .map((s) => cleanStr(s, 260))
          .filter((s): s is string => Boolean(s))
          .slice(0, 10)
      : [];

    const symptoms = Array.isArray(raw.failure_symptoms)
      ? raw.failure_symptoms
          .map((s) => cleanStr(s, 180))
          .filter((s): s is string => Boolean(s))
          .slice(0, 8)
      : [];

    const confidence =
      typeof raw.confidence_score === 'number' && Number.isFinite(raw.confidence_score)
        ? Math.max(0.35, Math.min(0.99, raw.confidence_score))
        : sourceTier === 'oem_verified'
          ? 0.9
          : 0.78;

    const record: AutomotiveScraperRecord = {
      schema_version: '1.0.0',
      record_id: `${recordType.slice(0, 3)}-${slug || 'search'}-${stamp}-${i + 1}`,
      record_type: recordType,
      category: cleanStr(raw.category, 64) ?? recordType,
      vehicle: {
        manufacturer: make,
        brand: make,
        model,
        year_start: yearStart,
        year_end: yearEnd,
        engine_code: engineCode,
        engine_displacement: null,
        fuel_type: null,
        ecu_manufacturer: cleanStr(raw.ecu_manufacturer, 64),
      },
      component: {
        name: componentName,
        manufacturer: cleanStr(raw.ecu_manufacturer, 64),
        part_number: cleanStr(raw.part_number, 64),
        component_type: cleanStr(raw.category, 64) ?? recordType,
      },
      technical_specifications: {
        operating_voltage: cleanStr(raw.operating_voltage, 64),
        reference_voltage: cleanStr(raw.reference_voltage, 64),
        resistance: cleanStr(raw.resistance, 64),
        signal_voltage: cleanStr(raw.signal_voltage, 64),
        frequency: cleanStr(raw.frequency, 64),
        duty_cycle: cleanStr(raw.duty_cycle, 64),
        waveform_type: cleanStr(raw.waveform_type, 64),
        measurement_conditions: cleanStr(raw.measurement_conditions, 160),
      },
      pin_configuration: pins,
      expected_measurements: [],
      diagnostic_procedure: steps,
      failure_symptoms: symptoms,
      source: {
        source_name:
          matchedSource?.oem_label ??
          matchedSource?.domain ??
          context.fallbackSourceName ??
          (chosenUrl ? new URL(chosenUrl).hostname : 'Gemini Search Grounded Extraction'),
        source_url: chosenUrl,
        document_title: cleanStr(raw.source_title, 160) ?? matchedSource?.title ?? componentName,
        publication_date: null,
        license: 'Automated Search-Grounded Technical Extraction',
        extracted_at: nowIso,
        source_tier: sourceTier,
      },
      data_quality: {
        verification_status: sourceTier === 'oem_verified' ? 'verified' : 'partially_verified',
        confidence_score: confidence,
        conflict_flags: [],
        notes: 'Extracted via Automated AI Web Search (token-metered pipeline).',
      },
    };

    if (recordType === 'dtc_record') {
      const code = cleanStr(raw.dtc_code, 16)?.toUpperCase() ?? null;
      if (code) {
        record.dtc_details = {
          obd2_code: code,
          manufacturer_code: null,
          description: cleanStr(raw.dtc_description, 240) ?? componentName,
          severity: code.startsWith('U') ? 'high' : 'medium',
          possible_causes: Array.isArray(raw.dtc_causes)
            ? raw.dtc_causes
                .map((c) => cleanStr(c, 180))
                .filter((c): c is string => Boolean(c))
                .slice(0, 6)
            : [],
          required_tools: ['Digital Multimeter', 'Oscilloscope', 'OBD-II Scan Tool'],
          repair_verification_procedure:
            steps.length > 0
              ? steps.slice(0, 4)
              : ['Clear DTC and verify no pending fault returns during live bench/road check.'],
          related_components: [componentName],
        };
      }
    }

    if (recordType === 'oscilloscope_waveform') {
      record.waveform_profile = {
        signal_type: normalizeWaveformSignalType(cleanStr(raw.waveform_signal_type, 64)),
        expected_amplitude:
          cleanStr(raw.waveform_amplitude, 64) ?? record.technical_specifications.signal_voltage,
        frequency: record.technical_specifications.frequency,
        duty_cycle: record.technical_specifications.duty_cycle,
        time_base: cleanStr(raw.waveform_time_base, 32),
        voltage_scale: cleanStr(raw.waveform_voltage_scale, 32),
        normal_waveform_description:
          cleanStr(raw.waveform_description, 260) ??
          'Search-grounded automotive oscilloscope waveform specification.',
        abnormal_waveform_characteristics:
          symptoms.length > 0
            ? symptoms.slice(0, 4)
            : ['Signal dropout, amplitude clipping, or irregular tooth spacing.'],
      };
    }

    if (recordType === 'diagnostic_procedure') {
      record.procedure_metadata = {
        test_method: /oscilloscope|waveform/i.test(steps.join(' '))
          ? 'oscilloscope_capture'
          : /resistance|ohm/i.test(steps.join(' '))
            ? 'resistance_continuity'
            : 'multimeter_voltage',
        required_instruments: ['Digital Multimeter', 'Oscilloscope'],
        safety_precautions: ['Verify ignition OFF before disconnecting ECU connectors.'],
        pass_criteria: 'Measured readings match OEM tolerance band.',
        fail_criteria: 'Out-of-spec voltage, open circuit, or short detected.',
      };
    }

    results.push(normalizeRecordInPlace(record));
  }

  return results;
}

/**
 * Safely filters and enriches grounding URLs returned by Google Search Grounding.
 * Blocks private/loopback/metadata hosts via SSRF guard and checks each domain
 * against the Authorized OEM Domain Registry.
 */
export async function sanitizeDiscoveredGroundingUrls(
  rawChunks: Array<{ web?: { uri?: string; title?: string } }>,
  maxSources = 8
): Promise<AutoSearchDiscoveredSource[]> {
  const seen = new Set<string>();
  const discovered: AutoSearchDiscoveredSource[] = [];
  const cap = Math.max(1, Math.min(12, Math.trunc(maxSources)));

  for (const chunk of rawChunks) {
    if (discovered.length >= cap) break;
    const rawUri = chunk?.web?.uri?.trim();
    if (!rawUri) continue;

    let parsed: URL;
    try {
      parsed = await assertSafePublicUrl(rawUri, { skipDnsLookup: true });
    } catch {
      continue;
    }

    const canonicalUrl = parsed.toString();
    const key = canonicalUrl.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const domain = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const reg = matchOemRegistryForUrl(canonicalUrl);
    discovered.push({
      url: canonicalUrl,
      title: (chunk?.web?.title || domain).trim().slice(0, 160),
      domain,
      oem_authorized: reg.authorized,
      oem_label: reg.entry?.label ?? null,
      source_tier: reg.entry?.source_tier ?? 'aftermarket_reference',
      queued_job_id: null,
    });
  }

  return discovered;
}

/**
 * Pre-flight exact token counter using `ai.models.countTokens` when a Gemini API key
 * is configured, falling back to deterministic BPE estimation when offline.
 */
export async function estimateAutoSearchTokens(
  input: AutoSearchRequestInput
): Promise<AutoSearchEstimateResult> {
  const prompt = buildAutomatedSearchPrompt(input);
  const apiKey = resolveAvailableGeminiApiKey();
  const startedAt = Date.now();

  let searchPromptTokens = estimateTokensDeterministic(prompt);
  let accountingSource: 'gemini_count_tokens_api' | 'deterministic_bpe_estimate' =
    'deterministic_bpe_estimate';

  if (apiKey) {
    try {
      const ai = getGeminiClientForApiKey(apiKey);
      const countRes = await ai.models.countTokens({
        model: AUTO_SCRAPER_MODEL,
        contents: prompt,
      });
      if (typeof countRes.totalTokens === 'number' && countRes.totalTokens > 0) {
        searchPromptTokens = Math.trunc(countRes.totalTokens);
        accountingSource = 'gemini_count_tokens_api';
      }
    } catch {
      // Keep deterministic estimate if countTokens is temporarily unreachable
    }
  }

  // Stage 2 receives Stage 1 grounded text (~600-1400 tokens) + JSON schema prompt (~380 tokens)
  const estimatedStage2Input = Math.round(searchPromptTokens + 950);
  const lowTotal = searchPromptTokens + 900 + estimatedStage2Input + 450;
  const highTotal = searchPromptTokens + 2200 + estimatedStage2Input + 1400;

  return {
    model: AUTO_SCRAPER_MODEL,
    search_prompt_tokens: searchPromptTokens,
    estimated_stage2_input_tokens: estimatedStage2Input,
    estimated_total_run_tokens_low: lowTotal,
    estimated_total_run_tokens_high: highTotal,
    accounting_source: accountingSource,
    latency_ms: Date.now() - startedAt,
    prompt_preview: prompt,
  };
}

/**
 * Executes a full 2-stage Automated AI Web Search & Structured Extraction run:
 *  - Pre-flight exact token count via `ai.models.countTokens`
 *  - Stage 1: Live Google Search Grounding (`tools: [{ googleSearch: {} }]`)
 *  - Stage 2: Strict JSON Schema 7-Category Extraction (`responseSchema`)
 * Every single token (prompt, output candidates, thinking/reasoning, search tool-use,
 * and cached) is captured from `response.usageMetadata` and persisted in the cumulative
 * `ScraperTokenLedger` — even if Stage 2 fails or hits a token budget cap.
 */
const AUTO_SEARCH_FALLBACK_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
] as const;

export async function runAutomatedAiWebSearch(
  input: AutoSearchRequestInput
): Promise<{
  run: AutoSearchRunResult;
  savedRecords: AutomotiveScraperRecord[];
  quarantinedItems: QuarantineItem[];
}> {
  const gatewayCheck = evaluateUnifiedGatewayExecution({
    modelId: AUTO_SCRAPER_MODEL,
    prompt: input.query,
    actor: 'scraper:auto-search',
  });
  if (!gatewayCheck.allowed) {
    throw new Error(
      gatewayCheck.error ||
        'Automated AI Web Search blocked by Gemini Free-Tier Gateway policy.'
    );
  }

  const stage1Plan = selectFreeTierRoutes(AUTO_SCRAPER_MODEL, [...AUTO_SEARCH_FALLBACK_MODELS]);
  if (stage1Plan.allInCooldown || stage1Plan.candidates.length === 0) {
    throw new Error(
      `Free-tier Gemini Auto-Search pool is cooling down (retry in ~${stage1Plan.earliestRetryAfterSec || 30}s).`
    );
  }

  const primaryCandidate = stage1Plan.candidates[0];
  const primaryAi = getGeminiClientForApiKey(primaryCandidate.apiKey);
  const runId = `asearch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const startedAtIso = new Date().toISOString();
  const extractMode: ScraperExtractMode =
    input.extractMode === 'single_category' ? 'single_category' : 'all_categories';
  const targetRecordType =
    extractMode === 'single_category' && input.targetRecordType
      ? input.targetRecordType
      : 'all_categories';
  const maxSources = Math.max(1, Math.min(10, Number(input.maxSources) || 6));
  const autoIngest = input.autoIngest !== false;
  const autoQueueDiscoveredUrls = Boolean(input.autoQueueDiscoveredUrls);
  const maxTokenBudget =
    typeof input.maxTokenBudget === 'number' && Number.isFinite(input.maxTokenBudget) && input.maxTokenBudget > 0
      ? Math.trunc(input.maxTokenBudget)
      : null;

  const searchPrompt = buildAutomatedSearchPrompt(input);
  const tokenStages: TokenUsageBreakdown[] = [];

  // 0. Pre-flight exact token count
  const preStart = Date.now();
  let preflightTokens = estimateTokensDeterministic(searchPrompt);
  let preflightSource: 'gemini_count_tokens_api' | 'deterministic_bpe_estimate' =
    'deterministic_bpe_estimate';
  try {
    const countRes = await primaryAi.models.countTokens({
      model: primaryCandidate.model,
      contents: searchPrompt,
    });
    if (typeof countRes.totalTokens === 'number' && countRes.totalTokens > 0) {
      preflightTokens = Math.trunc(countRes.totalTokens);
      preflightSource = 'gemini_count_tokens_api';
    }
  } catch {
    // Fallback deterministic count retained
  }
  tokenStages.push(
    buildPreflightTokenCount({
      totalTokens: preflightTokens,
      model: primaryCandidate.model,
      accountingSource: preflightSource,
      latencyMs: Date.now() - preStart,
    })
  );

  const preBudgetCheck = checkTokenBudget({
    spentTokens: 0,
    projectedNextCallTokens: preflightTokens + 400,
    maxTokenBudget,
  });
  if (!preBudgetCheck.allowed) {
    const failedRun: AutoSearchRunResult = {
      run_id: runId,
      query: input.query.trim(),
      vehicle_context: {
        make: input.vehicleMake?.trim() || null,
        model: input.vehicleModel?.trim() || null,
        year: input.vehicleYear ?? null,
        engine_code: input.engineCode?.trim() || null,
      },
      extract_mode: extractMode,
      target_record_type: targetRecordType,
      status: 'budget_exceeded',
      summary: preBudgetCheck.reason || 'Token budget too low to run automated search.',
      search_queries_executed: [],
      discovered_sources: [],
      saved_record_ids: [],
      quarantined_count: 0,
      queued_job_ids: [],
      token_stages: tokenStages,
      token_totals: sumBilledTokenBreakdowns(tokenStages),
      token_budget: maxTokenBudget,
      error_message: preBudgetCheck.reason,
      started_at: startedAtIso,
      completed_at: new Date().toISOString(),
    };
    saveAutoSearchRun(failedRun);
    return { run: failedRun, savedRecords: [], quarantinedItems: [] };
  }

  // Stage 1: Live Google Search Grounding with Multi-Key & Model Failover
  let stage1ModelUsed = primaryCandidate.model;
  let stage1Text = '';
  let searchQueriesExecuted: string[] = [];
  let discoveredSources: AutoSearchDiscoveredSource[] = [];
  let stage1LastErr: Error | null = null;

  for (let i = 0; i < stage1Plan.candidates.length; i++) {
    const route = stage1Plan.candidates[i];
    if (isProhibitedPaidModel(route.model)) continue;

    const stage1Start = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 25_000);
    recordRouteAttemptStart(route);

    try {
      const routeAi = getGeminiClientForApiKey(route.apiKey);
      const config: Record<string, unknown> = {
        abortSignal: controller.signal,
        systemInstruction:
          'You are an automotive electrical & ECU bench engineering researcher. Use Google Search to find real, authoritative OEM and technical service data (pinouts, sensor specs, voltages, resistances, waveforms, DTC definitions, and test procedures). Never fabricate measurements or placeholder strings.',
        tools: [{ googleSearch: {} }],
      };
      if (route.model === 'gemini-4-hydrogen') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const searchResponse = await Promise.race([
        routeAi.models.generateContent({
          model: route.model,
          contents: searchPrompt,
          config,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new Error(`Automated search timed out on ${route.model}`)),
            { once: true }
          );
        }),
      ]);

      stage1Text = (searchResponse.text ?? '').trim();
      stage1ModelUsed = route.model;
      const stage1Usage = extractExactUsageFromGeminiResponse({
        usageMetadata: searchResponse.usageMetadata as GeminiUsageMetadataLike | undefined,
        model: route.model,
        stage: 'web_search_grounding',
        latencyMs: Date.now() - stage1Start,
        fallbackInputText: searchPrompt,
        fallbackOutputText: stage1Text,
      });
      tokenStages.push(stage1Usage);
      recordScraperTokenBreakdown({
        runId,
        query: input.query.trim(),
        breakdown: stage1Usage,
        incrementRunCount: true,
      });
      recordRouteSuccess(route, stage1Usage.total_tokens);
      recordUnifiedGatewayOutcome({
        modelId: route.model,
        actor: 'scraper:auto-search',
        outcome: 'ALLOWED',
        detail: `Auto-search Stage 1 grounded search succeeded (${route.keyId}).`,
      });

      const groundingMeta = searchResponse.candidates?.[0]?.groundingMetadata;
      const rawChunks = Array.isArray(groundingMeta?.groundingChunks)
        ? (groundingMeta.groundingChunks as Array<{ web?: { uri?: string; title?: string } }>)
        : [];
      searchQueriesExecuted = Array.isArray(groundingMeta?.webSearchQueries)
        ? groundingMeta.webSearchQueries.filter((q): q is string => typeof q === 'string').slice(0, 12)
        : [];
      discoveredSources = await sanitizeDiscoveredGroundingUrls(rawChunks, maxSources);
      stage1LastErr = null;
      break;
    } catch (err) {
      const classified = classifyGeminiError(err, controller.signal.aborted);
      const failure = recordRouteFailure(
        route,
        classified,
        Date.now(),
        stage1Plan.candidates.length - 1 - i
      );
      stage1LastErr = err instanceof Error ? err : new Error(classified.userMessage);
      if (!failure.shouldTryNextRoute) {
        break;
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  if (stage1LastErr) {
    const errMsg = stage1LastErr.message || 'Automated Google Search grounding failed.';
    const failedRun: AutoSearchRunResult = {
      run_id: runId,
      query: input.query.trim(),
      vehicle_context: {
        make: input.vehicleMake?.trim() || null,
        model: input.vehicleModel?.trim() || null,
        year: input.vehicleYear ?? null,
        engine_code: input.engineCode?.trim() || null,
      },
      extract_mode: extractMode,
      target_record_type: targetRecordType,
      status: 'failed',
      summary: 'Stage 1 live web search failed.',
      search_queries_executed: [],
      discovered_sources: [],
      saved_record_ids: [],
      quarantined_count: 0,
      queued_job_ids: [],
      token_stages: tokenStages,
      token_totals: sumBilledTokenBreakdowns(tokenStages),
      token_budget: maxTokenBudget,
      error_message: errMsg,
      started_at: startedAtIso,
      completed_at: new Date().toISOString(),
    };
    saveAutoSearchRun(failedRun);
    throw new Error(errMsg);
  }

  // Optionally enqueue OEM-authorized discovered URLs into the Scrape Queue
  const queuedJobIds: string[] = [];
  if (autoQueueDiscoveredUrls) {
    for (const src of discoveredSources) {
      if (!src.oem_authorized) continue;
      try {
        const job = enqueueScrapeJob({
          url: src.url,
          extractMode,
          targetRecordType: extractMode === 'single_category' ? input.targetRecordType : undefined,
          sourceTier: src.source_tier,
        });
        src.queued_job_id = job.job_id;
        queuedJobIds.push(job.job_id);
      } catch {
        // Skip duplicate or invalid job entries
      }
    }
  }

  // Check remaining token budget before running Stage 2 Structured Extraction
  const spentAfterStage1 = sumBilledTokenBreakdowns(tokenStages).total_tokens;
  const citationsList = discoveredSources
    .map((s, idx) => `[${idx + 1}] ${s.title} (${s.url})`)
    .join('\n');

  const stage2Prompt = [
    'Convert the verified automotive search findings below into clean, structured JSON technical records.',
    `Original Query: ${input.query.trim()}`,
    extractMode === 'single_category' && input.targetRecordType
      ? `Required record_type for all output records: ${input.targetRecordType}`
      : 'Use the most accurate record_type per finding from: vehicle_identification, ecu_pinout, sensor_specification, oscilloscope_waveform, component_specification, dtc_record, diagnostic_procedure.',
    'STRICT RULES:',
    '- Include ONLY real numeric specs, pinouts, DTC codes, and procedures explicitly present in the findings.',
    '- NEVER output placeholders such as "TBD", "N/A", "Unknown", "P0000", or "example.com".',
    '- Leave unavailable fields omitted rather than filling them with guesses.',
    '',
    '=== GROUNDED SOURCES ===',
    citationsList || '(none)',
    '',
    '=== STAGE 1 TECHNICAL FINDINGS ===',
    stage1Text.slice(0, 18_000),
  ].join('\n');

  const projectedStage2Tokens = estimateTokensDeterministic(stage2Prompt) + 300;
  const stage2Budget = checkTokenBudget({
    spentTokens: spentAfterStage1,
    projectedNextCallTokens: projectedStage2Tokens,
    maxTokenBudget,
  });

  if (!stage2Budget.allowed) {
    const partialRun: AutoSearchRunResult = {
      run_id: runId,
      query: input.query.trim(),
      vehicle_context: {
        make: input.vehicleMake?.trim() || null,
        model: input.vehicleModel?.trim() || null,
        year: input.vehicleYear ?? null,
        engine_code: input.engineCode?.trim() || null,
      },
      extract_mode: extractMode,
      target_record_type: targetRecordType,
      status: 'budget_exceeded',
      summary: stage1Text.slice(0, 420),
      search_queries_executed: searchQueriesExecuted,
      discovered_sources: discoveredSources,
      saved_record_ids: [],
      quarantined_count: 0,
      queued_job_ids: queuedJobIds,
      token_stages: tokenStages,
      token_totals: sumBilledTokenBreakdowns(tokenStages),
      token_budget: maxTokenBudget,
      error_message: stage2Budget.reason,
      started_at: startedAtIso,
      completed_at: new Date().toISOString(),
    };
    saveAutoSearchRun(partialRun);
    return { run: partialRun, savedRecords: [], quarantinedItems: [] };
  }

  // Stage 2: Strict Schema Structured Extraction with Key & Model Failover
  let summary = stage1Text.slice(0, 420);
  let savedRecords: AutomotiveScraperRecord[] = [];
  let quarantinedItems: QuarantineItem[] = [];
  let finalStatus: AutoSearchRunResult['status'] = 'completed';
  let errorMessage: string | null = null;

  const stage2Plan = selectFreeTierRoutes(stage1ModelUsed, [
    AUTO_SCRAPER_MODEL,
    ...AUTO_SEARCH_FALLBACK_MODELS,
  ]);
  let stage2Success = false;
  let stage2LastErrMsg = '';

  for (let i = 0; i < stage2Plan.candidates.length; i++) {
    const route = stage2Plan.candidates[i];
    if (isProhibitedPaidModel(route.model)) continue;

    const stage2Start = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 25_000);
    recordRouteAttemptStart(route);

    try {
      const routeAi = getGeminiClientForApiKey(route.apiKey);
      const config: Record<string, unknown> = {
        abortSignal: controller.signal,
        systemInstruction:
          'You extract strict automotive electrical and ECU JSON records from grounded search research. Never invent values or use placeholders.',
        responseMimeType: 'application/json',
        responseSchema: STRUCTURED_RECORDS_RESPONSE_SCHEMA,
      };
      if (route.model === 'gemini-4-hydrogen') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const extractResponse = await Promise.race([
        routeAi.models.generateContent({
          model: route.model,
          contents: stage2Prompt,
          config,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new Error(`Stage 2 extraction timed out on ${route.model}`)),
            { once: true }
          );
        }),
      ]);

      const jsonText = (extractResponse.text ?? '{}').trim();
      const stage2Usage = extractExactUsageFromGeminiResponse({
        usageMetadata: extractResponse.usageMetadata as GeminiUsageMetadataLike | undefined,
        model: route.model,
        stage: 'structured_extraction',
        latencyMs: Date.now() - stage2Start,
        fallbackInputText: stage2Prompt,
        fallbackOutputText: jsonText,
      });
      tokenStages.push(stage2Usage);
      recordScraperTokenBreakdown({
        runId,
        query: input.query.trim(),
        breakdown: stage2Usage,
        incrementRunCount: false,
      });
      recordRouteSuccess(route, stage2Usage.total_tokens);
      recordUnifiedGatewayOutcome({
        modelId: route.model,
        actor: 'scraper:auto-search',
        outcome: 'ALLOWED',
        detail: `Auto-search Stage 2 structured extraction succeeded (${route.keyId}).`,
      });

      const parsed = JSON.parse(jsonText) as {
        executive_summary?: string;
        records?: RawAiExtractedRecord[];
      };
      if (typeof parsed.executive_summary === 'string' && parsed.executive_summary.trim()) {
        summary = parsed.executive_summary.trim().slice(0, 600);
      }

      const canonicalCandidates = mapAiExtractedRecordsToCanonical(
        Array.isArray(parsed.records) ? parsed.records : [],
        {
          query: input.query.trim(),
          vehicleMake: input.vehicleMake,
          vehicleModel: input.vehicleModel,
          vehicleYear: input.vehicleYear,
          engineCode: input.engineCode,
          discoveredSources,
        }
      );

      if (autoIngest && canonicalCandidates.length > 0) {
        const ingested = ingestExtractedCandidates(
          canonicalCandidates,
          discoveredSources[0]?.url ?? null
        );
        savedRecords = ingested.savedRecords;
        quarantinedItems = ingested.quarantinedItems;
      } else {
        savedRecords = canonicalCandidates;
      }
      stage2Success = true;
      break;
    } catch (err) {
      const classified = classifyGeminiError(err, controller.signal.aborted);
      const failure = recordRouteFailure(
        route,
        classified,
        Date.now(),
        stage2Plan.candidates.length - 1 - i
      );
      stage2LastErrMsg = err instanceof Error ? err.message : classified.userMessage;
      if (!failure.shouldTryNextRoute) {
        break;
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  if (!stage2Success) {
    finalStatus = 'partial';
    errorMessage = stage2LastErrMsg
      ? `Stage 1 search succeeded (${discoveredSources.length} source(s)), but structured extraction encountered an issue: ${stage2LastErrMsg}`
      : 'Stage 2 structured extraction failed after Stage 1 search succeeded.';
  }

  const runResult: AutoSearchRunResult = {
    run_id: runId,
    query: input.query.trim(),
    vehicle_context: {
      make: input.vehicleMake?.trim() || null,
      model: input.vehicleModel?.trim() || null,
      year: input.vehicleYear ?? null,
      engine_code: input.engineCode?.trim() || null,
    },
    extract_mode: extractMode,
    target_record_type: targetRecordType,
    status: finalStatus,
    summary,
    search_queries_executed: searchQueriesExecuted,
    discovered_sources: discoveredSources,
    saved_record_ids: savedRecords.map((r) => r.record_id),
    quarantined_count: quarantinedItems.length,
    queued_job_ids: queuedJobIds,
    token_stages: tokenStages,
    token_totals: sumBilledTokenBreakdowns(tokenStages),
    token_budget: maxTokenBudget,
    error_message: errorMessage,
    started_at: startedAtIso,
    completed_at: new Date().toISOString(),
  };

  saveAutoSearchRun(runResult);
  return { run: runResult, savedRecords, quarantinedItems };
}

/**
 * Optional AI-assisted structured extraction for pasted service manual HTML/text,
 * with every prompt, output, and thinking token metered into the ScraperTokenLedger.
 */
export async function extractManualContentWithAiMetered(params: {
  rawContent: string;
  sourceUrl?: string | null;
  documentTitle?: string | null;
  sourceName?: string | null;
  extractMode?: ScraperExtractMode;
  targetRecordType?: ScraperRecordType;
}): Promise<{
  candidates: AutomotiveScraperRecord[];
  tokenUsage: TokenUsageBreakdown;
}> {
  const gatewayCheck = evaluateUnifiedGatewayExecution({
    modelId: AUTO_SCRAPER_MODEL,
    prompt: params.documentTitle || params.rawContent.slice(0, 400),
    actor: 'scraper:manual-ai',
  });
  if (!gatewayCheck.allowed) {
    throw new Error(
      gatewayCheck.error || 'Manual AI extraction blocked by Gemini Free-Tier Gateway policy.'
    );
  }

  const plan = selectFreeTierRoutes(AUTO_SCRAPER_MODEL, [...AUTO_SEARCH_FALLBACK_MODELS]);
  if (plan.allInCooldown || plan.candidates.length === 0) {
    throw new Error(
      `Free-tier Gemini models are cooling down (retry in ~${plan.earliestRetryAfterSec || 30}s).`
    );
  }

  const runId = `manual-ai-${Date.now().toString(36)}`;
  const prompt = [
    'Extract structured automotive electrical/ECU technical records from the pasted document below.',
    params.documentTitle ? `Document Title: ${params.documentTitle}` : null,
    params.sourceUrl ? `Source URL: ${params.sourceUrl}` : null,
    params.extractMode === 'single_category' && params.targetRecordType
      ? `Target record_type: ${params.targetRecordType}`
      : 'Extract across all applicable categories (vehicle_identification, ecu_pinout, sensor_specification, oscilloscope_waveform, component_specification, dtc_record, diagnostic_procedure).',
    'Never fabricate values or emit TBD/N/A/P0000 placeholders.',
    '',
    '=== RAW DOCUMENT ===',
    params.rawContent.slice(0, 24_000),
  ]
    .filter(Boolean)
    .join('\n');

  let lastErr: Error | null = null;
  for (let i = 0; i < plan.candidates.length; i++) {
    const route = plan.candidates[i];
    if (isProhibitedPaidModel(route.model)) continue;

    const start = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 25_000);
    recordRouteAttemptStart(route);

    try {
      const ai = getGeminiClientForApiKey(route.apiKey);
      const config: Record<string, unknown> = {
        abortSignal: controller.signal,
        systemInstruction:
          'You extract accurate automotive electrical pinouts, sensor specifications, DTCs, and diagnostic procedures into strict JSON without placeholders.',
        responseMimeType: 'application/json',
        responseSchema: STRUCTURED_RECORDS_RESPONSE_SCHEMA,
      };
      if (route.model === 'gemini-4-hydrogen') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const response = await Promise.race([
        ai.models.generateContent({
          model: route.model,
          contents: prompt,
          config,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new Error(`Manual AI extraction timed out on ${route.model}`)),
            { once: true }
          );
        }),
      ]);

      const jsonText = (response.text ?? '{}').trim();
      const tokenUsage = extractExactUsageFromGeminiResponse({
        usageMetadata: response.usageMetadata as GeminiUsageMetadataLike | undefined,
        model: route.model,
        stage: 'manual_ai_extraction',
        latencyMs: Date.now() - start,
        fallbackInputText: prompt,
        fallbackOutputText: jsonText,
      });

      recordScraperTokenBreakdown({
        runId,
        query: params.documentTitle || params.sourceUrl || 'Manual AI Extraction',
        breakdown: tokenUsage,
        incrementRunCount: true,
      });
      recordRouteSuccess(route, tokenUsage.total_tokens);
      recordUnifiedGatewayOutcome({
        modelId: route.model,
        actor: 'scraper:manual-ai',
        outcome: 'ALLOWED',
        detail: `Manual AI extraction succeeded (${route.keyId}).`,
      });

      const parsed = JSON.parse(jsonText) as { records?: RawAiExtractedRecord[] };
      const candidates = mapAiExtractedRecordsToCanonical(
        Array.isArray(parsed.records) ? parsed.records : [],
        {
          query: params.documentTitle || 'Manual AI Extract',
          discoveredSources: [],
          fallbackSourceUrl: params.sourceUrl,
          fallbackSourceName: params.sourceName,
        }
      );

      return { candidates, tokenUsage };
    } catch (err) {
      const classified = classifyGeminiError(err, controller.signal.aborted);
      const failure = recordRouteFailure(
        route,
        classified,
        Date.now(),
        plan.candidates.length - 1 - i
      );
      lastErr = err instanceof Error ? err : new Error(classified.userMessage);
      if (!failure.shouldTryNextRoute) {
        break;
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  throw lastErr || new Error('Manual AI extraction failed across configured free-tier Gemini routes.');
}
