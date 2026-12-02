import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db, closeDatabase } from '../src/db/database.js';
import { VersionService } from '../src/services/versionService.js';
import { StorageService } from '../src/services/storageService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

describe('Versiones e inmutabilidad', () => {
  let editor;

  before(async () => {
    await initializeTestDatabase();
    editor = await getTestUser('editor');
  });

  after(async () => closeDatabase());

  test('publica la primera versión sin una aprobación previa', async () => {
    const created = await VersionService.createNewFile({
      name: `contrato-${Date.now()}.txt`,
      buffer: Buffer.from('Contenido inicial.', 'utf8'),
      user: editor,
      comment: 'Publicación inicial'
    });

    const file = await db.queryOne('SELECT * FROM files WHERE id = ?', [created.fileId]);
    const version = await db.queryOne('SELECT * FROM file_versions WHERE id = ?', [file.current_version_id]);
    assert.equal(version.version_number, 1);
    assert.equal(version.comment, 'Publicación inicial');
    assert.equal(file.is_deleted, 0);
  });

  test('mantiene historial consecutivo y restaura v2 como una nueva v6', async () => {
    const created = await VersionService.createNewFile({
      name: `historial-${Date.now()}.txt`,
      buffer: Buffer.from('Contenido versión 1', 'utf8'),
      user: editor,
      comment: 'Versión 1'
    });

    for (let number = 2; number <= 5; number += 1) {
      await VersionService.addNewVersion({
        fileId: created.fileId,
        buffer: Buffer.from(`Contenido versión ${number}`, 'utf8'),
        user: editor,
        comment: `Versión ${number}`
      });
    }

    const originalV2 = await db.queryOne(
      'SELECT * FROM file_versions WHERE file_id = ? AND version_number = 2',
      [created.fileId]
    );
    const beforeRestore = await VersionService.getVersionHistory(created.fileId);
    assert.deepEqual(beforeRestore.map(version => version.version_number), [5, 4, 3, 2, 1]);
    assert.ok(beforeRestore.every(version => version.author_name && version.created_at && version.comment && version.size_bytes > 0));

    const restored = await VersionService.restoreVersion({
      fileId: created.fileId,
      targetVersionNumber: 2,
      user: editor,
      reason: 'Se recupera el contenido anterior'
    });
    assert.equal(restored.newVersionNumber, 6);

    const history = await VersionService.getVersionHistory(created.fileId);
    const newV6 = history.find(version => version.version_number === 6);
    assert.equal(history.length, 6);
    assert.equal(newV6.sha256_hash, originalV2.sha256_hash);
    assert.equal(newV6.size_bytes, originalV2.size_bytes);
    assert.equal(newV6.is_current, 1);
    assert.deepEqual(history.filter(version => version.version_number <= 5).map(version => version.version_number), [5, 4, 3, 2, 1]);
    assert.deepEqual(
      await StorageService.getFileBuffer(newV6.sha256_hash),
      Buffer.from('Contenido versión 2', 'utf8')
    );
  });

  test('la base de datos impide modificar una versión ya creada', async () => {
    const created = await VersionService.createNewFile({
      name: `inmutable-${Date.now()}.txt`,
      buffer: Buffer.from('No debe cambiar.', 'utf8'),
      user: editor,
      comment: 'Versión original'
    });
    const version = await db.queryOne('SELECT id FROM file_versions WHERE file_id = ?', [created.fileId]);

    await assert.rejects(
      db.execute('UPDATE file_versions SET comment = ? WHERE id = ?', ['Comentario alterado', version.id]),
      error => error.code === '55000'
    );
    assert.equal((await db.queryOne('SELECT comment FROM file_versions WHERE id = ?', [version.id])).comment, 'Versión original');
  });

  test('deduplica contenido idéntico por SHA-256', async () => {
    const content = Buffer.from(`Contenido repetido ${Date.now()}`, 'utf8');
    const createdA = await VersionService.createNewFile({
      name: `dedup-a-${Date.now()}.txt`, buffer: content, user: editor, comment: 'Primera copia'
    });
    const createdB = await VersionService.createNewFile({
      name: `dedup-b-${Date.now()}.txt`, buffer: content, user: editor, comment: 'Segunda copia'
    });
    const versions = await db.queryAll(
      'SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ANY(?)',
      [[createdA.fileId, createdB.fileId]]
    );
    assert.equal(versions.length, 1);
    assert.equal(await StorageService.verifyIntegrity(versions[0].sha256_hash, versions[0].sha256_hash), true);
  });
});
