/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type express from 'express';
import {
  AuthenticatedRequest,
  requireFirebaseAuth,
  requireSuperAdmin,
} from '../services/firebaseAuthMiddleware';
import {
  getExecutiveDirectorySnapshot,
  removeExecutiveMember,
  resolveExecutiveUserAccess,
  setExecutiveMemberRole,
} from '../services/executiveAdminRegistryService';

export function registerExecutiveAuthRoutes(
  app: express.Express,
  smallJsonParser: express.RequestHandler
): void {
  app.get('/api/autoelectric/executive/me', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser;
    if (!authUser) {
      return res.status(401).json({
        error: 'Verified Google Sign-In required.',
        code: 'AUTH_REQUIRED',
      });
    }
    const resolution = resolveExecutiveUserAccess({
      uid: authUser.uid,
      email: authUser.email,
      emailVerified: authUser.emailVerified,
    });
    return res.json({
      status: 'SUCCESS',
      profile: resolution,
    });
  });

  app.get('/api/autoelectric/executive/users', requireSuperAdmin, (_req, res) => {
    const snapshot = getExecutiveDirectorySnapshot();
    return res.json({
      status: 'SUCCESS',
      ...snapshot,
    });
  });

  app.post(
    '/api/autoelectric/executive/users/role',
    requireSuperAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      try {
        const { email, role, accessStatus, note } = req.body || {};
        if (!email || typeof email !== 'string') {
          return res.status(400).json({
            error: 'Valid Gmail address is required.',
            code: 'INVALID_EMAIL_ADDRESS',
          });
        }
        const record = setExecutiveMemberRole({
          targetEmail: email,
          role: role === 'ADMIN' ? 'ADMIN' : 'MEMBER',
          accessStatus: accessStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ALLOWED',
          note: typeof note === 'string' ? note : undefined,
          actorEmail: req.authUser?.email || 'super-admin',
        });
        return res.json({
          status: 'SUCCESS',
          member: record,
          ...getExecutiveDirectorySnapshot(),
        });
      } catch (err: unknown) {
        const code = err instanceof Error ? err.message : 'ROLE_UPDATE_FAILED';
        if (code === 'CANNOT_MODIFY_SUPER_ADMIN') {
          return res.status(403).json({
            error: 'Super Admin owner role cannot be demoted or suspended.',
            code,
          });
        }
        if (code === 'INVALID_EMAIL_ADDRESS') {
          return res.status(400).json({
            error: 'Enter a valid Gmail / Google email address.',
            code,
          });
        }
        return res.status(400).json({
          error: 'Failed to update Gmail account role.',
          code,
        });
      }
    }
  );

  app.post(
    '/api/autoelectric/executive/users/remove',
    requireSuperAdmin,
    smallJsonParser,
    (req: AuthenticatedRequest, res) => {
      try {
        const { email } = req.body || {};
        if (!email || typeof email !== 'string') {
          return res.status(400).json({
            error: 'Valid Gmail address is required.',
            code: 'INVALID_EMAIL_ADDRESS',
          });
        }
        const out = removeExecutiveMember({
          targetEmail: email,
          actorEmail: req.authUser?.email || 'super-admin',
        });
        return res.json({
          status: 'SUCCESS',
          removed: out.removed,
          ...getExecutiveDirectorySnapshot(),
        });
      } catch (err: unknown) {
        const code = err instanceof Error ? err.message : 'REMOVE_FAILED';
        if (code === 'CANNOT_MODIFY_SUPER_ADMIN') {
          return res.status(403).json({
            error: 'Super Admin owner account cannot be removed.',
            code,
          });
        }
        return res.status(400).json({
          error: 'Failed to remove Gmail account entry.',
          code,
        });
      }
    }
  );
}
