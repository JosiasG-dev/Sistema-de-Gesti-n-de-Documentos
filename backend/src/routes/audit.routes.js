import express from 'express';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Audit log is strictly read-only and restricted to Administradores (RF-11, Sec 5.8)
router.use(authenticate, requireRole('admin'));

/**
 * @route GET /api/v1/audit
 * @desc Consultar bitácora de auditoría con filtros (acción, usuario, fecha, búsqueda) y paginación
 */
router.get('/', async (req, res) => {
  const { action, user_id, date_from, date_to, q, limit = 25, offset = 0 } = req.query;

  const conditions = ['1=1'];
  const params = [];

  if (typeof action === 'string' && action.trim() !== '') {
    conditions.push('action = ?');
    params.push(action.trim());
  }

  if (user_id !== undefined && user_id !== '') {
    const parsedUserId = Number.parseInt(user_id, 10);
    if (!Number.isSafeInteger(parsedUserId) || parsedUserId <= 0) {
      return res.status(400).json({ error: 'El identificador de usuario para filtrar no es válido.' });
    }
    conditions.push('user_id = ?');
    params.push(parsedUserId);
  }

  if (typeof date_from === 'string' && date_from.trim() !== '') {
    conditions.push('created_at >= ?');
    params.push(date_from.trim());
  }

  if (typeof date_to === 'string' && date_to.trim() !== '') {
    const trimmedEnd = date_to.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmedEnd)) {
      conditions.push("created_at < (?::date + INTERVAL '1 day')");
      params.push(trimmedEnd);
    } else {
      conditions.push('created_at <= ?');
      params.push(trimmedEnd);
    }
  }

  if (typeof q === 'string' && q.trim() !== '') {
    const term = `%${q.trim()}%`;
    conditions.push('(user_name ILIKE ? OR action ILIKE ? OR object_type ILIKE ? OR COALESCE(object_id, \'\') ILIKE ? OR COALESCE(detail::text, \'\') ILIKE ?)');
    params.push(term, term, term, term, term);
  }

  const parsedLimit = Number.parseInt(limit, 10);
  const parsedOffset = Number.parseInt(offset, 10);
  const safeLimit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : 25;
  const safeOffset = Number.isSafeInteger(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;

  const whereClause = conditions.join(' AND ');

  const totalRow = await db.queryOne(
    `SELECT COUNT(*)::int AS total FROM audit_logs WHERE ${whereClause}`,
    params
  );

  const logs = await db.queryAll(
    `SELECT * FROM audit_logs WHERE ${whereClause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, safeLimit, safeOffset]
  );

  const actionRows = await db.queryAll('SELECT DISTINCT action FROM audit_logs ORDER BY action ASC');

  res.json({
    total: totalRow ? Number(totalRow.total) : logs.length,
    limit: safeLimit,
    offset: safeOffset,
    actions: actionRows.map(r => r.action),
    logs
  });
});

export default router;
