import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { CONFIG } from './config.js';

export const OWNER_COOKIE_NAME = 'hg_owner_sess';
export const GUEST_COOKIE_NAME = 'hg_guest_sess';

const MAGIC_HEADER = Buffer.from('HGE1', 'ascii');
const EPHEMERAL_CMP_KEY = crypto.randomBytes(32);

/* ===================== AES-256-GCM ENCRYPTION ===================== */
export function deriveAesKey(rawSecret) {
  const s = String(rawSecret || '');
  if (/^[a-f0-9]{64}$/i.test(s)) {
    return Buffer.from(s, 'hex');
  }
  return crypto.createHash('sha256').update(s, 'utf8').digest();
}

export function aesEncryptJson(obj, keyBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC_HEADER, iv, tag, encrypted]);
}

export function aesDecryptJson(buf, keyBuf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 + 12 + 16 + 2) {
    throw new Error('Encrypted payload is corrupted or truncated.');
  }
  if (!buf.subarray(0, 4).equals(MAGIC_HEADER)) {
    throw new Error('Invalid encrypted storage header.');
  }
  const iv = buf.subarray(4, 16);
  const tag = buf.subarray(16, 32);
  const ciphertext = buf.subarray(32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

/* ===================== TIMING-SAFE COMPARISON ===================== */
export function timingSafeStrEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const hA = crypto.createHmac('sha256', EPHEMERAL_CMP_KEY).update(a, 'utf8').digest();
  const hB = crypto.createHmac('sha256', EPHEMERAL_CMP_KEY).update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hA, hB) && a.length === b.length;
}

/* ===================== CLIENT IP & HMAC HASHING ===================== */
function isPrivateIp(ip) {
  if (!ip) return true;
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    ip.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe80:')
  );
}

function cleanIpToken(tok) {
  let s = String(tok || '').trim();
  if (s.startsWith('::ffff:')) s = s.slice(7);
  if (s === '::1') s = '127.0.0.1';
  return s;
}

export function getClientIp(req) {
  // 1. Authoritative single-hop edge headers (Cloudflare / Render / Fastly)
  const cfIp = cleanIpToken(req?.headers?.['cf-connecting-ip']);
  if (cfIp && !isPrivateIp(cfIp)) return cfIp;

  const trueClientIp = cleanIpToken(req?.headers?.['true-client-ip']);
  if (trueClientIp && !isPrivateIp(trueClientIp)) return trueClientIp;

  // 2. X-Forwarded-For chain: select the first non-private public client IP
  const xff = req?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const parts = xff.split(',').map(cleanIpToken).filter(Boolean);
    const firstPublic = parts.find((p) => !isPrivateIp(p));
    if (firstPublic) return firstPublic;
    if (parts[0]) return parts[0];
  }

  // 3. Fallback to Express req.ip or direct socket remoteAddress
  const fallback = cleanIpToken(req?.ip || req?.socket?.remoteAddress || '127.0.0.1');
  return fallback || '127.0.0.1';
}

export function hmacHash(value, domain = 'id') {
  return crypto
    .createHmac('sha256', CONFIG.FP_HMAC_SECRET)
    .update(`${domain}:${String(value || '')}`, 'utf8')
    .digest('hex');
}

export function normalizeClientFp(rawFp) {
  if (typeof rawFp !== 'string') return null;
  const trimmed = rawFp.trim();
  if (trimmed.length < 8 || trimmed.length > 128) return null;
  if (!/^[A-Za-z0-9_.:-]+$/.test(trimmed)) return null;
  return trimmed;
}

/* ===================== COOKIES & SCOPED SESSION TOKENS ===================== */
export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isSecureRequest(req) {
  if (req?.secure) return true;
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  return false;
}

export function setSessionCookie(res, req, { name, token, maxAgeSec, sameSite = 'Lax', allowCrossSiteIframe = false }) {
  const secure = CONFIG.IS_PROD || isSecureRequest(req);
  const isCrossSiteFrame =
    allowCrossSiteIframe &&
    secure &&
    String(req?.headers?.['sec-fetch-site'] || '').toLowerCase() === 'cross-site';

  const resolvedSameSite = isCrossSiteFrame ? 'None' : sameSite;
  const parts = [
    `${name}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${resolvedSameSite}`,
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
  ];
  if (secure || resolvedSameSite === 'None') parts.push('Secure');
  if (isCrossSiteFrame) parts.push('Partitioned');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res, req, { name, sameSite = 'Strict' }) {
  const secure = CONFIG.IS_PROD || isSecureRequest(req);
  const parts = [
    `${name}=`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function signOwnerToken(user) {
  return jwt.sign(
    { id: user.id, role: 'OWNER', scope: 'owner', v: 1 },
    CONFIG.JWT_SECRET,
    { expiresIn: '12h', issuer: 'hugogambling-vault', audience: 'owner' }
  );
}

export function signGuestToken(user) {
  return jwt.sign(
    { id: user.id, role: 'USER', scope: 'guest', v: 1 },
    CONFIG.JWT_SECRET,
    { expiresIn: '365d', issuer: 'hugogambling-guest', audience: 'guest' }
  );
}

export function verifySessionToken(token, expectedScope) {
  if (!token || typeof token !== 'string') return null;
  try {
    const opts =
      expectedScope === 'owner'
        ? { issuer: 'hugogambling-vault', audience: 'owner' }
        : { issuer: 'hugogambling-guest', audience: 'guest' };
    const decoded = jwt.verify(token, CONFIG.JWT_SECRET, opts);
    if (!decoded || decoded.scope !== expectedScope || !decoded.id) return null;
    if (expectedScope === 'owner' && decoded.role !== 'OWNER') return null;
    return decoded;
  } catch {
    return null;
  }
}

/* ===================== VAULT BRUTE-FORCE LOCKOUT (5 FAILS -> 30 MIN) ===================== */
const VAULT_MAX_FAILURES = 5;
const VAULT_LOCKOUT_MS = 30 * 60 * 1000;
const VAULT_WINDOW_MS = 30 * 60 * 1000;
const vaultFailures = new Map(); // ipHash -> { count, firstFailAt, lockedUntil }

export function checkVaultLockout(ipHash) {
  const now = Date.now();
  const entry = vaultFailures.get(ipHash);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntil && now < entry.lockedUntil) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
    };
  }
  if (entry.lockedUntil && now >= entry.lockedUntil) {
    vaultFailures.delete(ipHash);
    return { locked: false, retryAfterSec: 0 };
  }
  if (now - entry.firstFailAt > VAULT_WINDOW_MS) {
    vaultFailures.delete(ipHash);
    return { locked: false, retryAfterSec: 0 };
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordVaultFailure(ipHash) {
  const now = Date.now();
  let entry = vaultFailures.get(ipHash);
  if (!entry || now - entry.firstFailAt > VAULT_WINDOW_MS || (entry.lockedUntil && now >= entry.lockedUntil)) {
    entry = { count: 0, firstFailAt: now, lockedUntil: 0 };
  }
  entry.count += 1;
  if (entry.count >= VAULT_MAX_FAILURES) {
    entry.lockedUntil = now + VAULT_LOCKOUT_MS;
  }
  vaultFailures.set(ipHash, entry);
  // Prevent unbounded memory growth under distributed scans
  if (vaultFailures.size > 5000) {
    for (const [k, v] of vaultFailures.entries()) {
      if ((v.lockedUntil && now >= v.lockedUntil) || now - v.firstFailAt > VAULT_WINDOW_MS) {
        vaultFailures.delete(k);
      }
    }
  }
  return {
    locked: Boolean(entry.lockedUntil && now < entry.lockedUntil),
    attemptsLeft: Math.max(0, VAULT_MAX_FAILURES - entry.count),
    retryAfterSec: entry.lockedUntil ? Math.ceil((entry.lockedUntil - now) / 1000) : 0,
  };
}

export function clearVaultFailures(ipHash) {
  vaultFailures.delete(ipHash);
}

/* ===================== PER-USER ATOMIC MUTEX (ANTI DOUBLE-SPEND) ===================== */
const userMutexChains = new Map(); // userId -> Promise

export function withUserLock(userId, asyncFn) {
  const key = String(userId || 'global');
  const prev = userMutexChains.get(key) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  userMutexChains.set(key, chained);

  return prev.then(async () => {
    try {
      return await asyncFn();
    } finally {
      release();
      if (userMutexChains.get(key) === chained) {
        userMutexChains.delete(key);
      }
    }
  });
}

export function lockedUserRoute(handler) {
  return (req, res, next) => {
    const uid = req.user?.id;
    if (!uid) return handler(req, res, next);
    withUserLock(uid, async () => {
      await handler(req, res, next);
    }).catch(next);
  };
}

/* ===================== STRICT BET & TEXT VALIDATORS ===================== */
export function parseSafeIntBet(raw, min = CONFIG.GAME_CONFIG.MIN_BET, max = CONFIG.GAME_CONFIG.MAX_BET) {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean' || typeof raw === 'object') {
    return null;
  }
  const str = typeof raw === 'string' ? raw.trim() : raw;
  if (str === '') return null;
  const num = Number(str);
  if (!Number.isFinite(num) || Number.isNaN(num)) return null;
  if (num < 0) return null;
  const floored = Math.floor(num);
  if (!Number.isSafeInteger(floored)) return null;
  if (floored < min || floored > max) return null;
  return floored;
}

export function parseOptionalSafeInt(raw, min = 0, max = CONFIG.GAME_CONFIG.MAX_BET) {
  if (raw === undefined || raw === null || raw === '') return 0;
  return parseSafeIntBet(raw, min, max);
}

export function sanitizeChatText(raw, maxLen = 260) {
  let s = String(raw ?? '');
  // Remove script/style blocks completely first
  s = s.replace(/<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  // Strip any remaining HTML tags
  s = s.replace(/<[^>]*>/g, '');
  // Strip javascript:/data: pseudo-protocols
  s = s.replace(/\b(?:javascript|vbscript|data)\s*:/gi, '');
  // Strip ASCII control chars, bidi overrides, and zero-width spoofing chars
  s = s.replace(/[\x00-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  // Collapse whitespace
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > maxLen) s = s.slice(0, maxLen).trim();
  return s;
}

/* ===================== RATE LIMITERS ===================== */
export function createRateLimiters() {
  const baseOpts = {
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => hmacHash(getClientIp(req), 'rl'),
    validate: false,
  };

  return {
    globalApi: rateLimit({
      ...baseOpts,
      windowMs: 60 * 1000,
      max: 450,
      skip: (req) => req.path === '/health' || req.path === '/api/health',
      message: { error: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
    }),
    betApi: rateLimit({
      ...baseOpts,
      windowMs: 60 * 1000,
      max: 140,
      message: { error: 'BET_RATE_LIMITED', message: 'Betting too fast. Please pause a moment.' },
    }),
    chatApi: rateLimit({
      ...baseOpts,
      windowMs: 60 * 1000,
      max: 24,
      message: { error: 'CHAT_RATE_LIMITED', message: 'You are sending chat messages too quickly.' },
    }),
    guestInitApi: rateLimit({
      ...baseOpts,
      windowMs: 60 * 1000,
      max: 45,
      message: { error: 'RATE_LIMITED', message: 'Too many session initializations.' },
    }),
    vaultApi: rateLimit({
      ...baseOpts,
      windowMs: 15 * 60 * 1000,
      max: 30,
      message: { error: 'LOCKED_OUT', message: 'Too many authentication attempts. Try again later.' },
    }),
  };
}
