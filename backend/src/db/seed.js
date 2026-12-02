import bcrypt from 'bcryptjs';
import { initDatabase, closeDatabase, db } from './database.js';
import { VersionService } from '../services/versionService.js';

await initDatabase();

try {
  const existing = await db.queryOne('SELECT id FROM users LIMIT 1');
  if (existing) {
    console.log('Seed skipped: database already contains users.');
  } else {
    if (!process.env.SEED_PASSWORD || process.env.SEED_PASSWORD.length < 12) {
      throw new Error('Set SEED_PASSWORD to a unique password with at least 12 characters before creating sample users.');
    }

    const passwordHash = await bcrypt.hash(process.env.SEED_PASSWORD, 12);
    const users = {};
    for (const [username, role, fullName] of [
      ['admin', 'admin', 'Administrador de la plataforma'],
      ['editor', 'editor', 'Editor de documentos'],
      ['revisor', 'reviewer', 'Revisor de documentos'],
      ['lector', 'reader', 'Lector de documentos']
    ]) {
      const inserted = await db.execute(`
        INSERT INTO users (username, email, password_hash, full_name, role)
        VALUES (?, ?, ?, ?, ?)
      `, [username, `${username}@empresa.com`, passwordHash, fullName, role]);
      users[username] = inserted.lastInsertRowid;
    }

    const folderInsert = await db.execute(
      'INSERT INTO folders (name, owner_id) VALUES (?, ?)',
      ['Documentos de ejemplo', users.editor]
    );
    const editor = { id: users.editor, full_name: 'Editor de documentos', role: 'editor' };
    await VersionService.createNewFile({
      name: 'Bienvenida.txt',
      folderId: folderInsert.lastInsertRowid,
      buffer: Buffer.from('Bienvenido a la plataforma de gestión documental.', 'utf8'),
      user: editor,
      comment: 'Documento de ejemplo inicial'
    });

    console.log('Seed completed. Created initial users: admin, editor, revisor, lector (password from SEED_PASSWORD).');
  }
} finally {
  await closeDatabase().catch(() => {});
}
