import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'path';
import crypto from 'crypto';
import { db } from '../db/database.js';
import { config } from '../config/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';
import { VersionService } from '../services/versionService.js';
import { LockService } from '../services/lockService.js';
import { StorageService } from '../services/storageService.js';
import { DiffService } from '../services/diffService.js';
import { PermissionService } from '../services/permissionService.js';
import { EmailService } from '../services/emailService.js';

const router = express.Router();
const PREVIEW_TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/xml',
  'application/sql',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'text/css',
  'text/javascript',
  'text/typescript',
  'text/x-python'
]);

function isTextPreviewMime(mimeType) {
  if (!mimeType) return false;
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  return normalized.startsWith('text/') || PREVIEW_TEXT_MIME_TYPES.has(normalized);
}

async function ensureBlobReadable(storagePath) {
  try {
    const filePath = StorageService.getFilePath(storagePath);
    await fs.promises.access(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

const streamFile = (next, res, storagePath, mimeType, downloadName, sizeBytes, inline = false) => {
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', sizeBytes);
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(downloadName)}"`);
  if (inline) res.setHeader('Content-Security-Policy', "sandbox; default-src 'none';");
  const stream = StorageService.createReadStream(storagePath);
  stream.on('error', error => {
    if (res.headersSent) res.destroy(error);
    else next(error);
  });
  stream.pipe(res);
};

fs.mkdirSync(config.storageTempDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, config.storageTempDir),
    filename: (_req, _file, callback) => callback(null, `${crypto.randomUUID()}.upload`)
  }),
  limits: {
    fileSize: config.maxFileSizeBytes
  }
});

router.use(authenticate);
router.param('id', async (req, res, next, id) => {
  const file = await db.queryOne('SELECT id, folder_id, is_deleted FROM files WHERE id = ?', [id]);
  if (!file) return next();
  if (Number(file.is_deleted) === 1) {
    return res.status(404).json({ error: 'Archivo no encontrado.' });
  }
  const isReadOnlyAction = req.method === 'GET' || /\/(comments|follow)$/.test(req.path) || /\/reviews\/\d+$/.test(req.path);
  const requiredLevel = isReadOnlyAction ? 'read' : 'write';
  if (!(await PermissionService.canAccessFile(req.user, file.id, file.folder_id, requiredLevel))) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'file', objectId: id,
      detail: { requiredLevel, method: req.method }, req
    });
    const levelLabel = requiredLevel === 'read' ? 'lectura' : 'escritura';
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: `No tiene permiso de ${levelLabel} para este archivo.` } });
  }
  return next();
});

/**
 * @route GET /api/v1/files/assigned/reviews
 * @desc Listar documentos asignados al revisor autenticado
 */
router.get('/assigned/reviews', async (req, res) => {
  const files = await db.queryAll(`
    SELECT DISTINCT
      f.id, f.name, f.folder_id, f.is_locked, f.locked_at, f.review_status, f.created_at, f.updated_at,
      fol.name AS folder_name,
      v.version_number, v.size_bytes, v.comment, v.created_at AS version_date, v.mime_type, v.extension,
      u_author.full_name AS author_name,
      r.status AS assigned_review_status, r.requested_at AS assigned_at
    FROM reviews r
    JOIN files f ON f.id = r.file_id
    LEFT JOIN file_versions v ON f.current_version_id = v.id
    LEFT JOIN users u_author ON v.author_id = u_author.id
    LEFT JOIN folders fol ON f.folder_id = fol.id
    WHERE r.reviewer_id = ? AND f.is_deleted = 0
    ORDER BY r.requested_at DESC
  `, [req.user.id]);
  res.json({ files });
});

/**
 * @route GET /api/v1/files
 * @desc Listar archivos por carpeta
 */
router.get('/', async (req, res) => {
  const folderId = req.query.folder_id !== undefined 
    ? (req.query.folder_id === 'null' ? null : parseInt(req.query.folder_id, 10)) 
    : null;

  const query = folderId === null
    ? `
      SELECT 
        f.id, f.name, f.folder_id, f.is_locked, f.locked_at, f.review_status, f.created_at, f.updated_at,
        u_lock.full_name as locked_by_name,
        v.version_number, v.size_bytes, v.comment, v.created_at as version_date, v.mime_type, v.extension,
        u_author.full_name as author_name
      FROM files f
      LEFT JOIN versions v ON f.current_version_id = v.id
      LEFT JOIN users u_lock ON f.locked_by_id = u_lock.id
      LEFT JOIN users u_author ON v.author_id = u_author.id
      WHERE f.folder_id IS NULL AND f.is_deleted = 0
      ORDER BY f.name ASC
    `
    : `
      SELECT 
        f.id, f.name, f.folder_id, f.is_locked, f.locked_at, f.review_status, f.created_at, f.updated_at,
        u_lock.full_name as locked_by_name,
        v.version_number, v.size_bytes, v.comment, v.created_at as version_date, v.mime_type, v.extension,
        u_author.full_name as author_name
      FROM files f
      LEFT JOIN versions v ON f.current_version_id = v.id
      LEFT JOIN users u_lock ON f.locked_by_id = u_lock.id
      LEFT JOIN users u_author ON v.author_id = u_author.id
      WHERE f.folder_id = ? AND f.is_deleted = 0
      ORDER BY f.name ASC
    `;

  const params = folderId === null ? [] : [folderId];
  if (folderId !== null && !(await PermissionService.canAccess(req.user, folderId, 'read'))) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'folder', objectId: folderId, detail: { requiredLevel: 'read' }, req
    });
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'No tiene permiso para consultar esta carpeta.' } });
  }
  const files = await db.queryAll(query, params);
  const canWriteFolder = ['admin', 'editor'].includes(req.user.role) &&
    await PermissionService.canAccess(req.user, folderId, 'write');

  // Bulk-fetch tags in a single query to avoid N+1 round-trips at 10k+ scale
  const tagsByFileId = new Map();
  if (files.length > 0) {
    const fileIds = files.map(file => file.id);
    const tagRows = await db.queryAll(`
      SELECT ft.file_id, t.id, t.name, t.color
      FROM tags t
      JOIN file_tags ft ON t.id = ft.tag_id
      WHERE ft.file_id = ANY(?::int[])
    `, [fileIds]);
    for (const row of tagRows) {
      const list = tagsByFileId.get(row.file_id) || [];
      list.push({ id: row.id, name: row.name, color: row.color });
      tagsByFileId.set(row.file_id, list);
    }
  }

  const filesWithTags = files.map(file => ({
    ...file,
    tags: tagsByFileId.get(file.id) || [],
    can_write: canWriteFolder,
  }));

  res.json({ files: filesWithTags });
});

/**
 * @route POST /api/v1/files
 * @desc Subir archivo nuevo (Versión 1) (RF-03, RF-05, RF-06)
 */
router.post('/', requireRole('admin', 'editor'), upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Debe seleccionar un archivo para subir.' });
  }

  const { folder_id, comment, name } = req.body;
  const fileName = (name && name.trim()) || req.file.originalname;
  const folderId = folder_id && folder_id !== 'null' ? parseInt(folder_id, 10) : null;
  if (!(await PermissionService.canAccess(req.user, folderId, 'write'))) {
    await fs.promises.unlink(req.file.path).catch(() => {});
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'folder', objectId: folderId, detail: { requiredLevel: 'write' }, req
    });
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'No tiene permiso para subir archivos en esta carpeta.' } });
  }
  const versionComment = comment;

  const result = await VersionService.createNewFile({
      name: fileName,
      folderId,
      sourcePath: req.file.path,
      user: req.user,
      comment: versionComment,
      req
    });

  res.status(201).json({ message: 'Archivo subido exitosamente.', file: result });
});

/**
 * @route GET /api/v1/files/:id
 * @desc Obtener detalle de archivo, versión actual y metadatos (Sec 6.4)
 */
router.get('/:id', async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const file = await db.queryOne(`
    SELECT 
      f.*,
      u_lock.full_name as locked_by_name,
      u_lock.username as locked_by_username,
      v.version_number, v.size_bytes, v.comment, v.created_at as version_date, 
      v.sha256_hash, v.mime_type, v.extension,
      u_author.full_name as author_name,
      fol.name as folder_name,
      EXISTS (SELECT 1 FROM file_followers ff WHERE ff.file_id = f.id AND ff.user_id = ?) AS is_following
    FROM files f
    LEFT JOIN versions v ON f.current_version_id = v.id
    LEFT JOIN users u_lock ON f.locked_by_id = u_lock.id
    LEFT JOIN users u_author ON v.author_id = u_author.id
    LEFT JOIN folders fol ON f.folder_id = fol.id
    WHERE f.id = ? AND f.is_deleted = 0
  `, [req.user.id, fileId]);

  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  const tags = await db.queryAll(`
    SELECT t.id, t.name, t.color 
    FROM tags t 
    JOIN file_tags ft ON t.id = ft.tag_id 
    WHERE ft.file_id = ?
  `, [fileId]);

  const commentsCount = (await db.queryOne('SELECT COUNT(*) as count FROM comments WHERE file_id = ?', [fileId]))?.count || 0;
  const versionsCount = (await db.queryOne('SELECT COUNT(*) as count FROM file_versions WHERE file_id = ?', [fileId]))?.count || 0;
  const isEditorOrAdmin = ['admin', 'editor'].includes(req.user.role);
  const canWrite = isEditorOrAdmin && await PermissionService.canAccess(req.user, file.folder_id, 'write');
  const canDownloadHistory = await PermissionService.canDownloadHistory(req.user, file.folder_id) ||
    (req.user.role === 'reviewer' && Boolean(await db.queryOne('SELECT 1 FROM reviews WHERE file_id = ? AND reviewer_id = ? LIMIT 1', [fileId, req.user.id])));

  res.json({
    file: {
      ...file,
      tags,
      can_write: canWrite,
      can_download_history: canDownloadHistory,
      capabilities: {
        can_view_history: true,
        can_download_current: true,
        can_download_history: canDownloadHistory,
        can_upload_version: canWrite,
        can_restore_version: canWrite,
        can_rename: canWrite,
        can_delete: canWrite,
        can_lock: canWrite,
        can_comment: ['admin', 'editor', 'reviewer'].includes(req.user.role)
      },
      commentsCount,
      versionsCount
    }
  });
});

/**
 * @route PUT /api/v1/files/:id
 * @desc Renombrar o mover archivo (RF-03)
 */
router.put('/:id', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const { name, folder_id } = req.body;

  const file = await db.queryOne('SELECT * FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }

  if (await LockService.isLockActive(file)) {
    if (Number(file.locked_by_id) !== Number(req.user.id) && req.user.role !== 'admin') {
      return res.status(409).json({
        error: 'Conflicto de bloqueo',
        message: 'No puede renombrar ni mover este archivo porque está bloqueado para edición por otra persona.'
      });
    }
  }

  let newName = file.name;
  if (name !== undefined) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) {
      return res.status(400).json({ error: 'Nombre inválido', message: 'El nombre del documento no puede estar vacío.' });
    }
    if (/[\\/]/.test(trimmed) || trimmed.length > 255) {
      return res.status(400).json({ error: 'Nombre inválido', message: 'El nombre no puede contener barras (/ o \\) ni superar 255 caracteres.' });
    }
    newName = trimmed;
  }

  let newFolderId = file.folder_id;
  if (folder_id !== undefined) {
    newFolderId = folder_id === null || folder_id === 'null' ? null : parseInt(folder_id, 10);
  }
  if (!(await PermissionService.canAccess(req.user, newFolderId, 'write'))) {
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'No tiene permiso de escritura en la carpeta.' } });
  }

  await db.execute(`
    UPDATE files 
    SET name = ?, folder_id = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `, [newName, newFolderId, fileId]);

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: newFolderId !== file.folder_id ? 'FILE_MOVE' : 'FILE_RENAME',
    objectType: 'file',
    objectId: fileId,
    detail: {
      oldName: file.name,
      newName,
      oldFolderId: file.folder_id,
      newFolderId
    },
    req
  });

  res.json({
    message: 'Archivo actualizado con éxito.',
    file: { id: fileId, name: newName, folderId: newFolderId }
  });
});

/**
 * @route DELETE /api/v1/files/:id
 * @desc Enviar archivo a la papelera (RF-10, soft delete)
 */
router.delete('/:id', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const file = await db.queryOne('SELECT * FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }

  await db.execute(`
    UPDATE files 
    SET is_deleted = 1, deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP 
    WHERE id = ?
  `, [fileId]);

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'FILE_DELETE',
    objectType: 'file',
    objectId: fileId,
    detail: { name: file.name },
    req
  });

  res.json({
    message: 'El archivo ha sido movido a la papelera. Puede restaurarlo en cualquier momento.',
    fileId
  });
});

/**
 * @route GET /api/v1/files/:id/download
 * @desc Descargar la versión vigente del archivo (RF-03, Sec 5.6)
 */
router.get('/:id/download', async (req, res, next) => {
  const fileId = parseInt(req.params.id, 10);
  const file = await db.queryOne(`
    SELECT f.name, v.storage_path, v.sha256_hash, v.mime_type, v.version_number, v.size_bytes
    FROM files f
    JOIN file_versions v ON f.current_version_id = v.id
    WHERE f.id = ? AND f.is_deleted = 0
  `, [fileId]);

  if (!file) {
    return res.status(404).json({ error: 'Archivo o versión actual no disponible' });
  }

  if (!(await ensureBlobReadable(file.storage_path))) {
    return res.status(404).json({
      error: 'Archivo físico no disponible',
      message: 'El contenido físico de este documento no está disponible en el almacenamiento.'
    });
  }

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'FILE_DOWNLOAD',
    objectType: 'file',
    objectId: fileId,
    detail: {
      fileName: file.name,
      version: file.version_number,
      sha256: file.sha256_hash
    },
    req
  });

  streamFile(next, res, file.storage_path, file.mime_type, file.name, file.size_bytes);
});

/**
 * @route GET /api/v1/files/:id/versions
 * @desc Consultar el historial completo de versiones de un archivo (RF-07, Sec 6.5)
 */
router.get('/:id/versions', async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const file = await db.queryOne('SELECT id FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) return res.status(404).json({ error: 'Archivo no encontrado' });
  const history = await VersionService.getVersionHistory(fileId);
  res.json({ versions: history });
});

/**
 * @route POST /api/v1/files/:id/versions
 * @desc Subir una nueva versión de un archivo existente (RF-05, RF-06, RF-08)
 */
router.post('/:id/versions', requireRole('admin', 'editor'), upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Debe seleccionar un archivo para la nueva versión.' });
  }

  const fileId = parseInt(req.params.id, 10);
  const { comment } = req.body;

  if (!comment || comment.trim() === '') {
    await fs.promises.unlink(req.file.path).catch(error => {
      console.error('[Storage] Failed to remove invalid version upload:', error);
    });
    return res.status(400).json({ error: 'El comentario descriptivo sobre el cambio es obligatorio.' });
  }

  try {
    const result = await VersionService.addNewVersion({
      fileId,
      sourcePath: req.file.path,
      user: req.user,
      comment: comment.trim(),
      originalFilename: req.file.originalname,
      req
    });

    res.status(201).json({
      message: result.message,
      version: result
    });
  } catch (err) {
    await fs.promises.unlink(req.file.path).catch(() => {});
    res.status(err.statusCode || 500).json({
      error: 'Error al subir nueva versión',
      message: err.message
    });
  }
});

/**
 * @route GET /api/v1/files/:id/versions/:versionNum/download
 * @desc Descargar una versión histórica específica de un archivo (RF-07)
 */
router.get('/:id/versions/:versionNum/download', async (req, res, next) => {
  const fileId = parseInt(req.params.id, 10);
  const versionNum = parseInt(req.params.versionNum, 10);

  const file = await db.queryOne('SELECT id, name, folder_id FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  const canDownloadHistory = await PermissionService.canDownloadHistory(req.user, file.folder_id) ||
    (req.user.role === 'reviewer' && Boolean(await db.queryOne('SELECT 1 FROM reviews WHERE file_id = ? AND reviewer_id = ? LIMIT 1', [file.id, req.user.id])));
  if (!canDownloadHistory) {
    await logAudit({
      userId: req.user.id,
      userName: req.user.full_name,
      action: 'ACCESS_DENIED',
      objectType: 'version',
      objectId: `${fileId}:v${versionNum}`,
      detail: { reason: 'Sin permiso para descargar versiones históricas en esta carpeta' },
      req
    });
    return res.status(403).json({
      error: {
        code: 'ACCESS_DENIED',
        message: 'No tiene permiso para descargar versiones anteriores en esta carpeta.'
      }
    });
  }
  const version = await db.queryOne(`
    SELECT storage_path, sha256_hash, mime_type, extension, version_number, size_bytes
    FROM file_versions
    WHERE file_id = ? AND version_number = ?
  `, [fileId, versionNum]);

  if (!version) {
    return res.status(404).json({ error: 'Versión o archivo no encontrado' });
  }

  if (!(await ensureBlobReadable(version.storage_path))) {
    return res.status(404).json({
      error: 'Archivo físico no disponible',
      message: 'El contenido físico de esta versión no está disponible en el almacenamiento.'
    });
  }

  const ext = path.extname(file.name) || (version.extension ? `.${version.extension}` : '');
  const base = path.basename(file.name, ext);
  const downloadName = `${base}_v${version.version_number}${ext}`;

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'FILE_DOWNLOAD_VERSION',
    objectType: 'version',
    objectId: `${fileId}:v${versionNum}`,
    detail: {
      fileName: file.name,
      versionNumber: versionNum,
      sha256: version.sha256_hash
    },
    req
  });

  streamFile(next, res, version.storage_path, version.mime_type, downloadName, version.size_bytes);
});

/**
 * @route POST /api/v1/files/:id/versions/:versionNum/restore
 * @desc Restaurar una versión histórica sin destruir el historial (RF-07, Acceptance Criterion 4)
 */
router.post('/:id/versions/:versionNum/restore', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const targetVersionNum = parseInt(req.params.versionNum, 10);
  const { reason } = req.body;

  try {
    const result = await VersionService.restoreVersion({
      fileId,
      targetVersionNumber: targetVersionNum,
      user: req.user,
      reason,
      req
    });

    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: 'Error al restaurar versión',
      message: err.message
    });
  }
});

/**
 * @route POST /api/v1/files/:id/lock
 * @desc Bloquear archivo para edición (RF-08, Sec 5.4, Acceptance Criterion 1)
 */
router.post('/:id/lock', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);

  try {
    const result = await LockService.lockFile(fileId, req.user, req);
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: 'Conflicto de bloqueo',
      message: err.message,
      lockedBy: err.lockedBy,
      lockedAt: err.lockedAt
    });
  }
});

/**
 * @route POST /api/v1/files/:id/unlock
 * @desc Liberar bloqueo de un archivo (RF-08)
 */
router.post('/:id/unlock', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const force = req.body.force === true;

  try {
    const result = await LockService.unlockFile(fileId, req.user, force, req);
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: 'Error al liberar bloqueo',
      message: err.message
    });
  }
});

/**
 * @route GET /api/v1/files/:id/diff
 * @desc Comparar dos versiones de un archivo (RF-13)
 */
router.get('/:id/diff', async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const vA = parseInt(req.query.vA, 10);
  const vB = parseInt(req.query.vB, 10);

  if (!vA || !vB) {
    return res.status(400).json({ error: 'Debe especificar los parámetros ?vA=X y ?vB=Y para comparar.' });
  }

  try {
    const comparison = await DiffService.compareVersions(fileId, vA, vB);
    res.json(comparison);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: 'Error al comparar versiones',
      message: err.message
    });
  }
});

/**
 * @route GET /api/v1/files/:id/preview
 * @desc Visualizar vista previa de PDFs, imágenes y texto en navegador (RF-18)
 */
router.get('/:id/preview', async (req, res, next) => {
  const fileId = parseInt(req.params.id, 10);
  const file = await db.queryOne(`
    SELECT f.name, v.storage_path, v.mime_type, v.size_bytes
    FROM files f
    JOIN file_versions v ON f.current_version_id = v.id
    WHERE f.id = ? AND f.is_deleted = 0
  `, [fileId]);

  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  const isPdf = file.mime_type === 'application/pdf';
  const isSafeImage = Boolean(file.mime_type?.startsWith('image/')) && file.mime_type !== 'image/svg+xml';
  const isText = isTextPreviewMime(file.mime_type);
  if (!isPdf && !isSafeImage && !isText) {
    return res.status(415).json({ error: 'La vista previa está disponible para archivos PDF, imágenes y texto plano.' });
  }

  if (!(await ensureBlobReadable(file.storage_path))) {
    return res.status(404).json({
      error: 'Archivo físico no disponible',
      message: 'El contenido físico de este documento no está disponible en el almacenamiento.'
    });
  }

  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'FILE_PREVIEW',
    objectType: 'file', objectId: fileId, detail: { name: file.name }, req
  });
  const previewMimeType = isText ? 'text/plain; charset=utf-8' : file.mime_type;
  streamFile(next, res, file.storage_path, previewMimeType, file.name, file.size_bytes, true);
});

/**
 * @route GET /api/v1/files/:id/comments
 * @desc Listar comentarios de un archivo (RF-15)
 */
router.get('/:id/comments', async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const comments = await db.queryAll(`
    SELECT c.*, u.full_name as author_name, u.username as author_username, v.version_number
    FROM comments c
    JOIN users u ON c.author_id = u.id
    LEFT JOIN versions v ON c.version_id = v.id
    WHERE c.file_id = ?
    ORDER BY c.created_at ASC
  `, [fileId]);

  res.json({ comments });
});

/**
 * @route POST /api/v1/files/:id/comments
 * @desc Agregar comentario a archivo o versión con soporte @menciones (RF-15, RF-17)
 */
router.post('/:id/comments', requireRole('admin', 'editor', 'reviewer'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const { text, version_id } = req.body;

  if (!text || text.trim() === '') {
    return res.status(400).json({ error: 'El contenido del comentario es obligatorio.' });
  }
  const file = await db.queryOne('SELECT name, current_version_id, folder_id FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  const versionId = version_id ? Number(version_id) : null;
  if (version_id && (!Number.isSafeInteger(versionId) ||
      !(await db.queryOne('SELECT id FROM file_versions WHERE id = ? AND file_id = ?', [versionId, fileId])))) {
    return res.status(400).json({ error: 'La versión seleccionada no pertenece a este archivo.' });
  }
  const mentionedUsernames = [...new Set(
    Array.from(text.matchAll(/@([\w.-]+)/g), match => match[1].toLowerCase())
  )];
  const mentionedUsers = mentionedUsernames.length
    ? await db.queryAll(`
        SELECT id, username, email, full_name, role FROM users
        WHERE is_active = 1 AND LOWER(username) = ANY(?)
      `, [mentionedUsernames])
    : [];
  const recipientAccess = await Promise.all(mentionedUsers.map(async user => ({
    user,
    canRead: await PermissionService.canAccess(user, file.folder_id, 'read')
  })));
  const recipients = recipientAccess.filter(result => result.canRead).map(result => result.user);
  const notificationText = `${req.user.full_name} te mencionó en "${file.name}": "${text.trim().slice(0, 240)}"`;
  const comment = await db.transaction(async () => {
    const inserted = await db.execute(`
      INSERT INTO comments (file_id, version_id, author_id, text, mentions)
      VALUES (?, ?, ?, ?, ?)
    `, [fileId, versionId, req.user.id, text.trim(), JSON.stringify(mentionedUsernames)]);

    for (const recipient of recipients) {
      if (Number(recipient.id) === Number(req.user.id)) continue;
      await db.execute(`
        INSERT INTO notifications (recipient_id, type, title, message, file_id)
        VALUES (?, 'comment_mention', 'Te mencionaron en un comentario', ?, ?)
      `, [recipient.id, notificationText, fileId]);
    }
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'COMMENT_CREATE',
      objectType: 'comment', objectId: inserted.lastInsertRowid,
      detail: { fileId, fileName: file.name, versionId, mentions: mentionedUsernames }, req
    });
    return { id: inserted.lastInsertRowid };
  });

  for (const recipient of recipients) {
    if (Number(recipient.id) === Number(req.user.id)) continue;
    EmailService.sendInBackground({
      to: recipient.email,
      subject: `Te mencionaron en ${file.name}`,
      text: `${notificationText}\n\nInicia sesión para ver el comentario y responder.`
    });
  }

  res.status(201).json({
    message: 'Comentario agregado con éxito.',
    comment: {
      id: comment.id,
      fileId,
      version_id: versionId,
      text: text.trim(),
      authorName: req.user.full_name,
      createdAt: new Date().toISOString()
    }
  });
});

/**
 * @route GET /api/v1/files/:id/reviews
 * @desc Consultar las solicitudes y dictámenes de revisión del archivo
 */
router.get('/:id/reviews', async (req, res) => {
  const reviews = await db.queryAll(`
    SELECT r.*, reviewer.full_name AS reviewer_name, reviewer.username AS reviewer_username,
      requester.full_name AS requester_name, v.version_number
    FROM reviews r
    JOIN users reviewer ON reviewer.id = r.reviewer_id
    JOIN users requester ON requester.id = r.requested_by_id
    JOIN file_versions v ON v.id = r.version_id
    WHERE r.file_id = ?
    ORDER BY r.requested_at DESC
  `, [req.params.id]);
  res.json({ reviews });
});

/**
 * @route POST /api/v1/files/:id/reviews
 * @desc Solicitar revisión voluntaria a un Revisor (RF-16)
 */
router.post('/:id/reviews', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const { reviewer_id, observations } = req.body;

  const file = await db.queryOne('SELECT * FROM files WHERE id = ?', [fileId]);
  if (!file) return res.status(404).json({ error: 'Archivo no encontrado' });

  const reviewer = await db.queryOne("SELECT id, username, full_name, email, role FROM users WHERE id = ? AND role = 'reviewer' AND is_active = 1", [reviewer_id]);
  if (!reviewer) {
    return res.status(400).json({ error: 'Seleccione una persona activa con rol de Revisor.' });
  }
  if (!(await PermissionService.canAccess(reviewer, file.folder_id, 'read'))) {
    return res.status(400).json({ error: 'El revisor debe tener acceso de lectura al documento para recibir la solicitud.' });
  }

  const message = `${req.user.full_name} solicita su revisión voluntaria para "${file.name}".`;
  const review = await db.transaction(async () => {
    const insert = await db.execute(`
      INSERT INTO reviews (file_id, version_id, requested_by_id, reviewer_id, status, observations)
      VALUES (?, ?, ?, ?, 'pending', ?)
    `, [fileId, file.current_version_id, req.user.id, reviewer.id, observations?.trim() || '']);
    await db.execute("UPDATE files SET review_status = 'pending' WHERE id = ?", [fileId]);
    await db.execute(`
      INSERT INTO notifications (recipient_id, type, title, message, file_id)
      VALUES (?, 'review_request', 'Nueva solicitud de revisión', ?, ?)
    `, [reviewer.id, message, fileId]);
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'REVIEW_REQUEST',
      objectType: 'review', objectId: insert.lastInsertRowid,
      detail: { fileId, reviewerId: reviewer.id, reviewer: reviewer.full_name }, req
    });
    return { id: insert.lastInsertRowid };
  });
  EmailService.sendInBackground({
    to: reviewer.email,
    subject: `Solicitud de revisión: ${file.name}`,
    text: `${message}\n${observations?.trim() ? `\nObservaciones iniciales: ${observations.trim()}\n` : ''}\nInicia sesión para emitir tu dictamen.`
  });

  res.status(201).json({
    message: 'Solicitud de revisión enviada al revisor.',
    reviewId: review.id
  });
});

/**
 * @route PUT /api/v1/files/:id/reviews/:reviewId
 * @desc Emitir dictamen de revisión: 'reviewed' o 'changes_requested' (RF-16)
 */
router.put('/:id/reviews/:reviewId', requireRole('admin', 'reviewer'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const reviewId = parseInt(req.params.reviewId, 10);
  const { status, observations } = req.body;

  if (!['reviewed', 'changes_requested'].includes(status)) {
    return res.status(400).json({ error: "El estado debe ser 'reviewed' (revisado) o 'changes_requested' (con observaciones)." });
  }

  const review = await db.queryOne('SELECT * FROM reviews WHERE id = ? AND file_id = ?', [reviewId, fileId]);
  if (!review) return res.status(404).json({ error: 'Solicitud de revisión no encontrada' });
  if (req.user.role !== 'admin' && req.user.id !== review.reviewer_id) {
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
      objectType: 'review', objectId: reviewId, detail: { reason: 'Revisor no asignado' }, req
    });
    return res.status(403).json({ error: { code: 'ACCESS_DENIED', message: 'Esta revisión fue asignada a otra persona.' } });
  }
  if (review.status !== 'pending') {
    return res.status(409).json({ error: 'Esta solicitud ya recibió un dictamen.' });
  }

  const resultText = `${req.user.full_name} marcó la revisión como ${status === 'reviewed' ? 'revisada' : 'con observaciones'}.`;
  const requester = await db.queryOne(`
    SELECT u.id, u.email, u.role, f.name AS file_name, f.folder_id
    FROM users u JOIN files f ON f.id = ?
    WHERE u.id = ?
  `, [fileId, review.requested_by_id]);
  const requesterCanRead = requester && await PermissionService.canAccess(requester, requester.folder_id, 'read');
  await db.transaction(async () => {
    await db.execute(`
      UPDATE reviews SET status = ?, observations = ?, reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [status, observations?.trim() || '', reviewId]);
    await db.execute('UPDATE files SET review_status = ? WHERE id = ?', [status, fileId]);
    if (requesterCanRead) {
      await db.execute(`
        INSERT INTO notifications (recipient_id, type, title, message, file_id)
        VALUES (?, 'review_completed', 'Revisión completada', ?, ?)
      `, [review.requested_by_id, resultText, fileId]);
    }
    await logAudit({
      userId: req.user.id, userName: req.user.full_name, action: 'REVIEW_COMPLETE',
      objectType: 'review', objectId: reviewId,
      detail: { fileId, status, observations: observations?.trim() || '' }, req
    });
  });
  if (requesterCanRead && Number(requester.id) !== Number(req.user.id)) {
    EmailService.sendInBackground({
      to: requester.email, subject: `Dictamen de revisión: ${requester.file_name}`,
      text: `${resultText}${observations?.trim() ? `\n\nObservaciones: ${observations.trim()}` : ''}`
    });
  }

  res.json({
    message: `Revisión registrada con estado: ${status}.`,
    status
  });
});

router.post('/:id/follow', async (req, res) => {
  const fileId = Number.parseInt(req.params.id, 10);
  const file = await db.queryOne('SELECT id FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) return res.status(404).json({ error: 'Archivo no encontrado.' });
  await db.execute('INSERT INTO file_followers (file_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING', [fileId, req.user.id]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'FILE_FOLLOW',
    objectType: 'file', objectId: fileId, req
  });
  res.json({ following: true });
});

router.delete('/:id/follow', async (req, res) => {
  const fileId = Number.parseInt(req.params.id, 10);
  const file = await db.queryOne('SELECT id FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) return res.status(404).json({ error: 'Archivo no encontrado.' });
  await db.execute('DELETE FROM file_followers WHERE file_id = ? AND user_id = ?', [fileId, req.user.id]);
  await logAudit({
    userId: req.user.id, userName: req.user.full_name, action: 'FILE_UNFOLLOW',
    objectType: 'file', objectId: fileId, req
  });
  res.json({ following: false });
});

/**
 * @route POST /api/v1/files/:id/share
 * @desc Generar enlace temporal con fecha de vencimiento (RF-20)
 */
router.post('/:id/share', requireRole('admin', 'editor'), async (req, res) => {
  const fileId = parseInt(req.params.id, 10);
  const { hours = 24 } = req.body;

  const file = await db.queryOne('SELECT * FROM files WHERE id = ? AND is_deleted = 0', [fileId]);
  if (!file) return res.status(404).json({ error: 'Archivo no encontrado' });

  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

  await db.execute(`
    INSERT INTO shared_links (token, file_id, version_id, expires_at, created_by_id)
    VALUES (?, ?, ?, ?, ?)
  `, [token, fileId, file.current_version_id, expiresAt, req.user.id]);

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'SHARE_LINK_CREATE',
    objectType: 'shared_link',
    objectId: token,
    detail: { fileId, expiresAt, hours },
    req
  });

  res.json({
    message: 'Enlace de consulta generado exitosamente.',
    token,
    expiresAt,
    shareUrl: `/shared/${token}`
  });
});

export default router;
