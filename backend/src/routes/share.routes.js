import express from 'express';
import { db } from '../db/database.js';
import { authenticate } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';
import { PermissionService } from '../services/permissionService.js';
import { StorageService } from '../services/storageService.js';

const router = express.Router();
router.use(authenticate);

async function findLink(token) {
  const link = await db.queryOne(`
    SELECT sl.id AS link_id, sl.token, sl.file_id, sl.expires_at, sl.version_id,
      f.name AS file_name, f.folder_id,
      v.id AS actual_version_id, v.version_number, v.storage_path, v.mime_type, v.size_bytes
    FROM share_links sl
    JOIN files f ON f.id = sl.file_id
    JOIN file_versions v ON v.id = COALESCE(sl.version_id, f.current_version_id)
      AND v.file_id = f.id
    WHERE sl.token = ?
      AND sl.expires_at > NOW()
      AND f.is_deleted = 0
      AND f.deleted_at IS NULL
      AND NOT EXISTS (
        WITH RECURSIVE ancestors AS (
          SELECT id, parent_id, is_deleted, deleted_at
          FROM folders WHERE id = f.folder_id
          UNION ALL
          SELECT parent.id, parent.parent_id, parent.is_deleted, parent.deleted_at
          FROM folders parent JOIN ancestors child ON parent.id = child.parent_id
        )
        SELECT 1 FROM ancestors WHERE is_deleted = 1 OR deleted_at IS NOT NULL
      )
  `, [token]);
  if (link) return link;

  const expired = await db.queryOne(
    'SELECT 1 FROM share_links WHERE token = ? AND expires_at <= NOW()',
    [token]
  );
  const error = new Error(expired ? 'Este enlace ha vencido. Solicite uno nuevo a quien lo compartió.' : 'El enlace no existe o el archivo ya no está disponible.');
  error.statusCode = expired ? 410 : 404;
  throw error;
}

async function authorizeLink(link, req) {
  if (!await PermissionService.canAccess(req.user, link.folder_id, 'read')) {
    await logAudit({
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'SHARE_LINK_ACCESS_DENIED',
      objectType: 'shared_link',
      objectId: link.token,
      detail: { fileId: link.file_id },
      req
    });
    const error = new Error('No tiene permiso para consultar este archivo.');
    error.statusCode = 403;
    throw error;
  }
}

async function recordAccess(link, req, action) {
  const updated = await db.queryOne(`
    UPDATE share_links
    SET access_count = access_count + 1
    WHERE id = ? AND expires_at > NOW()
    RETURNING access_count
  `, [link.link_id]);
  if (!updated) {
    const error = new Error('Este enlace ha vencido. Solicite uno nuevo a quien lo compartió.');
    error.statusCode = 410;
    throw error;
  }
  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action,
    objectType: 'shared_link',
    objectId: link.token,
    detail: { fileId: link.file_id, versionId: link.actual_version_id },
    req
  });
  return updated.access_count;
}

router.get('/:token', async (req, res) => {
  const link = await findLink(req.params.token);
  await authorizeLink(link, req);
  const accessCount = await recordAccess(link, req, 'SHARE_LINK_ACCESS');

  res.json({
    fileId: link.file_id,
    token: link.token,
    fileName: link.file_name,
    versionId: link.actual_version_id,
    versionNumber: link.version_number,
    sizeBytes: link.size_bytes,
    mimeType: link.mime_type,
    expiresAt: link.expires_at,
    accessCount
  });
});

router.get('/:token/download', async (req, res, next) => {
  const link = await findLink(req.params.token);
  await authorizeLink(link, req);
  await recordAccess(link, req, 'SHARE_LINK_DOWNLOAD');

  const filename = encodeURIComponent(link.file_name).replace(/['()*]/g, character =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  res.setHeader('Content-Type', link.mime_type || 'application/octet-stream');
  res.setHeader('Content-Length', link.size_bytes);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
  StorageService.createReadStream(link.storage_path).on('error', error => {
    if (res.headersSent) res.destroy(error);
    else next(error);
  }).pipe(res);
});

export default router;
