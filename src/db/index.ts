/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isSqlConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.SQL_HOST?.trim() &&
      env.SQL_USER?.trim() &&
      env.SQL_DB_NAME?.trim()
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST || '127.0.0.1',
      user: process.env.SQL_USER || 'postgres',
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME || 'postgres',
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

let cachedDb: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getSqlDb(): ReturnType<typeof drizzle<typeof schema>> | null {
  if (!isSqlConfigured()) return null;
  if (!cachedDb) {
    cachedDb = drizzle(createPool(), { schema });
  }
  return cachedDb;
}

export const db = new Proxy({} as ReturnType<typeof drizzle<typeof schema>>, {
  get(_target, prop, receiver) {
    const instance = cachedDb ?? drizzle(createPool(), { schema });
    cachedDb = instance;
    return Reflect.get(instance, prop, receiver);
  },
});
