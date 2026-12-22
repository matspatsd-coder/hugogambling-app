import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import bcrypt from 'bcryptjs';
import { WebSocketServer } from 'ws';
import { Server as SocketIOServer } from 'socket.io';

import { CONFIG, isOriginAllowed, mcMoneyToGems, gemsToMcMoney } from './config.js';
import {
  initDb,
  getDb,
  saveDb,
  flushDbNow,
  flushDbSync,
  findOrCreateGuest,
  sanitizeUser,
  loadCasesCatalog,
  xpToLevel,
  rolloverLeaderboardPeriodsIfNeeded,
  buildRakebackPayload,
  RAKEBACK_MIN_CLAIM,
} from './db.js';
import {
  OWNER_COOKIE_NAME,
  GUEST_COOKIE_NAME,
  timingSafeStrEqual,
  getClientIp,
  hmacHash,
  normalizeClientFp,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  signOwnerToken,
  signGuestToken,
  verifySessionToken,
  checkVaultLockout,
  recordVaultFailure,
  clearVaultFailures,
  withUserLock,
  lockedUserRoute,
  parseSafeIntBet,
  parseOptionalSafeInt,
  sanitizeChatText,
  createRateLimiters,
} from './security.js';
import {
  DEFAULT_PUBLIC_CLIENT_SEED,
  randomHex,
  sha256,
  hmacSha256,
  computeCrashPoint,
  computeRouletteNumber,
  rouletteColor,
  rouletteColorCode,
  computeCoinflipSide,
  computeJackpotFloat,
  computeMinesPositions,
  computeMinesMultiplier,
  computeCaseRoll,
  computeCaseRollNumber,
  drawBlackjackCard,
  bjValue,
  evalPerfectPairs,
  eval21Plus3,
  computeTowersDeck,
  computePlinkoPath,
  computeDuelRolls,
  computeChickenLanes,
  computeUpgraderRoll,
  computeSliderRoll,
  computeRpsHouseHand,
  computeKenoDraw,
} from './fair.js';
import { GameOrchestrator } from './engines.js';
import { registerAdminRoutes } from './adminRoutes.js';
import { registerExtraGameRoutes } from './extraGames.js';
import { registerDlGameRoutes } from './dlGames.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);

app.set('trust proxy', CONFIG.TRUST_PROXY);
app.disable('x-powered-by');

// Security headers (Helmet + CSP with Hugging Face Spaces iframe support)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:', 'https:'],
        frameAncestors: ["'self'", 'https://huggingface.co', 'https://*.hf.space'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        ...(CONFIG.IS_PROD ? {} : { upgradeInsecureRequests: null }),
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    frameguard: false, // Controlled explicitly by CSP frame-ancestors above
  })
);

app.use(compression({ threshold: 1024 }));
app.use(
  cors({
    origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    credentials: true,
  })
);
app.use(express.json({ limit: '512kb' }));

const limiters = createRateLimiters();

// Health check endpoint (always fast, unthrottled for Docker HEALTHCHECK & HF Spaces readiness)
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    status: 'healthy',
    uptime: Math.floor(process.uptime()),
    testPhase: CONFIG.TEST_PHASE,
  });
});

app.use('/api', limiters.globalApi);

// Support BOTH Socket.IO on `/engine.io` AND legacy `/ws` WebSocket with strict CORS allowlist
const io = new SocketIOServer(server, {
  path: '/engine.io',
  transports: ['polling', 'websocket'],
  cors: {
    origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    credentials: true,
  },
});
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  if (req.url && req.url.startsWith('/ws')) {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  }
});

// Broadcast helpers (bridges Socket.IO + legacy ws)
const onlineClients = new Set();
const userSockets = new Map(); // userId -> Set<Socket>

function getOnlineCount() {
  return Math.max(1, onlineClients.size + io.engine.clientsCount);
}

function broadcast(payload) {
  const raw = JSON.stringify(payload);
  for (const ws of onlineClients) {
    if (ws.readyState === 1) ws.send(raw);
  }
  io.emit('ws:bridge', payload);
}

function emitEvent(eventName, ...args) {
  io.emit(eventName, ...args);
}

function emitToUser(userId, eventName, ...args) {
  const set = userSockets.get(userId);
  if (set) {
    for (const s of set) s.emit(eventName, ...args);
  }
}

// Hydrate AES-256-GCM encrypted DB (local + optional private HF dataset) BEFORE starting engines
await initDb();

const orchestrator = new GameOrchestrator(broadcast, emitEvent, emitToUser);
const casesCatalog = loadCasesCatalog();

const activeMines = new Map();
const activeBlackjack = new Map();
const rainChallenges = new Map();

const RAIN_CAPTCHA_ITEMS = [
  { key: 'diamond', label: 'Diamond', file: 'diamond.png' },
  { key: 'emerald', label: 'Emerald', file: 'emerald.png' },
  { key: 'golden_apple', label: 'Golden Apple', file: 'golden_apple.png' },
  { key: 'totem_of_undying', label: 'Totem of Undying', file: 'totem_of_undying.png' },
  { key: 'beacon', label: 'Beacon', file: 'beacon.png' },
  { key: 'cake', label: 'Cake', file: 'cake.png' },
  { key: 'tnt', label: 'TNT', file: 'tnt.png' },
  { key: 'trident', label: 'Trident', file: 'trident.png' },
  { key: 'dragon_egg', label: 'Dragon Egg', file: 'dragon_egg.png' },
  { key: 'nether_star', label: 'Nether Star', file: 'nether_star.png' },
  { key: 'ender_pearl', label: 'Ender Pearl', file: 'ender_pearl.png' },
  { key: 'diamond_sword', label: 'Diamond Sword', file: 'diamond_sword.png' },
];

function pubName(u) {
  if (!u) return 'Anonymous';
  return u.anon ? 'Anonymous' : u.username;
}

function pubUserRef(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: pubName(u),
    xp: u.xp || 0,
    anon: Boolean(u.anon),
  };
}

function sanitizeRecentBet(b) {
  if (!b) return b;
  const { ownerId, ...rest } = b;
  return rest;
}

function syncUserAnonState(user) {
  const db = getDb();
  const displayName = pubName(user);
  const isAnon = Boolean(user.anon);
  for (const cf of db.coinflips || []) {
    if (cf.fire && cf.fire.id === user.id) {
      cf.fire.username = displayName;
      cf.fire.anon = isAnon;
    }
    if (cf.ice && cf.ice.id === user.id) {
      cf.ice.username = displayName;
      cf.ice.anon = isAnon;
    }
  }
  for (const bt of db.battles || []) {
    for (const s of bt.seats || []) {
      if (s.user && s.user.id === user.id) {
        s.user.username = displayName;
        s.user.anon = isAnon;
      }
    }
  }
  for (const b of orchestrator.crash.bets || []) {
    if (b.userId === user.id) {
      b.username = displayName;
      b.anon = isAnon;
    }
  }
  for (const b of orchestrator.roulette.bets || []) {
    if (b.userId === user.id) {
      b.username = displayName;
      b.anon = isAnon;
    }
  }
  for (const e of orchestrator.jackpot.entries || []) {
    if (e.userId === user.id) {
      e.username = displayName;
      e.anon = isAnon;
    }
  }
  for (const dl of db.duels || []) {
    for (const s of dl.seats || []) {
      if (s && s.id === user.id) {
        s.username = displayName;
        s.anon = isAnon;
      }
    }
  }
}

function buildMathChallengeSvg(expression) {
  const w = 280;
  const h = 84;
  const chars = [...expression];
  const stepX = (w - 44) / Math.max(1, chars.length);
  const lines = [];
  for (let i = 0; i < 6; i++) {
    const x1 = Math.floor(Math.random() * 40);
    const y1 = Math.floor(12 + Math.random() * (h - 24));
    const x2 = Math.floor(w - Math.random() * 40);
    const y2 = Math.floor(12 + Math.random() * (h - 24));
    const cx = Math.floor(w / 2 + (Math.random() - 0.5) * 90);
    const cy = Math.floor(h / 2 + (Math.random() - 0.5) * 54);
    const color = i % 2 === 0 ? 'rgba(252,163,30,0.34)' : 'rgba(134,111,234,0.38)';
    lines.push(
      `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${1.2 + (i % 2)}" stroke-linecap="round"/>`
    );
  }
  const dots = [];
  for (let i = 0; i < 24; i++) {
    const dx = Math.floor(10 + Math.random() * (w - 20));
    const dy = Math.floor(10 + Math.random() * (h - 20));
    const r = (1 + Math.random() * 1.6).toFixed(1);
    dots.push(`<circle cx="${dx}" cy="${dy}" r="${r}" fill="rgba(173,163,239,0.28)"/>`);
  }
  const glyphs = chars.map((ch, idx) => {
    const x = Math.round(24 + idx * stepX + (Math.random() - 0.5) * 5);
    const y = Math.round(52 + (Math.random() - 0.5) * 12);
    const rot = Math.round((Math.random() - 0.5) * 26);
    const isOp = ['+', '-', '×', '=', '?'].includes(ch);
    const fill = isOp ? '#FCA31E' : '#FFFFFF';
    const size = isOp ? 28 : 30;
    return `<text x="${x}" y="${y}" fill="${fill}" font-family="Rubik, Arial, sans-serif" font-size="${size}" font-weight="900" transform="rotate(${rot} ${x} ${y})" style="letter-spacing:1px">${ch}</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1D1938"/><stop offset="100%" stop-color="#2E285A"/></linearGradient></defs><rect width="${w}" height="${h}" rx="8" fill="url(#bg)" stroke="#5A5499" stroke-width="1.5"/>${dots.join('')}${lines.join('')}${glyphs.join('')}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

/* ==================== STRICT COOKIE-ONLY SCOPED SESSION AUTH ==================== */
function getSessionFromCookieHeader(cookieHeader) {
  const cookies = parseCookies(cookieHeader);
  const db = getDb();

  // 1) Owner Vault Session Cookie (strictest scope: 'owner', must match u_owner)
  if (cookies[OWNER_COOKIE_NAME]) {
    const decoded = verifySessionToken(cookies[OWNER_COOKIE_NAME], 'owner');
    if (decoded && decoded.id === 'u_owner') {
      const owner = db.users.find((u) => u && u.id === 'u_owner' && u.role === 'OWNER' && !u.banned);
      if (owner) {
        return { user: owner, isOwnerSession: true, scope: 'owner' };
      }
    }
  }

  // 2) Guest Auto-Session Cookie (scope: 'guest')
  if (cookies[GUEST_COOKIE_NAME]) {
    const decoded = verifySessionToken(cookies[GUEST_COOKIE_NAME], 'guest');
    if (decoded) {
      const guest = db.users.find((u) => u && u.id === decoded.id && u.isGuest && !u.banned);
      if (guest) {
        return { user: guest, isOwnerSession: false, scope: 'guest' };
      }
    }
  }

  return { user: null, isOwnerSession: false, scope: null };
}

function getAuthSession(req) {
  return getSessionFromCookieHeader(req.headers.cookie || '');
}

function requireAuth(req, res, next) {
  const sess = getAuthSession(req);
  if (!sess.user) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Active session required.' });
  }
  req.user = sess.user;
  req.isOwnerSession = sess.isOwnerSession;
  req.sessionScope = sess.scope;
  next();
}

// Non-owners ALWAYS receive 404 Not Found — never reveal Admin endpoints exist!
function requireOwner(req, res, next) {
  const sess = getAuthSession(req);
  if (!sess.isOwnerSession || !sess.user || sess.user.role !== 'OWNER' || sess.user.id !== 'u_owner') {
    return res.status(404).json({ error: 'NOT_FOUND' });
  }
  req.user = sess.user;
  req.isOwnerSession = true;
  req.sessionScope = 'owner';
  next();
}

function requireNonTestPhaseOrOwner(req, res, next) {
  if (CONFIG.TEST_PHASE && !req.isOwnerSession) {
    return res.status(403).json({
      error: 'TEST_PHASE_LOCKED',
      message: 'Locked during Test Phase. Every visitor starts with 1B Test Gems — unlocks at HugoSMP Launch!',
    });
  }
  next();
}

function requireFeature(key) {
  return (req, res, next) => {
    const db = getDb();
    if (db.features && db.features[key] === false && !req.isOwnerSession) {
      return res.status(403).json({ error: 'DISABLED', message: `${key.toUpperCase()} is currently disabled.` });
    }
    next();
  };
}

function checkWordFilter(text) {
  const db = getDb();
  const lower = String(text || '').toLowerCase();
  for (const fp of db.filterPhrases || []) {
    if (fp.phrase && lower.includes(fp.phrase.toLowerCase())) return fp.phrase;
  }
  return null;
}

/* ==================== PUBLIC META IMAGE & BOOTSTRAP ==================== */
app.get('/api/public/meta.png', (req, res) => {
  const metaPath = path.resolve(__dirname, '..', 'public', 'assets', 'logo', 'meta.png');
  if (fs.existsSync(metaPath)) return res.sendFile(metaPath);
  res.status(404).end();
});

app.get('/api/bootstrap', (req, res) => {
  const db = getDb();
  rolloverLeaderboardPeriodsIfNeeded(db);
  const sess = getAuthSession(req);
  res.json({
    siteName: CONFIG.SITE_NAME,
    discordUrl: CONFIG.DISCORD_URL,
    totalSiteWagered: Math.floor(db.totalSiteWagered || 0),
    onlineCount: getOnlineCount(),
    minecraftServers: db.minecraftServers,
    features: db.features,
    testPhase: CONFIG.TEST_PHASE,
    testModeExcludeLeaderboard: Boolean(db.features?.testModeExcludeLeaderboard !== false),
    rain: db.rain,
    recentBets: db.recentBets.slice(0, 40).map(sanitizeRecentBet),
    user: sanitizeUser(sess.user),
    now: Date.now(),
  });
});

/* ==================== 3-LAYER PERSISTENT GUEST AUTO-INIT ==================== */
app.post('/api/auth/guest-init', limiters.guestInitApi, async (req, res, next) => {
  try {
    // Never downgrade an already-authenticated Owner session
    const current = getAuthSession(req);
    if (current.isOwnerSession && current.user) {
      return res.json({ ok: true, user: sanitizeUser(current.user) });
    }

    const cookies = parseCookies(req.headers.cookie || '');
    let cookieUserId = null;
    if (cookies[GUEST_COOKIE_NAME]) {
      const decoded = verifySessionToken(cookies[GUEST_COOKIE_NAME], 'guest');
      if (decoded?.id) cookieUserId = decoded.id;
    }

    const cleanDevId = normalizeClientFp(req.body?.devId);
    const cleanHwFp = normalizeClientFp(req.body?.hwFp);
    const cleanFp = normalizeClientFp(req.body?.fp);
    const clientIp = getClientIp(req);

    const devIdHash = cleanDevId ? hmacHash(cleanDevId, 'dev') : null;
    const hwIpHash = cleanHwFp ? hmacHash(`${cleanHwFp}|${clientIp}`, 'hwip') : null;
    const fpHash = cleanFp ? hmacHash(cleanFp, 'fp') : null;
    const lockKey = devIdHash || hwIpHash || fpHash || hmacHash(clientIp, 'ip');

    // Serialize simultaneous first-load requests from the exact same visitor/device only
    const result = await withUserLock(`guest_init:${lockKey}`, async () =>
      findOrCreateGuest({
        cookieUserId,
        devIdHash,
        hwIpHash,
        fpHash,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 64),
      })
    );

    if (result.banned || !result.user) {
      return res.status(403).json({ error: 'BANNED', message: result.banReason || 'Access suspended.' });
    }

    const token = signGuestToken(result.user);
    setSessionCookie(res, req, {
      name: GUEST_COOKIE_NAME,
      token,
      maxAgeSec: 365 * 24 * 60 * 60,
      sameSite: 'Lax',
      allowCrossSiteIframe: true,
    });

    res.json({ ok: true, created: result.created, user: sanitizeUser(result.user) });
  } catch (err) {
    next(err);
  }
});

/* ==================== HIDDEN 3-FACTOR OWNER VAULT AUTH ==================== */
app.post('/api/vault/:secretPath/login', limiters.vaultApi, (req, res) => {
  // Factor 1: Secret URL Path (timing-safe; returns 404 on mismatch so Vault is invisible)
  const suppliedPath = String(req.params.secretPath || '');
  if (!timingSafeStrEqual(suppliedPath, CONFIG.ADMIN_SECRET_PATH)) {
    return res.status(404).json({ error: 'NOT_FOUND' });
  }

  // Per-IP Brute-Force Lockout: 5 failed attempts -> 30-minute ban
  const ipHash = hmacHash(getClientIp(req), 'vault');
  const lockout = checkVaultLockout(ipHash);
  if (lockout.locked) {
    res.setHeader('Retry-After', String(lockout.retryAfterSec));
    return res.status(429).json({
      error: 'LOCKED_OUT',
      retryAfterSec: lockout.retryAfterSec,
      message: 'Too many failed attempts. Try again in 30 minutes.',
    });
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const masterKey = typeof req.body?.masterKey === 'string' ? req.body.masterKey.trim() : '';

  // Factor 2 & Factor 3: Master Password (bcrypt) + 256-Bit Master Key (timing-safe)
  const passwordValid = password.length > 0 && password.length <= 256 && bcrypt.compareSync(password, CONFIG.ADMIN_PASSWORD_HASH);
  const keyValid = timingSafeStrEqual(masterKey, CONFIG.ADMIN_MASTER_KEY);

  if (!passwordValid || !keyValid) {
    recordVaultFailure(ipHash);
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Authentication failed.' });
  }

  clearVaultFailures(ipHash);
  const db = getDb();
  const owner = db.users.find((u) => u && u.id === 'u_owner' && u.role === 'OWNER');
  if (!owner) {
    return res.status(500).json({ error: 'OWNER_UNAVAILABLE' });
  }

  const token = signOwnerToken(owner);
  setSessionCookie(res, req, {
    name: OWNER_COOKIE_NAME,
    token,
    maxAgeSec: 12 * 60 * 60,
    sameSite: 'Strict',
    allowCrossSiteIframe: false,
  });

  res.json({ ok: true, user: sanitizeUser(owner) });
});

function handleVaultLogout(req, res) {
  clearSessionCookie(res, req, { name: OWNER_COOKIE_NAME, sameSite: 'Strict' });
  res.json({ ok: true, success: true });
}
app.post('/api/vault/logout', handleVaultLogout);
app.post('/api/auth/logout', handleVaultLogout);

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

app.get('/api/user', requireAuth, (req, res) => {
  res.json(sanitizeUser(req.user));
});

app.get('/api/user/:id/profile', (req, res) => {
  const db = getDb();
  const param = String(req.params.id || '').trim();
  if (param.toLowerCase() === 'anonymous' || param.startsWith('anon_')) {
    return res.status(403).json({ error: 'ANONYMOUS_PROFILE', message: 'This player has Anonymous Mode enabled.' });
  }
  const u = db.users.find((x) => x.id === param || x.username.toLowerCase() === param.toLowerCase());
  if (!u) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  const viewerSess = getAuthSession(req);
  const isSelfOrOwner = Boolean(viewerSess.user && (viewerSess.user.id === u.id || viewerSess.isOwnerSession));
  if (u.anon && !isSelfOrOwner) {
    return res.json({
      id: `anon_${sha256(u.id).slice(0, 10)}`,
      username: 'Anonymous',
      role: 'USER',
      xp: u.xp,
      level: xpToLevel(u.xp),
      wagered: Math.floor(u.wagered || 0),
      deposited: 0,
      withdrawn: 0,
      profit: 0,
      anon: true,
      hidden: true,
    });
  }
  res.json({
    id: u.id,
    username: u.username,
    role: u.role === 'OWNER' ? 'OWNER' : 'USER',
    xp: u.xp,
    level: xpToLevel(u.xp),
    wagered: Math.floor(u.wagered || 0),
    deposited: Math.floor(u.deposited || 0),
    withdrawn: Math.floor(u.withdrawn || 0),
    profit: Math.floor((u.withdrawn || 0) + (u.balance || 0) - (u.deposited || 0)),
    anon: Boolean(u.anon),
  });
});

/* ==================== CHAT & RAIN (XSS-HARDENED, RATE-LIMITED & ANTI-BOT) ==================== */
function handleSendChatMessage(user, room, rawContent, replyTo = null, isOwnerSession = false) {
  const db = getDb();
  if (db.features?.chat === false && !isOwnerSession) return { error: 'CHAT_DISABLED' };
  if (user.muted) return { error: 'MUTED' };
  const content = sanitizeChatText(rawContent, 260);
  if (!content) return { error: 'EMPTY_MESSAGE', message: 'Message cannot be empty.' };

  // Slash command: /tip <username> <amount> (blocked for non-owners during Test Phase!)
  if (content.startsWith('/tip ')) {
    if ((CONFIG.TEST_PHASE || db.features?.tips === false) && !isOwnerSession) {
      return {
        status: 403,
        error: 'TEST_PHASE_LOCKED',
        message: 'Tipping is locked during the Test Phase.',
      };
    }
    const parts = content.split(/\s+/);
    const targetName = parts[1];
    const amt = parseSafeIntBet(String(parts[2] || '').replace(/[,_]/g, ''), 100);
    if (!targetName || amt === null) return { error: 'Usage: /tip <username> <amount> (min 100 Gems)' };
    if (user.balance < amt) return { error: 'INSUFFICIENT_BALANCE' };
    const target = db.users.find((u) => u.username.toLowerCase() === targetName.toLowerCase());
    if (!target || target.id === user.id) return { error: 'USER_NOT_FOUND' };
    user.balance -= amt;
    target.balance += amt;
    target.notifications.unshift({
      id: `n_${randomHex(4)}`,
      type: 'tip',
      title: 'TIP RECEIVED',
      from: pubName(user),
      amount: amt,
      createdAt: Date.now(),
    });
    const tipChatMsg = {
      id: `cm_${randomHex(5)}`,
      type: 'tip',
      username: pubName(user),
      recipient: pubName(target),
      amount: amt,
      createdAt: Date.now(),
    };
    db.chatMessages[room].push(tipChatMsg);
    if (db.chatMessages[room].length > 80) db.chatMessages[room].shift();
    saveDb();
    broadcast({ type: 'chat:message', room, message: tipChatMsg });
    emitEvent('chat:pushMessage', tipChatMsg);
    broadcast({ type: 'user:balance', userId: user.id, balance: user.balance });
    broadcast({ type: 'user:balance', userId: target.id, balance: target.balance });
    emitToUser(user.id, 'balance', 'set', Math.floor(user.balance), 0);
    emitToUser(target.id, 'balance', 'set', Math.floor(target.balance), 0);
    emitToUser(target.id, 'sound', 'deposit');
    return { ok: true, message: tipChatMsg, balance: user.balance };
  }

  // Slash command: /delete <messageId> (Owner Vault session ONLY)
  if (content.startsWith('/delete ') && isOwnerSession && user.role === 'OWNER') {
    const idToDelete = content.split(/\s+/)[1];
    if (idToDelete) {
      db.chatMessages[room] = (db.chatMessages[room] || []).filter((m) => m.id !== idToDelete);
      saveDb();
      broadcast({ type: 'chat:delete', room, id: idToDelete });
      emitEvent('chat:deleteMessage', idToDelete);
      return { ok: true, deleted: idToDelete };
    }
  }

  // Chat Word Filter check
  const blocked = checkWordFilter(content);
  if (blocked) {
    return { error: 'MESSAGE_BLOCKED', message: 'Your message contains a filtered phrase.' };
  }

  // Auto-detect Case Battle link for interactive Battle Card embed
  let battleCard = null;
  const battleMatch = content.match(/\/battle\/(bt_[A-Za-z0-9_]+)/i);
  if (battleMatch) {
    const b = db.battles.find((x) => x.id === battleMatch[1]);
    if (b) battleCard = orchestrator.toBattleCard(b);
  }

  const safeReplyTo =
    replyTo && typeof replyTo === 'object'
      ? {
          id: sanitizeChatText(replyTo.id || '', 40),
          username: sanitizeChatText(replyTo.username || '', 24),
          content: sanitizeChatText(replyTo.content || '', 120),
        }
      : null;

  const msg = {
    id: `cm_${randomHex(5)}`,
    type: battleCard ? 'battlecard' : 'user',
    userId: user.anon ? `anon_${sha256(user.id).slice(0, 10)}` : user.id,
    username: pubName(user),
    anon: Boolean(user.anon),
    role: user.anon ? 'USER' : user.role === 'OWNER' ? 'OWNER' : 'USER',
    xp: user.xp,
    content,
    battleCard,
    replyTo: safeReplyTo,
    createdAt: Date.now(),
  };
  db.chatMessages[room].push(msg);
  if (db.chatMessages[room].length > 80) db.chatMessages[room].shift();
  saveDb();
  broadcast({ type: 'chat:message', room, message: msg });
  emitEvent('chat:pushMessage', msg);
  return { ok: true, message: msg };
}

app.get('/api/chat/:room', (req, res) => {
  const db = getDb();
  const room = ['en', 'de', 'tr'].includes(req.params.room) ? req.params.room : 'en';
  const msgs = (db.chatMessages[room] || []).map((m) => {
    if (m.type === 'battlecard' && m.battleCard?.id) {
      const b = db.battles.find((x) => x.id === m.battleCard.id);
      if (b) return { ...m, battleCard: orchestrator.toBattleCard(b) };
    }
    return m;
  });
  res.json({
    room,
    messages: msgs,
    online: {
      en: getOnlineCount(),
      de: 1,
      tr: 1,
    },
  });
});

app.post(
  '/api/chat/:room',
  limiters.chatApi,
  requireAuth,
  lockedUserRoute((req, res) => {
    const room = ['en', 'de', 'tr'].includes(req.params.room) ? req.params.room : 'en';
    const result = handleSendChatMessage(req.user, room, req.body?.content, req.body?.replyTo, req.isOwnerSession);
    if (result.error) return res.status(result.status || 400).json(result);
    res.json(result);
  })
);

app.delete('/api/chat/:room/:id', requireOwner, (req, res) => {
  const db = getDb();
  const room = ['en', 'de', 'tr'].includes(req.params.room) ? req.params.room : 'en';
  db.chatMessages[room] = (db.chatMessages[room] || []).filter((m) => m.id !== req.params.id);
  saveDb();
  broadcast({ type: 'chat:delete', room, id: req.params.id });
  emitEvent('chat:deleteMessage', req.params.id);
  res.json({ ok: true });
});

app.post(
  '/api/rain/tip',
  limiters.betApi,
  requireAuth,
  requireFeature('rain'),
  lockedUserRoute((req, res) => {
    const amount = parseSafeIntBet(req.body?.amount, 1_000);
    if (amount === null) return res.status(400).json({ error: 'Minimum Rain tip is 1,000 Gems.' });
    if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
    const db = getDb();
    req.user.balance -= amount;
    db.rain.pool += amount;
    const tipMsg = {
      id: `cm_${randomHex(5)}`,
      type: 'raintip',
      username: pubName(req.user),
      anon: Boolean(req.user.anon),
      amount,
      createdAt: Date.now(),
    };
    for (const room of Object.keys(db.chatMessages)) {
      db.chatMessages[room].push(tipMsg);
      if (db.chatMessages[room].length > 80) db.chatMessages[room].shift();
    }
    saveDb();
    broadcast({ type: 'rain:update', rain: db.rain });
    broadcast({ type: 'chat:message', room: 'all', message: tipMsg });
    broadcast({ type: 'user:balance', userId: req.user.id, balance: req.user.balance });
    emitEvent('rain:pot', db.rain.pool);
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    res.json({ ok: true, balance: req.user.balance, rain: db.rain });
  })
);

app.post('/api/rain/challenge', requireAuth, requireFeature('rain'), (req, res) => {
  const db = getDb();
  if (!db.rain.activeClaim) {
    return res.status(400).json({ error: 'NO_ACTIVE_RAIN', message: 'No active rain right now.' });
  }
  if (db.rain.claimers.includes(req.user.id)) {
    return res.status(400).json({ error: 'ALREADY_JOINED_RAIN', message: 'You already joined this rain!' });
  }
  const now = Date.now();
  for (const [cid, ch] of rainChallenges.entries()) {
    if (ch.expiresAt <= now) rainChallenges.delete(cid);
  }

  const requestedMode = req.body?.mode;
  const mode =
    requestedMode === 'items' || requestedMode === 'math'
      ? requestedMode
      : Math.random() < 0.55
        ? 'items'
        : 'math';
  const challengeId = `rc_${randomHex(8)}`;
  const expiresAt = now + 60_000;

  if (mode === 'items') {
    const pool = [...RAIN_CAPTCHA_ITEMS].sort(() => Math.random() - 0.5).slice(0, 6);
    const target = pool[Math.floor(Math.random() * pool.length)];
    const optionFiles = new Map();
    let correctToken = '';
    const options = pool.map((item) => {
      const token = randomHex(8);
      optionFiles.set(token, item.file);
      if (item.key === target.key) correctToken = token;
      return {
        token,
        img: `/api/rain/challenge-img/${challengeId}/${token}`,
      };
    });
    rainChallenges.set(challengeId, {
      userId: req.user.id,
      rainId: db.rain.activeClaim.id,
      mode: 'items',
      correctToken,
      optionFiles,
      attemptsLeft: 3,
      expiresAt,
    });
    return res.json({
      ok: true,
      challengeId,
      mode: 'items',
      prompt: `Select the ${target.label}`,
      targetLabel: target.label,
      options,
      attemptsLeft: 3,
      expiresAt,
    });
  }

  const opPick = Math.floor(Math.random() * 3);
  let a, b, answerVal, expr;
  if (opPick === 0) {
    a = 6 + Math.floor(Math.random() * 19);
    b = 4 + Math.floor(Math.random() * 15);
    answerVal = a + b;
    expr = `${a} + ${b} = ?`;
  } else if (opPick === 1) {
    a = 15 + Math.floor(Math.random() * 20);
    b = 3 + Math.floor(Math.random() * 12);
    answerVal = a - b;
    expr = `${a} - ${b} = ?`;
  } else {
    a = 3 + Math.floor(Math.random() * 7);
    b = 2 + Math.floor(Math.random() * 7);
    answerVal = a * b;
    expr = `${a} × ${b} = ?`;
  }

  const valuesSet = new Set([answerVal]);
  let guard = 0;
  while (valuesSet.size < 6 && guard++ < 50) {
    const offset = (Math.floor(Math.random() * 9) + 1) * (Math.random() < 0.5 ? -1 : 1);
    const candidate = answerVal + offset;
    if (candidate > 0) valuesSet.add(candidate);
  }
  const shuffledVals = [...valuesSet].sort(() => Math.random() - 0.5);
  let correctToken = '';
  const options = shuffledVals.map((val) => {
    const token = randomHex(8);
    if (val === answerVal) correctToken = token;
    return { token, label: String(val) };
  });

  rainChallenges.set(challengeId, {
    userId: req.user.id,
    rainId: db.rain.activeClaim.id,
    mode: 'math',
    correctToken,
    attemptsLeft: 3,
    expiresAt,
  });

  return res.json({
    ok: true,
    challengeId,
    mode: 'math',
    prompt: 'Solve the equation to prove you are human',
    svgDataUrl: buildMathChallengeSvg(expr),
    options,
    attemptsLeft: 3,
    expiresAt,
  });
});

app.get('/api/rain/challenge-img/:challengeId/:token', (req, res) => {
  const ch = rainChallenges.get(req.params.challengeId);
  if (!ch || ch.expiresAt <= Date.now() || !ch.optionFiles) {
    return res.status(404).end();
  }
  const file = ch.optionFiles.get(req.params.token);
  if (!file) return res.status(404).end();
  const abs = path.resolve(__dirname, '..', 'public', 'assets', 'cases-media', 'public', 'items', file);
  if (!fs.existsSync(abs)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(abs);
});

app.post(
  '/api/rain/join',
  requireAuth,
  requireFeature('rain'),
  lockedUserRoute((req, res) => {
    const db = getDb();
    if (!db.rain.activeClaim) return res.status(400).json({ error: 'No active rain right now.' });
    if (db.rain.claimers.includes(req.user.id)) return res.status(400).json({ error: 'ALREADY_JOINED_RAIN' });

    const { challengeId, answer } = req.body || {};
    if (!challengeId || !answer) {
      return res.status(400).json({
        error: 'ANTI_BOT_REQUIRED',
        message: 'Please complete the anti-bot verification challenge to join Tip Rain.',
      });
    }

    const ch = rainChallenges.get(String(challengeId));
    if (!ch || ch.userId !== req.user.id || ch.rainId !== db.rain.activeClaim.id || ch.expiresAt <= Date.now()) {
      rainChallenges.delete(String(challengeId));
      return res.status(400).json({
        error: 'CHALLENGE_EXPIRED',
        message: 'Verification expired. Please solve a fresh anti-bot challenge.',
      });
    }

    if (!timingSafeStrEqual(String(answer), ch.correctToken)) {
      ch.attemptsLeft -= 1;
      if (ch.attemptsLeft <= 0) {
        rainChallenges.delete(String(challengeId));
        return res.status(400).json({
          error: 'CHALLENGE_FAILED',
          attemptsLeft: 0,
          message: 'Too many wrong attempts! Loading a new challenge...',
        });
      }
      return res.status(400).json({
        error: 'INVALID_CAPTCHA',
        attemptsLeft: ch.attemptsLeft,
        message: `Wrong selection! ${ch.attemptsLeft} ${ch.attemptsLeft === 1 ? 'try' : 'tries'} left.`,
      });
    }

    rainChallenges.delete(String(challengeId));
    db.rain.claimers.push(req.user.id);
    saveDb();
    broadcast({ type: 'rain:update', rain: db.rain });
    emitToUser(req.user.id, 'rain:user', { joined: true });
    res.json({ ok: true, rain: db.rain });
  })
);

/* ==================== 1. CRASH ==================== */
app.get('/api/crash/state', (req, res) => {
  res.json(orchestrator.getCrashPublicState());
});

app.post(
  '/api/crash/bet',
  limiters.betApi,
  requireAuth,
  requireFeature('crash'),
  lockedUserRoute((req, res) => {
    const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
    const rawAuto = req.body?.autoCashout ?? req.body?.autoCashoutPoint;
    const autoCashout = rawAuto ? Number(rawAuto) : null;
    if (orchestrator.crash.status !== 'waiting') {
      return res.status(400).json({ error: 'CRASH_ALREADY_STARTED' });
    }
    if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
    if (autoCashout !== null && (!Number.isFinite(autoCashout) || autoCashout < 1.01)) {
      return res.status(400).json({ error: 'INVALID_AUTO_CASHOUT' });
    }
    if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
    if (orchestrator.crash.bets.some((b) => b.userId === req.user.id)) {
      return res.status(400).json({ error: 'ALREADY_BET' });
    }
    req.user.balance -= amount;
    const newBet = {
      id: `cb_${orchestrator.crash.roundId}_${randomHex(3)}`,
      userId: req.user.id,
      username: req.user.anon ? 'Anonymous' : req.user.username,
      xp: req.user.xp,
      amount,
      autoCashout: autoCashout && autoCashout >= 1.01 ? Number(autoCashout.toFixed(2)) : null,
      cashedOut: false,
      cashoutAt: null,
      payout: 0,
      isBot: false,
    };
    orchestrator.crash.bets.unshift(newBet);
    saveDb();
    broadcast({ type: 'crash:state', data: orchestrator.getCrashPublicState() });
    emitEvent('crash:bets', [newBet]);
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    res.json({ ok: true, success: true, balance: req.user.balance });
  })
);

app.post(
  '/api/crash/cashout',
  limiters.betApi,
  requireAuth,
  requireFeature('crash'),
  lockedUserRoute((req, res) => {
    if (orchestrator.crash.status !== 'flying') {
      return res.status(400).json({ error: 'CRASH_NOT_STARTED' });
    }
    const bet = orchestrator.crash.bets.find((b) => b.userId === req.user.id && !b.cashedOut);
    if (!bet) return res.status(400).json({ error: 'NO_ACTIVE_BET' });
    const multi = orchestrator.crash.payout;
    const payout = Math.floor(bet.amount * multi);
    bet.cashedOut = true;
    bet.cashoutAt = multi;
    bet.payout = payout;
    req.user.balance += payout;
    orchestrator.recordBet({ game: 'crash', user: req.user, wager: bet.amount, multiplier: multi, payout });
    broadcast({ type: 'crash:state', data: orchestrator.getCrashPublicState() });
    emitEvent('crash:cashout', { id: bet.id, userId: req.user.id, cashoutPoint: multi, winnings: payout });
    res.json({ ok: true, success: true, multi, payout, balance: req.user.balance });
  })
);

/* ==================== 2. ROULETTE ==================== */
app.get('/api/roulette/state', (req, res) => {
  res.json(orchestrator.getRoulettePublicState());
});

app.post(
  '/api/roulette/bet',
  limiters.betApi,
  requireAuth,
  requireFeature('roulette'),
  lockedUserRoute((req, res) => {
    const color = rouletteColorCode(req.body?.color);
    const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
    if (!color) return res.status(400).json({ error: 'INVALID_COLOR' });
    if (orchestrator.roulette.status !== 'betting') return res.status(400).json({ error: 'ROULETTE_ROLLING' });
    if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
    if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

    req.user.balance -= amount;
    const existing = orchestrator.roulette.bets.find((b) => b.userId === req.user.id && b.color === color);
    if (existing) {
      existing.amount += amount;
      emitEvent('roulette:bet:update', existing);
    } else {
      const newBet = {
        id: `rb_${orchestrator.roulette.roundId}_${randomHex(3)}`,
        userId: req.user.id,
        username: req.user.anon ? 'Anonymous' : req.user.username,
        xp: req.user.xp,
        color,
        amount,
        isBot: false,
      };
      orchestrator.roulette.bets.push(newBet);
      emitEvent('roulette:bets', [newBet]);
    }
    saveDb();
    broadcast({ type: 'roulette:state', data: orchestrator.getRoulettePublicState() });
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    res.json({ ok: true, success: true, balance: req.user.balance });
  })
);

/* ==================== 3. COINFLIP ==================== */
function sanitizeCoinflip(cf) {
  if (!cf) return null;
  const started = cf.status !== 'waiting';
  return {
    ...cf,
    serverSeed: started ? cf.serverSeed : null,
  };
}

app.get('/api/coinflips', (req, res) => {
  const db = getDb();
  res.json({ coinflips: db.coinflips.map(sanitizeCoinflip), now: Date.now() });
});

const handleCreateCoinflip = lockedUserRoute((req, res) => {
  const side = req.body?.side === 'ice' ? 'ice' : 'fire';
  const amount = parseSafeIntBet(req.body?.amount, 50);
  if (amount === null) return res.status(400).json({ error: 'Minimum Coinflip is 50 Gems.' });
  if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
  const db = getDb();
  req.user.balance -= amount;
  const serverSeed = randomHex(24);
  const cf = {
    id: `cf_${randomHex(5)}`,
    amount,
    ownerSide: side,
    fire: side === 'fire' ? pubUserRef(req.user) : null,
    ice: side === 'ice' ? pubUserRef(req.user) : null,
    status: 'waiting',
    winnerSide: null,
    serverSeed,
    serverSeedHash: sha256(serverSeed),
    clientSeed: null,
    startedAt: null,
    flipAt: null,
    endsAt: null,
    createdAt: Date.now(),
  };
  db.coinflips.unshift(cf);
  if (db.coinflips.length > 40) db.coinflips.length = 40;
  saveDb();
  const safeList = db.coinflips.map(sanitizeCoinflip);
  const safeCf = sanitizeCoinflip(cf);
  broadcast({ type: 'coinflip:update', coinflips: safeList });
  emitEvent('coinflips:push', safeCf);
  emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
  res.json({ ok: true, success: true, coinflip: safeCf, balance: req.user.balance });
});

function resolveCoinflip(cf, joiner, isBot = false) {
  const db = getDb();
  const oppSide = cf.ownerSide === 'fire' ? 'ice' : 'fire';
  cf[oppSide] = isBot
    ? { id: joiner.id, username: joiner.username, xp: joiner.xp, isBot: true }
    : { ...pubUserRef(joiner), isBot: false };
  const eosHash = randomHex(32);
  cf.clientSeed = eosHash;
  const winnerSide = computeCoinflipSide(cf.serverSeed || randomHex(16), eosHash);
  cf.winnerSide = winnerSide;
  cf.status = 'flipping';
  const now = Date.now();
  const countdownMs = 5000;
  const totalFlipMs = 10500;
  cf.startedAt = now;
  cf.flipAt = now + countdownMs;
  cf.endsAt = now + totalFlipMs;
  saveDb();

  const safeCf = sanitizeCoinflip(cf);
  broadcast({ type: 'coinflip:update', coinflips: db.coinflips.map(sanitizeCoinflip), countdownId: cf.id });
  emitEvent('coinflip:join', safeCf);
  emitEvent('coinflip:commit', { id: cf.id, clientSeed: eosHash, flipAt: cf.flipAt });
  emitEvent('coinflip:started', safeCf);

  const owner = cf[cf.ownerSide];
  if (owner && !owner.isBot) {
    emitToUser(owner.id, 'coinflip:own:started', safeCf);
  }

  setTimeout(() => {
    cf.status = 'ended';
    const pot = Math.floor(cf.amount * 2 * 0.96);
    for (const s of ['fire', 'ice']) {
      const p = cf[s];
      if (!p || p.isBot) continue;
      const u = db.users.find((x) => x.id === p.id);
      if (!u) continue;
      const won = s === winnerSide;
      if (won) {
        u.balance += pot;
        broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
      } else {
        emitToUser(u.id, 'sound', 'lose');
      }
      orchestrator.recordBet({
        game: 'coinflip',
        user: u,
        wager: cf.amount,
        multiplier: won ? 1.92 : 0,
        payout: won ? pot : 0,
      });
    }
    saveDb();
    broadcast({ type: 'coinflip:update', coinflips: db.coinflips.map(sanitizeCoinflip), resolvedId: cf.id });
  }, totalFlipMs);

  return safeCf;
}

const handleJoinCoinflip = lockedUserRoute((req, res) => {
  const db = getDb();
  const cf = db.coinflips.find((c) => c.id === req.params.id);
  if (!cf || cf.status !== 'waiting') return res.status(400).json({ error: 'COINFLIP_UNAVAILABLE' });
  if (cf[cf.ownerSide]?.id === req.user.id) return res.status(400).json({ error: 'Use Call Bot to play against a bot.' });
  if (req.user.balance < cf.amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
  req.user.balance -= cf.amount;
  const resolved = resolveCoinflip(cf, req.user, false);
  emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
  res.json({ ok: true, success: true, coinflip: resolved, balance: req.user.balance });
});

const handleBotCoinflip = lockedUserRoute((req, res) => {
  const db = getDb();
  const cf = db.coinflips.find((c) => c.id === req.params.id);
  if (!cf || cf.status !== 'waiting') return res.status(400).json({ error: 'COINFLIP_UNAVAILABLE' });
  if (cf[cf.ownerSide]?.id !== req.user.id) {
    return res.status(403).json({ error: 'Only the coinflip creator can call a bot.' });
  }
  const botNames = ['HugoBot', 'EndermanBot', 'VillagerBot', 'BlazeBot'];
  const bot = { id: `bot_${randomHex(3)}`, username: botNames[Math.floor(Math.random() * botNames.length)], xp: 4_500_000 };
  const resolved = resolveCoinflip(cf, bot, true);
  res.json({ ok: true, success: true, coinflip: resolved, balance: req.user.balance });
});

app.post('/api/coinflips/create', limiters.betApi, requireAuth, requireFeature('coinflip'), handleCreateCoinflip);
app.post('/api/coinflip/create', limiters.betApi, requireAuth, requireFeature('coinflip'), handleCreateCoinflip);
app.post('/api/coinflips/:id/join', limiters.betApi, requireAuth, requireFeature('coinflip'), handleJoinCoinflip);
app.post('/api/coinflip/:id/join', limiters.betApi, requireAuth, requireFeature('coinflip'), handleJoinCoinflip);
app.post('/api/coinflips/:id/bot', limiters.betApi, requireAuth, requireFeature('coinflip'), handleBotCoinflip);
app.post('/api/coinflip/:id/bot', limiters.betApi, requireAuth, requireFeature('coinflip'), handleBotCoinflip);

/* ==================== 4. JACKPOT ==================== */
app.get('/api/jackpot/state', (req, res) => {
  res.json(orchestrator.getJackpotPublicState());
});

app.post(
  '/api/jackpot/join',
  limiters.betApi,
  requireAuth,
  requireFeature('jackpot'),
  lockedUserRoute((req, res) => {
    const amount = parseSafeIntBet(req.body?.amount, 50);
    if (amount === null) return res.status(400).json({ error: 'Minimum Jackpot deposit is 50 Gems.' });
    if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
    try {
      req.user.balance -= amount;
      orchestrator.addJackpotEntry({
        userId: req.user.id,
        username: req.user.anon ? 'Anonymous' : req.user.username,
        xp: req.user.xp,
        amount,
        isBot: false,
      });
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      res.json({ ok: true, success: true, balance: req.user.balance, state: orchestrator.getJackpotPublicState() });
    } catch (e) {
      req.user.balance += amount;
      res.status(400).json({ error: e.message });
    }
  })
);

app.post(
  '/api/jackpot/bot',
  limiters.betApi,
  requireAuth,
  requireFeature('jackpot'),
  lockedUserRoute((req, res) => {
    try {
      const state = orchestrator.getJackpotPublicState();
      const baseAmt = state.entries?.length
        ? Math.max(1_000, Math.floor(state.entries[0].amount * (0.6 + Math.random() * 0.8)))
        : 25_000;
      const botNames = ['HugoBot', 'EndermanBot', 'VillagerBot', 'BlazeBot', 'WardenBot'];
      const botName = botNames[Math.floor(Math.random() * botNames.length)];
      orchestrator.addJackpotEntry({
        userId: `bot_${randomHex(4)}`,
        username: botName,
        xp: 4_500_000,
        amount: baseAmt,
        isBot: true,
      });
      saveDb();
      res.json({ ok: true, success: true, state: orchestrator.getJackpotPublicState() });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  })
);

/* ==================== 5. MINES ==================== */
function publicMinesState(g) {
  if (!g) return null;
  const revealedCount = g.revealed.length;
  const currentMulti = revealedCount > 0 ? computeMinesMultiplier(g.mineCount, revealedCount) : 1;
  const nextMulti = computeMinesMultiplier(g.mineCount, revealedCount + 1);
  return {
    id: g.id,
    amount: g.amount,
    mineCount: g.mineCount,
    minesCount: g.mineCount,
    revealed: g.revealed,
    status: g.status,
    currentMulti,
    nextMulti,
    currentPayout: Math.floor(g.amount * currentMulti),
    nextPayout: Math.floor(g.amount * nextMulti),
    mines: g.status === 'active' ? [] : g.mines,
    hitMine: g.hitMine ?? null,
    nonce: g.nonce,
  };
}

app.get('/api/mines', requireAuth, (req, res) => {
  const g = activeMines.get(req.user.id);
  res.json({ activeGame: Boolean(g && g.status === 'active'), game: publicMinesState(g) });
});
app.get('/api/mines/active', requireAuth, (req, res) => {
  res.json({ game: publicMinesState(activeMines.get(req.user.id)) });
});

app.post(
  '/api/mines/start',
  limiters.betApi,
  requireAuth,
  requireFeature('mines'),
  lockedUserRoute((req, res) => {
    if (activeMines.get(req.user.id)?.status === 'active') {
      return res.status(400).json({ error: 'MINES_GAME_ACTIVE' });
    }
    const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
    const mineCount = parseSafeIntBet(req.body?.mines ?? req.body?.minesCount ?? 3, 1, 24);
    if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
    if (mineCount === null) return res.status(400).json({ error: 'Mines must be between 1 and 24.' });
    if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

    req.user.balance -= amount;
    req.user.nonce = (req.user.nonce || 0) + 1;
    const mines = computeMinesPositions(req.user.serverSeed, req.user.clientSeed, req.user.nonce, mineCount);
    const game = {
      id: `m_${randomHex(4)}`,
      amount,
      mineCount,
      mines,
      revealed: [],
      status: 'active',
      nonce: req.user.nonce,
    };
    activeMines.set(req.user.id, game);
    saveDb();
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    res.json({ ok: true, success: true, game: publicMinesState(game), balance: req.user.balance });
  })
);

app.post(
  '/api/mines/reveal',
  limiters.betApi,
  requireAuth,
  requireFeature('mines'),
  lockedUserRoute((req, res) => {
    const game = activeMines.get(req.user.id);
    if (!game || game.status !== 'active') return res.status(400).json({ error: 'NO_ACTIVE_MINES' });
    const tile = parseSafeIntBet(req.body?.tile ?? req.body?.field, 0, 24);
    if (tile === null || game.revealed.includes(tile)) {
      return res.status(400).json({ error: 'INVALID_TILE' });
    }
    if (game.mines.includes(tile)) {
      game.status = 'busted';
      game.hitMine = tile;
      orchestrator.recordBet({ game: 'mines', user: req.user, wager: game.amount, multiplier: 0, payout: 0 });
      return res.json({ ok: true, success: true, hit: 'mine', game: publicMinesState(game), balance: req.user.balance });
    }
    game.revealed.push(tile);
    const safeTotal = 25 - game.mineCount;
    if (game.revealed.length >= safeTotal) {
      const multi = computeMinesMultiplier(game.mineCount, game.revealed.length);
      const payout = Math.floor(game.amount * multi);
      game.status = 'cashed';
      req.user.balance += payout;
      orchestrator.recordBet({ game: 'mines', user: req.user, wager: game.amount, multiplier: multi, payout, silentSound: true });
      return res.json({
        ok: true,
        success: true,
        hit: 'gem',
        autoCashout: true,
        payout,
        game: publicMinesState(game),
        balance: req.user.balance,
      });
    }
    res.json({ ok: true, success: true, hit: 'gem', game: publicMinesState(game), balance: req.user.balance });
  })
);

app.post(
  '/api/mines/cashout',
  limiters.betApi,
  requireAuth,
  requireFeature('mines'),
  lockedUserRoute((req, res) => {
    const game = activeMines.get(req.user.id);
    if (!game || game.status !== 'active') return res.status(400).json({ error: 'NO_ACTIVE_MINES' });
    if (game.revealed.length === 0) return res.status(400).json({ error: 'Reveal at least 1 tile before cashing out.' });
    const multi = computeMinesMultiplier(game.mineCount, game.revealed.length);
    const payout = Math.floor(game.amount * multi);
    game.status = 'cashed';
    req.user.balance += payout;
    orchestrator.recordBet({ game: 'mines', user: req.user, wager: game.amount, multiplier: multi, payout, silentSound: true });
    res.json({ ok: true, success: true, multi, payout, game: publicMinesState(game), balance: req.user.balance });
  })
);

/* ==================== 6. BLACKJACK ==================== */
function getBjActions(g, userBalance) {
  if (!g || g.status !== 'playing') return [];
  const hand = g.hands[g.activeHand];
  if (!hand) return [];
  const val = bjValue(hand.cards);
  const actions = val >= 21 ? ['stand'] : ['hit', 'stand'];
  if (val < 21 && hand.cards.length === 2 && userBalance >= hand.bet) {
    actions.push('double');
  }
  if (
    val < 21 &&
    g.hands.length < 4 &&
    hand.cards.length === 2 &&
    bjValue([hand.cards[0]]) === bjValue([hand.cards[1]]) &&
    userBalance >= hand.bet
  ) {
    actions.push('split');
  }
  const dealerUpIsAce = g.dealerCards[0]?.slice(1) === 'A';
  const insuranceCost = Math.floor(g.baseBet * 0.5);
  if (
    dealerUpIsAce &&
    !g.insured &&
    g.hands.length === 1 &&
    hand.cards.length === 2 &&
    insuranceCost > 0 &&
    userBalance >= insuranceCost
  ) {
    actions.push('insurance');
  }
  return actions;
}

function publicBjState(g, userBalance = 0) {
  if (!g) return null;
  const hideHole = g.status === 'playing';
  return {
    id: g.id,
    status: g.status,
    amount: g.baseBet,
    hands: g.hands.map((h) => ({ ...h, value: bjValue(h.cards) })),
    activeHand: g.activeHand,
    dealerCards: hideHole ? [g.dealerCards[0], 'HIDDEN'] : g.dealerCards,
    dealerValue: hideHole ? bjValue([g.dealerCards[0]]) : bjValue(g.dealerCards),
    insured: Boolean(g.insured),
    insuranceCost: g.insuranceCost || 0,
    insurancePayout: g.insurancePayout || 0,
    sideBetResults: g.sideBetResults,
    sideBetDetails: g.sideBetDetails,
    actions: getBjActions(g, userBalance),
    totalPayout: g.totalPayout || 0,
    nonce: g.nonce,
  };
}

function drawNextBjCard(g) {
  const card = drawBlackjackCard(g.serverSeed, g.clientSeed, g.nonce, g.cardCursor);
  g.cardCursor++;
  return card;
}

function settleBlackjack(g, user) {
  const anyAlive = g.hands.some((h) => bjValue(h.cards) <= 21);
  if (anyAlive) {
    while (bjValue(g.dealerCards) < 17) {
      g.dealerCards.push(drawNextBjCard(g));
    }
  }
  const dVal = bjValue(g.dealerCards);
  const dealerBJ = g.dealerCards.length === 2 && dVal === 21;
  const sideBetWager = g.sideBetWager || 0;
  const sideBetPayout = g.sideBetPayout || 0;
  let totalPayout = sideBetPayout;
  let totalWager = (g.insuranceCost || 0) + sideBetWager;

  if (g.insured && dealerBJ) {
    g.insurancePayout = Math.floor(g.insuranceCost * 3);
    totalPayout += g.insurancePayout;
  } else {
    g.insurancePayout = 0;
  }

  for (const h of g.hands) {
    totalWager += h.bet;
    const pVal = bjValue(h.cards);
    const playerBJ = h.cards.length === 2 && pVal === 21 && !h.isSplit;
    if (pVal > 21) {
      h.result = 'bust';
      h.payout = 0;
    } else if (playerBJ && !dealerBJ) {
      h.result = 'blackjack';
      h.payout = Math.floor(h.bet * 2.375);
    } else if (dealerBJ && !playerBJ) {
      h.result = 'lose';
      h.payout = 0;
    } else if (dVal > 21 || pVal > dVal) {
      h.result = 'win';
      h.payout = Math.floor(h.bet * 1.9);
    } else if (pVal === dVal) {
      h.result = 'push';
      h.payout = h.bet;
    } else {
      h.result = 'lose';
      h.payout = 0;
    }
    totalPayout += h.payout;
  }

  g.status = 'settled';
  g.totalPayout = totalPayout;
  user.balance += totalPayout;
  orchestrator.recordBet({
    game: 'blackjack',
    user,
    wager: totalWager,
    multiplier: totalWager > 0 ? Number((totalPayout / totalWager).toFixed(2)) : 0,
    payout: totalPayout,
    silentSound: true,
  });
}

app.get('/api/blackjack', requireAuth, (req, res) => {
  const g = activeBlackjack.get(req.user.id);
  res.json({ activeGame: Boolean(g && g.status === 'playing'), game: publicBjState(g, req.user.balance) });
});
app.get('/api/blackjack/active', requireAuth, (req, res) => {
  res.json({ game: publicBjState(activeBlackjack.get(req.user.id), req.user.balance) });
});

const handleBlackjackStart = lockedUserRoute((req, res) => {
  const existing = activeBlackjack.get(req.user.id);
  if (existing && existing.status === 'playing') {
    return res.status(400).json({ error: 'BLACKJACK_ACTIVE' });
  }
  const bet = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
  const perfectPairs = parseOptionalSafeInt(req.body?.perfectPairs ?? req.body?.sideBets?.perfectPairs, 0);
  const twentyOnePlus3 = parseOptionalSafeInt(req.body?.twentyOnePlus3 ?? req.body?.sideBets?.twentyOneThree, 0);
  if (bet === null || perfectPairs === null || twentyOnePlus3 === null) {
    return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
  }
  const totalCost = bet + perfectPairs + twentyOnePlus3;
  if (!Number.isSafeInteger(totalCost) || totalCost > req.user.balance) {
    return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
  }

  req.user.balance -= totalCost;
  req.user.nonce = (req.user.nonce || 0) + 1;
  const serverSeed = req.user.serverSeed;
  const clientSeed = req.user.clientSeed;
  const nonce = req.user.nonce;

  const p1 = drawBlackjackCard(serverSeed, clientSeed, nonce, 0);
  const d1 = drawBlackjackCard(serverSeed, clientSeed, nonce, 1);
  const p2 = drawBlackjackCard(serverSeed, clientSeed, nonce, 2);
  const d2 = drawBlackjackCard(serverSeed, clientSeed, nonce, 3);

  const sideBetResults = { perfectPairs: 0, twentyOnePlus3: 0 };
  const sideBetDetails = {};
  let sideBetPayout = 0;
  if (perfectPairs > 0) {
    const pp = evalPerfectPairs(p1, p2);
    const won = pp ? perfectPairs * (pp.pays + 1) : 0;
    sideBetResults.perfectPairs = won;
    sideBetDetails.perfectPairs = { stake: perfectPairs, outcome: pp?.outcome || null, label: pp?.label || null, pays: pp?.pays || 0, won };
    sideBetPayout += won;
  }
  if (twentyOnePlus3 > 0) {
    const t3 = eval21Plus3(p1, p2, d1);
    const won = t3 ? twentyOnePlus3 * (t3.pays + 1) : 0;
    sideBetResults.twentyOnePlus3 = won;
    sideBetDetails.twentyOneThree = { stake: twentyOnePlus3, outcome: t3?.outcome || null, label: t3?.label || null, pays: t3?.pays || 0, won };
    sideBetPayout += won;
  }

  const game = {
    id: `bj_${randomHex(4)}`,
    status: 'playing',
    baseBet: bet,
    serverSeed,
    clientSeed,
    nonce,
    cardCursor: 4,
    dealerCards: [d1, d2],
    hands: [{ cards: [p1, p2], bet, result: null, payout: 0, isSplit: false, doubled: false }],
    activeHand: 0,
    insured: false,
    insuranceCost: 0,
    insurancePayout: 0,
    sideBetWager: perfectPairs + twentyOnePlus3,
    sideBetPayout,
    sideBetResults,
    sideBetDetails,
    totalPayout: 0,
  };
  activeBlackjack.set(req.user.id, game);

  if (bjValue([p1, p2]) === 21 && d1.slice(1) !== 'A') {
    settleBlackjack(game, req.user);
  }
  saveDb();
  emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
  res.json({ ok: true, success: true, game: publicBjState(game, req.user.balance), balance: req.user.balance });
});

function makeBlackjackActionHandler(forcedAction = null) {
  return lockedUserRoute((req, res) => {
    const game = activeBlackjack.get(req.user.id);
    if (!game || game.status !== 'playing') return res.status(400).json({ error: 'NO_ACTIVE_BLACKJACK' });
    const action = forcedAction || req.body?.action;
    const hand = game.hands[game.activeHand];

    const advanceHandOrSettle = () => {
      while (game.activeHand < game.hands.length - 1) {
        game.activeHand++;
        if (bjValue(game.hands[game.activeHand].cards) < 21) return;
      }
      settleBlackjack(game, req.user);
    };

    if (action === 'hit') {
      if (bjValue(hand.cards) >= 21) return res.status(400).json({ error: 'Cannot hit on 21.' });
      hand.cards.push(drawNextBjCard(game));
      if (bjValue(hand.cards) >= 21) advanceHandOrSettle();
    } else if (action === 'stand') {
      advanceHandOrSettle();
    } else if (action === 'double') {
      if (bjValue(hand.cards) >= 21) return res.status(400).json({ error: 'Cannot double on 21.' });
      if (hand.cards.length !== 2) return res.status(400).json({ error: 'Can only double on first 2 cards.' });
      if (req.user.balance < hand.bet) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
      req.user.balance -= hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(drawNextBjCard(game));
      advanceHandOrSettle();
    } else if (action === 'split') {
      if (game.hands.length >= 4 || hand.cards.length !== 2) {
        return res.status(400).json({ error: 'Cannot split this hand (max 4 hands).' });
      }
      const v1 = bjValue([hand.cards[0]]);
      const v2 = bjValue([hand.cards[1]]);
      if (v1 !== v2) return res.status(400).json({ error: 'Cards must have equal value to split.' });
      if (req.user.balance < hand.bet) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
      req.user.balance -= hand.bet;
      const c2 = hand.cards.pop();
      hand.isSplit = true;
      hand.cards.push(drawNextBjCard(game));
      game.hands.splice(game.activeHand + 1, 0, {
        cards: [c2, drawNextBjCard(game)],
        bet: hand.bet,
        result: null,
        payout: 0,
        isSplit: true,
        doubled: false,
      });
      if (bjValue(hand.cards) >= 21) {
        advanceHandOrSettle();
      }
    } else if (action === 'insurance') {
      if (game.insured || game.dealerCards[0]?.slice(1) !== 'A' || game.hands.length !== 1 || hand.cards.length !== 2) {
        return res.status(400).json({ error: 'Insurance is not available.' });
      }
      const insCost = Math.floor(game.baseBet * 0.5);
      if (req.user.balance < insCost) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
      req.user.balance -= insCost;
      game.insured = true;
      game.insuranceCost = insCost;
      if (bjValue(game.dealerCards) === 21 || bjValue(hand.cards) === 21) {
        settleBlackjack(game, req.user);
      }
    } else {
      return res.status(400).json({ error: 'Invalid action.' });
    }

    saveDb();
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    res.json({ ok: true, success: true, game: publicBjState(game, req.user.balance), balance: req.user.balance });
  });
}

app.post('/api/blackjack', limiters.betApi, requireAuth, requireFeature('blackjack'), handleBlackjackStart);
app.post('/api/blackjack/start', limiters.betApi, requireAuth, requireFeature('blackjack'), handleBlackjackStart);
app.post('/api/blackjack/action', limiters.betApi, requireAuth, requireFeature('blackjack'), makeBlackjackActionHandler());
for (const act of ['hit', 'stand', 'double', 'split', 'insurance']) {
  app.post(`/api/blackjack/${act}`, limiters.betApi, requireAuth, requireFeature('blackjack'), makeBlackjackActionHandler(act));
}

/* ==================== 7. CASES ==================== */
app.get('/api/cases', (req, res) => {
  res.json({ cases: casesCatalog });
});

app.get('/api/cases/drops', (req, res) => {
  const db = getDb();
  const normalizeDrop = (d, forceTop = false) => ({
    ...d,
    top: forceTop || Boolean(d.top || Number(d.item?.price || 0) >= 50_000),
    user: d.user || { id: d.userId || d.username, username: d.username || 'Anonymous', xp: d.xp || 0 },
    case: d.case || { slug: d.caseSlug, name: d.caseName, img: d.caseImg },
  });
  const live = db.liveDrops.slice(0, 20).map((d) => normalizeDrop(d, false));
  const top = [...db.liveDrops]
    .sort((a, b) => (b.item?.price || 0) - (a.item?.price || 0))
    .slice(0, 20)
    .map((d) => normalizeDrop(d, true));
  res.json({ live, top });
});

app.get('/api/cases/:slug', (req, res) => {
  const c = casesCatalog.find((x) => x.slug === req.params.slug || String(x.id) === req.params.slug);
  if (!c) return res.status(404).json({ error: 'CASE_NOT_FOUND' });
  res.json({ case: c });
});

app.post(
  '/api/cases/:slug/open',
  limiters.betApi,
  requireAuth,
  requireFeature('cases'),
  lockedUserRoute((req, res) => {
    const c = casesCatalog.find((x) => x.slug === req.params.slug || String(x.id) === req.params.slug);
    if (!c) return res.status(404).json({ error: 'CASE_NOT_FOUND' });
    const count = parseSafeIntBet(req.body?.count ?? req.body?.amount ?? 1, 1, 4);
    if (count === null) return res.status(400).json({ error: 'INVALID_CASE_COUNT' });
    const demo = Boolean(req.body?.demo);
    const fast = Boolean(req.body?.fast);
    const totalCost = c.price * count;

    if (!demo && req.user.balance < totalCost) {
      return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
    }
    if (!demo) {
      req.user.balance -= totalCost;
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    }

    const db = getDb();
    const pulls = [];
    const pendingDrops = [];
    let totalWin = 0;

    for (let i = 0; i < count; i++) {
      req.user.nonce = (req.user.nonce || 0) + 1;
      const { item, roll, hash } = computeCaseRoll(req.user.serverSeed, req.user.clientSeed, req.user.nonce, c.items);
      pulls.push({ item, roll, hash, nonce: req.user.nonce });
      totalWin += item.price;

      if (!demo) {
        c.opened7d = (c.opened7d || 0) + 1;
        const isTop = Number(item.price || 0) >= 50_000 || Number(item.price || 0) >= c.price * 2.5;
        pendingDrops.push({
          id: `ld_${randomHex(4)}`,
          top: isTop,
          user: {
            id: req.user.anon ? `anon_${sha256(req.user.id).slice(0, 10)}` : req.user.id,
            username: req.user.anon ? 'Anonymous' : req.user.username,
            anon: Boolean(req.user.anon),
            xp: req.user.xp,
          },
          case: { slug: c.slug, name: c.name, img: c.img },
          username: req.user.anon ? 'Anonymous' : req.user.username,
          anon: Boolean(req.user.anon),
          xp: req.user.xp,
          caseSlug: c.slug,
          caseName: c.name,
          caseImg: c.img,
          item,
          createdAt: Date.now(),
        });
      }
    }

    const hasSuper = pulls.some((p) => Boolean(p.item?.super));
    const spinDelayMs = fast
      ? hasSuper ? 3000 + 2600 + 1500 : 3000
      : hasSuper ? 7000 + 2600 + 7000 : 7000;

    if (!demo) {
      req.user.balance += totalWin;
      const postBalance = Math.floor(req.user.balance);
      const userRef = req.user;
      setTimeout(() => {
        for (const drop of pendingDrops) {
          drop.createdAt = Date.now();
          db.liveDrops.unshift(drop);
          if (db.liveDrops.length > 40) db.liveDrops.length = 40;
          broadcast({ type: 'cases:drop', drop });
          emitEvent('cases:drops', [drop]);
        }
        orchestrator.recordBet({
          game: 'cases',
          user: userRef,
          wager: totalCost,
          multiplier: Number((totalWin / Math.max(1, totalCost)).toFixed(2)),
          payout: totalWin,
        });
        broadcast({ type: 'user:balance', userId: userRef.id, balance: postBalance });
      }, spinDelayMs + 250);
    }

    saveDb();
    res.json({ ok: true, success: true, demo, pulls, results: pulls, totalCost, totalWin, balance: req.user.balance });
  })
);

/* ==================== 8. CASE BATTLES ==================== */
app.get('/api/battles', (req, res) => {
  const db = getDb();
  const list = db.battles
    .filter((b) => !b.isPrivate || b.status !== 'waiting')
    .map((b) => orchestrator.getPublicBattle(b));
  res.json({ battles: list });
});

app.get('/api/battles/:id', (req, res) => {
  const db = getDb();
  const b = db.battles.find((x) => x.id === req.params.id);
  if (!b) return res.status(404).json({ error: 'BATTLE_NOT_FOUND' });
  res.json({ battle: orchestrator.getPublicBattle(b) });
});

app.get('/api/battles/:id/card', (req, res) => {
  const db = getDb();
  const b = db.battles.find((x) => x.id === req.params.id);
  if (!b) return res.status(404).json({ error: 'BATTLE_NOT_FOUND' });
  res.json(orchestrator.toBattleCard(b));
});

app.post(
  '/api/battles/create',
  limiters.betApi,
  requireAuth,
  requireFeature('battles'),
  lockedUserRoute((req, res) => {
    const body = req.body || {};
    const gamemode = ['standard', 'crazy', 'group'].includes(body.gamemode)
      ? body.gamemode
      : body.crazy
        ? 'crazy'
        : 'standard';

    let mode = body.mode || '1v1';
    let teams = Number(body.teams || 0);
    let playersPerTeam = Number(body.playersPerTeam || 0);
    const validModes = {
      '1v1': { teams: 2, playersPerTeam: 1 },
      '1v1v1': { teams: 3, playersPerTeam: 1 },
      '1v1v1v1': { teams: 4, playersPerTeam: 1 },
      '2v2': { teams: 2, playersPerTeam: 2 },
    };
    if (!teams || !playersPerTeam) {
      const m = validModes[mode] || validModes['1v1'];
      teams = m.teams;
      playersPerTeam = m.playersPerTeam;
    } else {
      if (teams === 2 && playersPerTeam === 2) mode = '2v2';
      else if (teams === 4) mode = '1v1v1v1';
      else if (teams === 3) mode = '1v1v1';
      else mode = '1v1';
    }
    if (gamemode === 'group' && mode === '2v2') {
      return res.status(400).json({ error: 'Group mode cannot be combined with 2v2.' });
    }

    const rawCases = body.caseSlugs || body.cases || [];
    if (!Array.isArray(rawCases) || rawCases.length === 0 || rawCases.length > 50) {
      return res.status(400).json({ error: 'Select between 1 and 50 cases.' });
    }
    const resolvedCases = rawCases
      .map((slugOrId) => casesCatalog.find((c) => c.slug === slugOrId || String(c.id) === String(slugOrId)))
      .filter(Boolean);
    if (resolvedCases.length === 0) return res.status(400).json({ error: 'No valid cases selected.' });

    const totalCost = resolvedCases.reduce((s, c) => s + c.price, 0);
    const fundPct = parseOptionalSafeInt(body.funding ?? 0, 0, 100) ?? 0;
    const borrowPct = parseOptionalSafeInt(body.borrow ?? 0, 0, 90) ?? 0;
    const minLevel = parseOptionalSafeInt(body.minLvl ?? body.minLevel ?? 0, 0, 100) ?? 0;
    const isPrivate = Boolean(body.isPrivate);
    const privKey = isPrivate ? randomHex(6) : null;

    const totalSeats = teams * playersPerTeam;
    const ownerSelfCost = Math.floor(totalCost * (1 - borrowPct / 100));
    const fundingExtra = Math.floor(((totalSeats - 1) * totalCost * fundPct) / 100);
    const creatorCost = ownerSelfCost + fundingExtra;
    if (req.user.balance < creatorCost) {
      return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
    }

    req.user.balance -= creatorCost;
    const seats = [];
    for (let i = 0; i < totalSeats; i++) {
      const team = gamemode === 'group' ? 0 : Math.floor(i / playersPerTeam);
      seats.push({
        slot: i,
        team,
        user: i === 0 ? pubUserRef(req.user) : null,
        share: i === 0 ? Number((1 - borrowPct / 100).toFixed(2)) : 1,
        paidCost: i === 0 ? creatorCost : 0,
        wonAmount: 0,
        total: 0,
        items: [],
      });
    }

    const battle = {
      id: `bt_${randomHex(5)}`,
      creatorId: req.user.id,
      mode,
      gamemode,
      teams: gamemode === 'group' ? 1 : teams,
      playersPerTeam: gamemode === 'group' ? totalSeats : playersPerTeam,
      crazy: gamemode === 'crazy',
      funding: fundPct,
      borrow: borrowPct,
      minLevel,
      isPrivate,
      privKey,
      cases: resolvedCases.map((c) => c.slug),
      totalCost,
      joinCost: Math.floor((totalCost * (100 - fundPct)) / 100),
      status: 'waiting',
      seats,
      rounds: [],
      currentRound: 0,
      winnerTeam: null,
      serverSeedHash: sha256(randomHex(16)),
      createdAt: Date.now(),
    };

    const db = getDb();
    db.battles.unshift(battle);
    if (db.battles.length > 40) db.battles.length = 40;
    saveDb();
    orchestrator.emitBattleUpdate(battle, battle.isPrivate ? null : 'battles:push');
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    res.json({
      ok: true,
      success: true,
      battleId: battle.id,
      privKey,
      battle: orchestrator.getPublicBattle(battle),
      balance: req.user.balance,
    });
  })
);

app.post(
  '/api/battles/:id/join',
  limiters.betApi,
  requireAuth,
  requireFeature('battles'),
  lockedUserRoute((req, res) => {
    const db = getDb();
    const battle = db.battles.find((x) => x.id === req.params.id);
    if (!battle || battle.status !== 'waiting') return res.status(400).json({ error: 'BATTLE_NOT_OPEN' });
    if (battle.seats.some((s) => s.user?.id === req.user.id)) {
      return res.status(400).json({ error: 'You have already joined this battle.' });
    }
    if (battle.isPrivate && battle.privKey && !timingSafeStrEqual(String(req.body?.privKey || ''), battle.privKey)) {
      return res.status(403).json({ error: 'INVALID_PRIV_KEY' });
    }
    const userLvl = xpToLevel(req.user.xp);
    if (battle.minLevel > 0 && userLvl < battle.minLevel) {
      return res.status(400).json({ error: `Minimum Level ${battle.minLevel} required to join this battle.` });
    }
    const requestedSlot = typeof req.body?.slot === 'number' ? req.body.slot : null;
    const slot =
      (requestedSlot !== null &&
        battle.seats.find((s) => (s.slot === requestedSlot || s.slot === requestedSlot - 1) && !s.user)) ||
      battle.seats.find((s) => !s.user);
    if (!slot) return res.status(400).json({ error: 'BATTLE_FULL' });
    const cost = battle.joinCost ?? battle.totalCost;
    if (req.user.balance < cost) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

    req.user.balance -= cost;
    slot.user = pubUserRef(req.user);
    slot.paidCost = cost;
    saveDb();
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    if (battle.seats.every((s) => s.user)) {
      orchestrator.runBattle(battle);
    } else {
      orchestrator.emitBattleUpdate(battle, 'battle:join');
    }
    res.json({ ok: true, success: true, battle: orchestrator.getPublicBattle(battle), balance: req.user.balance });
  })
);

const handleBattleBots = lockedUserRoute((req, res) => {
  const db = getDb();
  const battle = db.battles.find((x) => x.id === req.params.id);
  if (!battle || battle.status !== 'waiting') return res.status(400).json({ error: 'BATTLE_NOT_OPEN' });
  if (battle.creatorId !== req.user.id) {
    return res.status(403).json({ error: 'Only the battle creator can call a bot.' });
  }
  const botNames = ['HugoBot', 'WitherBot', 'CreeperBot', 'GolemBot'];
  const usedNames = new Set(battle.seats.map((s) => s.user?.username).filter(Boolean));
  const pickBotName = () => botNames.find((n) => !usedNames.has(n)) || botNames[Math.floor(Math.random() * botNames.length)];

  const rawSlot = req.body?.slot;
  if (rawSlot !== undefined && rawSlot !== null) {
    const slotNum = Number(rawSlot);
    const target =
      battle.seats.find((s) => s.slot === slotNum && !s.user) ||
      battle.seats.find((s) => s.slot === slotNum - 1 && !s.user) ||
      battle.seats.find((s) => !s.user);
    if (!target) return res.status(400).json({ error: 'BATTLE_FULL' });
    const botName = pickBotName();
    usedNames.add(botName);
    target.user = { id: `bot_${randomHex(3)}`, username: botName, xp: 5_000_000, isBot: true };
  } else {
    for (const s of battle.seats) {
      if (!s.user) {
        const botName = pickBotName();
        usedNames.add(botName);
        s.user = { id: `bot_${randomHex(3)}`, username: botName, xp: 5_000_000, isBot: true };
      }
    }
  }

  saveDb();
  if (battle.seats.every((s) => s.user)) {
    orchestrator.runBattle(battle);
  } else {
    orchestrator.emitBattleUpdate(battle, 'battle:join');
  }
  res.json({ ok: true, success: true, battle: orchestrator.getPublicBattle(battle) });
});

app.post('/api/battles/:id/bots', limiters.betApi, requireAuth, requireFeature('battles'), handleBattleBots);
app.post('/api/battles/:id/bot', limiters.betApi, requireAuth, requireFeature('battles'), handleBattleBots);

/* ==================== MINECRAFT TRADING (LOCKED FOR NON-OWNERS DURING TEST PHASE) ==================== */
app.get('/api/mc/servers', (req, res) => {
  res.json({ servers: getDb().minecraftServers, testPhase: CONFIG.TEST_PHASE });
});

app.get('/api/trading/methods', (req, res) => {
  const db = getDb();
  res.json({
    testPhase: CONFIG.TEST_PHASE,
    methods: db.minecraftServers.map((s) => ({
      key: s.id,
      name: s.displayName,
      botName: s.botName,
      online: s.botOnline,
      depositBonusPercent: s.depositBonusPercent,
    })),
  });
});

app.get('/api/trading/bonus', (req, res) => {
  const db = getDb();
  const bonus = db.minecraftServers[0]?.depositBonusPercent || 0;
  res.json({ depositBonusPercent: bonus });
});

app.post(
  '/api/trading/mc/cancel/:id',
  requireAuth,
  requireNonTestPhaseOrOwner,
  lockedUserRoute((req, res) => {
    const db = getDb();
    const tx = db.transactions.find((t) => t.id === req.params.id && t.userId === req.user.id && t.type === 'withdraw');
    if (!tx) return res.status(404).json({ error: 'Withdrawal not found.' });
    if (tx.status !== 'pending') return res.status(400).json({ error: 'Only pending withdrawals can be cancelled.' });
    tx.status = 'cancelled';
    req.user.balance += tx.gems;
    req.user.withdrawn = Math.max(0, (req.user.withdrawn || 0) - tx.gems);
    saveDb();
    broadcast({ type: 'user:balance', userId: req.user.id, balance: req.user.balance });
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    emitToUser(req.user.id, 'mcwithdraw', { id: tx.id, status: 'cancelled', gems: tx.gems });
    res.json({ ok: true, success: true, tx, balance: req.user.balance });
  })
);

app.post(
  '/api/withdraw/mc',
  requireAuth,
  requireNonTestPhaseOrOwner,
  requireFeature('hugosmpWithdrawals'),
  lockedUserRoute((req, res) => {
    const db = getDb();
    const srv = db.minecraftServers.find((s) => s.id === req.body?.serverId);
    if (!srv) return res.status(404).json({ error: 'Minecraft server not found.' });
    if (!srv.botOnline) return res.status(400).json({ error: `${srv.displayName} bot is offline.` });
    const gems = parseSafeIntBet(req.body?.gems, srv.minWithdrawGems);
    if (gems === null) {
      return res.status(400).json({ error: `Minimum withdraw is ${srv.minWithdrawGems.toLocaleString()} Gems.` });
    }
    if (req.user.balance < gems) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

    const mcAmount = gemsToMcMoney(srv, gems);
    req.user.balance -= gems;
    req.user.withdrawn += gems;
    const tx = {
      id: `tx_${randomHex(5)}`,
      userId: req.user.id,
      username: req.user.username,
      mcUsername: req.user.mcUsername || req.user.username,
      type: 'withdraw',
      method: srv.name,
      gems,
      mcAmount,
      status: 'pending',
      createdAt: Date.now(),
    };
    db.transactions.unshift(tx);
    saveDb();
    broadcast({ type: 'user:balance', userId: req.user.id, balance: req.user.balance });
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    emitToUser(req.user.id, 'mcwithdraw', { id: tx.id, status: 'pending', gems, mcAmount });
    res.json({ ok: true, tx, balance: req.user.balance });
  })
);

/* ==================== MINECRAFT SERVER BRIDGE API (HEADER + TIMING-SAFE ONLY) ==================== */
function requireMcBridgeKey(req, res, next) {
  const key = String(req.headers['x-mc-bridge-key'] || '').trim();
  if (!timingSafeStrEqual(key, CONFIG.MC_BRIDGE_SECRET)) {
    return res.status(401).json({ error: 'Invalid X-MC-Bridge-Key header.' });
  }
  next();
}

app.post('/api/mc-bridge/deposit', requireMcBridgeKey, async (req, res, next) => {
  try {
    const { serverId = 'hugosmp', mcUsername, mcAmount } = req.body || {};
    const db = getDb();
    const srv = db.minecraftServers.find((s) => s.id === serverId);
    if (!srv) return res.status(404).json({ error: 'Unknown serverId.' });
    const parsedMc = parseSafeIntBet(mcAmount, 1);
    if (parsedMc === null) return res.status(400).json({ error: 'Invalid mcAmount.' });

    const user = db.users.find(
      (u) => !u.isGuest && (u.mcUsername || u.username).toLowerCase() === String(mcUsername || '').trim().toLowerCase()
    );
    if (!user) {
      db.hugobot.unclaimed.unshift({
        id: `uc_${randomHex(4)}`,
        server: srv.id,
        mcUsername: String(mcUsername || '').slice(0, 32),
        mcAmount: parsedMc,
        gems: mcMoneyToGems(srv, parsedMc),
        createdAt: Date.now(),
      });
      saveDb();
      return res.status(404).json({ error: 'No site account matched — stored as unclaimed deposit.' });
    }

    const gems = mcMoneyToGems(srv, parsedMc);
    if (gems < 1) return res.status(400).json({ error: 'Amount too small for 1 Gem.' });

    let tx;
    await withUserLock(user.id, async () => {
      user.balance += gems;
      user.deposited += gems;
      tx = {
        id: `tx_${randomHex(5)}`,
        userId: user.id,
        username: user.username,
        mcUsername: user.mcUsername || user.username,
        type: 'deposit',
        method: srv.name,
        gems,
        mcAmount: parsedMc,
        status: 'completed',
        createdAt: Date.now(),
      };
      db.transactions.unshift(tx);
      user.notifications.unshift({
        id: `n_${randomHex(4)}`,
        type: 'deposit',
        title: `${srv.name} DEPOSIT`,
        amount: gems,
        createdAt: Date.now(),
      });
      saveDb();
    });
    broadcast({ type: 'user:balance', userId: user.id, balance: user.balance });
    emitToUser(user.id, 'balance', 'set', Math.floor(user.balance), 0);
    emitToUser(user.id, 'sound', 'deposit');
    res.json({ ok: true, gemsCredited: gems, newBalance: user.balance, txId: tx.id });
  } catch (err) {
    next(err);
  }
});

app.get('/api/mc-bridge/withdrawals/pending', requireMcBridgeKey, (req, res) => {
  const db = getDb();
  const pending = db.transactions.filter((t) => t.type === 'withdraw' && t.status === 'approved_for_bot');
  res.json({ withdrawals: pending });
});

app.post('/api/mc-bridge/withdrawals/:id/complete', requireMcBridgeKey, (req, res) => {
  const db = getDb();
  const tx = db.transactions.find((t) => t.id === req.params.id && t.type === 'withdraw');
  if (!tx) return res.status(404).json({ error: 'Withdrawal not found.' });
  tx.status = 'completed';
  const u = db.users.find((x) => x.id === tx.userId);
  if (u) {
    u.notifications.unshift({
      id: `n_${randomHex(4)}`,
      type: 'withdraw',
      title: `${tx.method} WITHDRAW`,
      amount: tx.gems,
      createdAt: Date.now(),
    });
    emitToUser(u.id, 'mcwithdraw', { id: tx.id, status: 'completed', gems: tx.gems });
  }
  saveDb();
  res.json({ ok: true, tx });
});

/* ==================== PROMO / GIFT CARDS (LOCKED DURING TEST PHASE) & RAKEBACK ==================== */
const handleRedeemCode = lockedUserRoute((req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Enter a code.' });
  const db = getDb();

  const gc = (db.giftCards || []).find((g) => g.code.toUpperCase() === code && !g.redeemedBy);
  if (gc) {
    if (db.features?.giftCards === false && !req.isOwnerSession) return res.status(403).json({ error: 'DISABLED' });
    gc.redeemedBy = req.user.username;
    gc.redeemedAt = Date.now();
    req.user.balance += gc.amount;
    req.user.deposited += gc.amount;
    db.transactions.unshift({
      id: `tx_${randomHex(5)}`,
      userId: req.user.id,
      username: req.user.username,
      type: 'deposit',
      method: `GIFT CARD: ${code}`,
      gems: gc.amount,
      mcAmount: 0,
      status: 'completed',
      createdAt: Date.now(),
    });
    saveDb();
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    emitToUser(req.user.id, 'sound', 'deposit');
    return res.json({
      ok: true,
      success: true,
      amount: gc.amount,
      balance: req.user.balance,
      message: `Gift card redeemed! +${gc.amount.toLocaleString()} Gems!`,
    });
  }

  const promo = db.promoCodes.find((p) => p.code.toUpperCase() === code && p.active);
  if (promo) {
    if (db.features?.promocodes === false && !req.isOwnerSession) return res.status(403).json({ error: 'DISABLED' });
    if (req.user.redeemedCodes.includes(code)) return res.status(400).json({ error: 'ALREADY_REDEEMED' });
    if (promo.uses >= promo.maxUses) return res.status(400).json({ error: 'PROMO_MAX_USES' });
    promo.uses++;
    req.user.redeemedCodes.push(code);
    req.user.balance += promo.amount;
    db.transactions.unshift({
      id: `tx_${randomHex(5)}`,
      userId: req.user.id,
      username: req.user.username,
      type: 'promo',
      method: `CODE: ${code}`,
      gems: promo.amount,
      mcAmount: 0,
      status: 'completed',
      createdAt: Date.now(),
    });
    saveDb();
    emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
    emitToUser(req.user.id, 'sound', 'deposit');
    return res.json({
      ok: true,
      success: true,
      amount: promo.amount,
      balance: req.user.balance,
      message: `Redeemed ${promo.amount.toLocaleString()} Gems!`,
    });
  }

  res.status(404).json({ error: 'INVALID_CODE' });
});

app.post('/api/deposit/redeem', requireAuth, requireNonTestPhaseOrOwner, handleRedeemCode);
app.post('/api/trading/deposit/giftcards/redeem', requireAuth, requireNonTestPhaseOrOwner, handleRedeemCode);
app.post('/api/user/promo', requireAuth, requireNonTestPhaseOrOwner, handleRedeemCode);

app.get('/api/user/rakeback', requireAuth, (req, res) => {
  res.json(buildRakebackPayload(req.user));
});

const handleClaimRakeback = lockedUserRoute((req, res) => {
  const tier = req.body?.tier || req.body?.type;
  if (!['instant', 'daily', 'weekly', 'monthly'].includes(tier)) {
    return res.status(400).json({ error: 'Invalid rakeback tier.' });
  }
  const now = Date.now();
  if (!req.user.rakeback || typeof req.user.rakeback !== 'object') {
    req.user.rakeback = { instant: 0, daily: 0, weekly: 0, monthly: 0, lastDaily: 0, lastWeekly: 0, lastMonthly: 0 };
  }
  const rb = req.user.rakeback;
  const details = buildRakebackPayload(req.user, now);
  const tierInfo = details[tier];
  const amount = Math.floor(tierInfo?.unclaimedRakeback || 0);
  if (amount < RAKEBACK_MIN_CLAIM) {
    return res.status(400).json({
      error: 'MIN_RAKEBACK',
      message: `Minimum ${RAKEBACK_MIN_CLAIM.toLocaleString()} Gems required to claim ${tier} rakeback.`,
    });
  }
  if (tierInfo.canClaimAt && now < tierInfo.canClaimAt) {
    return res.status(400).json({
      error: 'RAKEBACK_COOLDOWN',
      canClaimAt: tierInfo.canClaimAt,
      message: `Your ${tier} rakeback is on cooldown.`,
    });
  }

  rb[tier] = 0;
  if (tier === 'daily') rb.lastDaily = now;
  if (tier === 'weekly') rb.lastWeekly = now;
  if (tier === 'monthly') rb.lastMonthly = now;

  req.user.balance += amount;
  if (!Array.isArray(req.user.notifications)) req.user.notifications = [];
  req.user.notifications.unshift({
    id: `n_${randomHex(4)}`,
    type: 'reward',
    title: `${tier.toUpperCase()} RAKEBACK`,
    amount,
    createdAt: now,
  });
  saveDb();
  const nextDetails = buildRakebackPayload(req.user, now);
  emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
  emitToUser(req.user.id, 'sound', 'deposit');
  emitToUser(req.user.id, 'user:stats', {
    xp: req.user.xp,
    level: xpToLevel(req.user.xp),
    wagered: Math.floor(req.user.wagered || 0),
    rakeback: rb,
    rakebackDetails: nextDetails,
    claimableRewards: nextDetails.claimableCount,
  });
  res.json({
    ok: true,
    success: true,
    tier,
    amount,
    balance: Math.floor(req.user.balance),
    rakeback: rb,
    rakebackDetails: nextDetails,
  });
});

app.post('/api/rewards/claim', requireAuth, requireFeature('rakeback'), handleClaimRakeback);
app.post('/api/user/rakeback/claim', requireAuth, requireFeature('rakeback'), handleClaimRakeback);

/* ==================== LEADERBOARD (GUEST TEST ISOLATION + ZERO BOTS) & AFFILIATES ==================== */
function serveLeaderboard(req, res, periodParam) {
  const raw = String(periodParam || 'daily').toLowerCase().replace(/[\s_-]/g, '');
  const period =
    raw === 'weekly'
      ? 'weekly'
      : raw === 'monthly'
        ? 'monthly'
        : raw === 'alltime' || raw === 'all'
          ? 'alltime'
          : 'daily';
  const db = getDb();
  rolloverLeaderboardPeriodsIfNeeded(db);

  const periodConfig = {
    daily: {
      field: 'dailyWagered',
      prizes: [2_500_000, 1_250_000, 625_000, 300_000, 200_000, 150_000, 100_000, 75_000, 50_000, 25_000],
      endsAt: db.leaderboardPeriods?.dailyResetAt || null,
    },
    weekly: {
      field: 'weeklyWagered',
      prizes: [15_000_000, 7_500_000, 3_750_000, 1_500_000, 1_000_000, 750_000, 500_000, 350_000, 250_000, 150_000],
      endsAt: db.leaderboardPeriods?.weeklyResetAt || null,
    },
    monthly: {
      field: 'monthlyWagered',
      prizes: [50_000_000, 25_000_000, 12_500_000, 6_000_000, 4_000_000, 2_500_000, 1_750_000, 1_250_000, 750_000, 500_000],
      endsAt: db.leaderboardPeriods?.monthlyResetAt || null,
    },
    alltime: {
      field: 'wagered',
      prizes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      endsAt: null,
    },
  };

  const excludeGuests = db.features?.testModeExcludeLeaderboard !== false;
  const cfg = periodConfig[period];
  const ranked = [...(db.users || [])]
    .filter(
      (u) =>
        u &&
        !u.isBot &&
        u.role !== 'BOT' &&
        !String(u.id || '').startsWith('bot_') &&
        !u.banned &&
        !(excludeGuests && u.isGuest) &&
        Math.floor(u[cfg.field] || 0) > 0
    )
    .sort((a, b) => (b[cfg.field] || 0) - (a[cfg.field] || 0))
    .slice(0, 10)
    .map((u, idx) => ({
      place: idx + 1,
      id: u.anon ? `anon_${sha256(u.id).slice(0, 10)}` : u.id,
      username: u.anon ? 'Anonymous' : u.username,
      anon: Boolean(u.anon),
      xp: u.xp || 0,
      level: xpToLevel(u.xp || 0),
      wagered: Math.floor(u[cfg.field] || 0),
      reward: cfg.prizes[idx] || 0,
    }));

  res.json({
    period,
    endsAt: cfg.endsAt,
    prizes: cfg.prizes,
    entries: ranked,
    testModeExcludeLeaderboard: excludeGuests,
    now: Date.now(),
  });
}

app.get('/api/leaderboard', (req, res) => serveLeaderboard(req, res, req.query.period));
app.get('/api/leaderboard/:period', (req, res) => serveLeaderboard(req, res, req.params.period));

function getAffiliatesData(req, res) {
  const db = getDb();
  const referrals = db.users
    .filter((u) => u.referredBy === req.user.id)
    .map((u) => ({
      id: u.anon ? `anon_${sha256(u.id).slice(0, 10)}` : u.id,
      username: u.anon ? 'Anonymous' : u.username,
      anon: Boolean(u.anon),
      xp: u.xp,
      createdAt: u.createdAt,
      wagered: Math.floor(u.wagered || 0),
      earnings: Math.floor((u.wagered || 0) * 0.04 * 0.05),
    }));
  res.json({
    referralCode: req.user.referralCode,
    totalReferrals: referrals.length,
    totalWagered: referrals.reduce((s, r) => s + r.wagered, 0),
    totalEarnings: Math.floor(req.user.affiliateTotalEarnings || 0),
    claimable: Math.floor(req.user.affiliateEarnings || 0),
    referrals,
  });
}
app.get('/api/affiliates', requireAuth, getAffiliatesData);
app.get('/api/user/affiliate', requireAuth, getAffiliatesData);

function updateAffiliateCode(req, res) {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_]{3,16}$/.test(code)) return res.status(400).json({ error: 'Use 3–16 alphanumeric characters.' });
  const db = getDb();
  if (db.users.some((u) => u.id !== req.user.id && u.referralCode?.toUpperCase() === code)) {
    return res.status(400).json({ error: 'CODE_TAKEN' });
  }
  req.user.referralCode = code;
  saveDb();
  res.json({ ok: true, success: true, referralCode: code });
}
app.post('/api/affiliates/code', requireAuth, requireNonTestPhaseOrOwner, updateAffiliateCode);
app.post('/api/user/affiliate/code', requireAuth, requireNonTestPhaseOrOwner, updateAffiliateCode);

const claimAffiliate = lockedUserRoute((req, res) => {
  const amt = Math.floor(req.user.affiliateEarnings || 0);
  if (amt <= 0) return res.status(400).json({ error: 'No affiliate earnings to claim.' });
  req.user.affiliateEarnings = 0;
  req.user.balance += amt;
  saveDb();
  emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
  emitToUser(req.user.id, 'sound', 'deposit');
  res.json({ ok: true, success: true, claimed: amt, balance: req.user.balance });
});
app.post('/api/affiliates/claim', requireAuth, requireNonTestPhaseOrOwner, claimAffiliate);
app.post('/api/user/affiliate/claim', requireAuth, requireNonTestPhaseOrOwner, claimAffiliate);

/* ==================== PROFILE, DEVICES, DISCORD, FAIRNESS & TRANSCRIPTS ==================== */
app.get('/api/profile/transactions', requireAuth, (req, res) => {
  res.json({ transactions: getDb().transactions.filter((t) => t.userId === req.user.id) });
});
app.get('/api/user/transactions', requireAuth, (req, res) => {
  res.json({ transactions: getDb().transactions.filter((t) => t.userId === req.user.id) });
});

app.get('/api/profile/history', requireAuth, (req, res) => {
  res.json({
    bets: getDb()
      .recentBets.filter((b) => b.ownerId === req.user.id || b.userId === req.user.id)
      .map(sanitizeRecentBet),
  });
});
app.get('/api/user/bets', requireAuth, (req, res) => {
  res.json({
    bets: getDb()
      .recentBets.filter((b) => b.ownerId === req.user.id || b.userId === req.user.id)
      .map(sanitizeRecentBet),
  });
});

app.post('/api/profile/settings', requireAuth, (req, res) => {
  const { anon, soundVolume, mcUsername } = req.body || {};
  if (typeof anon === 'boolean') {
    req.user.anon = anon;
    syncUserAnonState(req.user);
  }
  if (typeof soundVolume === 'number' && Number.isFinite(soundVolume)) {
    req.user.soundVolume = Math.max(0, Math.min(1, soundVolume));
  }
  if (mcUsername && /^[A-Za-z0-9_]{3,16}$/.test(String(mcUsername).trim())) {
    req.user.mcUsername = String(mcUsername).trim();
  }
  saveDb();
  res.json({ ok: true, user: sanitizeUser(req.user) });
});

app.post('/api/user/anon', requireAuth, (req, res) => {
  req.user.anon = Boolean(req.body?.enable ?? !req.user.anon);
  syncUserAnonState(req.user);
  saveDb();
  res.json({ ok: true, success: true, anon: req.user.anon, user: sanitizeUser(req.user) });
});

app.delete('/api/user/sessions/:id', requireAuth, (req, res) => {
  req.user.devices = (req.user.devices || []).filter((d) => d.id !== req.params.id);
  saveDb();
  res.json({ ok: true, success: true, devices: req.user.devices });
});

app.post('/api/user/sessions/revoke-all', requireAuth, (req, res) => {
  req.user.devices = (req.user.devices || []).filter((d) => d.current);
  saveDb();
  res.json({ ok: true, success: true, devices: req.user.devices });
});

app.get('/api/discord', requireAuth, (req, res) => {
  res.json({ discord: req.user.discord || null });
});
app.post('/api/discord/link', requireAuth, (req, res) => {
  const tag = sanitizeChatText(req.body?.username || '', 32);
  if (!tag) return res.status(400).json({ error: 'Enter your Discord username.' });
  req.user.discord = {
    id: `dc_${randomHex(5)}`,
    username: tag,
    linkedAt: Date.now(),
  };
  saveDb();
  res.json({ ok: true, success: true, discord: req.user.discord, user: sanitizeUser(req.user) });
});
app.delete('/api/discord', requireAuth, (req, res) => {
  req.user.discord = null;
  saveDb();
  res.json({ ok: true, success: true, user: sanitizeUser(req.user) });
});

app.get('/api/users/:username', (req, res) => {
  const db = getDb();
  const targetName = String(req.params.username || '').trim();
  if (targetName.toLowerCase() === 'anonymous' || targetName.startsWith('anon_')) {
    return res.status(403).json({ error: 'ANONYMOUS_PROFILE', message: 'This player has Anonymous Mode enabled.' });
  }
  const u = db.users.find((x) => x.username.toLowerCase() === targetName.toLowerCase());
  if (!u) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  const viewerSess = getAuthSession(req);
  const isSelfOrOwner = Boolean(viewerSess.user && (viewerSess.user.id === u.id || viewerSess.isOwnerSession));
  if (u.anon && !isSelfOrOwner) {
    return res.json({
      profile: {
        id: `anon_${sha256(u.id).slice(0, 10)}`,
        username: 'Anonymous',
        role: 'USER',
        xp: u.xp,
        level: xpToLevel(u.xp),
        wagered: Math.floor(u.wagered || 0),
        deposited: 0,
        withdrawn: 0,
        profit: 0,
        anon: true,
        hidden: true,
      },
    });
  }
  res.json({
    profile: {
      id: u.id,
      username: u.username,
      role: u.role === 'OWNER' ? 'OWNER' : 'USER',
      xp: u.xp,
      level: xpToLevel(u.xp),
      wagered: Math.floor(u.wagered || 0),
      deposited: Math.floor(u.deposited || 0),
      withdrawn: Math.floor(u.withdrawn || 0),
      profit: Math.floor((u.withdrawn || 0) + (u.balance || 0) - (u.deposited || 0)),
      anon: Boolean(u.anon),
    },
  });
});

app.post(
  '/api/users/tip',
  requireAuth,
  requireNonTestPhaseOrOwner,
  requireFeature('tips'),
  lockedUserRoute((req, res) => {
    const { username, amount: rawAmt } = req.body || {};
    const amount = parseSafeIntBet(rawAmt, 100);
    if (amount === null) return res.status(400).json({ error: 'Minimum tip is 100 Gems.' });
    if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });
    const db = getDb();
    const target = db.users.find((x) => x.username.toLowerCase() === String(username || '').toLowerCase());
    if (!target || target.id === req.user.id) return res.status(404).json({ error: 'USER_NOT_FOUND' });
    req.user.balance -= amount;
    target.balance += amount;
    target.notifications.unshift({
      id: `n_${randomHex(4)}`,
      type: 'tip',
      title: 'TIP RECEIVED',
      from: pubName(req.user),
      amount,
      createdAt: Date.now(),
    });
    saveDb();
    broadcast({ type: 'user:balance', userId: target.id, balance: target.balance });
    emitToUser(target.id, 'balance', 'set', Math.floor(target.balance), 0);
    emitToUser(target.id, 'sound', 'deposit');
    res.json({ ok: true, balance: req.user.balance });
  })
);

app.get('/api/user/notifications', requireAuth, (req, res) => {
  res.json({ notifications: req.user.notifications || [] });
});

app.delete('/api/notifications/:id', requireAuth, (req, res) => {
  req.user.notifications = (req.user.notifications || []).filter((n) => n.id !== req.params.id);
  saveDb();
  res.json({ ok: true, notifications: req.user.notifications });
});
app.delete('/api/user/notifications/:id', requireAuth, (req, res) => {
  req.user.notifications = (req.user.notifications || []).filter((n) => n.id !== req.params.id);
  saveDb();
  res.json({ ok: true, notifications: req.user.notifications });
});

/* ==================== PROVABLY FAIR SEEDS & 16-GAME VERIFIER ==================== */
app.get('/api/fairness/seeds', requireAuth, (req, res) => {
  const openGames =
    (activeMines.get(req.user.id)?.status === 'active' ? 1 : 0) +
    (activeBlackjack.get(req.user.id)?.status === 'playing' ? 1 : 0);
  res.json({
    serverSeedHash: req.user.serverSeedHash,
    clientSeed: req.user.clientSeed,
    nonce: req.user.nonce,
    openGames,
    previousSeeds: (req.user.previousSeeds || []).slice(0, 15),
  });
});

const handleRotateSeeds = lockedUserRoute((req, res) => {
  if (
    activeMines.get(req.user.id)?.status === 'active' ||
    activeBlackjack.get(req.user.id)?.status === 'playing' ||
    extraGamesApi?.hasOpenExtraGames(req.user.id)
  ) {
    return res.status(400).json({ error: 'Finish your active game (Mines/Blackjack/Towers/Chicken/RPS) before rotating seeds.' });
  }
  const newClientSeed = sanitizeChatText(req.body?.clientSeed || '', 48) || randomHex(12);
  req.user.previousSeeds = req.user.previousSeeds || [];
  req.user.previousSeeds.unshift({
    serverSeed: req.user.serverSeed,
    serverSeedHash: req.user.serverSeedHash,
    clientSeed: req.user.clientSeed,
    nonce: req.user.nonce,
    rotatedAt: Date.now(),
  });
  if (req.user.previousSeeds.length > 20) req.user.previousSeeds.length = 20;
  req.user.serverSeed = randomHex(32);
  req.user.serverSeedHash = sha256(req.user.serverSeed);
  req.user.clientSeed = newClientSeed;
  req.user.nonce = 0;
  saveDb();
  res.json({ ok: true, success: true, user: sanitizeUser(req.user) });
});
app.post('/api/fair/rotate', requireAuth, handleRotateSeeds);
app.post('/api/fairness/seeds/rotate', requireAuth, handleRotateSeeds);

app.post('/api/fair/verify', (req, res) => {
  const { game, serverSeed, clientSeed, nonce = 1, mines = 3, slots = 2, rounds = 1, totalTickets = 100000 } = req.body || {};
  if (!serverSeed || typeof serverSeed !== 'string') return res.status(400).json({ error: 'Server seed required.' });
  const hash = sha256(serverSeed);
  let outcome = null;

  if (game === 'cases') {
    const { roll, hash: hmac } = computeCaseRollNumber(serverSeed, clientSeed || 'demo', Number(nonce));
    outcome = { roll, maxRoll: 100000, hmac };
  } else if (game === 'battles') {
    const rCount = Math.max(1, Math.min(50, Number(rounds) || 1));
    const sCount = Math.max(2, Math.min(4, Number(slots) || 2));
    const results = [];
    for (let i = 0; i < rCount; i++) {
      const seatRolls = [];
      for (let r = 0; r < sCount; r++) {
        const n = i * sCount + r;
        const { roll } = computeCaseRollNumber(serverSeed, clientSeed || 'eos-hash', n);
        seatRolls.push({ seat: r + 1, nonce: n, roll });
      }
      results.push({ round: i + 1, seats: seatRolls });
    }
    outcome = { rounds: results };
  } else if (game === 'roulette') {
    const num = computeRouletteNumber(serverSeed, clientSeed || DEFAULT_PUBLIC_CLIENT_SEED);
    outcome = { number: num, color: rouletteColor(num), clientSeedUsed: clientSeed || DEFAULT_PUBLIC_CLIENT_SEED };
  } else if (game === 'crash') {
    const cp = computeCrashPoint(serverSeed, clientSeed || DEFAULT_PUBLIC_CLIENT_SEED);
    outcome = { crashPoint: cp, houseEdge: '10%', clientSeedUsed: clientSeed || DEFAULT_PUBLIC_CLIENT_SEED };
  } else if (game === 'jackpot') {
    const fl = computeJackpotFloat(serverSeed, clientSeed || 'eos-hash');
    const tk = Math.floor(Number(totalTickets || 100000) * fl);
    outcome = { percentageFloat: fl, winningTicket: tk, totalTickets: Number(totalTickets || 100000) };
  } else if (game === 'coinflip') {
    outcome = { winnerSide: computeCoinflipSide(serverSeed, clientSeed || 'eos-hash') };
  } else if (game === 'blackjack') {
    const cards = Array.from({ length: 8 }, (_, idx) => drawBlackjackCard(serverSeed, clientSeed || 'demo', Number(nonce), idx));
    const yours = [cards[0], cards[2]];
    const dealer = [cards[1], cards[3]];
    outcome = {
      playerInitial: yours,
      dealerInitial: dealer,
      nextDraws: cards.slice(4),
      perfectPairs: evalPerfectPairs(yours[0], yours[1])?.label || 'No win',
      twentyOneThree: eval21Plus3(yours[0], yours[1], dealer[0])?.label || 'No win',
    };
  } else if (game === 'mines') {
    outcome = { minePositions: computeMinesPositions(serverSeed, clientSeed || 'demo', Number(nonce), Number(mines)) };
  } else if (game === 'towers') {
    outcome = { deck: computeTowersDeck(serverSeed, clientSeed || 'demo', Number(nonce), req.body?.risk || 'easy') };
  } else if (game === 'plinko') {
    outcome = computePlinkoPath(serverSeed, clientSeed || 'demo', Number(nonce), Number(req.body?.rows || 16), req.body?.risk || 'medium');
  } else if (game === 'duels') {
    outcome = computeDuelRolls(req.body?.gameId || 'dl_demo', serverSeed, clientSeed || 'eos-hash', Number(req.body?.playerCount || 2));
  } else if (game === 'chicken') {
    outcome = { lanes: computeChickenLanes(serverSeed, clientSeed || 'demo', Number(nonce), req.body?.risk || 'easy') };
  } else if (game === 'upgrader') {
    outcome = computeUpgraderRoll(serverSeed, clientSeed || 'demo', Number(nonce));
  } else if (game === 'slider') {
    const resRoll = computeSliderRoll(serverSeed, clientSeed || 'demo', Number(nonce));
    outcome = { ...resRoll, display: (resRoll.roll / 100).toFixed(2) };
  } else if (game === 'rps') {
    const hands = Array.from({ length: 8 }, (_, s) => computeRpsHouseHand(serverSeed, clientSeed || 'demo', Number(nonce), s));
    outcome = { houseHands: hands };
  } else if (game === 'keno') {
    outcome = { drawn: computeKenoDraw(serverSeed, clientSeed || 'demo', Number(nonce)) };
  } else {
    outcome = { hmac: hmacSha256(serverSeed, `${clientSeed}:${nonce}`) };
  }
  res.json({ serverSeedHash: hash, outcome });
});

/* ==================== LIVE SUPPORT CHAT & TRANSCRIPTS ==================== */
app.get('/api/support/thread', requireAuth, (req, res) => {
  const key = req.user.id;
  const db = getDb();
  if (!db.supportTickets[key]) {
    db.supportTickets[key] = {
      status: 'open',
      transcriptToken: null,
      messages: [
        {
          id: `sm_${randomHex(4)}`,
          sender: 'staff',
          author: 'HugoSupport',
          role: 'STAFF',
          text: 'Hey! Welcome to HugoGambling Support. Need help with a game or HugoSMP info?',
          createdAt: Date.now(),
        },
      ],
    };
  }
  res.json(db.supportTickets[key]);
});

app.get('/api/support/chat', requireAuth, (req, res) => {
  const db = getDb();
  res.json(db.supportTickets[req.user.id] || { status: 'open', messages: [] });
});

app.post('/api/support/send', limiters.chatApi, requireAuth, (req, res) => {
  const key = req.user.id;
  const text = sanitizeChatText(req.body?.text || req.body?.content || '', 1000);
  if (!text) return res.status(400).json({ error: 'Empty message.' });
  const db = getDb();
  if (!db.supportTickets[key]) db.supportTickets[key] = { status: 'open', messages: [] };
  db.supportTickets[key].status = 'open';
  const userMsg = {
    id: `sm_${randomHex(4)}`,
    sender: 'user',
    author: req.user.username,
    text,
    createdAt: Date.now(),
  };
  const replyMsg = {
    id: `sm_${randomHex(4)}`,
    sender: 'staff',
    author: 'HugoSupport',
    role: 'STAFF',
    text: `Thanks ${req.user.username}! Our HugoGambling support team received your message and will review it shortly.`,
    createdAt: Date.now() + 400,
  };
  db.supportTickets[key].messages.push(userMsg, replyMsg);
  if (db.supportTickets[key].messages.length > 60) {
    db.supportTickets[key].messages = db.supportTickets[key].messages.slice(-60);
  }
  saveDb();
  emitToUser(req.user.id, 'support:message', replyMsg);
  res.json(db.supportTickets[key]);
});

app.post('/api/support/end', requireAuth, (req, res) => {
  const key = req.user.id;
  const db = getDb();
  const ticket = db.supportTickets[key];
  if (ticket) {
    ticket.status = 'ended';
    const token = `tr_${randomHex(6)}`;
    ticket.transcriptToken = token;
    db.transcripts[token] = {
      token,
      kind: 'livechat',
      title: `Live Support · ${req.user.username}`,
      savedAt: new Date().toISOString(),
      info: {
        player: req.user.username,
        status: 'Closed',
        closedAt: new Date().toISOString(),
      },
      messages: ticket.messages.map((m) => ({
        id: m.id,
        author: m.author,
        role: m.sender === 'staff' ? 'staff' : 'player',
        content: m.text,
        createdAt: new Date(m.createdAt).toISOString(),
      })),
    };
    saveDb();
    emitToUser(req.user.id, 'support:closed', { transcriptToken: token });
  }
  res.json(ticket || { status: 'ended', messages: [] });
});

app.get('/api/transcripts/:token', (req, res) => {
  const tr = getDb().transcripts?.[req.params.token];
  if (!tr) return res.status(404).json({ error: true, message: 'Transcript not found.' });
  res.json(tr);
});

/* ==================== REGISTER 8 EXTRA GAMES ==================== */
const extraGamesApi = registerExtraGameRoutes(app, {
  requireAuth,
  requireFeature,
  betLimiter: limiters.betApi,
  orchestrator,
  broadcast,
  emitEvent,
  emitToUser,
  pubUserRef,
});

/* ==================== REGISTER NEW DONUTLUCK-GRADE GAMES (POOL, MOLES, RUSSIAN ROULETTE, UNO, SLIDE, RPS-PVP, UPGRADER-V2) ==================== */
registerDlGameRoutes(app, {
  requireAuth,
  requireFeature,
  getAuthSession,
  betLimiter: limiters.betApi,
  orchestrator,
  broadcast,
  emitToUser,
});

/* ==================== REGISTER OWNER-ONLY ADMIN ROUTES (404 FOR NON-OWNERS) ==================== */
registerAdminRoutes(app, {
  requireOwner,
  orchestrator,
  broadcast,
  emitEvent,
  emitToUser,
  onlineCount: getOnlineCount,
});

// Explicit 404 for ANY unmatched /api/* route (ensures deleted legacy routes NEVER fall through to index.html)
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: 'NOT_FOUND' });
});

/* ==================== SOCKET.IO (/engine.io) — COOKIE-AUTHENTICATED ==================== */
io.on('connection', (socket) => {
  const sess = getSessionFromCookieHeader(socket.handshake.headers?.cookie || '');
  let authedUserId = null;
  let isOwnerSession = Boolean(sess.isOwnerSession);
  let currentChatRoom = 'en';
  let chatBucket = [];

  const registerUserSocket = (uid) => {
    if (authedUserId && userSockets.has(authedUserId)) {
      userSockets.get(authedUserId).delete(socket);
      if (userSockets.get(authedUserId).size === 0) userSockets.delete(authedUserId);
    }
    authedUserId = uid;
    if (uid) {
      if (!userSockets.has(uid)) userSockets.set(uid, new Set());
      userSockets.get(uid).add(socket);
    }
  };

  if (sess.user) {
    registerUserSocket(sess.user.id);
    socket.emit('balance', 'set', Math.floor(sess.user.balance), 0);
    socket.emit('xp', sess.user.xp);
    socket.emit('notifications', sess.user.notifications || []);
  }

  io.emit('misc:onlineUsers', getOnlineCount());
  socket.emit('totalWagered', getDb().totalSiteWagered);
  socket.emit('rain', getDb().rain);

  socket.on('crash:subscribe', () => socket.emit('crash:set', orchestrator.getCrashPublicState()));
  socket.on('roulette:subscribe', () => socket.emit('roulette:set', orchestrator.getRoulettePublicState()));
  socket.on('jackpot:subscribe', () => socket.emit('jackpot:set', orchestrator.getJackpotPublicState()));
  socket.on('coinflip:subscribe', () => socket.emit('coinflips:push', getDb().coinflips.map(sanitizeCoinflip)));
  socket.on('cases:subscribe', () => {
    const db = getDb();
    socket.emit('cases:drops:all', db.liveDrops.slice(0, 20));
    socket.emit(
      'cases:drops:top',
      [...db.liveDrops].sort((a, b) => (b.item?.price || 0) - (a.item?.price || 0)).slice(0, 20)
    );
  });
  socket.on('battles:subscribe', () =>
    socket.emit(
      'battles:push',
      getDb().battles.filter((b) => !b.isPrivate || b.status !== 'waiting').map((b) => orchestrator.getPublicBattle(b))
    )
  );
  socket.on('battle:subscribe', (battleId) => {
    const b = getDb().battles.find((x) => x.id === battleId);
    if (b) socket.emit('battle', orchestrator.getPublicBattle(b));
  });
  socket.on('battlecard:watch', (battleId) => {
    const b = getDb().battles.find((x) => x.id === battleId);
    if (b) socket.emit('battlecard:update', orchestrator.toBattleCard(b));
  });
  socket.on('bets:subscribe', (filter = 'all') => {
    const db = getDb();
    let list = db.recentBets.slice(0, 25);
    if (filter === 'me' && authedUserId) list = list.filter((b) => b.ownerId === authedUserId || b.userId === authedUserId);
    if (filter === 'high') list = list.filter((b) => b.wager >= 250_000);
    if (filter === 'lucky') list = list.filter((b) => b.multiplier >= 3);
    socket.emit('bets', filter, list.map(sanitizeRecentBet));
  });

  socket.on('chat:join', (room = 'en') => {
    currentChatRoom = ['en', 'de', 'tr'].includes(room) ? room : 'en';
  });

  socket.on('chat:sendMessage', (content) => {
    if (!authedUserId) return socket.emit('toast', 'error', 'Active session required to chat.');
    const now = Date.now();
    chatBucket = chatBucket.filter((t) => now - t < 20_000);
    if (chatBucket.length >= 10) {
      return socket.emit('toast', 'error', 'Sending messages too fast. Please wait a few seconds.');
    }
    chatBucket.push(now);
    withUserLock(authedUserId, async () => {
      const u = getDb().users.find((x) => x.id === authedUserId && !x.banned);
      if (!u) return;
      const res = handleSendChatMessage(u, currentChatRoom, content, null, isOwnerSession);
      if (res.error) socket.emit('toast', 'error', res.message || res.error);
    }).catch(() => {});
  });

  socket.on('disconnect', () => {
    registerUserSocket(null);
    io.emit('misc:onlineUsers', getOnlineCount());
  });
});

/* ==================== LEGACY WEBSOCKETS (/ws) ==================== */
wss.on('connection', (ws) => {
  onlineClients.add(ws);
  broadcast({ type: 'online:count', count: getOnlineCount() });

  ws.send(
    JSON.stringify({
      type: 'init',
      crash: orchestrator.getCrashPublicState(),
      roulette: orchestrator.getRoulettePublicState(),
      jackpot: orchestrator.getJackpotPublicState(),
      rain: getDb().rain,
      onlineCount: getOnlineCount(),
    })
  );

  ws.on('close', () => {
    onlineClients.delete(ws);
    broadcast({ type: 'online:count', count: getOnlineCount() });
  });
});

/* ==================== STATIC PRODUCTION BUILD (IMMUTABLE ASSET CACHING) ==================== */
const distDir = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    app.use(
      '/assets',
      express.static(assetsDir, {
        maxAge: '30d',
        immutable: true,
        etag: true,
      })
    );
  }
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: '1h',
      etag: true,
    })
  );
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Safe global error handler (never expose internal stack traces to clients)
app.use((err, req, res, _next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'INVALID_JSON' });
  }
  console.error('[Server Error]', err?.message || err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'INTERNAL_SERVER_ERROR' });
  }
});

/* ==================== START SERVER & GRACEFUL ENCRYPTED FLUSH ==================== */
const HOST = CONFIG.IS_PROD ? '0.0.0.0' : '0.0.0.0';
server.listen(CONFIG.PORT, HOST, () => {
  console.log(
    `[HugoGambling] Hardened Cloud Server running on http://${HOST}:${CONFIG.PORT} (prod=${CONFIG.IS_PROD}, testPhase=${CONFIG.TEST_PHASE}, guestBudget=${CONFIG.GUEST_START_BALANCE.toLocaleString()})`
  );
  if (!CONFIG.IS_PROD && CONFIG.LOCAL_SECRETS_PATH) {
    console.log(`[HugoGambling] Local dev Vault secrets persisted privately at: ${CONFIG.LOCAL_SECRETS_PATH}`);
  }
});

let shuttingDown = false;
async function gracefulShutdown(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[HugoGambling] Received ${sig} — flushing AES-256-GCM encrypted DB...`);
  try {
    await flushDbNow({ pushRemote: true });
  } catch {
    try {
      flushDbSync();
    } catch {
      // ignore
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
