/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { getSqlDb, isSqlConfigured } from './index';
import {
  geminiGatewayAuditLogs,
  geminiGatewayState,
  scraperConflicts,
  scraperDuplicateFlags,
  scraperHistoryRuns,
  scraperJsonArchives,
  scraperOemRegistry,
  scraperQuarantine,
  scraperRecords,
  scraperRuntimeState,
} from './schema';
import type { ScraperStoreSnapshot } from '../server/scraperPlugin/scraperStore';
import type { GatewayPersistenceSnapshot } from '../server/services/geminiFreeTierGateway';

const SCRAPER_RUNTIME_KEY = 'singleton_v2';
const GATEWAY_STATE_KEY = 'singleton_v1';

export async function syncScraperSnapshotToSql(snapshot: ScraperStoreSnapshot): Promise<void> {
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

  for (const r of snapshot.records) {
    await sqlDb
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
      });
  }

  for (const run of snapshot.auto_search_runs.slice(0, 50)) {
    await sqlDb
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
      });
  }

  for (const arch of snapshot.json_archives.slice(0, 100)) {
    await sqlDb
      .insert(scraperJsonArchives)
      .values({
        archiveId: arch.archive_id,
        runId: arch.run_id,
        filename: arch.filename,
        entryJson: JSON.stringify(arch),
        documentJson: null,
        createdAt: arch.created_at ? new Date(arch.created_at) : now,
      })
      .onConflictDoUpdate({
        target: scraperJsonArchives.archiveId,
        set: {
          entryJson: JSON.stringify(arch),
        },
      });
  }

  for (const reg of snapshot.oem_registry) {
    await sqlDb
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
      });
  }

  for (const q of snapshot.quarantine) {
    await sqlDb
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
      });
  }

  for (const c of snapshot.conflicts) {
    await sqlDb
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
      });
  }

  for (const flag of snapshot.duplicate_flags) {
    await sqlDb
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
      });
  }
}

export async function loadScraperSnapshotFromSql(): Promise<Partial<ScraperStoreSnapshot> | null> {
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

  return {
    version: parsedRuntime.version ?? 2,
    offline_mode: parsedRuntime.offline_mode ?? false,
    jobs: parsedRuntime.jobs ?? [],
    token_ledger: parsedRuntime.token_ledger,
    rotation_state: parsedRuntime.rotation_state,
    records: recRows.map((row) => JSON.parse(row.payloadJson)),
    auto_search_runs: runRows.map((row) => JSON.parse(row.payloadJson)),
    json_archives: archRows.map((row) => JSON.parse(row.entryJson)),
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
