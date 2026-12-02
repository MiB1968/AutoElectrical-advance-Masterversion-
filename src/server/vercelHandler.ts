/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { createAutoelectricApiApp } from './createApiApp';
import { isSqlConfigured } from '../db/index';
import {
  loadGatewaySnapshotFromSql,
  loadGovernanceStoresFromSql,
  loadScraperSnapshotFromSql,
  syncGatewaySnapshotToSql,
  syncGovernanceStoresToSql,
  syncScraperSnapshotToSql,
} from '../db/scraperAndGatewayRepo';
import {
  flushPendingScraperSqlSync,
  hydrateScraperStoreSnapshot,
  registerScraperSqlSyncHook,
} from './scraperPlugin/scraperStore';
import {
  flushPendingGatewaySqlSync,
  hydrateGatewayStateFromSnapshot,
  registerGatewaySqlSyncHook,
} from './services/geminiFreeTierGateway';
import {
  flushPendingLicenseSqlSync,
  hydrateLicenseStoreFromSql,
  registerLicenseSqlSyncHook,
} from './services/licenseService';
import {
  flushPendingTrialPinSqlSync,
  hydrateTrialPinStoreFromSql,
  registerTrialPinSqlSyncHook,
} from './services/trialPinService';
import {
  flushPendingOfflineLedgerSqlSync,
  hydrateOfflineLedgerFromSql,
  registerOfflineLedgerSqlSyncHook,
} from './services/offlineLicenseCrypto';
import {
  flushPendingAdaptiveKbSqlSync,
  hydrateAdaptiveKbFromSql,
  registerAdaptiveKbSqlSyncHook,
} from '../services/ai/adaptiveKnowledgeEngine';
import {
  flushPendingExecutiveDirectorySqlSync,
  hydrateExecutiveDirectoryFromSql,
  registerExecutiveDirectorySqlSyncHook,
} from './services/executiveAdminRegistryService';

/**
 * Disable Vercel's default bodyParser so Express's route-scoped JSON parsers
 * (smallJsonParser / imageJsonParser / csvImportJsonParser) read the raw stream
 * cleanly without hanging or double-parsing on POST login/AI routes.
 */
export const config = {
  api: {
    bodyParser: false,
  },
};

const app = createAutoelectricApiApp();

let sqlHydrationPromise: Promise<void> | null = null;

function ensureServerlessSqlHydrated(): Promise<void> {
  if (!isSqlConfigured()) return Promise.resolve();
  if (!sqlHydrationPromise) {
    registerScraperSqlSyncHook(syncScraperSnapshotToSql);
    registerGatewaySqlSyncHook(syncGatewaySnapshotToSql);
    registerLicenseSqlSyncHook((licenses) => syncGovernanceStoresToSql({ licenses }));
    registerTrialPinSqlSyncHook((payload) =>
      syncGovernanceStoresToSql({
        trialPins: payload.trials,
        adminSecurity: payload.adminSecurity,
      })
    );
    registerOfflineLedgerSqlSyncHook((offlineLedger) =>
      syncGovernanceStoresToSql({ offlineLedger })
    );
    registerAdaptiveKbSqlSyncHook((adaptiveItems) =>
      syncGovernanceStoresToSql({ adaptiveItems })
    );
    registerExecutiveDirectorySqlSyncHook((executiveDirectory) =>
      syncGovernanceStoresToSql({ executiveDirectory: executiveDirectory as unknown as Record<string, unknown> })
    );

    sqlHydrationPromise = Promise.all([
      loadScraperSnapshotFromSql(),
      loadGatewaySnapshotFromSql(),
      loadGovernanceStoresFromSql(),
    ])
      .then(([scraperSnap, gatewaySnap, govSnap]) => {
        if (scraperSnap) hydrateScraperStoreSnapshot(scraperSnap);
        if (gatewaySnap) hydrateGatewayStateFromSnapshot(gatewaySnap);
        if (govSnap) {
          hydrateLicenseStoreFromSql(govSnap.licenses);
          hydrateTrialPinStoreFromSql(govSnap.trialPins, govSnap.adminSecurity);
          hydrateOfflineLedgerFromSql(govSnap.offlineLedger);
          hydrateAdaptiveKbFromSql(govSnap.adaptiveItems);
          hydrateExecutiveDirectoryFromSql(govSnap.executiveDirectory);
        }
      })
      .catch((err) => {
        console.warn(
          '[Serverless Persistence] PostgreSQL hydration skipped:',
          err instanceof Error ? err.message : err
        );
      });
  }
  return sqlHydrationPromise;
}

async function flushAllServerlessSqlSyncs(): Promise<void> {
  if (!isSqlConfigured()) return;
  await Promise.allSettled([
    flushPendingScraperSqlSync(),
    flushPendingGatewaySqlSync(),
    flushPendingLicenseSqlSync(),
    flushPendingTrialPinSqlSync(),
    flushPendingOfflineLedgerSqlSync(),
    flushPendingAdaptiveKbSqlSync(),
    flushPendingExecutiveDirectorySqlSync(),
  ]);
}

/**
 * Restores the original `/api/...` pathname when Vercel rewrites `/api/(.*)`
 * to `/api?__vercel_path=$1`, preserving all other query parameters.
 */
function restoreRewrittenApiUrl(req: IncomingMessage): void {
  const rawUrl = req.url || '/';
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const forwardedPath = parsed.searchParams.get('__vercel_path');
    if (forwardedPath !== null) {
      parsed.searchParams.delete('__vercel_path');
      const cleanSubPath = forwardedPath.replace(/^\/+/, '');
      const remainingQuery = parsed.searchParams.toString();
      req.url = `/api/${cleanSubPath}${remainingQuery ? `?${remainingQuery}` : ''}`;
    }
  } catch {
    // Leave req.url untouched if unparseable
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  restoreRewrittenApiUrl(req);
  await ensureServerlessSqlHydrated();
  return new Promise<void>((resolve, reject) => {
    const onDone = () => {
      res.off('finish', onDone);
      res.off('close', onDone);
      res.off('error', onErr);
      void flushAllServerlessSqlSyncs().finally(resolve);
    };
    const onErr = (err: Error) => {
      res.off('finish', onDone);
      res.off('close', onDone);
      res.off('error', onErr);
      reject(err);
    };
    res.on('finish', onDone);
    res.on('close', onDone);
    res.on('error', onErr);
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  });
}
