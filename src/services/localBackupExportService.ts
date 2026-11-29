/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  VERIFIED_KNOWLEDGE_DB_NAME,
  VERIFIED_KNOWLEDGE_STORE_NAME,
} from './ai/localKnowledgeDB';
import {
  VOICE_INTERACTION_CACHE_DB_NAME,
  VOICE_INTERACTION_CACHE_STORE_NAME,
} from './ai/voiceInteractionCache';

export const LOCAL_BACKUP_SCHEMA = 'autoelectric-lab-pro/local-database-backup/v1' as const;

const OFFLINE_SYNC_DB_NAME = 'virtual_ecu_lab_offline_v1';
const OFFLINE_SYNC_STORE_RECORDS = 'local_records';
const OFFLINE_SYNC_STORE_QUEUE = 'mutation_queue';

const SENSITIVE_KEY_PATTERN =
  /token|secret|password|passwd|pin|license|vault|billing|auth|credential|apikey|api_key|session_key|cookie|oauth|jwt|bearer/i;

const SAFE_LOCAL_STORAGE_PREFIXES = [
  'autoelectric',
  'autolab',
  'virtual_ecu',
  'rmati',
  'ecu_',
  'bench_',
];

export interface LocalDatabaseBackupCounts {
  benchSessions: number;
  diagnosticLogs: number;
  pcbScans: number;
  faultSequences: number;
  benchPreferences: number;
  offlineSyncQueue: number;
  verifiedKnowledgeEntries: number;
  voiceInteractionCache: number;
  localPreferences: number;
  totalRecords: number;
}

export interface LocalDatabaseBackupBundle {
  schema: typeof LOCAL_BACKUP_SCHEMA;
  exportedAt: string;
  sourceOrigin: string;
  counts: LocalDatabaseBackupCounts;
  stores: {
    benchSessions: unknown[];
    diagnosticLogs: unknown[];
    pcbScans: unknown[];
    faultSequences: unknown[];
    benchPreferences: unknown[];
    offlineSyncQueue: unknown[];
    verifiedKnowledgeEntries: unknown[];
    voiceInteractionCache: unknown[];
    localPreferences: Record<string, unknown>;
  };
  redactedStores: string[];
}

export interface BuildLocalBackupOptions {
  fallbackSessions?: unknown[];
  fallbackLogs?: unknown[];
  sourceOrigin?: string;
}

export function isSensitiveStorageKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

export function isExportableLocalStorageKey(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  if (!normalized || isSensitiveStorageKey(normalized)) {
    return false;
  }
  return SAFE_LOCAL_STORAGE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function sanitizeExportValue(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeExportValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toMillis === 'function') {
      try {
        return new Date((obj.toMillis as () => number)()).toISOString();
      } catch {
        return null;
      }
    }
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (isSensitiveStorageKey(k)) continue;
      if (typeof v === 'function' || typeof v === 'symbol') continue;
      clean[k] = sanitizeExportValue(v, depth + 1);
    }
    return clean;
  }
  return undefined;
}

async function indexedDbExists(dbName: string): Promise<boolean | null> {
  if (typeof indexedDB === 'undefined' || indexedDB === null) return false;
  const idbWithList = indexedDB as IDBFactory & {
    databases?: () => Promise<Array<{ name?: string }>>;
  };
  if (typeof idbWithList.databases !== 'function') {
    return null;
  }
  try {
    const list = await idbWithList.databases();
    return list.some((entry) => entry?.name === dbName);
  } catch {
    return null;
  }
}

async function readIndexedDbStoreRecords(dbName: string, storeName: string): Promise<unknown[]> {
  if (typeof indexedDB === 'undefined' || indexedDB === null) return [];
  const exists = await indexedDbExists(dbName);
  if (exists === false) return [];

  return new Promise<unknown[]>((resolve) => {
    let settled = false;
    const finish = (records: unknown[]) => {
      if (!settled) {
        settled = true;
        resolve(records);
      }
    };

    try {
      const req = indexedDB.open(dbName);
      req.onerror = () => finish([]);
      req.onblocked = () => finish([]);
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            finish([]);
            return;
          }
          const tx = db.transaction(storeName, 'readonly');
          const getAllReq = tx.objectStore(storeName).getAll();
          getAllReq.onsuccess = () => {
            const rows = Array.isArray(getAllReq.result) ? getAllReq.result : [];
            db.close();
            finish(rows.map((row) => sanitizeExportValue(row)));
          };
          getAllReq.onerror = () => {
            db.close();
            finish([]);
          };
        } catch {
          try {
            db.close();
          } catch {
            // Ignore close failure
          }
          finish([]);
        }
      };
    } catch {
      finish([]);
    }
  });
}

function readSafeLocalStorageEntries(): Record<string, unknown> {
  if (typeof localStorage === 'undefined' || localStorage === null) {
    return {};
  }
  const output: Record<string, unknown> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !isExportableLocalStorageKey(key)) continue;
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      try {
        output[key] = sanitizeExportValue(JSON.parse(raw));
      } catch {
        output[key] = raw;
      }
    }
  } catch {
    // Restricted storage environment
  }
  return output;
}

function mergeByRecordId(primary: unknown[], fallback: unknown[]): unknown[] {
  const merged = [...primary];
  const seenIds = new Set<string>();
  for (const item of primary) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const id =
        typeof rec.id === 'string'
          ? rec.id
          : typeof rec.docId === 'string'
            ? rec.docId
            : typeof (rec.data as Record<string, unknown> | undefined)?.id === 'string'
              ? String((rec.data as Record<string, unknown>).id)
              : null;
      if (id) seenIds.add(id);
    }
  }

  for (const item of fallback) {
    const clean = sanitizeExportValue(item);
    if (clean && typeof clean === 'object') {
      const rec = clean as Record<string, unknown>;
      const id = typeof rec.id === 'string' ? rec.id : null;
      if (id && seenIds.has(id)) continue;
      if (id) seenIds.add(id);
    }
    merged.push(clean);
  }
  return merged;
}

export async function buildLocalDatabaseBackup(
  options: BuildLocalBackupOptions = {}
): Promise<LocalDatabaseBackupBundle> {
  const [offlineRecords, offlineSyncQueue, verifiedKnowledgeEntries, voiceInteractionCache] =
    await Promise.all([
      readIndexedDbStoreRecords(OFFLINE_SYNC_DB_NAME, OFFLINE_SYNC_STORE_RECORDS),
      readIndexedDbStoreRecords(OFFLINE_SYNC_DB_NAME, OFFLINE_SYNC_STORE_QUEUE),
      readIndexedDbStoreRecords(VERIFIED_KNOWLEDGE_DB_NAME, VERIFIED_KNOWLEDGE_STORE_NAME),
      readIndexedDbStoreRecords(VOICE_INTERACTION_CACHE_DB_NAME, VOICE_INTERACTION_CACHE_STORE_NAME),
    ]);

  const byCollection: Record<string, unknown[]> = {
    benchSessions: [],
    diagnosticLogs: [],
    pcbScans: [],
    faultSequences: [],
    benchPreferences: [],
  };

  for (const entry of offlineRecords) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const collectionName = typeof rec.collection === 'string' ? rec.collection : '';
    if (collectionName in byCollection) {
      byCollection[collectionName].push(rec.data ?? rec);
    }
  }

  const benchSessions = mergeByRecordId(
    byCollection.benchSessions,
    options.fallbackSessions ?? []
  );
  const diagnosticLogs = mergeByRecordId(
    byCollection.diagnosticLogs,
    options.fallbackLogs ?? []
  );
  const pcbScans = byCollection.pcbScans;
  const faultSequences = byCollection.faultSequences;
  const benchPreferences = byCollection.benchPreferences;
  const localPreferences = readSafeLocalStorageEntries();
  const localPrefCount = Object.keys(localPreferences).length;

  const totalRecords =
    benchSessions.length +
    diagnosticLogs.length +
    pcbScans.length +
    faultSequences.length +
    benchPreferences.length +
    offlineSyncQueue.length +
    verifiedKnowledgeEntries.length +
    voiceInteractionCache.length +
    localPrefCount;

  const sourceOrigin =
    options.sourceOrigin ??
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'local-workstation');

  return {
    schema: LOCAL_BACKUP_SCHEMA,
    exportedAt: new Date().toISOString(),
    sourceOrigin,
    counts: {
      benchSessions: benchSessions.length,
      diagnosticLogs: diagnosticLogs.length,
      pcbScans: pcbScans.length,
      faultSequences: faultSequences.length,
      benchPreferences: benchPreferences.length,
      offlineSyncQueue: offlineSyncQueue.length,
      verifiedKnowledgeEntries: verifiedKnowledgeEntries.length,
      voiceInteractionCache: voiceInteractionCache.length,
      localPreferences: localPrefCount,
      totalRecords,
    },
    stores: {
      benchSessions,
      diagnosticLogs,
      pcbScans,
      faultSequences,
      benchPreferences,
      offlineSyncQueue,
      verifiedKnowledgeEntries,
      voiceInteractionCache,
      localPreferences,
    },
    redactedStores: [
      'AutoLabPro_LicenseVault (excluded for security)',
      'AutoLabPro_BillingConfig (excluded for security)',
      'Auth/OAuth tokens, PINs & credentials (never persisted or exported)',
    ],
  };
}

export async function downloadLocalDatabaseBackup(
  options: BuildLocalBackupOptions = {}
): Promise<{ filename: string; bundle: LocalDatabaseBackupBundle }> {
  const bundle = await buildLocalDatabaseBackup(options);
  const stamp = bundle.exportedAt.slice(0, 10);
  const filename = `autoelectric-local-db-backup-${stamp}.json`;
  const payload = JSON.stringify(bundle, null, 2);
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, bundle };
}
