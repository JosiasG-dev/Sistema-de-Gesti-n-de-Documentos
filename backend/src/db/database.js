import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config/index.js';

const { Pool } = pg;
pg.types.setTypeParser(20, value => Number(value));
const transactionStorage = new AsyncLocalStorage();
export const STORAGE_BACKUP_LOCK_KEY = 731904268;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pool;
let migrationPool;

function getClient() {
  return transactionStorage.getStore() || getDatabase();
}

function toPostgres(sql) {
  let index = 0;
  return sql
    .replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO')
    .replace(/\bCOLLATE\s+NOCASE\b/gi, '')
    .replace(/\bLIKE\b/gi, 'ILIKE')
    .replace(/\?/g, () => `$${++index}`);
}

async function applyMigrations(databasePool) {
  await databasePool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const migrationDir = path.join(__dirname, 'migrations');
  const files = (await fs.readdir(migrationDir)).filter(name => /^\d+_.+\.sql$/.test(name)).sort();

  for (const name of files) {
    const alreadyApplied = await databasePool.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
    if (alreadyApplied.rowCount) continue;

    const sql = await fs.readFile(path.join(migrationDir, name), 'utf8');
    const client = await databasePool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to apply migration ${name}: ${error.message}`, { cause: error });
    } finally {
      client.release();
    }
  }
}

function quoteIdentifier(identifier) {
  return `"${identifier.replace(/"/g, '""')}"`;
}

async function applyRuntimeGrants(databasePool) {
  const runtimeRole = quoteIdentifier(config.databaseUser);
  await databasePool.query(`
    REVOKE ALL ON SCHEMA public FROM ${runtimeRole};
    GRANT USAGE ON SCHEMA public TO ${runtimeRole};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${runtimeRole};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${runtimeRole};
    REVOKE ALL ON TABLE public.schema_migrations FROM PUBLIC;
    REVOKE ALL ON TABLE public.schema_migrations FROM ${runtimeRole};
    GRANT SELECT ON TABLE public.schema_migrations TO ${runtimeRole};
    REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC;
    REVOKE ALL ON TABLE public.audit_logs FROM ${runtimeRole};
    GRANT SELECT, INSERT ON TABLE public.audit_logs TO ${runtimeRole};
    REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
    REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM ${runtimeRole};
  `);
}

export async function initDatabase() {
  if (!pool) {
    pool = new Pool(config.database);
    pool.on('error', error => console.error('[Database] Unexpected idle client error:', error));
  }
  if (!migrationPool) {
    migrationPool = new Pool(config.migrationDatabase);
    migrationPool.on('error', error => console.error('[Database] Unexpected migration client error:', error));
  }

  await Promise.all([pool.query('SELECT 1'), migrationPool.query('SELECT 1')]);
  await fs.mkdir(config.storageDir, { recursive: true });
  await fs.mkdir(config.storageTempDir, { recursive: true });
  await fs.mkdir(config.backupsDir, { recursive: true });
  await applyMigrations(migrationPool);
  await applyRuntimeGrants(migrationPool);
  return pool;
}

export function getDatabase() {
  if (!pool) {
    throw new Error('Database pool is not initialized. Call initDatabase() before using it.');
  }
  return pool;
}

export async function closeDatabase() {
  const activePools = [pool, migrationPool].filter(Boolean);
  pool = undefined;
  migrationPool = undefined;
  await Promise.all(activePools.map(activePool => activePool.end()));
}

export const db = {
  get() {
    return getDatabase();
  },
  async exec(sql) {
    return getClient().query(sql);
  },
  async queryAll(sql, params = []) {
    const result = await getClient().query(toPostgres(sql), params);
    return result.rows;
  },
  async queryOne(sql, params = []) {
    const result = await getClient().query(toPostgres(sql), params);
    return result.rows[0] || null;
  },
  async queryOneAsMigration(sql, params = []) {
    if (!migrationPool) {
      throw new Error('Migration database pool is not initialized. Call initDatabase() before using it.');
    }
    const result = await migrationPool.query(toPostgres(sql), params);
    return result.rows[0] || null;
  },
  async execute(sql, params = []) {
    let statement = toPostgres(sql.trim().replace(/;$/, ''));
    if (/^INSERT\s+INTO\b/i.test(statement) && !/\bRETURNING\b/i.test(statement)) {
      const table = statement.match(/^INSERT\s+INTO\s+([a-z_]+)/i)?.[1]?.toLowerCase();
      if (table && !['file_tags', 'file_content_index', 'revoked_tokens', 'file_followers', 'schema_migrations'].includes(table)) {
        statement += ' RETURNING id';
      }
    }
    const result = await getClient().query(statement, params);
    const row = result.rows[0];
    return {
      ...(row || {}),
      rows: result.rows,
      rowCount: result.rowCount,
      changes: result.rowCount,
      lastInsertRowid: row?.id ?? null
    };
  },
  async transaction(callback) {
    const client = await getDatabase().connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock_shared($1)', [STORAGE_BACKUP_LOCK_KEY]);
      const result = await transactionStorage.run(client, callback);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
};
