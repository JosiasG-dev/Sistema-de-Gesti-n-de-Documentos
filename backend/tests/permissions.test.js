import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db, closeDatabase } from '../src/db/database.js';
import { mockReqRes } from './helpers/mockHttp.js';
import { requireRole, checkFolderPermission } from '../src/middleware/auth.js';
import { PermissionService } from '../src/services/permissionService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

describe('Permisos globales y heredados por carpeta', () => {
  let reader;
  let editor;
  let childFolderId;
  let testFileId;

  before(async () => {
    await initializeTestDatabase();
    reader = await getTestUser('lector');
    editor = await getTestUser('editor');
    const parent = await db.execute(
      'INSERT INTO folders (name, owner_id) VALUES (?, ?) RETURNING id',
      [`perm-parent-${Date.now()}`, editor.id]
    );
    const child = await db.execute(
      'INSERT INTO folders (name, parent_id, owner_id) VALUES (?, ?, ?) RETURNING id',
      [`perm-child-${Date.now()}`, parent.id, editor.id]
    );
    childFolderId = child.id;
    await db.execute(
      'INSERT INTO permissions (folder_id, user_id, access_level) VALUES (?, ?, ?)',
      [parent.id, reader.id, 'read']
    );
    const file = await db.execute(
      'INSERT INTO files (name, folder_id) VALUES (?, ?) RETURNING id',
      [`permission-check-${Date.now()}.txt`, childFolderId]
    );
    testFileId = file.id;
  });

  after(async () => closeDatabase());

  test('hereda lectura desde la carpeta superior sin otorgar edición', async () => {
    assert.equal(await PermissionService.canAccess(reader, null, 'read'), true);
    assert.equal(await PermissionService.resolveFolderAccess(reader, childFolderId), 'read');
    assert.equal(await PermissionService.canAccess(reader, childFolderId, 'read'), true);
    assert.equal(await PermissionService.canAccess(reader, childFolderId, 'write'), false);

    const { req, res, getStatus, getData } = mockReqRes({
      method: 'GET',
      url: `/api/v1/files/${testFileId}`,
      params: { id: testFileId },
      user: reader
    });
    req.baseUrl = '/api/v1/files';
    let readNext = false;
    await checkFolderPermission('read')(req, res, () => { readNext = true; });
    assert.equal(readNext, true);

    let writeNext = false;
    await checkFolderPermission('write')(req, res, () => { writeNext = true; });
    assert.equal(writeNext, false);
    assert.equal(getStatus(), 403);
    assert.equal(getData().error.code, 'ACCESS_DENIED');
  });

  test('una asignación directa puede elevar el acceso heredado a edición', async () => {
    await db.execute(
      'INSERT INTO permissions (folder_id, user_id, access_level) VALUES (?, ?, ?)',
      [childFolderId, reader.id, 'write']
    );
    assert.equal(await PermissionService.resolveFolderAccess(reader, childFolderId), 'write');
    assert.equal(await PermissionService.canAccess(reader, childFolderId, 'write'), true);
  });

  test('un lector no puede usar rutas reservadas a administración y queda registrado', async () => {
    const { req, res, getStatus, getData } = mockReqRes({
      method: 'POST',
      url: '/api/v1/files',
      user: reader
    });
    let nextCalled = false;
    await requireRole('admin', 'editor')(req, res, () => { nextCalled = true; });

    assert.equal(nextCalled, false);
    assert.equal(getStatus(), 403);
    assert.equal(getData().error.code, 'ACCESS_DENIED');
    assert.ok(await db.queryOne("SELECT id FROM audit_logs WHERE action = 'ACCESS_DENIED' AND user_id = ? ORDER BY id DESC LIMIT 1", [reader.id]));
  });
});
