import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db, closeDatabase } from '../src/db/database.js';
import { config } from '../src/config/index.js';
import { BackupService } from '../src/services/backupService.js';
import { VersionService } from '../src/services/versionService.js';
import { StorageService } from '../src/services/storageService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

let admin;
let backup;
let fileId;
let hashes = [];

before(async () => {
  await initializeTestDatabase();
  admin = await getTestUser('admin');
  const created = await VersionService.createNewFile({
    name: `backup-recovery-${Date.now()}.txt`,
    buffer: Buffer.from('Contenido de la primera versión del respaldo.', 'utf8'),
    user: admin,
    comment: 'Primera versión del respaldo'
  });
  fileId = created.fileId;
  await VersionService.addNewVersion({
    fileId,
    buffer: Buffer.from('Contenido vigente que debe recuperarse.', 'utf8'),
    user: admin,
    comment: 'Segunda versión del respaldo'
  });
});

after(async () => {
  if (fileId) {
    const versions = await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ?', [fileId]);
    hashes = versions.map(row => row.sha256_hash.trim());
    await db.execute('DELETE FROM files WHERE id = ?', [fileId]);
    for (const hash of hashes) await StorageService.removeIfUnreferenced(hash);
  }
  if (backup) {
    await db.execute('DELETE FROM backups WHERE id = ?', [backup.id]);
    await fs.unlink(path.join(config.backupsDir, backup.filename)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
  await closeDatabase();
});

test('restaura el historial y los binarios íntegros desde un respaldo PostgreSQL real', async () => {
  backup = await BackupService.createBackup(admin, false);
  assert.equal(backup.status, 'success');
  assert.equal(await fs.stat(path.join(config.backupsDir, backup.filename)).then(stat => stat.size), backup.sizeBytes);

  const originalHistory = await VersionService.getVersionHistory(fileId);
  assert.deepEqual(originalHistory.map(version => version.version_number), [2, 1]);
  const originalCurrentBytes = await StorageService.getFileBuffer(originalHistory[0].sha256_hash);

  await db.execute('DELETE FROM files WHERE id = ?', [fileId]);
  assert.equal(await db.queryOne('SELECT id FROM files WHERE id = ?', [fileId]), null);

  const restored = await BackupService.restoreBackup(backup.id, admin);
  assert.equal(restored.success, true);

  const restoredFile = await db.queryOne('SELECT * FROM files WHERE id = ?', [fileId]);
  assert.ok(restoredFile);
  const restoredHistory = await VersionService.getVersionHistory(fileId);
  assert.deepEqual(restoredHistory.map(version => version.version_number), [2, 1]);
  assert.deepEqual(await StorageService.getFileBuffer(restoredHistory[0].sha256_hash), originalCurrentBytes);

  for (const version of restoredHistory) {
    assert.equal(
      await StorageService.verifyIntegrity(version.sha256_hash, version.sha256_hash),
      true,
      `El contenido de la versión ${version.version_number} debe conservar su integridad`
    );
  }
  const restoreRecord = await db.queryOne('SELECT restore_status FROM backups WHERE id = ?', [backup.id]);
  assert.equal(restoreRecord.restore_status, 'success');
});
