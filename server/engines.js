import { CONFIG } from './config.js';
import {
  getDb,
  saveDb,
  loadCasesCatalog,
  xpToLevel,
  levelToXp,
  rolloverLeaderboardPeriodsIfNeeded,
  buildRakebackPayload,
} from './db.js';
import {
  DEFAULT_PUBLIC_CLIENT_SEED,
  randomHex,
  sha256,
  hmacSha256,
  createSeededRng,
  computeCrashPoint,
  computeRouletteNumber,
  rouletteColor,
  computeJackpotFloat,
  computeBattlePull,
} from './fair.js';

export const JACKPOT_COLORS = [
  '#FCA31E', '#C2FC1E', '#FC6E1E', '#1EFC92', '#EC1507',
  '#1EB9FC', '#0073FA', '#9E52FF', '#69EFAF', '#D96DFF',
  '#6B54F9', '#A072BC', '#EC519B', '#F8BA5F', '#C6DA8D',
  '#D75E1A', '#1CBD70', '#54DA25', '#1399D2', '#5272E2',
];

export class GameOrchestrator {
  constructor(broadcast, emitEvent, emitToUser) {
    this.broadcast = broadcast;
    this.emitEvent = emitEvent || (() => {});
    this.emitToUser = emitToUser || (() => {});
    this.cases = loadCasesCatalog();

    // Crash state
    this.crash = {
      roundId: 111,
      status: 'waiting', // waiting | flying | crashed
      waitEndsAt: Date.now() + CONFIG.GAME_CONFIG.CRASH_WAIT_MS,
      startedAt: 0,
      payout: 1.0,
      crashPoint: 2.0,
      serverSeed: randomHex(32),
      serverSeedHash: '',
      clientSeed: DEFAULT_PUBLIC_CLIENT_SEED,
      bets: [],
    };
    this.crash.serverSeedHash = sha256(this.crash.serverSeed);

    // Roulette state
    this.roulette = {
      roundId: 201,
      status: 'betting', // betting | rolling
      betEndsAt: Date.now() + CONFIG.GAME_CONFIG.ROULETTE_BET_MS,
      rollStartedAt: 0,
      result: null,
      color: null,
      serverSeed: randomHex(32),
      serverSeedHash: '',
      clientSeed: DEFAULT_PUBLIC_CLIENT_SEED,
      bets: [],
    };
    this.roulette.serverSeedHash = sha256(this.roulette.serverSeed);

    // Jackpot state
    this.jackpot = {
      roundId: 301,
      status: 'waiting', // waiting | counting | rolling | winners
      countEndsAt: 0,
      rollStartedAt: 0,
      serverSeed: randomHex(32),
      serverSeedHash: '',
      eosBlockHash: '',
      entries: [], // { id, userId, username, xp, amount, color }
      total: 0,
      winner: null,
      reel: [],
    };
    this.jackpot.serverSeedHash = sha256(this.jackpot.serverSeed);

    this.startLoops();
  }

  recordBet({ game, user, wager, multiplier, payout, silentBalance = false, silentSound = false }) {
    const isBotUser =
      !user ||
      user.isBot ||
      user.role === 'BOT' ||
      String(user.id || '').startsWith('bot_');
    if (isBotUser) return null;

    const cleanWager = Math.max(0, Math.floor(Number(wager) || 0));
    if (cleanWager <= 0) return null;

    const db = getDb();
    rolloverLeaderboardPeriodsIfNeeded(db);
    db.totalSiteWagered = Math.floor(db.totalSiteWagered || 0) + cleanWager;

    const prevLevel = xpToLevel(user.xp || 0);
    user.wagered = (user.wagered || 0) + cleanWager;
    user.dailyWagered = (user.dailyWagered || 0) + cleanWager;
    user.weeklyWagered = (user.weeklyWagered || 0) + cleanWager;
    user.monthlyWagered = (user.monthlyWagered || 0) + cleanWager;

    // 1:1 HugoGambling XP System: 1 Gem wagered = 1 XP (matches 100-level XP table: Lv2=1k ... Lv100=100M)
    user.xp = (user.xp || 0) + cleanWager;
    const newLevel = xpToLevel(user.xp);
    const currLevelXp = levelToXp(newLevel);
    const nextLevelXp = newLevel >= 100 ? levelToXp(100) : levelToXp(newLevel + 1);
    const levelProgress =
      newLevel >= 100
        ? 1
        : Math.max(0, Math.min(1, (user.xp - currLevelXp) / Math.max(1, nextLevelXp - currLevelXp)));

    if (!user.rakeback || typeof user.rakeback !== 'object') {
      user.rakeback = { instant: 0, daily: 0, weekly: 0, monthly: 0, lastDaily: 0, lastWeekly: 0, lastMonthly: 0 };
    }
    // VIP level boost (+0.5% rakeback multiplier per level above 1, up to +49.5% at Lv 100)
    const vipMult = 1 + (newLevel - 1) * 0.005;
    user.rakeback.instant += Math.floor(cleanWager * 0.004 * vipMult);
    user.rakeback.daily += Math.floor(cleanWager * 0.003 * vipMult);
    user.rakeback.weekly += Math.floor(cleanWager * 0.002 * vipMult);
    user.rakeback.monthly += Math.floor(cleanWager * 0.001 * vipMult);

    if (newLevel > prevLevel) {
      if (!Array.isArray(user.notifications)) user.notifications = [];
      user.notifications.unshift({
        id: `n_${randomHex(4)}`,
        type: 'level_up',
        title: `LEVEL ${newLevel} UNLOCKED!`,
        message: `You reached Level ${newLevel} (+${((newLevel - 1) * 0.5).toFixed(1)}% VIP Rakeback Boost)!`,
        createdAt: Date.now(),
      });
      if (user.notifications.length > 40) user.notifications.length = 40;
      this.emitToUser(user.id, 'level:up', {
        prevLevel,
        level: newLevel,
        xp: user.xp,
        vipBoostPct: Number(((newLevel - 1) * 0.5).toFixed(1)),
      });
    }

    if (user.referredBy) {
      const ref = db.users.find((u) => u.id === user.referredBy);
      if (ref && !ref.affiliateLocked) {
        const comm = Math.max(1, Math.floor(cleanWager * 0.04 * 0.05));
        ref.affiliateEarnings = (ref.affiliateEarnings || 0) + comm;
        ref.affiliateTotalEarnings = (ref.affiliateTotalEarnings || 0) + comm;
      }
    }

    db.rain.pool += Math.max(1, Math.floor(cleanWager * 0.002));
    const rakebackDetails = buildRakebackPayload(user);
    this.emitToUser(user.id, 'xp', user.xp);
    this.emitToUser(user.id, 'user:stats', {
      xp: user.xp,
      level: newLevel,
      currentLevelXp: currLevelXp,
      nextLevelXp,
      levelProgress,
      wagered: Math.floor(user.wagered),
      dailyWagered: Math.floor(user.dailyWagered),
      weeklyWagered: Math.floor(user.weeklyWagered),
      monthlyWagered: Math.floor(user.monthlyWagered),
      rakeback: user.rakeback,
      rakebackDetails,
      claimableRewards: rakebackDetails.claimableCount,
    });
    if (!silentBalance) {
      this.emitToUser(user.id, 'balance', 'set', Math.floor(user.balance), 0);
    }
    if (!silentSound && payout > cleanWager) {
      this.emitToUser(user.id, 'sound', 'win');
    }

    const publicBet = {
      id: `b_${randomHex(5)}`,
      game,
      userId: user.anon ? `anon_${sha256(user.id).slice(0, 10)}` : user.id,
      username: user.anon ? 'Anonymous' : user.username,
      anon: Boolean(user.anon),
      xp: user.xp,
      wager: cleanWager,
      multiplier: Number(Number(multiplier).toFixed(2)),
      payout: Math.floor(payout),
      createdAt: Date.now(),
    };
    const storedBet = { ...publicBet, ownerId: user.id };
    db.recentBets.unshift(storedBet);
    if (db.recentBets.length > 80) db.recentBets.length = 80;
    saveDb();

    this.broadcast({
      type: 'bet:new',
      bet: publicBet,
      totalSiteWagered: db.totalSiteWagered,
      rainPool: db.rain.pool,
    });
    this.emitEvent('bets', 'all', [publicBet]);
    this.emitEvent('totalWagered', db.totalSiteWagered);
    this.emitEvent('rain:pot', db.rain.pool);
    return publicBet;
  }

  startLoops() {
    this.scheduleNextCrash();
    this.scheduleNextRoulette();
    this.startRainTicker();
  }

  /* ===================== CRASH ENGINE ===================== */
  scheduleNextCrash() {
    this.crash.status = 'waiting';
    this.crash.payout = 1.0;
    this.crash.bets = [];
    this.crash.serverSeed = randomHex(32);
    this.crash.serverSeedHash = sha256(this.crash.serverSeed);
    this.crash.clientSeed = DEFAULT_PUBLIC_CLIENT_SEED;
    this.crash.crashPoint = computeCrashPoint(this.crash.serverSeed, this.crash.clientSeed);
    this.crash.waitEndsAt = Date.now() + CONFIG.GAME_CONFIG.CRASH_WAIT_MS;

    const state = this.getCrashPublicState();
    this.broadcast({ type: 'crash:state', data: state });
    this.emitEvent('crash:new', state);
    this.emitEvent('crash:bets', this.crash.bets);

    setTimeout(() => this.runCrashFlight(), CONFIG.GAME_CONFIG.CRASH_WAIT_MS);
  }

  runCrashFlight() {
    this.crash.status = 'flying';
    this.crash.startedAt = Date.now();
    this.crash.payout = 1.0;
    const startState = this.getCrashPublicState();
    this.broadcast({ type: 'crash:state', data: startState });
    this.emitEvent('crash:start', startState);

    const tick = setInterval(() => {
      const elapsed = Date.now() - this.crash.startedAt;
      const current = Number(Math.exp(6e-5 * elapsed).toFixed(2));
      this.crash.payout = current;

      const db = getDb();
      let betsChanged = false;
      for (const b of this.crash.bets) {
        if (
          !b.cashedOut &&
          b.autoCashout &&
          current >= b.autoCashout &&
          b.autoCashout <= this.crash.crashPoint &&
          this.crash.crashPoint > 1.0
        ) {
          b.cashedOut = true;
          b.cashoutAt = b.autoCashout;
          b.payout = Math.floor(b.amount * b.autoCashout);
          betsChanged = true;
          this.emitEvent('crash:cashout', {
            id: b.id,
            userId: b.userId,
            cashoutPoint: b.cashoutAt,
            winnings: b.payout,
          });
          const u = db.users.find((x) => x.id === b.userId);
          if (u) {
            u.balance += b.payout;
            this.recordBet({ game: 'crash', user: u, wager: b.amount, multiplier: b.autoCashout, payout: b.payout });
            this.broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
          }
        }
      }

      if (current >= this.crash.crashPoint) {
        clearInterval(tick);
        this.crash.status = 'crashed';
        this.crash.payout = this.crash.crashPoint;
        for (const b of this.crash.bets) {
          if (!b.cashedOut) {
            const u = db.users.find((x) => x.id === b.userId);
            if (u) {
              this.recordBet({ game: 'crash', user: u, wager: b.amount, multiplier: 0, payout: 0 });
              this.emitToUser(u.id, 'sound', 'lose');
            }
          }
        }
        db.crashHistory.unshift({ id: this.crash.roundId, multi: this.crash.crashPoint });
        if (db.crashHistory.length > 25) db.crashHistory.length = 25;
        saveDb();

        const endState = this.getCrashPublicState();
        this.broadcast({ type: 'crash:state', data: endState });
        this.emitEvent('crash:end', {
          roundId: this.crash.roundId,
          crashPoint: this.crash.crashPoint,
          serverSeed: this.crash.serverSeed,
        });
        this.crash.roundId++;
        setTimeout(() => this.scheduleNextCrash(), 3500);
        return;
      }

      this.broadcast({
        type: 'crash:tick',
        payout: this.crash.payout,
        elapsed,
        bets: betsChanged ? this.crash.bets : undefined,
      });
      this.emitEvent('crash:tick', this.crash.payout);
    }, 60);
  }

  getCrashPublicState() {
    const db = getDb();
    return {
      roundId: this.crash.roundId,
      status: this.crash.status,
      waitEndsAt: this.crash.waitEndsAt,
      startedAt: this.crash.startedAt,
      payout: this.crash.payout,
      serverSeedHash: this.crash.serverSeedHash,
      clientSeed: this.crash.clientSeed,
      serverSeed: this.crash.status === 'crashed' ? this.crash.serverSeed : null,
      bets: this.crash.bets,
      history: db.crashHistory,
      now: Date.now(),
    };
  }

  /* ===================== ROULETTE ENGINE ===================== */
  scheduleNextRoulette() {
    this.roulette.status = 'betting';
    this.roulette.result = null;
    this.roulette.color = null;
    this.roulette.bets = [];
    this.roulette.serverSeed = randomHex(32);
    this.roulette.serverSeedHash = sha256(this.roulette.serverSeed);
    this.roulette.clientSeed = DEFAULT_PUBLIC_CLIENT_SEED;
    this.roulette.betEndsAt = Date.now() + CONFIG.GAME_CONFIG.ROULETTE_BET_MS;

    const state = this.getRoulettePublicState();
    this.broadcast({ type: 'roulette:state', data: state });
    this.emitEvent('roulette:new', state);
    this.emitEvent('roulette:bets', this.roulette.bets);

    setTimeout(() => this.rollRoulette(), CONFIG.GAME_CONFIG.ROULETTE_BET_MS);
  }

  rollRoulette() {
    const num = computeRouletteNumber(this.roulette.serverSeed, this.roulette.clientSeed);
    const col = rouletteColor(num);
    this.roulette.status = 'rolling';
    this.roulette.result = num;
    this.roulette.color = col;
    this.roulette.rollStartedAt = Date.now();

    const state = this.getRoulettePublicState();
    this.broadcast({ type: 'roulette:state', data: state });
    this.emitEvent('roulette:roll', {
      roundId: this.roulette.roundId,
      result: num,
      color: col,
      serverSeed: this.roulette.serverSeed,
    });

    // Phase 1: settle payouts, update history & trigger win/lose sounds RIGHT as wheel stops
    setTimeout(() => {
      const db = getDb();
      this.roulette.status = 'winners';
      const mult = col === 'gold' ? 14 : 2;
      for (const b of this.roulette.bets) {
        const u = db.users.find((x) => x.id === b.userId);
        if (!u) continue;
        const won = b.color === col;
        const payout = won ? Math.floor(b.amount * mult) : 0;
        if (won) {
          u.balance += payout;
          this.broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
        } else {
          this.emitToUser(u.id, 'sound', 'lose');
        }
        this.recordBet({ game: 'roulette', user: u, wager: b.amount, multiplier: won ? mult : 0, payout });
      }
      db.rouletteHistory.unshift(num);
      if (db.rouletteHistory.length > 100) db.rouletteHistory.length = 100;
      saveDb();

      const winState = this.getRoulettePublicState();
      this.broadcast({ type: 'roulette:state', data: winState });

      // Phase 2: hold winner showcase for 2.2s, then start next round
      setTimeout(() => {
        this.roulette.roundId++;
        this.scheduleNextRoulette();
      }, 2200);
    }, CONFIG.GAME_CONFIG.ROULETTE_ROLL_MS);
  }

  getRoulettePublicState() {
    const db = getDb();
    return {
      roundId: this.roulette.roundId,
      status: this.roulette.status,
      betEndsAt: this.roulette.betEndsAt,
      rollStartedAt: this.roulette.rollStartedAt,
      rollTime: CONFIG.GAME_CONFIG.ROULETTE_ROLL_MS,
      betTime: CONFIG.GAME_CONFIG.ROULETTE_BET_MS,
      result: this.roulette.result,
      color: this.roulette.color,
      serverSeedHash: this.roulette.serverSeedHash,
      clientSeed: this.roulette.clientSeed,
      serverSeed: this.roulette.status !== 'betting' ? this.roulette.serverSeed : null,
      bets: this.roulette.bets,
      history: db.rouletteHistory,
      now: Date.now(),
    };
  }

  /* ===================== JACKPOT ENGINE ===================== */
  addJackpotEntry(entry) {
    if (this.jackpot.status === 'rolling' || this.jackpot.status === 'winners') {
      throw new Error('Wait for the current Jackpot spin to finish.');
    }
    const existing = this.jackpot.entries.find((e) => e.userId === entry.userId);
    if (existing) {
      existing.amount += entry.amount;
    } else {
      const color = JACKPOT_COLORS[this.jackpot.entries.length % JACKPOT_COLORS.length];
      this.jackpot.entries.push({ ...entry, color });
    }
    this.jackpot.total = this.jackpot.entries.reduce((s, e) => s + e.amount, 0);

    if (this.jackpot.entries.length >= 2 && this.jackpot.status === 'waiting') {
      this.jackpot.status = 'counting';
      this.jackpot.countEndsAt = Date.now() + CONFIG.GAME_CONFIG.JACKPOT_BET_MS;
      this.emitEvent('jackpot:countStart', { countEndsAt: this.jackpot.countEndsAt });
      setTimeout(() => this.rollJackpot(), CONFIG.GAME_CONFIG.JACKPOT_BET_MS);
    }

    const state = this.getJackpotPublicState();
    this.broadcast({ type: 'jackpot:state', data: state });
    this.emitEvent('jackpot:bets', state.entries);
  }

  rollJackpot() {
    if (this.jackpot.entries.length < 2) {
      this.jackpot.status = 'waiting';
      this.broadcast({ type: 'jackpot:state', data: this.getJackpotPublicState() });
      return;
    }

    const total = this.jackpot.total;
    const ticketScale = total > 50_000_000_000_000 ? 1 : 100;
    const totalTickets = Math.max(1, Math.floor(total * ticketScale)); // Exact HugoGambling: 100 tickets per 1 gem (scales safely for quadrillion+ pots)
    const eosBlockHash = randomHex(32);
    this.jackpot.eosBlockHash = eosBlockHash;
    const rollFloat = computeJackpotFloat(this.jackpot.serverSeed, eosBlockHash);
    const winningTicket = Math.floor(totalTickets * rollFloat);

    // Fix off-by-one: accTickets starts at -1 so entry 0 owns 0..amount*scale-1
    let accTickets = -1;
    let winner = this.jackpot.entries[0];
    for (const e of this.jackpot.entries) {
      accTickets += Math.floor(e.amount * ticketScale);
      if (winningTicket <= accTickets) {
        winner = e;
        break;
      }
    }

    // Seeded PRNG reel (70 tiles, winner at index 50 — exact HugoGambling jackpot-9bddc1b9.js)
    const rng = createSeededRng(`${this.jackpot.roundId}-${eosBlockHash}`);
    const reel = [];
    for (let i = 0; i < 70; i++) {
      let r = Math.floor(rng() * totalTickets);
      let picked = this.jackpot.entries[0];
      let k = -1;
      for (const e of this.jackpot.entries) {
        k += Math.floor(e.amount * ticketScale);
        if (r <= k) {
          picked = e;
          break;
        }
      }
      reel.push({
        userId: picked.userId,
        username: picked.username,
        xp: picked.xp || 0,
        color: picked.color,
        percent: picked.amount / total,
      });
    }
    reel[50] = {
      userId: winner.userId,
      username: winner.username,
      xp: winner.xp || 0,
      color: winner.color,
      percent: winner.amount / total,
      won: true,
    };

    this.jackpot.status = 'rolling';
    this.jackpot.rollStartedAt = Date.now();
    this.jackpot.winner = {
      ...winner,
      percent: winner.amount / total,
      payout: Math.floor(total * 0.96),
      totalPot: total,
      ticket: winningTicket,
      totalTickets,
      rollFloat,
    };
    this.jackpot.reel = reel;
    const state = this.getJackpotPublicState();
    this.broadcast({ type: 'jackpot:state', data: state });
    this.emitEvent('jackpot:roll', state);

    // Phase 1: settle payouts & win/lose SFX right as spinner stops at rollTime (5000ms)
    setTimeout(() => {
      const db = getDb();
      const payout = this.jackpot.winner.payout;
      for (const e of this.jackpot.entries) {
        const u = db.users.find((x) => x.id === e.userId);
        if (!u) continue;
        const isWin = e.userId === winner.userId;
        if (isWin) {
          u.balance += payout;
          this.broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
        } else {
          this.emitToUser(u.id, 'sound', 'lose');
        }
        this.recordBet({
          game: 'jackpot',
          user: u,
          wager: e.amount,
          multiplier: isWin ? Number((payout / e.amount).toFixed(2)) : 0,
          payout: isWin ? payout : 0,
        });
      }
    }, CONFIG.GAME_CONFIG.JACKPOT_ROLL_MS);

    // Phase 2: hold spotlight for 2000ms (total 7000ms — exact jackpot.js:35,262), then show Winner Banner
    setTimeout(() => {
      this.jackpot.status = 'winners';
      this.broadcast({ type: 'jackpot:state', data: this.getJackpotPublicState() });

      setTimeout(() => {
        this.jackpot.roundId++;
        this.jackpot.status = 'waiting';
        this.jackpot.rollStartedAt = 0;
        this.jackpot.entries = [];
        this.jackpot.total = 0;
        this.jackpot.winner = null;
        this.jackpot.reel = [];
        this.jackpot.eosBlockHash = '';
        this.jackpot.serverSeed = randomHex(32);
        this.jackpot.serverSeedHash = sha256(this.jackpot.serverSeed);
        const resetState = this.getJackpotPublicState();
        this.broadcast({ type: 'jackpot:state', data: resetState });
        this.emitEvent('jackpot:new', resetState);
      }, 4500);
    }, CONFIG.GAME_CONFIG.JACKPOT_ROLL_MS + 2000);
  }

  getJackpotPublicState() {
    return {
      roundId: this.jackpot.roundId,
      status: this.jackpot.status,
      countEndsAt: this.jackpot.countEndsAt,
      rollStartedAt: this.jackpot.rollStartedAt,
      betTime: CONFIG.GAME_CONFIG.JACKPOT_BET_MS,
      rollTime: CONFIG.GAME_CONFIG.JACKPOT_ROLL_MS,
      serverSeedHash: this.jackpot.serverSeedHash,
      eosBlockHash: this.jackpot.eosBlockHash || null,
      // Reveal serverSeed once rolling begins so clients compute deterministic jitter matching original jackpot.js
      serverSeed: this.jackpot.status === 'rolling' || this.jackpot.status === 'winners' ? this.jackpot.serverSeed : null,
      entries: this.jackpot.entries.map((e) => ({
        ...e,
        percent: this.jackpot.total > 0 ? e.amount / this.jackpot.total : 0,
      })),
      total: this.jackpot.total,
      winner: this.jackpot.winner,
      reel: this.jackpot.reel,
      now: Date.now(),
    };
  }

  /* ===================== CASE BATTLES ENGINE ===================== */
  toBattleCard(battle) {
    const resolvedCases = (battle.cases || []).map((slug) => {
      const c = this.cases.find((x) => x.slug === slug);
      return c ? { slug: c.slug, name: c.name, img: c.img, price: c.price } : { slug, name: slug, img: '/assets/icons/cases.svg', price: 0 };
    });
    return {
      id: battle.id,
      mode: battle.mode,
      gamemode: battle.gamemode || (battle.crazy ? 'crazy' : 'standard'),
      teams: battle.teams,
      playersPerTeam: battle.playersPerTeam,
      crazy: Boolean(battle.crazy),
      funding: battle.funding || 0,
      minLevel: battle.minLevel || 0,
      isPrivate: Boolean(battle.isPrivate),
      status: battle.status,
      currentRound: battle.currentRound || 0,
      totalRounds: battle.cases?.length || 0,
      totalCost: battle.totalCost,
      joinCost: battle.joinCost ?? battle.totalCost,
      seats: battle.seats.map((s) => ({
        slot: s.slot,
        team: s.team,
        username: s.user?.username || null,
        total: s.total || 0,
      })),
      winnerTeam: battle.winnerTeam,
      casesPreview: resolvedCases.slice(0, 4),
    };
  }

  getPublicBattle(battle) {
    if (!battle) return null;
    const isEnded = battle.status === 'ended';
    const curRound = Number(battle.currentRound || 0);
    const visibleRounds = isEnded
      ? battle.rounds || []
      : (battle.rounds || []).filter((r) => r.round <= curRound);

    const { serverSeed, privKey, ...rest } = battle;
    return {
      ...rest,
      serverSeed: isEnded ? serverSeed || null : null,
      rounds: visibleRounds,
      now: Date.now(),
    };
  }

  emitBattleUpdate(battle, extraEvent = null) {
    const pub = this.getPublicBattle(battle);
    const isHiddenPrivate = Boolean(battle.isPrivate && battle.status === 'waiting');
    // Do not leak waiting private battles into public lobby list broadcasts
    this.broadcast({ type: 'battle:update', battle: pub, lobbyHidden: isHiddenPrivate });
    if (!isHiddenPrivate) {
      const card = this.toBattleCard(battle);
      this.emitEvent('battlecard:update', card);
    }
    if (extraEvent) this.emitEvent(extraEvent, pub);
  }

  runBattle(battle) {
    const db = getDb();
    battle.status = 'live';
    const serverSeed = randomHex(32);
    const eosBlockHash = randomHex(32);
    battle.serverSeed = serverSeed;
    battle.eosBlockHash = eosBlockHash;
    battle.eosBlockNum = Math.floor(420_000_000 + Math.random() * 9_000_000);
    battle.serverSeedHash = sha256(serverSeed);
    battle.rounds = [];
    battle.currentRound = 0;

    const slots = battle.seats.length;
    for (let rIdx = 0; rIdx < battle.cases.length; rIdx++) {
      const slug = battle.cases[rIdx];
      const caseDef = this.cases.find((c) => c.slug === slug) || this.cases[0];
      const pulls = battle.seats.map((seat, seatIndex) => {
        const { item, roll, nonce } = computeBattlePull(
          serverSeed,
          eosBlockHash,
          rIdx,
          slots,
          seatIndex,
          caseDef.items
        );
        return { slot: seat.slot, team: seat.team, item, roll, nonce };
      });
      battle.rounds.push({
        round: rIdx + 1,
        caseSlug: caseDef.slug,
        caseName: caseDef.name,
        caseImg: caseDef.img,
        casePrice: caseDef.price,
        pulls,
      });
    }

    this.emitBattleUpdate(battle, 'battle:start');
    this.emitEvent('battles:start', { battleId: battle.id });

    // Brief 1200ms EOS block commitment display before Round 1 starts (matches original battle_room.js EOS state)
    let cumulativeDelay = 1200;
    battle.rounds.forEach((rd, idx) => {
      const roundStartDelay = cumulativeDelay;
      const hasSuperPull = rd.pulls.some((p) => Boolean(p.item?.super));
      const spinFinishMs = hasSuperPull ? 5000 + 2600 + 5000 : 5000;
      const roundTotalMs = spinFinishMs + 1800;
      cumulativeDelay += roundTotalMs;

      // 1. Start spinning round `idx + 1` (do NOT push items to inventory yet — no spoilers!)
      setTimeout(() => {
        battle.currentRound = idx + 1;
        battle.roundStartedAt = Date.now();
        battle.roundHasSuper = hasSuperPull;
        this.emitBattleUpdate(battle, 'battle:round');
      }, roundStartDelay);

      // 2. Reveal pulled items & update player totals right as the reel (or Super-R respin) lands!
      setTimeout(() => {
        for (const p of rd.pulls) {
          const seat = battle.seats.find((s) => s.slot === p.slot);
          if (seat) {
            seat.items.push(p.item);
            seat.total += p.item.price;
          }
        }
        this.emitBattleUpdate(battle);
      }, roundStartDelay + spinFinishMs);

      // 3. Settle battle after final round finishes
      if (idx === battle.rounds.length - 1) {
        setTimeout(() => {
          const grandTotal = battle.seats.reduce((sum, s) => sum + s.total, 0);
          const isGroup = battle.gamemode === 'group';

          if (isGroup) {
            battle.winnerTeam = 0;
            battle.status = 'ended';
            const baseShare = Math.floor(grandTotal / Math.max(1, battle.seats.length));
            for (const s of battle.seats) {
              const playerShare = s.share ?? 1;
              const payout = Math.floor(baseShare * playerShare);
              s.wonAmount = payout;
              if (!s.user || s.user.isBot) continue;
              const u = db.users.find((x) => x.id === s.user.id);
              if (!u) continue;
              const actualWager = s.paidCost ?? battle.totalCost;
              u.balance += payout;
              this.broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
              this.recordBet({
                game: 'battles',
                user: u,
                wager: actualWager,
                multiplier: Number((payout / Math.max(1, actualWager)).toFixed(2)),
                payout,
              });
            }
          } else {
            const teamTotals = new Map();
            for (const s of battle.seats) {
              teamTotals.set(s.team, (teamTotals.get(s.team) || 0) + s.total);
            }
            const entries = [...teamTotals.entries()];
            entries.sort((a, b) => (battle.crazy ? a[1] - b[1] : b[1] - a[1]));
            const bestScore = entries[0][1];
            const tiedTeams = entries.filter((e) => e[1] === bestScore).map((e) => e[0]);
            let winTeam = tiedTeams[0];
            if (tiedTeams.length > 1) {
              // Provably-fair deterministic tiebreaker (no seat-0 bias!)
              const tieHash = hmacSha256(serverSeed, `${eosBlockHash}:tie`);
              const tiePick = parseInt(tieHash.slice(0, 8), 16) % tiedTeams.length;
              winTeam = tiedTeams[tiePick];
            }
            battle.winnerTeam = winTeam;
            battle.status = 'ended';

            const winners = battle.seats.filter((s) => s.team === winTeam);
            const share = Math.floor(grandTotal / Math.max(1, winners.length));

            for (const s of battle.seats) {
              const isWin = s.team === winTeam;
              const playerShare = s.share ?? 1;
              const payout = isWin ? Math.floor(share * playerShare) : 0;
              s.wonAmount = payout;
              if (!s.user || s.user.isBot) continue;
              const u = db.users.find((x) => x.id === s.user.id);
              if (!u) continue;
              const actualWager = s.paidCost ?? battle.totalCost;
              if (isWin && payout > 0) {
                u.balance += payout;
                this.broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
              } else {
                this.emitToUser(u.id, 'sound', 'lose');
              }
              this.recordBet({
                game: 'battles',
                user: u,
                wager: actualWager,
                multiplier: isWin ? Number((payout / Math.max(1, actualWager)).toFixed(2)) : 0,
                payout,
              });
            }
          }
          saveDb();
          this.emitBattleUpdate(battle, 'battle:ended');
          this.emitEvent('battles:ended', { battleId: battle.id, winnerTeam: battle.winnerTeam });
        }, roundStartDelay + roundTotalMs);
      }
    });
  }

  /* ===================== RAIN ENGINE ===================== */
  startRainTicker() {
    setInterval(() => {
      const db = getDb();
      const now = Date.now();
      if (!db.rain.activeClaim && now >= db.rain.endsAt) {
        this.triggerRainNow('HugoGambling');
      } else if (db.rain.activeClaim && now >= db.rain.activeClaim.expiresAt) {
        this.finishRainClaim();
      }
    }, 1000);
  }

  triggerRainNow(host = 'HugoGambling', extraAmount = 0) {
    const db = getDb();
    db.rain.pool += extraAmount;
    const pot = Math.max(CONFIG.GAME_CONFIG.RAIN_BASE_POOL, Math.floor(db.rain.pool));
    db.rain.activeClaim = {
      id: `rain_${randomHex(4)}`,
      host,
      amount: pot,
      expiresAt: Date.now() + 90_000,
    };
    db.rain.claimers = [];
    saveDb();
    this.broadcast({ type: 'rain:update', rain: db.rain });
    this.emitEvent('rain:active', db.rain.activeClaim);
    this.emitEvent('rain', db.rain);
  }

  finishRainClaim() {
    const db = getDb();
    const active = db.rain.activeClaim;
    if (!active) return;
    const claimers = db.rain.claimers || [];
    if (claimers.length > 0) {
      const each = Math.floor(active.amount / claimers.length);
      for (const uid of claimers) {
        const u = db.users.find((x) => x.id === uid);
        if (u) {
          u.balance += each;
          this.broadcast({ type: 'user:balance', userId: u.id, balance: u.balance });
          this.emitToUser(u.id, 'balance', 'set', Math.floor(u.balance), 0);
          this.emitToUser(u.id, 'sound', 'deposit');
        }
      }
    }
    const endMsg = {
      id: `cm_${randomHex(4)}`,
      type: 'rainend',
      claimers: claimers.length,
      amount: active.amount,
      createdAt: Date.now(),
    };
    for (const room of Object.keys(db.chatMessages)) {
      db.chatMessages[room].push(endMsg);
      if (db.chatMessages[room].length > 80) db.chatMessages[room].shift();
    }
    db.rain.history.unshift({
      id: active.id,
      amount: active.amount,
      claimers: claimers.length,
      host: active.host,
      endedAt: Date.now(),
    });
    db.rain.pool = CONFIG.GAME_CONFIG.RAIN_BASE_POOL;
    db.rain.endsAt = Date.now() + CONFIG.GAME_CONFIG.RAIN_INTERVAL_MS;
    db.rain.activeClaim = null;
    db.rain.claimers = [];
    saveDb();
    this.broadcast({ type: 'rain:update', rain: db.rain });
    this.broadcast({ type: 'chat:message', room: 'all', message: endMsg });
    this.emitEvent('rain:end', db.rain);
    this.emitEvent('chat:pushMessage', endMsg);
  }
}
