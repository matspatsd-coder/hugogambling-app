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
];

function makeBotPlayer(side = 1) {
  const pick = BOT_IDENTITIES[Math.floor(Math.random() * BOT_IDENTITIES.length)];
  return {
    side,
    id: `${pick.id}_${randomHex(2)}`,
    username: pick.username,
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

/* ==================== UNO 108-CARD DECK & RULES ==================== */
const UNO_STD_COLORS = ['red', 'yellow', 'green', 'blue'];

function buildUnoDeck(rng) {
  const deck = [];
  let id = 1;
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

function unoRefillDrawPile(st) {
  if (st.draw_cards.length > 0) return;
  if (st.discard_pile.length <= 1) return;
  const top = st.discard_pile.pop();
  const recycled = st.discard_pile.splice(0);
  for (let i = recycled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [recycled[i], recycled[j]] = [recycled[j], recycled[i]];
  }
  st.draw_cards = recycled;
  st.discard_pile = [top];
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
    for (let side = 0; side < 2; side++) {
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
    const you = viewerUserId
      ? g.players[0]?.id === viewerUserId
        ? 0
        : g.players[1]?.id === viewerUserId
          ? 1
          : null
      : null;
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
      you,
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
      const myHand = you !== null ? st.hands[you] || [] : [];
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
          starter: st.starter,
          dice: st.dice,
          top: st.top,
          under: st.discard_pile.length >= 2 ? st.discard_pile[st.discard_pile.length - 2] : null,
          color: st.color,
          draw_pile: st.draw_cards.length,
          hand_counts: [st.hands[0].length, st.hands[1].length],
          hand: myHand,
          legal,
          can_draw: isMyTurn && !st.drawn,
          must_draw: isMyTurn && !st.drawn && legal.length === 0,
          drawn: isMyTurn ? st.drawn : null,
          can_pass: isMyTurn && Boolean(st.drawn),
          final_hands: finished ? st.hands : null,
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
      const { dice, starter } = diceIntroPair(rng);
      const deck = buildUnoDeck(rng);
      const hand0 = [];
      const hand1 = [];
      for (let i = 0; i < 7; i++) {
        hand0.push(deck.pop());
        hand1.push(deck.pop());
      }
      // First discard card should be a colored number card
      let startIdx = deck.findIndex((c) => c.color !== 'wild' && /^[0-9]$/.test(c.value));
      if (startIdx < 0) startIdx = deck.length - 1;
      const [startCard] = deck.splice(startIdx, 1);

      g.log = [];
      g.state = {
        turn: starter,
        starter,
        dice,
        draw_cards: deck,
        discard_pile: [startCard],
        top: startCard,
        color: startCard.color === 'wild' ? 'red' : startCard.color,
        hands: [hand0, hand1],
        drawn: null,
      };
      if (g.players[starter]?.is_bot) {
        schedulePvpTimer(g.game_id, 2200, () => runBotTurn(g));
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

  /* ---- UNO Action ---- */
  function applyUnoMove(g, side, move, cardId, chosenColor) {
    const st = g.state;
    if (g.status !== 'playing' || st.turn !== side) return { error: 'Not your turn.' };
    const hand = st.hands[side];
    const opp = 1 - side;
    const at = Date.now();

    if (move === 'pass') {
      if (!st.drawn) return { error: 'Draw a card first before passing.' };
      st.drawn = null;
      st.turn = opp;
      g.turn += 1;
      g.version += 1;
      g.log.push({ t: 'pass', side, at });
      emitPvpUpdate(g);
      if (g.players[st.turn]?.is_bot) {
        schedulePvpTimer(g.game_id, 950, () => runBotTurn(g));
      }
      return { ok: true };
    }

    if (move === 'draw') {
      if (st.drawn) return { error: 'Play or keep your drawn card.' };
      const [card] = unoDrawN(st, 1);
      if (!card) {
        st.turn = opp;
        g.turn += 1;
        g.version += 1;
        emitPvpUpdate(g);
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
          schedulePvpTimer(g.game_id, 750, () => {
            applyUnoMove(g, side, 'play', card.id, card.color === 'wild' ? unoMajorityColor(hand) : undefined);
          });
        }
        return { ok: true };
      }

      st.turn = opp;
      emitPvpUpdate(g);
      if (g.players[st.turn]?.is_bot) {
        schedulePvpTimer(g.game_id, 1050, () => runBotTurn(g));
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
      g.log.push({ t: 'play', side, card, color: nextColor, at });

      if (hand.length === 1) {
        g.log.push({ t: 'uno', side, at });
      }

      // Check immediate win (0 cards!)
      if (hand.length === 0) {
        finishPvpGame(g, side, 'empty_hand');
        return { ok: true };
      }

      // 1v1 special card rules
      let nextTurn = opp;
      if (card.value === 'skip' || card.value === 'reverse') {
        nextTurn = side; // 1v1: opponent skipped -> you go again!
      } else if (card.value === 'draw2' || card.value === 'wild4') {
        const pen = card.value === 'wild4' ? 4 : 2;
        const drawnPen = unoDrawN(st, pen);
        st.hands[opp].push(...drawnPen);
        g.log.push({ t: 'penalty', side: opp, count: drawnPen.length, at });
        nextTurn = side; // Opponent loses turn after drawing penalty!
      }

      st.turn = nextTurn;
      g.turn += 1;
      g.version += 1;
      emitPvpUpdate(g);

      if (g.players[st.turn]?.is_bot) {
        schedulePvpTimer(g.game_id, 1100, () => runBotTurn(g));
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
      const playable = hand.filter((c) => unoCardPlayable(c, g.state.top, g.state.color));
      if (playable.length === 0) {
        applyUnoMove(g, s, 'draw');
      } else {
        // Prefer colored action/number cards before spending wilds
        const nonWild = playable.filter((c) => c.color !== 'wild');
        const pick = nonWild.length ? nonWild[0] : playable[0];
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
    const all = Array.from(pvpGames.values())
      .filter((g) => g.kind === kind && g.status !== 'cancelled')
      .sort((a, b) => b.createdAt - a.createdAt);

    const summarize = (g) => ({
      game_id: g.game_id,
      kind: g.kind,
      status: g.status,
      bet: g.bet,
      payout: g.payout,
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

  // Create new PvP or Play-vs-Bot match
  app.post(
    '/api/dl-pvp/:kind/create',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      const vsBot = Boolean(req.body?.vsBot);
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
      const p1 = vsBot ? makeBotPlayer(1) : null;

      const g = {
        game_id: gameId,
        kind,
        status: 'waiting',
        version: 1,
        turn: 0,
        turn_sec: kind === 'pool' ? 35 : kind === 'uno' ? 20 : 10,
        bet: amount,
        payout: Math.floor(amount * 2 * PVP_RTP),
        creatorId: req.user.id,
        players: [p0, p1],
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

      if (vsBot) {
        startPvpMatch(g);
      } else {
        emitPvpUpdate(g);
      }

      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
    })
  );

  // Join an open PvP lobby
  app.post(
    '/api/dl-pvp/:kind/join',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting' || g.players[1]) return res.status(400).json({ error: 'Match is no longer open.' });
      if (g.players[0]?.id === req.user.id) return res.status(400).json({ error: 'You are already in this match.' });
      if (req.user.balance < g.bet) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= g.bet;
      g.players[1] = {
        side: 1,
        id: req.user.id,
        username: req.user.anon ? 'Anonymous' : req.user.username,
        is_bot: false,
        xp: req.user.xp || 0,
        level: xpToLevel(req.user.xp || 0),
        skin_key: null,
      };
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      startPvpMatch(g);
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id), balance: Math.floor(req.user.balance) });
    })
  );

  // Creator calls a bot on demand to fill waiting seat 1
  app.post(
    '/api/dl-pvp/:kind/bot',
    limitBet,
    requireAuth,
    lockedUserRoute((req, res) => {
      const kind = validateKind(req, res);
      if (!kind) return;
      const g = pvpGames.get(String(req.body?.game_id || ''));
      if (!g || g.kind !== kind) return res.status(404).json({ error: 'Match not found.' });
      if (g.status !== 'waiting' || g.players[1]) return res.status(400).json({ error: 'Match is already full.' });
      if (g.creatorId !== req.user.id) return res.status(403).json({ error: 'Only the match creator can call a bot.' });

      g.players[1] = makeBotPlayer(1);
      startPvpMatch(g);
      res.json({ ok: true, game: sanitizePvpGame(g, req.user.id) });
    })
  );

  // Creator cancels waiting match & refunds stake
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
      req.user.balance += g.bet;
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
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

      const side = g.players[0]?.id === req.user.id ? 0 : g.players[1]?.id === req.user.id ? 1 : -1;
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
