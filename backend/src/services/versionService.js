import { db } from '../db/database.js';
import { UploadTransactionService } from './uploadTransactionService.js';
import { StorageService } from './storageService.js';
import { logAudit } from '../middleware/audit.js';

export class VersionService {
  static async createNewFile(options) {
    return UploadTransactionService.createNewFile(options);
  }

  static async addNewVersion(options) {
    return UploadTransactionService.addNewVersion(options);
  }

  static async restoreVersion({ fileId, targetVersionNumber, user, reason = null, req = null }) {
    return db.transaction(async () => {
      const file = await db.queryOne('SELECT * FROM files WHERE id = ? AND is_deleted = 0 FOR UPDATE', [fileId]);
      if (!file) {
        const error = new Error('Archivo no encontrado.');
        error.statusCode = 404;
        throw error;
      }
      const targetVersion = await db.queryOne(
        'SELECT * FROM file_versions WHERE file_id = ? AND version_number = ?',
        [fileId, targetVersionNumber]
      );
      if (!targetVersion) {
        const error = new Error(`La versión ${targetVersionNumber} no existe en este archivo.`);
        error.statusCode = 404;
        throw error;
      }

      const integrityOk = await StorageService.verifyIntegrity(targetVersion.storage_path, targetVersion.sha256_hash);
      if (!integrityOk) throw new Error('La integridad del archivo guardado no coincide con su hash SHA-256.');
      const next = await db.queryOne('SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM file_versions WHERE file_id = ?', [fileId]);
      const versionNumber = Number(next.next);
      const comment = reason?.trim()
        ? `Restaurado desde versión ${targetVersionNumber}: ${reason.trim()}`
        : `Restaurado desde versión ${targetVersionNumber}`;
      const inserted = await db.execute(`
        INSERT INTO file_versions
          (file_id, version_number, author_id, comment, size_bytes, sha256_hash, storage_path, mime_type, extension, extracted_text)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [fileId, versionNumber, user.id, comment, targetVersion.size_bytes, targetVersion.sha256_hash,
        targetVersion.storage_path, targetVersion.mime_type, targetVersion.extension, targetVersion.extracted_text || '']);
      await db.execute('UPDATE files SET current_version_id = ?, updated_at = NOW() WHERE id = ?', [inserted.lastInsertRowid, fileId]);
      await logAudit({
        userId: user.id, userName: user.full_name, action: 'VERSION_RESTORE',
        objectType: 'file', objectId: fileId,
        detail: { sourceVersion: targetVersionNumber, restoredAsVersion: versionNumber, sha256: targetVersion.sha256_hash }, req
      });
      return {
        fileId, newVersionNumber: versionNumber, restoredFromVersion: targetVersionNumber,
        versionId: inserted.lastInsertRowid,
        message: `La versión ${targetVersionNumber} se restauró como la nueva versión ${versionNumber}.`
      };
    });
  }

  static async getVersionHistory(fileId) {
    return db.queryAll(`
      SELECT v.id, v.version_number, v.comment, v.size_bytes, v.sha256_hash, v.mime_type,
        v.extension, v.created_at, u.id AS author_id, u.full_name AS author_name,
        u.username AS author_username, CASE WHEN f.current_version_id = v.id THEN 1 ELSE 0 END AS is_current
      FROM file_versions v LEFT JOIN users u ON u.id = v.author_id
      JOIN files f ON f.id = v.file_id
      WHERE v.file_id = ? ORDER BY v.version_number DESC
    `, [fileId]);
  }
}
