/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export type ScraperRecordType =
  | 'vehicle_identification'
  | 'ecu_pinout'
  | 'sensor_specification'
  | 'oscilloscope_waveform'
  | 'component_specification'
  | 'dtc_record'
  | 'diagnostic_procedure';

export type ScraperSourceTier =
  | 'oem_verified'
  | 'aftermarket_reference'
  | 'generic_guidance'
  | 'ai_interpretation';

export type ScraperVerificationStatus =
  | 'verified'
  | 'partially_verified'
  | 'unverified'
  | 'conflict_flagged';

export type ScraperExtractMode = 'all_categories' | 'single_category';

export type InformationCategory = 'OEM' | 'Aftermarket information' | 'Unverified';

export const INFORMATION_CATEGORIES: readonly InformationCategory[] = [
  'OEM',
  'Aftermarket information',
  'Unverified',
] as const;

export const INFORMATION_DUPLICATION_NOTE = 'information duplication' as const;

export interface ScraperVehicleInfo {
  manufacturer: string | null;
  brand?: string | null;
  model: string | null;
  generation?: string | null;
  year_start: number | null;
  year_end: number | null;
  engine_code: string | null;
  engine_displacement: string | null;
  fuel_type: string | null;
  transmission_type?: string | null;
  ecu_manufacturer?: string | null;
  ecu_model?: string | null;
  ecu_part_number?: string | null;
}

export interface ScraperComponentInfo {
  name: string | null;
  manufacturer: string | null;
  part_number: string | null;
  component_type: string | null;
  connector_id?: string | null;
  total_pins?: number | null;
  sensing_principle?: string | null;
}

export interface NormalizedUnitEntry {
  value: number | [number, number];
  unit: string;
  original: string;
  quantity?: 'pressure' | 'temperature' | 'resistance' | 'voltage' | 'current' | 'frequency' | 'time';
  si_value?: number | [number, number];
  si_unit?: string;
  imperial_value?: number | [number, number] | null;
  imperial_unit?: string | null;
  formatted_si?: string;
  formatted_imperial?: string | null;
}

export interface ScraperTechnicalSpecs {
  operating_voltage: string | null;
  reference_voltage: string | null;
  resistance: string | null;
  signal_voltage: string | null;
  frequency: string | null;
  duty_cycle: string | null;
  waveform_type: string | null;
  measurement_conditions: string | null;
  continuity?: string | null;
  current_consumption?: string | null;
  ground_voltage_drop_limit?: string | null;
  coil_primary_resistance?: string | null;
  coil_secondary_resistance?: string | null;
  injector_resistance?: string | null;
  fuse_rating?: string | null;
  relay_coil_resistance?: string | null;
  ecu_driver_max_current?: string | null;
  diagnostic_protocol?: string | null;
  firing_order?: string | null;
  idle_rpm?: string | null;
  communication_buses?: string[];
  normalized_units?: Record<string, NormalizedUnitEntry> | null;
}

export interface ScraperPinEntry {
  connector_id?: string;
  pin_number?: string;
  pin?: string;
  terminal_id?: string;
  terminal?: string | null;
  wire_color?: string | null;
  wire_gauge?: string | null;
  function: string;
  circuit_group?:
    | 'power_kl30'
    | 'ignition_kl15'
    | 'ground'
    | 'sensor_reference'
    | 'sensor_signal'
    | 'actuator_control'
    | 'communication_can'
    | 'communication_kline'
    | 'communication_lin';
  expected_voltage?: string | null;
  expected_voltage_koeo?: string | null;
  expected_voltage_idle?: string | null;
  wiring_connection?: string | null;
}

export interface ScraperExpectedMeasurement {
  condition: string;
  parameter: string;
  expected_value: string;
  unit: string | null;
}

export interface ScraperWaveformProfile {
  signal_type:
    | 'ckp_inductive'
    | 'ckp_hall'
    | 'cmp_hall'
    | 'ckp_cmp_sync'
    | 'injector_control'
    | 'ignition_primary'
    | 'alternator_ripple'
    | 'can_bus'
    | 'lin_bus'
    | 'pwm_actuator'
    | 'oxygen_sensor'
    | 'maf_map_signal';
  expected_amplitude: string | null;
  frequency: string | null;
  duty_cycle: string | null;
  time_base: string | null;
  voltage_scale: string | null;
  coupling?: string | null;
  trigger_edge?: string | null;
  trigger_level?: string | null;
  normal_waveform_description: string;
  abnormal_waveform_characteristics: string[];
}

export interface ScraperDtcDetails {
  obd2_code: string;
  manufacturer_code: string | null;
  description: string;
  severity?: 'critical' | 'high' | 'medium' | 'low';
  possible_causes: string[];
  required_tools: string[];
  repair_verification_procedure: string[];
  related_components: string[];
}

export interface ScraperProcedureMetadata {
  test_method:
    | 'multimeter_voltage'
    | 'voltage_drop'
    | 'resistance_continuity'
    | 'oscilloscope_capture'
    | 'sensor_simulation'
    | 'actuator_bench_test'
    | 'ecu_power_ground_verification'
    | 'circuit_fault_isolation';
  required_instruments: string[];
  safety_precautions: string[];
  pass_criteria: string;
  fail_criteria: string;
}

export interface ScraperSourceProvenance {
  source_name: string | null;
  source_url: string | null;
  document_title: string | null;
  publication_date: string | null;
  license: string | null;
  extracted_at: string | null;
  source_tier: ScraperSourceTier;
}

export interface ScraperDataQuality {
  verification_status: ScraperVerificationStatus;
  confidence_score: number;
  conflict_flags: string[];
  notes: string | null;
  information_category?: InformationCategory;
  duplication_note?: string | null;
  is_duplicate?: boolean;
  duplicate_of_record_id?: string | null;
  duplicate_match_reason?: string | null;
}

export interface AutomotiveScraperRecord {
  schema_version: string;
  record_id: string;
  record_type: ScraperRecordType;
  category: string;
  vehicle: ScraperVehicleInfo;
  component: ScraperComponentInfo;
  technical_specifications: ScraperTechnicalSpecs;
  pin_configuration: ScraperPinEntry[];
  expected_measurements: ScraperExpectedMeasurement[];
  waveform_profile?: ScraperWaveformProfile | null;
  dtc_details?: ScraperDtcDetails | null;
  procedure_metadata?: ScraperProcedureMetadata | null;
  diagnostic_procedure: string[];
  failure_symptoms: string[];
  source: ScraperSourceProvenance;
  data_quality: ScraperDataQuality;
  field_provenance?: Record<string, string>;
}

export interface OemRegistryEntry {
  domain: string;
  label: string;
  manufacturer_family: string;
  source_tier: ScraperSourceTier;
  allowed_path_prefixes: string[];
  requests_per_second: number;
  crawl_delay_sec: number | null;
  enabled: boolean;
  notes: string;
  updated_by: string | null;
  updated_at: string;
}

export type ScrapeJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'blocked_robots'
  | 'blocked_registry'
  | 'deferred_offline';

export interface ScrapeJob {
  job_id: string;
  url: string;
  domain: string;
  target_record_type: ScraperRecordType | 'all_categories';
  extract_mode: ScraperExtractMode;
  source_tier: ScraperSourceTier;
  status: ScrapeJobStatus;
  http_status: number | null;
  robots_allowed: boolean | null;
  crawl_delay_sec: number | null;
  created_record_ids: string[];
  quarantined_count: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlaceholderViolation {
  field_path: string;
  value: string;
  reason: string;
}

export interface QuarantineItem {
  quarantine_id: string;
  source_url: string | null;
  record_type: ScraperRecordType | string;
  status: 'pending' | 'promoted' | 'purged';
  violations: PlaceholderViolation[];
  schema_errors: string[];
  payload: Record<string, unknown>;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  promoted_record_id: string | null;
}

export interface SpecConflict {
  conflict_id: string;
  existing_record_id: string;
  incoming_record_id: string;
  field_path: string;
  existing_value: string;
  incoming_value: string;
  existing_source: string;
  incoming_source: string;
  status: 'open' | 'resolved_keep_existing' | 'resolved_use_incoming';
  created_at: string;
  resolved_at: string | null;
}

export interface CsvFileEntry {
  record_type: ScraperRecordType | 'global_master_index';
  filename: string;
  relative_path: string;
  row_count: number;
  size_bytes: number;
}

export interface CsvYearNode {
  year: string;
  files: CsvFileEntry[];
  total_rows: number;
}

export interface CsvModelNode {
  model: string;
  years: CsvYearNode[];
  total_rows: number;
}

export interface CsvManufacturerNode {
  manufacturer: string;
  models: CsvModelNode[];
  total_rows: number;
}

export interface CsvBrandNode {
  brand: string;
  manufacturers: CsvManufacturerNode[];
  total_rows: number;
}

export interface CsvDatabaseTree {
  total_files: number;
  total_rows: number;
  global_index: CsvFileEntry;
  brands: CsvBrandNode[];
  generated_at: string;
}

export interface CsvFilePreview {
  relative_path: string;
  headers: string[];
  rows: string[][];
  total_rows: number;
  truncated: boolean;
}

export type AiScraperTokenStage =
  | 'preflight_count'
  | 'web_search_grounding'
  | 'structured_extraction'
  | 'manual_ai_extraction'
  | 'job_ai_extraction';

export type TokenAccountingSource =
  | 'gemini_usage_metadata'
  | 'gemini_count_tokens_api'
  | 'deterministic_bpe_estimate';

export interface TokenUsageBreakdown {
  stage: AiScraperTokenStage;
  model: string;
  prompt_tokens: number;
  candidates_tokens: number;
  thoughts_tokens: number;
  tool_use_prompt_tokens: number;
  cached_content_tokens: number;
  total_tokens: number;
  accounting_source: TokenAccountingSource;
  latency_ms: number;
  timestamp: string;
}

export interface TokenLedgerEvent {
  event_id: string;
  run_id: string;
  query: string;
  stage: AiScraperTokenStage;
  model: string;
  prompt_tokens: number;
  candidates_tokens: number;
  thoughts_tokens: number;
  tool_use_prompt_tokens: number;
  cached_content_tokens: number;
  total_tokens: number;
  accounting_source: TokenAccountingSource;
  latency_ms: number;
  created_at: string;
}

export interface TokenModelAccumulator {
  calls: number;
  prompt_tokens: number;
  candidates_tokens: number;
  thoughts_tokens: number;
  tool_use_prompt_tokens: number;
  cached_content_tokens: number;
  total_tokens: number;
}

export interface TokenStageAccumulator {
  calls: number;
  total_tokens: number;
}

export interface ScraperTokenLedger {
  session_started_at: string;
  updated_at: string;
  total_runs: number;
  total_api_calls: number;
  prompt_tokens: number;
  candidates_tokens: number;
  thoughts_tokens: number;
  tool_use_prompt_tokens: number;
  cached_content_tokens: number;
  grand_total_tokens: number;
  by_model: Record<string, TokenModelAccumulator>;
  by_stage: Record<string, TokenStageAccumulator>;
  recent_events: TokenLedgerEvent[];
}

export interface AutoSearchDiscoveredSource {
  url: string;
  title: string;
  domain: string;
  oem_authorized: boolean;
  oem_label: string | null;
  source_tier: ScraperSourceTier;
  queued_job_id: string | null;
}

export interface InformationCategoryCounts {
  oem: number;
  aftermarket: number;
  unverified: number;
}

export interface AutoSearchRunResult {
  run_id: string;
  query: string;
  vehicle_context: {
    make: string | null;
    model: string | null;
    year: number | null;
    engine_code: string | null;
  };
  extract_mode: ScraperExtractMode;
  target_record_type: ScraperRecordType | 'all_categories';
  status: 'completed' | 'partial' | 'budget_exceeded' | 'failed';
  summary: string;
  search_queries_executed: string[];
  discovered_sources: AutoSearchDiscoveredSource[];
  saved_record_ids: string[];
  quarantined_count: number;
  queued_job_ids: string[];
  token_stages: TokenUsageBreakdown[];
  token_totals: {
    prompt_tokens: number;
    candidates_tokens: number;
    thoughts_tokens: number;
    tool_use_prompt_tokens: number;
    cached_content_tokens: number;
    total_tokens: number;
  };
  token_budget: number | null;
  error_message: string | null;
  started_at: string;
  completed_at: string;
  automation_mode?: 'manual_search' | 'one_button_free_tier_rotation';
  rotated_model?: string;
  fallback_models_tried?: string[];
  duplication_note?: string;
  category_counts?: InformationCategoryCounts;
  duplicate_count?: number;
  json_archive_id?: string | null;
  json_archive_filename?: string | null;
  similarity_flags_created?: number;
}

export type DuplicateFlagStatus = 'open' | 'kept_both' | 'dismissed' | 'duplicate_deleted';

export interface DuplicateSimilarityFieldDiff {
  field: string;
  label: string;
  new_value: string;
  existing_value: string;
  matched: boolean;
  similarity: number;
}

export interface DuplicateSimilarityFlag {
  flag_id: string;
  new_record_id: string;
  existing_record_id: string;
  similarity_score: number;
  threshold_used: number;
  matched_fields: string[];
  differing_fields: string[];
  field_comparisons: DuplicateSimilarityFieldDiff[];
  reason: string;
  source_run_id: string | null;
  status: DuplicateFlagStatus;
  detected_at: string;
  resolved_at: string | null;
}

export interface DuplicateSimilarityFlagWithRecords {
  flag: DuplicateSimilarityFlag;
  new_record: AutomotiveScraperRecord | null;
  existing_record: AutomotiveScraperRecord | null;
}

export interface ScraperAnalyticsCategoryRow {
  record_type: ScraperRecordType;
  label: string;
  oem: number;
  aftermarket: number;
  unverified: number;
  total: number;
}

export interface ScraperAnalyticsSummary {
  total_records: number;
  oem_count: number;
  aftermarket_count: number;
  unverified_count: number;
  verified_sources_count: number;
  unverified_sources_count: number;
  verified_percentage: number;
  oem_vs_aftermarket_totals: Array<{
    name: 'OEM' | 'Aftermarket';
    count: number;
    fill: string;
  }>;
  oem_vs_aftermarket_by_category: ScraperAnalyticsCategoryRow[];
  verified_vs_unverified_sources: Array<{
    name: 'Verified' | 'Unverified';
    value: number;
    percentage: number;
    fill: string;
  }>;
  open_duplicate_flags: number;
  total_duplicate_flags: number;
  saved_history_runs: number;
  generated_at: string;
}

export interface PaginatedScraperHistoryResponse {
  items: AutoSearchRunResult[];
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

export interface CuratedAutoScrapeTarget {
  target_id: string;
  label: string;
  query: string;
  make: string;
  model: string;
  year: number;
  engine_code: string;
  focus_hint: string;
}

export interface FreeTierRotationModelStatus {
  model: string;
  display_name: string;
  tier: 'free_tier';
  available: boolean;
  in_cooldown: boolean;
  cooldown_remaining_sec: number;
  requests_last_60s: number;
  soft_rpm_limit: number;
  is_next: boolean;
}

export interface AutoScraperRotationStatus {
  ai_rotation_index: number;
  curated_target_index: number;
  total_curated_targets: number;
  next_target: CuratedAutoScrapeTarget;
  next_model: string;
  models: FreeTierRotationModelStatus[];
  total_one_click_runs: number;
  total_json_archives: number;
  last_run_at: string | null;
}

export interface ScraperJsonArchiveEntry {
  archive_id: string;
  run_id: string;
  filename: string;
  created_at: string;
  target_id: string;
  target_label: string;
  query: string;
  rotated_model: string;
  fallback_models_tried: string[];
  note: typeof INFORMATION_DUPLICATION_NOTE;
  category_counts: InformationCategoryCounts;
  duplicate_count: number;
  saved_record_ids: string[];
  quarantined_count: number;
  token_totals: AutoSearchRunResult['token_totals'];
  file_size_bytes: number;
  saved_to_disk: boolean;
}

export interface ScraperJsonArchiveDocument {
  schema_version: string;
  archive_id: string;
  run_id: string;
  generated_at: string;
  note: typeof INFORMATION_DUPLICATION_NOTE;
  automation_mode: 'one_button_free_tier_rotation' | 'manual_search';
  rotated_free_tier_ai: string;
  fallback_models_tried: string[];
  target: {
    target_id: string;
    label: string;
    query: string;
    make: string | null;
    model: string | null;
    year: number | null;
    engine_code: string | null;
  };
  summary: string;
  category_counts: InformationCategoryCounts;
  duplicate_count: number;
  token_usage: {
    totals: AutoSearchRunResult['token_totals'];
    stages: TokenUsageBreakdown[];
  };
  discovered_sources: AutoSearchDiscoveredSource[];
  categories: {
    OEM: AutomotiveScraperRecord[];
    'Aftermarket information': AutomotiveScraperRecord[];
    Unverified: AutomotiveScraperRecord[];
  };
}

export interface ScraperOverviewStats {
  total_records: number;
  oem_verified_records: number;
  records_by_type: Record<ScraperRecordType, number>;
  open_conflicts: number;
  total_conflicts: number;
  quarantine_pending: number;
  queued_jobs: number;
  completed_jobs: number;
  failed_jobs: number;
  authorized_domains: number;
  offline_mode: boolean;
  ai_search_runs: number;
  ai_total_tokens: number;
  ai_prompt_tokens: number;
  ai_output_tokens: number;
  ai_thoughts_tokens: number;
  ai_tool_tokens: number;
  category_counts?: InformationCategoryCounts;
  duplicate_flagged_records?: number;
  open_duplicate_flags?: number;
  json_archive_count?: number;
}

export const SCRAPER_RECORD_TYPES: readonly ScraperRecordType[] = [
  'vehicle_identification',
  'ecu_pinout',
  'sensor_specification',
  'oscilloscope_waveform',
  'component_specification',
  'dtc_record',
  'diagnostic_procedure',
] as const;

export const SCRAPER_RECORD_TYPE_LABELS: Record<ScraperRecordType, string> = {
  vehicle_identification: 'Vehicle ID & ECU',
  ecu_pinout: 'ECU Pinouts',
  sensor_specification: 'Sensor Specs',
  oscilloscope_waveform: 'Waveforms',
  component_specification: 'Components',
  dtc_record: 'OBD-II DTCs',
  diagnostic_procedure: 'Procedures',
};
