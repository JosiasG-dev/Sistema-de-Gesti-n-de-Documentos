import { db } from '../db/database.js';

/**
 * Append-only audit logger.
 * Implements RF-11, Section 5.8, and Section 8.10.
 * Records are strictly insert-only; no update/delete APIs exist for audit_logs.
 */
export async function logAudit({
  userId = null,
  userName = 'Sistema / Anónimo',
  action,
  objectType,
  objectId = null,
  detail = null,
  req = null
}) {
  let ipAddress = '127.0.0.1';
  if (req) {
    ipAddress = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
    if (!userId && req.user) {
      userId = req.user.id;
      userName = req.user.full_name || req.user.username;
    }
  }

  const detailStr = detail == null ? null : JSON.stringify(detail);

  await db.execute(`
    INSERT INTO audit_logs (user_id, user_name, action, object_type, object_id, detail, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [userId, userName, action, objectType, objectId != null ? String(objectId) : null, detailStr, ipAddress]);
}
