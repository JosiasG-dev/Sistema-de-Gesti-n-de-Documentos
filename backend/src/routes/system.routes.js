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
  const [usersRow, activeUsersRow, foldersRow, filesRow, versionsRow, backupsRow, auditRow] = await Promise.all([
    db.queryOne('SELECT COUNT(*)::int AS count FROM users'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM users WHERE is_active = 1'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM folders WHERE is_deleted = 0'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM files WHERE is_deleted = 0'),
    db.queryOne('SELECT COUNT(*)::int AS count FROM file_versions'),
    db.queryOne("SELECT COUNT(*)::int AS count FROM backups WHERE status = 'success'"),
    db.queryOne('SELECT COUNT(*)::int AS count FROM audit_logs')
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
    }
  });
});

export default router;
