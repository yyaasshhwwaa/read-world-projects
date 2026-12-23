// Middleware: functions that run before a route handler. Each one either calls next()
// to continue, or answers the request itself (for example with 401).
import { randomUUID, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

const JWT_SECRET = requiredEnv('JWT_SECRET');
const INTERNAL_API_KEY = requiredEnv('INTERNAL_API_KEY');
const JWT_ISSUER = 'user-service';

// Headers are input from outside, so check them like any other input.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing environment variable ${name}`);
    process.exit(1);
  }
  return value;
}

// 1. Request ID: reuse the caller's X-Request-ID if it looks safe, otherwise create one.
//    Return it in the response and log one line per request.
export function requestId(req, res, next) {
  const incoming = req.get('x-request-id') ?? '';
  req.requestId = REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID().replaceAll('-', '');
  res.set('X-Request-ID', req.requestId);

  const started = performance.now();
  res.on('finish', () => {
    if (req.path === '/api/products/health') return; // Docker calls this every 10 seconds
    const ms = Math.round(performance.now() - started);
    console.log(`request_id=${req.requestId} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms} ms)`);
  });
  next();
}

// 2. Login check: needs "Authorization: Bearer <token>" signed by user-service.
export function requireUser(req, res, next) {
  const header = req.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing header: Authorization: Bearer <token>' });
  }
  try {
    // Checks the signature, the expiry time and the issuer. Only HS256 is accepted.
    req.user = jwt.verify(header.slice('Bearer '.length), JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
    });
    next();
  } catch (err) {
    res.status(401).json({ error: err.name === 'TokenExpiredError' ? 'Token has expired' : 'Invalid token' });
  }
}

// 3. Permission check, used after requireUser.
//    401 = "we don't know who you are". 403 = "we know who you are, but you may not do this".
export function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return res.status(403).json({ error: `Only the '${role}' role may do this` });
    }
    next();
  };
}

// 4. Service-to-service check: /internal/ endpoints need the shared X-Internal-Key header.
export function requireInternalKey(req, res, next) {
  const given = Buffer.from(req.get('x-internal-key') ?? '');
  const expected = Buffer.from(INTERNAL_API_KEY);
  // timingSafeEqual takes the same time wherever the first wrong character is, so the key
  // can't be guessed one character at a time by measuring response times.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: 'Internal endpoint: missing or wrong X-Internal-Key' });
  }
  next();
}

// Never show secrets in full. Show only the start of the value.
export function masked(name, value) {
  return ['authorization', 'x-internal-key', 'cookie'].includes(name) ? `${value.slice(0, 20)}...(hidden)` : value;
}
