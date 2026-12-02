import { db } from '../db/database.js';
import { config } from '../config/index.js';

const LEVEL = { read: 1, write: 2, admin: 3 };
const ROLE_LEVEL = {
  [config.roles.ADMIN]: 3,
  [config.roles.EDITOR]: 2,
  [config.roles.REVIEWER]: 1,
  [config.roles.READER]: 1
};

export class PermissionService {
  static async resolveFolderCapabilities(user, folderId) {
    if (user.role === config.roles.ADMIN) {
      return { accessLevel: 'admin', canDownloadHistory: true };
    }
    if (!folderId) {
      return {
        accessLevel: ROLE_LEVEL[user.role] >= 2 ? 'write' : 'read',
        canDownloadHistory: true
      };
    }

    const hierarchy = await db.queryAll(`
      WITH RECURSIVE folder_tree AS (
        SELECT id, parent_id, 0 AS depth FROM folders WHERE id = ?
        UNION ALL
        SELECT parent.id, parent.parent_id, child.depth + 1
        FROM folders parent JOIN folder_tree child ON child.parent_id = parent.id
      )
      SELECT p.access_level, p.user_id, p.role, p.can_download_history, ft.depth, f.owner_id
      FROM folder_tree ft
      JOIN folders f ON f.id = ft.id
      LEFT JOIN permissions p ON p.folder_id = ft.id
      ORDER BY ft.depth ASC
    `, [folderId]);

    if (hierarchy.length === 0) {
      const base = ROLE_LEVEL[user.role] || 0;
      return {
        accessLevel: Object.keys(LEVEL).find(level => LEVEL[level] === base) || null,
        canDownloadHistory: base > 0
      };
    }

    const matching = hierarchy.filter(permission =>
      Number(permission.owner_id) === Number(user.id) ||
      (permission.access_level && (
        Number(permission.user_id) === Number(user.id) || permission.role === user.role
      ))
    );

    if (!matching.length) {
      if (hierarchy.some(permission => permission.access_level)) {
        return { accessLevel: null, canDownloadHistory: false };
      }
      const base = ROLE_LEVEL[user.role] || 0;
      return {
        accessLevel: Object.keys(LEVEL).find(level => LEVEL[level] === base) || null,
        canDownloadHistory: base > 0
      };
    }

    const maxGrant = Math.max(...matching.map(permission =>
      Number(permission.owner_id) === Number(user.id) ? LEVEL.admin : LEVEL[permission.access_level] || 0
    ));
    const accessLevel = Object.keys(LEVEL).find(level => LEVEL[level] === maxGrant) || null;

    let canDownloadHistory = false;
    if (matching.some(permission => Number(permission.owner_id) === Number(user.id))) {
      canDownloadHistory = true;
    } else if (maxGrant >= LEVEL.write) {
      canDownloadHistory = true;
    } else {
      const userGrants = matching.filter(permission => Number(permission.user_id) === Number(user.id));
      const effectiveSet = userGrants.length ? userGrants : matching;
      canDownloadHistory = effectiveSet.some(permission =>
        permission.can_download_history === undefined || Number(permission.can_download_history) !== 0
      );
    }

    return { accessLevel, canDownloadHistory };
  }

  static async resolveFolderAccess(user, folderId) {
    const { accessLevel } = await this.resolveFolderCapabilities(user, folderId);
    return accessLevel;
  }

  static async canAccess(user, folderId, requiredLevel) {
    const access = await this.resolveFolderAccess(user, folderId);
    return Boolean(access && LEVEL[access] >= LEVEL[requiredLevel]);
  }

  static async canDownloadHistory(user, folderId) {
    const { accessLevel, canDownloadHistory } = await this.resolveFolderCapabilities(user, folderId);
    return Boolean(accessLevel && LEVEL[accessLevel] >= LEVEL.read && canDownloadHistory);
  }

  static async canAccessFile(user, fileId, folderId, requiredLevel = 'read') {
    if (await this.canAccess(user, folderId, requiredLevel)) {
      return true;
    }
    // Reviewers can read files explicitly assigned to them for review
    if (requiredLevel === 'read' && user.role === config.roles.REVIEWER && fileId) {
      const assignedReview = await db.queryOne(
        'SELECT 1 FROM reviews WHERE file_id = ? AND reviewer_id = ? LIMIT 1',
        [fileId, user.id]
      );
      if (assignedReview) return true;
    }
    return false;
  }

  static async getFileFolderId(fileId) {
    const file = await db.queryOne('SELECT folder_id FROM files WHERE id = ?', [fileId]);
    return file?.folder_id ?? null;
  }

  static async accessibleFolderIds(user, requiredLevel = 'read') {
    if (user.role === config.roles.ADMIN) {
      const rows = await db.queryAll('SELECT id FROM folders WHERE deleted_at IS NULL');
      return rows.map(row => row.id);
    }
    const rows = await db.queryAll(`
      WITH RECURSIVE tree AS (
        SELECT id AS target_id, id AS ancestor_id, parent_id, owner_id
        FROM folders WHERE deleted_at IS NULL
        UNION ALL
        SELECT tree.target_id, parent.id, parent.parent_id, parent.owner_id
        FROM tree JOIN folders parent ON parent.id = tree.parent_id
      )
      SELECT tree.target_id, tree.owner_id, p.access_level, p.user_id, p.role
      FROM tree LEFT JOIN permissions p ON p.folder_id = tree.ancestor_id
      ORDER BY tree.target_id
    `);
    const grants = new Map();
    for (const row of rows) {
      if (!grants.has(row.target_id)) grants.set(row.target_id, []);
      grants.get(row.target_id).push(row);
    }

    const allowed = [];
    for (const [folderId, permissions] of grants) {
      let level = ROLE_LEVEL[user.role] || 0;
      if (permissions.length) {
        const matching = permissions.filter(permission =>
          Number(permission.owner_id) === Number(user.id) ||
          (permission.access_level && (
            Number(permission.user_id) === Number(user.id) || permission.role === user.role
          ))
        );
        level = matching.length
          ? Math.max(...matching.map(permission =>
              Number(permission.owner_id) === Number(user.id) ? LEVEL.admin : LEVEL[permission.access_level] || 0
            ))
          : permissions.some(permission => permission.access_level) ? 0 : (ROLE_LEVEL[user.role] || 0);
      }
      if (level >= LEVEL[requiredLevel]) allowed.push(folderId);
    }
    return allowed;
  }
}
