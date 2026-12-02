import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../');
dotenv.config({ path: path.join(ROOT_DIR, '.env') });
const maxFileSizeMb = Number.parseInt(process.env.MAX_FILE_SIZE_MB || '500', 10);

function getConnectionConfig(connectionString, defaultUser, defaultPassword = '') {
  if (!connectionString) return null;
  const url = new URL(connectionString);
  const user = decodeURIComponent(url.username) || defaultUser;
  if (!url.username) url.username = user;
  if (!url.password && defaultPassword) url.password = defaultPassword;
  return { connectionString: url.toString(), user };
}

const runtimeConnection = getConnectionConfig(
  process.env.DATABASE_URL,
  process.env.DB_USER || 'document_runtime',
  process.env.DB_PASSWORD || ''
);
const databaseUser = runtimeConnection?.user || process.env.DB_USER || 'document_runtime';
const migrationConnection = getConnectionConfig(
  process.env.DATABASE_MIGRATION_URL,
  process.env.DB_MIGRATION_USER || 'document_migrator',
  process.env.DB_MIGRATION_PASSWORD || ''
);
const migrationDatabaseUser = migrationConnection?.user || process.env.DB_MIGRATION_USER || 'document_migrator';
const migrationConnectionString = migrationConnection?.connectionString || (() => {
  if (!runtimeConnection) return undefined;
  const url = new URL(runtimeConnection.connectionString);
  url.username = migrationDatabaseUser;
  url.password = process.env.DB_MIGRATION_PASSWORD || '';
  return url.toString();
})();

export const config = {
  port: Number.parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  corsOrigin: (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',').map(origin => origin.trim()),
  database: process.env.DATABASE_URL
    ? { connectionString: runtimeConnection.connectionString, max: Number.parseInt(process.env.DB_POOL_MAX || '10', 10) }
    : {
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number.parseInt(process.env.DB_PORT || '5432', 10),
        database: process.env.DB_NAME || 'document_management',
        user: databaseUser,
        password: process.env.DB_PASSWORD || '',
        max: Number.parseInt(process.env.DB_POOL_MAX || '10', 10)
      },
  migrationDatabase: migrationConnectionString
    ? { connectionString: migrationConnectionString, max: 1 }
    : {
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number.parseInt(process.env.DB_PORT || '5432', 10),
        database: process.env.DB_NAME || 'document_management',
        user: migrationDatabaseUser,
        password: process.env.DB_MIGRATION_PASSWORD || '',
        max: 1
      },
  databaseUser,
  migrationDatabaseUser,
  dataDir: process.env.DATA_DIR || path.join(ROOT_DIR, 'data'),
  storageDir: process.env.STORAGE_DIR || path.join(ROOT_DIR, 'storage'),
  storageTempDir: process.env.STORAGE_TEMP_DIR || path.join(ROOT_DIR, 'storage', 'tmp'),
  backupsDir: process.env.BACKUPS_DIR || path.join(ROOT_DIR, 'backups'),
  maxFileSizeBytes: Number.isSafeInteger(maxFileSizeMb) && maxFileSizeMb > 0
    ? maxFileSizeMb * 1024 * 1024
    : 500 * 1024 * 1024,
  lockTimeoutMinutes: Number.parseInt(process.env.LOCK_TIMEOUT_MINUTES || '30', 10),
  trashRetentionDays: Number.parseInt(process.env.TRASH_RETENTION_DAYS || '30', 10),
  smtp: {
    host: process.env.SMTP_HOST || (process.env.NODE_ENV === 'production' ? '' : '127.0.0.1'),
    port: Number.parseInt(process.env.SMTP_PORT || '1025', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    password: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'Documentos <no-reply@localhost>'
  },
  roles: { ADMIN: 'admin', EDITOR: 'editor', REVIEWER: 'reviewer', READER: 'reader' },
  permissionLevels: { READ: 'read', WRITE: 'write', ADMIN: 'admin' }
};

export function validateConfig() {
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET is required and must contain at least 32 characters.');
  }
  if (config.nodeEnv === 'production' && config.corsOrigin.includes('*')) {
    throw new Error('CORS_ORIGIN must not allow wildcard origins in production.');
  }
  if (!process.env.DATABASE_URL && !process.env.DB_PASSWORD) {
    throw new Error('DB_PASSWORD or DATABASE_URL must be configured.');
  }
  const migrationPassword = migrationConnection
    ? decodeURIComponent(new URL(migrationConnection.connectionString).password)
    : process.env.DB_MIGRATION_PASSWORD || '';
  if (!migrationPassword) {
    throw new Error('DB_MIGRATION_PASSWORD or a DATABASE_MIGRATION_URL with credentials must be configured.');
  }
  if (config.databaseUser === config.migrationDatabaseUser) {
    throw new Error('The runtime and migration database users must be different roles.');
  }
}
