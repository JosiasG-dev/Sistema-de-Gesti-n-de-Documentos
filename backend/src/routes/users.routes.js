import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { logAudit } from '../middleware/audit.js';

const router = express.Router();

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
 * @desc Listar todos los usuarios
 */
router.get('/', async (req, res) => {
  const users = await db.queryAll(`
    SELECT id, username, email, full_name, role, is_active, created_at, updated_at
    FROM users
    ORDER BY created_at DESC
  `);
  res.json({ users });
});

/**
 * @route POST /api/v1/users
 * @desc Crear nuevo usuario con rol asignado (RF-02)
 */
router.post('/', async (req, res) => {
  const { username, email, password, full_name, role } = req.body;

  if (!username || !email || !password || !full_name || !role) {
    return res.status(400).json({
      error: 'Campos obligatorios incompletos',
      message: 'Debe proporcionar nombre de usuario, correo, contraseña, nombre completo y rol.'
    });
  }

  const validRoles = ['admin', 'editor', 'reviewer', 'reader'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({
      error: 'Rol no válido',
      message: `El rol debe ser uno de: ${validRoles.join(', ')}.`
    });
  }

  const existing = await db.queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)', [username.trim(), email.trim()]);
  if (existing) {
    return res.status(409).json({
      error: 'Usuario existente',
      message: 'El nombre de usuario o correo electrónico ya se encuentra registrado.'
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const insert = await db.execute(`
    INSERT INTO users (username, email, password_hash, full_name, role, is_active)
    VALUES (?, ?, ?, ?, ?, 1)
  `, [username.trim(), email.trim().toLowerCase(), passwordHash, full_name.trim(), role]);

  const newId = insert.lastInsertRowid;

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'USER_CREATE',
    objectType: 'user',
    objectId: newId,
    detail: { username, email, role, full_name },
    req
  });

  res.status(201).json({
    message: 'Usuario creado exitosamente.',
    user: {
      id: newId,
      username,
      email,
      fullName: full_name,
      role,
      isActive: 1
    }
  });
});

/**
 * @route PUT /api/v1/users/:id
 * @desc Actualizar usuario (rol, nombre, estado, contraseña opcional) (RF-02)
 */
router.put('/:id', async (req, res) => {
  const userId = req.params.id;
  const { email, full_name, role, is_active, password } = req.body;

  const existing = await db.queryOne('SELECT * FROM users WHERE id = ?', [userId]);
  if (!existing) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  let newPasswordHash = existing.password_hash;
  if (password && password.trim() !== '') {
    newPasswordHash = await bcrypt.hash(password, 12);
  }

  const updatedEmail = email ? email.trim().toLowerCase() : existing.email;
  const updatedFullName = full_name ? full_name.trim() : existing.full_name;
  const updatedRole = role || existing.role;
  const updatedActive = typeof is_active === 'number' || typeof is_active === 'boolean' 
    ? (is_active ? 1 : 0) 
    : existing.is_active;

  await db.execute(`
    UPDATE users 
    SET email = ?, full_name = ?, role = ?, is_active = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `, [updatedEmail, updatedFullName, updatedRole, updatedActive, newPasswordHash, userId]);

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'USER_UPDATE',
    objectType: 'user',
    objectId: userId,
    detail: {
      previousRole: existing.role,
      newRole: updatedRole,
      previousActive: existing.is_active,
      newActive: updatedActive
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
      role: updatedRole,
      isActive: updatedActive
    }
  });
});

/**
 * @route DELETE /api/v1/users/:id
 * @desc Desactivar usuario
 */
router.delete('/:id', async (req, res) => {
  const userId = req.params.id;

  if (parseInt(userId, 10) === req.user.id) {
    return res.status(400).json({ error: 'No puede eliminar o desactivar su propia cuenta de administrador.' });
  }

  const deactivated = await db.execute('UPDATE users SET is_active = 0, updated_at = NOW() WHERE id = ?', [userId]);
  if (!deactivated.rowCount) return res.status(404).json({ error: 'Usuario no encontrado.' });

  await logAudit({
    userId: req.user.id,
    userName: req.user.full_name,
    action: 'USER_DEACTIVATE',
    objectType: 'user',
    objectId: userId,
    req
  });

  res.json({ message: 'Usuario desactivado exitosamente.' });
});

export default router;
