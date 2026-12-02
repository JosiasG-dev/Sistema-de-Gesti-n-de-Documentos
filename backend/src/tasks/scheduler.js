import cron from 'node-cron';
import { db } from '../db/database.js';
import { config } from '../config/index.js';
import { LockService } from '../services/lockService.js';
import { BackupService } from '../services/backupService.js';
import { StorageService } from '../services/storageService.js';
import { logAudit } from '../middleware/audit.js';

export class TaskScheduler {
  static start() {
    console.log('[Scheduler] Iniciando tareas automáticas programadas...');
    cron.schedule('*/5 * * * *', async () => {
      try {
        const released = await LockService.releaseExpiredLocks();
        if (released) console.log(`[Scheduler] Se liberaron ${released} bloqueos expirados.`);
      } catch (error) {
        console.error('[Scheduler] Error al liberar bloqueos:', error);
      }
    });
    cron.schedule('0 3 * * *', async () => {
      try {
        await this.purgeExpiredTrash();
      } catch (error) {
        console.error('[Scheduler] Error al purgar papelera:', error);
      }
    });
    cron.schedule('0 2 * * *', async () => {
      try {
        await BackupService.createBackup(null, true);
      } catch (error) {
        console.error('[Scheduler] Error en respaldo automático:', error);
      }
    });
  }

  static async purgeExpiredTrash() {
    const expiredFiles = await db.queryAll(`
      SELECT id, name FROM files
      WHERE is_deleted = 1 AND deleted_at <= NOW() - (? * INTERVAL '1 day')
    `, [config.trashRetentionDays]);
    const expiredFolders = await db.queryAll(`
      SELECT id, name FROM folders
      WHERE is_deleted = 1 AND deleted_at <= NOW() - (? * INTERVAL '1 day')
    `, [config.trashRetentionDays]);

    const folderIds = expiredFolders.map(folder => folder.id);
    const nestedFiles = folderIds.length
      ? await db.queryAll('SELECT id, name FROM files WHERE folder_id = ANY(?)', [folderIds])
      : [];
    const fileIds = [...new Set([...expiredFiles, ...nestedFiles].map(file => file.id))];
    const hashes = fileIds.length
      ? await db.queryAll('SELECT DISTINCT sha256_hash FROM file_versions WHERE file_id = ANY(?)', [fileIds])
      : [];

    await db.transaction(async () => {
      if (fileIds.length) await db.execute('DELETE FROM files WHERE id = ANY(?)', [fileIds]);
      if (folderIds.length) await db.execute('DELETE FROM folders WHERE id = ANY(?)', [folderIds]);
      for (const file of expiredFiles) {
        await logAudit({
          userName: 'Sistema (Depuración Automática)', action: 'TRASH_PURGE_EXPIRED',
          objectType: 'file', objectId: file.id,
          detail: { fileName: file.name, retentionDays: config.trashRetentionDays }
        });
      }
      for (const folder of expiredFolders) {
        await logAudit({
          userName: 'Sistema (Depuración Automática)', action: 'TRASH_PURGE_EXPIRED',
          objectType: 'folder', objectId: folder.id,
          detail: { folderName: folder.name, retentionDays: config.trashRetentionDays }
        });
      }
    });
    for (const { sha256_hash: hash } of hashes) await StorageService.removeIfUnreferenced(hash);
    return fileIds.length + folderIds.length;
  }
}
