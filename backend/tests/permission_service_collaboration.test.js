import test from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../src/db/database.js';
import { PermissionService } from '../src/services/permissionService.js';

async function withPermissionRows(rows, run) {
  const queryAll = db.queryAll;
  db.queryAll = async () => rows;
  try {
    await run();
  } finally {
    db.queryAll = queryAll;
  }
}

test('inherits a matching role grant from an ancestor folder', async () => {
  await withPermissionRows([
    { access_level: null, user_id: null, role: null, depth: 0, owner_id: null },
    { access_level: 'write', user_id: null, role: 'reader', depth: 1, owner_id: null }
  ], async () => {
    const user = { id: 8, role: 'reader' };
    assert.equal(await PermissionService.canAccess(user, 22, 'read'), true);
    assert.equal(await PermissionService.canAccess(user, 22, 'write'), true);
    assert.equal(await PermissionService.canAccess(user, 22, 'admin'), false);
  });
});

test('does not apply an explicit grant to a different role', async () => {
  await withPermissionRows([
    { access_level: 'write', user_id: null, role: 'editor', depth: 0, owner_id: null }
  ], async () => {
    assert.equal(await PermissionService.canAccess({ id: 8, role: 'reader' }, 22, 'read'), false);
  });
});

test('treats a folder owner as its access manager and inherits that responsibility', async () => {
  const folderRows = [
    { target_id: 22, owner_id: 8, access_level: null, user_id: null, role: null },
    { target_id: 23, owner_id: 9, access_level: null, user_id: null, role: null },
    { target_id: 23, owner_id: 8, access_level: null, user_id: null, role: null }
  ];
  await withPermissionRows([
    { access_level: null, user_id: null, role: null, depth: 0, owner_id: 8 }
  ], async () => {
    assert.equal(await PermissionService.canAccess({ id: 8, role: 'reader' }, 22, 'admin'), true);
  });
  await withPermissionRows(folderRows, async () => {
    assert.deepEqual(await PermissionService.accessibleFolderIds({ id: 8, role: 'reader' }), [22, 23]);
  });
});
