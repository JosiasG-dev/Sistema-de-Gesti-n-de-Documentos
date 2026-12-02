import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import supertest from 'supertest';
import { db, closeDatabase } from '../src/db/database.js';
import { createServer } from '../src/server.js';
import { StorageService } from '../src/services/storageService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

describe('11. Autenticación, Rate Limit por Cuenta, Sesiones, Descargas, Vistas Previas y Permisos', () => {
  let request;
  let adminUser;
  let editorUser;
  let reviewerUser;
  let readerUser;
  let editor2User;

  let adminToken;
  let editorToken;
  let reviewerToken;
  let readerToken;

  const createdFolderIds = [];
  const createdFileIds = [];

  const loginAs = async (username, password = 'Password123!', reqClient = request) => {
    const res = await reqClient
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ username, password });
    return res;
  };

  before(async () => {
    await initializeTestDatabase();
    const app = createServer({
      loginWindowMs: 400,
      loginMaxAttempts: 3,
      loginIpMaxAttempts: 25
    });
    request = supertest(app);

    adminUser = await getTestUser('admin');
    editorUser = await getTestUser('editor');
    reviewerUser = await getTestUser('reviewer');
    readerUser = await getTestUser('lector');
    editor2User = await getTestUser('editor2');

    adminToken = (await loginAs('admin')).body.token;
    editorToken = (await loginAs('editor')).body.token;
    reviewerToken = (await loginAs('reviewer')).body.token;
    readerToken = (await loginAs('lector')).body.token;
  });

  after(async () => {
    for (const fileId of createdFileIds) {
      const versions = await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ?', [fileId]);
      await db.execute('DELETE FROM files WHERE id = ?', [fileId]).catch(() => {});
      for (const { sha256_hash: hash } of versions) {
        await StorageService.removeIfUnreferenced(hash).catch(() => {});
      }
    }
    if (createdFolderIds.length) {
      await db.execute('DELETE FROM folders WHERE id = ANY(?::int[])', [createdFolderIds]).catch(() => {});
    }
    await closeDatabase();
  });

  test('Auth 1-5: Login válido, fallo, límite por cuenta, aislamiento entre cuentas y recuperación tras ventana', async () => {
    // 1. Login exitoso
    const okAdmin = await loginAs('admin');
    assert.equal(okAdmin.status, 200);
    assert.ok(okAdmin.body.token);

    // 2. Contraseña incorrecta
    const badAttempt1 = await loginAs('lector', 'ClaveIncorrecta1!');
    assert.equal(badAttempt1.status, 401);

    const badAttempt2 = await loginAs('lector', 'ClaveIncorrecta2!');
    assert.equal(badAttempt2.status, 401);

    const badAttempt3 = await loginAs('lector', 'ClaveIncorrecta3!');
    assert.equal(badAttempt3.status, 401);

    // 3. Cuarto intento sobre 'lector' debe ser bloqueado por rate limit (429)
    const blockedLector = await loginAs('lector', 'Password123!');
    assert.equal(blockedLector.status, 429);
    assert.equal(blockedLector.body.error.code, 'LOGIN_RATE_LIMITED');

    // 5. Cambiar a otras cuentas en la misma IP/PC NO debe bloquearse injustificadamente
    const switchEditor = await loginAs('editor', 'Password123!');
    assert.equal(switchEditor.status, 200);
    const switchReviewer = await loginAs('reviewer', 'Password123!');
    assert.equal(switchReviewer.status, 200);

    // 4. Esperar expiración de ventana de bloqueo (400 ms) y verificar recuperación
    await new Promise(resolve => setTimeout(resolve, 480));
    const recoveredLector = await loginAs('lector', 'Password123!');
    assert.equal(recoveredLector.status, 200);
    assert.ok(recoveredLector.body.token);

    // Exitosos limpian intentos fallidos previos (2 fallos + 1 éxito -> no bloquea en el siguiente fallo)
    await loginAs('editor2', 'Mala1!');
    await loginAs('editor2', 'Mala2!');
    const okEd2 = await loginAs('editor2', 'Password123!');
    assert.equal(okEd2.status, 200);
    const afterResetFail = await loginAs('editor2', 'Mala3!');
    assert.equal(afterResetFail.status, 401);
  });

  test('Auth 6-7: Logout revoca el JWT en PostgreSQL y aisla sesiones al cambiar de cuenta', async () => {
    const loginRes = await loginAs('admin');
    assert.equal(loginRes.status, 200);
    const tempAdminToken = loginRes.body.token;

    // Antes de logout, el token accede a rutas de admin
    const beforeLogoutMe = await request.get('/api/v1/auth/me').set('Authorization', `Bearer ${tempAdminToken}`);
    assert.equal(beforeLogoutMe.status, 200);
    assert.equal(beforeLogoutMe.body.user.username, 'admin');

    // Logout real (no debe fallar con column "id" does not exist)
    const logoutRes = await request
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tempAdminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(logoutRes.status, 200);

    // Reutilizar el token revocado debe ser rechazado con 401
    const afterLogoutMe = await request.get('/api/v1/auth/me').set('Authorization', `Bearer ${tempAdminToken}`);
    assert.equal(afterLogoutMe.status, 401);
    assert.equal(afterLogoutMe.body.error.code, 'REVOKED_TOKEN');

    // Iniciar sesión con lector usa identidad aislada y no hereda privilegios de admin
    const newLectorLogin = await loginAs('lector');
    assert.equal(newLectorLogin.status, 200);
    const newLectorToken = newLectorLogin.body.token;

    const lectorMe = await request.get('/api/v1/auth/me').set('Authorization', `Bearer ${newLectorToken}`);
    assert.equal(lectorMe.status, 200);
    assert.equal(lectorMe.body.user.role, 'reader');

    const deniedAdmin = await request.get('/api/v1/users').set('Authorization', `Bearer ${newLectorToken}`);
    assert.equal(deniedAdmin.status, 403);
  });

  test('Documentos y Permisos: 4 roles, descargas/previews, restricciones Lector, herencia, revocación y aislamiento entre carpetas', async () => {
    // Crear Carpeta A (autorizada) con subcarpeta hija, y Carpeta B (sin acceso para lector/editor2)
    const folderARes = await request
      .post('/api/v1/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: `CarpetaA_${Date.now()}`, parent_id: null });
    assert.equal(folderARes.status, 201);
    const folderAId = folderARes.body.folder.id;
    createdFolderIds.push(folderAId);

    const childARes = await request
      .post('/api/v1/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: 'SubcarpetaA', parent_id: folderAId });
    assert.equal(childARes.status, 201);
    const childAId = childARes.body.folder.id;
    createdFolderIds.push(childAId);

    const folderBRes = await request
      .post('/api/v1/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: `CarpetaB_Privada_${Date.now()}`, parent_id: null });
    assert.equal(folderBRes.status, 201);
    const folderBId = folderBRes.body.folder.id;
    createdFolderIds.push(folderBId);

    // Permisos explícitos en Carpeta A: editor (write), reviewer (read), lector (read, can_download_history=1)
    const permEditor = await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: folderAId, user_id: editorUser.id, access_level: 'write', can_download_history: true });
    assert.equal(permEditor.status, 201);

    const permReviewer = await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: folderAId, user_id: reviewerUser.id, access_level: 'read', can_download_history: true });
    assert.equal(permReviewer.status, 201);

    const permReader = await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: folderAId, user_id: readerUser.id, access_level: 'read', can_download_history: true });
    assert.equal(permReader.status, 201);
    const readerPermId = permReader.body.permissionId;

    // Restringir Carpeta B únicamente a editor2
    const permB = await request
      .post('/api/v1/permissions')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ folder_id: folderBId, user_id: editor2User.id, access_level: 'write', can_download_history: true });
    assert.equal(permB.status, 201);

    // Subir documento de texto en SubcarpetaA (v1 + v2) y otro en Carpeta B
    const uploadA = await request
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('folder_id', String(childAId))
      .field('comment', 'Versión inicial en subcarpeta heredada')
      .attach('file', Buffer.from('Contenido v1 en Carpeta A\n', 'utf8'), 'manual_politicas.txt');
    assert.equal(uploadA.status, 201);
    const fileAId = uploadA.body.file.fileId;
    createdFileIds.push(fileAId);

    const uploadAv2 = await request
      .post(`/api/v1/files/${fileAId}/versions`)
      .set('Authorization', `Bearer ${editorToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('comment', 'Segunda versión revisable')
      .attach('file', Buffer.from('Contenido v2 actualizado en Carpeta A\n', 'utf8'), 'manual_politicas.txt');
    assert.equal(uploadAv2.status, 201);

    const uploadB = await request
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('folder_id', String(folderBId))
      .field('comment', 'Documento confidencial en B')
      .attach('file', Buffer.from('Secreto B\n', 'utf8'), 'confidencial_b.txt');
    assert.equal(uploadB.status, 201);
    const fileBId = uploadB.body.file.fileId;
    createdFileIds.push(fileBId);

    // 1-4: Admin, Editor, Revisor y Lector consultan, previsualizan y descargan fileA (vía permiso directo/heredado)
    for (const [label, tok] of [
      ['admin', adminToken],
      ['editor', editorToken],
      ['reviewer', reviewerToken],
      ['lector', readerToken]
    ]) {
      const detail = await request.get(`/api/v1/files/${fileAId}`).set('Authorization', `Bearer ${tok}`);
      assert.equal(detail.status, 200, `${label} falló detalle: ${JSON.stringify(detail.body)}`);
      assert.equal(detail.body.file.capabilities.can_download_current, true);
      if (label === 'lector' || label === 'reviewer') {
        assert.equal(detail.body.file.can_write, false);
        assert.equal(detail.body.file.capabilities.can_upload_version, false);
        assert.equal(detail.body.file.capabilities.can_delete, false);
      }

      const prev = await request.get(`/api/v1/files/${fileAId}/preview`).set('Authorization', `Bearer ${tok}`);
      assert.equal(prev.status, 200, `${label} falló preview: ${prev.status}`);
      assert.equal(prev.text, 'Contenido v2 actualizado en Carpeta A\n');

      const dl = await request.get(`/api/v1/files/${fileAId}/download`).set('Authorization', `Bearer ${tok}`);
      assert.equal(dl.status, 200, `${label} falló descarga vigente: ${dl.status}`);
      assert.equal(dl.text, 'Contenido v2 actualizado en Carpeta A\n');

      const dlHist = await request.get(`/api/v1/files/${fileAId}/versions/1/download`).set('Authorization', `Bearer ${tok}`);
      assert.equal(dlHist.status, 200, `${label} falló descarga histórica v1`);
      assert.equal(dlHist.text, 'Contenido v1 en Carpeta A\n');
    }

    // Lector sigue archivo (follow/unfollow) sin fallar por column "id"
    const followRes = await request
      .post(`/api/v1/files/${fileAId}/follow`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(followRes.status, 200);
    assert.equal(followRes.body.following, true);

    const unfollowRes = await request
      .delete(`/api/v1/files/${fileAId}/follow`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(unfollowRes.status, 200);

    // 5-7: Lector NO puede subir, modificar, versionar, restaurar ni eliminar
    const readerUpload = await request
      .post('/api/v1/files')
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('folder_id', String(childAId))
      .field('comment', 'Intento prohibido')
      .attach('file', Buffer.from('x'), 'prohibido.txt');
    assert.equal(readerUpload.status, 403);

    const readerRename = await request
      .put(`/api/v1/files/${fileAId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ name: 'hack.txt' });
    assert.equal(readerRename.status, 403);

    const readerNewVer = await request
      .post(`/api/v1/files/${fileAId}/versions`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .field('comment', 'Intento v3')
      .attach('file', Buffer.from('x'), 'manual_politicas.txt');
    assert.equal(readerNewVer.status, 403);

    const readerRestore = await request
      .post(`/api/v1/files/${fileAId}/versions/1/restore`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ reason: 'Intento' });
    assert.equal(readerRestore.status, 403);

    const readerDelete = await request
      .delete(`/api/v1/files/${fileAId}`)
      .set('Authorization', `Bearer ${readerToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(readerDelete.status, 403);

    // 8 & Carpeta B aislamiento: Lector con permiso en A NO puede acceder ni descargar en B
    const listFoldersReader = await request.get('/api/v1/folders?parent_id=null').set('Authorization', `Bearer ${readerToken}`);
    assert.equal(listFoldersReader.status, 200);
    assert.ok(listFoldersReader.body.folders.some(f => f.id === folderAId));
    assert.ok(!listFoldersReader.body.folders.some(f => f.id === folderBId));

    const deniedDownloadB = await request.get(`/api/v1/files/${fileBId}/download`).set('Authorization', `Bearer ${readerToken}`);
    assert.equal(deniedDownloadB.status, 403);
    const deniedPreviewB = await request.get(`/api/v1/files/${fileBId}/preview`).set('Authorization', `Bearer ${readerToken}`);
    assert.equal(deniedPreviewB.status, 403);

    // 10: Restringir can_download_history=0 bloquea descarga de v1 pero conserva descarga de vigente
    const restrictHistory = await request
      .put(`/api/v1/permissions/${readerPermId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ access_level: 'read', can_download_history: false });
    assert.equal(restrictHistory.status, 200);

    const currentStillOk = await request.get(`/api/v1/files/${fileAId}/download`).set('Authorization', `Bearer ${readerToken}`);
    assert.equal(currentStillOk.status, 200);
    const histDenied = await request.get(`/api/v1/files/${fileAId}/versions/1/download`).set('Authorization', `Bearer ${readerToken}`);
    assert.equal(histDenied.status, 403);

    // Permisos por carpeta 3: Revocar permiso a Lector bloquea acceso inmediato (403)
    const revokeRes = await request
      .delete(`/api/v1/permissions/${readerPermId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(revokeRes.status, 200);

    const afterRevokeDl = await request.get(`/api/v1/files/${fileAId}/download`).set('Authorization', `Bearer ${readerToken}`);
    assert.equal(afterRevokeDl.status, 403);

    // Si falta el blob físico en almacenamiento, devuelve 404 controlado y no 500
    const missingRow = await db.queryOne('SELECT v.sha256_hash FROM files f JOIN file_versions v ON f.current_version_id = v.id WHERE f.id = ?', [fileBId]);
    const missingPath = StorageService.getFilePath(missingRow.sha256_hash);
    await fs.unlink(missingPath);
    const missingRes = await request.get(`/api/v1/files/${fileBId}/download`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(missingRes.status, 404);
  });
});
