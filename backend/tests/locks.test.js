import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db, closeDatabase } from '../src/db/database.js';
import { VersionService } from '../src/services/versionService.js';
import { LockService } from '../src/services/lockService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

describe('Bloqueo de archivos', () => {
  let editor;
  let admin;
  let anotherEditor;

  before(async () => {
    await initializeTestDatabase();
    editor = await getTestUser('editor');
    admin = await getTestUser('admin');
    anotherEditor = await getTestUser('editor2');
  });

  after(async () => closeDatabase());

  async function createFile() {
    const created = await VersionService.createNewFile({
      name: `lock-${Date.now()}-${Math.random()}.txt`,
      buffer: Buffer.from('Contenido de prueba de bloqueo.', 'utf8'),
      user: editor,
      comment: 'Versión inicial'
    });
    return created.fileId;
  }

  test('dos editores concurrentes no pueden bloquear el mismo archivo', async () => {
    const fileId = await createFile();
    const results = await Promise.allSettled([
      LockService.lockFile(fileId, editor),
      LockService.lockFile(fileId, anotherEditor)
    ]);

    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const rejected = results.find(result => result.status === 'rejected');
    assert.equal(rejected.reason.statusCode, 409);

    const file = await db.queryOne('SELECT is_locked, locked_by FROM files WHERE id = ?', [fileId]);
    assert.equal(file.is_locked, 1);
    assert.ok([Number(editor.id), Number(anotherEditor.id)].includes(Number(file.locked_by)));
  });

  test('el dueño puede renovar el bloqueo y publicar una versión lo libera', async () => {
    const fileId = await createFile();
    const firstLock = await LockService.lockFile(fileId, editor);
    const renewedLock = await LockService.lockFile(fileId, editor);
    assert.equal(firstLock.success, true);
    assert.equal(renewedLock.success, true);

    await VersionService.addNewVersion({
      fileId,
      buffer: Buffer.from('Versión que libera el bloqueo.', 'utf8'),
      user: editor,
      comment: 'Cambios guardados'
    });
    const file = await db.queryOne('SELECT is_locked, locked_by, locked_expires_at FROM files WHERE id = ?', [fileId]);
    assert.equal(file.is_locked, 0);
    assert.equal(file.locked_by, null);
    assert.equal(file.locked_expires_at, null);
  });

  test('la tarea automática libera bloqueos vencidos', async () => {
    const fileId = await createFile();
    await LockService.lockFile(fileId, editor);
    await db.execute(
      "UPDATE files SET locked_expires_at = NOW() - INTERVAL '1 second' WHERE id = ?",
      [fileId]
    );

    assert.equal(await LockService.releaseExpiredLocks(), 1);
    const file = await db.queryOne('SELECT is_locked, locked_by, locked_expires_at FROM files WHERE id = ?', [fileId]);
    assert.equal(file.is_locked, 0);
    assert.equal(file.locked_by, null);
    assert.equal(file.locked_expires_at, null);
  });

  test('un bloqueo vencido no impide que otra persona publique cambios', async () => {
    const fileId = await createFile();
    await LockService.lockFile(fileId, editor);
    await db.execute(
      "UPDATE files SET locked_expires_at = NOW() - INTERVAL '1 second' WHERE id = ?",
      [fileId]
    );

    const version = await VersionService.addNewVersion({
      fileId,
      buffer: Buffer.from('Contenido actualizado después del vencimiento.', 'utf8'),
      user: anotherEditor,
      comment: 'Actualización tras vencimiento'
    });
    assert.equal(version.versionNumber, 2);
    assert.equal((await db.queryOne('SELECT is_locked FROM files WHERE id = ?', [fileId])).is_locked, 0);
  });

  test('la persona que bloqueó puede liberar el archivo voluntariamente', async () => {
    const fileId = await createFile();
    await LockService.lockFile(fileId, editor);
    const unlocked = await LockService.unlockFile(fileId, editor);
    assert.equal(unlocked.success, true);
    assert.equal((await db.queryOne('SELECT is_locked FROM files WHERE id = ?', [fileId])).is_locked, 0);
  });

  test('solo el administrador puede liberar por la fuerza el bloqueo ajeno', async () => {
    const fileId = await createFile();
    await LockService.lockFile(fileId, anotherEditor);

    await assert.rejects(LockService.unlockFile(fileId, editor, false), error => error.statusCode === 403);
    const result = await LockService.unlockFile(fileId, admin, true);
    assert.equal(result.success, true);
    assert.equal((await db.queryOne('SELECT is_locked FROM files WHERE id = ?', [fileId])).is_locked, 0);

    const audit = await db.queryOne(
      "SELECT id FROM audit_logs WHERE action = 'FILE_UNLOCK_FORCED' ORDER BY id DESC LIMIT 1"
    );
    assert.ok(audit);
  });
});
