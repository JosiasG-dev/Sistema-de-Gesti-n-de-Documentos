import express from 'express';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';
import { PermissionService } from '../services/permissionService.js';

const router = express.Router();
router.use(authenticate);
const ACCESS_LEVELS = ['read', 'write', 'admin'];
const ROLES = ['admin', 'editor', 'reviewer', 'reader'];

async function getManagedFolder(req, res, folderId) {
  const folder = await db.queryOne('SELECT id, name, owner_id FROM folders WHERE id = ? AND is_deleted = 0', [folderId]);
  if (!folder) {
    res.status(404).json({ error: 'Carpeta no encontrada.' });
    return null;
  }
  const isOwner = Number(folder.owner_id) === Number(req.user.id);
  if (req.user.role !== 'admin' && !isOwner &&
      !(await PermissionService.canAccess(req.user, folder.id, 'admin'))) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'folder_permissions', objectId: folder.id,
      detail: { reason: 'No es responsable de la carpeta ni tiene administración delegada.' }, req
    });
    res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'Solo la persona responsable o un administrador puede cambiar estos accesos.' } });
    return null;
  }
  return folder;
}

function validateGrant({ user_id, role, access_level }) {
  const hasUser = user_id !== undefined && user_id !== null && user_id !== '';
  const hasRole = typeof role === 'string' && role.length > 0;
  if (hasUser === hasRole || (hasRole && !ROLES.includes(role)) ||
      !ACCESS_LEVELS.includes(access_level) ||
      (hasUser && (!Number.isSafeInteger(Number(user_id)) || Number(user_id) <= 0))) {
    return 'Seleccione una persona o un grupo y un nivel de acceso válido.';
  }
  return null;
}

function parseDownloadHistoryFlag(value, defaultValue = 1) {
  if (value === undefined || value === null) return defaultValue;
  return value === true || value === 1 || value === '1' ? 1 : 0;
}

/**
 * @route GET /api/v1/permissions/user/:userId
 * @desc Consultar qué permisos tiene un usuario (directos, por rol y efectivos por carpeta) (Admin)
 */
router.get('/user/:userId', requireRole('admin'), async (req, res) => {
  const userId = Number.parseInt(req.params.userId, 10);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Identificador de usuario no válido.' });
  }

  const user = await db.queryOne(
    'SELECT id, username, email, full_name, role, is_active FROM users WHERE id = ?',
    [userId]
  );
  if (!user) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  const explicitGrants = await db.queryAll(`
    SELECT p.*, f.name AS folder_name, f.parent_id AS folder_parent_id,
      CASE WHEN p.user_id IS NOT NULL THEN 'direct' ELSE 'role' END AS grant_source
    FROM permissions p
    JOIN folders f ON f.id = p.folder_id AND f.is_deleted = 0
    WHERE p.user_id = ? OR (p.user_id IS NULL AND p.role = ?)
    ORDER BY LOWER(f.name), p.user_id NULLS LAST
  `, [user.id, user.role]);

  const folders = await db.queryAll(`
    SELECT id, name, parent_id, owner_id
    FROM folders
    WHERE is_deleted = 0
    ORDER BY LOWER(name)
  `);

  const effectiveFolders = [];
  for (const folder of folders) {
    const capabilities = await PermissionService.resolveFolderCapabilities(user, folder.id);
    effectiveFolders.push({
      folderId: folder.id,
      folderName: folder.name,
      parentId: folder.parent_id,
      isOwner: Number(folder.owner_id) === Number(user.id),
      accessLevel: capabilities.accessLevel,
      canDownloadHistory: capabilities.canDownloadHistory
    });
  }

  res.json({
    user,
    explicitGrants,
    effectiveFolders
  });
});

router.get('/folder/:folderId', async (req, res) => {
  const folderId = Number.parseInt(req.params.folderId, 10);
  const folder = await getManagedFolder(req, res, folderId);
  if (!folder) return;

  const permissions = await db.queryAll(`
    WITH RECURSIVE ancestry AS (
      SELECT id, parent_id, 0 AS depth FROM folders WHERE id = ?
      UNION ALL
      SELECT parent.id, parent.parent_id, child.depth + 1
      FROM folders parent JOIN ancestry child ON child.parent_id = parent.id
    )
    SELECT p.*, u.full_name AS user_name, u.username,
      a.id AS source_folder_id, source.name AS source_folder_name, a.depth
    FROM ancestry a
    JOIN permissions p ON p.folder_id = a.id
    JOIN folders source ON source.id = a.id
    LEFT JOIN users u ON u.id = p.user_id
    ORDER BY a.depth ASC, p.created_at ASC
  `, [folderId]);
  res.json({
    folder: { id: folder.id, name: folder.name, owner_id: folder.owner_id },
    permissions: permissions.map(permission => ({ ...permission, inherited: Number(permission.depth) > 0 }))
  });
});

router.post('/', async (req, res) => {
  const { folder_id, user_id, role, access_level, can_download_history } = req.body;
  const validationError = validateGrant({ user_id, role, access_level });
  if (!folder_id || !Number.isSafeInteger(Number(folder_id)) || validationError) {
    return res.status(400).json({ error: validationError || 'Seleccione una carpeta válida.' });
  }
  const folder = await getManagedFolder(req, res, Number(folder_id));
  if (!folder) return;
  if (user_id) {
    const user = await db.queryOne('SELECT id FROM users WHERE id = ? AND is_active = 1', [user_id]);
    if (!user) return res.status(404).json({ error: 'La persona seleccionada no existe o está desactivada.' });
  }

  const downloadHistoryFlag = parseDownloadHistoryFlag(can_download_history, 1);

  const record = await db.transaction(async () => {
    await db.queryOne('SELECT id FROM folders WHERE id = ? FOR UPDATE', [folder.id]);
    const existing = user_id
      ? await db.queryOne('SELECT id, access_level, can_download_history FROM permissions WHERE folder_id = ? AND user_id = ? FOR UPDATE', [folder.id, user_id])
      : await db.queryOne('SELECT id, access_level, can_download_history FROM permissions WHERE folder_id = ? AND user_id IS NULL AND role = ? FOR UPDATE', [folder.id, role]);
    if (existing) {
      await db.execute(
        'UPDATE permissions SET access_level = ?, can_download_history = ? WHERE id = ?',
        [access_level, downloadHistoryFlag, existing.id]
      );
      const record = { id: existing.id, previousLevel: existing.access_level, updated: true };
      await logAudit({
        userId: req.user.id, userName: req.user.full_name,
        action: 'PERMISSION_UPDATE', objectType: 'permission', objectId: record.id,
        detail: {
          folderId: folder.id,
          folderName: folder.name,
          userId: user_id || null,
          role: role || null,
          access_level,
          previousLevel: record.previousLevel,
          can_download_history: Boolean(downloadHistoryFlag)
        },
        req
      });
      return record;
    }
    const inserted = await db.execute(`
      INSERT INTO permissions (folder_id, user_id, role, access_level, can_download_history)
      VALUES (?, ?, ?, ?, ?)
    `, [folder.id, user_id || null, role || null, access_level, downloadHistoryFlag]);
    const record = { id: inserted.lastInsertRowid, previousLevel: null, updated: false };
    await logAudit({
      userId: req.user.id, userName: req.user.full_name,
      action: 'PERMISSION_CREATE', objectType: 'permission', objectId: record.id,
      detail: {
        folderId: folder.id,
        folderName: folder.name,
        userId: user_id || null,
        role: role || null,
        access_level,
        can_download_history: Boolean(downloadHistoryFlag)
      },
      req
    });
    return record;
  });

  res.status(record.updated ? 200 : 201).json({
    message: record.updated ? 'El acceso se actualizó.' : 'El acceso se agregó.',
    permissionId: record.id
  });
});

router.put('/:id', async (req, res) => {
  const permissionId = Number.parseInt(req.params.id, 10);
  const { access_level, can_download_history } = req.body;
  if (!ACCESS_LEVELS.includes(access_level)) {
    return res.status(400).json({ error: 'El nivel de acceso debe ser lectura, edición o administración.' });
  }
  const permission = await db.queryOne('SELECT * FROM permissions WHERE id = ?', [permissionId]);
  if (!permission) return res.status(404).json({ error: 'Acceso no encontrado.' });
  const folder = await getManagedFolder(req, res, permission.folder_id);
  if (!folder) return;

  const downloadHistoryFlag = can_download_history !== undefined
    ? parseDownloadHistoryFlag(can_download_history, 1)
    : Number(permission.can_download_history ?? 1);

  await db.transaction(async () => {
    await db.execute(
      'UPDATE permissions SET access_level = ?, can_download_history = ? WHERE id = ?',
      [access_level, downloadHistoryFlag, permissionId]
    );
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'PERMISSION_UPDATE',
      objectType: 'permission', objectId: permissionId,
      detail: {
        folderId: folder.id,
        folderName: folder.name,
        previousLevel: permission.access_level,
        access_level,
        can_download_history: Boolean(downloadHistoryFlag)
      }, req
    });
  });
  res.json({ message: 'El acceso se actualizó.' });
});

router.delete('/:id', async (req, res) => {
  const permissionId = Number.parseInt(req.params.id, 10);
  const permission = await db.queryOne('SELECT * FROM permissions WHERE id = ?', [permissionId]);
  if (!permission) return res.status(404).json({ error: 'Acceso no encontrado.' });
  const folder = await getManagedFolder(req, res, permission.folder_id);
  if (!folder) return;
  await db.transaction(async () => {
    await db.execute('DELETE FROM permissions WHERE id = ?', [permissionId]);
    await logAudit({
      userId: req.user.id, userName: req.user.full_name,
      action: 'PERMISSION_DELETE', objectType: 'permission', objectId: permissionId,
      detail: { folderId: folder.id, folderName: folder.name, userId: permission.user_id, role: permission.role, access_level: permission.access_level }, req
    });
  });
  res.json({ message: 'El acceso se quitó.' });
});

export default router;
