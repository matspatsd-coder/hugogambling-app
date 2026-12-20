import { CONFIG } from './config.js';
import { getDb, saveDb } from './db.js';
import {
  randomHex,
  sha256,
  computeTowersMultiplier,
  computeTowersDeck,
  computePlinkoPath,
  computeDuelRolls,
  CHICKEN_LANES,
  getChickenMultipliers,
  computeChickenLanes,
  computeUpgraderChance,
  computeUpgraderRoll,
  computeSliderMultiplier,
  computeSliderRoll,
  RPS_HANDS,
  computeRpsMultiplier,
  computeRpsHouseHand,
  KENO_TABLES,
  computeKenoDraw,
} from './fair.js';
import { lockedUserRoute, parseSafeIntBet } from './security.js';

const DUEL_BOT_NAMES = ['HugoBot', 'EmeraldBot', 'WardenBot', 'BlazeBot', 'CreeperBot', 'EndermanBot'];

export function registerExtraGameRoutes(app, deps) {
  const {
    requireAuth,
    requireFeature,
    betLimiter,
    orchestrator,
    broadcast,
    emitEvent,
    emitToUser,
    pubUserRef,
  } = deps;

  const limitBet = betLimiter || ((req, res, next) => next());

  const activeTowers = new Map();
  const activeChicken = new Map();
  const activeRps = new Map();

  /* ==================== 1. TOWERS (8 FLOORS, 3D FLIP, 90% RTP) ==================== */
  function publicTowers(g) {
    if (!g) return null;
    const cleared = g.revealed.length;
    const currentMulti = cleared > 0 ? computeTowersMultiplier(g.risk, cleared) : 1;
    const nextMulti = cleared < 8 ? computeTowersMultiplier(g.risk, cleared + 1) : currentMulti;
    return {
      id: g.id,
      amount: g.amount,
      risk: g.risk,
      state: g.state,
      won: Boolean(g.won),
      cleared,
      currentMulti,
      nextMulti,
      payout: g.state === 'completed' ? g.payout : Math.floor(g.amount * currentMulti),
      nextPayout: Math.floor(g.amount * nextMulti),
      revealed: g.revealed,
      deck: g.state === 'completed' ? g.deck : null,
      nonce: g.nonce,
    };
  }

  app.get('/api/towers/active', requireAuth, (req, res) => {
    const g = activeTowers.get(req.user.id);
    res.json({ game: publicTowers(g) });
  });

  app.post(
    '/api/towers/start',
    limitBet,
    requireAuth,
    requireFeature('towers'),
    lockedUserRoute((req, res) => {
      const existing = activeTowers.get(req.user.id);
      if (existing && existing.state === 'created') {
        return res.status(400).json({ error: 'Finish or cash out your active Towers game first.' });
      }
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const risk = ['easy', 'medium', 'hard'].includes(req.body?.risk) ? req.body.risk : 'easy';
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      req.user.nonce = (req.user.nonce || 0) + 1;
      const deck = computeTowersDeck(req.user.serverSeed, req.user.clientSeed, req.user.nonce, risk);

      const game = {
        id: `tw_${randomHex(5)}`,
        userId: req.user.id,
        amount,
        risk,
        state: 'created',
        won: false,
        payout: 0,
        deck,
        revealed: [],
        nonce: req.user.nonce,
      };
      activeTowers.set(req.user.id, game);
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      res.json({ ok: true, game: publicTowers(game), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/towers/reveal',
    limitBet,
    requireAuth,
    requireFeature('towers'),
    lockedUserRoute((req, res) => {
      const game = activeTowers.get(req.user.id);
      if (!game || game.state !== 'created') {
        return res.status(400).json({ error: 'No active Towers game.' });
      }
      const rowIdx = game.revealed.length;
      const rowData = game.deck[rowIdx];
      const tile = parseSafeIntBet(req.body?.tile, 0, Math.max(0, (rowData?.length || 1) - 1));
      if (!rowData || tile === null) {
        return res.status(400).json({ error: 'INVALID_TILE' });
      }

      const outcome = rowData[tile];
      game.revealed.push({ row: rowIdx, tile, rowData, outcome });

      if (outcome === 'lose') {
        game.state = 'completed';
        game.won = false;
        game.payout = 0;
        orchestrator.recordBet({
          game: 'towers',
          user: req.user,
          wager: game.amount,
          multiplier: 0,
          payout: 0,
          silentSound: true,
        });
        return res.json({ ok: true, outcome: 'lose', game: publicTowers(game), balance: Math.floor(req.user.balance) });
      }

      const cleared = game.revealed.length;
      const mult = computeTowersMultiplier(game.risk, cleared);
      if (cleared >= 8) {
        const payout = Math.floor(game.amount * mult);
        game.state = 'completed';
        game.won = true;
        game.payout = payout;
        req.user.balance += payout;
        orchestrator.recordBet({
          game: 'towers',
          user: req.user,
          wager: game.amount,
          multiplier: mult,
          payout,
          silentSound: true,
        });
        return res.json({
          ok: true,
          outcome: 'top',
          game: publicTowers(game),
          balance: Math.floor(req.user.balance),
        });
      }

      saveDb();
      res.json({ ok: true, outcome: 'coin', game: publicTowers(game), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/towers/cashout',
    limitBet,
    requireAuth,
    requireFeature('towers'),
    lockedUserRoute((req, res) => {
      const game = activeTowers.get(req.user.id);
      if (!game || game.state !== 'created') {
        return res.status(400).json({ error: 'No active Towers game.' });
      }
      if (game.revealed.length === 0) {
        return res.status(400).json({ error: 'Climb at least 1 floor before cashing out.' });
      }
      const mult = computeTowersMultiplier(game.risk, game.revealed.length);
      const payout = Math.floor(game.amount * mult);
      game.state = 'completed';
      game.won = true;
      game.payout = payout;
      req.user.balance += payout;
      orchestrator.recordBet({
        game: 'towers',
        user: req.user,
        wager: game.amount,
        multiplier: mult,
        payout,
        silentSound: true,
      });
      res.json({ ok: true, payout, multiplier: mult, game: publicTowers(game), balance: Math.floor(req.user.balance) });
    })
  );

  /* ==================== 2. PLINKO (8–16 ROWS, 95% RTP) ==================== */
  app.post(
    '/api/plinko/bet',
    limitBet,
    requireAuth,
    requireFeature('plinko'),
    lockedUserRoute((req, res) => {
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const rows = parseSafeIntBet(req.body?.rows ?? 16, 8, 16);
      const risk = ['low', 'medium', 'high'].includes(req.body?.risk) ? req.body.risk : 'medium';
      if (amount === null || rows === null) {
        return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      }
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      const balanceAfterBet = Math.floor(req.user.balance);
      req.user.nonce = (req.user.nonce || 0) + 1;

      const { path, bucket, multiplierX100, multiplier, hash } = computePlinkoPath(
        req.user.serverSeed,
        req.user.clientSeed,
        req.user.nonce,
        rows,
        risk
      );
      const payout = Math.floor((amount * multiplierX100) / 100);
      req.user.balance += payout;

      orchestrator.recordBet({
        game: 'plinko',
        user: req.user,
        wager: amount,
        multiplier,
        payout,
        silentBalance: true,
        silentSound: true,
      });

      res.json({
        ok: true,
        balanceAfterBet,
        balance: Math.floor(req.user.balance),
        game: {
          id: `pl_${randomHex(5)}`,
          amount,
          rows,
          risk,
          path,
          bucket,
          multiplierX100,
          multiplier,
          payout,
          nonce: req.user.nonce,
          hash,
        },
      });
    })
  );

  /* ==================== 3. DICE DUELS (PvP / MANUAL CALL BOT, EOS FAIR) ==================== */
  function publicDuel(d) {
    if (!d) return null;
    const revealRolls = d.state === 'rolling' || d.state === 'completed';
    const { serverSeed, ...rest } = d;
    return {
      ...rest,
      serverSeed: d.state === 'completed' ? serverSeed : null,
      rolls: revealRolls ? d.rolls : null,
      winnerIndex: d.state === 'completed' ? d.winnerIndex : null,
      now: Date.now(),
    };
  }

  function emitDuel(d) {
    const pub = publicDuel(d);
    broadcast({ type: 'duels:update', duel: pub });
    emitEvent('duels:game', { game: pub });
  }

  function startDuelSequence(duel) {
    const db = getDb();
    const now = Date.now();
    const publicSeed = randomHex(32);
    const eosBlockNum = Math.floor(420_000_000 + Math.random() * 9_000_000);
    const { rolls, winnerIndex } = computeDuelRolls(duel.id, duel.serverSeed, publicSeed, duel.playerCount);

    duel.publicSeed = publicSeed;
    duel.eosBlockNum = eosBlockNum;
    duel.rolls = rolls;
    duel.winnerIndex = winnerIndex;
    duel.state = 'countdown';
    duel.countdownEndsAt = now + 3500;
    duel.rollStepMs = 3000;
    saveDb();
    emitDuel(duel);

    setTimeout(() => {
      duel.state = 'rolling';
      duel.rollStartedAt = Date.now();
      saveDb();
      emitDuel(duel);

      const totalRollMs = duel.playerCount * duel.rollStepMs + 600;
      setTimeout(() => {
        duel.state = 'completed';
        duel.completedAt = Date.now();
        const winnerSeat = duel.seats[winnerIndex];
        const pot = Math.floor(duel.amount * duel.playerCount);
        const winnerPayout = Math.floor(pot * 0.9);
        duel.payout = winnerPayout;

        for (let i = 0; i < duel.seats.length; i++) {
          const s = duel.seats[i];
          if (!s || s.isBot) continue;
          const u = db.users.find((x) => x.id === s.id);
          if (!u) continue;
          const isWin = i === winnerIndex;
          if (isWin) {
            u.balance += winnerPayout;
            broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
          } else {
            emitToUser(u.id, 'sound', 'lose');
          }
          orchestrator.recordBet({
            game: 'duels',
            user: u,
            wager: duel.amount,
            multiplier: isWin ? Number((winnerPayout / Math.max(1, duel.amount)).toFixed(2)) : 0,
            payout: isWin ? winnerPayout : 0,
          });
        }
        duel.winnerName = winnerSeat?.username || 'Player';
        saveDb();
        emitDuel(duel);
      }, totalRollMs);
    }, 3500);
  }

  app.get('/api/duels', (req, res) => {
    const db = getDb();
    if (!Array.isArray(db.duels)) db.duels = [];
    res.json({ duels: db.duels.slice(0, 40).map(publicDuel), now: Date.now() });
  });

  app.get('/api/duels/:id', (req, res) => {
    const db = getDb();
    const d = (db.duels || []).find((x) => x.id === req.params.id);
    if (!d) return res.status(404).json({ error: 'Duel not found.' });
    res.json({ duel: publicDuel(d) });
  });

  app.post(
    '/api/duels/create',
    limitBet,
    requireAuth,
    requireFeature('duels'),
    lockedUserRoute((req, res) => {
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const playerCount = [2, 3, 4, 5].includes(Number(req.body?.playerCount))
        ? Number(req.body.playerCount)
        : 2;
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      const db = getDb();
      if (!Array.isArray(db.duels)) db.duels = [];
      req.user.balance -= amount;

      const serverSeed = randomHex(32);
      const duel = {
        id: `dl_${randomHex(5)}`,
        creatorId: req.user.id,
        amount,
        playerCount,
        pot: amount * playerCount,
        payout: Math.floor(amount * playerCount * 0.9),
        state: 'created',
        seats: [
          { ...pubUserRef(req.user), isBot: false },
          ...Array.from({ length: playerCount - 1 }, () => null),
        ],
        serverSeed,
        serverSeedHash: sha256(serverSeed),
        publicSeed: null,
        eosBlockNum: null,
        rolls: null,
        winnerIndex: null,
        countdownEndsAt: null,
        rollStartedAt: null,
        rollStepMs: 3000,
        createdAt: Date.now(),
      };
      db.duels.unshift(duel);
      if (db.duels.length > 40) db.duels.length = 40;
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      emitDuel(duel);
      res.json({ ok: true, duel: publicDuel(duel), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/duels/:id/join',
    limitBet,
    requireAuth,
    requireFeature('duels'),
    lockedUserRoute((req, res) => {
      const db = getDb();
      const duel = (db.duels || []).find((x) => x.id === req.params.id);
      if (!duel || duel.state !== 'created') return res.status(400).json({ error: 'Duel is no longer open.' });
      if (duel.seats.some((s) => s && s.id === req.user.id)) {
        return res.status(400).json({ error: 'You already joined this duel.' });
      }
      const openIdx = duel.seats.findIndex((s) => !s);
      if (openIdx === -1) return res.status(400).json({ error: 'Duel is full.' });
      if (req.user.balance < duel.amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= duel.amount;
      duel.seats[openIdx] = { ...pubUserRef(req.user), isBot: false };
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);

      if (duel.seats.every(Boolean)) {
        startDuelSequence(duel);
      } else {
        emitDuel(duel);
      }
      res.json({ ok: true, duel: publicDuel(duel), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/duels/:id/bot',
    limitBet,
    requireAuth,
    requireFeature('duels'),
    lockedUserRoute((req, res) => {
      const db = getDb();
      const duel = (db.duels || []).find((x) => x.id === req.params.id);
      if (!duel || duel.state !== 'created') return res.status(400).json({ error: 'Duel is no longer open.' });
      if (duel.creatorId !== req.user.id) {
        return res.status(403).json({ error: 'Only the duel creator can call bots.' });
      }
      const used = new Set(duel.seats.filter(Boolean).map((s) => s.username));
      const singleSlot = typeof req.body?.slot === 'number' ? req.body.slot : null;

      if (singleSlot !== null && singleSlot >= 0 && singleSlot < duel.seats.length && !duel.seats[singleSlot]) {
        const name = DUEL_BOT_NAMES.find((n) => !used.has(n)) || `HugoBot${singleSlot}`;
        duel.seats[singleSlot] = { id: `bot_${randomHex(4)}`, username: name, xp: 3_200_000, isBot: true };
      } else {
        for (let i = 0; i < duel.seats.length; i++) {
          if (!duel.seats[i]) {
            const name = DUEL_BOT_NAMES.find((n) => !used.has(n)) || `HugoBot${i}`;
            used.add(name);
            duel.seats[i] = { id: `bot_${randomHex(4)}`, username: name, xp: 3_200_000, isBot: true };
          }
        }
      }

      saveDb();
      if (duel.seats.every(Boolean)) {
        startDuelSequence(duel);
      } else {
        emitDuel(duel);
      }
      res.json({ ok: true, duel: publicDuel(duel) });
    })
  );

  /* ==================== 4. CHICKEN (HIGHWAY 2D CANVAS, 4 MODES, 95% RTP) ==================== */
  function publicChicken(g) {
    if (!g) return null;
    const table = getChickenMultipliers(g.risk);
    const totalLanes = CHICKEN_LANES[g.risk] || 19;
    const curMult = (table[g.step] || 100) / 100;
    const nextMult = (table[Math.min(totalLanes, g.step + 1)] || table[totalLanes]) / 100;
    return {
      id: g.id,
      amount: g.amount,
      risk: g.risk,
      totalLanes,
      step: g.step,
      state: g.state,
      won: Boolean(g.won),
      crashed: Boolean(g.crashed),
      currentMulti: curMult,
      nextMulti: nextMult,
      payout: g.state === 'completed' ? g.payout : Math.floor((g.amount * (table[g.step] || 100)) / 100),
      nextPayout: Math.floor((g.amount * (table[Math.min(totalLanes, g.step + 1)] || 100)) / 100),
      lanes: g.state === 'completed' ? g.lanes : null,
      nonce: g.nonce,
    };
  }

  app.get('/api/chicken/active', requireAuth, (req, res) => {
    res.json({ game: publicChicken(activeChicken.get(req.user.id)) });
  });

  app.post(
    '/api/chicken/start',
    limitBet,
    requireAuth,
    requireFeature('chicken'),
    lockedUserRoute((req, res) => {
      const existing = activeChicken.get(req.user.id);
      if (existing && existing.state === 'created') {
        return res.status(400).json({ error: 'Finish or cash out your active Chicken run first.' });
      }
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const risk = CHICKEN_LANES[req.body?.risk] ? req.body.risk : 'easy';
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      req.user.nonce = (req.user.nonce || 0) + 1;
      const lanes = computeChickenLanes(req.user.serverSeed, req.user.clientSeed, req.user.nonce, risk);

      const game = {
        id: `ck_${randomHex(5)}`,
        userId: req.user.id,
        amount,
        risk,
        step: 0,
        state: 'created',
        won: false,
        crashed: false,
        payout: 0,
        lanes,
        nonce: req.user.nonce,
      };
      activeChicken.set(req.user.id, game);
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      res.json({ ok: true, game: publicChicken(game), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/chicken/step',
    limitBet,
    requireAuth,
    requireFeature('chicken'),
    lockedUserRoute((req, res) => {
      const game = activeChicken.get(req.user.id);
      if (!game || game.state !== 'created') {
        return res.status(400).json({ error: 'No active Chicken run.' });
      }
      const totalLanes = CHICKEN_LANES[game.risk] || 19;
      const laneIdx = game.step;
      const hit = game.lanes[laneIdx] === 1;

      if (hit) {
        game.step += 1;
        game.state = 'completed';
        game.won = false;
        game.crashed = true;
        game.payout = 0;
        orchestrator.recordBet({
          game: 'chicken',
          user: req.user,
          wager: game.amount,
          multiplier: 0,
          payout: 0,
          silentSound: true,
        });
        return res.json({ ok: true, hit: true, game: publicChicken(game), balance: Math.floor(req.user.balance) });
      }

      game.step += 1;
      const table = getChickenMultipliers(game.risk);
      if (game.step >= totalLanes) {
        const multX100 = table[totalLanes];
        const payout = Math.floor((game.amount * multX100) / 100);
        game.state = 'completed';
        game.won = true;
        game.payout = payout;
        req.user.balance += payout;
        orchestrator.recordBet({
          game: 'chicken',
          user: req.user,
          wager: game.amount,
          multiplier: multX100 / 100,
          payout,
          silentSound: true,
        });
        return res.json({
          ok: true,
          hit: false,
          completed: true,
          game: publicChicken(game),
          balance: Math.floor(req.user.balance),
        });
      }

      saveDb();
      res.json({ ok: true, hit: false, completed: false, game: publicChicken(game), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/chicken/cashout',
    limitBet,
    requireAuth,
    requireFeature('chicken'),
    lockedUserRoute((req, res) => {
      const game = activeChicken.get(req.user.id);
      if (!game || game.state !== 'created') return res.status(400).json({ error: 'No active Chicken run.' });
      if (game.step < 1) return res.status(400).json({ error: 'Cross at least 1 lane before cashing out.' });
      const table = getChickenMultipliers(game.risk);
      const multX100 = table[game.step] || 100;
      const payout = Math.floor((game.amount * multX100) / 100);
      game.state = 'completed';
      game.won = true;
      game.payout = payout;
      req.user.balance += payout;
      orchestrator.recordBet({
        game: 'chicken',
        user: req.user,
        wager: game.amount,
        multiplier: multX100 / 100,
        payout,
        silentSound: true,
      });
      res.json({ ok: true, payout, multiplier: multX100 / 100, game: publicChicken(game), balance: Math.floor(req.user.balance) });
    })
  );

  /* ==================== 5. UPGRADER (1.10x–1000x, 90% RTP) ==================== */
  app.post(
    '/api/upgrader/bet',
    limitBet,
    requireAuth,
    requireFeature('upgrader'),
    lockedUserRoute((req, res) => {
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const rawMult = Number(req.body?.multiplier ?? 200);
      if (amount === null || !Number.isFinite(rawMult)) {
        return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      }
      const multX100 = Math.max(110, Math.min(100_000, Math.round(rawMult)));
      const mode = req.body?.mode === 'over' ? 'over' : 'under';
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      const balanceAfterBet = Math.floor(req.user.balance);
      req.user.nonce = (req.user.nonce || 0) + 1;

      const winChanceScaled = computeUpgraderChance(multX100);
      const { roll, hash } = computeUpgraderRoll(req.user.serverSeed, req.user.clientSeed, req.user.nonce);
      const won = mode === 'under' ? roll < winChanceScaled : roll >= 1_000_000 - winChanceScaled;
      const payout = won ? Math.floor((amount * multX100) / 100) : 0;
      if (payout > 0) req.user.balance += payout;

      orchestrator.recordBet({
        game: 'upgrader',
        user: req.user,
        wager: amount,
        multiplier: won ? multX100 / 100 : 0,
        payout,
        silentBalance: true,
        silentSound: true,
      });

      res.json({
        ok: true,
        balanceAfterBet,
        balance: Math.floor(req.user.balance),
        game: {
          id: `up_${randomHex(5)}`,
          amount,
          multiplier: multX100,
          mode,
          winChanceScaled,
          outcome: roll,
          won,
          payout,
          nonce: req.user.nonce,
          hash,
        },
      });
    })
  );

  /* ==================== 6. SLIDER (0.00–100.00 OVER/UNDER, 95% RTP) ==================== */
  app.post(
    '/api/slider/bet',
    limitBet,
    requireAuth,
    requireFeature('slider'),
    lockedUserRoute((req, res) => {
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const mode = req.body?.mode === 'under' ? 'under' : 'over';
      const rawTarget = Number(req.body?.target ?? 5050);
      if (amount === null || !Number.isFinite(rawTarget)) {
        return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      }
      const target =
        mode === 'under'
          ? Math.max(10, Math.min(8900, Math.floor(rawTarget)))
          : Math.max(1100, Math.min(9990, Math.floor(rawTarget)));
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      const balanceAfterBet = Math.floor(req.user.balance);
      req.user.nonce = (req.user.nonce || 0) + 1;

      const { chance, multX10000, multiplier } = computeSliderMultiplier(target, mode);
      const { roll, hash } = computeSliderRoll(req.user.serverSeed, req.user.clientSeed, req.user.nonce);
      const won = mode === 'over' ? roll > target : roll < target;
      const payout = won ? Math.floor((amount * multX10000) / 10000) : 0;
      if (payout > 0) req.user.balance += payout;

      orchestrator.recordBet({
        game: 'slider',
        user: req.user,
        wager: amount,
        multiplier: won ? Number(multiplier.toFixed(4)) : 0,
        payout,
        silentBalance: true,
        silentSound: true,
      });

      res.json({
        ok: true,
        balanceAfterBet,
        balance: Math.floor(req.user.balance),
        game: {
          id: `sl_${randomHex(5)}`,
          amount,
          target,
          mode,
          chance,
          multX10000,
          multiplier,
          outcome: roll,
          won,
          payout,
          nonce: req.user.nonce,
          hash,
        },
      });
    })
  );

  /* ==================== 7. ROCK PAPER SCISSORS (STREAK 0.95 * 2^N, 95% RTP) ==================== */
  function publicRps(g) {
    if (!g) return null;
    const currentMulti = computeRpsMultiplier(g.wins);
    const nextMulti = computeRpsMultiplier(g.wins + 1);
    return {
      id: g.id,
      amount: g.amount,
      state: g.state,
      wins: g.wins,
      step: g.step,
      currentMulti,
      nextMulti,
      payout: g.state === 'completed' ? g.payout : Math.floor(g.amount * currentMulti),
      nextPayout: Math.floor(g.amount * nextMulti),
      history: g.history,
      nonce: g.nonce,
    };
  }

  function judgeRps(pick, house) {
    if (pick === house) return 'tie';
    if (
      (pick === 'rock' && house === 'scissors') ||
      (pick === 'paper' && house === 'rock') ||
      (pick === 'scissors' && house === 'paper')
    ) {
      return 'win';
    }
    return 'lose';
  }

  app.get('/api/rps/active', requireAuth, (req, res) => {
    res.json({ game: publicRps(activeRps.get(req.user.id)) });
  });

  app.post(
    '/api/rps/start',
    limitBet,
    requireAuth,
    requireFeature('rps'),
    lockedUserRoute((req, res) => {
      const existing = activeRps.get(req.user.id);
      if (existing && existing.state === 'created') {
        return res.status(400).json({ error: 'Finish or cash out your active RPS streak first.' });
      }
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      req.user.nonce = (req.user.nonce || 0) + 1;
      const game = {
        id: `rps_${randomHex(5)}`,
        userId: req.user.id,
        amount,
        state: 'created',
        wins: 0,
        step: 0,
        payout: 0,
        history: [],
        nonce: req.user.nonce,
        serverSeedSnapshot: req.user.serverSeed,
        clientSeedSnapshot: req.user.clientSeed,
      };
      activeRps.set(req.user.id, game);
      saveDb();
      emitToUser(req.user.id, 'balance', 'set', Math.floor(req.user.balance), 0);
      res.json({ ok: true, game: publicRps(game), balance: Math.floor(req.user.balance) });
    })
  );

  app.post(
    '/api/rps/pick',
    limitBet,
    requireAuth,
    requireFeature('rps'),
    lockedUserRoute((req, res) => {
      const game = activeRps.get(req.user.id);
      if (!game || game.state !== 'created') return res.status(400).json({ error: 'No active RPS game.' });
      const pick = String(req.body?.pick || '').toLowerCase();
      if (!RPS_HANDS.includes(pick)) return res.status(400).json({ error: 'Invalid hand choice.' });

      const house = computeRpsHouseHand(game.serverSeedSnapshot, game.clientSeedSnapshot, game.nonce, game.step);
      const result = judgeRps(pick, house);
      game.step += 1;
      game.history.push({ pick, house, result });

      if (result === 'win') {
        game.wins += 1;
      } else if (result === 'lose') {
        game.state = 'completed';
        game.payout = 0;
        orchestrator.recordBet({
          game: 'rps',
          user: req.user,
          wager: game.amount,
          multiplier: 0,
          payout: 0,
          silentSound: true,
        });
      }
      saveDb();
      res.json({
        ok: true,
        throwResult: { pick, house, result },
        game: publicRps(game),
        balance: Math.floor(req.user.balance),
      });
    })
  );

  app.post(
    '/api/rps/cashout',
    limitBet,
    requireAuth,
    requireFeature('rps'),
    lockedUserRoute((req, res) => {
      const game = activeRps.get(req.user.id);
      if (!game || game.state !== 'created') return res.status(400).json({ error: 'No active RPS game.' });
      if (game.wins < 1) return res.status(400).json({ error: 'Win at least 1 round before cashing out.' });
      const mult = computeRpsMultiplier(game.wins);
      const payout = Math.floor(game.amount * mult);
      game.state = 'completed';
      game.payout = payout;
      req.user.balance += payout;
      orchestrator.recordBet({
        game: 'rps',
        user: req.user,
        wager: game.amount,
        multiplier: mult,
        payout,
        silentSound: true,
      });
      res.json({ ok: true, payout, multiplier: mult, game: publicRps(game), balance: Math.floor(req.user.balance) });
    })
  );

  /* ==================== 8. KENO (8x5 GRID 1–40, UP TO 50,000x) ==================== */
  app.post(
    '/api/keno/bet',
    limitBet,
    requireAuth,
    requireFeature('keno'),
    lockedUserRoute((req, res) => {
      const amount = parseSafeIntBet(req.body?.amount, CONFIG.GAME_CONFIG.MIN_BET);
      const risk = ['low', 'medium', 'high'].includes(req.body?.risk) ? req.body.risk : 'medium';
      const rawPicks = Array.isArray(req.body?.picks) ? req.body.picks : [];
      const picks = [
        ...new Set(
          rawPicks
            .map((n) => parseSafeIntBet(n, 1, 40))
            .filter((n) => n !== null)
        ),
      ].sort((a, b) => a - b);

      if (amount === null) return res.status(400).json({ error: 'INVALID_BET_AMOUNT' });
      if (picks.length < 1 || picks.length > 10) {
        return res.status(400).json({ error: 'Select between 1 and 10 numbers (1–40).' });
      }
      if (req.user.balance < amount) return res.status(400).json({ error: 'INSUFFICIENT_BALANCE' });

      req.user.balance -= amount;
      const balanceAfterBet = Math.floor(req.user.balance);
      req.user.nonce = (req.user.nonce || 0) + 1;

      const drawn = computeKenoDraw(req.user.serverSeed, req.user.clientSeed, req.user.nonce);
      const pickSet = new Set(picks);
      const hits = drawn.filter((n) => pickSet.has(n)).length;
      const tableRow = KENO_TABLES[risk][picks.length] || [];
      const multX100 = tableRow[hits] ?? 0;
      const multiplier = multX100 / 100;
      const payout = Math.floor((amount * multX100) / 100);
      if (payout > 0) req.user.balance += payout;

      orchestrator.recordBet({
        game: 'keno',
        user: req.user,
        wager: amount,
        multiplier,
        payout,
        silentBalance: true,
        silentSound: true,
      });

      res.json({
        ok: true,
        balanceAfterBet,
        balance: Math.floor(req.user.balance),
        game: {
          id: `kn_${randomHex(5)}`,
          amount,
          risk,
          picks,
          drawn,
          hits,
          multX100,
          multiplier,
          payout,
          nonce: req.user.nonce,
        },
      });
    })
  );

  return {
    hasOpenExtraGames: (userId) =>
      activeTowers.get(userId)?.state === 'created' ||
      activeChicken.get(userId)?.state === 'created' ||
      activeRps.get(userId)?.state === 'created',
  };
}
