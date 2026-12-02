import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { config } from '../src/config/index.js';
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

test('el usuario runtime no puede modificar, truncar ni cambiar el esquema de la bitácora', async () => {
  const runtime = await db.queryOne(`
    SELECT current_user AS role_name, runtime_role.rolsuper, runtime_role.rolcreatedb,
      runtime_role.rolcreaterole, runtime_role.rolinherit, runtime_role.rolbypassrls,
      owner_role.rolname AS table_owner,
      EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.member = runtime_role.oid) AS has_role_memberships,
      (SELECT COUNT(*) FROM pg_class relation
       JOIN pg_namespace nspace ON nspace.oid = relation.relnamespace
       WHERE nspace.nspname = 'public' AND relation.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
         AND relation.relowner = runtime_role.oid) AS owned_relation_count,
      has_table_privilege(current_user, 'public.audit_logs', 'SELECT') AS can_read_audit,
      has_table_privilege(current_user, 'public.audit_logs', 'INSERT') AS can_insert_audit,
      has_table_privilege(current_user, 'public.audit_logs', 'UPDATE') AS can_update_audit,
      has_table_privilege(current_user, 'public.audit_logs', 'DELETE') AS can_delete_audit,
      has_table_privilege(current_user, 'public.audit_logs', 'TRUNCATE') AS can_truncate,
      has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_objects,
      has_table_privilege(current_user, 'public.schema_migrations', 'SELECT') AS can_read_migrations,
      has_table_privilege(current_user, 'public.schema_migrations', 'UPDATE') AS can_update_migrations
    FROM pg_roles runtime_role
    JOIN pg_class relation ON relation.relname = 'audit_logs'
    JOIN pg_namespace nspace ON nspace.oid = relation.relnamespace AND nspace.nspname = 'public'
    JOIN pg_roles owner_role ON owner_role.oid = relation.relowner
    WHERE runtime_role.rolname = current_user
  `);
  assert.equal(runtime.role_name, config.databaseUser);
  assert.equal(runtime.rolsuper, false);
  assert.equal(runtime.rolcreatedb, false);
  assert.equal(runtime.rolcreaterole, false);
  assert.equal(runtime.rolinherit, false);
  assert.equal(runtime.rolbypassrls, false);
  assert.equal(runtime.has_role_memberships, false);
  assert.equal(Number(runtime.owned_relation_count), 0);
  assert.equal(runtime.table_owner, config.migrationDatabaseUser);
  assert.equal(runtime.can_read_audit, true);
  assert.equal(runtime.can_insert_audit, true);
  assert.equal(runtime.can_update_audit, false);
  assert.equal(runtime.can_delete_audit, false);
  assert.equal(runtime.can_truncate, false);
  assert.equal(runtime.can_create_objects, false);
  assert.equal(runtime.can_read_migrations, true);
  assert.equal(runtime.can_update_migrations, false);

  await assert.rejects(
    db.execute('UPDATE audit_logs SET action = ? WHERE id = ?', ['ALTERED', auditId]),
    error => error.code === '42501'
  );
  await assert.rejects(
    db.execute('DELETE FROM audit_logs WHERE id = ?', [auditId]),
    error => error.code === '42501'
  );
  await assert.rejects(
    db.execute('TRUNCATE TABLE audit_logs'),
    error => error.code === '42501'
  );
  await assert.rejects(
    db.execute('ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_append_only'),
    error => error.code === '42501'
  );
  await assert.rejects(
    db.execute('CREATE TABLE runtime_cannot_create_tables (id INTEGER)'),
    error => error.code === '42501'
  );
  await assert.rejects(
    db.execute('UPDATE schema_migrations SET name = name'),
    error => error.code === '42501'
  );
  const row = await db.queryOne('SELECT action FROM audit_logs WHERE id = ?', [auditId]);
  assert.equal(row.action, 'TEST_APPEND_ONLY');
});

test('el trigger mantiene la protección UPDATE/DELETE para el propietario de migraciones', async () => {
  const migrationClient = new Client(config.migrationDatabase);
  await migrationClient.connect();
  try {
    const role = await migrationClient.query(`
      SELECT current_user AS role_name, pg_role.rolsuper, pg_role.rolcreatedb, pg_role.rolcreaterole,
        has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_objects
      FROM pg_roles pg_role
      WHERE pg_role.rolname = current_user
    `);
    assert.equal(role.rows[0].role_name, config.migrationDatabaseUser);
    assert.equal(role.rows[0].rolsuper, false);
    assert.equal(role.rows[0].rolcreatedb, false);
    assert.equal(role.rows[0].rolcreaterole, false);
    assert.equal(role.rows[0].can_create_objects, true);
    await assert.rejects(
      migrationClient.query('UPDATE audit_logs SET action = $1 WHERE id = $2', ['ALTERED', auditId]),
      error => error.code === '55000'
    );
    await assert.rejects(
      migrationClient.query('DELETE FROM audit_logs WHERE id = $1', [auditId]),
      error => error.code === '55000'
    );
  } finally {
    await migrationClient.end();
  }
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
