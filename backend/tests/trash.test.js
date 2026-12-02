import test, { after, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { db, closeDatabase } from '../src/db/database.js';
import { VersionService } from '../src/services/versionService.js';
import { mockReqRes } from './helpers/mockHttp.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';
import filesRouter from '../src/routes/files.routes.js';
import trashRouter from '../src/routes/trash.routes.js';

describe('5. Papelera de Reciclaje y Restauración (RF-10, Criterio 6)', () => {
  let editorUser;
  let testFileId;

  before(async () => {
    await initializeTestDatabase();
    editorUser = await getTestUser('editor');

    // Create file with 3 versions
    const created = await VersionService.createNewFile({
      name: 'Documento_Para_Papelera_Test.txt',
      buffer: Buffer.from('Versión 1 de prueba de papelera.', 'utf8'),
      user: editorUser,
      comment: 'Versión 1'
    });

    after(async () => closeDatabase());
    testFileId = created.fileId;

    await VersionService.addNewVersion({
      fileId: testFileId,
      buffer: Buffer.from('Versión 2 de prueba de papelera.', 'utf8'),
      user: editorUser,
      comment: 'Versión 2'
    });

    await VersionService.addNewVersion({
      fileId: testFileId,
      buffer: Buffer.from('Versión 3 de prueba de papelera.', 'utf8'),
      user: editorUser,
      comment: 'Versión 3'
    });
  });

  test('Criterio 6: Eliminar archivo, moverlo a papelera y restaurarlo conservando todo su historial', async () => {
    // 1. Delete file (soft-delete) via filesRouter
    const deleteHandler = filesRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.delete)?.route?.stack.slice(-1)[0]?.handle;
    assert.ok(deleteHandler, 'Delete handler exists');

    const { req: delReq, res: delRes, getStatus: getDelStatus } = mockReqRes({
      method: 'DELETE',
      params: { id: testFileId },
      user: editorUser
    });
    await deleteHandler(delReq, delRes);
    assert.equal(getDelStatus(), 200);

    // Verify it is marked as deleted in DB
    let file = await db.queryOne('SELECT is_deleted, deleted_at FROM files WHERE id = ?', [testFileId]);
    assert.equal(file.is_deleted, 1);
    assert.ok(file.deleted_at);

    // Verify it is visible in trash list
    const trashListHandler = trashRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    assert.ok(trashListHandler, 'Trash list handler exists');

    const { req: listReq, res: listRes, getData: getTrashData } = mockReqRes({
      method: 'GET',
      user: editorUser
    });
    await trashListHandler(listReq, listRes);
    const trashData = getTrashData();
    const trashedItem = trashData.trash.find(t => t.id === testFileId);
    assert.ok(trashedItem, 'Item debe figurar en la papelera');
    assert.equal(trashedItem.total_versions, 3);

    // 2. Restore file from trash
    const restoreHandler = trashRouter.stack.find(s => s.route?.path === '/:id/restore')?.route?.stack.slice(-1)[0]?.handle;
    assert.ok(restoreHandler, 'Restore from trash handler exists');

    const { req: restReq, res: restRes, getStatus: getRestStatus } = mockReqRes({
      method: 'POST',
      params: { id: testFileId },
      user: editorUser
    });
    await restoreHandler(restReq, restRes);
    assert.equal(getRestStatus(), 200);

    // Verify file is active in DB
    file = await db.queryOne('SELECT is_deleted, deleted_at FROM files WHERE id = ?', [testFileId]);
    assert.equal(file.is_deleted, 0);
    assert.equal(file.deleted_at, null);

    // Verify complete version history (all 3 versions) remained intact!
    const history = await VersionService.getVersionHistory(testFileId);
    assert.equal(history.length, 3);
    assert.equal(history[0].version_number, 3);
    assert.equal(history[1].version_number, 2);
    assert.equal(history[2].version_number, 1);
  });
});
