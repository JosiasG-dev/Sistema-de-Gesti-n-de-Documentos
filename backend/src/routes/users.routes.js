import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';

const router = express.Router();
const VALID_ROLES = ['admin', 'editor', 'reviewer', 'reader'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.use(authenticate);

router.get('/directory', async (_req, res) => {
  const users = await db.queryAll(`
    SELECT id, username, full_name, role
    FROM users WHERE is_active = 1
    ORDER BY LOWER(full_name)
  `);
  res.json({ users });
});

router.get('/reviewers', async (_req, res) => {
  const reviewers = await db.queryAll(`
    SELECT id, username, full_name
    FROM users WHERE role = 'reviewer' AND is_active = 1
    ORDER BY LOWER(full_name)
  `);
  res.json({ reviewers });
});

// Account administration routes require the administrator role.
router.use(requireRole('admin'));

/**
 * @route GET /api/v1/users
 * @desc Listar y buscar usuarios (RF-02)
 */
router.get('/', async (req, res) => {
  const { q, role, is_active } = req.query;
  const conditions = ['1=1'];
  const params = [];

  if (typeof q === 'string' && q.trim() !== '') {
    const term = `%${q.trim()}%`;
    conditions.push('(full_name ILIKE ? OR username ILIKE ? OR email ILIKE ?)');
    params.push(term, term, term);
  }

  if (typeof role === 'string' && VALID_ROLES.includes(role)) {
    conditions.push('role = ?');
    params.push(role);
  }

  if (is_active === '0' || is_active === '1') {
    conditions.push('is_active = ?');
    params.push(Number.parseInt(is_active, 10));
  }

  const users = await db.queryAll(`
    SELECT
      u.id, u.username, u.email, u.full_name, u.role, u.is_active, u.theme_preference, u.created_at, u.updated_at,
      login_stats.last_login_at,
      COALESCE(ver_stats.versions_count, 0)::int AS versions_count,
      COALESCE(audit_stats.audit_count, 0)::int AS audit_count
    FROM users u
    LEFT JOIN (
      SELECT user_id, MAX(created_at) AS last_login_at
      FROM audit_logs
      WHERE action = 'AUTH_LOGIN'
      GROUP BY user_id
    ) login_stats ON login_stats.user_id = u.id
    LEFT JOIN (
      SELECT author_id, COUNT(*)::int AS versions_count
      FROM file_versions
      GROUP BY author_id
    ) ver_stats ON ver_stats.author_id = u.id
    LEFT JOIN (
      SELECT user_id, COUNT(*)::int AS audit_count
      FROM audit_logs
      GROUP BY user_id
    ) audit_stats ON audit_stats.user_id = u.id
    WHERE ${conditions.map(c => c.replace(/\b(full_name|username|email|role|is_active)\b/g, 'u.$1')).join(' AND ')}
    ORDER BY u.created_at DESC, u.id DESC
  `, params);
  res.json({ users });
});

/**
 * @route POST /api/v1/users
 * @desc Crear nuevo usuario con rol asignado (RF-02)
 */
router.post('/', async (req, res) => {
  const { username, email, password, full_name, role } = req.body;

  if (!username?.trim() || !email?.trim() || !password || !full_name?.trim() || !role) {
    return res.status(400).json({
      error: 'Campos obligatorios incompletos',
      message: 'Debe proporcionar nombre completo, usuario, correo electrónico, contraseña inicial y rol.'
    });
  }

  const normalizedUsername = username.trim();
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedFullName = full_name.trim();

  if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(normalizedUsername)) {
    return res.status(400).json({
      error: 'Usuario inválido',
      message: 'El nombre de usuario debe tener entre 3 y 50 caracteres (letras, números, punto, guion o guion bajo).'
    });
  }

  if (!EMAIL_REGEX.test(normalizedEmail)) {
    return res.status(400).json({
      error: 'Correo inválido',
      message: 'Ingrese una dirección de correo electrónico válida.'
    });
  }

  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({
      error: 'Contraseña insegura',
      message: 'La contraseña debe tener al menos 8 caracteres.'
    });
  }

  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({
      error: 'Rol no válido',
      message: `El rol debe ser uno de: ${VALID_ROLES.join(', ')}.`
    });
  }

  const duplicateUsername = await db.queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [normalizedUsername]);
  if (duplicateUsername) {
    return res.status(409).json({
      error: 'Usuario existente',
      message: 'Ya existe una cuenta registrada con ese nombre de usuario.'
    });
  }

  const duplicateEmail = await db.queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [normalizedEmail]);
  if (duplicateEmail) {
    return res.status(409).json({
      error: 'Correo existente',
      message: 'Ya existe una cuenta registrada con ese correo electrónico.'
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const insert = await db.execute(`
    INSERT INTO users (username, email, password_hash, full_name, role, is_active)
    VALUES (?, ?, ?, ?, ?, 1)
  `, [normalizedUsername, normalizedEmail, passwordHash, normalizedFullName, role]);

  const newId = insert.lastInsertRowid;

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'USER_CREATE',
    objectType: 'user',
    objectId: newId,
    detail: { username: normalizedUsername, email: normalizedEmail, role, full_name: normalizedFullName },
    req
  });

  res.status(201).json({
    message: 'Usuario creado exitosamente.',
    user: {
      id: newId,
      username: normalizedUsername,
      email: normalizedEmail,
      fullName: normalizedFullName,
      full_name: normalizedFullName,
      role,
      isActive: 1,
      is_active: 1
    }
  });
});

/**
 * @route PUT /api/v1/users/:id
 * @desc Actualizar usuario (rol, nombre, correo, estado, contraseña opcional) (RF-02)
 */
router.put('/:id', async (req, res) => {
  const userId = Number.parseInt(req.params.id, 10);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Identificador de usuario no válido.' });
  }

  const { email, full_name, role, is_active, password } = req.body;

  const existing = await db.queryOne('SELECT * FROM users WHERE id = ?', [userId]);
  if (!existing) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  let updatedEmail = existing.email;
  if (email !== undefined) {
    const trimmedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      return res.status(400).json({
        error: 'Correo inválido',
        message: 'Ingrese una dirección de correo electrónico válida.'
      });
    }
    const duplicateEmail = await db.queryOne(
      'SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?',
      [trimmedEmail, userId]
    );
    if (duplicateEmail) {
      return res.status(409).json({
        error: 'Correo duplicado',
        message: 'El correo electrónico ya está asignado a otro usuario.'
      });
    }
    updatedEmail = trimmedEmail;
  }

  let updatedFullName = existing.full_name;
  if (full_name !== undefined) {
    const trimmedName = typeof full_name === 'string' ? full_name.trim() : '';
    if (!trimmedName) {
      return res.status(400).json({
        error: 'Nombre obligatorio',
        message: 'El nombre completo del usuario no puede quedar vacío.'
      });
    }
    updatedFullName = trimmedName;
  }

  let updatedRole = existing.role;
  if (role !== undefined) {
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({
        error: 'Rol no válido',
        message: `El rol debe ser uno de: ${VALID_ROLES.join(', ')}.`
      });
    }
    updatedRole = role;
  }

  const updatedActive = typeof is_active === 'number' || typeof is_active === 'boolean'
    ? (is_active ? 1 : 0)
    : Number(existing.is_active);

  // Proteger al último administrador activo y evitar auto-desactivación
  const wasActiveAdmin = existing.role === 'admin' && Number(existing.is_active) === 1;
  const losesAdminAccess = updatedActive === 0 || updatedRole !== 'admin';

  if (Number(userId) === Number(req.user.id) && updatedActive === 0) {
    return res.status(400).json({
      error: 'Operación no permitida',
      message: 'No puede desactivar su propia cuenta de administrador mientras está en sesión.'
    });
  }

  if (wasActiveAdmin && losesAdminAccess) {
    const otherAdmins = await db.queryOne(
      "SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?",
      [userId]
    );
    if (!otherAdmins || Number(otherAdmins.count) === 0) {
      return res.status(409).json({
        error: 'Último administrador activo',
        message: 'No es posible desactivar o cambiar el rol del último administrador activo del sistema.'
      });
    }
  }

  let newPasswordHash = existing.password_hash;
  let passwordChanged = false;
  if (password !== undefined && password !== null && String(password).trim() !== '') {
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        error: 'Contraseña insegura',
        message: 'La nueva contraseña debe tener al menos 8 caracteres.'
      });
    }
    newPasswordHash = await bcrypt.hash(password, 12);
    passwordChanged = true;
  }

  await db.execute(`
    UPDATE users 
    SET email = ?, full_name = ?, role = ?, is_active = ?, password_hash = ?, updated_at = NOW()
    WHERE id = ?
  `, [updatedEmail, updatedFullName, updatedRole, updatedActive, newPasswordHash, userId]);

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'USER_UPDATE',
    objectType: 'user',
    objectId: userId,
    detail: {
      username: existing.username,
      previousFullName: existing.full_name,
      newFullName: updatedFullName,
      previousEmail: existing.email,
      newEmail: updatedEmail,
      previousRole: existing.role,
      newRole: updatedRole,
      previousActive: existing.is_active,
      newActive: updatedActive,
      passwordChanged
    },
    req
  });

  res.json({
    message: 'Usuario actualizado exitosamente.',
    user: {
      id: userId,
      username: existing.username,
      email: updatedEmail,
      fullName: updatedFullName,
      full_name: updatedFullName,
      role: updatedRole,
      isActive: updatedActive,
      is_active: updatedActive
    }
  });
});

/**
 * @route DELETE /api/v1/users/:id
 * @desc Desactivar lógicamente un usuario preservando todo su historial de autoría y auditoría
 */
router.delete('/:id', async (req, res) => {
  const userId = Number.parseInt(req.params.id, 10);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Identificador de usuario no válido.' });
  }

  if (userId === Number(req.user.id)) {
    return res.status(400).json({
      error: 'Operación no permitida',
      message: 'No puede eliminar o desactivar su propia cuenta de administrador.'
    });
  }

  const target = await db.queryOne('SELECT id, username, full_name, role, is_active FROM users WHERE id = ?', [userId]);
  if (!target) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  if (target.role === 'admin' && Number(target.is_active) === 1) {
    const otherAdmins = await db.queryOne(
      "SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?",
      [userId]
    );
    if (!otherAdmins || Number(otherAdmins.count) === 0) {
      return res.status(409).json({
        error: 'Último administrador activo',
        message: 'No puede desactivar al último administrador activo del sistema.'
      });
    }
  }

  await db.execute('UPDATE users SET is_active = 0, updated_at = NOW() WHERE id = ?', [userId]);

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'USER_DEACTIVATE',
    objectType: 'user',
    objectId: userId,
    detail: { username: target.username, full_name: target.full_name },
    req
  });

  res.json({ message: 'Usuario desactivado exitosamente. Se conserva intacto su historial documental y de auditoría.' });
});

export default router;
