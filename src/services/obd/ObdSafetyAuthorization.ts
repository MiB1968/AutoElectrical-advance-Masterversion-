/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  Mode04AuthorizationToken,
  Mode04ClearAuditRecord,
  Mode04PreClearSnapshot,
  ObdDtcRecord,
  ObdFreezeFrameSnapshot,
} from './ObdTypes';

export const MODE04_TOKEN_TTL_MS = 60_000;

export const MODE04_REQUIRED_WARNINGS: readonly string[] = [
  'Mode 04 clears all Stored (Mode 03) and Pending (Mode 07) Diagnostic Trouble Codes across responding powertrain controllers.',
  'Mode 04 permanently erases captured Mode 02 Freeze-Frame telemetry and Mode 06 on-board monitoring test results.',
  'Mode 04 resets all I/M Readiness Monitors to NOT READY / INCOMPLETE, which will cause an immediate emissions inspection failure until drive cycles complete.',
  'Mode 0A Permanent DTCs CANNOT be erased by Mode 04; the vehicle ECU will only clear Permanent DTCs after verifying repair completion over a valid drive cycle.',
  'Clearing codes does NOT repair the underlying electrical or mechanical fault. Perform only with Key ON, Engine OFF (KOEO) and vehicle stationary.',
] as const;

export interface IssueMode04TokenInput {
  userId: string;
  operatorAccessMode: string;
  sessionId: string;
  adapterId: string;
  vehicleSignature: string;
  preClearSnapshot: Mode04PreClearSnapshot | null;
  warningsAcknowledged: boolean;
  typedConfirmation: string;
  executionSource: 'DIRECT_UI_CONFIRMATION' | 'VOICE_COMMAND' | 'AI_ASSISTANT' | 'BACKGROUND_TASK';
  nowMs?: number;
}

/**
 * Mode 04 (Clear DTCs and Stored Values) Safety & Single-Use Authorization Manager.
 * Enforces:
 * - Active Trial PIN (`TRIAL_ACTIVE`) or Master Admin (`ADMIN`) credential tier.
 * - Mandatory pre-clear snapshot (Mode 03, Mode 07, Mode 0A, Mode 02 freeze-frame).
 * - Explicit warning acknowledgment and typed `CLEAR` confirmation.
 * - Strict rejection of voice commands, AI assistant actions, or background jobs.
 * - Short-lived (60s TTL), single-use token bound to `(userId, sessionId, adapterId, vehicleSignature, preClearSnapshotId)`.
 * - Immediate invalidation on disconnect, reconnect, session restore, adapter state transition, expiry, or first consumption.
 */
export class ObdSafetyAuthorizationGate {
  private activeTokens = new Map<string, Mode04AuthorizationToken>();
  private preClearSnapshots = new Map<string, Mode04PreClearSnapshot>();
  private readonly auditRecords: Mode04ClearAuditRecord[] = [];

  public recordPreClearSnapshot(input: {
    sessionId: string;
    adapterId: string;
    vehicleSignature: string;
    storedDtcs: ObdDtcRecord[];
    pendingDtcs: ObdDtcRecord[];
    permanentDtcs: ObdDtcRecord[];
    freezeFrames: ObdFreezeFrameSnapshot[];
  }): Mode04PreClearSnapshot {
    const now = Date.now();
    const snapshotId = `snap-m04-${now}-${Math.random().toString(36).slice(2, 8)}`;
    const snapshot: Mode04PreClearSnapshot = {
      snapshotId,
      sessionId: input.sessionId,
      adapterId: input.adapterId,
      vehicleSignature: input.vehicleSignature,
      storedDtcs: [...input.storedDtcs],
      pendingDtcs: [...input.pendingDtcs],
      permanentDtcs: [...input.permanentDtcs],
      freezeFrames: [...input.freezeFrames],
      capturedAtMs: now,
    };
    this.preClearSnapshots.set(snapshotId, snapshot);
    return snapshot;
  }

  public getPreClearSnapshot(snapshotId: string): Mode04PreClearSnapshot | undefined {
    return this.preClearSnapshots.get(snapshotId);
  }

  public issueAuthorizationToken(input: IssueMode04TokenInput): Mode04AuthorizationToken {
    if (input.executionSource !== 'DIRECT_UI_CONFIRMATION') {
      throw new Error(
        `Mode 04 authorization rejected: "${input.executionSource}" cannot authorize or execute Mode 04 clear codes. Direct technician UI confirmation is required.`
      );
    }

    if (
      input.operatorAccessMode !== 'TRIAL_ACTIVE' &&
      input.operatorAccessMode !== 'ADMIN'
    ) {
      throw new Error(
        `Mode 04 authorization rejected: active Trial PIN or Master Admin session required (current access mode: "${input.operatorAccessMode}").`
      );
    }

    if (!input.userId || !input.sessionId || !input.adapterId || !input.vehicleSignature) {
      throw new Error(
        'Mode 04 authorization rejected: userId, sessionId, adapterId, and vehicleSignature must all be bound.'
      );
    }

    if (!input.preClearSnapshot) {
      throw new Error(
        'Mode 04 authorization rejected: a pre-clear diagnostic snapshot (Mode 03/07/0A/02) must be captured before clearing codes.'
      );
    }

    if (
      input.preClearSnapshot.sessionId !== input.sessionId ||
      input.preClearSnapshot.adapterId !== input.adapterId ||
      input.preClearSnapshot.vehicleSignature !== input.vehicleSignature
    ) {
      throw new Error(
        'Mode 04 authorization rejected: pre-clear snapshot does not match the active session, adapter, or vehicle signature.'
      );
    }

    if (!input.warningsAcknowledged) {
      throw new Error(
        'Mode 04 authorization rejected: technician must acknowledge the Mode 04 readiness and freeze-frame erasure warnings.'
      );
    }

    if (input.typedConfirmation.trim() !== 'CLEAR') {
      throw new Error(
        'Mode 04 authorization rejected: technician must type exact confirmation word "CLEAR".'
      );
    }

    // Invalidate any prior unconsumed tokens for this session before issuing a fresh single-use token
    this.invalidateAllTokens('Superseded by newly issued Mode 04 token');

    const now = input.nowMs ?? Date.now();
    const tokenId = `m04-tok-${now}-${Math.random().toString(36).slice(2, 10)}`;

    const token: Mode04AuthorizationToken = {
      tokenId,
      userId: input.userId,
      operatorRole: input.operatorAccessMode,
      sessionId: input.sessionId,
      adapterId: input.adapterId,
      vehicleSignature: input.vehicleSignature,
      preClearSnapshotId: input.preClearSnapshot.snapshotId,
      typedConfirmation: 'CLEAR',
      warningsAcknowledged: true,
      origin: 'DIRECT_UI_CONFIRMATION',
      issuedAtMs: now,
      expiresAtMs: now + MODE04_TOKEN_TTL_MS,
      consumed: false,
    };

    this.activeTokens.set(tokenId, token);
    return { ...token };
  }

  /**
   * Validates and atomically consumes a single-use Mode 04 authorization token.
   * Throws an descriptive security error if the token is missing, already used,
   * expired, invalidated by disconnect/state change, or mismatched in context.
   */
  public validateAndConsumeToken(params: {
    tokenId: string;
    userId: string;
    sessionId: string;
    adapterId: string;
    vehicleSignature: string;
    executionSource?: 'DIRECT_UI_CONFIRMATION' | 'VOICE_COMMAND' | 'AI_ASSISTANT' | 'BACKGROUND_TASK';
    nowMs?: number;
  }): Mode04AuthorizationToken {
    if (
      params.executionSource &&
      params.executionSource !== 'DIRECT_UI_CONFIRMATION'
    ) {
      throw new Error(
        `Mode 04 execution blocked: "${params.executionSource}" is prohibited from triggering Mode 04.`
      );
    }

    const token = this.activeTokens.get(params.tokenId);
    if (!token) {
      throw new Error('Mode 04 execution blocked: authorization token not found or never issued.');
    }

    if (token.consumed) {
      throw new Error(
        'Mode 04 execution blocked: single-use authorization token has already been consumed.'
      );
    }

    if (token.invalidatedReason) {
      throw new Error(
        `Mode 04 execution blocked: authorization token was invalidated (${token.invalidatedReason}).`
      );
    }

    const now = params.nowMs ?? Date.now();
    if (now > token.expiresAtMs) {
      token.invalidatedReason = 'Token TTL expired';
      throw new Error('Mode 04 execution blocked: authorization token has expired.');
    }

    if (
      token.userId !== params.userId ||
      token.sessionId !== params.sessionId ||
      token.adapterId !== params.adapterId ||
      token.vehicleSignature !== params.vehicleSignature
    ) {
      token.invalidatedReason = 'Context binding mismatch (user/session/adapter/vehicle)';
      throw new Error(
        'Mode 04 execution blocked: token context binding mismatch across user, session, adapter, or vehicle.'
      );
    }

    token.consumed = true;
    return { ...token };
  }

  /**
   * Immediately invalidates all outstanding Mode 04 tokens (called on disconnect,
   * reconnect, session restoration, or state machine boundary transition).
   */
  public invalidateAllTokens(reason: string): number {
    let invalidatedCount = 0;
    for (const token of this.activeTokens.values()) {
      if (!token.consumed && !token.invalidatedReason) {
        token.invalidatedReason = reason;
        invalidatedCount += 1;
      }
    }
    return invalidatedCount;
  }

  public recordAuditLog(input: {
    consumedToken: Mode04AuthorizationToken;
    preClearSnapshot: Mode04PreClearSnapshot;
    postClearStoredDtcs: ObdDtcRecord[];
    postClearPendingDtcs: ObdDtcRecord[];
    postClearPermanentDtcs: ObdDtcRecord[];
    mode04RawResponse: string;
  }): Mode04ClearAuditRecord {
    const now = Date.now();
    const preClearCodes = Array.from(
      new Set([
        ...input.preClearSnapshot.storedDtcs.map((d) => d.code),
        ...input.preClearSnapshot.pendingDtcs.map((d) => d.code),
      ])
    );
    const postStoredCodes = input.postClearStoredDtcs.map((d) => d.code);
    const postPendingCodes = input.postClearPendingDtcs.map((d) => d.code);
    const postPermanentCodes = input.postClearPermanentDtcs.map((d) => d.code);

    const record: Mode04ClearAuditRecord = {
      auditId: `m04-audit-${now}-${Math.random().toString(36).slice(2, 8)}`,
      userId: input.consumedToken.userId,
      operatorRole: input.consumedToken.operatorRole,
      sessionId: input.consumedToken.sessionId,
      adapterId: input.consumedToken.adapterId,
      vehicleSignature: input.consumedToken.vehicleSignature,
      preClearSnapshotId: input.preClearSnapshot.snapshotId,
      preClearDtcCodes: preClearCodes,
      postClearStoredDtcCodes: postStoredCodes,
      postClearPendingDtcCodes: postPendingCodes,
      postClearPermanentDtcCodes: postPermanentCodes,
      mode04RawResponse: input.mode04RawResponse,
      verificationPassed: postStoredCodes.length === 0 && postPendingCodes.length === 0,
      executedAtMs: now,
    };

    this.auditRecords.unshift(record);
    return record;
  }

  public getAuditRecords(): readonly Mode04ClearAuditRecord[] {
    return [...this.auditRecords];
  }
}
