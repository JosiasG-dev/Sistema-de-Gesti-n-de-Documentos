import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileTypeFromFile } from 'file-type';
import { db } from '../db/database.js';
import { config } from '../config/index.js';
import { StorageService } from './storageService.js';
import { LockService } from './lockService.js';
import { logAudit } from '../middleware/audit.js';
import { EmailService } from './emailService.js';
import { PermissionService } from './permissionService.js';
import { ContentExtractionService } from './contentExtractionService.js';

const MIME_EXTENSIONS = new Map([
  ['application/pdf', ['pdf']], ['image/png', ['png']], ['image/jpeg', ['jpg', 'jpeg']],
  ['image/gif', ['gif']], ['image/webp', ['webp']], ['image/tiff', ['tif', 'tiff']],
  ['image/bmp', ['bmp']], ['image/x-icon', ['ico']], ['application/zip', ['zip']],
  ['application/gzip', ['gz']], ['application/x-tar', ['tar']],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ['docx']],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ['xlsx']],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', ['pptx']],
  ['application/msword', ['doc']], ['application/vnd.ms-excel', ['xls']],
  ['application/vnd.ms-powerpoint', ['ppt']], ['application/octet-stream', ['bin']]
]);
const TEXT_TYPES = new Map([
  ['txt', 'text/plain'], ['md', 'text/markdown'], ['csv', 'text/csv'],
  ['json', 'application/json'], ['xml', 'application/xml'], ['html', 'text/html'],
  ['css', 'text/css'], ['js', 'text/javascript'], ['ts', 'text/typescript'],
  ['py', 'text/x-python'], ['sql', 'application/sql'], ['log', 'text/plain']
]);

async function hashFile(filePath) {
  const hash = crypto.createHash('sha256');
  let sizeBytes = 0;
  for await (const chunk of fs.createReadStream(filePath)) {
    sizeBytes += chunk.length;
    hash.update(chunk);
  }
  return { sha256: hash.digest('hex'), sizeBytes };
}

async function inspectFile(filePath, filename) {
  const extension = path.extname(filename).slice(1).toLowerCase();
  if (!extension) {
    const error = new Error('El archivo debe tener una extensión válida.');
    error.statusCode = 415;
    throw error;
  }

  if (TEXT_TYPES.has(extension)) {
    const handle = await fsp.open(filePath, 'r');
    const header = Buffer.alloc(8192);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    await handle.close();
    const sample = header.subarray(0, bytesRead);
    if (sample.includes(0)) {
      const error = new Error('El contenido no coincide con un archivo de texto válido.');
      error.statusCode = 415;
      throw error;
    }
    return { extension, mimeType: TEXT_TYPES.get(extension) };
  }

  const detected = await fileTypeFromFile(filePath);
  if (!detected || !MIME_EXTENSIONS.has(detected.mime) ||
      !MIME_EXTENSIONS.get(detected.mime).includes(extension)) {
    const error = new Error('El tipo real del archivo no coincide con su extensión o no está permitido.');
    error.statusCode = 415;
    throw error;
  }
  return { extension, mimeType: detected.mime };
}

async function stageBuffer(buffer) {
  await fsp.mkdir(config.storageTempDir, { recursive: true });
  const stagedPath = path.join(config.storageTempDir, `${crypto.randomUUID()}.upload`);
  await fsp.writeFile(stagedPath, buffer, { flag: 'wx' });
  return stagedPath;
}

function isWithinDirectory(filePath, directory) {
  const relativePath = path.relative(path.resolve(directory), path.resolve(filePath));
  return relativePath !== '' && relativePath !== '..' &&
    !relativePath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativePath);
}

export class UploadTransactionService {
  static async createNewFile({ name, folderId = null, sourcePath, buffer, user, comment, req = null }) {
    return this.#commit({ name, folderId, sourcePath, buffer, user, comment, req });
  }

  static async addNewVersion({ fileId, sourcePath, buffer, user, comment, originalFilename, req = null }) {
    return this.#commit({ fileId, sourcePath, buffer, user, comment, originalFilename, req });
  }

  static async #commit(options) {
    const { fileId, name, folderId = null, user, req = null } = options;
    const comment = typeof options.comment === 'string' ? options.comment.trim() : '';
    if (!comment) {
      const error = new Error('El comentario del cambio es obligatorio.');
      error.statusCode = 400;
      throw error;
    }

    let tempPath = options.sourcePath;
    let createdTemp = false;
    let finalPath;
    let createdBinary = false;

    try {
      if (!tempPath) {
        if (!Buffer.isBuffer(options.buffer)) throw new Error('Se requiere un archivo temporal para procesar la subida.');
        tempPath = await stageBuffer(options.buffer);
        createdTemp = true;
      }

      let filename = options.originalFilename || name;
      if (!filename && fileId != null) {
        const existingFile = await db.queryOne(
          'SELECT name FROM files WHERE id = ? AND is_deleted = 0',
          [fileId]
        );
        if (!existingFile) {
          const error = new Error('El archivo no existe o fue eliminado.');
          error.statusCode = 404;
          throw error;
        }
        filename = existingFile.name;
      }
      const [integrity, detected] = await Promise.all([
        hashFile(tempPath),
        inspectFile(tempPath, filename)
      ]);
      const extractedText = await ContentExtractionService.extract(tempPath, detected.extension);
      if (integrity.sizeBytes > config.maxFileSizeBytes) {
        const error = new Error('El archivo excede el límite de tamaño permitido.');
        error.statusCode = 413;
        throw error;
      }

      const storagePath = integrity.sha256;
      finalPath = StorageService.getFilePath(storagePath);
      await fsp.mkdir(config.storageDir, { recursive: true });

      const result = await db.transaction(async () => {
        await db.queryOne('SELECT pg_advisory_xact_lock(hashtext(?))', [integrity.sha256]);
        try {
          await fsp.copyFile(tempPath, finalPath, fs.constants.COPYFILE_EXCL);
          createdBinary = true;
        } catch (error) {
          if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
          if (!(await StorageService.verifyIntegrity(storagePath, integrity.sha256))) {
            throw new Error('El binario existente no coincide con su hash SHA-256; se detuvo la deduplicación.');
          }
        }
        await fsp.unlink(tempPath);
        tempPath = null;

        let file;
        let versionNumber;
        if (fileId == null) {
          const inserted = await db.execute(`
            INSERT INTO files (name, folder_id, is_locked, review_status, is_deleted)
            VALUES (?, ?, 0, 'none', 0)
          `, [name, folderId]);
          file = { id: inserted.lastInsertRowid, name };
          versionNumber = 1;
        } else {
          file = await db.queryOne(`
            SELECT f.*, u.full_name AS locked_by_name
            FROM files f LEFT JOIN users u ON u.id = f.locked_by
            WHERE f.id = ? AND f.is_deleted = 0
            FOR UPDATE OF f
          `, [fileId]);
          if (!file) {
            const error = new Error('El archivo no existe o fue eliminado.');
            error.statusCode = 404;
            throw error;
          }
          if (await LockService.isLockActive(file) && Number(file.locked_by) !== Number(user.id) && user.role !== 'admin') {
            const error = new Error(`El archivo está bloqueado para edición por '${file.locked_by_name || 'otro usuario'}'.`);
            error.statusCode = 409;
            throw error;
          }
          const next = await db.queryOne('SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM file_versions WHERE file_id = ?', [fileId]);
          versionNumber = Number(next.next);
        }

        const version = await db.execute(`
          INSERT INTO file_versions
            (file_id, version_number, author_id, comment, size_bytes, sha256_hash, storage_path, mime_type, extension, extracted_text)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [file.id, versionNumber, user.id, comment, integrity.sizeBytes, integrity.sha256, storagePath, detected.mimeType, detected.extension, extractedText]);

        await db.execute(`
          UPDATE files SET current_version_id = ?, is_locked = 0, locked_by = NULL,
            locked_by_id = NULL, locked_at = NULL, locked_expires_at = NULL, updated_at = NOW()
          WHERE id = ?
        `, [version.lastInsertRowid, file.id]);

        await logAudit({
          userId: user.id,
          userName: user.full_name,
          action: fileId == null ? 'FILE_UPLOAD' : 'VERSION_NEW',
          objectType: 'file',
          objectId: file.id,
          detail: { version: versionNumber, sizeBytes: integrity.sizeBytes, sha256: integrity.sha256, comment },
          req
        });

        const potentialFollowers = fileId == null ? [] : await db.queryAll(`
          SELECT u.id, u.email, u.role FROM file_followers ff
          JOIN users u ON u.id = ff.user_id
          WHERE ff.file_id = ? AND ff.user_id <> ? AND u.is_active = 1
        `, [file.id, user.id]);
        const followers = [];
        for (const follower of potentialFollowers) {
          if (await PermissionService.canAccess(follower, file.folder_id, 'read')) followers.push(follower);
        }
        for (const follower of followers) {
          await db.execute(`
            INSERT INTO notifications (recipient_id, type, title, message, file_id)
            VALUES (?, 'followed_file_updated', 'Un documento que sigues cambió', ?, ?)
          `, [follower.id, `Se publicó la versión ${versionNumber} de "${file.name}".`, file.id]);
        }

        return {
          fileId: file.id,
          versionId: version.lastInsertRowid,
          versionNumber,
          name: file.name,
          sha256: integrity.sha256,
          sizeBytes: integrity.sizeBytes,
          comment,
          mimeType: detected.mimeType,
          extension: detected.extension,
          message: `Versión ${versionNumber} creada y publicada correctamente.`,
          followers
        };
      });
      for (const follower of result.followers) {
        EmailService.sendInBackground({
          to: follower.email,
          subject: `Se actualizó el documento ${result.name}`,
          text: `Se publicó la versión ${result.versionNumber} de "${result.name}". Inicia sesión para consultar el historial.`
        });
      }
      const { followers: _followers, ...publicResult } = result;
      return publicResult;
    } catch (error) {
      if (createdBinary && finalPath) {
        await StorageService.removeIfUnreferenced(path.basename(finalPath)).catch(cleanupError => {
          console.error('[Storage] Failed to remove unreferenced upload after rollback:', cleanupError);
        });
      }
      throw error;
    } finally {
      if (tempPath && (createdTemp || isWithinDirectory(tempPath, config.storageTempDir))) {
        await fsp.unlink(tempPath).catch(error => {
          if (error.code !== 'ENOENT') console.error('[Storage] Failed to remove temporary upload:', error);
        });
      }
    }
  }
}
