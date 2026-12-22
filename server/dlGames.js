/**
 * HugoGambling DonutLuck-Grade Games Backend Engine
 * Covers:
 *  - Solo: Moles (7 holes / 8 levels), Slide (41-card strip, stop 30), Upgrader V2 (94% RTP 52-bit wheel)
 *  - Unified 1v1 PvP (+ On-Demand Play vs Bot / Call Bot, ZERO autonomous bots!):
 *      1. RPS (Best of 3, secret picks, draws repeat)
 *      2. Russian Roulette (6-chamber cylinder, 1 bullet, pass mechanic, flying limb)
 *      3. UNO (108-card Provably Fair deck, full 1v1 rules, secret hands)
 *      4. 8-Ball Pool (Real server-authoritative physics via poolPhysics.js, 3D spin, called 8-ball)
 */
import crypto from 'node:crypto';
import { CONFIG } from './config.js';
import { getDb, saveDb, xpToLevel } from './db.js';
import { randomHex, sha256 } from './fair.js';
import { lockedUserRoute, parseSafeIntBet } from './security.js';
import {
  POOL_GEO,
  buildPoolRack,
  simulatePoolShot,
  computeBotPoolShot,
  isPoolPlaceValid,
  findSafeCueSpot,
  ballGroup,
  countRemainingGroup,
} from './poolPhysics.js';

const PVP_RTP = 0.94;
const BOT_IDENTITIES = [
  { id: 'bot_112', username: 'SteveBot', skin: 'bot-scarecrow', xp: 2_800_000 },
  { id: 'bot_245', username: 'HerobrineBot', skin: 'bot-vampire', xp: 8_400_000 },
  { id: 'bot_389', username: 'NotchBot', skin: 'bot-mummy', xp: 14_200_000 },
  { id: 'bot_514', username: 'CreeperBot', skin: 'bot-ghoul', xp: 4_100_000 },
  { id: 'bot_678', username: 'WardenBot', skin: 'bot-vampire', xp: 11_500_000 },
  { id: 'bot_803', username: 'BlazeBot', skin: 'bot-scarecrow', xp: 6_200_000 },
  { id: 'bot_911', username: 'EndermanBot', skin: 'bot-ghoul', xp: 9_600_000 },
  { id: 'bot_942', username: 'AlexBot', skin: 'bot-mummy', xp: 5_300_000 },
  { id: 'bot_975', username: 'WitherBot', skin: 'bot-vampire', xp: 16_800_000 },
  { id: 'bot_988', username: 'PiglinBot', skin: 'bot-scarecrow', xp: 3_900_000 },
  { id: 'bot_994', username: 'GhastBot', skin: 'bot-ghoul', xp: 7_400_000 },
  { id: 'bot_999', username: 'ShulkerBot', skin: 'bot-mummy', xp: 10_100_000 },
];

function makeBotPlayer(side = 1, usedNames = new Set()) {
  const available = BOT_IDENTITIES.filter((b) => !usedNames.has(b.username));
  const pool = available.length ? available : BOT_IDENTITIES;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  let username = pick.username;
  if (usedNames.has(username)) username = `${pick.username}${side + 1}`;
  usedNames.add(username);
  return {
    side,
    id: `${pick.id}_${randomHex(2)}`,
    username,
    is_bot: true,
    xp: pick.xp,
    level: xpToLevel(pick.xp),
    skin_key: pick.skin,
  };
}

function hashFloat52(seed) {
  const h = sha256(seed);
  const v = parseInt(h.slice(0, 13), 16);
  return v / Math.pow(2, 52); // [0, 1)
}

function seededRng(seedStr) {
  let counter = 0;
  return () => {
    const h = crypto.createHmac('sha256', String(seedStr)).update(`r-${counter++}`).digest();
    return h.readUInt32BE(0) / 4294967296;
  };
}

function diceIntroPair(rng) {
  const rolls = [];
  for (let attempt = 0; attempt < 12; attempt++) {
    const a = 1 + Math.floor(rng() * 6);
    const b = 1 + Math.floor(rng() * 6);
    rolls.push([a, b]);
    if (a !== b) return { dice: rolls, starter: a > b ? 0 : 1 };
  }
  rolls.push([6, 1]);
  return { dice: rolls, starter: 0 };
}

/* ==================== MOLES HELPERS (7 HOLES, 8 LEVELS, 94% RTP) ==================== */
const MOLES_HOLES = 7;
const MOLES_LEVELS = 8;

function molesMult(m, k) {
  if (k <= 0) return 0;
  const raw = Math.min(1000, 0.94 * Math.pow(MOLES_HOLES / m, k));
  return Math.floor(raw * 100 + 1e-7) / 100;
}

function molesLadder(m) {
  return Array.from({ length: MOLES_LEVELS }, (_, i) => molesMult(m, i + 1));
}

function computeMolePositions(serverSeed, clientSeed, nonce, level, count) {
  const rng = seededRng(`${serverSeed}:${clientSeed}:${nonce}:moles:${level}`);
  const pool = [0, 1, 2, 3, 4, 5, 6];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count).sort((a, b) => a - b);
}

/* ==================== UNO 108-CARD DECK & 2–10 PLAYER RULES ==================== */
const UNO_STD_COLORS = ['red', 'yellow', 'green', 'blue'];

function buildUnoDeck(rng, startId = 1) {
  const deck = [];
  let id = startId;
  for (const color of UNO_STD_COLORS) {
    deck.push({ id: id++, color, value: '0' });
    for (let copy = 0; copy < 2; copy++) {
      for (let n = 1; n <= 9; n++) deck.push({ id: id++, color, value: String(n) });
      deck.push({ id: id++, color, value: 'skip' });
      deck.push({ id: id++, color, value: 'reverse' });
      deck.push({ id: id++, color, value: 'draw2' });
    }
  }
  for (let w = 0; w < 4; w++) {
    deck.push({ id: id++, color: 'wild', value: 'wild' });
    deck.push({ id: id++, color: 'wild', value: 'wild4' });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function unoCardPlayable(card, top, activeColor) {
  if (!card || !top) return false;
  if (card.color === 'wild') return true;
  if (card.color === activeColor) return true;
  if (card.value === top.value) return true;
  return false;
}

function unoMajorityColor(hand) {
  const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const c of hand || []) {
    if (c && counts[c.color] !== undefined) counts[c.color]++;
  }
  return UNO_STD_COLORS.slice().sort((a, b) => counts[b] - counts[a])[0] || 'red';
}

function unoNextSeat(st, from, steps = 1) {
  const n = st.hands.length;
  const dir = st.dir === -1 ? -1 : 1;
  return (((from + dir * steps) % n) + n) % n;
}

function unoBotDelayMs(playerCount, isDrawnPlay = false) {
  if (isDrawnPlay) return playerCount >= 7 ? 240 : playerCount >= 4 ? 360 : playerCount >= 3 ? 480 : 750;
  return playerCount >= 7 ? 320 : playerCount >= 4 ? 480 : playerCount >= 3 ? 650 : 980;
}

function unoBotPickCard(st, side) {
  const hand = st.hands[side] || [];
  const playable = hand.filter((c) => unoCardPlayable(c, st.top, st.color));
  if (!playable.length) return null;
  const nextSeat = unoNextSeat(st, side, 1);
  const nextCount = st.hands[nextSeat]?.length ?? 7;
  // If next player is about to win, aggressively prioritize +4 / +2 / Skip / Reverse
  if (nextCount <= 2) {
    const aggroRank = { wild4: 5, draw2: 4, skip: 3, reverse: 2 };
    const aggro = playable
      .filter((c) => aggroRank[c.value])
      .sort((a, b) => (aggroRank[b.value] || 0) - (aggroRank[a.value] || 0));
    if (aggro.length) return aggro[0];
  }
  // Otherwise save wilds and play colored cards (preferring action/high numbers to shed risk)
  const nonWild = playable.filter((c) => c.color !== 'wild');
  if (nonWild.length) {
    const score = (c) => (c.value === 'draw2' ? 14 : c.value === 'skip' ? 13 : c.value === 'reverse' ? 12 : Number(c.value) || 0);
    return nonWild.slice().sort((a, b) => score(b) - score(a))[0];
  }
  // Prefer plain wild before wild4 when not under pressure
  const plainWild = playable.find((c) => c.value === 'wild');
  return plainWild || playable[0];
}

function unoRefillDrawPile(st) {
  if (st.draw_cards.length > 0) return;
  if (st.discard_pile.length > 1) {
    const top = st.discard_pile.pop();
    const recycled = st.discard_pile.splice(0);
    for (let i = recycled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [recycled[i], recycled[j]] = [recycled[j], recycled[i]];
    }
    st.draw_cards = recycled;
    st.discard_pile = [top];
    return;
  }
  // Extreme 10-player fallback: if all cards are currently in hands, shuffle a fresh supplemental deck
  const startId = st.next_card_id || 109;
  const extra = buildUnoDeck(() => Math.random(), startId);
  st.next_card_id = startId + extra.length;
  st.draw_cards = extra;
}

function unoDrawN(st, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    unoRefillDrawPile(st);
    if (!st.draw_cards.length) break;
    out.push(st.draw_cards.pop());
  }
  return out;
}

/* ==================== MAIN ROUTE REGISTRAR ==================== */
export function registerDlGameRoutes(app, deps) {
  const {
    requireAuth,
    requireFeature,
    getAuthSession,
    betLimiter,
    orchestrator,
    broadcast,
    emitToUser,
  } = deps;

  const limitBet = betLimiter || ((req, res, next) => next());

  /* ==================== 1. MOLES (SOLO 7 HOLES / 8 LEVELS) ==================== */
  const activeMoles = new Map();

  function publicMoles(g) {
    if (!g) return null;
    const finished = g.status === 'finished';
    const curMult = g.level > 0 ? molesMult(g.moles, g.level) : 0;
    const payoutIfCashout = g.level > 0 ? Math.floor(g.bet * curMult) : 0;
    return {
      game_id: g.game_id,
      status: g.status,
      result: g.result,
      version: g.version,
      bet: g.bet,
      moles: g.moles,
      level: g.level,
      multiplier: curMult,
      can_cashout: g.status === 'playing' && g.level > 0,
      payout_if_cashout: payoutIfCashout,
      payout: g.payout,
      ladder: molesLadder(g.moles),
      history: g.history,
      server_seed_hash: g.server_seed_hash,
      server_seed: finished ? g.server_seed : null,
      client_seed: g.client_seed,
    };
  }

  app.get('/api/moles/active', requireAuth, (req, res) => {
    const g = activeMoles.get(req.user.id);
    res.json({ game: g && g.status === 'playing' ? publicMoles(g) : null });
  });

  app.post(
    '/api/moles/start',
    limitBet,
    requireAuth,
    requireFeature('moles'),
    lockedUserRoute((req, res) => {
      const existing = activeMoles.get(req.user.id);
      if (existing && existing.status === 'playing') {
        return res.status(400).json({ error: 'Finish or cash out your active Moles game first.' });
      }
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const moles = parseSafeIntBet(req.body?.moles ?? 3, 1, 6);
      if (amount === null || moles === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      req.user.nonce = (req.user.nonce || 0) + 1;
      const serverSeed = randomHex(32);
      const clientSeed = String(req.body?.client_seed || req.user.clientSeed || randomHex(8)).slice(0, 64);

      const g = {
        game_id: `ml_${randomHex(5)}`,
        userId: req.user.id,
        status: 'playing',
        result: null,
        version: 1,
        bet: amount,
        moles,
        level: 0,
        payout: 0,
        history: [],
        nonce: req.user.nonce,
        server_seed: serverSeed,
        server_seed_hash: sha256(serverSeed),
        client_seed: clientSeed,
      };
      activeMoles.set(req.user.id, g);
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      res.json({ ok: true, game: publicMoles(g), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/moles/pick',
    limitBet,
    requireAuth,
    requireFeature('moles'),
    lockedUserRoute((req, res) => {
      const g = activeMoles.get(req.user.id);
      if (!g || g.status !== 'playing') return res.status(400).json({ error: 'No active Moles game.' });
      const hole = parseSafeIntBet(req.body?.hole, 0, MOLES_HOLES - 1);
      if (hole === null) return res.status(400).json({ error: 'Invalid hole index (0–6).' });
      if (typeof req.body?.version === 'number' && req.body.version !== g.version) {
        return res.status(409).json({ error: 'Game state changed, syncing...', game: publicMoles(g) });
      }

      const nextLevel = g.level + 1;
      const moleHoles = computeMolePositions(g.server_seed, g.client_seed, g.nonce, nextLevel, g.moles);
      const hit = moleHoles.includes(hole);
      g.version += 1;
      g.history.push({ level: nextLevel, hole, moles: moleHoles, hit });

      if (!hit) {
        g.status = 'finished';
        g.result = 'lose';
        g.payout = 0;
        orchestrator.recordBet({
          game: 'moles',
          user: req.user,
          wager: g.bet,
          multiplier: 0,
          payout: 0,
          silentSound: true,
        });
        return res.json({ ok: true, game: publicMoles(g), balance: Math.floor(req.user.balance) });
      }

      g.level = nextLevel;
      if (g.level >= MOLES_LEVELS) {
        const mult = molesMult(g.moles, g.level);
        const payout = Math.floor(g.bet * mult);
        g.status = 'finished';
        g.result = 'cashout';
        g.payout = payout;
        req.user.balance += payout;
        orchestrator.recordBet({
          game: 'moles',
          user: req.user,
          wager: g.bet,
          multiplier: mult,
          payout,
          silentSound: true,
        });
        return res.json({ ok: true, game: publicMoles(g), balance: Math.floor(req.user.balance) });
      }

      saveDb();
      res.json({ ok: true, game: publicMoles(g), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/moles/cashout',
    limitBet,
    requireAuth,
    requireFeature('moles'),
    lockedUserRoute((req, res) => {
      const g = activeMoles.get(req.user.id);
      if (!g || g.status !== 'playing') return res.status(400).json({ error: 'No active Moles game.' });
      if (g.level < 1) return res.status(400).json({ error: 'Hit at least 1 mole before cashing out.' });
      const mult = molesMult(g.moles, g.level);
      const payout = Math.floor(g.bet * mult);
      g.version += 1;
      g.status = 'finished';
      g.result = 'cashout';
      g.payout = payout;
      req.user.balance += payout;
      orchestrator.recordBet({
        game: 'moles',
        user: req.user,
        wager: g.bet,
        multiplier: mult,
        payout,
        silentSound: true,
      });
      res.json({ ok: true, game: publicMoles(g), balance: Math.floor(req.user.balance) });
    })
  );

  /* ==================== 2. SLIDE (41-CARD STRIP, STOP INDEX 30, 94% RTP) ==================== */
  app.post(
    '/api/slide/play',
    limitBet,
    requireAuth,
    requireFeature('slide'),
    lockedUserRoute((req, res) => {
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const rawTarget = Number(req.body?.target);
      const target = Number.isFinite(rawTarget) ? Math.round(rawTarget * 100) / 100 : NaN;
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (!Number.isFinite(target) || target < 1.01 || target > 1000) {
        return res.status(400).json({ error: 'Target must be between 1.01x and 1000x.' });
      }
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      const balanceAfterBet = Math.floor(req.user.balance);
      req.user.nonce = (req.user.nonce || 0) + 1;

      const serverSeed = randomHex(32);
      const clientSeed = String(req.body?.client_seed || req.user.clientSeed || randomHex(8)).slice(0, 64);
      const u = hashFloat52(`${serverSeed}:${clientSeed}:${req.user.nonce}:slide`);
      // Exact Crash/Limbo/Slide 94% RTP distribution
      const rawMult = u >= 0.9999 ? 9400 : 0.94 / (1 - u);
      const resultMult = Math.max(1.0, Math.min(10000, Math.floor(rawMult * 100) / 100));
      const win = resultMult >= target;
      const winAmount = win ? Math.floor((amount * Math.round(target * 100)) / 100) : 0;

      // Build authentic 41-card reel with true outcome placed at index 30
      const fillerRng = seededRng(`${serverSeed}:reel:${req.user.nonce}`);
      const reel = [];
      for (let i = 0; i < 41; i++) {
        if (i === 30) {
          reel.push(resultMult);
        } else {
          const r = fillerRng();
          const fm = Math.max(1.0, Math.min(2500, Math.floor((0.94 / (1 - r * 0.992)) * 100) / 100));
          reel.push(fm);
        }
      }

      if (winAmount > 0) req.user.balance += winAmount;

      orchestrator.recordBet({
        game: 'slide',
        user: req.user,
        wager: amount,
        multiplier: win ? target : 0,
        payout: winAmount,
        silentBalance: true,
        silentSound: true,
      });

      res.json({
        ok: true,
        game_id: `sl_${randomHex(5)}`,
        reel,
        result_index: 30,
        result_multiplier: resultMult,
        target,
        win,
        win_amount: winAmount,
        balanceAfterBet,
        balance: Math.floor(req.user.balance),
        server_seed_hash: sha256(serverSeed),
        server_seed: serverSeed,
        client_seed: clientSeed,
      });
    })
  );

  /* ==================== 3. UPGRADER V2 (60-TICK SVG WHEEL, 94% RTP, 52-BIT FAIR) ==================== */
  app.post(
    '/api/upgrader-v2/play',
    limitBet,
    requireAuth,
    requireFeature('upgrader'),
    lockedUserRoute((req, res) => {
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const rawMult = Number(req.body?.multiplier);
      const multiplier = Number.isFinite(rawMult) ? Math.round(rawMult * 100) / 100 : NaN;
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (!Number.isFinite(multiplier) || multiplier < 1.1 || multiplier > 1000) {
        return res.status(400).json({ error: 'Multiplier must be between 1.10x and 1000x.' });
      }
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      const balanceAfterBet = Math.floor(req.user.balance);
      req.user.nonce = (req.user.nonce || 0) + 1;

      const serverSeed = randomHex(32);
      const clientSeed = String(req.body?.client_seed || req.user.clientSeed || randomHex(8)).slice(0, 64);
      const chance = 0.94 / multiplier; // fraction 0..1
      const roll = hashFloat52(`${serverSeed}:${clientSeed}:${req.user.nonce}:upgrader`);
      const win = roll < chance;
      const winAmount = win ? Math.floor((amount * Math.round(multiplier * 100)) / 100) : 0;

      if (winAmount > 0) req.user.balance += winAmount;

      orchestrator.recordBet({
        game: 'upgrader',
        user: req.user,
        wager: amount,
        multiplier: win ? multiplier : 0,
        payout: winAmount,
        silentBalance: true,
        silentSound: true,
      });

      res.json({
        ok: true,
        game_id: `up_${randomHex(5)}`,
        win,
        multiplier,
        chance,
        roll,
        win_amount: winAmount,
        balanceAfterBet,
        balance: Math.floor(req.user.balance),
        server_seed_hash: sha256(serverSeed),
        server_seed: serverSeed,
        client_seed: clientSeed,
      });
    })
  );

  /* ==================== 4. UNIFIED 1v1 PVP ENGINE (RPS, RUSSIAN ROULETTE, UNO, 8-BALL POOL) ==================== */
  const VALID_KINDS = {
    rps: 'rps',
    roulette: 'russianRoulette',
    uno: 'uno',
    pool: 'pool',
  };
  const GAME_NAME_FOR_BET = {
    rps: 'rps',
    roulette: 'russian-roulette',
    uno: 'uno',
    pool: 'pool',
  };
  const pvpGames = new Map(); // game_id -> game object
  const pvpTimers = new Map();

  function clearPvpTimer(id) {
    const t = pvpTimers.get(id);
    if (t) {
      clearTimeout(t);
      pvpTimers.delete(id);
    }
  }

  function schedulePvpTimer(id, ms, fn) {
    clearPvpTimer(id);
    const t = setTimeout(() => {
      pvpTimers.delete(id);
      try {
        fn();
      } catch (err) {
        console.error('[DL-PvP Timer Error]', err);
      }
    }, ms);
    pvpTimers.set(id, t);
  }

  function emitPvpUpdate(g) {
    broadcast({
      type: 'dl-pvp:update',
      kind: g.kind,
      gameId: g.game_id,
      status: g.status,
      version: g.version,
    });
  }

  function finishPvpGame(g, winnerSide, reason = null) {
    if (g.status === 'finished' || g.status === 'cancelled') return;
    clearPvpTimer(g.game_id);
    g.status = 'finished';
    g.version += 1;
    g.finishedAt = Date.now();
    g.result = { winner: winnerSide, ...(reason ? { reason } : {}) };

    const db = getDb();
    const betGameName = GAME_NAME_FOR_BET[g.kind] || g.kind;
    for (let side = 0; side < g.players.length; side++) {
      const p = g.players[side];
      if (!p || p.is_bot) continue;
      const u = db.users.find((x) => x.id === p.id);
      if (!u) continue;
      const isWin = side === winnerSide;
      const pay = isWin ? g.payout : 0;
      if (isWin) {
        u.balance += pay;
        broadcast({ type: 'user:balance', userId: u.id, balance: Math.floor(u.balance) });
        emitToUser(u.id, 'balance', 'set', Math.floor(u.balance), 0);
      }
      orchestrator.recordBet({
        game: betGameName,
        user: u,
        wager: g.bet,
        multiplier: isWin ? Number((g.payout / Math.max(1, g.bet)).toFixed(2)) : 0,
        payout: pay,
        silentBalance: true,
        silentSound: true,
      });
    }
    saveDb();
    emitPvpUpdate(g);
  }

  function sanitizePvpGame(g, viewerUserId) {
    const youIdx = viewerUserId
      ? g.players.findIndex((p) => p && !p.is_bot && p.id === viewerUserId)
      : -1;
    const you = youIdx >= 0 ? youIdx : null;
    const finished = g.status === 'finished';

    const base = {
      game_id: g.game_id,
      kind: g.kind,
      status: g.status,
      version: g.version,
      turn: g.turn,
      turn_sec: g.turn_sec,
      server_time: Date.now(),
      bet: g.bet,
      payout: g.payout,
      max_players: g.max_players || g.players.length,
      seated_count: g.players.filter(Boolean).length,
      you,
      is_creator: Boolean(viewerUserId && g.creatorId === viewerUserId),
      players: g.players.map((p) =>
        p
          ? {
              side: p.side,
              id: p.id,
              username: p.username,
              is_bot: Boolean(p.is_bot),
              xp: p.xp || 0,
              level: p.level || 1,
              skin_key: p.skin_key || null,
            }
          : null
      ),
      server_seed_hash: g.server_seed_hash,
      server_seed: finished ? g.server_seed : null,
      client_seed: g.client_seed,
      result: g.result || null,
      createdAt: g.createdAt,
      finishedAt: g.finishedAt || null,
    };

    if (g.kind === 'rps') {
      const st = g.state;
      return {
        ...base,
        acting: g.status === 'playing' ? [0, 1].filter((s) => !st.pending[s]) : [],
        state: {
          round: st.round,
          scores: st.scores,
          picked: { 0: Boolean(st.pending[0]), 1: Boolean(st.pending[1]) },
          your_pick: you !== null ? st.pending[you] || null : null,
          rounds: st.rounds,
        },
      };
    }

    if (g.kind === 'roulette') {
      const st = g.state;
      return {
        ...base,
        acting: g.status === 'playing' ? [st.turn] : [],
        log: g.log || [],
        state: {
          turn: st.turn,
          starter: st.starter,
          dice: st.dice,
          fired: st.fired,
          passes: st.passes,
          bullet_chamber: finished ? st.bullet_chamber : null,
        },
      };
    }

    if (g.kind === 'uno') {
      const st = g.state;
      const handsArr = Array.isArray(st.hands) ? st.hands : [];
      const myHand = you !== null ? handsArr[you] || [] : [];
      const isMyTurn = g.status === 'playing' && you === st.turn;
      let legal = [];
      if (isMyTurn) {
        if (st.drawn) {
          legal = [st.drawn.id];
        } else {
          legal = myHand.filter((c) => unoCardPlayable(c, st.top, st.color)).map((c) => c.id);
        }
      }
      return {
        ...base,
        acting: g.status === 'playing' ? [st.turn] : [],
        log: g.log || [],
        state: {
          turn: st.turn,
          dir: st.dir === -1 ? -1 : 1,
          player_count: handsArr.length,
          starter: st.starter,
          dice: st.dice,
          top: st.top,
          under: st.discard_pile && st.discard_pile.length >= 2 ? st.discard_pile[st.discard_pile.length - 2] : null,
          color: st.color,
          draw_pile: st.draw_cards ? st.draw_cards.length : 0,
          hand_counts: handsArr.map((h) => h.length),
          hand: myHand,
          legal,
          can_draw: isMyTurn && !st.drawn,
          must_draw: isMyTurn && !st.drawn && legal.length === 0,
          drawn: isMyTurn ? st.drawn : null,
          can_pass: isMyTurn && Boolean(st.drawn),
          final_hands: finished ? handsArr : null,
        },
      };
    }

    if (g.kind === 'pool') {
      const st = g.state;
      return {
        ...base,
        acting: g.status === 'playing' ? [st.turn] : [],
        state: {
          geo: POOL_GEO,
          turn: st.turn,
          starter: st.starter,
          dice: st.dice,
          phase: st.phase,
          balls: st.balls,
          groups: st.groups,
          bih: st.bih,
          on8: st.on8,
          shots: st.shots,
          last: st.last,
        },
      };
    }

    return base;
  }

  function startPvpMatch(g) {
    g.status = 'playing';
    g.version += 1;
    g.turn = 1;
    const rng = seededRng(`${g.server_seed}:${g.client_seed}:init`);

    if (g.kind === 'rps') {
      g.state = {
        round: 1,
        scores: [0, 0],
        pending: { 0: null, 1: null },
        rounds: [],
      };
    } else if (g.kind === 'roulette') {
      const { dice, starter } = diceIntroPair(rng);
      const bulletChamber = 1 + Math.floor(rng() * 6);
      g.log = [];
      g.state = {
        turn: starter,
        starter,
        dice,
        fired: 0,
        passes: [1, 1],
        bullet_chamber: bulletChamber,
      };
      if (g.players[starter]?.is_bot) {
        schedulePvpTimer(g.game_id, 2100, () => runBotTurn(g));
      }
    } else if (g.kind === 'uno') {
      const n = g.players.length;
      let dice = [];
      let starter = 0;
      if (n === 2) {
        const rolled = diceIntroPair(rng);
        dice = rolled.dice;
        starter = rolled.starter;
      } else {
        starter = Math.floor(rng() * n);
      }
      const deck = buildUnoDeck(rng, 1);
      const hands = Array.from({ length: n }, () => []);
      for (let i = 0; i < 7; i++) {
        for (let s = 0; s < n; s++) {
          hands[s].push(deck.pop());
        }
      }
      // First discard card should be a colored number card
      let startIdx = deck.findIndex((c) => c.color !== 'wild' && /^[0-9]$/.test(c.value));
      if (startIdx < 0) startIdx = deck.length - 1;
      const [startCard] = deck.splice(startIdx, 1);

      g.log = [];
      g.state = {
        turn: starter,
        dir: 1,
        starter,
        dice,
        draw_cards: deck,
        discard_pile: [startCard],
        top: startCard,
        color: startCard.color === 'wild' ? 'red' : startCard.color,
        hands,
        drawn: null,
        next_card_id: 109,
      };
      if (g.players[starter]?.is_bot) {
        schedulePvpTimer(g.game_id, n > 2 ? 1550 : 2200, () => runBotTurn(g));
      }
    } else if (g.kind === 'pool') {
      const { dice, starter } = diceIntroPair(rng);
      const balls = buildPoolRack(rng);
      g.state = {
        turn: starter,
        starter,
        dice,
        phase: 'break',
        balls,
        groups: null,
        bih: 'kitchen',
        on8: [false, false],
        shots: 0,
        last: null,
      };
      if (g.players[starter]?.is_bot) {
        schedulePvpTimer(g.game_id, 1800, () => runBotTurn(g));
      }
    }

    emitPvpUpdate(g);
  }

  /* ---- RPS Resolution ---- */
  function resolveRpsIfBothPicked(g) {
    const st = g.state;
    const m0 = st.pending[0];
    const m1 = st.pending[1];
    if (!m0 || !m1) return;

    let winner = null;
    if (m0 !== m1) {
      const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
      winner = beats[m0] === m1 ? 0 : 1;
      st.scores[winner] += 1;
    }
    st.rounds.push({ round: st.round, moves: [m0, m1], winner });
    st.pending = { 0: null, 1: null };
    st.round += 1;
    g.turn += 1;
    g.version += 1;

    if (st.scores[0] >= 2 || st.scores[1] >= 2) {
      finishPvpGame(g, st.scores[0] >= 2 ? 0 : 1);
    } else {
      emitPvpUpdate(g);
    }
  }

  /* ---- Russian Roulette Action ---- */
  function applyRouletteMove(g, side, move) {
    const st = g.state;
    if (g.status !== 'playing' || st.turn !== side) return { error: 'Not your turn.' };
    const at = Date.now();

    if (move === 'pass') {
      if ((st.passes[side] || 0) <= 0) return { error: 'No passes left!' };
      st.passes[side] -= 1;
      st.turn = 1 - side;
      g.turn += 1;
      g.version += 1;
      g.log.push({ t: 'pass', side, at });
      emitPvpUpdate(g);
      if (g.players[st.turn]?.is_bot) {
        schedulePvpTimer(g.game_id, 1200, () => runBotTurn(g));
      }
      return { ok: true };
    }

    // Default: pull trigger
    st.fired += 1;
    const hit = st.fired === st.bullet_chamber;
    const limbs = ['head', 'arm_l', 'arm_r', 'leg_l', 'leg_r'];
    const rng = seededRng(`${g.server_seed}:limb:${st.fired}`);
    const limb = hit ? limbs[Math.floor(rng() * limbs.length)] : undefined;
    g.log.push({ t: 'shot', side, hit, chamber: st.fired, ...(limb ? { limb } : {}), at });
    g.turn += 1;
    g.version += 1;

    if (hit) {
      finishPvpGame(g, 1 - side, 'shot');
      return { ok: true };
    }

    st.turn = 1 - side;
    emitPvpUpdate(g);
    if (g.players[st.turn]?.is_bot) {
      schedulePvpTimer(g.game_id, 1850, () => runBotTurn(g));
    }
    return { ok: true };
  }

  /* ---- UNO Action (2–10 Players, Winner Takes All) ---- */
  function applyUnoMove(g, side, move, cardId, chosenColor) {
    const st = g.state;
    if (g.status !== 'playing' || st.turn !== side) return { error: 'Not your turn.' };
    const n = st.hands.length;
    const hand = st.hands[side];
    const next1 = unoNextSeat(st, side, 1);
    const next2 = unoNextSeat(st, side, 2);
    const at = Date.now();

    if (move === 'pass') {
      if (!st.drawn) return { error: 'Draw a card first before passing.' };
      st.drawn = null;
      st.turn = next1;
      g.turn += 1;
      g.version += 1;
      g.log.push({ t: 'pass', side, at });
      emitPvpUpdate(g);
      if (g.players[st.turn]?.is_bot) {
        schedulePvpTimer(g.game_id, unoBotDelayMs(n), () => runBotTurn(g));
      }
      return { ok: true };
    }

    if (move === 'draw') {
      if (st.drawn) return { error: 'Play or keep your drawn card.' };
      const [card] = unoDrawN(st, 1);
      if (!card) {
        st.turn = next1;
        g.turn += 1;
        g.version += 1;
        emitPvpUpdate(g);
        if (g.players[st.turn]?.is_bot) {
          schedulePvpTimer(g.game_id, unoBotDelayMs(n), () => runBotTurn(g));
        }
        return { ok: true };
      }
      hand.push(card);
      g.log.push({ t: 'draw', side, count: 1, at });
      g.turn += 1;
      g.version += 1;

      if (unoCardPlayable(card, st.top, st.color)) {
        st.drawn = card;
        emitPvpUpdate(g);
        if (g.players[side]?.is_bot) {
          schedulePvpTimer(g.game_id, unoBotDelayMs(n, true), () => {
            if (g.status === 'playing' && g.state.turn === side && g.state.drawn?.id === card.id) {
              applyUnoMove(g, side, 'play', card.id, card.color === 'wild' ? unoMajorityColor(hand) : undefined);
            }
          });
        }
        return { ok: true };
      }

      st.turn = next1;
      emitPvpUpdate(g);
      if (g.players[st.turn]?.is_bot) {
        schedulePvpTimer(g.game_id, unoBotDelayMs(n), () => runBotTurn(g));
      }
      return { ok: true };
    }

    if (move === 'play') {
      const idx = hand.findIndex((c) => c.id === Number(cardId));
      if (idx < 0) return { error: 'Card not in your hand.' };
      const card = hand[idx];
      if (st.drawn && card.id !== st.drawn.id) return { error: 'You must play or keep your drawn card.' };
      if (!unoCardPlayable(card, st.top, st.color)) return { error: 'That card cannot be played right now.' };

      const nextColor =
        card.color === 'wild'
          ? UNO_STD_COLORS.includes(chosenColor)
            ? chosenColor
            : unoMajorityColor(hand)
          : card.color;

      hand.splice(idx, 1);
      st.drawn = null;
      st.discard_pile.push(card);
      st.top = card;
      st.color = nextColor;

      // Compute direction & skipped target for multiplayer rules
      let nextTurn = next1;
      let skippedSide = null;
      if (hand.length > 0) {
        if (n === 2) {
          if (card.value === 'skip' || card.value === 'reverse') {
            nextTurn = side; // 2-player official UNO: Skip & Reverse skip opponent -> go again
            skippedSide = next1;
          } else if (card.value === 'draw2' || card.value === 'wild4') {
            skippedSide = next1;
            nextTurn = side;
          }
        } else {
          if (card.value === 'reverse') {
            st.dir = st.dir === -1 ? 1 : -1;
            nextTurn = unoNextSeat(st, side, 1);
          } else if (card.value === 'skip') {
            skippedSide = next1;
            nextTurn = next2;
          } else if (card.value === 'draw2' || card.value === 'wild4') {
            skippedSide = next1;
            nextTurn = next2;
          }
        }
      }

      g.log.push({
        t: 'play',
        side,
        card,
        color: nextColor,
        dir: st.dir,
        ...(skippedSide !== null ? { skipped: skippedSide } : {}),
        at,
      });

      if (hand.length === 1) {
        g.log.push({ t: 'uno', side, at });
      }

      // Check immediate win (0 cards -> Winner Takes All!)
      if (hand.length === 0) {
        finishPvpGame(g, side, 'empty_hand');
        return { ok: true };
      }

      // Apply +2 / +4 draw penalty to target seat
      if (card.value === 'draw2' || card.value === 'wild4') {
        const pen = card.value === 'wild4' ? 4 : 2;
        const drawnPen = unoDrawN(st, pen);
        st.hands[next1].push(...drawnPen);
        g.log.push({ t: 'penalty', side: next1, count: drawnPen.length, at });
      }

      st.turn = nextTurn;
      g.turn += 1;
      g.version += 1;
      emitPvpUpdate(g);

      if (g.players[st.turn]?.is_bot) {
        schedulePvpTimer(g.game_id, unoBotDelayMs(n), () => runBotTurn(g));
      }
      return { ok: true };
    }

    return { error: 'Unknown UNO move.' };
  }

  /* ---- 8-Ball Pool Action ---- */
  function applyPoolShot(g, side, body) {
    const st = g.state;
    if (g.status !== 'playing' || st.turn !== side) return { error: 'Not your turn.' };

    const angleE4 = Number(body?.angle);
    const power = Math.max(1, Math.min(1000, Math.round(Number(body?.power) || 500)));
    const spinX = Math.max(-1000, Math.min(1000, Math.round(Number(body?.spin_x) || 0)));
    const spinY = Math.max(-1000, Math.min(1000, Math.round(Number(body?.spin_y) || 0)));
    const calledPocket = typeof body?.pocket === 'number' && body.pocket >= 0 && body.pocket <= 5 ? body.pocket : null;
    if (!Number.isFinite(angleE4)) return { error: 'Invalid shot angle.' };

    const preBalls = st.balls.map((b) => (b ? [b[0], b[1]] : null));
    if (st.bih) {
      const kitchen = st.bih === 'kitchen';
      if (Number.isFinite(Number(body?.cue_x)) && Number.isFinite(Number(body?.cue_y))) {
        const cx = Number(body.cue_x) / 10000;
        const cy = Number(body.cue_y) / 10000;
        if (isPoolPlaceValid(preBalls, cx, cy, kitchen)) {
          preBalls[0] = [Number(cx.toFixed(5)), Number(cy.toFixed(5))];
        }
      }
      if (!preBalls[0] || !isPoolPlaceValid(preBalls, preBalls[0][0], preBalls[0][1], kitchen)) {
        preBalls[0] = findSafeCueSpot(preBalls, kitchen);
      }
    }

    const angleRad = ((angleE4 % 3600000) / 10000) * (Math.PI / 180);
    const sim = simulatePoolShot(preBalls, { angleRad, power, spinX, spinY });

    const isBreak = st.phase === 'break';
    const pottedBalls = sim.pots.map((p) => p[1]);
    const pottedCue = pottedBalls.includes(0);
    const potted8Entry = sim.pots.find((p) => p[1] === 8) || null;
    const pottedObj = pottedBalls.filter((b) => b > 0 && b !== 8);

    const opp = 1 - side;
    let foul = null;
    let winner = null;
    let winReason = null;
    let assign = null;
    let keepTurn = false;

    const myGroupBefore = st.groups ? st.groups[side] : null;
    const wasOn8 = Boolean(st.on8[side]);

    // Check 8-ball outcomes first
    if (potted8Entry) {
      if (isBreak) {
        // Scratch + 8-ball on break = loss; clean 8-ball on break = win!
        if (pottedCue) {
          winner = opp;
          winReason = 'eight_foul';
        } else {
          winner = side;
          winReason = 'eight_potted';
        }
      } else if (!wasOn8) {
        winner = opp;
        winReason = 'eight_early';
      } else if (pottedCue || sim.firstHit !== 8) {
        winner = opp;
        winReason = 'eight_foul';
      } else if (calledPocket !== null && potted8Entry[2] !== calledPocket) {
        winner = opp;
        winReason = 'eight_wrong_pocket';
      } else {
        winner = side;
        winReason = 'eight_potted';
      }
    } else {
      // Standard foul evaluation
      if (pottedCue) {
        foul = 'scratch';
      } else if (sim.firstHit === null) {
        foul = 'no_hit';
      } else if (isBreak) {
        if (pottedObj.length === 0 && sim.breakRailBalls < 3) {
          foul = 'bad_break';
        }
      } else {
        if (wasOn8) {
          if (sim.firstHit !== 8) foul = 'wrong_ball';
        } else if (myGroupBefore) {
          if (ballGroup(sim.firstHit) !== myGroupBefore) foul = 'wrong_ball';
        } else if (sim.firstHit === 8) {
          foul = 'wrong_ball';
        }
        if (!foul && pottedObj.length === 0 && !sim.railHit) {
          foul = 'no_rail';
        }
      }

      if (!foul) {
        if (isBreak) {
          keepTurn = pottedObj.length > 0;
        } else if (!st.groups && pottedObj.length > 0) {
          const gPicked = ballGroup(pottedObj[0]);
          if (gPicked) {
            st.groups = side === 0 ? [gPicked, gPicked === 'solids' ? 'stripes' : 'solids'] : [gPicked === 'solids' ? 'stripes' : 'solids', gPicked];
            assign = gPicked;
            keepTurn = true;
          }
        } else if (st.groups) {
          const myG = st.groups[side];
          keepTurn = pottedObj.some((b) => ballGroup(b) === myG);
        }
      }
    }

    // Place cue ball cleanly back if scratched (for opponent's ball-in-hand)
    const nextBalls = sim.balls.slice();
    if (!nextBalls[0]) {
      nextBalls[0] = findSafeCueSpot(nextBalls, false);
    }

    st.shots += 1;
    st.balls = nextBalls;
    st.phase = 'play';
    st.bih = foul ? 'any' : null;
    if (st.groups) {
      st.on8 = [
        countRemainingGroup(nextBalls, st.groups[0]) === 0,
        countRemainingGroup(nextBalls, st.groups[1]) === 0,
      ];
    }

    st.last = {
      n: st.shots,
      side,
      a: angleE4,
      p: power,
      sx: spinX,
      sy: spinY,
      pre: preBalls,
      fr: sim.fr,
      ev: sim.ev,
      pots: sim.pots,
      dur: sim.dur,
      foul,
      assign,
      pocket: calledPocket,
    };

    if (winner === null && st.shots >= POOL_GEO.max_shots) {
      const c0 = st.groups ? countRemainingGroup(nextBalls, st.groups[0]) : 7;
      const c1 = st.groups ? countRemainingGroup(nextBalls, st.groups[1]) : 7;
      winner = c0 <= c1 ? 0 : 1;
      winReason = c0 === c1 ? 'shot_limit_coin' : 'shot_limit';
    }

    if (winner !== null) {
      finishPvpGame(g, winner, winReason);
      return { ok: true };
    }

    st.turn = keepTurn ? side : opp;
    g.turn += 1;
    g.version += 1;
    emitPvpUpdate(g);

    if (g.players[st.turn]?.is_bot) {
      const waitMs = Math.min(9000, sim.dur + 1150);
      schedulePvpTimer(g.game_id, waitMs, () => runBotTurn(g));
    }
    return { ok: true };
  }

  /* ---- On-Demand Bot Turn Executor (ONLY inside matches where user clicked Play vs Bot / Call Bot) ---- */
  function runBotTurn(g) {
    if (!g || g.status !== 'playing') return;
    if (g.kind === 'roulette') {
      const s = g.state.turn;
      if (!g.players[s]?.is_bot) return;
      const remaining = 6 - g.state.fired;
      // Bot strategically uses its 1 pass when danger >= 50% (remaining <= 2) or 25% chance at 3
      const wantPass = g.state.passes[s] > 0 && (remaining <= 2 || (remaining === 3 && Math.random() < 0.35));
      applyRouletteMove(g, s, wantPass ? 'pass' : 'pull');
      return;
    }
    if (g.kind === 'uno') {
      const s = g.state.turn;
      if (!g.players[s]?.is_bot) return;
      const hand = g.state.hands[s] || [];
      const pick = unoBotPickCard(g.state, s);
      if (!pick) {
        applyUnoMove(g, s, 'draw');
      } else {
        applyUnoMove(g, s, 'play', pick.id, pick.color === 'wild' ? unoMajorityColor(hand) : undefined);
      }
      return;
    }
    if (g.kind === 'pool') {
      const s = g.state.turn;
      if (!g.players[s]?.is_bot) return;
      const shot = computeBotPoolShot(g.state, s);
      let deg = (shot.angleRad * 180) / Math.PI;
      deg = ((deg % 360) + 360) % 360;
      const angleE4 = Math.round(deg * 10000) % 3600000;
      applyPoolShot(g, s, {
        angle: angleE4,
        power: shot.power,
        spin_x: shot.spinX,
        spin_y: shot.spinY,
        cue_x: shot.cuePlacement ? Math.round(shot.cuePlacement[0] * 10000) : undefined,
        cue_y: shot.cuePlacement ? Math.round(shot.cuePlacement[1] * 10000) : undefined,
        pocket: shot.pocket,
      });
    }
  }

  function validateKind(req, res) {
    const kind = String(req.params.kind || '').toLowerCase();
    const featKey = VALID_KINDS[kind];
    if (!featKey) {
      res.status(404).json({ error: 'Unknown PvP game kind.' });
      return null;
    }
    const db = getDb();
    if (db.features && db.features[featKey] === false) {
      res.status(403).json({ error: 'This game is currently disabled by an administrator.' });
      return null;
    }
    return kind;
  }

  // List lobbies, live matches & recent finished games for a PvP kind
  app.get('/api/dl-pvp/:kind/lobbies', (req, res) => {
    const kind = validateKind(req, res);
    if (!kind) return;
    const sess = getAuthSession ? getAuthSession(req) : null;
    const viewerId = req.user?.id || sess?.user?.id || null;
    const all = Array.from(pvpGames.values())
      .filter((g) => g.kind === kind && g.status !== 'cancelled')
      .sort((a, b) => b.createdAt - a.createdAt);

    const summarize = (g) => ({
      game_id: g.game_id,
      kind: g.kind,
      status: g.status,
      bet: g.bet,
      payout: g.payout,
      max_players: g.max_players || g.players.length,
      seated_count: g.players.filter(Boolean).length,
      is_creator: Boolean(viewerId && g.creatorId === viewerId),
      is_seated: Boolean(viewerId && g.players.some((p) => p && !p.is_bot && p.id === viewerId)),
      players: g.players.map((p) => (p ? { side: p.side, username: p.username, is_bot: Boolean(p.is_bot), level: p.level || 1, xp: p.xp || 0 } : null)),
      result: g.result || null,
      createdAt: g.createdAt,
      finishedAt: g.finishedAt || null,
    });

    res.json({
      lobbies: all.filter((g) => g.status === 'waiting').slice(0, 20).map(summarize),
      live: all.filter((g) => g.status === 'playing').slice(0, 12).map(summarize),
      recent: all.filter((g) => g.status === 'finished').slice(0, 14).map(summarize),
    });
  });

  // Create new PvP or Play-vs-Bot match (UNO supports 2–10 seats, 100% Winner Takes All!)
  app.post(
    '/api/dl-pvp/:kind/create',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      const rawMax = kind === 'uno' ? Number(req.body?.maxPlayers ?? req.body?.max_players ?? 2) : 2;
      const maxPlayers = kind === 'uno' && Number.isFinite(rawMax) ? Math.max(2, Math.min(10, Math.floor(rawMax))) : 2;
      if (!Number.isSafeInteger(amount * maxPlayers)) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      const vsBot = Boolean(req.body?.vsBot);
      const requestedBots =
        kind === 'uno' && Number.isFinite(Number(req.body?.botCount))
          ? Math.max(0, Math.min(maxPlayers - 1, Math.floor(Number(req.body.botCount))))
          : vsBot
            ? maxPlayers - 1
            : 0;

      req.user.balance -= amount;
      const serverSeed = randomHex(32);
      const clientSeed = String(req.body?.client_seed || req.user.clientSeed || randomHex(8)).slice(0, 64);

      const gameId = `${kind}_${randomHex(5)}`;
      const p0 = {
        side: 0,
        id: req.user.id,
        username: req.user.anon ? 'Anonymous' : req.user.username,
        is_bot: false,
        xp: req.user.xp || 0,
        level: xpToLevel(req.user.xp || 0),
        skin_key: null,
      };
      const players = Array.from({ length: maxPlayers }, () => null);
      players[0] = p0;
      const usedNames = new Set([p0.username]);
      for (let i = 1; i <= requestedBots; i++) {
        players[i] = makeBotPlayer(i, usedNames);
      }

      const payout = kind === 'uno' ? Math.floor(amount * maxPlayers) : Math.floor(amount * 2 * PVP_RTP);

      const g = {
        game_id: gameId,
        kind,
        status: 'waiting',
        version: 1,
        turn: 0,
        turn_sec: kind === 'pool' ? 35 : kind === 'uno' ? 20 : 10,
        bet: amount,
        payout,
        max_players: maxPlayers,
        creatorId: req.user.id,
        players,
        server_seed: serverSeed,
        server_seed_hash: sha256(serverSeed),
        client_seed: clientSeed,
        state: {},
        log: [],
        result: null,
        createdAt: Date.now(),
        finishedAt: null,
      };

      pvpGames.set(gameId, g);
      // Trim old finished matches from memory
      if (pvpGames.size > 160) {
        const oldest = Array.from(pvpGames.values())
          .filter((x) => x.status === 'finished' || x.status === 'cancelled')
          .sort((a, b) => a.createdAt - b.createdAt);
        for (const old of oldest.slice(0, 40)) pvpGames.delete(old.game_id);
      }

      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);

      if (players.every(Boolean)) {
        startPvpMatch(g);
      } else {
        emitPvpUpdate(g);
      }

      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
    })
  );

  // Join an open PvP lobby (takes next available seat; auto-starts when full!)
  app.post(
    '/api/dl-pvp/:kind/join',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting') return res.status(400).json({ error: 'Match is no longer open.' });
      if (g.players.some((p) => p && !p.is_bot && p.id === req.user.id)) {
        return res.status(400).json({ error: 'You are already in this match.' });
      }
      const emptyIdx = g.players.findIndex((p) => !p);
      if (emptyIdx < 0) return res.status(400).json({ error: 'Match is already full.' });
      if (req.user.balance < g.bet) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= g.bet;
      g.players[emptyIdx] = {
        side: emptyIdx,
        id: req.user.id,
        username: req.user.anon ? 'Anonymous' : req.user.username,
        is_bot: false,
        xp: req.user.xp || 0,
        level: xpToLevel(req.user.xp || 0),
        skin_key: null,
      };
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      if (g.players.every(Boolean)) {
        startPvpMatch(g);
      } else {
        g.version += 1;
        emitPvpUpdate(g);
      }
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
    })
  );

  // Creator adds 1 bot OR fills all remaining empty seats with bots on demand
  app.post(
    '/api/dl-pvp/:kind/bot',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting') return res.status(400).json({ error: 'Match already started.' });
      const openIndices = g.players.map((p, idx) => (p ? -1 : idx)).filter((idx) => idx >= 0);
      if (!openIndices.length) return res.status(400).json({ error: 'Match is already full.' });
      if (g.creatorId !== req.user.id) return res.status(403).json({ error: 'Only the match creator can add bots.' });

      const fillAll = req.body?.fillAll !== undefined ? Boolean(req.body.fillAll) : true;
      const reqCount = fillAll ? openIndices.length : Math.max(1, Math.min(openIndices.length, Math.floor(Number(req.body?.count) || 1)));
      const usedNames = new Set(g.players.filter(Boolean).map((p) => p.username));
      for (let i = 0; i < reqCount; i++) {
        const seatIdx = openIndices[i];
        g.players[seatIdx] = makeBotPlayer(seatIdx, usedNames);
      }

      if (g.players.every(Boolean)) {
        startPvpMatch(g);
      } else {
        g.version += 1;
        emitPvpUpdate(g);
      }
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id) });
    })
  );

  // Creator removes a bot from a waiting room seat to free it up for a real friend
  app.post(
    '/api/dl-pvp/:kind/remove-bot',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting') return res.status(400).json({ error: 'Match already started.' });
      if (g.creatorId !== req.user.id) return res.status(403).json({ error: 'Only the match creator can remove bots.' });

      let targetIdx = Number.isInteger(Number(req.body?.side)) ? Number(req.body.side) : -1;
      if (targetIdx < 0 || targetIdx >= g.players.length || !g.players[targetIdx]?.is_bot) {
        // Fallback: remove last seated bot
        targetIdx = -1;
        for (let i = g.players.length - 1; i >= 0; i--) {
          if (g.players[i]?.is_bot) {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx < 0) return res.status(400).json({ error: 'No bot to remove.' });
      g.players[targetIdx] = null;
      g.version += 1;
      emitPvpUpdate(g);
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id) });
    })
  );

  // Creator starts an UNO waiting room immediately with currently seated players (>= 2), trimming open seats
  app.post(
    '/api/dl-pvp/:kind/start',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      if (kind !== 'uno') return res.status(400).json({ error: 'Early start is only available for multi-seat UNO.' });
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting') return res.status(400).json({ error: 'Match already started.' });
      if (g.creatorId !== req.user.id) return res.status(403).json({ error: 'Only the host can start the match.' });

      const seated = g.players.filter(Boolean);
      if (seated.length < 2) return res.status(400).json({ error: 'At least 2 players or bots are required to start.' });

      g.players = seated.map((p, idx) => ({ ...p, side: idx }));
      g.max_players = g.players.length;
      g.payout = Math.floor(g.bet * g.players.length);
      startPvpMatch(g);
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id) });
    })
  );

  // Non-creator human leaves a waiting lobby and gets full stake refunded
  app.post(
    '/api/dl-pvp/:kind/leave',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting') return res.status(400).json({ error: 'Cannot leave after match has started.' });
      if (g.creatorId === req.user.id) return res.status(400).json({ error: 'Host must use Cancel & Refund instead.' });

      const idx = g.players.findIndex((p) => p && !p.is_bot && p.id === req.user.id);
      if (idx < 0) return res.status(400).json({ error: 'You are not seated in this lobby.' });

      g.players[idx] = null;
      req.user.balance += g.bet;
      g.version += 1;
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      emitPvpUpdate(g);
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
    })
  );

  // Creator cancels waiting match & refunds EVERY seated human player!
  app.post(
    '/api/dl-pvp/:kind/cancel',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting') return res.status(400).json({ error: 'Cannot cancel a match that already started.' });
      if (g.creatorId !== req.user.id) return res.status(403).json({ error: 'Only the creator can cancel.' });

      g.status = 'cancelled';
      g.version += 1;
      const db = getDb();
      for (const p of g.players) {
        if (!p || p.is_bot) continue;
        const u = p.id === req.user.id ? req.user : db.users.find((x) => x.id === p.id);
        if (!u) continue;
        u.balance += g.bet;
        broadcast({ type: 'user:balance', userId: u.id, balance: Math.floor(u.balance) });
        emitToUser(u.id, 'balance', 'set', Math.floor(u.balance), 0);
      }
      saveDb();
      emitPvpUpdate(g);
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
    })
  );

  // Fetch single match state (viewer-sanitized via cookie session so spectators & players both work!)
  app.get('/api/dl-pvp/:kind/game/:gameId', (req, res) => {
    const kind = validateKind(req, res);
    if (!kind) return;
    const g = pvpGames.get(String(req.params.gameId || ''));
    if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
    const sess = getAuthSession ? getAuthSession(req) : null;
    const viewerId = req.user?.id || sess?.user?.id || null;
    res.json({ ok: true, game: sanitizePvpGame(g, viewerId) });
  });

  // Submit in-game action (RPS move, Roulette pull/pass, UNO play/draw/pass, Pool shot)
  app.post(
    '/api/dl-pvp/:kind/action',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'playing') return res.status(400).json({ error: 'Match is not active.' });

      const side = g.players.findIndex((p) => p && !p.is_bot && p.id === req.user.id);
      if (side < 0) return res.status(403).json({ error: 'You are not a player in this match.' });

      if (kind === 'rps') {
        const move = String(req.body?.move || '').toLowerCase();
        if (!['rock', 'paper', 'scissors'].includes(move)) {
          return res.status(400).json({ error: 'Invalid RPS move.' });
        }
        if (g.state.pending[side]) {
          return res.status(400).json({ error: 'You already locked your move for this round.' });
        }
        g.state.pending[side] = move;
        const opp = 1 - side;
        if (g.players[opp]?.is_bot && !g.state.pending[opp]) {
          const rng = seededRng(`${g.server_seed}:${g.client_seed}:rps:${g.state.round}`);
          const choices = ['rock', 'paper', 'scissors'];
          g.state.pending[opp] = choices[Math.floor(rng() * 3)];
        }
        if (g.state.pending[0] && g.state.pending[1]) {
          resolveRpsIfBothPicked(g);
        } else {
          g.version += 1;
          emitPvpUpdate(g);
        }
        return res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
      }

      if (kind === 'roulette') {
        const move = String(req.body?.move || 'pull').toLowerCase();
        const r = applyRouletteMove(g, side, move === 'pass' ? 'pass' : 'pull');
        if (r.error) return res.status(400).json({ error: r.error });
        return res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
      }

      if (kind === 'uno') {
        const move = String(req.body?.move || '').toLowerCase();
        const r = applyUnoMove(g, side, move, req.body?.card, req.body?.color);
        if (r.error) return res.status(400).json({ error: r.error });
        return res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
      }

      if (kind === 'pool') {
        const r = applyPoolShot(g, side, req.body);
        if (r.error) return res.status(400).json({ error: r.error });
        return res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
      }

      res.status(400).json({ error: 'Unsupported action.' });
    })
  );
}
