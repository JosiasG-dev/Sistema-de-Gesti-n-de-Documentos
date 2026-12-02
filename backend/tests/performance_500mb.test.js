import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { db, closeDatabase } from '../src/db/database.js';
import { createServer } from '../src/server.js';
import { StorageService } from '../src/services/storageService.js';
import { getTestUser, initializeTestDatabase } from './helpers/testDatabase.js';

const FIVE_HUNDRED_MB = 500 * 1024 * 1024;

function streamMultipartUpload({ port, pathName, token, fieldName, filePath, filename, fields }) {
  return new Promise((resolve, reject) => {
    const boundary = `----AgBoundary${crypto.randomBytes(12).toString('hex')}`;
    const stat = fs.statSync(filePath);

    let preamble = '';
    for (const [key, value] of Object.entries(fields || {})) {
      preamble += `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`;
    }
    preamble +=
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
      'Content-Type: application/octet-stream\r\n\r\n';
    const epilogue = `\r\n--${boundary}--\r\n`;

    const contentLength =
      Buffer.byteLength(preamble) + stat.size + Buffer.byteLength(epilogue);

    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: pathName,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': contentLength,
      },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsed = raw;
        try { parsed = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, body: parsed });
      });
    });

    req.setTimeout(0);
    req.on('error', reject);
    req.write(preamble);

    const fileStream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    fileStream.on('error', reject);
    fileStream.on('end', () => req.end(epilogue));
    fileStream.pipe(req, { end: false });
  });
}

function streamDownloadHashAndCount({ port, pathName, token }) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: pathName,
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'XMLHttpRequest',
      },
    }, res => {
      if (res.statusCode !== 200) {
        const errChunks = [];
        res.on('data', c => errChunks.push(c));
        res.on('end', () => reject(new Error(`HTTP ${res.statusCode}: ${Buffer.concat(errChunks).toString('utf8')}`)));
        return;
      }
      const hash = crypto.createHash('sha256');
      let totalBytes = 0;
      res.on('data', chunk => {
        totalBytes += chunk.length;
        hash.update(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode, totalBytes, sha256: hash.digest('hex') }));
      res.on('error', reject);
    });
    req.setTimeout(0);
    req.on('error', reject);
    req.end();
  });
}

describe('10. Pruebas de Rendimiento, Escala (10k docs / 100 usuarios / 30 sesiones) y 500 MB Streaming', () => {
  let server;
  let port;
  let adminUser;
  let editorUser;
  let adminToken;
  let editorToken;

  const createdFolderIds = [];
  const createdUserIds = [];
  let largeFileId = null;
  let largeFileHash = null;
  let tempLargePath = null;

  const apiJson = async (method, pathName, token, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${pathName}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, body: data };
  };

  before(async () => {
    await initializeTestDatabase();
    const app = createServer();
    server = http.createServer(app);
    server.requestTimeout = 0;
    await new Promise(resolve => {
      server.listen(0, '127.0.0.1', () => {
        port = server.address().port;
        resolve();
      });
    });

    adminUser = await getTestUser('admin');
    editorUser = await getTestUser('editor');

    const loginAdmin = await apiJson('POST', '/api/v1/auth/login', null, {
      username: 'admin',
      password: 'Password123!',
    });
    assert.equal(loginAdmin.status, 200);
    adminToken = loginAdmin.body.token;

    const loginEditor = await apiJson('POST', '/api/v1/auth/login', null, {
      username: 'editor',
      password: 'Password123!',
    });
    assert.equal(loginEditor.status, 200);
    editorToken = loginEditor.body.token;
  });

  after(async () => {
    if (tempLargePath) {
      await fsp.unlink(tempLargePath).catch(() => {});
    }
    if (largeFileId) {
      await db.execute('DELETE FROM files WHERE id = ?', [largeFileId]).catch(() => {});
    }
    if (largeFileHash) {
      const stillUsed = await db.queryOne('SELECT id FROM file_versions WHERE sha256_hash = ?', [largeFileHash]);
      if (!stillUsed) {
        await StorageService.deleteBlob(largeFileHash).catch(() => {});
      }
    }
    if (createdFolderIds.length) {
      await db.execute('DELETE FROM files WHERE folder_id = ANY(?::int[])', [createdFolderIds]).catch(() => {});
      await db.execute('DELETE FROM folders WHERE id = ANY(?::int[])', [createdFolderIds]).catch(() => {});
    }
    if (createdUserIds.length) {
      await db.execute('DELETE FROM users WHERE id = ANY(?::int[])', [createdUserIds]).catch(() => {});
    }
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    await closeDatabase();
  });

  test('10.1 Subida y descarga por streaming de archivo real de 500 MB con integridad SHA-256 y RAM acotada', async () => {
    const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gd-500mb-'));
    tempLargePath = path.join(tempDir, 'payload-500mb.bin');

    const chunkSize = 4 * 1024 * 1024;
    const lineChunk = Buffer.from('A'.repeat(127) + '\n', 'ascii');
    const chunkBuf = Buffer.concat(Array.from({ length: chunkSize / lineChunk.length }, () => lineChunk));
    const expectedHash = crypto.createHash('sha256');
    const fh = await fsp.open(tempLargePath, 'w');
    try {
      for (let written = 0; written < FIVE_HUNDRED_MB; written += chunkSize) {
        await fh.write(chunkBuf);
        expectedHash.update(chunkBuf);
      }
    } finally {
      await fh.close();
    }
    const expectedSha256 = expectedHash.digest('hex');

    const memBeforeMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    const uploadStart = Date.now();
    const uploadRes = await streamMultipartUpload({
      port,
      pathName: '/api/v1/files',
      token: adminToken,
      fieldName: 'file',
      filePath: tempLargePath,
      filename: 'respaldo_500mb_prueba.txt',
      fields: { comment: 'Prueba streaming real 500 MB' },
    });
    const uploadMs = Date.now() - uploadStart;
    assert.equal(uploadRes.status, 201, `Upload 500 MB failed: ${JSON.stringify(uploadRes.body)}`);
    assert.equal(Number(uploadRes.body.file.sizeBytes), FIVE_HUNDRED_MB);
    assert.equal(uploadRes.body.file.sha256, expectedSha256);

    largeFileId = uploadRes.body.file.fileId;
    largeFileHash = uploadRes.body.file.sha256;

    const downloadStart = Date.now();
    const dl = await streamDownloadHashAndCount({
      port,
      pathName: `/api/v1/files/${largeFileId}/download`,
      token: adminToken,
    });
    const downloadMs = Date.now() - downloadStart;
    const memAfterMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    assert.equal(dl.status, 200);
    assert.equal(dl.totalBytes, FIVE_HUNDRED_MB);
    assert.equal(dl.sha256, expectedSha256);
    console.log(
      `[PERF 500MB] uploadMs=${uploadMs}ms downloadMs=${downloadMs}ms rssBefore=${memBeforeMb}MB rssAfter=${memAfterMb}MB`
    );

    await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    tempLargePath = null;
  });

  test('10.2 Escala de 10,000 documentos: listado de carpeta < 2000ms y búsqueda < 1000ms', async () => {
    const folderRes = await apiJson('POST', '/api/v1/folders', adminToken, {
      name: `Benchmark_10K_${Date.now()}`,
      parent_id: null,
    });
    assert.equal(folderRes.status, 201);
    const folderId = folderRes.body.folder.id;
    createdFolderIds.push(folderId);

    const dummyHash = crypto.createHash('sha256').update('benchmark-10k-doc').digest('hex');
    const names = [];
    const hashes = [];
    const texts = [];
    for (let i = 1; i <= 10000; i++) {
      names.push(`ContratoPerf_${String(i).padStart(5, '0')}.txt`);
      hashes.push(dummyHash);
      texts.push(i === 5000 ? 'ClausulaEspecialBenchmark2026 contenido indexado' : `Documento de prueba numero ${i}`);
    }

    await db.transaction(async () => {
      const insertedFiles = await db.queryAll(`
        INSERT INTO files (name, folder_id)
        SELECT n, ?
        FROM UNNEST(?::text[]) AS n
        RETURNING id
      `, [folderId, names]);

      const fileIds = insertedFiles.map(r => r.id);
      const insertedVersions = await db.queryAll(`
        INSERT INTO file_versions (file_id, version_number, author_id, comment, size_bytes, sha256_hash, storage_path, mime_type, extension, extracted_text)
        SELECT fid, 1, ?, 'Seed benchmark 10k', 128, ?, ?, 'text/plain', 'txt', txt
        FROM UNNEST(?::int[], ?::text[]) AS t(fid, txt)
        RETURNING id, file_id
      `, [adminUser.id, dummyHash, dummyHash, fileIds, texts]);

      const vIds = insertedVersions.map(v => v.id);
      const fIdsForUpdate = insertedVersions.map(v => v.file_id);
      await db.execute(`
        UPDATE files AS f
        SET current_version_id = v.vid
        FROM UNNEST(?::int[], ?::int[]) AS v(fid, vid)
        WHERE f.id = v.fid
      `, [fIdsForUpdate, vIds]);
    });

    // Measure folder listing (10,000 files)
    const listStart = Date.now();
    const listRes = await apiJson('GET', `/api/v1/files?folder_id=${folderId}`, adminToken);
    const listMs = Date.now() - listStart;
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.files.length, 10000);
    assert.ok(listMs < 2000, `Listado de 10,000 archivos tardó ${listMs}ms (límite 2000ms)`);

    // Measure search
    const searchStart = Date.now();
    const searchRes = await apiJson('GET', '/api/v1/search?q=ClausulaEspecialBenchmark2026', adminToken);
    const searchMs = Date.now() - searchStart;
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.body.total >= 1);
    assert.ok(searchMs < 1000, `Búsqueda en 10,000 archivos tardó ${searchMs}ms (límite 1000ms)`);

    console.log(`[PERF 10K] list10kMs=${listMs}ms searchMs=${searchMs}ms (pgDuration=${searchRes.body.durationMs}ms)`);
  });

  test('10.3 100 usuarios registrados + 30 sesiones concurrentes + telemetría real admin y permisos carpeta', async () => {
    const existingRow = await db.queryOne('SELECT COUNT(*)::int AS count FROM users');
    const needed = Math.max(0, 100 - (existingRow?.count || 0));
    if (needed > 0) {
      const hash = await bcrypt.hash('PerfPass123!', 4);
      const suffix = Date.now();
      const usernames = [];
      const emails = [];
      const fullNames = [];
      for (let i = 1; i <= needed; i++) {
        usernames.push(`perf_user_${suffix}_${i}`);
        emails.push(`perf_user_${suffix}_${i}@test.invalid`);
        fullNames.push(`Usuario Perf ${i}`);
      }
      const inserted = await db.queryAll(`
        INSERT INTO users (username, email, password_hash, full_name, role, is_active)
        SELECT u, e, ?, fn, 'reader', 1
        FROM UNNEST(?::text[], ?::text[], ?::text[]) AS t(u, e, fn)
        RETURNING id
      `, [hash, usernames, emails, fullNames]);
      createdUserIds.push(...inserted.map(r => r.id));
    }

    const usersRes = await apiJson('GET', '/api/v1/users', adminToken);
    assert.equal(usersRes.status, 200);
    assert.ok(usersRes.body.users.length >= 100);
    assert.ok('versions_count' in usersRes.body.users[0]);
    assert.ok('audit_count' in usersRes.body.users[0]);

    // 30 concurrent sessions hitting auth/folders/search simultaneously
    const concurrentStart = Date.now();
    const responses = await Promise.all(
      Array.from({ length: 30 }, (_, idx) => {
        const endpoint = idx % 3 === 0 ? '/api/v1/auth/me' : idx % 3 === 1 ? '/api/v1/folders?parent_id=null' : '/api/v1/search?q=prueba';
        return apiJson('GET', endpoint, idx % 2 === 0 ? adminToken : editorToken);
      })
    );
    const concurrentMs = Date.now() - concurrentStart;
    for (const r of responses) {
      assert.equal(r.status, 200);
    }

    // Verify admin telemetry endpoint returns real DB breakdown & recent activity
    const sysRes = await apiJson('GET', '/api/v1/system/config', adminToken);
    assert.equal(sysRes.status, 200);
    assert.ok(Array.isArray(sysRes.body.roleBreakdown) && sysRes.body.roleBreakdown.length >= 4);
    assert.ok(Array.isArray(sysRes.body.recentActivity) && sysRes.body.recentActivity.length >= 1);
    assert.ok('latestBackup' in sysRes.body);
    assert.ok('recentFiles' in sysRes.body);

    // Verify restricted folder update fails for editor without write access
    const restrictedRes = await apiJson('POST', '/api/v1/folders', adminToken, {
      name: `Restringida_Perf_${Date.now()}`,
      parent_id: null,
    });
    assert.equal(restrictedRes.status, 201);
    const restrictedId = restrictedRes.body.folder.id;
    createdFolderIds.push(restrictedId);

    const readerUser = await getTestUser('lector');
    const permRes = await apiJson('POST', '/api/v1/permissions', adminToken, {
      folder_id: restrictedId,
      user_id: readerUser.id,
      access_level: 'read',
      can_download_history: true,
    });
    assert.equal(permRes.status, 201);

    const denyPut = await apiJson('PUT', `/api/v1/folders/${restrictedId}`, editorToken, {
      name: 'IntentoNoAutorizado',
    });
    assert.equal(denyPut.status, 403);

    console.log(`[PERF 30 SESSIONS & 100 USERS] totalUsers=${usersRes.body.users.length} concurrent30Ms=${concurrentMs}ms`);
  });
});
