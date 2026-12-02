import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { db, closeDatabase } from '../src/db/database.js';
import { logAudit } from '../src/middleware/audit.js';
import { initializeTestDatabase } from './helpers/testDatabase.js';
import { mockReqRes } from './helpers/mockHttp.js';

let auditId;

before(async () => {
  await initializeTestDatabase();
  const result = await db.execute(`
    INSERT INTO audit_logs (user_name, action, object_type, object_id, detail)
    VALUES ('Prueba', 'TEST_APPEND_ONLY', 'test', 'append-only', '{"source":"automated-test"}')
  `);
  auditId = result.lastInsertRowid;
});

after(async () => closeDatabase());

test('la bitácora impide modificaciones y eliminaciones en PostgreSQL', async () => {
  await assert.rejects(
    db.execute('UPDATE audit_logs SET action = ? WHERE id = ?', ['ALTERED', auditId]),
    error => error.code === '55000'
  );
  await assert.rejects(
    db.execute('DELETE FROM audit_logs WHERE id = ?', [auditId]),
    error => error.code === '55000'
  );
  const row = await db.queryOne('SELECT action FROM audit_logs WHERE id = ?', [auditId]);
  assert.equal(row.action, 'TEST_APPEND_ONLY');
});

test('la bitácora no confía en una IP enviada por el cliente en X-Forwarded-For', async () => {
  const { req } = mockReqRes({
    headers: { 'x-forwarded-for': '203.0.113.45' }
  });
  await logAudit({ action: 'TEST_AUDIT_IP', objectType: 'test', req });

  const row = await db.queryOne(
    "SELECT ip_address FROM audit_logs WHERE action = 'TEST_AUDIT_IP' ORDER BY id DESC LIMIT 1"
  );
  assert.equal(row.ip_address, '127.0.0.1');
});
