/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type express from 'express';
import {
  approveAdaptiveKnowledgeItem,
  listAdaptiveKnowledgeQueue,
  rejectOrSupersedeAdaptiveItem,
} from '../../services/ai/adaptiveKnowledgeEngine';
import {
  type AuthenticatedRequest,
  requireAuthOrTrialSession,
  requirePinOrFirebaseAdmin,
  resolveAdminActor,
  verifyFirebaseIdToken,
} from '../services/firebaseAuthMiddleware';
import {
  executeFreeTierGatewayPrompt,
  getGatewayAuditLog,
  getGatewayUsageSnapshot,
  recordAdminKnowledgeAuditEvent,
  recordCredentialRotationAudit,
  setEmergencyCloudShutoff,
  setFreeTierModelAllowlistState,
  setGatewayQuotaLimits,
} from '../services/geminiFreeTierGateway';
import {
  getFreeTierPoolSnapshot,
  getQuotaManagerSnapshot,
  resolveVoicePriorityModelCascade,
} from '../services/geminiFreeTierRouter';
import { requireActiveLicense } from '../services/licenseService';
import {
  maskUidForDiagnostics,
  probePostgresConnection,
} from '../services/connectionHealthService';

export interface AdminAiRoutesDeps {
  smallJsonParser: express.RequestHandler;
  aiRateAndConcurrencyGuard: express.RequestHandler;
}

/**
 * Registers Unified AI Gateway (M4), Admin AI Control Center (M8), Quota Status,
 * and Connection Health probe routes.
 */
export function registerAdminAiRoutes(
  app: express.Express,
  deps: AdminAiRoutesDeps
): void {
  const { smallJsonParser, aiRateAndConcurrencyGuard } = deps;

  app.post(
    '/api/autoelectric/ai/gateway',
    requireAuthOrTrialSession,
    requireActiveLicense,
    aiRateAndConcurrencyGuard,
    smallJsonParser,
    async (req: AuthenticatedRequest, res) => {
      const { model, prompt, systemInstruction } = req.body || {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({
          error: 'Missing or empty prompt.',
          code: 'INVALID_REQUEST',
        });
      }
      if (prompt.length > 6000) {
        return res.status(400).json({
          error: 'Prompt exceeds maximum length (6000 chars).',
          code: 'INVALID_REQUEST',
        });
      }

      const requestedModel = typeof model === 'string' ? model.trim() : '';
      const result = await executeFreeTierGatewayPrompt({
        modelId: requestedModel,
        prompt,
        systemInstruction:
          typeof systemInstruction === 'string' ? systemInstruction.slice(0, 2000) : undefined,
        actor: req.authUser?.uid || 'authenticated-user',
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({
          error: result.error,
          code: result.code,
          fallbackToLocalAi: result.fallbackToLocalAi,
        });
      }

      return res.json({
        status: 'SUCCESS',
        reply: result.reply,
        model: result.model,
        privacyRedactions: result.privacyRedactions ?? 0,
        timestamp: new Date().toISOString(),
      });
    }
  );

  app.get('/api/autoelectric/admin/ai/overview', requirePinOrFirebaseAdmin, (_req, res) => {
    const gateway = getGatewayUsageSnapshot();
    const knowledgeQueue = listAdaptiveKnowledgeQueue();
    const auditLog = getGatewayAuditLog();
    return res.json({
      status: 'SUCCESS',
      gateway,
      knowledgeAnalytics: {
        totalCaptured: knowledgeQueue.all.length,
        pendingReviewCount: knowledgeQueue.pendingReview.length,
        conflictCount: knowledgeQueue.conflicts.length,
        trustedCount: knowledgeQueue.trusted.length,
      },
      knowledgeQueue,
      auditLog,
      timestamp: new Date().toISOString(),
    });
  });

  app.post(
    '/api/autoelectric/admin/ai/allowlist',
    requirePinOrFirebaseAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      const { modelId, enabled, freeTierEligibilityVerified, verificationNotes } = req.body || {};
      const result = setFreeTierModelAllowlistState({
        modelId: typeof modelId === 'string' ? modelId : '',
        enabled: Boolean(enabled),
        freeTierEligibilityVerified: Boolean(freeTierEligibilityVerified),
        verificationNotes: typeof verificationNotes === 'string' ? verificationNotes : undefined,
        actor: resolveAdminActor(req),
      });
      if (!result.ok) {
        return res.status(result.statusCode).json({
          error: result.error,
          code: result.statusCode === 403 ? 'ALLOWLIST_FORBIDDEN' : 'INVALID_REQUEST',
        });
      }
      return res.json({
        status: 'SUCCESS',
        entry: result.entry,
        gateway: getGatewayUsageSnapshot(),
      });
    }
  );

  app.post(
    '/api/autoelectric/admin/ai/shutoff',
    requirePinOrFirebaseAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      const { active, reason } = req.body || {};
      setEmergencyCloudShutoff({
        active: Boolean(active),
        reason: typeof reason === 'string' ? reason : undefined,
        actor: resolveAdminActor(req),
      });
      return res.json({
        status: 'SUCCESS',
        gateway: getGatewayUsageSnapshot(),
      });
    }
  );

  app.post(
    '/api/autoelectric/admin/ai/quota',
    requirePinOrFirebaseAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      const { dailyQuotaLimit, rpmLimit } = req.body || {};
      setGatewayQuotaLimits({
        dailyQuotaLimit: dailyQuotaLimit !== undefined ? Number(dailyQuotaLimit) : undefined,
        rpmLimit: rpmLimit !== undefined ? Number(rpmLimit) : undefined,
        actor: resolveAdminActor(req),
      });
      return res.json({
        status: 'SUCCESS',
        gateway: getGatewayUsageSnapshot(),
      });
    }
  );

  app.post(
    '/api/autoelectric/admin/ai/credential-rotation',
    requirePinOrFirebaseAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      const { note, intervalDays } = req.body || {};
      const rotation = recordCredentialRotationAudit({
        actor: resolveAdminActor(req),
        note: typeof note === 'string' ? note : '',
        intervalDays: intervalDays !== undefined ? Number(intervalDays) : undefined,
      });
      return res.json({
        status: 'SUCCESS',
        credentialRotation: rotation,
      });
    }
  );

  app.post(
    '/api/autoelectric/admin/ai/knowledge/approve',
    requirePinOrFirebaseAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      const { id, targetStatus, reviewNote } = req.body || {};
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Missing record id.', code: 'INVALID_REQUEST' });
      }
      const status = targetStatus === 'VERIFIED' ? 'VERIFIED' : 'TECHNICIAN_CONFIRMED';
      const outcome = approveAdaptiveKnowledgeItem({
        id,
        targetStatus: status,
        approverActor: resolveAdminActor(req),
        approverRole: 'ADMIN',
        reviewNote: typeof reviewNote === 'string' ? reviewNote : undefined,
      });
      if (!outcome.ok) {
        return res.status(404).json({ error: outcome.error, code: 'RECORD_NOT_FOUND' });
      }
      recordAdminKnowledgeAuditEvent({
        actor: resolveAdminActor(req),
        action: 'KNOWLEDGE_APPROVED',
        targetId: id,
        detail: `Approved adaptive knowledge record as ${status}.`,
      });
      return res.json({
        status: 'SUCCESS',
        item: outcome.item,
      });
    }
  );

  app.post(
    '/api/autoelectric/admin/ai/knowledge/reject',
    requirePinOrFirebaseAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      const { id, targetStatus, reason } = req.body || {};
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Missing record id.', code: 'INVALID_REQUEST' });
      }
      const status = targetStatus === 'SUPERSEDED' ? 'SUPERSEDED' : 'REJECTED';
      const outcome = rejectOrSupersedeAdaptiveItem({
        id,
        targetStatus: status,
        actor: resolveAdminActor(req),
        reason: typeof reason === 'string' ? reason : 'Rejected by administrator.',
      });
      if (!outcome.ok) {
        return res.status(404).json({ error: outcome.error, code: 'RECORD_NOT_FOUND' });
      }
      recordAdminKnowledgeAuditEvent({
        actor: resolveAdminActor(req),
        action: 'KNOWLEDGE_REJECTED',
        targetId: id,
        detail: `Marked adaptive knowledge record as ${status}.`,
      });
      return res.json({
        status: 'SUCCESS',
        item: outcome.item,
      });
    }
  );

  app.get('/api/autoelectric/admin/ai/audit-log', requirePinOrFirebaseAdmin, (_req, res) => {
    return res.json({
      status: 'SUCCESS',
      auditLog: getGatewayAuditLog(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get(
    '/api/autoelectric/ai/quota-status',
    requireAuthOrTrialSession,
    (_req: AuthenticatedRequest, res) => {
      return res.json({
        status: 'SUCCESS',
        pool: getFreeTierPoolSnapshot(),
        voiceSdkCascade: resolveVoicePriorityModelCascade(),
        quotaManager: getQuotaManagerSnapshot(),
        checkedAt: new Date().toISOString(),
      });
    }
  );

  app.get(
    '/api/autoelectric/diagnostics/connection-health',
    requireAuthOrTrialSession,
    async (req: AuthenticatedRequest, res) => {
      try {
        const authKind: 'FIREBASE_ID_TOKEN' | 'TRIAL_PIN' | 'MASTER_ADMIN_PIN' = req.isPinAdmin
          ? 'MASTER_ADMIN_PIN'
          : req.trialAccess
            ? 'TRIAL_PIN'
            : 'FIREBASE_ID_TOKEN';
        let serverFirebaseVerified = authKind === 'FIREBASE_ID_TOKEN';
        let uidMasked = maskUidForDiagnostics(req.authUser?.uid);
        let emailVerified = Boolean(req.authUser?.emailVerified);

        const extraFirebaseToken =
          typeof req.headers['x-firebase-id-token'] === 'string'
            ? req.headers['x-firebase-id-token'].trim()
            : '';
        if (!serverFirebaseVerified && extraFirebaseToken) {
          try {
            const decoded = await verifyFirebaseIdToken(extraFirebaseToken);
            serverFirebaseVerified = true;
            uidMasked = maskUidForDiagnostics(decoded.uid);
            emailVerified = Boolean(decoded.emailVerified);
          } catch {
            serverFirebaseVerified = false;
          }
        }

        const cloudSqlPostgres = await probePostgresConnection();
        const overallStatus =
          cloudSqlPostgres.status === 'CONNECTED'
            ? 'HEALTHY'
            : cloudSqlPostgres.status === 'NOT_CONFIGURED'
              ? 'POSTGRES_UNCONFIGURED'
              : 'DEGRADED';

        return res.json({
          status: overallStatus,
          checkedAt: new Date().toISOString(),
          firebaseAuth: {
            serverVerified: serverFirebaseVerified,
            authKind,
            uidMasked,
            emailVerified,
          },
          cloudSqlPostgres,
        });
      } catch (err: unknown) {
        console.error('[ConnectionHealth] Diagnostic probe error:', err);
        return res.status(500).json({
          error: 'Connection health diagnostic failed.',
          code: 'CONNECTION_HEALTH_ERROR',
        });
      }
    }
  );
}
