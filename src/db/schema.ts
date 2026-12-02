/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const diagnosticSessions = pgTable(
  'diagnostic_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sessionKey: text('session_key').notNull(),
    vehicleMake: text('vehicle_make').notNull(),
    vehicleModel: text('vehicle_model').notNull(),
    vehicleYear: integer('vehicle_year'),
    chassisCode: text('chassis_code'),
    notes: text('notes'),
    activeDtcs: text('active_dtcs'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('diagnostic_sessions_user_session_idx').on(table.userId, table.sessionKey),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  diagnosticSessions: many(diagnosticSessions),
}));

export const diagnosticSessionsRelations = relations(diagnosticSessions, ({ one }) => ({
  author: one(users, {
    fields: [diagnosticSessions.userId],
    references: [users.id],
  }),
}));

export const scraperRecords = pgTable('scraper_records', {
  recordId: text('record_id').primaryKey(),
  recordType: text('record_type').notNull(),
  informationCategory: text('information_category').notNull(),
  verificationStatus: text('verification_status').notNull(),
  sourceDomain: text('source_domain'),
  payloadJson: text('payload_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const scraperHistoryRuns = pgTable('scraper_history_runs', {
  runId: text('run_id').primaryKey(),
  query: text('query').notNull(),
  status: text('status').notNull(),
  rotatedModel: text('rotated_model'),
  payloadJson: text('payload_json').notNull(),
  startedAt: timestamp('started_at').defaultNow().notNull(),
});

export const scraperJsonArchives = pgTable('scraper_json_archives', {
  archiveId: text('archive_id').primaryKey(),
  runId: text('run_id').notNull(),
  filename: text('filename').notNull(),
  entryJson: text('entry_json').notNull(),
  documentJson: text('document_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scraperOemRegistry = pgTable('scraper_oem_registry', {
  domain: text('domain').primaryKey(),
  sourceTier: text('source_tier').notNull(),
  enabled: integer('enabled').default(1).notNull(),
  entryJson: text('entry_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const scraperQuarantine = pgTable('scraper_quarantine', {
  quarantineId: text('quarantine_id').primaryKey(),
  status: text('status').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scraperConflicts = pgTable('scraper_conflicts', {
  conflictId: text('conflict_id').primaryKey(),
  status: text('status').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scraperDuplicateFlags = pgTable('scraper_duplicate_flags', {
  flagId: text('flag_id').primaryKey(),
  status: text('status').notNull(),
  similarityScore: text('similarity_score').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scraperRuntimeState = pgTable('scraper_runtime_state', {
  key: text('key').primaryKey(),
  stateJson: text('state_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const geminiGatewayState = pgTable('gemini_gateway_state', {
  key: text('key').primaryKey(),
  stateJson: text('state_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const geminiGatewayAuditLogs = pgTable('gemini_gateway_audit_logs', {
  auditId: text('audit_id').primaryKey(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  target: text('target').notNull(),
  outcome: text('outcome').notNull(),
  detail: text('detail').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const licenseRecords = pgTable('license_records', {
  licenseId: text('license_id').primaryKey(),
  codeHash: text('code_hash').notNull(),
  assignedUid: text('assigned_uid'),
  payloadJson: text('payload_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const trialPinRecords = pgTable('trial_pin_records', {
  trialId: text('trial_id').primaryKey(),
  status: text('status').notNull(),
  payloadJson: text('payload_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const offlineLicenseLedger = pgTable('offline_license_ledger', {
  licenseKey: text('license_key').primaryKey(),
  tier: text('tier').notNull(),
  signedActivationCode: text('signed_activation_code').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adaptiveKnowledgeEntries = pgTable('adaptive_knowledge_entries', {
  itemId: text('item_id').primaryKey(),
  lifecycleStatus: text('lifecycle_status').notNull(),
  evidenceType: text('evidence_type').notNull(),
  payloadJson: text('payload_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminSecurityState = pgTable('admin_security_state', {
  key: text('key').primaryKey(),
  payloadJson: text('payload_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
