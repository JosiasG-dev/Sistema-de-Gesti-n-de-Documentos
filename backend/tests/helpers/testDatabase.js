import bcrypt from 'bcryptjs';
import { config } from '../../src/config/index.js';
import { db, initDatabase } from '../../src/db/database.js';

function configuredDatabaseName() {
  if (config.database.connectionString) {
    return decodeURIComponent(new URL(config.database.connectionString).pathname.slice(1));
  }
  return config.database.database;
}

export async function initializeTestDatabase() {
  const databaseName = configuredDatabaseName();
  if (!/(?:_test|-test)$/i.test(databaseName)) {
    throw new Error(
      `Refusing to run integration tests against "${databaseName}". ` +
      'Use a dedicated PostgreSQL database whose name ends in _test.'
    );
  }

  await initDatabase();
  const passwordHash = await bcrypt.hash('Password123!', 10);
  const fixtures = [
    ['admin', 'admin', 'Administrador de pruebas'],
    ['editor', 'editor', 'Editor de pruebas'],
    ['reviewer', 'reviewer', 'Revisor de pruebas'],
    ['lector', 'reader', 'Lector de pruebas'],
    ['editor2', 'editor', 'Segundo editor de pruebas']
  ];

  for (const [username, role, fullName] of fixtures) {
    const existing = await db.queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [username]);
    if (existing) {
      await db.execute(`
        UPDATE users SET password_hash = ?, full_name = ?, role = ?, is_active = 1, updated_at = NOW()
        WHERE id = ?
      `, [passwordHash, fullName, role, existing.id]);
    } else {
      await db.execute(`
        INSERT INTO users (username, email, password_hash, full_name, role)
        VALUES (?, ?, ?, ?, ?)
      `, [username, `${username}@test.invalid`, passwordHash, fullName, role]);
    }
  }
}

export async function getTestUser(username) {
  const user = await db.queryOne('SELECT * FROM users WHERE LOWER(username) = LOWER(?)', [username]);
  if (!user) throw new Error(`Missing test fixture user "${username}".`);
  return user;
}
