import express from 'express';
import { db } from '../db/database.js';
import { authenticate } from '../middleware/auth.js';

const router = express.Router();
router.use(authenticate);

/**
 * @route GET /api/v1/notifications
 * @desc Obtener notificaciones del usuario autenticado (RF-17)
 */
router.get('/', async (req, res) => {
  const notifications = await db.queryAll(`
    SELECT * FROM notifications 
    WHERE recipient_id = ? 
    ORDER BY created_at DESC 
    LIMIT 50
  `, [req.user.id]);

  const unreadCountRow = await db.queryOne(`
    SELECT COUNT(*) as count FROM notifications 
    WHERE recipient_id = ? AND is_read = 0
  `, [req.user.id]);

  res.json({
    notifications,
    unreadCount: unreadCountRow ? unreadCountRow.count : 0
  });
});

/**
 * @route PUT /api/v1/notifications/:id/read
 * @desc Marcar una notificación como leída
 */
router.put('/:id/read', async (req, res) => {
  const notifId = parseInt(req.params.id, 10);
  await db.execute('UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_id = ?', [notifId, req.user.id]);
  res.json({ message: 'Notificación marcada como leída.' });
});

/**
 * @route PUT /api/v1/notifications/read-all
 * @desc Marcar todas las notificaciones como leídas
 */
router.put('/read-all', async (req, res) => {
  await db.execute('UPDATE notifications SET is_read = 1 WHERE recipient_id = ?', [req.user.id]);
  res.json({ message: 'Todas las notificaciones marcadas como leídas.' });
});

export default router;
