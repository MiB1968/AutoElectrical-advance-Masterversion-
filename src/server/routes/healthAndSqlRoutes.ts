/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type express from 'express';
import type { AuthRequest } from '../../middleware/auth';
import {
  getOrCreateUser,
  listDiagnosticSessionsByUid,
  upsertDiagnosticSessionForUid,
} from '../../db/users';
import { isSqlConfigured } from '../../db';
import { resolveImageAnalysisProviderName } from '../services/imageAnalysisProvider';
import { isStrictProductionSecrets } from '../services/secretsPolicy';
import { getGatewayUsageSnapshot } from '../services/geminiFreeTierGateway';

export interface HealthAndSqlRoutesDeps {
  requireAuth: express.RequestHandler;
  smallJsonParser: express.RequestHandler;
  hasConfiguredGeminiKeys: () => boolean;
}

/**
 * Registers health diagnostics and authenticated Cloud SQL PostgreSQL user/session endpoints.
 */
export function registerHealthAndSqlRoutes(
  app: express.Express,
  deps: HealthAndSqlRoutesDeps
): void {
  const { requireAuth, smallJsonParser, hasConfiguredGeminiKeys } = deps;

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ONLINE',
      uptimeSec: Math.floor(process.uptime()),
      persistence: {
        durableDataDirConfigured: Boolean(process.env.VECL_DATA_DIR?.trim()),
        strictProductionSecrets: isStrictProductionSecrets(),
        sqlConfigured: isSqlConfigured(),
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/autoelectric/health', (_req, res) => {
    const provider = resolveImageAnalysisProviderName();
    const hasGeminiKey = hasConfiguredGeminiKeys();
    res.json({
      status: 'ONLINE',
      authProtected: true,
      serviceMode: provider === 'manual' ? 'MANUAL_REVIEW' : 'AI_IMAGE_ANALYSIS',
      hasApiKey: hasGeminiKey,
      hasGeminiKey,
      imageAnalysisProvider: provider,
      freeTierGateway: {
        cloudShutoffActive: getGatewayUsageSnapshot().cloudShutoffActive,
        enabledAllowlistModels: getGatewayUsageSnapshot()
          .allowlist.filter((m) => m.enabled)
          .map((m) => m.modelId),
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/sql/me', requireAuth, async (req: AuthRequest, res) => {
    if (!isSqlConfigured()) {
      return res.status(503).json({
        error: 'Cloud SQL PostgreSQL is not configured in this environment.',
        code: 'SQL_NOT_CONFIGURED',
      });
    }
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
      }
      const user = await getOrCreateUser(
        uid,
        req.user?.email || '',
        typeof req.user?.name === 'string' ? req.user.name : null
      );
      return res.json({ status: 'SUCCESS', user });
    } catch (error: unknown) {
      console.error('[CloudSQL] Failed to sync user profile:', error);
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to sync user profile.',
      });
    }
  });

  app.get('/api/sql/diagnostic-sessions', requireAuth, async (req: AuthRequest, res) => {
    if (!isSqlConfigured()) {
      return res.status(503).json({
        error: 'Cloud SQL PostgreSQL is not configured in this environment.',
        code: 'SQL_NOT_CONFIGURED',
      });
    }
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
      }
      const sessions = await listDiagnosticSessionsByUid(uid);
      return res.json({ status: 'SUCCESS', sessions });
    } catch (error: unknown) {
      console.error('[CloudSQL] Failed to list diagnostic sessions:', error);
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load diagnostic sessions.',
      });
    }
  });

  app.post(
    '/api/sql/diagnostic-sessions',
    requireAuth,
    smallJsonParser,
    async (req: AuthRequest, res) => {
      if (!isSqlConfigured()) {
        return res.status(503).json({
          error: 'Cloud SQL PostgreSQL is not configured in this environment.',
          code: 'SQL_NOT_CONFIGURED',
        });
      }
      try {
        const uid = req.user?.uid;
        if (!uid) {
          return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
        }
        const sessionKey = typeof req.body?.sessionKey === 'string' ? req.body.sessionKey.trim() : '';
        const vehicleMake =
          typeof req.body?.vehicleMake === 'string' ? req.body.vehicleMake.trim() : '';
        const vehicleModel =
          typeof req.body?.vehicleModel === 'string' ? req.body.vehicleModel.trim() : '';
        if (!sessionKey || !vehicleMake || !vehicleModel) {
          return res.status(400).json({
            error: 'sessionKey, vehicleMake, and vehicleModel are required.',
            code: 'INVALID_SESSION_PAYLOAD',
          });
        }
        const rawYear = req.body?.vehicleYear;
        const parsedYear =
          typeof rawYear === 'number' && Number.isInteger(rawYear) && rawYear >= 1950 && rawYear <= 2100
            ? rawYear
            : null;
        const record = await upsertDiagnosticSessionForUid(uid, req.user?.email || '', {
          sessionKey,
          vehicleMake,
          vehicleModel,
          vehicleYear: parsedYear,
          chassisCode: typeof req.body?.chassisCode === 'string' ? req.body.chassisCode : null,
          notes: typeof req.body?.notes === 'string' ? req.body.notes : null,
          activeDtcs: typeof req.body?.activeDtcs === 'string' ? req.body.activeDtcs : null,
        });
        return res.json({ status: 'SUCCESS', session: record });
      } catch (error: unknown) {
        console.error('[CloudSQL] Failed to save diagnostic session:', error);
        return res.status(500).json({
          error: error instanceof Error ? error.message : 'Failed to save diagnostic session.',
        });
      }
    }
  );
}
