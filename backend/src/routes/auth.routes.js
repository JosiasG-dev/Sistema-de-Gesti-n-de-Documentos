import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';
import { config } from '../config/index.js';
import { authenticate } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';

const router = express.Router();

/**
 * @route POST /api/v1/auth/login
 * @desc Iniciar sesión con usuario/correo y contraseña (RF-01)
 */
router.post('/login', async (req, res, next) => {
  try {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({
      error: 'Datos incompletos',
      message: 'Debe ingresar usuario y contraseña.'
    });
  }

  const user = await db.queryOne(`
    SELECT * FROM users 
    WHERE username = ? OR email = ?
  `, [username.trim(), username.trim().toLowerCase()]);

  if (!user) {
    await logAudit({
      userName: username,
      action: 'AUTH_FAILED',
      objectType: 'auth',
      detail: { reason: 'Usuario no encontrado' },
      req
    });

    return res.status(401).json({
      error: 'Credenciales inválidas',
      message: 'El usuario o contraseña ingresados son incorrectos.'
    });
  }

  if (!user.is_active) {
    await logAudit({
      userId: user.id,
      userName: user.full_name,
      action: 'AUTH_FAILED',
      objectType: 'auth',
      detail: { reason: 'Cuenta desactivada' },
      req
    });

    return res.status(403).json({
      error: 'Cuenta desactivada',
      message: 'Su cuenta ha sido desactivada por el administrador.'
    });
  }

  const passwordMatches = await bcrypt.compare(password, user.password_hash);
  if (!passwordMatches) {
    await logAudit({
      userId: user.id,
      userName: user.full_name,
      action: 'AUTH_FAILED',
      objectType: 'auth',
      detail: { reason: 'Contraseña incorrecta' },
      req
    });

    return res.status(401).json({
      error: 'Credenciales inválidas',
      message: 'El usuario o contraseña ingresados son incorrectos.'
    });
  }

  if (typeof req.app?.locals?.resetLoginFailures === 'function') {
    await req.app.locals.resetLoginFailures(req, username).catch(() => {});
  }

  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn, jwtid: jti }
  );

  await logAudit({
    userId: user.id,
    userName: user.full_name,
    action: 'AUTH_LOGIN',
    objectType: 'auth',
    objectId: user.id,
    detail: { role: user.role },
    req
  });

  return res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      themePreference: user.theme_preference || 'light'
    }
  });
  } catch (error) {
    return next(error);
  }
});

/**
 * @route GET /api/v1/auth/me
 * @desc Obtener datos del usuario autenticado actual
 */
router.get('/me', authenticate, (req, res) => {
  return res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      email: req.user.email,
      fullName: req.user.full_name,
      role: req.user.role,
      themePreference: req.user.theme_preference || 'light'
    }
  });
});

/**
 * @route PUT /api/v1/auth/preferences
 * @desc Guardar preferencia visual (modo claro/oscuro) de la persona autenticada
 */
router.put('/preferences', authenticate, async (req, res, next) => {
  try {
    const theme = req.body?.theme_preference;
    if (!['light', 'dark'].includes(theme)) {
      return res.status(400).json({
        error: 'Tema no válido',
        message: "La preferencia de tema debe ser 'light' (claro) o 'dark' (oscuro)."
      });
    }

    await db.execute(
      'UPDATE users SET theme_preference = ?, updated_at = NOW() WHERE id = ?',
      [theme, req.user.id]
    );

    return res.json({
      message: 'Preferencia visual guardada.',
      themePreference: theme
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * @route POST /api/v1/auth/logout
 * @desc Cerrar sesión (RF-01)
 */
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const tokenExpiresAt = new Date(req.auth.exp * 1000);
    await db.execute(
      'INSERT INTO revoked_tokens (jti, expires_at) VALUES (?, ?) ON CONFLICT (jti) DO NOTHING',
      [req.auth.jti, tokenExpiresAt]
    );
    await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'AUTH_LOGOUT',
    objectType: 'auth',
    objectId: req.user.id,
    req
    });

    return res.json({ message: 'Sesión cerrada correctamente.' });
  } catch (error) {
    return next(error);
  }
});

export default router;
