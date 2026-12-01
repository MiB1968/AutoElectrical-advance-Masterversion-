/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { maskVinForPersistence, scrubSensitiveDataForCloud } from '../ai/privacyFilter';
import { enqueueOfflineMutation } from '../offlineSyncQueue';
import { OBD_PID_CATALOG } from './ObdPidDecoder';
import type {
  Mode04ClearAuditRecord,
  ObdAdapterProfile,
  ObdAiDiagnosticPayload,
  ObdDiagnosticSessionRecord,
  ObdFrameLogChunk,
  ObdPidKey,
  ObdRawFrameEntry,
} from './ObdTypes';

const OBD_IDB_NAME = 'autoelectric_obd_diagnostics_v1';
const OBD_IDB_VERSION = 1;
const STORE_ADAPTERS = 'obd_adapter_profiles';
const STORE_SESSIONS = 'obd_sessions';
const STORE_FRAME_CHUNKS = 'obd_frame_chunks';
const STORE_MODE04_AUDITS = 'obd_mode04_audits';

// Bound each raw frame log chunk well under Firestore's 1 MiB ceiling (max 120 frames or 48 KB per chunk)
export const MAX_FRAMES_PER_CHUNK = 120;
export const MAX_BYTES_PER_CHUNK = 48_000;

const memoryAdapters = new Map<string, ObdAdapterProfile>();
const memorySessions = new Map<string, ObdDiagnosticSessionRecord>();
const memoryFrameChunks = new Map<string, ObdFrameLogChunk>();
const memoryMode04Audits = new Map<string, Mode04ClearAuditRecord>();

let obdIdbUnavailable = false;

function canUseIndexedDb(): boolean {
  return !obdIdbUnavailable && typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openObdIndexedDb(): Promise<IDBDatabase | null> {
  if (!canUseIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(OBD_IDB_NAME, OBD_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ADAPTERS)) {
          db.createObjectStore(STORE_ADAPTERS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_FRAME_CHUNKS)) {
          db.createObjectStore(STORE_FRAME_CHUNKS, { keyPath: 'chunkId' });
        }
        if (!db.objectStoreNames.contains(STORE_MODE04_AUDITS)) {
          db.createObjectStore(STORE_MODE04_AUDITS, { keyPath: 'auditId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        obdIdbUnavailable = true;
        resolve(null);
      };
    } catch {
      obdIdbUnavailable = true;
      resolve(null);
    }
  });
}

async function putRecord<T>(
  storeName: string,
  key: string,
  value: T,
  fallbackMap: Map<string, T>
): Promise<void> {
  fallbackMap.set(key, value);
  const db = await openObdIndexedDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback map already holds latest state
  } finally {
    db.close();
  }
}

async function getAllRecords<T>(
  storeName: string,
  fallbackMap: Map<string, T>
): Promise<T[]> {
  const db = await openObdIndexedDb();
  if (!db) {
    return Array.from(fallbackMap.values());
  }
  try {
    const rows = await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
    return rows;
  } catch {
    return Array.from(fallbackMap.values());
  } finally {
    db.close();
  }
}

export async function saveRememberedAdapterProfile(
  profile: ObdAdapterProfile
): Promise<ObdAdapterProfile> {
  const existing = memoryAdapters.get(profile.id);
  const merged: ObdAdapterProfile = {
    ...existing,
    ...profile,
    lastConnectedAtMs: Date.now(),
    connectionSuccessCount: (existing?.connectionSuccessCount ?? 0) + 1,
  };
  await putRecord(STORE_ADAPTERS, merged.id, merged, memoryAdapters);
  return merged;
}

export async function listRememberedAdapterProfiles(): Promise<ObdAdapterProfile[]> {
  const all = await getAllRecords(STORE_ADAPTERS, memoryAdapters);
  return all.sort((a, b) => b.lastConnectedAtMs - a.lastConnectedAtMs);
}

/**
 * Splits a raw frame log array into bounded chunks (< 48 KB and <= 120 entries each)
 * so that neither IndexedDB nor Firestore 1 MiB document limits can ever be exceeded.
 */
export function partitionFrameEntriesIntoChunks(
  sessionId: string,
  entries: readonly ObdRawFrameEntry[]
): ObdFrameLogChunk[] {
  if (entries.length === 0) return [];
  const chunks: ObdFrameLogChunk[] = [];
  let currentEntries: ObdRawFrameEntry[] = [];
  let currentBytes = 0;
  let chunkIndex = 0;

  for (const entry of entries) {
    // Scrub any accidental VIN in raw trace text before persistence
    const safePayload = scrubSensitiveDataForCloud(entry.payload).sanitizedText;
    const sanitizedEntry: ObdRawFrameEntry = {
      ...entry,
      payload: safePayload,
    };
    const entryBytes = safePayload.length * 2 + 48;

    if (
      currentEntries.length >= MAX_FRAMES_PER_CHUNK ||
      (currentEntries.length > 0 && currentBytes + entryBytes > MAX_BYTES_PER_CHUNK)
    ) {
      chunks.push({
        chunkId: `${sessionId}-chunk-${chunkIndex}`,
        sessionId,
        chunkIndex,
        entryCount: currentEntries.length,
        byteEstimate: currentBytes,
        entries: currentEntries,
        createdAtMs: Date.now(),
      });
      chunkIndex += 1;
      currentEntries = [];
      currentBytes = 0;
    }

    currentEntries.push(sanitizedEntry);
    currentBytes += entryBytes;
  }

  if (currentEntries.length > 0) {
    chunks.push({
      chunkId: `${sessionId}-chunk-${chunkIndex}`,
      sessionId,
      chunkIndex,
      entryCount: currentEntries.length,
      byteEstimate: currentBytes,
      entries: currentEntries,
      createdAtMs: Date.now(),
    });
  }

  return chunks;
}

export async function saveObdDiagnosticSession(
  session: ObdDiagnosticSessionRecord,
  rawFrames: readonly ObdRawFrameEntry[] = [],
  options?: { queueCloudDiagnosticLog?: boolean }
): Promise<{
  session: ObdDiagnosticSessionRecord;
  chunks: ObdFrameLogChunk[];
}> {
  const chunks = partitionFrameEntriesIntoChunks(session.id, rawFrames);
  const sanitizedSession: ObdDiagnosticSessionRecord = {
    ...session,
    redactedVinMask: maskVinForPersistence(session.redactedVinMask),
    frameChunkCount: chunks.length,
    updatedAtMs: Date.now(),
    schemaVersion: 2,
  };

  await putRecord(STORE_SESSIONS, sanitizedSession.id, sanitizedSession, memorySessions);
  for (const chunk of chunks) {
    await putRecord(STORE_FRAME_CHUNKS, chunk.chunkId, chunk, memoryFrameChunks);
  }

  // Enqueue a privacy-redacted summary into the existing offlineSyncQueue ('diagnosticLogs')
  if (options?.queueCloudDiagnosticLog && sanitizedSession.ownerId) {
    const dtcList = [
      ...sanitizedSession.storedDtcs.map((d) => `${d.code} [Stored/${d.ecuHeader}]`),
      ...sanitizedSession.pendingDtcs.map((d) => `${d.code} [Pending/${d.ecuHeader}]`),
      ...sanitizedSession.permanentDtcs.map((d) => `${d.code} [Permanent/${d.ecuHeader}]`),
    ];
    const rawSummary = [
      `OBD-II Session: ${sanitizedSession.title}`,
      `Adapter: ${sanitizedSession.adapterName} (${sanitizedSession.transportType})`,
      `Protocol: ${sanitizedSession.protocolName} [${sanitizedSession.protocolCode}]`,
      `Supply Voltage: ${sanitizedSession.supplyVoltageV !== null ? `${sanitizedSession.supplyVoltageV.toFixed(2)}V` : 'N/A'}`,
      `DTCs (${dtcList.length}): ${dtcList.join(', ') || 'None (0 DTCs)'}`,
      `Frame Chunks Saved: ${chunks.length}`,
    ].join(' | ');

    const scrubbed = scrubSensitiveDataForCloud(rawSummary);
    await enqueueOfflineMutation({
      uid: sanitizedSession.ownerId,
      collection: 'diagnosticLogs',
      docId: `obd-log-${sanitizedSession.id}`,
      payload: {
        id: `obd-log-${sanitizedSession.id}`,
        ownerId: sanitizedSession.ownerId,
        title: scrubSensitiveDataForCloud(sanitizedSession.title).sanitizedText.slice(0, 150),
        dtcCode: sanitizedSession.storedDtcs[0]?.code || sanitizedSession.pendingDtcs[0]?.code || 'OBD-II',
        ecuModel: `${sanitizedSession.vehicleManufacturer || 'OBD-II'} ${sanitizedSession.vehicleModel || sanitizedSession.protocolName}`.slice(0, 110),
        sourceType: 'BENCH_SNAPSHOT',
        summary: scrubbed.sanitizedText.slice(0, 11000),
        sourceCount: 0,
        schemaVersion: 2,
      },
    });
  }

  return { session: sanitizedSession, chunks };
}

export async function listSavedObdDiagnosticSessions(
  ownerId?: string
): Promise<ObdDiagnosticSessionRecord[]> {
  const all = await getAllRecords(STORE_SESSIONS, memorySessions);
  const filtered = ownerId ? all.filter((s) => s.ownerId === ownerId || s.ownerId === 'local-technician') : all;
  return filtered.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export async function getObdSessionFrameChunks(
  sessionId: string
): Promise<ObdFrameLogChunk[]> {
  const all = await getAllRecords(STORE_FRAME_CHUNKS, memoryFrameChunks);
  return all
    .filter((c) => c.sessionId === sessionId)
    .sort((a, b) => a.chunkIndex - b.chunkIndex);
}

export async function saveMode04ClearAuditRecord(
  audit: Mode04ClearAuditRecord
): Promise<void> {
  await putRecord(STORE_MODE04_AUDITS, audit.auditId, audit, memoryMode04Audits);
}

export async function listMode04ClearAuditRecords(
  sessionId?: string
): Promise<Mode04ClearAuditRecord[]> {
  const all = await getAllRecords(STORE_MODE04_AUDITS, memoryMode04Audits);
  const filtered = sessionId ? all.filter((a) => a.sessionId === sessionId) : all;
  return filtered.sort((a, b) => b.executedAtMs - a.executedAtMs);
}

/**
 * Builds a structured, privacy-redacted advisory payload for the Unified AI Orchestrator.
 * Raw hex frames and full/partial VINs are never sent to the AI model.
 */
export function buildPrivacySafeObdAiPayload(
  session: ObdDiagnosticSessionRecord
): { payload: ObdAiDiagnosticPayload; formattedPrompt: string } {
  const availableLiveMetrics: Record<string, string> = {};
  const unsupportedOrMissingPids: string[] = [];

  for (const [key, val] of Object.entries(session.latestLiveMetrics)) {
    const def = OBD_PID_CATALOG[key as ObdPidKey];
    const label = def ? `${def.shortLabel} (${key})` : key;
    if (val.status === 'AVAILABLE' && val.value !== undefined) {
      availableLiveMetrics[label] = `${val.value} ${val.unit || ''}`.trim();
    } else {
      unsupportedOrMissingPids.push(`${label}: ${val.status}`);
    }
  }

  const freezeFrameSummary = session.freezeFrames.map((ff) => {
    const m: Record<string, string> = {};
    for (const [k, v] of Object.entries(ff.metrics)) {
      const def = OBD_PID_CATALOG[k as ObdPidKey];
      const lbl = def ? def.shortLabel : k;
      if (v.status === 'AVAILABLE' && v.value !== undefined) {
        m[lbl] = `${v.value} ${v.unit || ''}`.trim();
      }
    }
    return {
      frameNumber: ff.frameNumber,
      triggerDtc: ff.triggerDtc,
      metrics: m,
    };
  });

  const payload: ObdAiDiagnosticPayload = {
    sessionTitle: scrubSensitiveDataForCloud(session.title).sanitizedText,
    protocolName: session.protocolName,
    vehicleContextLabel: `${session.vehicleManufacturer || 'OBD-II Vehicle'} ${session.vehicleModel || ''}`.trim(),
    supplyVoltageV: session.supplyVoltageV,
    storedDtcs: session.storedDtcs.map((d) => ({
      code: d.code,
      ecuHeader: d.ecuHeader,
      ecuRoleLabel: d.ecuRoleLabel,
      description: d.description,
    })),
    pendingDtcs: session.pendingDtcs.map((d) => ({
      code: d.code,
      ecuHeader: d.ecuHeader,
      description: d.description,
    })),
    permanentDtcs: session.permanentDtcs.map((d) => ({
      code: d.code,
      ecuHeader: d.ecuHeader,
      description: d.description,
    })),
    freezeFrameSummary,
    availableLiveMetrics,
    unsupportedOrMissingPids,
  };

  const rawPrompt = [
    `[OBD-II STRUCTURED DIAGNOSTIC EVIDENCE — ADVISORY ANALYSIS ONLY]`,
    `Vehicle Context: ${payload.vehicleContextLabel} | Protocol: ${payload.protocolName}`,
    `Adapter / Module Supply Voltage: ${payload.supplyVoltageV !== null ? `${payload.supplyVoltageV.toFixed(2)} V` : 'Not Available'}`,
    `Stored DTCs (Mode 03): ${
      payload.storedDtcs.map((d) => `${d.code} (${d.ecuHeader} ${d.ecuRoleLabel}: ${d.description})`).join('; ') || 'None'
    }`,
    `Pending DTCs (Mode 07): ${
      payload.pendingDtcs.map((d) => `${d.code} (${d.ecuHeader}: ${d.description})`).join('; ') || 'None'
    }`,
    `Permanent DTCs (Mode 0A): ${
      payload.permanentDtcs.map((d) => `${d.code} (${d.ecuHeader}: ${d.description})`).join('; ') || 'None'
    }`,
    `Freeze-Frame Snapshots (Mode 02): ${
      payload.freezeFrameSummary
        .map(
          (ff) =>
            `Frame #${ff.frameNumber} (Trigger: ${ff.triggerDtc || 'None'}): ${Object.entries(ff.metrics)
              .map(([k, v]) => `${k}=${v}`)
              .join(', ')}`
        )
        .join(' | ') || 'None captured'
    }`,
    `Live Telemetry (Mode 01 AVAILABLE): ${
      Object.entries(payload.availableLiveMetrics)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ') || 'None'
    }`,
    `Provide root-cause electrical diagnostic hypotheses, pinout/harness test points, and oscilloscope verification steps.`,
  ].join('\n');

  const scrubbedPrompt = scrubSensitiveDataForCloud(rawPrompt).sanitizedText;
  return {
    payload,
    formattedPrompt: scrubbedPrompt,
  };
}

export function resetObdPersistenceForTests(): void {
  memoryAdapters.clear();
  memorySessions.clear();
  memoryFrameChunks.clear();
  memoryMode04Audits.clear();
}
