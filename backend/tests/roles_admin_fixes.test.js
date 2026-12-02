import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import supertest from 'supertest';
import { db, closeDatabase } from '../src/db/database.js';
import { createServer } from '../src/server.js';
import { StorageService } from '../src/services/storageService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

describe('9. Pruebas Integrales de Correcciones, Roles, Permisos, Renombrado, Bitácora y Tema', () => {
  let request;
  let adminUser;
  let editorUser;
  let reviewerUser;
  let readerUser;

  let adminToken;
  let editorToken;
  let reviewerToken;
  let readerToken;

  let restrictedFolderId;
  let writableFolderId;
  let createdUserId;
  let uploadedFileId;
  let originalHash;
  let reviewId;

  const loginAs = async (username) => {
    const res = await request
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ username, password: 'Password123!' });
    assert.equal(res.status, 200, `Login falló para ${username}: ${JSON.stringify(res.body)}`);
    return res.body.token;
  };

  before(async () => {
    await initializeTestDatabase();
    const app = createServer();
    request = supertest(app);

    adminUser = await getTestUser('admin');
    editorUser = await getTestUser('editor');
    reviewerUser = await getTestUser('reviewer');
    readerUser = await getTestUser('lector');

    adminToken = await loginAs('admin');
    editorToken = await loginAs('editor');
    reviewerToken = await loginAs('reviewer');
    readerToken = await loginAs('lector');
  });

  after(async () => {
    if (uploadedFileId) {
      const versions = await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ?', [uploadedFileId]);
      await db.execute('DELETE FROM files WHERE id = ?', [uploadedFileId]);
      for (const v of versions) await StorageService.removeIfUnreferenced(v.sha256_hash.trim());
    }
    if (restrictedFolderId) await db.execute('DELETE FROM folders WHERE id = ?', [restrictedFolderId]);
    if (writableFolderId) await db.execute('DELETE FROM folders WHERE id = ?', [writableFolderId]);
    if (createdUserId) await db.execute('DELETE FROM users WHERE id = ?', [createdUserId]);
    await closeDatabase();
  });

  test('Admin: crear usuario, evitar duplicados, editar datos/rol, proteger último admin, desactivar y consultar', async () => {
    const uniq = Date.now();
    // 1. Create user
    const createRes = await request
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({
        username: `nuevo_${uniq}`,
        email: `nuevo_${uniq}@empresa.com`,
        password: 'Password123!',
        full_name: 'Usuario Nuevo Prueba',
        role: 'reader'
      });
    assert.equal(createRes.status, 201);
    createdUserId = createRes.body.user.id;

    // 2. Duplicate username or email rejected (409)
    const dupRes = await request
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({
        username: `nuevo_${uniq}`,
        email: `otro_${uniq}@empresa.com`,
        password: 'Password123!',
        full_name: 'Duplicado',
        role: 'editor'
      });
    assert.equal(dupRes.status, 409);

    // 3. Edit user name, email, role and password
    const editRes = await request
      .put(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({
        full_name: 'Usuario Editado',
        email: `editado_${uniq}@empresa.com`,
        role: 'editor',
        password: 'NewPassword456!'
      });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.body.user.role, 'editor');
    assert.equal(editRes.body.user.fullName, 'Usuario Editado');

    // 4. Search user via GET /api/v1/users?q=
    const searchRes = await request
      .get(`/api/v1/users?q=editado_${uniq}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.body.users.some(u => Number(u.id) === Number(createdUserId)));

    // 5. Deactivate user logically
    const deactRes = await request
      .delete(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(deactRes.status, 200);

    // 6. Admin cannot deactivate self
    const selfDeactRes = await request
      .put(`/api/v1/users/${adminUser.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ is_active: false });
    assert.equal(selfDeactRes.status, 400);

    // 7. Editor cannot manage users
    const editorUserList = await request
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${editorToken}`);
    assert.equal(editorUserList.status, 403);
  });

  test('Admin: proteger último administrador activo si no hay otros administradores activos', async () => {
    // Count active admins; if only 1 active admin, changing role away from admin must return 409
    const activeAdmins = await db.queryAll("SELECT id FROM users WHERE role = 'admin' AND is_active = 1");
    if (activeAdmins.length === 1) {
      const res = await request
        .put(`/api/v1/users/${adminUser.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ role: 'editor' });
      assert.equal(res.status, 409);
    }
  });

  test('Admin: permisos por carpeta y por usuario (incluyendo restricción de descarga de historial) y registro en bitácora', async () => {
    const f1 = await request
      .post('/api/v1/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: `Carpeta_Restringida_${Date.now()}` });
    assert.equal(f1.status, 201);
    restrictedFolderId = f1.body.folder.id;

    const f2 = await request
      .post('/api/v1/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: `Carpeta_Trabajo_${Date.now()}` });
    assert.equal(f2.status, 201);
    writableFolderId = f2.body.folder.id;

    // Assign editor READ-ONLY on restrictedFolderId, and WRITE on writableFolderId
    const p1 = await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: restrictedFolderId, user_id: editorUser.id, access_level: 'read', can_download_history: true });
    assert.equal(p1.status, 201);

    const p2 = await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: writableFolderId, user_id: editorUser.id, access_level: 'write', can_download_history: true });
    assert.equal(p2.status, 201);

    // Reader gets READ on writableFolderId with can_download_history = false first, then toggled true
    const p3 = await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: writableFolderId, user_id: readerUser.id, access_level: 'read', can_download_history: false });
    assert.equal(p3.status, 201);

    // Query permissions per user (GET /api/v1/permissions/user/:userId)
    const userPermsRes = await request
      .get(`/api/v1/permissions/user/${readerUser.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(userPermsRes.status, 200);
    const effective = userPermsRes.body.effectiveFolders.find(ef => Number(ef.folderId) === Number(writableFolderId));
    assert.ok(effective);
    assert.equal(effective.accessLevel, 'read');
    assert.equal(effective.canDownloadHistory, false);

    // Restricted folder is inaccessible to reader (no grant for reader)
    const readerDeniedFolder = await request
      .get(`/api/v1/files?folder_id=${restrictedFolderId}`)
      .set('Authorization', `Bearer ${readerToken}`);
    assert.equal(readerDeniedFolder.status, 403);

    // Verify PERMISSION_CREATE logged in audit_logs
    const auditPerm = await db.queryOne("SELECT * FROM audit_logs WHERE action = 'PERMISSION_CREATE' ORDER BY id DESC LIMIT 1");
    assert.ok(auditPerm);
  });

  test('Editor: subir, renombrar sin crear versión ni alterar SHA-256, versionar, restaurar y bloqueo en carpeta sin escritura', async () => {
    // 1. Upload file in writableFolderId
    const uploadRes = await request
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('folder_id', String(writableFolderId))
      .field('comment', 'Versión 1 inicial')
      .attach('file', Buffer.from('Contenido original v1', 'utf8'), 'documento_inicial.txt');
    assert.equal(uploadRes.status, 201);
    uploadedFileId = uploadRes.body.file.fileId;
    originalHash = uploadRes.body.file.sha256;

    // 2. Upload v2 so we have history (v1 and v2)
    const v2Res = await request
      .post(`/api/v1/files/${uploadedFileId}/versions`)
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('comment', 'Versión 2 actualizada')
      .attach('file', Buffer.from('Contenido actualizado v2', 'utf8'), 'documento_inicial.txt');
    assert.equal(v2Res.status, 201);

    // 3. Rename document as editor (must NOT create v3 or change hashes!)
    const renameRes = await request
      .put(`/api/v1/files/${uploadedFileId}`)
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: 'documento_renombrado.txt' });
    assert.equal(renameRes.status, 200);
    assert.equal(renameRes.body.file.name, 'documento_renombrado.txt');

    const historyAfterRename = await request
      .get(`/api/v1/files/${uploadedFileId}/versions`)
      .set('Authorization', `Bearer ${editorToken}`);
    assert.equal(historyAfterRename.status, 200);
    assert.equal(historyAfterRename.body.versions.length, 2);
    assert.equal(historyAfterRename.body.versions.find(v => v.version_number === 1).sha256_hash, originalHash);

    // 4. Search reflects renamed document
    const searchRenamed = await request
      .get('/api/v1/search?q=documento_renombrado')
      .set('Authorization', `Bearer ${editorToken}`);
    assert.equal(searchRenamed.status, 200);
    assert.ok(searchRenamed.body.results.some(r => Number(r.id) === Number(uploadedFileId)));

    // 5. Editor CANNOT upload to restrictedFolderId (only has read there)
    const forbiddenUpload = await request
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('folder_id', String(restrictedFolderId))
      .field('comment', 'Intento sin permiso')
      .attach('file', Buffer.from('No permitido', 'utf8'), 'no_permitido.txt');
    assert.equal(forbiddenUpload.status, 403);

    // 6. Editor can restore v1 -> creates v3
    const restoreRes = await request
      .post(`/api/v1/files/${uploadedFileId}/versions/1/restore`)
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ reason: 'Volver a v1' });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.body.newVersionNumber, 3);
  });

  test('Lector: consulta historial, restricción/permiso de descarga histórica y rechazo de escritura/renombrado/comentario', async () => {
    // 1. Reader can view file details & history in writableFolderId
    const detailRes = await request
      .get(`/api/v1/files/${uploadedFileId}`)
      .set('Authorization', `Bearer ${readerToken}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.file.can_write, false);
    assert.equal(detailRes.body.file.can_download_history, false);

    const histRes = await request
      .get(`/api/v1/files/${uploadedFileId}/versions`)
      .set('Authorization', `Bearer ${readerToken}`);
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.versions.length, 3);

    // 2. While can_download_history = false, downloading v1 is rejected (403)
    const blockedHistDownload = await request
      .get(`/api/v1/files/${uploadedFileId}/versions/1/download`)
      .set('Authorization', `Bearer ${readerToken}`);
    assert.equal(blockedHistDownload.status, 403);

    // 3. Grant can_download_history = true -> reader CAN download historical version v1
    const readerPerm = await db.queryOne(
      'SELECT id FROM permissions WHERE folder_id = ? AND user_id = ?',
      [writableFolderId, readerUser.id]
    );
    const updPerm = await request
      .put(`/api/v1/permissions/${readerPerm.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ access_level: 'read', can_download_history: true });
    assert.equal(updPerm.status, 200);

    const allowedHistDownload = await request
      .get(`/api/v1/files/${uploadedFileId}/versions/1/download`)
      .set('Authorization', `Bearer ${readerToken}`);
    assert.equal(allowedHistDownload.status, 200);

    // 4. Reader CANNOT rename, upload version, restore, delete, or post comment
    const renameAttempt = await request
      .put(`/api/v1/files/${uploadedFileId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: 'hacked.txt' });
    assert.equal(renameAttempt.status, 403);

    const restoreAttempt = await request
      .post(`/api/v1/files/${uploadedFileId}/versions/1/restore`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({});
    assert.equal(restoreAttempt.status, 403);

    const deleteAttempt = await request
      .delete(`/api/v1/files/${uploadedFileId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(deleteAttempt.status, 403);

    const commentAttempt = await request
      .post(`/api/v1/files/${uploadedFileId}/comments`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ text: 'Comentario no autorizado' });
    assert.equal(commentAttempt.status, 403);
  });

  test('Revisor: acceso a documento asignado para revisión, comentar, dictaminar y bloqueo de escritura/renombrado', async () => {
    // 1. Grant reviewer read on writableFolderId and request review
    await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: writableFolderId, user_id: reviewerUser.id, access_level: 'read' });

    const reqReview = await request
      .post(`/api/v1/files/${uploadedFileId}/reviews`)
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ reviewer_id: reviewerUser.id, observations: 'Por favor revisar' });
    assert.equal(reqReview.status, 201);
    reviewId = reqReview.body.reviewId;

    // 2. Reviewer lists assigned reviews
    const assignedRes = await request
      .get('/api/v1/files/assigned/reviews')
      .set('Authorization', `Bearer ${reviewerToken}`);
    assert.equal(assignedRes.status, 200);
    assert.ok(assignedRes.body.files.some(f => Number(f.id) === Number(uploadedFileId)));

    // 3. Reviewer comments & submits review
    const commRes = await request
      .post(`/api/v1/files/${uploadedFileId}/comments`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ text: 'Observación de calidad en revisión' });
    assert.equal(commRes.status, 201);

    const verdictRes = await request
      .put(`/api/v1/files/${uploadedFileId}/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ status: 'reviewed', observations: 'Conforme' });
    assert.equal(verdictRes.status, 200);

    // 4. Reviewer CANNOT rename, upload, restore, or delete
    const revRename = await request
      .put(`/api/v1/files/${uploadedFileId}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: 'revisor_rename.txt' });
    assert.equal(revRename.status, 403);

    const revRestore = await request
      .post(`/api/v1/files/${uploadedFileId}/versions/1/restore`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({});
    assert.equal(revRestore.status, 403);

    const revDelete = await request
      .delete(`/api/v1/files/${uploadedFileId}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(revDelete.status, 403);
  });

  test('Bitácora paginada con filtros y System Config para Admin; preferencia de tema por usuario persiste', async () => {
    // 1. Audit query with pagination and filters
    const auditPage1 = await request
      .get('/api/v1/audit?limit=5&offset=0&action=FILE_RENAME')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(auditPage1.status, 200);
    assert.ok(auditPage1.body.total >= 1);
    assert.ok(auditPage1.body.logs.length >= 1);
    assert.ok(typeof auditPage1.body.logs[0].detail === 'object');

    // Non-admin cannot view audit or system config
    const editorAudit = await request
      .get('/api/v1/audit')
      .set('Authorization', `Bearer ${editorToken}`);
    assert.equal(editorAudit.status, 403);

    const sysConfigRes = await request
      .get('/api/v1/system/config')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(sysConfigRes.status, 200);
    assert.equal(sysConfigRes.body.configuration.maxFileSizeMb, 500);

    // 2. Per-user theme persistence
    const setDarkAdmin = await request
      .put('/api/v1/auth/preferences')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ theme_preference: 'dark' });
    assert.equal(setDarkAdmin.status, 200);
    assert.equal(setDarkAdmin.body.themePreference, 'dark');

    const setLightEditor = await request
      .put('/api/v1/auth/preferences')
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ theme_preference: 'light' });
    assert.equal(setLightEditor.status, 200);

    // Re-login as admin and editor -> each retains own theme
    const reloginAdmin = await request
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ username: 'admin', password: 'Password123!' });
    assert.equal(reloginAdmin.body.user.themePreference, 'dark');

    const reloginEditor = await request
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ username: 'editor', password: 'Password123!' });
    assert.equal(reloginEditor.body.user.themePreference, 'light');

    // Reset admin theme back to light after test
    await request
      .put('/api/v1/auth/preferences')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ theme_preference: 'light' });
  });
});
