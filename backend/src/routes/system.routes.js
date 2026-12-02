import express from 'express';
import { db } from '../db/database.js';
import { config } from '../config/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = express.Router();
router.use(authenticate, requireRole('admin'));

/**
 * @route GET /api/v1/system/config
 * @desc Consultar configuración operativa del sistema y resumen administrativo (solo Admin)
 */
router.get('/config', async (_req, res) => {
  const [
    usersRow,
    activeUsersRow,
    foldersRow,
    filesRow,
    versionsRow,
    backupsRow,
    auditRow,
    roleCounts,
    recentActivity,
    recentFiles,
    latestBackup
  ] = await Promise.all([
    db.queryOne('SELECT COUNT(*)::int AS count FROM users'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM users WHERE is_active = 1'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM folders WHERE is_deleted = 0'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM files WHERE is_deleted = 0'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM file_versions'),
    db.queryOne("SELECT COUNT(*)::int AS count FROM backups WHERE status = 'success'"),
    db.queryOne('SELECT COUNT(*)::int AS count FROM audit_logs'),
    db.queryAll(`
      SELECT role, COUNT(*)::int AS total, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END)::int AS active
      FROM users
      GROUP BY role
      ORDER BY role ASC
    `),
    db.queryAll(`
      SELECT id, user_name, action, object_type, object_id, created_at, detail
      FROM audit_logs
      ORDER BY created_at DESC, id DESC
      LIMIT 8
    `),
    db.queryAll(`
      SELECT f.id, f.name, f.updated_at, f.review_status, fol.name AS folder_name,
             v.version_number, v.size_bytes, u.full_name AS author_name
      FROM files f
      LEFT JOIN folders fol ON f.folder_id = fol.id
      LEFT JOIN file_versions v ON f.current_version_id = v.id
      LEFT JOIN users u ON v.author_id = u.id
      WHERE f.is_deleted = 0
      ORDER BY f.updated_at DESC, f.id DESC
      LIMIT 8
    `),
    db.queryOne(`
      SELECT b.id, b.filename, b.size_bytes, b.status, b.created_at, u.full_name AS created_by_name
      FROM backups b
      LEFT JOIN users u ON b.created_by_id = u.id
      ORDER BY b.created_at DESC, b.id DESC
      LIMIT 1
    `)
  ]);

  res.json({
    configuration: {
      environment: config.nodeEnv,
      maxFileSizeMb: Math.round(config.maxFileSizeBytes / (1024 * 1024)),
      lockTimeoutMinutes: config.lockTimeoutMinutes,
      trashRetentionDays: config.trashRetentionDays,
      sessionDuration: config.jwtExpiresIn,
      databaseEngine: 'PostgreSQL',
      storageMode: 'SHA-256 (deduplicado por contenido)',
      smtpConfigured: Boolean(config.smtp.host)
    },
    summary: {
      totalUsers: usersRow?.count ?? 0,
      activeUsers: activeUsersRow?.count ?? 0,
      activeFolders: foldersRow?.count ?? 0,
      activeFiles: filesRow?.count ?? 0,
      totalVersions: versionsRow?.count ?? 0,
      successfulBackups: backupsRow?.count ?? 0,
      totalAuditLogs: auditRow?.count ?? 0
    },
    roleBreakdown: roleCounts || [],
    recentActivity: recentActivity || [],
    recentFiles: recentFiles || [],
    latestBackup: latestBackup || null
  });
});

export default router;
