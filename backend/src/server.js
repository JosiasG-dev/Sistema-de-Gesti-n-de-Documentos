import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import swaggerUi from 'swagger-ui-express';
import { swaggerDocument } from './swagger/swagger.js';
import { config } from './config/index.js';
import { createLoginLimiters } from './middleware/loginRateLimit.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import authRouter from './routes/auth.routes.js';
import usersRouter from './routes/users.routes.js';
import foldersRouter from './routes/folders.routes.js';
import filesRouter from './routes/files.routes.js';
import searchRouter from './routes/search.routes.js';
import trashRouter from './routes/trash.routes.js';
import permissionsRouter from './routes/permissions.routes.js';
import auditRouter from './routes/audit.routes.js';
import backupsRouter from './routes/backups.routes.js';
import notificationsRouter from './routes/notifications.routes.js';
import shareRouter from './routes/share.routes.js';
import tagsRouter from './routes/tags.routes.js';
import systemRouter from './routes/system.routes.js';

export function createServer(options = {}) {
  const app = express();

  const { accountLimiter, ipLimiter, resetAccountFailures } = createLoginLimiters({
    windowMs: options.loginWindowMs,
    accountMaxAttempts: options.loginMaxAttempts,
    ipMaxAttempts: options.loginIpMaxAttempts
  });

  app.locals.resetLoginFailures = resetAccountFailures;

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        frameSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"]
      }
    }
  }));
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigin.includes(origin)) return callback(null, true);
      return callback(new Error('Origin is not allowed by CORS policy.'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    exposedHeaders: ['Content-Length', 'Content-Disposition', 'Accept-Ranges']
  }));

  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  app.use('/api/v1', (req, res, next) => {
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const origin = req.get('origin');
    if (origin && !config.corsOrigin.includes(origin)) {
      return res.status(403).json({ error: { code: 'CSRF_ORIGIN_DENIED', message: 'El origen de esta solicitud no está permitido.' } });
    }
    if (unsafe && req.get('x-requested-with') !== 'XMLHttpRequest') {
      return res.status(403).json({ error: { code: 'CSRF_HEADER_REQUIRED', message: 'No se pudo validar la solicitud. Recargue la página e inténtelo nuevamente.' } });
    }
    return next();
  });

  app.use((req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = body => {
      if (body && typeof body.error === 'string') {
        const { error, message, ...details } = body;
        return originalJson({
          error: {
            code: `HTTP_${res.statusCode}`,
            message: message || error,
            details: Object.keys(details).length ? details : undefined
          }
        });
      }
      return originalJson(body);
    };
    next();
  });

  app.use('/api/v1/auth/login', ipLimiter, accountLimiter);

  // Swagger Documentation (Section 5.1)
  app.get('/api/v1/swagger.json', (req, res) => res.json(swaggerDocument));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

  // REST API v1 Routes (Section 5.1)
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/folders', foldersRouter);
  app.use('/api/v1/files', filesRouter);
  app.use('/api/v1/search', searchRouter);
  app.use('/api/v1/trash', trashRouter);
  app.use('/api/v1/permissions', permissionsRouter);
  app.use('/api/v1/audit', auditRouter);
  app.use('/api/v1/backups', backupsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/shared', shareRouter);
  app.use('/api/v1/tags', tagsRouter);
  app.use('/api/v1/system', systemRouter);

  // Health check endpoint
  app.get('/api/v1/health', (req, res) => {
    res.json({
      status: 'UP',
      timestamp: new Date().toISOString(),
      service: 'Gestión Documental con Control de Versiones API'
    });
  });

  // Serve frontend static build if available
  const frontendDistPath = path.resolve(__dirname, '../../frontend/dist');
  if (fs.existsSync(frontendDistPath)) {
    app.use(express.static(frontendDistPath));
    app.get('*', (req, res, next) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/storage')) {
        return next();
      }
      res.sendFile(path.join(frontendDistPath, 'index.html'));
    });
  }

  // Global 404 handler for API routes
  app.use('/api/*', (req, res) => {
    res.status(404).json({
      error: 'Recurso no encontrado',
      message: `La ruta solicitada '${req.originalUrl}' no existe en la API.`
    });
  });

  // Global error handler
  app.use((err, req, res, next) => {
    console.error('[API Error]', err);
    const status = err.statusCode || 500;
    res.status(status).json({
      error: {
        code: err.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
        message: status >= 500 ? 'Ocurrió un error inesperado al procesar la solicitud.' : err.message,
        details: status >= 500 ? undefined : err.details
      }
    });
  });

  return app;
}
