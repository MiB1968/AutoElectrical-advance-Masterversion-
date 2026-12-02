/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

process.env.NODE_ENV = 'test';

import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

import { parseBulkUrlsInput } from '../../utils/scraper/bulkUrlParser';
import {
  formatMeasurementForDisplay,
  normalizeSpecValue,
  parseAutomotiveMeasurement,
} from '../../utils/scraper/unitNormalizer';
import { validateScraperRecord } from '../../utils/scraper/placeholderGuard';
import { classifyRecordTrust } from '../../utils/scraper/contentClassifier';
import {
  assertSafePublicUrl,
  extractTechnicalRecordsFromContent,
  ingestExtractedCandidates,
  isPathAllowedByRobots,
  isPrivateOrReservedIp,
  parseRobotsTxt,
} from '../../server/scraperPlugin/scraperEngine';
import {
  buildCompiledCsvZipBuffer,
  compileCsvDatabaseInMemory,
  escapeCsvCell,
  previewCompiledCsvFile,
} from '../../server/scraperPlugin/csvExportService';
import {
  buildPreflightTokenCount,
  checkTokenBudget,
  createEmptyTokenLedger,
  estimateTokensDeterministic,
  exportTokenLedgerToCsv,
  extractExactUsageFromGeminiResponse,
  recordTokenBreakdownInLedger,
  sumBilledTokenBreakdowns,
} from '../../utils/scraper/tokenCounter';
import {
  buildAutomatedSearchPrompt,
  mapAiExtractedRecordsToCanonical,
  sanitizeDiscoveredGroundingUrls,
} from '../../server/scraperPlugin/autoSearchService';
import {
  annotateRecordsWithCategoryAndDuplication,
  buildJsonArchiveDocument,
  classifyInformationCategory,
} from '../../utils/scraper/informationClassifier';
import {
  buildOrderedFreeTierRotationOrder,
  CURATED_OEM_SCRAPE_TARGETS,
  DESIGNATED_FREE_TIER_SCRAPER_MODELS,
  getAutoScraperRotationStatus,
  skipToNextCuratedTarget,
} from '../../server/scraperPlugin/oneClickAutoScraper';
import { isProhibitedPaidModel } from '../../server/services/geminiFreeTierGateway';
import {
  compareScraperRecordsSimilarity,
  computeScraperAnalytics,
  DEFAULT_SIMILARITY_THRESHOLD,
  findPotentialDuplicatesForBatch,
} from '../../utils/scraper/contentSimilarity';
import {
  listHydratedDuplicateFlags,
  scheduleBackgroundDuplicateCheck,
} from '../../server/scraperPlugin/duplicateCheckerService';
import {
  deleteAutoSearchRunById,
  getJsonArchiveById,
  getScraperOverviewStats,
  getTokenLedger,
  isValidArchiveId,
  listJsonArchives,
  listPaginatedAutoSearchRuns,
  listQuarantineItems,
  listScraperRecords,
  recordScraperTokenBreakdown,
  resetScraperStoreForTests,
  resetTokenLedger,
  resolveDuplicateSimilarityFlag,
  resolveSafeJsonArchiveFilePath,
  saveJsonArchive,
  updateQuarantineItem,
  upsertScraperRecord,
} from '../../server/scraperPlugin/scraperStore';
import { INITIAL_SCRAPER_RECORDS } from '../../data/scraperPluginSeed';
import {
  INFORMATION_DUPLICATION_NOTE,
  type AutomotiveScraperRecord,
} from '../../types/scraperPlugin';

test('bulkUrlParser: parses RFC 4180 multi-column CSV, deduplicates, and flags invalid rows', () => {
  const csv = [
    'brand,documentation_url,notes',
    'Toyota,"https://charm.li/Toyota/2020/Corolla/ECM","Main, pinout"',
    'Toyota,https://charm.li/Toyota/2020/Corolla/ECM,Duplicate inside batch',
    'Honda,https://nhtsa.gov/vehicle/2020/HONDA/CIVIC,Already in queue',
    'Bad,ftp://192.168.1.1/internal,Invalid protocol',
    'Pico,https://picoauto.com/library/automotive-guided-tests/can-bus,Valid waveform',
  ].join('\n');

  const result = parseBulkUrlsInput(csv, {
    existingQueueUrls: new Set(['https://nhtsa.gov/vehicle/2020/honda/civic']),
    selectedColumnIndex: 1,
  });

  assert.equal(result.isMultiColumnCsv, true);
  assert.equal(result.validUrls.length, 2);
  assert.ok(result.validUrls.includes('https://charm.li/Toyota/2020/Corolla/ECM'));
  assert.ok(
    result.validUrls.includes('https://picoauto.com/library/automotive-guided-tests/can-bus')
  );
  assert.equal(result.duplicates.length, 2);
  assert.equal(result.invalidEntries.length, 1);
});

test('unitNormalizer: converts kPa <-> psi, °C <-> °F, kΩ <-> Ω accurately in dual/si/imperial modes', () => {
  const pressure = parseAutomotiveMeasurement('300 kPa');
  assert.ok(pressure);
  assert.equal(pressure.si_unit, 'kPa');
  assert.ok(Math.abs(Number(pressure.imperial_value ?? 0) - 43.5) < 0.2);

  const temp = parseAutomotiveMeasurement('90 °C');
  assert.ok(temp);
  assert.equal(temp.si_value, 90);
  assert.ok(Math.abs(Number(temp.imperial_value ?? 0) - 194) < 0.2);

  const dualPressure = formatMeasurementForDisplay('300 kPa', 'dual');
  assert.ok(dualPressure.includes('300 kPa'));
  assert.ok(dualPressure.includes('psi'));

  const impTemp = formatMeasurementForDisplay('90 °C', 'imperial');
  assert.ok(impTemp.includes('194'));
  assert.ok(impTemp.includes('°F'));

  const normalized = normalizeSpecValue('2.2 kOhm');
  assert.ok(normalized);
  assert.equal(normalized.si_unit, 'Ω');
  assert.equal(normalized.imperial_unit, 'kΩ');
});

test('placeholderGuard: catches TBD, N/A, P0000, example.com and passes all clean OEM seed records', () => {
  const dirty = validateScraperRecord({
    ...INITIAL_SCRAPER_RECORDS[0],
    record_id: 'test-dirty',
    record_type: 'dtc_record',
    source: {
      ...INITIAL_SCRAPER_RECORDS[0].source,
      source_url: 'https://example.com/fake-dtc',
    },
    dtc_details: {
      obd2_code: 'P0000',
      manufacturer_code: null,
      description: 'TBD',
      possible_causes: ['N/A'],
      required_tools: [],
      repair_verification_procedure: [],
      related_components: [],
    },
  });
  assert.equal(dirty.valid, false);
  assert.ok(dirty.placeholderViolations.length + dirty.schemaErrors.length >= 2);

  for (const seedRec of INITIAL_SCRAPER_RECORDS) {
    const check = validateScraperRecord(seedRec);
    assert.equal(
      check.valid,
      true,
      `Seed record ${seedRec.record_id} failed validation: ${JSON.stringify(check)}`
    );
  }
});

test('contentClassifier: classifies authorized OEM sources as OEM Verified and low-trust sources accordingly', () => {
  const oemResult = classifyRecordTrust(INITIAL_SCRAPER_RECORDS[0]);
  assert.equal(oemResult.tier, 'OEM Verified');
  assert.ok(oemResult.score >= 80);

  const forumResult = classifyRecordTrust({
    ...INITIAL_SCRAPER_RECORDS[0],
    source: {
      ...INITIAL_SCRAPER_RECORDS[0].source,
      source_url: 'https://random-forum.net/post/123',
      source_tier: 'ai_interpretation',
    },
    data_quality: {
      ...INITIAL_SCRAPER_RECORDS[0].data_quality,
      verification_status: 'unverified',
      confidence_score: 0.35,
    },
  });
  assert.notEqual(forumResult.tier, 'OEM Verified');
});

test('scraperEngine: blocks private/loopback/metadata IP ranges and enforces robots.txt disallow rules', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.25'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:7f00:1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:a00:1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:c0a8:101'), true);
  assert.equal(isPrivateOrReservedIp('198.51.100.8'), true);
  assert.equal(isPrivateOrReservedIp('203.0.113.8'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);

  await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1/admin'));
  await assert.rejects(() => assertSafePublicUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() =>
    assertSafePublicUrl('http://localhost:3000/api/scraper-plugin/overview')
  );
  await assert.rejects(() => assertSafePublicUrl('file:///etc/passwd'));

  const robots = parseRobotsTxt(`
User-agent: *
Disallow: /private/
Allow: /private/public-spec
Crawl-delay: 3
  `);
  assert.equal(robots.crawlDelay, 3);
  assert.equal(isPathAllowedByRobots('/private/secret', robots), false);
  assert.equal(isPathAllowedByRobots('/private/public-spec/doc', robots), true);
  assert.equal(isPathAllowedByRobots('/toyota/corolla', robots), true);
});

test('scraperEngine + store: extracts HTML pinout & DTC, validates quarantine repair & promotion', () => {
  resetScraperStoreForTests();

  const html = `
    <h2>Toyota Corolla 2019 2ZR-FE Denso ECM Pinout</h2>
    <table>
      <tr><th>Pin</th><th>Function</th><th>Signal</th><th>Voltage</th><th>Wire</th></tr>
      <tr><td>A14</td><td>CKP+ Crankshaft Position</td><td>Inductive AC</td><td>1.8 - 6.5 V</td><td>BLK/WHT</td></tr>
      <tr><td>A15</td><td>CKP- Shield Ground</td><td>Ground</td><td>0.02 V</td><td>BRN</td></tr>
    </table>
    <p>DTC P0340: Camshaft Position Sensor A Circuit Bank 1. Reference voltage 5.0 V at 25 °C.</p>
  `;

  const extracted = extractTechnicalRecordsFromContent({
    rawContent: html,
    sourceUrl: 'https://charm.li/Toyota/2019/Corolla/ECM',
    documentTitle: 'Toyota Corolla 2ZR-FE ECM Pinout',
    sourceTier: 'oem_verified',
    extractMode: 'all_categories',
  });

  assert.ok(extracted.length >= 2, 'Expected both ECU pinout table and DTC record to be extracted');
  const ingestion = ingestExtractedCandidates(
    extracted,
    'https://charm.li/Toyota/2019/Corolla/ECM'
  );
  assert.ok(ingestion.savedRecords.length >= 2);

  // Verify quarantine repair + promotion workflow on seeded pending MAF placeholder item
  const pending = listQuarantineItems('pending')[0];
  assert.ok(pending, 'Expected seeded pending quarantine item');

  const repaired = structuredClone(pending.payload) as unknown as AutomotiveScraperRecord;
  repaired.technical_specifications.signal_voltage = '0.75 V idle – 4.10 V WOT';

  const check = validateScraperRecord(repaired);
  assert.equal(check.valid, true, `Repaired quarantine item failed validation: ${JSON.stringify(check)}`);

  const { record } = upsertScraperRecord(repaired);
  pending.status = 'promoted';
  pending.promoted_record_id = record.record_id;
  updateQuarantineItem(pending);
  assert.equal(listQuarantineItems('promoted').length >= 1, true);
});

test('csvExportService: compiles Brand/Manufacturer/Model/Year CSV tree, neutralizes formula injection, and builds valid ZIP', async () => {
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('+12V'), "'+12V");
  assert.equal(escapeCsvCell('12.5 V'), '12.5 V');

  const compiled = compileCsvDatabaseInMemory(INITIAL_SCRAPER_RECORDS);
  assert.ok(compiled.filesByPath.has('global_master_index.csv'));
  assert.ok(compiled.filesByPath.size >= 6);

  const preview = previewCompiledCsvFile(INITIAL_SCRAPER_RECORDS, 'global_master_index.csv');
  assert.ok(preview);
  assert.ok(preview.headers.includes('brand'));
  assert.equal(preview.total_rows, INITIAL_SCRAPER_RECORDS.length);

  // Path traversal must return null (rejected safely)
  assert.equal(previewCompiledCsvFile(INITIAL_SCRAPER_RECORDS, '../../etc/passwd'), null);

  const zipBuf = await buildCompiledCsvZipBuffer(INITIAL_SCRAPER_RECORDS);
  const zip = await JSZip.loadAsync(zipBuf);
  const entries = Object.keys(zip.files);
  assert.ok(entries.includes('global_master_index.csv'));
  assert.ok(entries.some((p) => p.endsWith('ecu_pinout.csv')));
});

test('tokenCounter: extracts exact Gemini usageMetadata including thinking and tool-use tokens without undercounting', () => {
  const stage1 = extractExactUsageFromGeminiResponse({
    usageMetadata: {
      promptTokenCount: 312,
      candidatesTokenCount: 640,
      thoughtsTokenCount: 185,
      toolUsePromptTokenCount: 410,
      cachedContentTokenCount: 50,
      // Intentionally lower than component sum to verify reconciliation never undercounts
      totalTokenCount: 952,
    },
    model: 'gemini-4-hydrogen',
    stage: 'web_search_grounding',
    latencyMs: 842,
  });

  assert.equal(stage1.accounting_source, 'gemini_usage_metadata');
  assert.equal(stage1.prompt_tokens, 312);
  assert.equal(stage1.candidates_tokens, 640);
  assert.equal(stage1.thoughts_tokens, 185);
  assert.equal(stage1.tool_use_prompt_tokens, 410);
  assert.equal(stage1.cached_content_tokens, 50);
  // 312 + 640 + 185 + 410 = 1547 (> 952)
  assert.equal(stage1.total_tokens, 1547);

  const preflight = buildPreflightTokenCount({
    totalTokens: 312,
    model: 'gemini-4-hydrogen',
    accountingSource: 'gemini_count_tokens_api',
    latencyMs: 45,
  });

  const stage2 = extractExactUsageFromGeminiResponse({
    usageMetadata: {
      promptTokenCount: 1100,
      candidatesTokenCount: 480,
      thoughtsTokenCount: 90,
      totalTokenCount: 1670,
    },
    model: 'gemini-4-hydrogen',
    stage: 'structured_extraction',
    latencyMs: 615,
  });

  // Preflight count must NOT be double-counted into billed totals
  const billedTotals = sumBilledTokenBreakdowns([preflight, stage1, stage2]);
  assert.equal(billedTotals.prompt_tokens, 1412);
  assert.equal(billedTotals.candidates_tokens, 1120);
  assert.equal(billedTotals.thoughts_tokens, 275);
  assert.equal(billedTotals.tool_use_prompt_tokens, 410);
  assert.equal(billedTotals.total_tokens, 1547 + 1670);

  // Fallback deterministic tokenizer works when usageMetadata is absent
  const fallback = extractExactUsageFromGeminiResponse({
    usageMetadata: undefined,
    model: 'gemini-4-hydrogen',
    stage: 'manual_ai_extraction',
    latencyMs: 120,
    fallbackInputText: 'Toyota Corolla 2ZR-FE Pin A14 CKP+ 1.85 kOhm',
    fallbackOutputText: '{"records":[]}',
  });
  assert.equal(fallback.accounting_source, 'deterministic_bpe_estimate');
  assert.ok(fallback.prompt_tokens >= estimateTokensDeterministic('Toyota Corolla'));
  assert.equal(fallback.total_tokens, fallback.prompt_tokens + fallback.candidates_tokens);
});

test('tokenCounter + scraperStore: maintains exact ledger invariants, budget enforcement, and safe CSV export', () => {
  resetScraperStoreForTests();

  const b1 = extractExactUsageFromGeminiResponse({
    usageMetadata: {
      promptTokenCount: 250,
      candidatesTokenCount: 500,
      thoughtsTokenCount: 100,
      toolUsePromptTokenCount: 300,
      totalTokenCount: 1150,
    },
    model: 'gemini-4-hydrogen',
    stage: 'web_search_grounding',
    latencyMs: 500,
  });
  const b2 = extractExactUsageFromGeminiResponse({
    usageMetadata: {
      promptTokenCount: 900,
      candidatesTokenCount: 350,
      thoughtsTokenCount: 50,
      totalTokenCount: 1300,
    },
    model: 'gemini-4-hydrogen',
    stage: 'structured_extraction',
    latencyMs: 420,
  });

  // Preflight must leave ledger unchanged
  const pre = buildPreflightTokenCount({
    totalTokens: 250,
    model: 'gemini-4-hydrogen',
    accountingSource: 'gemini_count_tokens_api',
    latencyMs: 30,
  });
  let ledger = createEmptyTokenLedger();
  ledger = recordTokenBreakdownInLedger(ledger, { runId: 'r1', query: '=HYPERLINK("evil")', breakdown: pre });
  assert.equal(ledger.grand_total_tokens, 0);

  recordScraperTokenBreakdown({
    runId: 'run-1',
    query: '=CMD() Toyota 2ZR-FE pinout',
    breakdown: b1,
    incrementRunCount: true,
  });
  recordScraperTokenBreakdown({
    runId: 'run-1',
    query: '=CMD() Toyota 2ZR-FE pinout',
    breakdown: b2,
    incrementRunCount: false,
  });

  const persisted = getTokenLedger();
  assert.equal(persisted.total_runs, 1);
  assert.equal(persisted.total_api_calls, 2);
  assert.equal(persisted.grand_total_tokens, 2450);

  const modelSum = Object.values(persisted.by_model).reduce((acc, m) => acc + m.total_tokens, 0);
  const stageSum = Object.values(persisted.by_stage).reduce((acc, s) => acc + s.total_tokens, 0);
  assert.equal(modelSum, persisted.grand_total_tokens);
  assert.equal(stageSum, persisted.grand_total_tokens);

  const overview = getScraperOverviewStats();
  assert.equal(overview.ai_total_tokens, 2450);
  assert.equal(overview.ai_thoughts_tokens, 150);
  assert.equal(overview.ai_tool_tokens, 300);

  const budgetDeny = checkTokenBudget({
    spentTokens: 2450,
    projectedNextCallTokens: 1600,
    maxTokenBudget: 4000,
  });
  assert.equal(budgetDeny.allowed, false);
  assert.equal(budgetDeny.remaining, 1550);

  const csv = exportTokenLedgerToCsv(persisted);
  assert.ok(csv.includes('prompt_tokens,candidates_tokens,thoughts_tokens,tool_use_prompt_tokens'));
  assert.ok(csv.includes("'=CMD() Toyota 2ZR-FE pinout"), 'CSV formula injection must be neutralized');

  const cleared = resetTokenLedger();
  assert.equal(cleared.grand_total_tokens, 0);
  assert.equal(cleared.recent_events.length, 0);
});

test('autoSearchService: sanitizes grounding URLs against SSRF, maps AI records cleanly, and enforces anti-placeholder guard', async () => {
  const prompt = buildAutomatedSearchPrompt({
    query: 'Toyota Corolla 2ZR-FE CKP resistance',
    vehicleMake: 'Toyota',
    vehicleModel: 'Corolla',
    vehicleYear: 2019,
    engineCode: '2ZR-FE',
  });
  assert.ok(prompt.includes('2ZR-FE'));
  assert.ok(prompt.includes('Do NOT invent placeholder values'));

  const sources = await sanitizeDiscoveredGroundingUrls(
    [
      { web: { uri: 'https://charm.li/Toyota/2019/Corolla/ECM', title: 'Charm Toyota Manual' } },
      { web: { uri: 'https://charm.li/Toyota/2019/Corolla/ECM', title: 'Duplicate' } },
      { web: { uri: 'http://127.0.0.1:8080/internal', title: 'SSRF Loopback' } },
      { web: { uri: 'http://169.254.169.254/latest/meta-data/', title: 'SSRF Metadata' } },
      { web: { uri: 'javascript:alert(1)', title: 'XSS Scheme' } },
      { web: { uri: 'https://picoauto.com/library/automotive-guided-tests/crankshaft-sensor', title: 'PicoAuto CKP' } },
    ],
    6
  );

  assert.equal(sources.length, 2);
  assert.equal(sources[0].domain, 'charm.li');
  assert.equal(sources[0].oem_authorized, true);
  assert.equal(sources[1].domain, 'picoauto.com');

  const mapped = mapAiExtractedRecordsToCanonical(
    [
      {
        record_type: 'sensor_specification',
        manufacturer: 'Toyota',
        model: 'Corolla',
        year_start: 2019,
        engine_code: '2ZR-FE',
        component_name: 'Crankshaft Position Sensor (CKP)',
        resistance: '1.85 kOhm at 20 °C',
        operating_voltage: '5.0 V',
        source_url: 'https://charm.li/Toyota/2019/Corolla/ECM',
        confidence_score: 0.92,
      },
    ],
    {
      query: 'Toyota Corolla 2ZR-FE CKP resistance',
      discoveredSources: sources,
    }
  );

  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].source.source_tier, 'oem_verified');
  const valid = validateScraperRecord(mapped[0]);
  assert.equal(valid.valid, true, `Mapped record failed validation: ${JSON.stringify(valid)}`);
});

test('informationClassifier: buckets records into OEM, Aftermarket information, and Unverified with mandatory duplication note and flagging', () => {
  resetScraperStoreForTests();
  const existing = listScraperRecords();
  assert.ok(existing.length > 0);

  // Clone an existing record with a new record_id to simulate a duplicate match
  const duplicateOem = JSON.parse(JSON.stringify(existing[0]));
  duplicateOem.record_id = 'incoming-dup-oem-1';
  duplicateOem.source.source_tier = 'oem_verified';
  duplicateOem.source.source_url = 'https://techinfo.toyota.com/t3Portal/ecu-pinout';

  const aftermarketRec = JSON.parse(JSON.stringify(existing[0]));
  aftermarketRec.record_id = 'incoming-aftermarket-1';
  aftermarketRec.vehicle.manufacturer = 'Honda';
  aftermarketRec.vehicle.model = 'Civic';
  aftermarketRec.vehicle.engine_code = 'K20C2';
  aftermarketRec.component.name = 'Bosch Wideband O2 Sensor LSU 4.9';
  aftermarketRec.component.part_number = '0258017025';
  aftermarketRec.dtc_details = null;
  aftermarketRec.source.source_tier = 'aftermarket_reference';
  aftermarketRec.source.source_url = 'https://picoauto.com/library/o2-sensor';
  aftermarketRec.data_quality.confidence_score = 0.82;

  const unverifiedRec = JSON.parse(JSON.stringify(existing[0]));
  unverifiedRec.record_id = 'incoming-unverified-1';
  unverifiedRec.vehicle.manufacturer = 'Suzuki';
  unverifiedRec.vehicle.model = 'Jimny';
  unverifiedRec.vehicle.engine_code = 'K15B';
  unverifiedRec.component.name = 'Throttle Actuator Relay Forum Note';
  unverifiedRec.component.part_number = null;
  unverifiedRec.dtc_details = null;
  unverifiedRec.source.source_tier = 'generic_guidance';
  unverifiedRec.source.source_url = 'https://random-car-forum.example/thread/99';
  unverifiedRec.data_quality.verification_status = 'unverified';
  unverifiedRec.data_quality.confidence_score = 0.45;

  assert.equal(classifyInformationCategory(duplicateOem), 'OEM');
  assert.equal(classifyInformationCategory(aftermarketRec), 'Aftermarket information');
  assert.equal(classifyInformationCategory(unverifiedRec), 'Unverified');

  const annotated = annotateRecordsWithCategoryAndDuplication(
    [duplicateOem, aftermarketRec, unverifiedRec],
    existing
  );

  assert.deepEqual(annotated.categoryCounts, { oem: 1, aftermarket: 1, unverified: 1 });
  assert.equal(annotated.duplicateCount, 1);

  for (const rec of annotated.annotatedRecords) {
    assert.equal(rec.data_quality.duplication_note, INFORMATION_DUPLICATION_NOTE);
    assert.ok(rec.data_quality.notes?.includes(INFORMATION_DUPLICATION_NOTE));
  }

  assert.equal(annotated.annotatedRecords[0].data_quality.is_duplicate, true);
  assert.equal(annotated.annotatedRecords[0].data_quality.duplicate_of_record_id, existing[0].record_id);
  assert.equal(annotated.annotatedRecords[1].data_quality.is_duplicate, false);
  assert.equal(annotated.annotatedRecords[2].data_quality.is_duplicate, false);
});

test('jsonArchive + scraperStore: builds 3-category JSON archive stamped with information duplication and blocks path traversal', () => {
  resetScraperStoreForTests();
  const records = listScraperRecords().slice(0, 3);
  const annotated = annotateRecordsWithCategoryAndDuplication(
    records.map((r, i) => ({ ...JSON.parse(JSON.stringify(r)), record_id: `arch-rec-${i}` })),
    records
  );

  const doc = buildJsonArchiveDocument({
    archiveId: 'json_test_archive_01',
    runId: 'auto1c-test-1',
    generatedAt: new Date().toISOString(),
    automationMode: 'one_button_free_tier_rotation',
    rotatedFreeTierAi: 'gemini-4-hydrogen',
    fallbackModelsTried: ['gemini-4-hydrogen'],
    target: {
      target_id: CURATED_OEM_SCRAPE_TARGETS[0].target_id,
      label: CURATED_OEM_SCRAPE_TARGETS[0].label,
      query: CURATED_OEM_SCRAPE_TARGETS[0].query,
      make: CURATED_OEM_SCRAPE_TARGETS[0].make,
      model: CURATED_OEM_SCRAPE_TARGETS[0].model,
      year: CURATED_OEM_SCRAPE_TARGETS[0].year,
      engine_code: CURATED_OEM_SCRAPE_TARGETS[0].engine_code,
    },
    summary: 'Verified automated OEM scrape test.',
    records: annotated.annotatedRecords,
    discoveredSources: [],
    tokenTotals: {
      prompt_tokens: 400,
      candidates_tokens: 300,
      thoughts_tokens: 50,
      tool_use_prompt_tokens: 100,
      cached_content_tokens: 0,
      total_tokens: 850,
    },
    tokenStages: [],
  });

  assert.equal(doc.note, INFORMATION_DUPLICATION_NOTE);
  assert.ok(Array.isArray(doc.categories.OEM));
  assert.ok(Array.isArray(doc.categories['Aftermarket information']));
  assert.ok(Array.isArray(doc.categories.Unverified));
  assert.equal(doc.duplicate_count, 3);

  const saved = saveJsonArchive(
    {
      archive_id: doc.archive_id,
      run_id: doc.run_id,
      filename: 'autoelectric_test_archive.json',
      created_at: doc.generated_at,
      target_id: doc.target.target_id,
      target_label: doc.target.label,
      query: doc.target.query,
      rotated_model: doc.rotated_free_tier_ai,
      fallback_models_tried: doc.fallback_models_tried,
      note: INFORMATION_DUPLICATION_NOTE,
      category_counts: doc.category_counts,
      duplicate_count: doc.duplicate_count,
      saved_record_ids: annotated.annotatedRecords.map((r) => r.record_id),
      quarantined_count: 0,
      token_totals: doc.token_usage.totals,
    },
    doc
  );

  assert.ok(saved.file_size_bytes > 100);
  assert.equal(listJsonArchives().length, 1);
  const fetched = getJsonArchiveById('json_test_archive_01');
  assert.ok(fetched?.document);
  assert.equal(fetched?.document?.note, INFORMATION_DUPLICATION_NOTE);

  // Security: path traversal IDs must always be rejected
  assert.equal(isValidArchiveId('../etc/passwd'), false);
  assert.equal(isValidArchiveId('json_test/../../secret'), false);
  assert.equal(resolveSafeJsonArchiveFilePath('../etc/passwd'), null);
  assert.equal(getJsonArchiveById('../etc/passwd'), null);
});

test('oneClickAutoScraper: enforces free-tier-only AI rotation pool and rotates curated OEM targets', () => {
  resetScraperStoreForTests();
  assert.ok(DESIGNATED_FREE_TIER_SCRAPER_MODELS.length >= 2);
  for (const slot of DESIGNATED_FREE_TIER_SCRAPER_MODELS) {
    assert.equal(
      isProhibitedPaidModel(slot.model),
      false,
      `Paid/prohibited model ${slot.model} must never appear in free-tier rotation pool`
    );
  }

  const order0 = buildOrderedFreeTierRotationOrder(0);
  const order1 = buildOrderedFreeTierRotationOrder(1);
  assert.notEqual(order0[0].model, order1[0].model, 'Round-robin index must advance starting AI model');

  const before = getAutoScraperRotationStatus();
  assert.equal(before.curated_target_index, 0);
  const after = skipToNextCuratedTarget();
  assert.equal(after.curated_target_index, 1);
  assert.notEqual(after.next_target.target_id, before.next_target.target_id);
});

test('contentSimilarity: flags near-duplicates >= 75% similarity and ignores distinct components', () => {
  resetScraperStoreForTests();
  const existing = listScraperRecords();
  const base = existing[0];

  const nearDuplicate: AutomotiveScraperRecord = JSON.parse(JSON.stringify(base));
  nearDuplicate.record_id = 'sim-dup-candidate-01';
  nearDuplicate.source.source_url = 'https://techinfo.toyota.com/corolla-2zrfe-ecm-copy';
  nearDuplicate.component.name = `${base.component.name} (Service Bulletin Copy)`;

  const distinct: AutomotiveScraperRecord = JSON.parse(JSON.stringify(base));
  distinct.record_id = 'sim-distinct-candidate-02';
  distinct.record_type = 'oscilloscope_waveform';
  distinct.vehicle.manufacturer = 'Ford';
  distinct.vehicle.brand = 'Ford';
  distinct.vehicle.model = 'F-150';
  distinct.vehicle.engine_code = '3.5L EcoBoost';
  distinct.vehicle.ecu_manufacturer = 'Continental';
  distinct.vehicle.ecu_part_number = 'JL3A-12A650';
  distinct.component.name = 'Turbocharger Wastegate Solenoid PWM Actuator';
  distinct.component.part_number = 'BL3Z-9K378-A';
  distinct.component.component_type = 'Boost Control Solenoid';
  distinct.technical_specifications = {
    operating_voltage: '12.5 V DC',
    reference_voltage: null,
    resistance: '28.5 Ω at 20 °C',
    signal_voltage: '12 V PWM',
    frequency: '30 Hz',
    duty_cycle: '15% to 85%',
    waveform_type: 'Inductive Flyback Square Wave',
    measurement_conditions: 'Road load 2500 RPM',
  };
  distinct.pin_configuration = [];
  distinct.dtc_details = null;
  distinct.diagnostic_procedure = ['Measure boost pressure transducer vs commanded wastegate duty.'];
  distinct.failure_symptoms = ['Underboost DTC P0299'];

  const simNear = compareScraperRecordsSimilarity(nearDuplicate, base);
  const simDistinct = compareScraperRecordsSimilarity(distinct, base);

  assert.ok(
    simNear.score >= DEFAULT_SIMILARITY_THRESHOLD,
    `Expected near duplicate >= 0.75, got ${simNear.score}`
  );
  assert.ok(
    simDistinct.score < DEFAULT_SIMILARITY_THRESHOLD,
    `Expected distinct record < 0.75, got ${simDistinct.score}`
  );

  const flags = findPotentialDuplicatesForBatch([nearDuplicate, distinct], existing, {
    threshold: DEFAULT_SIMILARITY_THRESHOLD,
    sourceRunId: 'test-run-sim',
  });
  assert.equal(flags.length, 1);
  assert.equal(flags[0].new_record_id, nearDuplicate.record_id);
  assert.equal(flags[0].existing_record_id, base.record_id);
  assert.ok(flags[0].similarity_score >= 75);
});

test('backgroundDuplicateChecker: asynchronously flags post-scrape duplicates and supports side-by-side resolution', async () => {
  resetScraperStoreForTests();
  const baseline = [...listScraperRecords()];
  const clone: AutomotiveScraperRecord = JSON.parse(JSON.stringify(baseline[0]));
  clone.record_id = 'bg-dup-scraped-01';
  clone.source.source_url = 'https://charm.li/Toyota/2019/Corolla/ECM-duplicate';

  upsertScraperRecord(clone);
  const flags = await scheduleBackgroundDuplicateCheck([clone], {
    sourceRunId: 'bg-test-run',
    existingBaseline: baseline,
  });

  assert.equal(flags.length, 1);
  const hydrated = listHydratedDuplicateFlags('open');
  assert.equal(hydrated.openCount, 1);
  assert.equal(hydrated.items[0].new_record?.record_id, 'bg-dup-scraped-01');
  assert.equal(hydrated.items[0].existing_record?.record_id, baseline[0].record_id);
  assert.equal(
    hydrated.items[0].new_record?.data_quality.duplication_note,
    INFORMATION_DUPLICATION_NOTE
  );

  // Resolve by deleting duplicate copy
  const resolved = resolveDuplicateSimilarityFlag(flags[0].flag_id, 'duplicate_deleted');
  assert.ok(resolved);
  assert.equal(resolved.deletedRecordId, 'bg-dup-scraped-01');
  assert.equal(listHydratedDuplicateFlags('open').openCount, 0);
  assert.equal(listScraperRecords().length, baseline.length);
});

test('scraperHistory: paginates saved OEM runs and Delete removes only run entry while preserving records', () => {
  resetScraperStoreForTests();
  const initialRecordCount = listScraperRecords().length;

  const page1 = listPaginatedAutoSearchRuns({ page: 1, pageSize: 6 });
  assert.equal(page1.items.length, 6);
  assert.ok(page1.total_items >= 8);
  assert.ok(page1.total_pages >= 2);

  const page2 = listPaginatedAutoSearchRuns({ page: 2, pageSize: 6 });
  assert.ok(page2.items.length >= 2);
  assert.notEqual(page1.items[0].run_id, page2.items[0].run_id);

  // Delete first history entry — saved database records MUST stay intact
  const targetRunId = page1.items[0].run_id;
  const deleted = deleteAutoSearchRunById(targetRunId);
  assert.equal(deleted, true);
  assert.equal(
    listPaginatedAutoSearchRuns({ page: 1, pageSize: 6 }).total_items,
    page1.total_items - 1
  );
  assert.equal(
    listScraperRecords().length,
    initialRecordCount,
    'Deleting a history entry must never remove saved database records'
  );
});

test('scraperAnalytics: aggregates OEM vs Aftermarket bar data and Verified vs Unverified pie shares', () => {
  resetScraperStoreForTests();
  const analytics = computeScraperAnalytics({
    records: listScraperRecords(),
    quarantine: listQuarantineItems('all'),
    duplicateFlags: [],
    savedHistoryRuns: listPaginatedAutoSearchRuns({ page: 1, pageSize: 6 }).total_items,
  });

  assert.ok(analytics.oem_count > 0, 'Expected OEM records in analytics');
  assert.ok(analytics.aftermarket_count > 0, 'Expected Aftermarket records in analytics');
  assert.ok(analytics.verified_sources_count > 0, 'Expected Verified sources in analytics');
  assert.ok(analytics.unverified_sources_count > 0, 'Expected Unverified sources in analytics');

  const pieTotalPct = analytics.verified_vs_unverified_sources.reduce(
    (sum, s) => sum + s.percentage,
    0
  );
  assert.equal(pieTotalPct, 100);
  assert.equal(analytics.oem_vs_aftermarket_totals.length, 2);
  assert.equal(analytics.oem_vs_aftermarket_by_category.length, 7);
});

test('scraperEngine SSRF guard: rejects embedded credentials and non-standard internal ports', async () => {
  await assert.rejects(
    () => assertSafePublicUrl('https://user:pass@techinfo.toyota.com/manual', { skipDnsLookup: true }),
    /embedded credentials/
  );
  await assert.rejects(
    () => assertSafePublicUrl('https://techinfo.toyota.com:6379/', { skipDnsLookup: true }),
    /non-standard outbound port/
  );
  await assert.rejects(
    () => assertSafePublicUrl('http://8.8.8.8:5432/', { skipDnsLookup: true }),
    /non-standard outbound port/
  );
  const allowed = await assertSafePublicUrl('https://techinfo.toyota.com:443/tis', {
    skipDnsLookup: true,
  });
  assert.equal(allowed.hostname, 'techinfo.toyota.com');
});



