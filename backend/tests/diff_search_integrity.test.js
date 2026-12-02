import test, { after, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { db, closeDatabase } from '../src/db/database.js';
import { VersionService } from '../src/services/versionService.js';
import { DiffService } from '../src/services/diffService.js';
import { StorageService } from '../src/services/storageService.js';
import { mockReqRes } from './helpers/mockHttp.js';
import searchRouter from '../src/routes/search.routes.js';
import shareRouter from '../src/routes/share.routes.js';
import filesRouter from '../src/routes/files.routes.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

describe('7. Comparación, Búsqueda, Integridad SHA-256 y Enlaces (RF-13, RF-19, RF-20, Criterio 9)', () => {
  let editorUser;
  let diffFileId;
  let standaloneHash;

  before(async () => {
    await initializeTestDatabase();
    editorUser = await getTestUser('editor');

    // Create file for diff testing
    const textV1 = `Línea 1: Encabezado original
Línea 2: Parámetro alfa = 100
Línea 3: Pie de página común`;

    const created = await VersionService.createNewFile({
      name: 'Documento_Para_Diff_Test.txt',
      buffer: Buffer.from(textV1, 'utf8'),
      user: editorUser,
      comment: 'Versión 1 para prueba de diff'
    });
    diffFileId = created.fileId;

    const textV2 = `Línea 1: Encabezado modificado
Línea 2: Parámetro alfa = 250
Línea 2b: Nueva línea agregada
Línea 3: Pie de página común`;

    await VersionService.addNewVersion({
      fileId: diffFileId,
      buffer: Buffer.from(textV2, 'utf8'),
      user: editorUser,
      comment: 'Versión 2 para prueba de diff'
    });
  });

  after(async () => {
    if (diffFileId) {
      const versions = await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ?', [diffFileId]);
      await db.execute('DELETE FROM files WHERE id = ?', [diffFileId]);
      for (const version of versions) await StorageService.removeIfUnreferenced(version.sha256_hash.trim());
    }
    if (standaloneHash) await StorageService.removeIfUnreferenced(standaloneHash);
    await closeDatabase();
  });

  test('RF-13: Comparar dos versiones genera metadatos y diff línea por línea', async () => {
    const comparison = await DiffService.compareVersions(diffFileId, 1, 2);

    assert.ok(comparison.metadataDiff);
    assert.equal(comparison.isText, true);
    assert.ok(Array.isArray(comparison.contentDiff));
    assert.ok(comparison.contentDiff.some(line => line.type === 'added'));
    assert.ok(comparison.contentDiff.some(line => line.type === 'removed'));
    assert.ok(comparison.contentDiff.some(line => line.type === 'unchanged'));
  });

  test('RF-09 & RF-19: Búsqueda avanzada por nombre y contenido de texto', async () => {
    const searchHandler = searchRouter.stack.find(s => s.route?.path === '/' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    assert.ok(searchHandler, 'Search handler exists');

    // 1. Search by name
    const { req: nameReq, res: nameRes, getData: getNameData } = mockReqRes({
      method: 'GET',
      query: { q: 'Diff_Test' },
      user: editorUser
    });
    await searchHandler(nameReq, nameRes);
    const nameData = getNameData();
    assert.ok(nameData.results.some(r => r.name === 'Documento_Para_Diff_Test.txt'));
    assert.ok(nameData.durationMs < 1000, 'Búsqueda debe responder en menos de 1 segundo (Sec 8.4)');

    // 2. Search by content inside the document (RF-19)
    const { req: contentReq, res: contentRes, getData: getContentData } = mockReqRes({
      method: 'GET',
      query: { q: 'Parámetro' },
      user: editorUser
    });
    await searchHandler(contentReq, contentRes);
    const contentData = getContentData();
    assert.ok(contentData.results.some(r => r.name === 'Documento_Para_Diff_Test.txt'));
    assert.ok(contentData.results[0].contentSnippet.includes('Parámetro'));
  });

  test('Criterio 9: Integridad garantizada mediante hash SHA-256', async () => {
    const testBuffer = crypto.randomBytes(1024 * 1024); // 1 MB test sample
    const expectedHash = crypto.createHash('sha256').update(testBuffer).digest('hex');

    const storage = await StorageService.saveFile(testBuffer, 'archivo_integridad.bin');
    standaloneHash = storage.sha256;
    assert.equal(storage.sha256, expectedHash);

    const isIntact = await StorageService.verifyIntegrity(storage.storagePath, expectedHash);
    assert.equal(isIntact, true);
  });

  test('RF-20: Enlaces de consulta compartidos con expiración', async () => {
    const shareHandler = filesRouter.stack.find(s => s.route?.path === '/:id/share')?.route?.stack.slice(-1)[0]?.handle;
    assert.ok(shareHandler, 'Share handler exists');

    const { req: shareReq, res: shareRes, getData: getShareData } = mockReqRes({
      method: 'POST',
      params: { id: diffFileId },
      body: { hours: 1 },
      user: editorUser
    });
    await shareHandler(shareReq, shareRes);
    const shareData = getShareData();
    assert.ok(shareData.token);

    // Public consultation of shared token
    const publicGetHandler = shareRouter.stack.find(s => s.route?.path === '/:token' && s.route?.methods?.get)?.route?.stack.slice(-1)[0]?.handle;
    assert.ok(publicGetHandler, 'Public share get handler exists');

    const { req: pubReq, res: pubRes, getData: getPubData } = mockReqRes({
      method: 'GET',
      params: { token: shareData.token },
      user: editorUser
    });
    await publicGetHandler(pubReq, pubRes);
    const pubData = getPubData();
    assert.equal(pubData.fileName, 'Documento_Para_Diff_Test.txt');
    assert.equal(pubData.accessCount, 1);
  });
});
