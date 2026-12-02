import express from 'express';
import { BackupService } from '../services/backupService.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { db } from '../db/database.js';
import { logAudit } from '../middleware/audit.js';

const router = express.Router();
router.use(authenticate, requireRole('admin'));

/**
 * @route GET /api/v1/backups
 * @desc Listar historial de respaldos (RF-21, Sec 7.3)
 */
router.get('/', async (req, res) => {
  const backups = await BackupService.listBackups();
  res.json({ backups });
});

/**
 * @route POST /api/v1/backups
 * @desc Ejecutar respaldo manual del sistema (base de datos + archivos físicos sincronizados)
 */
router.post('/', async (req, res) => {
  try {
    const result = await BackupService.createBackup(req.user, false, req);
    res.status(201).json({
      message: 'Respaldo generado exitosamente.',
      backup: result
    });
  } catch (err) {
    res.status(500).json({
      error: 'Error al generar respaldo',
      message: err.message
    });
  }
});

/**
 * @route POST /api/v1/backups/:id/restore
 * @desc Restaurar sistema completo a partir de un respaldo (RF-21, Acceptance Criterion 7)
 */
router.post('/:id/restore', async (req, res) => {
  const backupId = parseInt(req.params.id, 10);

  try {
    const result = await BackupService.restoreBackup(backupId, req.user, req);
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: 'Error al restaurar respaldo',
      message: err.message
    });
  }
});

/**
 * @route GET /api/v1/backups/:id/download
 * @desc Descargar archivo ZIP del respaldo
 */
router.get('/:id/download', async (req, res, next) => {
  const backupId = parseInt(req.params.id, 10);
  const backup = await db.queryOne("SELECT * FROM backups WHERE id = ? AND status = 'success'", [backupId]);

  if (!backup) {
    return res.status(404).json({ error: 'Respaldo no encontrado' });
  }
  await logAudit({
    userId: req.user.id, userName: req.user.full_name,
    action: 'BACKUP_DOWNLOAD', objectType: 'backup', objectId: backup.id, req
  });
  res.download(backup.file_path, backup.filename, error => {
    if (error && !res.headersSent) next(error);
    else if (error) res.destroy(error);
  });
});

export default router;
