import express from 'express';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';
import { PermissionService } from '../services/permissionService.js';

const router = express.Router();
router.use(authenticate);

async function getBreadcrumbs(folderId) {
  const crumbs = [];
  let currentId = folderId;
  while (currentId) {
    const folder = await db.queryOne('SELECT id, name, parent_id FROM folders WHERE id = ?', [currentId]);
    if (!folder) break;
    crumbs.unshift({ id: folder.id, name: folder.name });
    currentId = folder.parent_id;
  }
  return crumbs;
}

router.param('id', async (req, res, next, id) => {
  const folder = await db.queryOne('SELECT id FROM folders WHERE id = ?', [id]);
  if (!folder) return next();
  const level = req.method === 'GET' ? 'read' : 'write';
  if (!(await PermissionService.canAccess(req.user, id, level))) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'folder', objectId: id, detail: { requiredLevel: level }, req
    });
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: `No tiene permiso de ${level} en esta carpeta.` } });
  }
  return next();
});

router.get('/', async (req, res) => {
  const parentId = req.query.parent_id !== undefined
    ? (req.query.parent_id === 'null' ? null : Number.parseInt(req.query.parent_id, 10))
    : null;
  if (parentId !== null && !(await PermissionService.canAccess(req.user, parentId, 'read'))) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'folder', objectId: parentId, detail: { requiredLevel: 'read' }, req
    });
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'No tiene permiso para consultar esta carpeta.' } });
  }
  const folders = req.query.tree === 'true'
    ? await db.queryAll(`
        SELECT f.*, u.full_name AS owner_name,
          (SELECT COUNT(*) FROM files WHERE folder_id = f.id AND is_deleted = 0) AS files_count,
          (SELECT COUNT(*) FROM folders WHERE parent_id = f.id AND is_deleted = 0) AS subfolders_count
        FROM folders f LEFT JOIN users u ON u.id = f.owner_id
        WHERE f.is_deleted = 0 ORDER BY f.name
      `)
    : await db.queryAll(parentId === null
      ? `SELECT f.*, u.full_name AS owner_name,
           (SELECT COUNT(*)::int FROM files WHERE folder_id = f.id AND is_deleted = 0) AS files_count,
           (SELECT COUNT(*)::int FROM folders WHERE parent_id = f.id AND is_deleted = 0) AS subfolders_count
         FROM folders f
         LEFT JOIN users u ON u.id = f.owner_id
         WHERE f.parent_id IS NULL AND f.is_deleted = 0 ORDER BY f.name`
      : `SELECT f.*, u.full_name AS owner_name,
           (SELECT COUNT(*)::int FROM files WHERE folder_id = f.id AND is_deleted = 0) AS files_count,
           (SELECT COUNT(*)::int FROM folders WHERE parent_id = f.id AND is_deleted = 0) AS subfolders_count
         FROM folders f
         LEFT JOIN users u ON u.id = f.owner_id
         WHERE f.parent_id = ? AND f.is_deleted = 0 ORDER BY f.name`, parentId === null ? [] : [parentId]);

  const permitted = [];
  for (const folder of folders) {
    if (await PermissionService.canAccess(req.user, folder.id, 'read')) {
      const canWrite = ['admin', 'editor'].includes(req.user.role) &&
        await PermissionService.canAccess(req.user, folder.id, 'write');
      permitted.push({
        ...folder,
        can_write: canWrite,
        can_manage: req.user.role === 'admin' ||
          Number(folder.owner_id) === Number(req.user.id) ||
          await PermissionService.canAccess(req.user, folder.id, 'admin')
      });
    }
  }
  res.json({ folders: permitted });
});

router.get('/:id', async (req, res) => {
  const folder = await db.queryOne(`
    SELECT f.*, u.full_name AS owner_name FROM folders f
    LEFT JOIN users u ON u.id = f.owner_id WHERE f.id = ? AND f.is_deleted = 0
  `, [req.params.id]);
  if (!folder) return res.status(404).json({ error: 'Carpeta no encontrada.' });
  return res.json({ folder, breadcrumbs: await getBreadcrumbs(folder.id) });
});

router.post('/', requireRole('admin', 'editor'), async (req, res) => {
  const { name, parent_id: parentIdRaw } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'El nombre de la carpeta es obligatorio.' });
  const parentId = parentIdRaw == null || parentIdRaw === 'null' ? null : Number.parseInt(parentIdRaw, 10);
  if (parentId !== null) {
    const parent = await db.queryOne('SELECT id FROM folders WHERE id = ? AND is_deleted = 0', [parentId]);
    if (!parent) return res.status(404).json({ error: 'La carpeta superior no existe.' });
    if (!(await PermissionService.canAccess(req.user, parentId, 'write'))) {
      return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'No tiene permiso para crear subcarpetas aquí.' } });
    }
  }
  const inserted = await db.execute(
    'INSERT INTO folders (name, parent_id, owner_id) VALUES (?, ?, ?)',
    [name.trim(), parentId, req.user.id]
  );
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'FOLDER_CREATE',
    objectType: 'folder', objectId: inserted.lastInsertRowid,
    detail: { name: name.trim(), parentId }, req
  });
  return res.status(201).json({
    message: 'Carpeta creada con éxito.',
    folder: { id: inserted.lastInsertRowid, name: name.trim(), parentId, ownerId: req.user.id }
  });
});

router.put('/:id', requireRole('admin', 'editor'), async (req, res) => {
  const folderId = Number.parseInt(req.params.id, 10);
  const { name, parent_id: parentIdRaw } = req.body;
  const folder = await db.queryOne('SELECT * FROM folders WHERE id = ? AND is_deleted = 0', [folderId]);
  if (!folder) return res.status(404).json({ error: 'Carpeta no encontrada.' });

  let parentId = folder.parent_id;
  if (parentIdRaw !== undefined) parentId = parentIdRaw == null || parentIdRaw === 'null' ? null : Number.parseInt(parentIdRaw, 10);
  if (parentId === folderId) return res.status(400).json({ error: 'No puede mover una carpeta dentro de sí misma.' });
  if (parentId !== null) {
    if (!(await PermissionService.canAccess(req.user, parentId, 'write'))) {
      return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'No tiene permiso en la carpeta de destino.' } });
    }
    const ancestor = await db.queryOne(`
      WITH RECURSIVE tree AS (
        SELECT id, parent_id FROM folders WHERE id = ?
        UNION ALL SELECT f.id, f.parent_id FROM folders f JOIN tree t ON t.parent_id = f.id
      ) SELECT 1 FROM tree WHERE id = ?
    `, [parentId, folderId]);
    if (ancestor) return res.status(400).json({ error: 'No puede mover una carpeta dentro de sus subcarpetas.' });
  }
  const newName = name?.trim() || folder.name;
  await db.execute('UPDATE folders SET name = ?, parent_id = ?, updated_at = NOW() WHERE id = ?', [newName, parentId, folderId]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name,
    action: parentId !== folder.parent_id ? 'FOLDER_MOVE' : 'FOLDER_RENAME',
    objectType: 'folder', objectId: folderId,
    detail: { oldName: folder.name, newName, oldParentId: folder.parent_id, newParentId: parentId }, req
  });
  return res.json({ message: 'Carpeta actualizada correctamente.', folder: { id: folderId, name: newName, parentId } });
});

router.delete('/:id', requireRole('admin', 'editor'), async (req, res) => {
  const folderId = Number.parseInt(req.params.id, 10);
  const folder = await db.queryOne('SELECT * FROM folders WHERE id = ? AND is_deleted = 0', [folderId]);
  if (!folder) return res.status(404).json({ error: 'Carpeta no encontrada.' });

  await db.transaction(async () => {
    const descendants = await db.queryAll(`
      WITH RECURSIVE tree AS (
        SELECT id FROM folders WHERE id = ?
        UNION ALL SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id
      ) SELECT id FROM tree
    `, [folderId]);
    const ids = descendants.map(item => item.id);
    await db.execute('UPDATE folders SET is_deleted = 1, deleted_at = NOW(), updated_at = NOW() WHERE id = ANY(?)', [ids]);
    await db.execute('UPDATE files SET is_deleted = 1, deleted_at = NOW(), updated_at = NOW() WHERE folder_id = ANY(?)', [ids]);
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'FOLDER_DELETE',
      objectType: 'folder', objectId: folderId, detail: { name: folder.name, folderCount: ids.length }, req
    });
  });
  return res.json({ message: 'La carpeta y su contenido se enviaron a la papelera.' });
});

export default router;
