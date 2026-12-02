import express from 'express';
import { db } from '../db/database.js';
import { authenticate } from '../middleware/auth.js';
import { PermissionService } from '../services/permissionService.js';

const router = express.Router();
router.use(authenticate);

router.get('/', async (req, res) => {
  const { q, extension, author, date_from, date_to, tag } = req.query;
  const query = typeof q === 'string' ? q.trim() : '';
  const conditions = [
    'f.is_deleted = 0',
    'f.deleted_at IS NULL',
    `NOT EXISTS (
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_id, is_deleted, deleted_at
        FROM folders WHERE id = f.folder_id
        UNION ALL
        SELECT parent.id, parent.parent_id, parent.is_deleted, parent.deleted_at
        FROM folders parent JOIN ancestors child ON parent.id = child.parent_id
      )
      SELECT 1 FROM ancestors WHERE is_deleted = 1 OR deleted_at IS NOT NULL
    )`
  ];
  const params = [];
  const allowedFolderIds = await PermissionService.accessibleFolderIds(req.user, 'read');
  const canReadRoot = await PermissionService.canAccess(req.user, null, 'read');
  if (req.user.role === 'reviewer') {
    conditions.push('(f.folder_id = ANY(?) OR (f.folder_id IS NULL AND ?) OR EXISTS (SELECT 1 FROM reviews r WHERE r.file_id = f.id AND r.reviewer_id = ?))');
    params.push(allowedFolderIds, canReadRoot, req.user.id);
  } else {
    conditions.push('(f.folder_id = ANY(?) OR (f.folder_id IS NULL AND ?))');
    params.push(allowedFolderIds, canReadRoot);
  }

  if (query) {
    conditions.push(`(
      f.name ILIKE ? OR
      v.comment ILIKE ? OR
      v.search_vector @@ plainto_tsquery('simple', ?)
    )`);
    params.push(`%${query}%`, `%${query}%`, query);
  }
  if (typeof extension === 'string' && extension.trim()) {
    conditions.push('LOWER(v.extension) = LOWER(?)');
    params.push(extension.trim().replace(/^\./, ''));
  }
  if (typeof author === 'string' && author.trim()) {
    conditions.push('(u.full_name ILIKE ? OR u.username ILIKE ?)');
    params.push(`%${author.trim()}%`, `%${author.trim()}%`);
  }
  if (typeof tag === 'string' && tag.trim()) {
    conditions.push('LOWER(t.name) = LOWER(?)');
    params.push(tag.trim());
  }
  if (date_from) {
    conditions.push('v.created_at >= ?');
    params.push(date_from);
  }
  if (date_to) {
    conditions.push('v.created_at <= ?');
    params.push(date_to);
  }

  const startTime = Date.now();
  const results = await db.queryAll(`
    SELECT DISTINCT
      f.id, f.name, f.folder_id, f.is_locked, f.review_status, f.created_at, f.updated_at,
      fol.name AS folder_name,
      v.version_number, v.size_bytes, v.comment, v.created_at AS version_date, v.mime_type, v.extension,
      u.full_name AS author_name, v.extracted_text AS matched_content
    FROM files f
    LEFT JOIN file_versions v ON f.current_version_id = v.id
    LEFT JOIN users u ON v.author_id = u.id
    LEFT JOIN folders fol ON f.folder_id = fol.id
    LEFT JOIN file_tags ft ON f.id = ft.file_id
    LEFT JOIN tags t ON ft.tag_id = t.id
    WHERE ${conditions.join(' AND ')}
    ORDER BY f.updated_at DESC
    LIMIT 100
  `, params);
  const durationMs = Date.now() - startTime;

  const tagsByFileId = new Map();
  if (results.length > 0) {
    const resultIds = results.map(item => item.id);
    const tagRows = await db.queryAll(`
      SELECT ft.file_id, t.id, t.name, t.color
      FROM tags t
      JOIN file_tags ft ON t.id = ft.tag_id
      WHERE ft.file_id = ANY(?::int[])
    `, [resultIds]);
    for (const row of tagRows) {
      const list = tagsByFileId.get(row.file_id) || [];
      list.push({ id: row.id, name: row.name, color: row.color });
      tagsByFileId.set(row.file_id, list);
    }
  }

  const decorated = results.map(item => {
    const tags = tagsByFileId.get(item.id) || [];
    let contentSnippet = null;
    if (query && item.matched_content) {
      const content = item.matched_content.toLowerCase();
      const matchedTerm = query.split(/\s+/).find(term => content.includes(term.toLowerCase()));
      const index = matchedTerm ? content.indexOf(matchedTerm.toLowerCase()) : -1;
      if (index >= 0) {
        const start = Math.max(0, index - 40);
        const end = Math.min(item.matched_content.length, index + matchedTerm.length + 40);
        contentSnippet = `${start > 0 ? '...' : ''}${item.matched_content.substring(start, end).replace(/\s+/g, ' ')}${end < item.matched_content.length ? '...' : ''}`;
      }
    }
    const { matched_content: _matchedContent, ...result } = item;
    return { ...result, tags, contentSnippet };
  });

  res.json({ total: decorated.length, durationMs, results: decorated });
});

export default router;
