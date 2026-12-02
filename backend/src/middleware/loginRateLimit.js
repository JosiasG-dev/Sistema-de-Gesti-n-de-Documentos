import rateLimit, { MemoryStore, ipKeyGenerator } from 'express-rate-limit';

export function getClientIpKey(req) {
  return ipKeyGenerator(req.ip || req.socket?.remoteAddress || '127.0.0.1');
}

export function getAccountRateLimitKey(req, usernameOverride) {
  const rawUser = usernameOverride !== undefined ? usernameOverride : req.body?.username;
  const normalizedUser = typeof rawUser === 'string' && rawUser.trim()
    ? rawUser.trim().toLowerCase()
    : 'anonymous';
  return `${getClientIpKey(req)}:${normalizedUser}`;
}

export function createLoginLimiters(options = {}) {
  const windowMs = Number.isFinite(options.windowMs)
    ? options.windowMs
    : Number.parseInt(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || String(15 * 60 * 1000), 10);
  const accountMaxAttempts = Number.isFinite(options.accountMaxAttempts)
    ? options.accountMaxAttempts
    : Number.parseInt(process.env.LOGIN_MAX_ATTEMPTS || '5', 10);
  const ipMaxAttempts = Number.isFinite(options.ipMaxAttempts)
    ? options.ipMaxAttempts
    : Number.parseInt(process.env.LOGIN_IP_MAX_ATTEMPTS || '30', 10);

  const accountStore = new MemoryStore();
  const ipStore = new MemoryStore();

  const accountLimiter = rateLimit({
    windowMs,
    limit: accountMaxAttempts,
    store: accountStore,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    keyGenerator: req => getAccountRateLimitKey(req),
    message: {
      error: {
        code: 'LOGIN_RATE_LIMITED',
        message: 'Demasiados intentos fallidos para esta cuenta. Por seguridad, espere unos minutos antes de volver a intentarlo.'
      }
    }
  });

  const ipLimiter = rateLimit({
    windowMs,
    limit: ipMaxAttempts,
    store: ipStore,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
    keyGenerator: req => getClientIpKey(req),
    message: {
      error: {
        code: 'LOGIN_IP_RATE_LIMITED',
        message: 'Se superó el límite de intentos fallidos desde esta red. Espere unos minutos e inténtelo nuevamente.'
      }
    }
  });

  const resetAccountFailures = async (req, username) => {
    await Promise.resolve(accountStore.resetKey(getAccountRateLimitKey(req, username)));
  };

  return { accountLimiter, ipLimiter, resetAccountFailures };
}
