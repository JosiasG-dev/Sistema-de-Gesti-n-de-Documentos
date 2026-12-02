import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { swaggerDocument } from '../src/swagger/swagger.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routeMounts = {
  'auth.routes.js': '/auth',
  'users.routes.js': '/users',
  'folders.routes.js': '/folders',
  'files.routes.js': '/files',
  'search.routes.js': '/search',
  'trash.routes.js': '/trash',
  'permissions.routes.js': '/permissions',
  'audit.routes.js': '/audit',
  'backups.routes.js': '/backups',
  'notifications.routes.js': '/notifications',
  'share.routes.js': '/shared',
  'tags.routes.js': '/tags',
  'system.routes.js': '/system'
};

test('OpenAPI incluye todos los métodos y rutas Express montados bajo /api/v1', async () => {
  const documented = swaggerDocument.paths;
  for (const [filename, mountPath] of Object.entries(routeMounts)) {
    const source = await fs.readFile(path.join(backendDir, 'src', 'routes', filename), 'utf8');
    const routes = /router\.(get|post|put|patch|delete)\(\s*(['"])(.*?)\2/g;
    for (const [, method, , localPath] of source.matchAll(routes)) {
      const suffix = localPath === '/' ? '' : localPath;
      const openApiPath = `${mountPath}${suffix}`.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, '{$1}');
      assert.ok(documented[openApiPath]?.[method], `Missing OpenAPI operation ${method.toUpperCase()} ${openApiPath}`);
    }
  }

  assert.ok(documented['/health']?.get);
  assert.ok(documented['/swagger.json']?.get);
});

test('OpenAPI document declares bearerAuth and standard success/error responses', () => {
  assert.ok(swaggerDocument.components.securitySchemes.bearerAuth);
  for (const [route, methods] of Object.entries(swaggerDocument.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      assert.ok(operation.responses['200'] || operation.responses['201'], `${method.toUpperCase()} ${route} needs a success response`);
      for (const status of ['400', '401', '403', '404', '409', '500']) {
        assert.ok(operation.responses[status], `${method.toUpperCase()} ${route} is missing ${status}`);
      }
    }
  }
});
