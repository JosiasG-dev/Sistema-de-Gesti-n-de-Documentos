import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { db } from '../db/database.js';
import { logAudit } from './audit.js';
import { PermissionService } from '../services/permissionService.js';

export async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Debe iniciar sesión para acceder a este recurso.' } });
  }

  try {
    const token = authHeader.slice(7);
    const decoded = jwt.verify(token, config.jwtSecret);
    if (!decoded.jti) {
      return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'El token de autenticación no es válido.' } });
    }
    const revoked = await db.queryOne('SELECT 1 FROM revoked_tokens WHERE jti = ? AND expires_at > NOW()', [decoded.jti]);
    if (revoked) {
      return res.status(401).json({ error: { code: 'REVOKED_TOKEN', message: 'La sesión fue cerrada. Inicie sesión nuevamente.' } });
    }
    const user = await db.queryOne(
      'SELECT id, username, email, full_name, role, is_active, theme_preference FROM users WHERE id = ?',
      [decoded.id]
    );
    if (!user) {
      return res.status(401).json({ error: { code: 'USER_NOT_FOUND', message: 'La cuenta asociada al token ya no existe.' } });
    }
    if (!user.is_active) {
      await logAudit({
        userId: user.id, userName: user.full_name, action: 'ACCESS_DENIED',
        objectType: 'authentication', detail: { reason: 'Cuenta desactivada' }, req
      });
      return res.status(403).json({ error: { code: 'ACCOUNT_DISABLED', message: 'Su cuenta fue desactivada.' } });
    }
    req.user = user;
    req.auth = { jti: decoded.jti, exp: decoded.exp };
    return next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: { code: 'SESSION_EXPIRED', message: 'Su sesión venció. Inicie sesión nuevamente.' } });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'El token de autenticación no es válido.' } });
    }
    return next(error);
  }
}

export function requireRole(...allowedRoles) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Debe iniciar sesión.' } });
    if (!allowedRoles.includes(req.user.role)) {
      await logAudit({
        userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
        objectType: 'endpoint', objectId: req.originalUrl,
        detail: { reason: 'Rol insuficiente', userRole: req.user.role, requiredRoles: allowedRoles, method: req.method }, req
      });
      return res.status(403).json({
        error: { code: 'ACCESS_DENIED', message: `Su rol '${req.user.role}' no puede realizar esta acción.` }
      });
    }
    return next();
  };
}

export function checkFolderPermission(requiredLevel = 'read', resourceType = 'auto') {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Debe iniciar sesión.' } });
    try {
      let folderId = req.params.folderId || req.body?.folder_id || req.query?.folder_id;
      const type = resourceType === 'auto' ? (req.baseUrl.includes('/files') ? 'file' : 'folder') : resourceType;
      if (!folderId && req.params.id && type === 'file') {
        folderId = await PermissionService.getFileFolderId(req.params.id);
      } else if (!folderId && req.params.id && type === 'folder') {
        const folder = await db.queryOne('SELECT id FROM folders WHERE id = ?', [req.params.id]);
        folderId = folder?.id;
      }

      const permitted = await PermissionService.canAccess(req.user, folderId, requiredLevel);
      if (!permitted) {
        await logAudit({
          userId: req.user.id, userName: req.user.full_name, action: 'ACCESS_DENIED',
          objectType: type, objectId: folderId || req.params.id || null,
          detail: { reason: 'Permiso insuficiente', requiredLevel, method: req.method }, req
        });
        return res.status(403).json({
          error: { code: 'ACCESS_DENIED', message: `No tiene permiso de ${requiredLevel} en esta ubicación.` }
        });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
