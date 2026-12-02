import { db } from '../db/database.js';
import { StorageService } from './storageService.js';

export class DiffService {
  /**
   * Compares two versions of a file (RF-13).
   * Compares metadata for all file types; generates line diff for plain text files.
   */
  static async compareVersions(fileId, versionNumA, versionNumB) {
    const vA = await db.queryOne(`
      SELECT v.*, u.full_name as author_name 
      FROM versions v 
      LEFT JOIN users u ON v.author_id = u.id 
      WHERE v.file_id = ? AND v.version_number = ?
    `, [fileId, versionNumA]);

    const vB = await db.queryOne(`
      SELECT v.*, u.full_name as author_name 
      FROM versions v 
      LEFT JOIN users u ON v.author_id = u.id 
      WHERE v.file_id = ? AND v.version_number = ?
    `, [fileId, versionNumB]);

    if (!vA || !vB) {
      const err = new Error('Una o ambas versiones no existen para este archivo.');
      err.statusCode = 404;
      throw err;
    }

    const metadataDiff = {
      versionA: {
        number: vA.version_number,
        author: vA.author_name,
        date: vA.created_at,
        comment: vA.comment,
        sizeBytes: vA.size_bytes,
        sha256: vA.sha256_hash
      },
      versionB: {
        number: vB.version_number,
        author: vB.author_name,
        date: vB.created_at,
        comment: vB.comment,
        sizeBytes: vB.size_bytes,
        sha256: vB.sha256_hash
      },
      sizeDifferenceBytes: vB.size_bytes - vA.size_bytes,
      isIdenticalContent: vA.sha256_hash === vB.sha256_hash
    };

    const textExtensions = ['txt', 'md', 'json', 'csv', 'xml', 'html', 'js', 'ts', 'css', 'py', 'sql', 'log'];
    const isText = (vA.mime_type?.startsWith('text/') || textExtensions.includes(vA.extension?.toLowerCase())) &&
                   (vB.mime_type?.startsWith('text/') || textExtensions.includes(vB.extension?.toLowerCase()));

    let contentDiff = null;

    if (isText) {
      try {
        const textA = (await StorageService.getFileBuffer(vA.storage_path)).toString('utf8');
        const textB = (await StorageService.getFileBuffer(vB.storage_path)).toString('utf8');

        contentDiff = this.computeLineDiff(textA, textB);
      } catch (err) {
        console.error('Error computing text diff:', err);
      }
    }

    return {
      fileId,
      metadataDiff,
      isText,
      contentDiff
    };
  }

  /**
   * Computes a simple unified line difference between two text strings.
   */
  static computeLineDiff(textA, textB) {
    const linesA = textA.split(/\r?\n/);
    const linesB = textB.split(/\r?\n/);

    const diff = [];
    const maxLines = Math.max(linesA.length, linesB.length);

    // Simple LCS or line comparison
    let i = 0;
    let j = 0;

    while (i < linesA.length || j < linesB.length) {
      const lineA = linesA[i];
      const lineB = linesB[j];

      if (lineA === lineB) {
        diff.push({ type: 'unchanged', text: lineA, lineNumA: i + 1, lineNumB: j + 1 });
        i++;
        j++;
      } else if (i < linesA.length && !linesB.slice(j).includes(lineA)) {
        diff.push({ type: 'removed', text: lineA, lineNumA: i + 1, lineNumB: null });
        i++;
      } else if (j < linesB.length && !linesA.slice(i).includes(lineB)) {
        diff.push({ type: 'added', text: lineB, lineNumA: null, lineNumB: j + 1 });
        j++;
      } else {
        // Mismatch - mark removed from A and added from B
        if (i < linesA.length) {
          diff.push({ type: 'removed', text: lineA, lineNumA: i + 1, lineNumB: null });
          i++;
        }
        if (j < linesB.length) {
          diff.push({ type: 'added', text: lineB, lineNumA: null, lineNumB: j + 1 });
          j++;
        }
      }
    }

    return diff;
  }
}
