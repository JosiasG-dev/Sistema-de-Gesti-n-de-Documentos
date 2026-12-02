import express from 'express';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';
import { PermissionService } from '../services/permissionService.js';

const router = express.Router();
router.use(authenticate);

async function getWritableFile(req, res, fileId) {
  const file = await db.queryOne('SELECT id, name, folder_id FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) {
    res.status(404).json({ error: 'Archivo no encontrado.' });
    return null;
  }
  if (!(await PermissionService.canAccess(req.user, file.folder_id, 'write'))) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'file_tags', objectId: fileId, detail: { requiredLevel: 'write' }, req
    });
    res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'Necesita permiso de edición para cambiar las etiquetas de este archivo.' } });
    return null;
  }
  return file;
}

router.get('/', async (_req, res) => {
  const tags = await db.queryAll(`
    SELECT t.id, t.name, t.color, COUNT(ft.file_id)::int AS file_count
    FROM tags t LEFT JOIN file_tags ft ON ft.tag_id = t.id
    GROUP BY t.id ORDER BY LOWER(t.name)
  `);
  res.json({ tags });
});

router.post('/', requireRole('admin', 'editor'), async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const color = typeof req.body.color === 'string' ? req.body.color : '#3b82f6';
  if (!name || name.length > 50 || !/^#[0-9a-f]{6}$/i.test(color)) {
    return res.status(400).json({ error: 'Indique un nombre de hasta 50 caracteres y un color hexadecimal válido.' });
  }
  const duplicate = await db.queryOne('SELECT id FROM tags WHERE LOWER(name) = LOWER(?)', [name]);
  if (duplicate) return res.status(409).json({ error: 'Ya existe una etiqueta con ese nombre.' });
  const inserted = await db.execute('INSERT INTO tags (name, color) VALUES (?, ?)', [name, color]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'TAG_CREATE',
    objectType: 'tag', objectId: inserted.lastInsertRowid, detail: { name, color }, req
  });
  res.status(201).json({ tag: { id: inserted.lastInsertRowid, name, color } });
});

router.put('/:id', requireRole('admin', 'editor'), async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const color = typeof req.body.color === 'string' ? req.body.color : undefined;
  if (!name || name.length > 50 || (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color))) {
    return res.status(400).json({ error: 'Indique un nombre válido y, opcionalmente, un color hexadecimal.' });
  }
  const current = await db.queryOne('SELECT * FROM tags WHERE id = ?', [id]);
  if (!current) return res.status(404).json({ error: 'Etiqueta no encontrada.' });
  const duplicate = await db.queryOne('SELECT id FROM tags WHERE LOWER(name) = LOWER(?) AND id <> ?', [name, id]);
  if (duplicate) return res.status(409).json({ error: 'Ya existe una etiqueta con ese nombre.' });
  await db.execute('UPDATE tags SET name = ?, color = ? WHERE id = ?', [name, color || current.color, id]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'TAG_UPDATE',
    objectType: 'tag', objectId: id,
    detail: { previousName: current.name, name, previousColor: current.color, color: color || current.color }, req
  });
  res.json({ tag: { id, name, color: color || current.color } });
});

router.delete('/:id', requireRole('admin', 'editor'), async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const tag = await db.queryOne('SELECT * FROM tags WHERE id = ?', [id]);
  if (!tag) return res.status(404).json({ error: 'Etiqueta no encontrada.' });
  await db.execute('DELETE FROM tags WHERE id = ?', [id]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'TAG_DELETE',
    objectType: 'tag', objectId: id, detail: { name: tag.name }, req
  });
  res.json({ message: 'Etiqueta eliminada.' });
});

router.post('/files/:fileId/:tagId', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = Number.parseInt(req.params.fileId, 10);
  const tagId = Number.parseInt(req.params.tagId, 10);
  const file = await getWritableFile(req, res, fileId);
  if (!file) return;
  const tag = await db.queryOne('SELECT id, name FROM tags WHERE id = ?', [tagId]);
  if (!tag) return res.status(404).json({ error: 'Etiqueta no encontrada.' });
  await db.execute('INSERT INTO file_tags (file_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING', [fileId, tagId]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'FILE_TAG_ADD',
    objectType: 'file', objectId: fileId, detail: { fileName: file.name, tagId, tagName: tag.name }, req
  });
  res.json({ message: 'Etiqueta agregada al archivo.' });
});

router.delete('/files/:fileId/:tagId', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = Number.parseInt(req.params.fileId, 10);
  const tagId = Number.parseInt(req.params.tagId, 10);
  const file = await getWritableFile(req, res, fileId);
  if (!file) return;
  const tag = await db.queryOne('SELECT name FROM tags WHERE id = ?', [tagId]);
  if (!tag) return res.status(404).json({ error: 'Etiqueta no encontrada.' });
  await db.execute('DELETE FROM file_tags WHERE file_id = ? AND tag_id = ?', [fileId, tagId]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'FILE_TAG_REMOVE',
    objectType: 'file', objectId: fileId, detail: { fileName: file.name, tagId, tagName: tag.name }, req
  });
  res.json({ message: 'Etiqueta quitada del archivo.' });
});

export default router;
