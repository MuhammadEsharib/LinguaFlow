import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { getOrCreateWorkspaceSigningSecret } from './db.ts';

let cachedPersistedSecret: string | null = null;

export function getSessionSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET;
  const isProduction = process.env.NODE_ENV === 'production';

  if (envSecret && envSecret.trim().length > 0) {
    if (isProduction && envSecret.trim().length < 32) {
      throw new Error('SECURITY ERROR: SESSION_SECRET in production must be at least 32 characters long.');
    }
    return envSecret.trim();
  }

  if (isProduction) {
    throw new Error(
      'SECURITY ERROR: SESSION_SECRET environment variable is missing or empty in production mode. Refusing to start with insecure auto-generated secret.'
    );
  }

  if (!cachedPersistedSecret) {
    cachedPersistedSecret = getOrCreateWorkspaceSigningSecret();
  }
  return cachedPersistedSecret;
}

export function signWorkspaceId(workspaceId: string): string {
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(workspaceId)
    .digest('hex');
  return `${workspaceId}.${sig}`;
}

export function verifySignedWorkspaceId(cookieVal: string): string | null {
  const dotIdx = cookieVal.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const workspaceId = cookieVal.slice(0, dotIdx);
  const providedSig = cookieVal.slice(dotIdx + 1);
  if (!workspaceId || !providedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(workspaceId)
    .digest('hex');
  const a = Buffer.from(providedSig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length) return null;
  return crypto.timingSafeEqual(a, b) ? workspaceId : null;
}

export function deriveCsrfTokenForWorkspace(workspaceId: string): string {
  return crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(`csrf:${workspaceId}`)
    .digest('hex');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sanitizeText(input: unknown, maxLen = 1500): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/\0/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const appUrl = process.env.APP_URL;
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  const forwardedHost = req.get('x-forwarded-host');
  const host = forwardedHost || req.get('host');
  if (host) {
    const cleanHost = host.split(',')[0].trim();
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    allowed.add(`${proto}://${cleanHost}`);
    allowed.add(`https://${cleanHost}`);
    allowed.add(`http://${cleanHost}`);
  }
  return allowed;
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=()');

  const scriptSrc = isProd ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'";
  const csp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self' https://aistudio.google.com https://*.google.com",
  ].join('; ');
  res.setHeader('Content-Security-Policy', csp);
  void req;
  next();
}

export function strictCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (origin) {
    const allowed = getAllowedOrigins(req);
    if (!allowed.has(origin)) {
      if (req.path.startsWith('/api')) {
        res.status(403).json({ error: 'Origin not allowed.' });
        return;
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-CSRF-Token, X-Requested-With, X-Timezone'
      );
      res.setHeader('Vary', 'Origin');
    }
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

export function verifyOriginOnMutation(req: Request): boolean {
  const origin = req.get('origin');
  const referer = req.get('referer');
  const allowed = getAllowedOrigins(req);

  if (origin) {
    return allowed.has(origin);
  }
  if (referer) {
    try {
      return allowed.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  return true;
}

interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyExtractor?: (req: Request) => string;
}) {
  const store = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const rawKey = options.keyExtractor
      ? options.keyExtractor(req)
      : req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${rawKey}`;

    const bucket = store.get(key) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < options.windowMs);

    const remainingBefore = Math.max(0, options.maxRequests - bucket.timestamps.length);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));

    if (bucket.timestamps.length >= options.maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((options.windowMs - (now - oldest)) / 1000));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: `Rate limit reached. Please wait ${retryAfterSeconds}s and try again.`,
        retryAfterSeconds,
      });
      return;
    }

    bucket.timestamps.push(now);
    store.set(key, bucket);
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, remainingBefore - 1)));

    if (store.size > 5000) {
      for (const [k, v] of store.entries()) {
        if (v.timestamps.every((ts) => now - ts >= options.windowMs)) {
          store.delete(k);
        }
      }
    }

    next();
  };
}
