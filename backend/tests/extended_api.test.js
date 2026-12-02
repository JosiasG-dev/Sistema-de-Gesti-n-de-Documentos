import test, { after, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, closeDatabase } from '../src/db/database.js';
import { config } from '../src/config/index.js';
import { StorageService } from '../src/services/storageService.js';
import { mockReqRes } from './helpers/mockHttp.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';
import usersRouter from '../src/routes/users.routes.js';
import foldersRouter from '../src/routes/folders.routes.js';
import filesRouter from '../src/routes/files.routes.js';
import notificationsRouter from '../src/routes/notifications.routes.js';
import permissionsRouter from '../src/routes/permissions.routes.js';
import auditRouter from '../src/routes/audit.routes.js';
import backupsRouter from '../src/routes/backups.routes.js';
import tagsRouter from '../src/routes/tags.routes.js';

describe('8. Pruebas de Cobertura Extendida (Usuarios, Carpetas, Archivos, Notificaciones, Auditoría)', () => {
  let adminUser;
  let editorUser;
  let reviewerUser;
  let testFolderId;
  let testFileId;

  before(async () => {
    await initializeTestDatabase();
    adminUser = await getTestUser('admin');
    editorUser = await getTestUser('editor');
    reviewerUser = await getTestUser('reviewer');
  });

  after(async () => {
    if (testFileId) {
      const versions = await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ?', [testFileId]);
      await db.execute('DELETE FROM files WHERE id = ?', [testFileId]);
      for (const version of versions) await StorageService.removeIfUnreferenced(version.sha256_hash.trim());
    }
    if (testFolderId) await db.execute('DELETE FROM folders WHERE id = ?', [testFolderId]);
    await closeDatabase();
  });

  test('Usuarios CRUD: listar, crear, actualizar y desactivar (RF-02)', async () => {
    // 1. List users
    const listHandler = usersRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: lReq, res: lRes, getData: getLData } = mockReqRes({ user: adminUser });
    await listHandler(lReq, lRes);
    assert.ok(getLData().users.length >= 4);

    // 2. Create user
    const createHandler = usersRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const testUsername = `user_${Date.now()}`;
    const { req: cReq, res: cRes, getStatus: getCStatus, getData: getCData } = mockReqRes({
      method: 'POST',
      body: {
        username: testUsername,
        email: `${testUsername}@empresa.com`,
        password: 'Password123!',
        full_name: 'Usuario Prueba',
        role: 'editor'
      },
      user: adminUser
    });
    await createHandler(cReq, cRes);
    assert.equal(getCStatus(), 201);
    const createdUserId = getCData().user.id;

    // 3. Update user
    const updateHandler = usersRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.put)?.route?.stack.slice(-1)[0]?.handle;
    const { req: uReq, res: uRes, getStatus: getUStatus } = mockReqRes({
      method: 'PUT',
      params: { id: createdUserId },
      body: { full_name: 'Usuario Prueba Modificado', role: 'reviewer' },
      user: adminUser
    });
    await updateHandler(uReq, uRes);
    assert.equal(getUStatus(), 200);

    // 4. Deactivate user
    const deleteHandler = usersRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.delete)?.route?.stack.slice(-1)[0]?.handle;
    const { req: dReq, res: dRes, getStatus: getDStatus } = mockReqRes({
      method: 'DELETE',
      params: { id: createdUserId },
      user: adminUser
    });
    await deleteHandler(dReq, dRes);
    assert.equal(getDStatus(), 200);
  });

  test('Carpetas: crear, listar, renombrar y mover (RF-04)', async () => {
    // 1. Create folder
    const createFHandler = foldersRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const { req: cfReq, res: cfRes, getStatus: getCFStatus, getData: getCFData } = mockReqRes({
      method: 'POST',
      body: { name: `Carpeta_${Date.now()}` },
      user: adminUser
    });
    await createFHandler(cfReq, cfRes);
    assert.equal(getCFStatus(), 201);
    testFolderId = getCFData().folder.id;

    // 2. List folders
    const listFHandler = foldersRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: lfReq, res: lfRes, getData: getLFData } = mockReqRes({
      method: 'GET',
      query: { tree: 'true' },
      user: adminUser
    });
    await listFHandler(lfReq, lfRes);
    assert.ok(getLFData().folders.length > 0);

    // 3. Rename folder
    const updateFHandler = foldersRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.put)?.route?.stack.slice(-1)[0]?.handle;
    const { req: ufReq, res: ufRes, getStatus: getUFStatus } = mockReqRes({
      method: 'PUT',
      params: { id: testFolderId },
      body: { name: 'Carpeta_Renombrada' },
      user: adminUser
    });
    await updateFHandler(ufReq, ufRes);
    assert.equal(getUFStatus(), 200);

    // 4. Folder details with breadcrumbs
    const getOneFHandler = foldersRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: gfReq, res: gfRes, getData: getGFData } = mockReqRes({
      method: 'GET',
      params: { id: testFolderId },
      user: adminUser
    });
    await getOneFHandler(gfReq, gfRes);
    assert.ok(getGFData().folder);
    assert.ok(Array.isArray(getGFData().breadcrumbs));
  });

  test('Archivos: subir v1, consultar detalle, renombrar, descargar y comentar (RF-03, RF-15)', async () => {
    // 1. Upload initial file
    const uploadHandler = filesRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const sourcePath = path.join(config.storageTempDir, `${crypto.randomUUID()}.upload`);
    const uploadContent = Buffer.from('Contenido de prueba completa de endpoints', 'utf8');
    await fs.mkdir(config.storageTempDir, { recursive: true });
    await fs.writeFile(sourcePath, uploadContent, { flag: 'wx' });
    const { req: upReq, res: upRes, getStatus: getUpStatus, getData: getUpData } = mockReqRes({
      method: 'POST',
      body: { name: 'Archivo_Para_Prueba_Completa.txt', comment: 'Versión 1 inicial', folder_id: testFolderId },
      file: {
        originalname: 'Archivo_Para_Prueba_Completa.txt',
        path: sourcePath
      },
      user: editorUser
    });
    await uploadHandler(upReq, upRes);
    assert.equal(getUpStatus(), 201);
    testFileId = getUpData().file.fileId;

    // 2. File details
    const detailHandler = filesRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: detReq, res: detRes, getData: getDetData } = mockReqRes({
      method: 'GET',
      params: { id: testFileId },
      user: editorUser
    });
    await detailHandler(detReq, detRes);
    assert.equal(getDetData().file.id, testFileId);

    // 3. Rename file
    const renameHandler = filesRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.put)?.route?.stack.slice(-1)[0]?.handle;
    const { req: renReq, res: renRes, getStatus: getRenStatus } = mockReqRes({
      method: 'PUT',
      params: { id: testFileId },
      body: { name: 'Archivo_Renombrado_Completo.txt' },
      user: editorUser
    });
    await renameHandler(renReq, renRes);
    assert.equal(getRenStatus(), 200);

    // 4. Download current version
    const downHandler = filesRouter.stack.find(s => s.route?.path === '/:id/download')?.route?.stack.slice(-1)[0]?.handle;
    const { req: dReq, res: dRes, getSentHeaders, getBody } = mockReqRes({
      method: 'GET',
      params: { id: testFileId },
      user: editorUser
    });
    const downloadFinished = new Promise((resolve, reject) => {
      dRes.once('finish', resolve);
      dRes.once('error', reject);
    });
    await downHandler(dReq, dRes);
    await downloadFinished;
    assert.equal(getSentHeaders()['Content-Type'], 'text/plain');
    assert.deepEqual(getBody(), uploadContent);

    // 5. Add Comment with mentions
    const commentHandler = filesRouter.stack.find(s => s.route?.path === '/:id/comments' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const { req: commReq, res: commRes, getStatus: getCommStatus } = mockReqRes({
      method: 'POST',
      params: { id: testFileId },
      body: { text: 'Favor de revisar este archivo @revisor' },
      user: editorUser
    });
    await commentHandler(commReq, commRes);
    assert.equal(getCommStatus(), 201);

    // 6. List comments
    const listCommHandler = filesRouter.stack.find(s => s.route?.path === '/:id/comments' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: lcReq, res: lcRes, getData: getLCData } = mockReqRes({
      method: 'GET',
      params: { id: testFileId },
      user: editorUser
    });
    await listCommHandler(lcReq, lcRes);
    assert.ok(getLCData().comments.length > 0);

  });

  test('Etiquetas: crear, asignar y quitar una etiqueta (RF-14)', async () => {
    const createTagHandler = tagsRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const { req: createReq, res: createRes, getStatus: getCreateStatus, getData: getCreateData } = mockReqRes({
      method: 'POST',
      body: { name: `Urgente-${Date.now()}`, color: '#ef4444' },
      user: editorUser
    });
    await createTagHandler(createReq, createRes);
    assert.equal(getCreateStatus(), 201);
    const tagId = getCreateData().tag.id;

    const addTagHandler = tagsRouter.stack.find(s => s.route?.path === '/files/:fileId/:tagId' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const { req: addReq, res: addRes, getStatus: getAddStatus } = mockReqRes({
      method: 'POST', params: { fileId: testFileId, tagId }, user: editorUser
    });
    await addTagHandler(addReq, addRes);
    assert.equal(getAddStatus(), 200);

    const delTagHandler = tagsRouter.stack.find(s => s.route?.path === '/files/:fileId/:tagId' && s.route?.methods?.delete)?.route?.stack.slice(-1)[0]?.handle;
    const { req: dtReq, res: dtRes, getStatus: getDTStatus } = mockReqRes({
      method: 'DELETE',
      params: { fileId: testFileId, tagId },
      user: editorUser
    });
    await delTagHandler(dtReq, dtRes);
    assert.equal(getDTStatus(), 200);
    await db.execute('DELETE FROM tags WHERE id = ?', [tagId]);
  });

  test('Revisión opcional: solicitar y dictaminar (RF-16)', async () => {
    // 1. Request review
    const reqReviewHandler = filesRouter.stack.find(s => s.route?.path === '/:id/reviews' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const { req: rrReq, res: rrRes, getStatus: getRRStatus, getData: getRRData } = mockReqRes({
      method: 'POST',
      params: { id: testFileId },
      body: { reviewer_id: reviewerUser.id, observations: 'Revisar cláusulas' },
      user: editorUser
    });
    await reqReviewHandler(rrReq, rrRes);
    assert.equal(getRRStatus(), 201);
    const reviewId = getRRData().reviewId;

    // 2. Submit review outcome
    const submitReviewHandler = filesRouter.stack.find(s => s.route?.path === '/:id/reviews/:reviewId' && s.route?.methods?.put)?.route?.stack.slice(-1)[0]?.handle;
    const { req: srReq, res: srRes, getStatus: getSRStatus } = mockReqRes({
      method: 'PUT',
      params: { id: testFileId, reviewId },
      body: { status: 'reviewed', observations: 'Aprobado sin objeciones.' },
      user: reviewerUser
    });
    await submitReviewHandler(srReq, srRes);
    assert.equal(getSRStatus(), 200);
  });

  test('Notificaciones: listar y marcar como leídas (RF-17)', async () => {
    const listNotifHandler = notificationsRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: lnReq, res: lnRes, getData: getLNData } = mockReqRes({ user: reviewerUser });
    await listNotifHandler(lnReq, lnRes);
    assert.ok(Array.isArray(getLNData().notifications));

    const readAllHandler = notificationsRouter.stack.find(s => s.route?.path === '/read-all')?.route?.stack.slice(-1)[0]?.handle;
    const { req: raReq, res: raRes, getStatus: getRAStatus } = mockReqRes({ user: reviewerUser });
    await readAllHandler(raReq, raRes);
    assert.equal(getRAStatus(), 200);
  });

  test('Bitácora de Auditoría: consulta con filtros (RF-11)', async () => {
    const auditHandler = auditRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: aReq, res: aRes, getData: getAData } = mockReqRes({
      user: adminUser,
      query: { limit: 20 }
    });
    await auditHandler(aReq, aRes);
    assert.ok(getAData().logs.length > 0);
  });

  test('Permisos por carpeta: asignar y revocar (RF-12)', async () => {
    const addPermHandler = permissionsRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.post)?.route?.stack.slice(-1)[0]?.handle;
    const { req: pReq, res: pRes, getStatus: getPStatus, getData: getPData } = mockReqRes({
      method: 'POST',
      body: { folder_id: testFolderId, user_id: editorUser.id, access_level: 'write' },
      user: adminUser
    });
    await addPermHandler(pReq, pRes);
    assert.equal(getPStatus(), 201);
    const permId = getPData().permissionId;

    const delPermHandler = permissionsRouter.stack.find(s => s.route?.path === '/:id' && s.route?.methods?.delete)?.route?.stack.slice(-1)[0]?.handle;
    const { req: dpReq, res: dpRes, getStatus: getDPStatus } = mockReqRes({
      method: 'DELETE',
      params: { id: permId },
      user: adminUser
    });
    await delPermHandler(dpReq, dpRes);
    assert.equal(getDPStatus(), 200);
  });

  test('Respaldos: listar historial de respaldos (RF-21)', async () => {
    const listBackupsHandler = backupsRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    const { req: bReq, res: bRes, getData: getBData } = mockReqRes({ user: adminUser });
    await listBackupsHandler(bReq, bRes);
    assert.ok(Array.isArray(getBData().backups));
  });
});
