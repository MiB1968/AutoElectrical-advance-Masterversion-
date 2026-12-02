/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { ThinkingLevel, Type, type Schema } from '@google/genai';
import {
  INFORMATION_DUPLICATION_NOTE,
  type AutoScraperRotationStatus,
  type AutoSearchDiscoveredSource,
  type AutoSearchRunResult,
  type AutomotiveScraperRecord,
  type CuratedAutoScrapeTarget,
  type FreeTierRotationModelStatus,
  type QuarantineItem,
  type ScraperJsonArchiveDocument,
  type ScraperJsonArchiveEntry,
  type TokenUsageBreakdown,
} from '../../types/scraperPlugin';
import {
  annotateRecordsWithCategoryAndDuplication,
  buildJsonArchiveDocument,
} from '../../utils/scraper/informationClassifier';
import {
  buildPreflightTokenCount,
  estimateTokensDeterministic,
  extractExactUsageFromGeminiResponse,
  sumBilledTokenBreakdowns,
  type GeminiUsageMetadataLike,
} from '../../utils/scraper/tokenCounter';
import { classifyGeminiError } from '../services/geminiErrorClassifier';
import {
  evaluateUnifiedGatewayExecution,
  isProhibitedPaidModel,
  recordUnifiedGatewayOutcome,
} from '../services/geminiFreeTierGateway';
import {
  getGeminiClientForApiKey,
  getSharedGeminiQuotaManager,
  recordRouteAttemptStart,
  recordRouteFailure,
  recordRouteSuccess,
  selectFreeTierRoutes,
} from '../services/geminiFreeTierRouter';
import {
  mapAiExtractedRecordsToCanonical,
  sanitizeDiscoveredGroundingUrls,
} from './autoSearchService';
import { enqueueScrapeJob, ingestExtractedCandidates } from './scraperEngine';
import { scheduleBackgroundDuplicateCheck } from './duplicateCheckerService';
import {
  advanceRotationState,
  getRotationState,
  getScraperOverviewStats,
  getTokenLedger,
  listJsonArchives,
  listScraperRecords,
  recordScraperTokenBreakdown,
  saveAutoSearchRun,
  saveJsonArchive,
} from './scraperStore';

/**
 * Designated Free-Tier AI Rotation Pool for One-Button Automated OEM Scraping.
 * Strictly excludes all paid/Pro models and deprecated Gemini 1.5/2.0 models.
 */
export interface DesignatedFreeTierModelDef {
  model: string;
  display_name: string;
  soft_rpm_limit: number;
  supports_thinking_low: boolean;
}

const RAW_FREE_TIER_POOL: readonly DesignatedFreeTierModelDef[] = [
  {
    model: 'gemini-4-hydrogen',
    display_name: 'Free-Tier AI Slot 1 (Hydrogen Flash)',
    soft_rpm_limit: 8,
    supports_thinking_low: true,
  },
  {
    model: 'gemini-3.1-flash-lite',
    display_name: 'Free-Tier AI Slot 2 (3.1 Flash-Lite)',
    soft_rpm_limit: 12,
    supports_thinking_low: false,
  },
  {
    model: 'gemini-2.5-flash',
    display_name: 'Free-Tier AI Slot 3 (2.5 Flash)',
    soft_rpm_limit: 10,
    supports_thinking_low: false,
  },
  {
    model: 'gemini-2.5-flash-lite',
    display_name: 'Free-Tier AI Slot 4 (2.5 Flash-Lite)',
    soft_rpm_limit: 15,
    supports_thinking_low: false,
  },
] as const;

export const DESIGNATED_FREE_TIER_SCRAPER_MODELS: readonly DesignatedFreeTierModelDef[] =
  RAW_FREE_TIER_POOL.filter((entry) => !isProhibitedPaidModel(entry.model));

/**
 * Curated OEM Automotive Targets rotated automatically on every one-button press.
 */
export const CURATED_OEM_SCRAPE_TARGETS: readonly CuratedAutoScrapeTarget[] = [
  {
    target_id: 'toyota-2zr-fe-ecm',
    label: 'Toyota Corolla 2ZR-FE — Denso ECM Pinout & CKP P0335',
    query:
      'Toyota Corolla 2ZR-FE OEM Denso ECM pinout CKP crankshaft sensor resistance voltage waveform DTC P0335',
    make: 'Toyota',
    model: 'Corolla',
    year: 2019,
    engine_code: '2ZR-FE',
    focus_hint: 'OEM ECU pinout, CKP/CMP waveform, and P0335 diagnostic test',
  },
  {
    target_id: 'toyota-1gd-ftv-rail',
    label: 'Toyota Hilux 1GD-FTV — Common-Rail SCV & Fuel Pressure P0088',
    query:
      'Toyota Hilux 1GD-FTV OEM common rail pressure sensor voltage pinout SCV resistance DTC P0088 diagnostic procedure',
    make: 'Toyota',
    model: 'Hilux',
    year: 2020,
    engine_code: '1GD-FTV',
    focus_hint: 'OEM fuel rail pressure spec, SCV ohms, and P0088 troubleshooting',
  },
  {
    target_id: 'honda-k20a-ckp-cmp',
    label: 'Honda Civic K20A / K20C — Keihin PCM Pinout & CKP/CMP Sync',
    query:
      'Honda Civic K20A K20C OEM Keihin PCM pinout CKP CMP Hall sensor 5V reference oscilloscope waveform P0341',
    make: 'Honda',
    model: 'Civic',
    year: 2018,
    engine_code: 'K20C2',
    focus_hint: 'OEM PCM connector pinout, Hall sensor waveform, and P0341 sync',
  },
  {
    target_id: 'isuzu-4jj1-tcx-ecu',
    label: 'Isuzu D-Max 4JJ1-TCX — Transtron ECU Pinout & Rail Sensor',
    query:
      'Isuzu D-Max 4JJ1-TCX OEM Transtron ECM pinout fuel rail pressure sensor voltage SCV resistance P0087',
    make: 'Isuzu',
    model: 'D-Max',
    year: 2019,
    engine_code: '4JJ1-TCX',
    focus_hint: 'OEM diesel ECM pinout, SCV resistance, and P0087 procedure',
  },
  {
    target_id: 'mitsubishi-4n15-mivec',
    label: 'Mitsubishi Montero Sport 4N15 — Denso Diesel ECU & EGR / MAP',
    query:
      'Mitsubishi Triton Montero Sport 4N15 OEM Denso ECU pinout MAP boost pressure sensor voltage MAF spec P0299',
    make: 'Mitsubishi',
    model: 'Montero Sport',
    year: 2020,
    engine_code: '4N15',
    focus_hint: 'OEM MAP/boost sensor voltage curve and P0299 diagnostics',
  },
  {
    target_id: 'ford-ecoblue-20-can',
    label: 'Ford Ranger 2.0 EcoBlue — PCM CAN-Bus & Ignition / Injector',
    query:
      'Ford Ranger 2.0 EcoBlue OEM PCM pinout HS-CAN 500kbps termination 60 ohm oscilloscope waveform U0100',
    make: 'Ford',
    model: 'Ranger',
    year: 2020,
    engine_code: 'YN2X',
    focus_hint: 'OEM HS-CAN bus waveform, termination ohms, and U0100 test',
  },
  {
    target_id: 'nissan-yd25ddti-ecm',
    label: 'Nissan Navara YD25DDTi — Denso ECM Pinout & Suction Control',
    query:
      'Nissan Navara NP300 YD25DDTi OEM ECM pinout crankshaft sensor impedance fuel rail pressure sensor P0089',
    make: 'Nissan',
    model: 'Navara',
    year: 2018,
    engine_code: 'YD25DDTi',
    focus_hint: 'OEM ECM power/ground pinout and fuel pressure regulator specs',
  },
  {
    target_id: 'hyundai-d4hb-crdi',
    label: 'Hyundai Santa Fe D4HB 2.2 CRDi — Bosch EDC17 Pinout & Piezo',
    query:
      'Hyundai Santa Fe D4HB 2.2 CRDi OEM Bosch EDC17 ECU pinout rail pressure sensor 5V reference P0193',
    make: 'Hyundai',
    model: 'Santa Fe',
    year: 2019,
    engine_code: 'D4HB',
    focus_hint: 'OEM Bosch EDC17 sensor reference and P0193 high rail pressure',
  },
  {
    target_id: 'vw-ea888-gen3-med17',
    label: 'Volkswagen Golf GTI EA888 — Bosch MED17 Pinout & COP Ignition',
    query:
      'Volkswagen Golf GTI EA888 Gen3 OEM Bosch MED17 ECU pinout ignition coil trigger 5V square wave P0300',
    make: 'Volkswagen',
    model: 'Golf GTI',
    year: 2019,
    engine_code: 'EA888',
    focus_hint: 'OEM MED17 ignition trigger waveform and misfire diagnostics',
  },
  {
    target_id: 'subaru-fb20-denso',
    label: 'Subaru Crosstrek FB20 — Denso ECM & Dual AVCS Cam Sensor',
    query:
      'Subaru XV Crosstrek FB20 OEM Denso ECM pinout AVCS camshaft position sensor waveform P0016 P0018',
    make: 'Subaru',
    model: 'Crosstrek',
    year: 2019,
    engine_code: 'FB20',
    focus_hint: 'OEM AVCS cam/crank sync waveform and OCV coil resistance',
  },
  {
    target_id: 'mazda-skyactiv-g-pe',
    label: 'Mazda 3 SkyActiv-G 2.0 — Mitsubishi PCM & Direct Injector Spec',
    query:
      'Mazda 3 SkyActiv-G PE-VPS OEM PCM pinout high pressure fuel sensor voltage MAF frequency P0171',
    make: 'Mazda',
    model: 'Mazda3',
    year: 2019,
    engine_code: 'PE-VPS',
    focus_hint: 'OEM SkyActiv fuel pressure, MAF sensor, and P0171 procedure',
  },
  {
    target_id: 'suzuki-k15b-bosch',
    label: 'Suzuki Jimny / Ertiga K15B — Bosch ECM Pinout & TPS / APP',
    query:
      'Suzuki Jimny Ertiga K15B OEM Bosch ECM pinout electronic throttle body TPS APP dual voltage spec P2135',
    make: 'Suzuki',
    model: 'Jimny',
    year: 2020,
    engine_code: 'K15B',
    focus_hint: 'OEM dual-track TPS/APP correlation voltages and P2135 test',
  },
] as const;

const ONE_CLICK_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    executive_summary: {
      type: Type.STRING,
      description: 'Concise 2-3 sentence engineering summary of the gathered OEM/aftermarket findings.',
    },
    records: {
      type: Type.ARRAY,
      description: 'Structured automotive technical records gathered (2 to 6 records).',
      items: {
        type: Type.OBJECT,
        properties: {
          record_type: {
            type: Type.STRING,
            description:
              'One of: vehicle_identification, ecu_pinout, sensor_specification, oscilloscope_waveform, component_specification, dtc_record, diagnostic_procedure',
          },
          information_category: {
            type: Type.STRING,
            description:
              'Classify strictly as one of: "OEM", "Aftermarket information", or "Unverified".',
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
        required: ['record_type', 'component_name', 'information_category'],
      },
    },
  },
  required: ['executive_summary', 'records'],
};

// Multi-key routing handled dynamically by selectFreeTierRoutes() + loadConfiguredGeminiKeysFromEnv()

/**
 * Returns the live designated free-tier AI rotation pool status and next curated OEM target.
 */
export function getAutoScraperRotationStatus(nowMs = Date.now()): AutoScraperRotationStatus {
  const state = getRotationState();
  const poolModelIds = DESIGNATED_FREE_TIER_SCRAPER_MODELS.map((m) => m.model);
  const qmSnapshot = getSharedGeminiQuotaManager().getSnapshot(poolModelIds, nowMs);
  const endpointsByModel = new Map(qmSnapshot.endpoints.map((ep) => [ep.model, ep]));

  const poolLen = DESIGNATED_FREE_TIER_SCRAPER_MODELS.length;
  const startIdx = state.ai_rotation_index % poolLen;

  // Determine the next healthy free-tier model starting at startIdx
  let nextModel = DESIGNATED_FREE_TIER_SCRAPER_MODELS[startIdx].model;
  for (let offset = 0; offset < poolLen; offset++) {
    const candidate = DESIGNATED_FREE_TIER_SCRAPER_MODELS[(startIdx + offset) % poolLen];
    const ep = endpointsByModel.get(candidate.model);
    if (!ep || !ep.inCooldown) {
      nextModel = candidate.model;
      break;
    }
  }

  const models: FreeTierRotationModelStatus[] = DESIGNATED_FREE_TIER_SCRAPER_MODELS.map((def) => {
    const ep = endpointsByModel.get(def.model);
    const inCooldown = Boolean(ep?.inCooldown);
    return {
      model: def.model,
      display_name: def.display_name,
      tier: 'free_tier',
      available: !inCooldown,
      in_cooldown: inCooldown,
      cooldown_remaining_sec: ep?.cooldownRemainingSec ?? 0,
      requests_last_60s: ep?.requestsInWindow ?? 0,
      soft_rpm_limit: ep?.softRpmLimit ?? def.soft_rpm_limit,
      is_next: def.model === nextModel,
    };
  });

  const targetIdx = state.curated_target_index % CURATED_OEM_SCRAPE_TARGETS.length;
  const nextTarget = CURATED_OEM_SCRAPE_TARGETS[targetIdx];

  return {
    ai_rotation_index: state.ai_rotation_index,
    curated_target_index: targetIdx,
    total_curated_targets: CURATED_OEM_SCRAPE_TARGETS.length,
    next_target: nextTarget,
    next_model: nextModel,
    models,
    total_one_click_runs: state.total_one_click_runs,
    total_json_archives: listJsonArchives().length,
    last_run_at: state.last_run_at,
  };
}

export function skipToNextCuratedTarget(): AutoScraperRotationStatus {
  advanceRotationState({ advanceTarget: true });
  return getAutoScraperRotationStatus();
}

/**
 * Builds the ordered list of designated free-tier models starting at the current
 * round-robin rotation pointer, putting non-cooldown models first.
 */
export function buildOrderedFreeTierRotationOrder(
  rotationIndex: number,
  nowMs = Date.now()
): DesignatedFreeTierModelDef[] {
  const poolModelIds = DESIGNATED_FREE_TIER_SCRAPER_MODELS.map((m) => m.model);
  const qmSnapshot = getSharedGeminiQuotaManager().getSnapshot(poolModelIds, nowMs);
  const endpointsByModel = new Map(qmSnapshot.endpoints.map((ep) => [ep.model, ep]));

  const poolLen = DESIGNATED_FREE_TIER_SCRAPER_MODELS.length;
  const rotated: DesignatedFreeTierModelDef[] = [];
  for (let i = 0; i < poolLen; i++) {
    rotated.push(DESIGNATED_FREE_TIER_SCRAPER_MODELS[(rotationIndex + i) % poolLen]);
  }

  const ready = rotated.filter((m) => !endpointsByModel.get(m.model)?.inCooldown);
  const cooling = rotated.filter((m) => Boolean(endpointsByModel.get(m.model)?.inCooldown));
  return [...ready, ...cooling];
}

function buildOneClickSearchPrompt(target: CuratedAutoScrapeTarget): string {
  return [
    'Perform an automated automotive electrical & ECU web search prioritizing OEM-verified technical websites, factory service manuals, and official service bulletins.',
    `Target Vehicle: ${target.make} ${target.model} (${target.year}) — Engine: ${target.engine_code}`,
    `Search Query: ${target.query}`,
    `Technical Focus: ${target.focus_hint}`,
    'Gather authoritative engineering values across any applicable categories (vehicle_identification, ecu_pinout, sensor_specification, oscilloscope_waveform, component_specification, dtc_record, diagnostic_procedure).',
    'Clearly note whether each finding comes from an OEM source, an Aftermarket reference source (e.g., Bosch, Denso, PicoAuto, Mitchell/AllData), or an Unverified community/general web source.',
    'Do NOT fabricate placeholder values (no TBD, N/A, Unknown, or P0000). Cite the exact source domain/URL for every specification.',
  ].join('\n');
}

function slugFilePart(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

/**
 * One-Button Automated Free-Tier AI Rotation Web Scraper:
 * 1. Rotates automatically to the next designated free-tier AI model (with 429 failover)
 *    and the next curated OEM vehicle target.
 * 2. Searches live web sources prioritizing OEM-verified technical websites.
 * 3. Extracts structured automotive records classified into:
 *    (1) OEM, (2) Aftermarket information, (3) Unverified.
 * 4. Counts EVERY token (preflight, prompt, candidates, thinking, tool-use, cached)
 *    in the persistent ScraperTokenLedger.
 * 5. Stamps every record and JSON file with the note "information duplication" and
 *    flags duplicate matches against the local database without silently losing data.
 * 6. Saves all records into the local database and converts/saves a downloadable JSON file.
 */
export async function runOneClickFreeTierAutoScraper(options?: {
  overrideQuery?: string | null;
  overrideVehicle?: {
    make?: string | null;
    model?: string | null;
    year?: number | null;
    engine_code?: string | null;
  } | null;
  maxSources?: number;
  autoQueueOemUrls?: boolean;
}): Promise<{
  run: AutoSearchRunResult;
  archive: ScraperJsonArchiveEntry;
  document: ScraperJsonArchiveDocument;
  savedRecords: AutomotiveScraperRecord[];
  quarantinedItems: QuarantineItem[];
  rotationStatus: AutoScraperRotationStatus;
  tokenLedger: ReturnType<typeof getTokenLedger>;
  overview: ReturnType<typeof getScraperOverviewStats>;
}> {
  const initialState = getRotationState();
  const targetIdx = initialState.curated_target_index % CURATED_OEM_SCRAPE_TARGETS.length;
  const baseTarget = CURATED_OEM_SCRAPE_TARGETS[targetIdx];

  const overrideQ = typeof options?.overrideQuery === 'string' ? options.overrideQuery.trim() : '';
  const ov = options?.overrideVehicle;
  const activeTarget: CuratedAutoScrapeTarget = overrideQ
    ? {
        ...baseTarget,
        target_id: `custom-${slugFilePart(overrideQ) || 'target'}`,
        label: overrideQ.slice(0, 90),
        query: overrideQ,
        make: ov?.make?.trim() || baseTarget.make,
        model: ov?.model?.trim() || baseTarget.model,
        year: typeof ov?.year === 'number' && Number.isFinite(ov.year) ? ov.year : baseTarget.year,
        engine_code: ov?.engine_code?.trim() || baseTarget.engine_code,
      }
    : baseTarget;

  const orderedModels = buildOrderedFreeTierRotationOrder(initialState.ai_rotation_index);
  const primaryCandidate = orderedModels[0];

  const gatewayCheck = evaluateUnifiedGatewayExecution({
    modelId: primaryCandidate.model,
    prompt: activeTarget.query,
    actor: 'scraper:one-click',
  });
  if (!gatewayCheck.allowed) {
    throw new Error(
      gatewayCheck.error ||
        'One-Button Auto-Scraper blocked by Gemini Free-Tier Gateway policy.'
    );
  }

  const stage1RoutePlan = selectFreeTierRoutes(
    primaryCandidate.model,
    orderedModels.slice(1).map((m) => m.model)
  );
  if (stage1RoutePlan.allInCooldown || stage1RoutePlan.candidates.length === 0) {
    throw new Error(
      `Free-tier Gemini AI rotation pool is cooling down (retry in ~${stage1RoutePlan.earliestRetryAfterSec || 30}s).`
    );
  }

  const maxSources = Math.max(2, Math.min(10, Number(options?.maxSources) || 6));
  const autoQueueOemUrls = options?.autoQueueOemUrls !== false;

  const runId = `auto1c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const archiveId = `json_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const startedAtIso = new Date().toISOString();
  const searchPrompt = buildOneClickSearchPrompt(activeTarget);
  const tokenStages: TokenUsageBreakdown[] = [];
  const modelsTried: string[] = [];

  // Stage 0. Pre-flight exact token count (non-billed) — cursor advances only once Stage 1 executes
  const firstRoute = stage1RoutePlan.candidates[0];
  let stage1ModelUsed = firstRoute.model;
  let stage1Text = '';
  let searchQueriesExecuted: string[] = [activeTarget.query];
  let discoveredSources: AutoSearchDiscoveredSource[] = [];
  let stage1Error: Error | null = null;
  const modelDefById = new Map(DESIGNATED_FREE_TIER_SCRAPER_MODELS.map((m) => [m.model, m]));

  const preStart = Date.now();
  let preflightTokens = estimateTokensDeterministic(searchPrompt);
  let preflightSource: 'gemini_count_tokens_api' | 'deterministic_bpe_estimate' =
    'deterministic_bpe_estimate';
  try {
    const countAi = getGeminiClientForApiKey(firstRoute.apiKey);
    const countRes = await countAi.models.countTokens({
      model: firstRoute.model,
      contents: searchPrompt,
    });
    if (typeof countRes.totalTokens === 'number' && countRes.totalTokens > 0) {
      preflightTokens = Math.trunc(countRes.totalTokens);
      preflightSource = 'gemini_count_tokens_api';
    }
  } catch {
    // Keep deterministic fallback
  }
  tokenStages.push(
    buildPreflightTokenCount({
      totalTokens: preflightTokens,
      model: firstRoute.model,
      accountingSource: preflightSource,
      latencyMs: Date.now() - preStart,
    })
  );

  // Stage 1: Live Web Search Grounding with Free-Tier AI Rotation & Multi-Key Failover
  let stage1Attempted = false;
  try {
    for (let i = 0; i < stage1RoutePlan.candidates.length; i++) {
      const route = stage1RoutePlan.candidates[i];
      if (isProhibitedPaidModel(route.model)) continue;
      stage1Attempted = true;
    modelsTried.push(route.model);
    const stage1Start = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 25_000);
    recordRouteAttemptStart(route);

    try {
      const routeAi = getGeminiClientForApiKey(route.apiKey);
      const modelDef = modelDefById.get(route.model);
      const config: Record<string, unknown> = {
        abortSignal: controller.signal,
        tools: [{ googleSearch: {} }],
        systemInstruction:
          'You are an automotive OEM technical research engine. Search authoritative OEM portals, service manuals, and technical databases for exact electrical specifications, ECU pinouts, sensor specs, oscilloscope waveforms, and OBD-II DTC procedures. Clearly note source authority (OEM vs Aftermarket vs Unverified). Never fabricate placeholder values.',
      };
      if (modelDef?.supports_thinking_low) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const stage1Response = await Promise.race([
        routeAi.models.generateContent({
          model: route.model,
          contents: searchPrompt,
          config,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new Error(`One-button search timed out on ${route.model}`)),
            { once: true }
          );
        }),
      ]);

      const stage1Latency = Date.now() - stage1Start;
      stage1Text = (stage1Response.text ?? '').trim();
      stage1ModelUsed = route.model;

      const stage1Usage = extractExactUsageFromGeminiResponse({
        stage: 'web_search_grounding',
        model: route.model,
        usageMetadata: stage1Response.usageMetadata as GeminiUsageMetadataLike | undefined,
        fallbackInputText: searchPrompt,
        fallbackOutputText: stage1Text,
        latencyMs: stage1Latency,
      });
      tokenStages.push(stage1Usage);
      recordScraperTokenBreakdown({
        runId,
        query: activeTarget.query,
        breakdown: stage1Usage,
        incrementRunCount: true,
      });
      recordRouteSuccess(route, stage1Usage.total_tokens);
      recordUnifiedGatewayOutcome({
        modelId: route.model,
        actor: 'scraper:one-click',
        outcome: 'ALLOWED',
        detail: `One-button Stage 1 search succeeded (${route.keyId}).`,
      });

      const candidateMeta = stage1Response.candidates?.[0]?.groundingMetadata as
        | {
            webSearchQueries?: string[];
            groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
          }
        | undefined;
      if (Array.isArray(candidateMeta?.webSearchQueries) && candidateMeta.webSearchQueries.length > 0) {
        searchQueriesExecuted = candidateMeta.webSearchQueries.filter(Boolean);
      }
      discoveredSources = await sanitizeDiscoveredGroundingUrls(
        Array.isArray(candidateMeta?.groundingChunks) ? candidateMeta.groundingChunks : [],
        maxSources
      );

      stage1Error = null;
      break;
    } catch (err) {
      const classified = classifyGeminiError(err, controller.signal.aborted);
      const failure = recordRouteFailure(
        route,
        classified,
        Date.now(),
        stage1RoutePlan.candidates.length - 1 - i
      );
      stage1Error = err instanceof Error ? err : new Error(classified.userMessage);
      if (!failure.shouldTryNextRoute) {
        break;
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }
  } finally {
    if (stage1Attempted) {
      advanceRotationState({
        advanceModel: true,
        advanceTarget: !overrideQ,
      });
    }
  }

  if (stage1Error) {
    throw new Error(
      `All designated free-tier AI models in rotation failed during automated web search (${modelsTried.join(' -> ')}): ${stage1Error.message}`
    );
  }

  // Optionally auto-queue OEM-authorized discovered URLs
  const queuedJobIds: string[] = [];
  if (autoQueueOemUrls) {
    for (const src of discoveredSources) {
      if (src.oem_authorized) {
        const job = enqueueScrapeJob({
          url: src.url,
          extractMode: 'all_categories',
          sourceTier: src.source_tier,
        });
        src.queued_job_id = job.job_id;
        queuedJobIds.push(job.job_id);
      }
    }
  }

  // Stage 2: Strict JSON Schema Extraction with 3-Category Classification
  const sourceCatalogText = discoveredSources
    .map(
      (s, i) =>
        `[${i + 1}] ${s.title} | ${s.url} | domain=${s.domain} | oem_allowlisted=${s.oem_authorized ? 'YES' : 'NO'}`
    )
    .join('\n');

  const stage2Prompt = [
    'Convert the grounded automotive technical findings below into strictly structured JSON records.',
    `Target Vehicle: ${activeTarget.make} ${activeTarget.model} (${activeTarget.year}) — Engine: ${activeTarget.engine_code}`,
    `Original Query: ${activeTarget.query}`,
    `Mandatory Note to preserve context: ${INFORMATION_DUPLICATION_NOTE}`,
    sourceCatalogText ? `Discovered Web Sources:\n${sourceCatalogText}` : null,
    'Grounded Research Findings:',
    stage1Text.slice(0, 12_000),
    'Classification rules:',
    '- Set "information_category" to "OEM" for official OEM portals, factory repair manuals, or allowlisted OEM domains.',
    '- Set "information_category" to "Aftermarket information" for Tier-1 aftermarket technical references (Bosch, Denso, PicoAuto, Mitchell, AllData, NGK, etc.).',
    '- Set "information_category" to "Unverified" for forum, blog, or unconfirmed general web references.',
    'Omit placeholder values (no TBD, N/A, Unknown, or P0000). Extract 2 to 6 rich technical records.',
  ]
    .filter(Boolean)
    .join('\n\n');

  // Prefer the same healthy model that succeeded in Stage 1, with multi-key rotation failover across remaining free-tier models
  const stage2FallbackModelIds = orderedModels
    .map((m) => m.model)
    .filter((id) => id !== stage1ModelUsed);
  const stage2RoutePlan = selectFreeTierRoutes(stage1ModelUsed, stage2FallbackModelIds);

  let summary = stage1Text.slice(0, 420) || `Completed automated scrape for ${activeTarget.label}.`;
  let savedRecords: AutomotiveScraperRecord[] = [];
  let quarantinedItems: QuarantineItem[] = [];
  let duplicateCount = 0;
  let stage2ErrorMsg: string | null = null;
  let stage2ModelUsed = stage1ModelUsed;

  for (let i = 0; i < stage2RoutePlan.candidates.length; i++) {
    const route = stage2RoutePlan.candidates[i];
    if (isProhibitedPaidModel(route.model)) continue;

    const stage2Start = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 25_000);
    recordRouteAttemptStart(route);

    try {
      const routeAi = getGeminiClientForApiKey(route.apiKey);
      const modelDef = modelDefById.get(route.model);
      const config: Record<string, unknown> = {
        abortSignal: controller.signal,
        responseMimeType: 'application/json',
        responseSchema: ONE_CLICK_EXTRACTION_SCHEMA,
        systemInstruction:
          'You convert grounded automotive electrical specifications into strict JSON records across 7 technical categories and classify every item as "OEM", "Aftermarket information", or "Unverified". Never invent placeholder values.',
      };
      if (modelDef?.supports_thinking_low) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const stage2Response = await Promise.race([
        routeAi.models.generateContent({
          model: route.model,
          contents: stage2Prompt,
          config,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new Error(`One-button Stage 2 extraction timed out on ${route.model}`)),
            { once: true }
          );
        }),
      ]);

      const stage2Latency = Date.now() - stage2Start;
      const stage2RawJson = (stage2Response.text ?? '{}').trim();
      stage2ModelUsed = route.model;

      const stage2Usage = extractExactUsageFromGeminiResponse({
        stage: 'structured_extraction',
        model: route.model,
        usageMetadata: stage2Response.usageMetadata as GeminiUsageMetadataLike | undefined,
        fallbackInputText: stage2Prompt,
        fallbackOutputText: stage2RawJson,
        latencyMs: stage2Latency,
      });
      tokenStages.push(stage2Usage);
      recordScraperTokenBreakdown({
        runId,
        query: activeTarget.query,
        breakdown: stage2Usage,
        incrementRunCount: false,
      });

      const parsedJson = JSON.parse(stage2RawJson) as {
        executive_summary?: string;
        records?: Array<Record<string, unknown>>;
      };

      if (typeof parsedJson.executive_summary === 'string' && parsedJson.executive_summary.trim()) {
        summary = parsedJson.executive_summary.trim().slice(0, 600);
      }

      const rawRecords = Array.isArray(parsedJson.records) ? parsedJson.records : [];
      const canonicalRecords = mapAiExtractedRecordsToCanonical(
        rawRecords as Parameters<typeof mapAiExtractedRecordsToCanonical>[0],
        {
          query: activeTarget.query,
          vehicleMake: activeTarget.make,
          vehicleModel: activeTarget.model,
          vehicleYear: activeTarget.year,
          engineCode: activeTarget.engine_code,
          discoveredSources,
        }
      );

      // Map explicit information_category hints returned by Stage 2 AI
      const categoryHintsByRecordId = new Map<string, string>();
      canonicalRecords.forEach((rec, idx) => {
        const rawHint = rawRecords[idx]?.information_category;
        if (typeof rawHint === 'string' && rawHint.trim()) {
          categoryHintsByRecordId.set(rec.record_id, rawHint.trim());
        }
      });

      const authorizedUrls = new Set(
        discoveredSources.filter((s) => s.oem_authorized).map((s) => s.url.toLowerCase())
      );

      // Compare against existing local DB records BEFORE inserting so duplicates are accurately flagged
      const existingBeforeIngest = listScraperRecords();
      const annotation = annotateRecordsWithCategoryAndDuplication(
        canonicalRecords,
        existingBeforeIngest,
        {
          authorizedUrls,
          categoryHintsByRecordId,
        }
      );
      duplicateCount = annotation.duplicateCount;

      const ingested = ingestExtractedCandidates(
        annotation.annotatedRecords,
        discoveredSources[0]?.url ?? `https://search.local/one-click/${runId}`,
        { sourceRunId: runId, skipBackgroundDuplicateCheck: true }
      );
      savedRecords = ingested.savedRecords;
      quarantinedItems = ingested.quarantinedItems;

      if (savedRecords.length > 0) {
        const bgFlags = await scheduleBackgroundDuplicateCheck(savedRecords, {
          sourceRunId: runId,
          existingBaseline: existingBeforeIngest,
        });
        duplicateCount = Math.max(duplicateCount, bgFlags.length);
      }

      recordRouteSuccess(route, stage2Usage.total_tokens);
      recordUnifiedGatewayOutcome({
        modelId: route.model,
        actor: 'scraper:one-click',
        outcome: 'ALLOWED',
        detail: `One-button Stage 2 extraction succeeded (${route.keyId}).`,
      });
      stage2ErrorMsg = null;
      break;
    } catch (err) {
      const classified = classifyGeminiError(err, controller.signal.aborted);
      const failure = recordRouteFailure(
        route,
        classified,
        Date.now(),
        stage2RoutePlan.candidates.length - 1 - i
      );
      stage2ErrorMsg = err instanceof Error ? err.message : classified.userMessage;
      if (!failure.shouldTryNextRoute) {
        break;
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  const completedAtIso = new Date().toISOString();
  const tokenTotals = sumBilledTokenBreakdowns(tokenStages);

  // Convert run & categorized records into a structured JSON Archive file stamped with "information duplication"
  const archiveDocument = buildJsonArchiveDocument({
    archiveId,
    runId,
    generatedAt: completedAtIso,
    automationMode: 'one_button_free_tier_rotation',
    rotatedFreeTierAi: stage2ModelUsed,
    fallbackModelsTried: Array.from(new Set(modelsTried)),
    target: {
      target_id: activeTarget.target_id,
      label: activeTarget.label,
      query: activeTarget.query,
      make: activeTarget.make,
      model: activeTarget.model,
      year: activeTarget.year,
      engine_code: activeTarget.engine_code,
    },
    summary,
    records: savedRecords,
    discoveredSources,
    tokenTotals,
    tokenStages,
  });

  const dateSlug = completedAtIso.slice(0, 10);
  const vehicleSlug = slugFilePart(`${activeTarget.make}_${activeTarget.model}_${activeTarget.engine_code}`);
  const filename = `autoelectric_${vehicleSlug || 'oem'}_${dateSlug}_${archiveId}.json`;

  const storedArchive = saveJsonArchive(
    {
      archive_id: archiveId,
      run_id: runId,
      filename,
      created_at: completedAtIso,
      target_id: activeTarget.target_id,
      target_label: activeTarget.label,
      query: activeTarget.query,
      rotated_model: stage2ModelUsed,
      fallback_models_tried: Array.from(new Set(modelsTried)),
      note: INFORMATION_DUPLICATION_NOTE,
      category_counts: archiveDocument.category_counts,
      duplicate_count: duplicateCount,
      saved_record_ids: savedRecords.map((r) => r.record_id),
      quarantined_count: quarantinedItems.length,
      token_totals: tokenTotals,
    },
    archiveDocument
  );

  advanceRotationState({
    incrementRuns: true,
    runTimestamp: completedAtIso,
  });

  const finalRun: AutoSearchRunResult = {
    run_id: runId,
    query: activeTarget.query,
    vehicle_context: {
      make: activeTarget.make,
      model: activeTarget.model,
      year: activeTarget.year,
      engine_code: activeTarget.engine_code,
    },
    extract_mode: 'all_categories',
    target_record_type: 'all_categories',
    status: stage2ErrorMsg ? 'partial' : 'completed',
    summary,
    search_queries_executed: searchQueriesExecuted,
    discovered_sources: discoveredSources,
    saved_record_ids: savedRecords.map((r) => r.record_id),
    quarantined_count: quarantinedItems.length,
    queued_job_ids: queuedJobIds,
    token_stages: tokenStages,
    token_totals: tokenTotals,
    token_budget: null,
    error_message: stage2ErrorMsg,
    started_at: startedAtIso,
    completed_at: completedAtIso,
    automation_mode: 'one_button_free_tier_rotation',
    rotated_model: stage2ModelUsed,
    fallback_models_tried: Array.from(new Set(modelsTried)),
    duplication_note: INFORMATION_DUPLICATION_NOTE,
    category_counts: archiveDocument.category_counts,
    duplicate_count: duplicateCount,
    json_archive_id: storedArchive.archive_id,
    json_archive_filename: storedArchive.filename,
  };

  saveAutoSearchRun(finalRun);

  return {
    run: finalRun,
    archive: storedArchive,
    document: archiveDocument,
    savedRecords,
    quarantinedItems,
    rotationStatus: getAutoScraperRotationStatus(),
    tokenLedger: getTokenLedger(),
    overview: getScraperOverviewStats(),
  };
}
