import express from 'express';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Audit log is strictly read-only and restricted to Administradores (RF-11, Sec 5.8)
router.use(authenticate, requireRole('admin'));

/**
 * @route GET /api/v1/audit
 * @desc Consultar bitácora de auditoría con filtros (acción, usuario, fecha)
 */
router.get('/', async (req, res) => {
  const { action, user_id, date_from, date_to, limit = 100, offset = 0 } = req.query;

  let query = 'SELECT * FROM audit_logs WHERE 1=1';
  const params = [];

  if (action && action.trim() !== '') {
    query += ' AND action = ?';
    params.push(action.trim());
  }

  if (user_id) {
    query += ' AND user_id = ?';
    params.push(parseInt(user_id, 10));
  }

  if (date_from) {
    query += ' AND created_at >= ?';
    params.push(date_from);
  }

  if (date_to) {
    query += ' AND created_at <= ?';
    params.push(date_to);
  }

  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit, 10), parseInt(offset, 10));

  const logs = await db.queryAll(query, params);

  // Total count for pagination
  const totalRow = await db.queryOne('SELECT COUNT(*) as total FROM audit_logs');

  res.json({
    total: totalRow ? totalRow.total : logs.length,
    logs
  });
});

export default router;
