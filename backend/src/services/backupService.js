import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Client } from 'pg';
import { ZipArchive } from 'archiver';
import unzipper from 'unzipper';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { db, closeDatabase, initDatabase, STORAGE_BACKUP_LOCK_KEY } from '../db/database.js';
import { config } from '../config/index.js';
import { logAudit } from '../middleware/audit.js';

const execFileAsync = promisify(execFile);
const HASH_PATTERN = /^[a-f0-9]{64}$/;

function postgresCliConfig(databaseConfig) {
  if (databaseConfig.connectionString) {
    const url = new URL(databaseConfig.connectionString);
    return {
      args: ['--host', url.hostname, '--port', url.port || '5432', '--username', decodeURIComponent(url.username), '--dbname', decodeURIComponent(url.pathname.slice(1))],
      password: decodeURIComponent(url.password)
    };
  }
  return {
    args: [
      '--host', databaseConfig.host,
      '--port', String(databaseConfig.port),
      '--username', databaseConfig.user,
      '--dbname', databaseConfig.database
    ],
    password: databaseConfig.password
  };
}

async function runPostgresTool(command, args) {
  const credentials = postgresCliConfig(config.migrationDatabase);
  return execFileAsync(command, [...credentials.args, ...args], {
    env: { ...process.env, PGPASSWORD: credentials.password },
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024
  });
}

async function acquireStorageLock() {
  const client = new Client(config.database);
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [STORAGE_BACKUP_LOCK_KEY]);
    return client;
  } catch (error) {
    await client.end();
    throw error;
  }
}

async function releaseStorageLock(client) {
  if (!client) return;
  try {
    await client.query('SELECT pg_advisory_unlock($1)', [STORAGE_BACKUP_LOCK_KEY]);
  } finally {
    await client.end();
  }
}

async function hashFile(filePath) {
  const hash = crypto.createHash('sha256');
  let sizeBytes = 0;
  for await (const chunk of fs.createReadStream(filePath)) {
    sizeBytes += chunk.length;
    hash.update(chunk);
  }
  return { sha256: hash.digest('hex'), sizeBytes };
}

async function appendArchiveFile(archive, filePath, archivePath) {
  archive.append(fs.createReadStream(filePath), { name: archivePath });
}

async function writeArchive(archive, destination) {
  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(destination, { flags: 'wx' });
    let settled = false;
    const fail = error => {
      if (settled) return;
      settled = true;
      archive.abort();
      output.destroy();
      reject(error);
    };
    output.once('close', () => {
      if (settled) return;
      settled = true;
      resolve();
    });
    output.once('error', fail);
    archive.once('error', fail);
    archive.once('warning', fail);
    archive.pipe(output);
    archive.finalize().catch(fail);
  });
}

async function readEntry(entry, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of entry.stream()) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('El manifiesto del respaldo supera el tamaño permitido.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function extractAndHash(entry, destination) {
  const hash = crypto.createHash('sha256');
  let sizeBytes = 0;
  const hasher = new Transform({
    transform(chunk, encoding, callback) {
      sizeBytes += chunk.length;
      hash.update(chunk);
      callback(null, chunk);
    }
  });
  await pipeline(entry.stream(), hasher, fs.createWriteStream(destination, { flags: 'wx' }));
  return { sha256: hash.digest('hex'), sizeBytes };
}

function validateManifest(manifest, entries) {
  if (!manifest || manifest.formatVersion !== 1 || !manifest.database ||
      manifest.database.path !== 'database.dump' || !HASH_PATTERN.test(manifest.database.sha256) ||
      !Array.isArray(manifest.files)) {
    throw new Error('El manifiesto del respaldo no tiene un formato válido.');
  }
  const expectedNames = new Set(['manifest.json', 'database.dump']);
  const fileHashes = new Set();
  for (const file of manifest.files) {
    if (!file || !HASH_PATTERN.test(file.sha256) || file.path !== `storage/${file.sha256}` ||
        !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0 || fileHashes.has(file.sha256)) {
      throw new Error('El manifiesto contiene una entrada de archivo inválida.');
    }
    fileHashes.add(file.sha256);
    expectedNames.add(file.path);
  }
  if (entries.size !== expectedNames.size || [...entries.keys()].some(name => !expectedNames.has(name))) {
    throw new Error('El contenido del archivo comprimido no coincide con su manifiesto.');
  }
}

async function moveFile(source, destination) {
  try {
    await fsp.rename(source, destination);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    await fsp.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
    await fsp.unlink(source);
  }
}

async function replaceStorageFiles(stageDir, hashes) {
  await fsp.mkdir(config.storageDir, { recursive: true });
  const rollbackDir = path.join(config.storageDir, `.storage-rollback-${crypto.randomUUID()}`);
  await fsp.mkdir(rollbackDir, { recursive: true });
  const existing = (await fsp.readdir(config.storageDir)).filter(name => HASH_PATTERN.test(name));
  const installed = [];
  const movedOld = [];
  let rollbackComplete = true;

  try {
    for (const hash of existing) {
      const source = path.join(config.storageDir, hash);
      const target = path.join(rollbackDir, hash);
      await fsp.rename(source, target);
      movedOld.push(hash);
    }
    for (const hash of hashes) {
      await moveFile(path.join(stageDir, hash), path.join(config.storageDir, hash));
      installed.push(hash);
    }
  } catch (error) {
    for (const hash of installed) {
      await fsp.unlink(path.join(config.storageDir, hash)).catch(unlinkError => {
        if (unlinkError.code !== 'ENOENT') {
          rollbackComplete = false;
          console.error('[Backup] Failed to remove partial restored file:', unlinkError);
        }
      });
    }
    for (const hash of movedOld) {
      await fsp.rename(path.join(rollbackDir, hash), path.join(config.storageDir, hash)).catch(rollbackError => {
        rollbackComplete = false;
        console.error(`[Backup] Failed to roll back storage file ${hash}:`, rollbackError);
      });
    }
    if (!rollbackComplete) {
      error.message = `${error.message} Recovery files were retained at ${rollbackDir}.`;
    }
    throw error;
  } finally {
    if (rollbackComplete) {
      await fsp.rm(rollbackDir, { recursive: true, force: true }).catch(error => {
        console.error('[Backup] Failed to remove storage rollback directory:', error);
      });
    }
  }
}

async function recordRestore(backup, status, errorMessage = null) {
  await db.execute(`
    INSERT INTO backups
      (id, filename, file_path, size_bytes, status, created_by_id, created_at, restore_status, last_restored_at, restore_error)
    OVERRIDING SYSTEM VALUE
    VALUES (?, ?, ?, ?, 'success', NULL, ?, ?, NOW(), ?)
    ON CONFLICT (id) DO UPDATE SET
      restore_status = EXCLUDED.restore_status,
      last_restored_at = NOW(),
      restore_error = EXCLUDED.restore_error
  `, [backup.id, backup.filename, backup.file_path, backup.size_bytes, backup.created_at, status, errorMessage]);
  await db.queryOneAsMigration(`
    SELECT setval(pg_get_serial_sequence('backups', 'id'), GREATEST(COALESCE(MAX(id), 1), 1), true)
    FROM backups
  `);
}

async function notifyAdministrators(message) {
  const admins = await db.queryAll("SELECT id FROM users WHERE role = 'admin' AND is_active = 1");
  for (const admin of admins) {
    await db.execute(`
      INSERT INTO notifications (recipient_id, type, title, message)
      VALUES (?, 'backup_failure', 'Fallo en restauración del sistema', ?)
    `, [admin.id, message]);
  }
}

export class BackupService {
  static async createBackup(user = null, isAutomatic = false, req = null) {
    await fsp.mkdir(config.backupsDir, { recursive: true });
    await fsp.mkdir(config.storageTempDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFilename = `respaldo_${timestamp}_${crypto.randomUUID()}.zip`;
    const backupFilePath = path.join(config.backupsDir, backupFilename);
    const dumpPath = path.join(config.storageTempDir, `${crypto.randomUUID()}.dump`);
    const userId = user?.id ?? null;
    const userName = user?.full_name || (isAutomatic ? 'Sistema (Programado)' : 'Sistema');
    let lockClient;

    try {
      lockClient = await acquireStorageLock();
      await runPostgresTool('pg_dump', ['--format=custom', '--file', dumpPath]);
      const schema = await db.queryOne('SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1');
      const references = await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions ORDER BY sha256_hash');
      const files = [];
      for (const row of references) {
        const hash = row.sha256_hash.trim();
        if (!HASH_PATTERN.test(hash)) throw new Error(`Hash de archivo inválido en la base de datos: ${hash}`);
        const filePath = path.join(config.storageDir, hash);
        const integrity = await hashFile(filePath);
        if (integrity.sha256 !== hash) throw new Error(`El archivo ${hash} falta o no coincide con su hash SHA-256.`);
        files.push({ path: `storage/${hash}`, sha256: hash, sizeBytes: integrity.sizeBytes, sourcePath: filePath });
      }

      const databaseIntegrity = await hashFile(dumpPath);
      const manifest = {
        formatVersion: 1,
        createdAt: new Date().toISOString(),
        createdBy: userName,
        automatic: isAutomatic,
        schemaVersion: schema?.name || 'unknown',
        database: { path: 'database.dump', ...databaseIntegrity },
        files: files.map(({ path: archivePath, sha256, sizeBytes }) => ({
          path: archivePath, sha256, sizeBytes
        }))
      };

      const archive = new ZipArchive({ zlib: { level: 6 } });
      await appendArchiveFile(archive, dumpPath, manifest.database.path);
      for (const file of files) await appendArchiveFile(archive, file.sourcePath, file.path);
      archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });
      await writeArchive(archive, backupFilePath);
      const sizeBytes = (await fsp.stat(backupFilePath)).size;
      const record = await db.execute(`
        INSERT INTO backups (filename, file_path, size_bytes, status, created_by_id)
        VALUES (?, ?, ?, 'success', ?)
      `, [backupFilename, backupFilePath, sizeBytes, userId]);
      await logAudit({
        userId, userName, action: 'BACKUP_CREATE', objectType: 'backup',
        objectId: record.lastInsertRowid, detail: { filename: backupFilename, sizeBytes, automatic: isAutomatic }, req
      });
      return { id: record.lastInsertRowid, filename: backupFilename, sizeBytes, status: 'success', createdAt: manifest.createdAt };
    } catch (error) {
      await fsp.unlink(backupFilePath).catch(unlinkError => {
        if (unlinkError.code !== 'ENOENT') console.error('[Backup] Failed to remove incomplete archive:', unlinkError);
      });
      const failureRecord = await db.execute(`
        INSERT INTO backups (filename, file_path, size_bytes, status, error_message, created_by_id)
        VALUES (?, ?, 0, 'failed', ?, ?)
      `, [backupFilename, backupFilePath, error.message, userId]);
      await logAudit({
        userId, userName, action: 'BACKUP_FAILED', objectType: 'backup',
        objectId: failureRecord.lastInsertRowid, detail: { error: error.message }, req
      });
      throw error;
    } finally {
      try {
        await releaseStorageLock(lockClient);
      } finally {
        await fsp.unlink(dumpPath).catch(error => {
          if (error.code !== 'ENOENT') console.error('[Backup] Failed to remove temporary database dump:', error);
        });
      }
    }
  }

  static async restoreBackup(backupId, user, req = null) {
    const backup = await db.queryOne("SELECT * FROM backups WHERE id = ? AND status = 'success'", [backupId]);
    if (!backup) {
      const error = new Error('No se encontró un respaldo válido.');
      error.statusCode = 404;
      throw error;
    }
    if (!fs.existsSync(backup.file_path)) {
      const error = new Error('El archivo del respaldo no está disponible en el almacenamiento.');
      error.statusCode = 404;
      throw error;
    }

    const tempDir = await fsp.mkdtemp(path.join(config.backupsDir, `.restore-${crypto.randomUUID()}-`));
    const stageDir = path.join(tempDir, 'storage');
    const dumpPath = path.join(tempDir, 'database.dump');
    const previousDumpPath = path.join(tempDir, 'previous.dump');
    let lockClient;
    let databaseClosed = false;
    let databaseRestored = false;
    let restoreCompleted = false;

    try {
      const archive = await unzipper.Open.file(backup.file_path);
      const entries = new Map();
      for (const entry of archive.files) {
        if (entry.type === 'Directory') continue;
        if (entries.has(entry.path) ||
            (entry.path !== 'manifest.json' && entry.path !== 'database.dump' && !/^storage\/[a-f0-9]{64}$/.test(entry.path))) {
          throw new Error('El respaldo contiene rutas duplicadas o no válidas.');
        }
        entries.set(entry.path, entry);
      }
      const manifestEntry = entries.get('manifest.json');
      if (!manifestEntry) throw new Error('El respaldo no contiene manifest.json.');
      const manifest = JSON.parse(await readEntry(manifestEntry, 5 * 1024 * 1024));
      validateManifest(manifest, entries);

      const dumpEntry = entries.get(manifest.database.path);
      const dumpIntegrity = await extractAndHash(dumpEntry, dumpPath);
      if (dumpIntegrity.sha256 !== manifest.database.sha256 ||
          dumpIntegrity.sizeBytes !== manifest.database.sizeBytes) {
        throw new Error('La verificación de integridad del volcado de PostgreSQL falló.');
      }

      await fsp.mkdir(stageDir, { recursive: true });
      const files = new Map(manifest.files.map(file => [file.path, file]));
      for (const [archivePath, file] of files) {
        const hash = file.sha256;
        const integrity = await extractAndHash(entries.get(archivePath), path.join(stageDir, hash));
        if (integrity.sha256 !== file.sha256 || integrity.sizeBytes !== file.sizeBytes) {
          throw new Error(`La verificación de integridad del archivo ${hash} falló.`);
        }
      }

      lockClient = await acquireStorageLock();
      await runPostgresTool('pg_dump', ['--format=custom', '--file', previousDumpPath]);
      await closeDatabase();
      databaseClosed = true;
      await runPostgresTool('pg_restore', [
        '--clean', '--if-exists', '--no-owner', '--exit-on-error', '--single-transaction', dumpPath
      ]);
      databaseRestored = true;
      await initDatabase();
      databaseClosed = false;

      const requiredHashes = (await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions ORDER BY sha256_hash'))
        .map(row => row.sha256_hash.trim());
      const availableHashes = new Set(manifest.files.map(file => file.sha256));
      const missingHashes = requiredHashes.filter(hash => !availableHashes.has(hash));
      if (missingHashes.length) {
        throw new Error(`El respaldo no contiene todos los binarios referenciados por la base de datos (${missingHashes.length} faltantes).`);
      }

      await replaceStorageFiles(stageDir, requiredHashes);
      restoreCompleted = true;
      await recordRestore(backup, 'success');
      const restoredUser = user?.id
        ? await db.queryOne('SELECT id FROM users WHERE id = ?', [user.id])
        : null;
      await logAudit({
        userId: restoredUser?.id ?? null,
        userName: user?.full_name || 'Sistema',
        action: 'BACKUP_RESTORE',
        objectType: 'backup',
        objectId: backup.id,
        detail: { filename: backup.filename, sizeBytes: backup.size_bytes },
        req
      });
      return {
        success: true,
        message: 'La base de datos y los archivos verificados del respaldo fueron restaurados.',
        sizeBytes: backup.size_bytes,
        restoredAt: new Date().toISOString()
      };
    } catch (error) {
      if (databaseClosed) {
        try {
          await initDatabase();
          databaseClosed = false;
        } catch (reopenError) {
          console.error('[Backup] Failed to reopen database after restore error:', reopenError);
        }
      }
      if (databaseRestored && !restoreCompleted && fs.existsSync(previousDumpPath)) {
        try {
          await closeDatabase();
          databaseClosed = true;
          await runPostgresTool('pg_restore', [
            '--clean', '--if-exists', '--no-owner', '--exit-on-error', '--single-transaction', previousDumpPath
          ]);
          await initDatabase();
          databaseClosed = false;
          databaseRestored = false;
        } catch (rollbackError) {
          console.error('[Backup] Failed to roll back the database after restore error:', rollbackError);
        }
      }

      if (!restoreCompleted && !databaseClosed) {
        try {
          await recordRestore(backup, 'failed', error.message);
          await notifyAdministrators(`La restauración del respaldo ${backup.filename} falló: ${error.message}`);
        } catch (recordError) {
          console.error('[Backup] Failed to record restore failure or notify administrators:', recordError);
        }
      }
      await logAudit({
        userId: user?.id ?? null,
        userName: user?.full_name || 'Sistema',
        action: 'BACKUP_RESTORE_FAILED',
        objectType: 'backup',
        objectId: backup.id,
        detail: { error: error.message },
        req
      }).catch(auditError => console.error('[Backup] Failed to write restore failure audit:', auditError));
      throw error;
    } finally {
      try {
        await releaseStorageLock(lockClient);
      } finally {
        await fsp.rm(tempDir, { recursive: true, force: true }).catch(error => {
          console.error('[Backup] Failed to remove restore temporary directory:', error);
        });
      }
    }
  }

  static async listBackups() {
    return db.queryAll(`
      SELECT b.*, u.full_name AS created_by_name
      FROM backups b LEFT JOIN users u ON u.id = b.created_by_id
      ORDER BY b.created_at DESC
    `);
  }
}
