import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { db, closeDatabase } from '../src/db/database.js';
import { config } from '../src/config/index.js';
import { UploadTransactionService } from '../src/services/uploadTransactionService.js';
import { StorageService } from '../src/services/storageService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

describe('Subida por streaming y atomicidad disco/BD', () => {
  let editor;
  const createdFileIds = [];
  const createdHashes = new Set();

  before(async () => {
    await initializeTestDatabase();
    editor = await getTestUser('editor');
    await fsp.mkdir(config.storageTempDir, { recursive: true });
  });

  after(async () => {
    if (createdFileIds.length) {
      await db.execute('DELETE FROM files WHERE id = ANY(?)', [createdFileIds]);
    }
    for (const hash of createdHashes) await StorageService.removeIfUnreferenced(hash);
    await closeDatabase();
  });

  test('procesa un archivo temporal mediante streams y crea su versión', async () => {
    const sourcePath = path.join(config.storageTempDir, `${crypto.randomUUID()}.upload`);
    const chunk = Buffer.from('Contenido de prueba por streaming.\n', 'utf8');
    const chunks = (function* generateChunks() {
      for (let index = 0; index < 16384; index += 1) yield chunk;
    })();
    await pipeline(Readable.from(chunks), fs.createWriteStream(sourcePath, { flags: 'wx' }));

    const name = `stream-${Date.now()}.txt`;
    const result = await UploadTransactionService.createNewFile({
      name, sourcePath, user: editor, comment: 'Archivo enviado por flujo'
    });
    createdFileIds.push(result.fileId);
    createdHashes.add(result.sha256);
    assert.equal(result.versionNumber, 1);
    assert.equal(await StorageService.verifyIntegrity(result.sha256, result.sha256), true);
    assert.equal(fs.existsSync(sourcePath), false);
  });

  test('rechaza una extensión que no corresponde a la firma real del archivo', async () => {
    const sourcePath = path.join(config.storageTempDir, `${crypto.randomUUID()}.upload`);
    await fsp.writeFile(sourcePath, Buffer.from('%PDF-1.7\ncontenido de prueba', 'utf8'), { flag: 'wx' });
    const name = `falso-${Date.now()}.png`;

    await assert.rejects(
      UploadTransactionService.createNewFile({
        name, sourcePath, user: editor, comment: 'Debe rechazarse el tipo falso'
      }),
      error => error.statusCode === 415
    );
    assert.equal(fs.existsSync(sourcePath), false);
    assert.equal(await db.queryOne('SELECT id FROM files WHERE name = ?', [name]), null);
  });

  test('revierte filas y elimina el binario si falla una clave foránea en la transacción', async () => {
    const sourcePath = path.join(config.storageTempDir, `${crypto.randomUUID()}.upload`);
    const content = Buffer.from(`rollback-${crypto.randomUUID()}`, 'utf8');
    await fsp.writeFile(sourcePath, content, { flag: 'wx' });
    const sha256 = crypto.createHash('sha256').update(content).digest('hex');
    const name = `rollback-${Date.now()}.txt`;

    await assert.rejects(
      UploadTransactionService.createNewFile({
        name,
        sourcePath,
        user: { id: -987654321, full_name: 'Usuario inexistente', role: 'editor' },
        comment: 'Debe revertirse por autor inexistente'
      }),
      error => error.code === '23503'
    );

    assert.equal(fs.existsSync(sourcePath), false);
    assert.equal(await db.queryOne('SELECT id FROM files WHERE name = ?', [name]), null);
    assert.equal(fs.existsSync(StorageService.getFilePath(sha256)), false);
  });
});
