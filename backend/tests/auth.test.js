import test, { after, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { db, closeDatabase } from '../src/db/database.js';
import { mockReqRes } from './helpers/mockHttp.js';
import { initializeTestDatabase } from './helpers/testDatabase.js';
import authRouter from '../src/routes/auth.routes.js';
import { authenticate } from '../src/middleware/auth.js';

describe('1. Autenticación y Control de Acceso (RF-01, RF-02)', () => {
  before(async () => initializeTestDatabase());
  after(async () => closeDatabase());

  test('Permite login exitoso con credenciales correctas', async () => {
    const { req, res, getStatus, getData } = mockReqRes({
      method: 'POST',
      url: '/login',
      body: { username: 'admin', password: 'Password123!' }
    });

    // Execute route handler directly
    const loginHandler = authRouter.stack.find(s => s.route?.path === '/login')?.route?.stack[0]?.handle;
    assert.ok(loginHandler, 'Login handler should exist');

    await loginHandler(req, res);

    assert.equal(getStatus(), 200);
    const data = getData();
    assert.ok(data.token);
    assert.equal(data.user.username, 'admin');
    assert.equal(data.user.role, 'admin');
  });

  test('Rechaza login con contraseña incorrecta y registra en bitácora', async () => {
    const { req, res, getStatus, getData } = mockReqRes({
      method: 'POST',
      url: '/login',
      body: { username: 'admin', password: 'PasswordIncorrecta' }
    });

    const loginHandler = authRouter.stack.find(s => s.route?.path === '/login')?.route?.stack[0]?.handle;
    await loginHandler(req, res);

    assert.equal(getStatus(), 401);
    assert.equal(getData().error, 'Credenciales inválidas');

    // Verify audit log has AUTH_FAILED
    const audit = await db.queryOne("SELECT * FROM audit_logs WHERE action = 'AUTH_FAILED' ORDER BY id DESC");
    assert.ok(audit);
  });

  test('Protege endpoints que requieren autenticación', async () => {
    const { req, res, getStatus, getData } = mockReqRes({
      headers: {} // No authorization header
    });

    let nextCalled = false;
    await authenticate(req, res, () => { nextCalled = true; });

    assert.equal(nextCalled, false);
    assert.equal(getStatus(), 401);
    assert.equal(getData().error.code, 'AUTH_REQUIRED');
  });
});
