import express from 'express';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';
import { PermissionService } from '../services/permissionService.js';
import { StorageService } from '../services/storageService.js';

const router = express.Router();
router.use(authenticate, requireRole('admin', 'editor'));

router.param('id', async (req, res, next, id) => {
  const file = await db.queryOne('SELECT folder_id FROM files WHERE id = ? AND is_deleted = 1', [id]);
  const folder = file ? null : await db.queryOne('SELECT id FROM folders WHERE id = ? AND is_deleted = 1', [id]);
  const folderId = file?.folder_id ?? folder?.id;
  if (folderId !== undefined && !(await PermissionService.canAccess(req.user, folderId, 'write'))) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: file ? 'file' : 'folder', objectId: id, detail: { requiredLevel: 'write' }, req
    });
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'No tiene permiso para administrar este elemento de la papelera.' } });
  }
  return next();
});

router.get('/', async (req, res) => {
  const allowed = await PermissionService.accessibleFolderIds(req.user, 'write');
  const files = await db.queryAll(`
    SELECT f.id, f.name, f.folder_id, f.deleted_at, fol.name AS folder_name,
      v.version_number, v.size_bytes, v.created_at AS version_date, u.full_name AS author_name,
      (SELECT COUNT(*) FROM file_versions WHERE file_id = f.id) AS total_versions,
      'file' AS item_type
    FROM files f LEFT JOIN file_versions v ON v.id = f.current_version_id
    LEFT JOIN users u ON u.id = v.author_id LEFT JOIN folders fol ON fol.id = f.folder_id
    WHERE f.is_deleted = 1 AND (f.folder_id IS NULL OR f.folder_id = ANY(?))
    ORDER BY f.deleted_at DESC
  `, [allowed]);
  const folders = await db.queryAll(`
    SELECT id, name, parent_id AS folder_id, deleted_at, 'folder' AS item_type
    FROM folders WHERE is_deleted = 1 AND (parent_id IS NULL OR parent_id = ANY(?))
    ORDER BY deleted_at DESC
  `, [allowed]);
  res.json({ trash: [...files, ...folders].sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at)) });
});

router.post('/:id/restore', async (req, res) => {
  const itemId = Number.parseInt(req.params.id, 10);
  const file = await db.queryOne('SELECT * FROM files WHERE id = ? AND is_deleted = 1', [itemId]);
  if (file) {
    await db.execute('UPDATE files SET is_deleted = 0, deleted_at = NULL, updated_at = NOW() WHERE id = ?', [itemId]);
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'FILE_RESTORE_TRASH',
      objectType: 'file', objectId: itemId, detail: { fileName: file.name }, req
    });
    return res.json({ message: `El archivo '${file.name}' se restauró con su historial completo.`, fileId: itemId });
  }

  const folder = await db.queryOne('SELECT * FROM folders WHERE id = ? AND is_deleted = 1', [itemId]);
  if (!folder) return res.status(404).json({ error: 'No se encontró el elemento en la papelera.' });
  await db.transaction(async () => {
    const descendants = await db.queryAll(`
      WITH RECURSIVE tree AS (
        SELECT id FROM folders WHERE id = ?
        UNION ALL SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id
      ) SELECT id FROM tree
    `, [itemId]);
    const ids = descendants.map(row => row.id);
    await db.execute('UPDATE folders SET is_deleted = 0, deleted_at = NULL, updated_at = NOW() WHERE id = ANY(?)', [ids]);
    await db.execute('UPDATE files SET is_deleted = 0, deleted_at = NULL, updated_at = NOW() WHERE folder_id = ANY(?)', [ids]);
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'FOLDER_RESTORE_TRASH',
      objectType: 'folder', objectId: itemId, detail: { name: folder.name, restoredFolders: ids.length }, req
    });
  });
  return res.json({ message: `La carpeta '${folder.name}' se restauró junto con su contenido.` });
});

async function permanentlyDelete(itemId, req) {
  const file = await db.queryOne('SELECT * FROM files WHERE id = ? AND is_deleted = 1', [itemId]);
  if (file) {
    const hashes = await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ?', [itemId]);
    await db.transaction(async () => {
      await db.execute('DELETE FROM files WHERE id = ?', [itemId]);
      await logAudit({
        userId: req.user.id, userName: req.user.full_name, action: 'FILE_PURGE_PERMANENT',
        objectType: 'file', objectId: itemId, detail: { fileName: file.name }, req
      });
    });
    for (const { sha256_hash: hash } of hashes) await StorageService.removeIfUnreferenced(hash);
    return true;
  }
  const folder = await db.queryOne('SELECT * FROM folders WHERE id = ? AND is_deleted = 1', [itemId]);
  if (!folder) return false;
  const descendants = await db.queryAll(`
    WITH RECURSIVE tree AS (
      SELECT id FROM folders WHERE id = ?
      UNION ALL SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id
    ) SELECT id FROM tree
  `, [itemId]);
  const ids = descendants.map(row => row.id);
  const hashes = await db.queryAll(`
    SELECT DISTINCT v.sha256_hash FROM file_versions v JOIN files f ON f.id = v.file_id
    WHERE f.folder_id = ANY(?)
  `, [ids]);
  await db.transaction(async () => {
    await db.execute('DELETE FROM files WHERE folder_id = ANY(?)', [ids]);
    await db.execute('DELETE FROM folders WHERE id = ANY(?)', [ids]);
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'FOLDER_PURGE_PERMANENT',
      objectType: 'folder', objectId: itemId, detail: { name: folder.name, folderCount: ids.length }, req
    });
  });
  for (const { sha256_hash: hash } of hashes) await StorageService.removeIfUnreferenced(hash);
  return true;
}

router.delete('/:id', requireRole('admin'), async (req, res) => {
  const deleted = await permanentlyDelete(Number.parseInt(req.params.id, 10), req);
  if (!deleted) return res.status(404).json({ error: 'No se encontró el elemento en la papelera.' });
  return res.json({ message: 'El elemento se eliminó permanentemente.' });
});

router.delete('/', requireRole('admin'), async (req, res) => {
  const trash = await db.queryAll('SELECT id FROM files WHERE is_deleted = 1');
  const folders = await db.queryAll('SELECT id FROM folders WHERE is_deleted = 1 AND (parent_id IS NULL OR parent_id NOT IN (SELECT id FROM folders WHERE is_deleted = 1))');
  for (const file of trash) await permanentlyDelete(file.id, req);
  for (const folder of folders) await permanentlyDelete(folder.id, req);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'TRASH_EMPTY',
    objectType: 'trash', detail: { deletedFiles: trash.length, deletedFolders: folders.length }, req
  });
  return res.json({ message: `Se eliminaron ${trash.length} archivos y ${folders.length} carpetas permanentemente.` });
});

export default router;
