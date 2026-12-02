import { db } from '../db/database.js';
import { config } from '../config/index.js';
import { logAudit } from '../middleware/audit.js';

export class LockService {
  static async isLockActive(file) {
    if (!file.is_locked) return false;
    if (file.locked_expires_at && new Date(file.locked_expires_at).getTime() <= Date.now()) {
      await db.execute(`
        UPDATE files SET is_locked = 0, locked_by = NULL, locked_by_id = NULL,
          locked_at = NULL, locked_expires_at = NULL
        WHERE id = ? AND locked_expires_at <= NOW()
      `, [file.id]);
      return false;
    }
    return true;
  }

  static async lockFile(fileId, user, req = null) {
    return db.transaction(async () => {
      const file = await db.queryOne(`
        SELECT f.*, u.full_name AS locked_by_name, u.username AS locked_by_username
        FROM files f LEFT JOIN users u ON u.id = f.locked_by
        WHERE f.id = ? AND f.is_deleted = 0
        FOR UPDATE OF f
      `, [fileId]);
      if (!file) {
        const error = new Error('Archivo no encontrado.');
        error.statusCode = 404;
        throw error;
      }

      const stillLocked = file.is_locked && file.locked_expires_at &&
        new Date(file.locked_expires_at).getTime() > Date.now();
      if (stillLocked && Number(file.locked_by) !== Number(user.id)) {
        const lockedBy = file.locked_by_name || file.locked_by_username || 'otro usuario';
        const error = new Error(`El archivo está bloqueado para edición por '${lockedBy}'.`);
        error.statusCode = 409;
        error.lockedBy = lockedBy;
        error.lockedAt = file.locked_at;
        throw error;
      }

      const updated = await db.queryOne(`
        UPDATE files
        SET is_locked = 1, locked_by = ?, locked_by_id = ?, locked_at = NOW(),
          locked_expires_at = NOW() + (? * INTERVAL '1 minute'), updated_at = NOW()
        WHERE id = ? RETURNING locked_at, locked_expires_at
      `, [user.id, user.id, config.lockTimeoutMinutes, fileId]);
      await logAudit({
        userId: user.id, userName: user.full_name, action: stillLocked ? 'FILE_LOCK_RENEW' : 'FILE_LOCK',
        objectType: 'file', objectId: fileId, detail: { fileName: file.name, expiresAt: updated.locked_expires_at }, req
      });
      return { success: true, message: stillLocked ? 'Bloqueo renovado correctamente.' : 'Archivo bloqueado para edición.', fileId, ...updated };
    });
  }

  static async unlockFile(fileId, user, force = false, req = null) {
    return db.transaction(async () => {
      const file = await db.queryOne(`
        SELECT f.*, u.full_name AS locked_by_name
        FROM files f LEFT JOIN users u ON u.id = f.locked_by
        WHERE f.id = ? FOR UPDATE OF f
      `, [fileId]);
      if (!file) {
        const error = new Error('Archivo no encontrado.');
        error.statusCode = 404;
        throw error;
      }
      if (!file.is_locked) return { success: true, message: 'El archivo no está bloqueado.' };
      const owner = Number(file.locked_by) === Number(user.id);
      const admin = user.role === config.roles.ADMIN;
      if (!owner && (!admin || !force)) {
        const error = new Error('Solo quien bloqueó el archivo o un Administrador puede liberarlo.');
        error.statusCode = 403;
        throw error;
      }
      await db.execute(`
        UPDATE files SET is_locked = 0, locked_by = NULL, locked_by_id = NULL,
          locked_at = NULL, locked_expires_at = NULL, updated_at = NOW() WHERE id = ?
      `, [fileId]);
      await logAudit({
        userId: user.id, userName: user.full_name,
        action: owner ? 'FILE_UNLOCK' : 'FILE_UNLOCK_FORCED',
        objectType: 'file', objectId: fileId,
        detail: { fileName: file.name, previousLocker: file.locked_by_name }, req
      });
      return { success: true, message: owner ? 'Bloqueo liberado correctamente.' : 'El Administrador liberó el bloqueo.' };
    });
  }

  static async releaseExpiredLocks() {
    return db.transaction(async () => {
      const expired = await db.queryAll(`
        SELECT id, name, locked_by FROM files
        WHERE is_locked = 1 AND locked_expires_at <= NOW()
        FOR UPDATE SKIP LOCKED
      `);
      if (!expired.length) return 0;
      const ids = expired.map(file => file.id);
      await db.execute(`
        UPDATE files SET is_locked = 0, locked_by = NULL, locked_by_id = NULL,
          locked_at = NULL, locked_expires_at = NULL
        WHERE id = ANY(?)
      `, [ids]);
      for (const file of expired) {
        await logAudit({
          userName: 'Sistema (Tarea Automática)', action: 'FILE_UNLOCK_EXPIRED',
          objectType: 'file', objectId: file.id,
          detail: { fileName: file.name, reason: 'Expiró el tiempo de bloqueo' }
        });
      }
      return expired.length;
    });
  }
}
