/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { notInArray } from 'drizzle-orm';
import { getSqlDb, isSqlConfigured } from './index';
import {
  adaptiveKnowledgeEntries,
  adminSecurityState,
  geminiGatewayAuditLogs,
  geminiGatewayState,
  licenseRecords,
  offlineLicenseLedger,
  scraperConflicts,
  scraperDuplicateFlags,
  scraperHistoryRuns,
  scraperJsonArchives,
  scraperOemRegistry,
  scraperQuarantine,
  scraperRecords,
  scraperRuntimeState,
  trialPinRecords,
} from './schema';
import type { ScraperStoreSnapshot } from '../server/scraperPlugin/scraperStore';
import type { ScraperJsonArchiveDocument } from '../types/scraperPlugin';
import type { GatewayPersistenceSnapshot } from '../server/services/geminiFreeTierGateway';

const SCRAPER_RUNTIME_KEY = 'singleton_v2';
const GATEWAY_STATE_KEY = 'singleton_v1';
const ADMIN_SECURITY_STATE_KEY = 'singleton_v1';
const EXECUTIVE_DIRECTORY_KEY = 'executive_gmail_directory_v1';

export async function syncScraperSnapshotToSql(
  snapshot: ScraperStoreSnapshot,
  archiveDocs?: ReadonlyMap<string, ScraperJsonArchiveDocument>
): Promise<void> {
  if (!isSqlConfigured()) return;
  const sqlDb = getSqlDb();
  if (!sqlDb) return;

  const now = new Date();
  await sqlDb
    .insert(scraperRuntimeState)
    .values({
      key: SCRAPER_RUNTIME_KEY,
      stateJson: JSON.stringify({
        version: snapshot.version,
        offline_mode: snapshot.offline_mode,
        jobs: snapshot.jobs,
        token_ledger: snapshot.token_ledger,
        rotation_state: snapshot.rotation_state,
      }),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: scraperRuntimeState.key,
      set: {
        stateJson: JSON.stringify({
          version: snapshot.version,
          offline_mode: snapshot.offline_mode,
          jobs: snapshot.jobs,
          token_ledger: snapshot.token_ledger,
          rotation_state: snapshot.rotation_state,
        }),
        updatedAt: now,
      },
    });

  const recordIds = snapshot.records.map((r) => r.record_id);
  const runIds = snapshot.auto_search_runs.slice(0, 50).map((r) => r.run_id);
  const archiveIds = snapshot.json_archives.slice(0, 100).map((a) => a.archive_id);
  const regDomains = snapshot.oem_registry.map((r) => r.domain);
  const quarantineIds = snapshot.quarantine.map((q) => q.quarantine_id);
  const conflictIds = snapshot.conflicts.map((c) => c.conflict_id);
  const flagIds = snapshot.duplicate_flags.map((f) => f.flag_id);

  // Batch upserts in parallel and propagate explicit deletions cleanly
  await Promise.all([
    ...snapshot.records.map((r) =>
      sqlDb
        .insert(scraperRecords)
        .values({
          recordId: r.record_id,
          recordType: r.record_type,
          informationCategory: r.data_quality?.information_category ?? 'Unverified',
          verificationStatus: r.data_quality?.verification_status ?? 'unverified',
          sourceDomain: r.source?.source_name ?? null,
          payloadJson: JSON.stringify(r),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: scraperRecords.recordId,
          set: {
            recordType: r.record_type,
            informationCategory: r.data_quality?.information_category ?? 'Unverified',
            verificationStatus: r.data_quality?.verification_status ?? 'unverified',
            sourceDomain: r.source?.source_name ?? null,
            payloadJson: JSON.stringify(r),
            updatedAt: now,
          },
        })
    ),
    recordIds.length > 0
      ? sqlDb.delete(scraperRecords).where(notInArray(scraperRecords.recordId, recordIds))
      : sqlDb.delete(scraperRecords),

    ...snapshot.auto_search_runs.slice(0, 50).map((run) =>
      sqlDb
        .insert(scraperHistoryRuns)
        .values({
          runId: run.run_id,
          query: run.query,
          status: run.status,
          rotatedModel: run.rotated_model ?? null,
          payloadJson: JSON.stringify(run),
          startedAt: run.started_at ? new Date(run.started_at) : now,
        })
        .onConflictDoUpdate({
          target: scraperHistoryRuns.runId,
          set: {
            status: run.status,
            rotatedModel: run.rotated_model ?? null,
            payloadJson: JSON.stringify(run),
          },
        })
    ),

    runIds.length > 0
      ? sqlDb.delete(scraperHistoryRuns).where(notInArray(scraperHistoryRuns.runId, runIds))
      : sqlDb.delete(scraperHistoryRuns),

    ...snapshot.json_archives.slice(0, 100).map((arch) => {
      const doc = archiveDocs?.get(arch.archive_id);
      const serializedDoc = doc ? JSON.stringify(doc) : null;
      return sqlDb
        .insert(scraperJsonArchives)
        .values({
          archiveId: arch.archive_id,
          runId: arch.run_id,
          filename: arch.filename,
          entryJson: JSON.stringify(arch),
          documentJson: serializedDoc,
          createdAt: arch.created_at ? new Date(arch.created_at) : now,
        })
        .onConflictDoUpdate({
          target: scraperJsonArchives.archiveId,
          set: {
            entryJson: JSON.stringify(arch),
            ...(serializedDoc !== null ? { documentJson: serializedDoc } : {}),
          },
        });
    }),
    archiveIds.length > 0
      ? sqlDb.delete(scraperJsonArchives).where(notInArray(scraperJsonArchives.archiveId, archiveIds))
      : sqlDb.delete(scraperJsonArchives),

    ...snapshot.oem_registry.map((reg) =>
      sqlDb
        .insert(scraperOemRegistry)
        .values({
          domain: reg.domain,
          sourceTier: reg.source_tier,
          enabled: reg.enabled ? 1 : 0,
          entryJson: JSON.stringify(reg),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: scraperOemRegistry.domain,
          set: {
            sourceTier: reg.source_tier,
            enabled: reg.enabled ? 1 : 0,
            entryJson: JSON.stringify(reg),
            updatedAt: now,
          },
        })
    ),
    regDomains.length > 0
      ? sqlDb.delete(scraperOemRegistry).where(notInArray(scraperOemRegistry.domain, regDomains))
      : sqlDb.delete(scraperOemRegistry),

    ...snapshot.quarantine.map((q) =>
      sqlDb
        .insert(scraperQuarantine)
        .values({
          quarantineId: q.quarantine_id,
          status: q.status,
          payloadJson: JSON.stringify(q),
          createdAt: q.created_at ? new Date(q.created_at) : now,
        })
        .onConflictDoUpdate({
          target: scraperQuarantine.quarantineId,
          set: {
            status: q.status,
            payloadJson: JSON.stringify(q),
          },
        })
    ),
    quarantineIds.length > 0
      ? sqlDb.delete(scraperQuarantine).where(notInArray(scraperQuarantine.quarantineId, quarantineIds))
      : sqlDb.delete(scraperQuarantine),

    ...snapshot.conflicts.map((c) =>
      sqlDb
        .insert(scraperConflicts)
        .values({
          conflictId: c.conflict_id,
          status: c.status,
          payloadJson: JSON.stringify(c),
          createdAt: c.created_at ? new Date(c.created_at) : now,
        })
        .onConflictDoUpdate({
          target: scraperConflicts.conflictId,
          set: {
            status: c.status,
            payloadJson: JSON.stringify(c),
          },
        })
    ),
    conflictIds.length > 0
      ? sqlDb.delete(scraperConflicts).where(notInArray(scraperConflicts.conflictId, conflictIds))
      : sqlDb.delete(scraperConflicts),

    ...snapshot.duplicate_flags.map((flag) =>
      sqlDb
        .insert(scraperDuplicateFlags)
        .values({
          flagId: flag.flag_id,
          status: flag.status,
          similarityScore: String(flag.similarity_score),
          payloadJson: JSON.stringify(flag),
          createdAt: flag.detected_at ? new Date(flag.detected_at) : now,
        })
        .onConflictDoUpdate({
          target: scraperDuplicateFlags.flagId,
          set: {
            status: flag.status,
            similarityScore: String(flag.similarity_score),
            payloadJson: JSON.stringify(flag),
          },
        })
    ),
    flagIds.length > 0
      ? sqlDb.delete(scraperDuplicateFlags).where(notInArray(scraperDuplicateFlags.flagId, flagIds))
      : sqlDb.delete(scraperDuplicateFlags),
  ]);
}

export async function loadScraperSnapshotFromSql(): Promise<
  (Partial<ScraperStoreSnapshot> & {
    archive_documents?: Record<string, ScraperJsonArchiveDocument>;
  }) | null
> {
  if (!isSqlConfigured()) return null;
  const sqlDb = getSqlDb();
  if (!sqlDb) return null;

  const [runtimeRows, recRows, runRows, archRows, regRows, qRows, cRows, flagRows] =
    await Promise.all([
      sqlDb.select().from(scraperRuntimeState),
      sqlDb.select().from(scraperRecords),
      sqlDb.select().from(scraperHistoryRuns),
      sqlDb.select().from(scraperJsonArchives),
      sqlDb.select().from(scraperOemRegistry),
      sqlDb.select().from(scraperQuarantine),
      sqlDb.select().from(scraperConflicts),
      sqlDb.select().from(scraperDuplicateFlags),
    ]);

  if (recRows.length === 0 && runtimeRows.length === 0) {
    return null;
  }

  const runtime = runtimeRows.find((r) => r.key === SCRAPER_RUNTIME_KEY);
  const parsedRuntime = runtime ? (JSON.parse(runtime.stateJson) as Partial<ScraperStoreSnapshot>) : {};
  const archiveDocs: Record<string, ScraperJsonArchiveDocument> = {};
  for (const row of archRows) {
    if (row.documentJson) {
      try {
        archiveDocs[row.archiveId] = JSON.parse(row.documentJson) as ScraperJsonArchiveDocument;
      } catch {
        // Ignore malformed archive document
      }
    }
  }

  return {
    version: parsedRuntime.version ?? 2,
    offline_mode: parsedRuntime.offline_mode ?? false,
    jobs: parsedRuntime.jobs ?? [],
    token_ledger: parsedRuntime.token_ledger,
    rotation_state: parsedRuntime.rotation_state,
    records: recRows.map((row) => JSON.parse(row.payloadJson)),
    auto_search_runs: runRows.map((row) => JSON.parse(row.payloadJson)),
    json_archives: archRows.map((row) => JSON.parse(row.entryJson)),
    archive_documents: archiveDocs,
    oem_registry: regRows.map((row) => JSON.parse(row.entryJson)),
    quarantine: qRows.map((row) => JSON.parse(row.payloadJson)),
    conflicts: cRows.map((row) => JSON.parse(row.payloadJson)),
    duplicate_flags: flagRows.map((row) => JSON.parse(row.payloadJson)),
  };
}

export async function syncGatewaySnapshotToSql(
  snapshot: GatewayPersistenceSnapshot
): Promise<void> {
  if (!isSqlConfigured()) return;
  const sqlDb = getSqlDb();
  if (!sqlDb) return;

  const now = new Date();
  await sqlDb
    .insert(geminiGatewayState)
    .values({
      key: GATEWAY_STATE_KEY,
      stateJson: JSON.stringify(snapshot),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: geminiGatewayState.key,
      set: {
        stateJson: JSON.stringify(snapshot),
        updatedAt: now,
      },
    });

  for (const log of snapshot.auditLog.slice(0, 25)) {
    await sqlDb
      .insert(geminiGatewayAuditLogs)
      .values({
        auditId: log.id,
        actor: log.actor,
        action: log.action,
        target: log.target,
        outcome: log.outcome,
        detail: log.detail,
        createdAt: log.timestamp ? new Date(log.timestamp) : now,
      })
      .onConflictDoNothing({ target: geminiGatewayAuditLogs.auditId });
  }
}

export async function loadGatewaySnapshotFromSql(): Promise<Partial<GatewayPersistenceSnapshot> | null> {
  if (!isSqlConfigured()) return null;
  const sqlDb = getSqlDb();
  if (!sqlDb) return null;

  const rows = await sqlDb.select().from(geminiGatewayState);
  const found = rows.find((r) => r.key === GATEWAY_STATE_KEY);
  if (!found) return null;
  return JSON.parse(found.stateJson) as Partial<GatewayPersistenceSnapshot>;
}

/**
 * Persists license records, trial PIN sessions, offline ECDSA ledger, and adaptive KB items to PostgreSQL.
 */
export async function syncGovernanceStoresToSql(params: {
  licenses?: Array<{ licenseId: string; codeHash: string; assignedUid?: string | null }>;
  trialPins?: Array<{ trialId: string; status?: string; revokedAtMs?: number | null }>;
  offlineLedger?: Array<{
    licenseKey: string;
    signedActivationCode: string;
    payload: { tier: string };
  }>;
  adaptiveItems?: Array<{
    id: string;
    lifecycleStatus: string;
    evidenceType: string;
  }>;
  adminSecurity?: Record<string, unknown>;
  executiveDirectory?: Record<string, unknown>;
}): Promise<void> {
  if (!isSqlConfigured()) return;
  const sqlDb = getSqlDb();
  if (!sqlDb) return;

  const now = new Date();
  const ops: Array<Promise<unknown>> = [];

  if (params.adminSecurity) {
    ops.push(
      sqlDb
        .insert(adminSecurityState)
        .values({
          key: ADMIN_SECURITY_STATE_KEY,
          payloadJson: JSON.stringify(params.adminSecurity),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: adminSecurityState.key,
          set: {
            payloadJson: JSON.stringify(params.adminSecurity),
            updatedAt: now,
          },
        })
    );
  }

  if (params.executiveDirectory) {
    ops.push(
      sqlDb
        .insert(adminSecurityState)
        .values({
          key: EXECUTIVE_DIRECTORY_KEY,
          payloadJson: JSON.stringify(params.executiveDirectory),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: adminSecurityState.key,
          set: {
            payloadJson: JSON.stringify(params.executiveDirectory),
            updatedAt: now,
          },
        })
    );
  }

  for (const lic of params.licenses ?? []) {
    ops.push(
      sqlDb
        .insert(licenseRecords)
        .values({
          licenseId: lic.licenseId,
          codeHash: lic.codeHash,
          assignedUid: lic.assignedUid ?? null,
          payloadJson: JSON.stringify(lic),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: licenseRecords.licenseId,
          set: {
            assignedUid: lic.assignedUid ?? null,
            payloadJson: JSON.stringify(lic),
            updatedAt: now,
          },
        })
    );
  }

  for (const pin of params.trialPins ?? []) {
    const resolvedStatus = pin.status || (pin.revokedAtMs ? 'REVOKED' : 'ACTIVE');
    ops.push(
      sqlDb
        .insert(trialPinRecords)
        .values({
          trialId: pin.trialId,
          status: resolvedStatus,
          payloadJson: JSON.stringify(pin),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: trialPinRecords.trialId,
          set: {
            status: resolvedStatus,
            payloadJson: JSON.stringify(pin),
            updatedAt: now,
          },
        })
    );
  }

  for (const entry of params.offlineLedger ?? []) {
    ops.push(
      sqlDb
        .insert(offlineLicenseLedger)
        .values({
          licenseKey: entry.licenseKey,
          tier: entry.payload.tier,
          signedActivationCode: entry.signedActivationCode,
          payloadJson: JSON.stringify(entry),
          createdAt: now,
        })
        .onConflictDoNothing({ target: offlineLicenseLedger.licenseKey })
    );
  }

  for (const item of params.adaptiveItems ?? []) {
    ops.push(
      sqlDb
        .insert(adaptiveKnowledgeEntries)
        .values({
          itemId: item.id,
          lifecycleStatus: item.lifecycleStatus,
          evidenceType: item.evidenceType,
          payloadJson: JSON.stringify(item),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: adaptiveKnowledgeEntries.itemId,
          set: {
            lifecycleStatus: item.lifecycleStatus,
            evidenceType: item.evidenceType,
            payloadJson: JSON.stringify(item),
            updatedAt: now,
          },
        })
    );
  }

  if (ops.length > 0) {
    await Promise.all(ops);
  }
}

export async function loadGovernanceStoresFromSql(): Promise<{
  licenses: unknown[];
  trialPins: unknown[];
  offlineLedger: unknown[];
  adaptiveItems: unknown[];
  adminSecurity: Record<string, unknown> | null;
  executiveDirectory: Record<string, unknown> | null;
} | null> {
  if (!isSqlConfigured()) return null;
  const sqlDb = getSqlDb();
  if (!sqlDb) return null;

  const [licRows, pinRows, offRows, kbRows, secRows] = await Promise.all([
    sqlDb.select().from(licenseRecords),
    sqlDb.select().from(trialPinRecords),
    sqlDb.select().from(offlineLicenseLedger),
    sqlDb.select().from(adaptiveKnowledgeEntries),
    sqlDb.select().from(adminSecurityState),
  ]);

  const secRow = secRows.find((r) => r.key === ADMIN_SECURITY_STATE_KEY);
  const execRow = secRows.find((r) => r.key === EXECUTIVE_DIRECTORY_KEY);
  return {
    licenses: licRows.map((r) => JSON.parse(r.payloadJson)),
    trialPins: pinRows.map((r) => JSON.parse(r.payloadJson)),
    offlineLedger: offRows.map((r) => JSON.parse(r.payloadJson)),
    adaptiveItems: kbRows.map((r) => JSON.parse(r.payloadJson)),
    adminSecurity: secRow ? (JSON.parse(secRow.payloadJson) as Record<string, unknown>) : null,
    executiveDirectory: execRow ? (JSON.parse(execRow.payloadJson) as Record<string, unknown>) : null,
  };
}
