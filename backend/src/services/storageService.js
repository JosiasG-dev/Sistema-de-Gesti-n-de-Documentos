import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config/index.js';
import { db } from '../db/database.js';

export class StorageService {
  static computeSha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  static async saveFile(buffer, originalFilename = 'file.bin') {
    const temporary = path.join(config.storageTempDir, `${crypto.randomUUID()}.upload`);
    await fsp.mkdir(config.storageTempDir, { recursive: true });
    await fsp.writeFile(temporary, buffer, { flag: 'wx' });
    const sha256 = this.computeSha256(buffer);
    const target = this.getFilePath(sha256);
    await fsp.mkdir(config.storageDir, { recursive: true });
    let isDeduplicated = false;
    try {
      await fsp.copyFile(temporary, target, fs.constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      isDeduplicated = true;
    } finally {
      await fsp.unlink(temporary).catch(() => {});
    }
    return {
      sha256,
      storagePath: sha256,
      sizeBytes: buffer.length,
      isDeduplicated,
      extension: path.extname(originalFilename).slice(1).toLowerCase() || 'bin'
    };
  }

  static getFilePath(storagePath) {
    if (!/^[a-f0-9]{64}$/.test(storagePath)) {
      throw new Error('Invalid content-addressed storage key.');
    }
    return path.join(config.storageDir, storagePath);
  }

  static createReadStream(storagePath) {
    return fs.createReadStream(this.getFilePath(storagePath));
  }

  static async removeIfUnreferenced(sha256) {
    const filePath = this.getFilePath(sha256);
    let quarantinedPath = null;
    try {
      const removed = await db.transaction(async () => {
        await db.queryOne('SELECT pg_advisory_xact_lock(hashtext(?))', [sha256]);
        const referenced = await db.queryOne('SELECT 1 FROM file_versions WHERE sha256_hash = ? LIMIT 1', [sha256]);
        if (referenced) return false;
        const quarantine = path.join(config.storageTempDir, `${sha256}.${crypto.randomUUID()}.orphan`);
        try {
          await fsp.rename(filePath, quarantine);
          quarantinedPath = quarantine;
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        return true;
      });
      if (quarantinedPath) await fsp.unlink(quarantinedPath);
      return removed;
    } catch (error) {
      if (quarantinedPath) {
        await fsp.rename(quarantinedPath, filePath).catch(restoreError => {
          if (restoreError.code !== 'ENOENT') {
            console.error(`[Storage] Could not restore quarantined binary ${sha256}:`, restoreError);
          }
        });
      }
      throw error;
    }
  }

  static async getFileBuffer(storagePath) {
    return fsp.readFile(this.getFilePath(storagePath));
  }

  static async verifyIntegrity(storagePath, expectedHash) {
    const hash = crypto.createHash('sha256');
    for await (const chunk of this.createReadStream(storagePath)) hash.update(chunk);
    return hash.digest('hex') === expectedHash;
  }
}
