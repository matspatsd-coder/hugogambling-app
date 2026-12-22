import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './config.js';
import { randomHex, sha256 } from './fair.js';
import {
  loadEncryptedState,
  loadEncryptedStateSync,
  scheduleEncryptedSave,
  flushEncryptedSave,
  flushEncryptedSaveSync,
} from './storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CASES_SEED_PATH = path.join(__dirname, 'seed', 'cases_detailed.json');

const TRENDING_SEED_COUNTS = {
  'farm-case': 412,
  'redstone-case': 358,
  'bee-case': 294,
  'emerald-case': 265,
  'amethyst-case': 231,
  'obsidian-case': 198,
  'totem-case': 174,
  'netherite-case': 152,
  'shulker-case': 139,
  'beacon-case': 118,
  'elytra-case': 104,
  'dragon-case': 91,
};

const MC_NAME_PREFIXES = [
  'Pixel', 'Ender', 'Nether', 'Diamond', 'Emerald', 'Obsidian', 'Redstone', 'Blaze',
  'Warden', 'Creeper', 'Shulker', 'Beacon', 'Quartz', 'Prism', 'Copper', 'Amethyst',
  'Frost', 'Shadow', 'Golden', 'Cobalt', 'Mystic', 'Vortex', 'Phantom', 'Titan',
];

const MC_NAME_SUFFIXES = [
  'Wolf', 'Fox', 'Knight', 'Miner', 'Crafter', 'Blade', 'Slayer', 'Hunter',
  'Dragon', 'Golem', 'Wizard', 'Scout', 'Rider', 'Forge', 'Spark', 'Guard',
  'Chief', 'Ninja', 'Striker', 'Master', 'Pilot', 'Ranger', 'Hawk', 'Bear',
];

export function generateMinecraftGuestName(existingUsers = []) {
  const taken = new Set((existingUsers || []).map((u) => String(u.username || '').toLowerCase()));
  for (let attempt = 0; attempt < 60; attempt++) {
    const pre = MC_NAME_PREFIXES[Math.floor(Math.random() * MC_NAME_PREFIXES.length)];
    const suf = MC_NAME_SUFFIXES[Math.floor(Math.random() * MC_NAME_SUFFIXES.length)];
    const num = Math.floor(10 + Math.random() * 989);
    const candidate = `${pre}${suf}${num}`.slice(0, 16);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `Player_${randomHex(4).toUpperCase()}`.slice(0, 16);
}

export function loadCasesCatalog() {
  try {
    const raw = JSON.parse(fs.readFileSync(CASES_SEED_PATH, 'utf8'));
    return raw
      .map((c, idx) => ({
        ...c,
        opened7d:
          typeof c.opened7d === 'number'
            ? c.opened7d
            : (TRENDING_SEED_COUNTS[c.slug] ?? (c.featured ? 45 + (idx % 9) * 7 : 0)),
        img: c.img.startsWith('/assets/') ? c.img : `/assets/cases-media${c.img}`,
        items: (c.items || []).map((it) => ({
          ...it,
          super: Boolean(it.super),
          img: it.img.startsWith('/assets/') ? it.img : `/assets/cases-media${it.img}`,
        })),
      }))
      .sort((a, b) => b.price - a.price);
  } catch {
    return [];
  }
}

// Exact 100-level XP table from HugoGambling index_core_app.js:2164-2201
export const LEVEL_XP_TABLE = {
  1: 0, 2: 1000, 3: 5657, 4: 15589, 5: 32000, 6: 55902, 7: 88182, 8: 129642, 9: 181020, 10: 243000,
  11: 316228, 12: 401312, 13: 498831, 14: 609339, 15: 733365, 16: 871422, 17: 1024000, 18: 1191578, 19: 1374616, 20: 1573563,
  21: 1788855, 22: 2020916, 23: 2270162, 24: 2536995, 25: 2821813, 26: 3125000, 27: 3446938, 28: 3787996, 29: 4148539, 30: 4528924,
  31: 4929504, 32: 5350622, 33: 5792619, 34: 6255829, 35: 6740581, 36: 7247198, 37: 7776000, 38: 8327302, 39: 8901414, 40: 9498642,
  41: 10119289, 42: 10763652, 43: 11432027, 44: 12124704, 45: 12841972, 46: 13584113, 47: 14351411, 48: 15144142, 49: 15962581, 50: 16807000,
  51: 17677670, 52: 18574856, 53: 19498822, 54: 20449829, 55: 21428137, 56: 22434001, 57: 23467676, 58: 24529413, 59: 25619461, 60: 26738069,
  61: 27885481, 62: 29061940, 63: 30267687, 64: 31502961, 65: 32768000, 66: 34063039, 67: 35388312, 68: 36744049, 69: 38130481, 70: 39547837,
  71: 40996342, 72: 42476222, 73: 43987699, 74: 45530996, 75: 47106334, 76: 48713929, 77: 50354001, 78: 52026764, 79: 53732434, 80: 55471222,
  81: 57243341, 82: 59049000, 83: 60888410, 84: 62761777, 85: 64669309, 86: 66611209, 87: 68587683, 88: 70598933, 89: 72645160, 90: 74726565,
  91: 76843348, 92: 78995706, 93: 81183837, 94: 83407936, 95: 85668199, 96: 87964819, 97: 90297990, 98: 92667904, 99: 95074750, 100: 100000000,
};

const LEVEL_ENTRIES_DESC = Object.entries(LEVEL_XP_TABLE)
  .map(([lv, req]) => [Number(lv), req])
  .sort((a, b) => b[1] - a[1]);

export function xpToLevel(xp = 0) {
  const safeXp = Math.max(0, Number(xp || 0));
  if (safeXp >= 100_000_000) return 100;
  for (const [lv, req] of LEVEL_ENTRIES_DESC) {
    if (safeXp >= req) return lv;
  }
  return 1;
}

export function levelToXp(level) {
  const clamped = Math.max(1, Math.min(100, Math.floor(Number(level || 1))));
  return LEVEL_XP_TABLE[clamped] ?? 0;
}

export const RAKEBACK_MIN_CLAIM = 100;
export const RAKEBACK_COOLDOWNS = {
  instant: 0,
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

export function computeNextLeaderboardPeriods(now = Date.now()) {
  const d = new Date(now);
  const dailyResetAt = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  const dayOfWeek = d.getUTCDay();
  const daysUntilMonday = (8 - dayOfWeek) % 7 || 7;
  const weeklyResetAt = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + daysUntilMonday, 0, 0, 0, 0);
  const monthlyResetAt = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0);
  return { dailyResetAt, weeklyResetAt, monthlyResetAt };
}

export function rolloverLeaderboardPeriodsIfNeeded(d, now = Date.now()) {
  if (!d) return false;
  let changed = false;
  if (!d.leaderboardPeriods || typeof d.leaderboardPeriods !== 'object') {
    d.leaderboardPeriods = computeNextLeaderboardPeriods(now);
    changed = true;
  }
  const nextPeriods = computeNextLeaderboardPeriods(now);
  if (!d.leaderboardPeriods.dailyResetAt || now >= d.leaderboardPeriods.dailyResetAt) {
    for (const u of d.users || []) u.dailyWagered = 0;
    d.leaderboardPeriods.dailyResetAt = nextPeriods.dailyResetAt;
    changed = true;
  }
  if (!d.leaderboardPeriods.weeklyResetAt || now >= d.leaderboardPeriods.weeklyResetAt) {
    for (const u of d.users || []) u.weeklyWagered = 0;
    d.leaderboardPeriods.weeklyResetAt = nextPeriods.weeklyResetAt;
    changed = true;
  }
  if (!d.leaderboardPeriods.monthlyResetAt || now >= d.leaderboardPeriods.monthlyResetAt) {
    for (const u of d.users || []) u.monthlyWagered = 0;
    d.leaderboardPeriods.monthlyResetAt = nextPeriods.monthlyResetAt;
    changed = true;
  }
  if (changed) saveDb();
  return changed;
}

export function buildRakebackPayload(u, now = Date.now()) {
  const rb = u?.rakeback || {
    instant: 0,
    daily: 0,
    weekly: 0,
    monthly: 0,
    lastDaily: 0,
    lastWeekly: 0,
    lastMonthly: 0,
  };
  const vipLevel = xpToLevel(u?.xp || 0);
  const vipBoostPct = Number(((vipLevel - 1) * 0.5).toFixed(1));

  const makeTier = (tier, lastKey) => {
    const unclaimedRakeback = Math.max(0, Math.floor(Number(rb[tier] || 0)));
    const cooldown = RAKEBACK_COOLDOWNS[tier];
    const lastClaimedAt = lastKey ? Math.max(0, Number(rb[lastKey] || 0)) : 0;
    const canClaimAt = lastKey && lastClaimedAt > 0 ? lastClaimedAt + cooldown : 0;
    const cooldownReady = !canClaimAt || now >= canClaimAt;
    const canClaim = unclaimedRakeback >= RAKEBACK_MIN_CLAIM && cooldownReady;
    return {
      unclaimedRakeback,
      canClaim,
      canClaimAt: cooldownReady ? 0 : canClaimAt,
      cooldown,
      lastClaimedAt,
      min: RAKEBACK_MIN_CLAIM,
    };
  };

  const instant = makeTier('instant', null);
  const daily = makeTier('daily', 'lastDaily');
  const weekly = makeTier('weekly', 'lastWeekly');
  const monthly = makeTier('monthly', 'lastMonthly');
  const claimableCount = [instant, daily, weekly, monthly].filter((t) => t.canClaim).length;

  return {
    serverTime: now,
    minClaim: RAKEBACK_MIN_CLAIM,
    vipLevel,
    vipBoostPct,
    claimableCount,
    instant,
    daily,
    weekly,
    monthly,
  };
}

export function countClaimableRewards(u, now = Date.now()) {
  return buildRakebackPayload(u, now).claimableCount;
}

export function defaultFeatures() {
  // 100% Minecraft Economy — HugoSMP ONLY (NO crypto, NO DonutSMP, NO slots, NO sports)
  return {
    crash: true,
    roulette: true,
    cases: true,
    battles: true,
    coinflip: true,
    jackpot: true,
    mines: true,
    blackjack: true,
    towers: true,
    plinko: true,
    duels: true,
    chicken: true,
    upgrader: true,
    slider: true,
    rps: true,
    keno: true,
    moles: true,
    slide: true,
    pool: true,
    russianRoulette: true,
    uno: true,
    deposits: !CONFIG.TEST_PHASE,
    withdraws: !CONFIG.TEST_PHASE,
    hugosmpDeposits: !CONFIG.TEST_PHASE,
    hugosmpWithdrawals: !CONFIG.TEST_PHASE,
    giftCards: !CONFIG.TEST_PHASE,
    promocodes: !CONFIG.TEST_PHASE,
    tips: !CONFIG.TEST_PHASE,
    chat: true,
    affiliates: !CONFIG.TEST_PHASE,
    leaderboard: true,
    rain: true,
    rakeback: true,
    testModeExcludeLeaderboard: CONFIG.TEST_MODE_EXCLUDE_LEADERBOARD,
  };
}

export function defaultHugobot() {
  const now = Date.now();
  return {
    settings: {
      maxPerPay: { hugosmp: 5_000_000 },
      keepOneAwake: true,
      topUpNames: ['hugoowner', 'hugobankvault'],
    },
    bots: [
      {
        id: 'bot_hugo_1',
        server: 'hugosmp',
        email: 'hugobank1@hugosmp.net',
        username: 'HugoBank',
        status: 'online',
        balance: 185_400_000,
        lastBalance: 185_400_000,
        balanceLive: true,
        reserved: 500_000,
        backup: false,
        paused: false,
        dead: false,
        proxyId: 'px_1',
        startedAt: now - 3600_000 * 5,
        lastSeenAt: now,
        sleep: { enabled: false, start: '04:00', minutes: 240, jitter: 30 },
        logs: [
          `[${new Date(now - 1800_000).toLocaleTimeString()}] [HugoBank] Connected to play.hugosmp.net`,
          `[${new Date(now - 1200_000).toLocaleTimeString()}] [HugoBank] Verified /settings Confirm /pay = OFF`,
        ],
      },
    ],
    proxies: [
      {
        id: 'px_1',
        host: '10.0.14.21',
        port: 1080,
        username: 'hugo_eu1',
        enabled: true,
        bans: [],
        lastError: null,
        restingUntil: null,
      },
    ],
    manualPays: [],
    unclaimed: [],
  };
}

export function createUserRecord({
  id,
  username,
  role = 'USER',
  isGuest = false,
  balance = CONFIG.GUEST_START_BALANCE,
  xp = 0,
  wagered = 0,
  deposited = 0,
  withdrawn = 0,
  referralCode = null,
  referredBy = null,
  devIdHashes = [],
  hwIpHashes = [],
  fpHashes = [],
}) {
  const serverSeed = randomHex(32);
  const now = Date.now();
  return {
    id: id || (isGuest ? `g_${randomHex(8)}` : `u_${randomHex(6)}`),
    username,
    mcUsername: username,
    role: role === 'OWNER' ? 'OWNER' : 'USER',
    isGuest: Boolean(isGuest),
    balance,
    xp,
    wagered,
    dailyWagered: 0,
    weeklyWagered: 0,
    monthlyWagered: 0,
    deposited,
    withdrawn,
    anon: false,
    muted: false,
    banned: false,
    banReason: null,
    affiliateLocked: false,
    discord: null,
    soundVolume: 0.7,
    clientSeed: randomHex(12),
    serverSeed,
    serverSeedHash: sha256(serverSeed),
    nonce: 0,
    previousSeeds: [],
    referralCode: referralCode || username.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12) || randomHex(4).toUpperCase(),
    referredBy,
    affiliateEarnings: 0,
    affiliateTotalEarnings: 0,
    redeemedCodes: [],
    rakeback: {
      instant: 0,
      daily: 0,
      weekly: 0,
      monthly: 0,
      lastDaily: 0,
      lastWeekly: 0,
      lastMonthly: 0,
    },
    notifications: [
      {
        id: `n_${randomHex(4)}`,
        type: 'system',
        title: isGuest ? 'WELCOME TO HUGOGAMBLING TEST PHASE' : 'WELCOME TO HUGOGAMBLING',
        message: isGuest
          ? `You received ${Math.floor(balance).toLocaleString()} Test Gems to play all 21 provably fair games!`
          : 'Owner Vault ready with full HugoSMP administration.',
        createdAt: now,
      },
    ],
    devices: [
      {
        id: `dev_${randomHex(4)}`,
        name: 'Browser Session',
        current: true,
        signedInAt: now,
      },
    ],
    devIdHashes: Array.isArray(devIdHashes) ? devIdHashes : [],
    hwIpHashes: Array.isArray(hwIpHashes) ? hwIpHashes : [],
    fpHashes: Array.isArray(fpHashes) ? fpHashes : [],
    lastSeenAt: now,
    createdAt: now,
  };
}

function buildInitialDb() {
  const now = Date.now();
  const owner = createUserRecord({
    id: 'u_owner',
    username: 'HugoOwner',
    role: 'OWNER',
    isGuest: false,
    balance: CONFIG.OWNER_START_BALANCE,
    xp: 0,
    wagered: 0,
    deposited: 0,
    withdrawn: 0,
    referralCode: 'HUGOGAMBLING',
  });

  const chatMessages = {
    en: [
      {
        id: 'cm_welcome_en',
        type: 'user',
        userId: 'u_owner',
        username: 'HugoOwner',
        role: 'OWNER',
        xp: 0,
        content: 'Welcome to HugoGambling! Test Phase is live — every visitor starts with 100,000,000,000 (100B) Test Gems across all 21 games!',
        createdAt: now - 120_000,
      },
    ],
    de: [
      {
        id: 'cm_welcome_de',
        type: 'user',
        userId: 'u_owner',
        username: 'HugoOwner',
        role: 'OWNER',
        xp: 0,
        content: 'Willkommen bei HugoGambling! Die Testphase ist live — jeder Besucher startet mit 100.000.000.000 (100B) Test-Gems für alle 21 Spiele!',
        createdAt: now - 120_000,
      },
    ],
    tr: [
      {
        id: 'cm_welcome_tr',
        type: 'user',
        userId: 'u_owner',
        username: 'HugoOwner',
        role: 'OWNER',
        xp: 0,
        content: 'HugoGambling Minecraft SMP sohbetine hoş geldiniz!',
        createdAt: now - 120_000,
      },
    ],
  };

  const cases = loadCasesCatalog();
  const dragonCase = cases.find((c) => c.slug === 'dragon-case') || cases[0];
  const beeCase = cases.find((c) => c.slug === 'bee-case') || cases[0];

  const liveDrops = [
    {
      id: 'ld_1',
      top: true,
      username: 'HugoOwner',
      xp: 0,
      caseSlug: dragonCase?.slug || 'dragon-case',
      caseName: dragonCase?.name || 'Dragon Case',
      caseImg: dragonCase?.img || '/assets/cases-media/public/cases/dragon-case.png',
      item: dragonCase?.items?.[1] || { name: 'Dragon Egg', price: 12_500_000, img: '/assets/icons/fancygoldsword.png' },
      createdAt: now - 90_000,
    },
    {
      id: 'ld_2',
      top: true,
      username: 'HugoOwner',
      xp: 0,
      caseSlug: beeCase?.slug || 'bee-case',
      caseName: beeCase?.name || 'Bee Case',
      caseImg: beeCase?.img || '/assets/cases-media/public/cases/bee-case.png',
      item: beeCase?.items?.[2] || { name: 'Honey Block', price: 75_000, img: '/assets/icons/fancyredsword.png' },
      createdAt: now - 50_000,
    },
  ];

  const hourlyStats = Array.from({ length: 12 }, (_, idx) => {
    const hFrom = (idx * 2).toString().padStart(2, '0') + ':00';
    const hTo = (((idx + 1) * 2) % 24).toString().padStart(2, '0') + ':00';
    return {
      from: hFrom,
      to: hTo,
      players: Math.floor(4 + (idx % 4) * 3),
    };
  });

  return {
    totalSiteWagered: 0,
    wagerAndLbResetV1: true,
    cloudSecurityV1: true,
    cloudGuestIsolationV2: true,
    grant100BAllPlayersV1: true,
    leaderboardPeriods: computeNextLeaderboardPeriods(now),
    minecraftServers: structuredClone(CONFIG.MINECRAFT_SERVERS),
    features: defaultFeatures(),
    hugobot: defaultHugobot(),
    filterPhrases: [
      { id: 'fp_1', phrase: 'free robux scam' },
      { id: 'fp_2', phrase: 'discord.gg/fake' },
    ],
    giftCards: [],
    transcripts: {},
    mcAuthCodes: {},
    guestIndex: {
      byDevIdHash: {},
      byHwIpHash: {},
      byFpHash: {},
    },
    users: [owner],
    chatMessages,
    recentBets: [],
    liveDrops,
    coinflips: [],
    battles: [],
    duels: [],
    transactions: [],
    promoCodes: [],
    crashHistory: [
      { id: 101, multi: 1.42 },
      { id: 102, multi: 3.18 },
      { id: 103, multi: 12.64 },
      { id: 104, multi: 1.08 },
      { id: 105, multi: 2.45 },
      { id: 106, multi: 1.91 },
      { id: 107, multi: 5.72 },
      { id: 108, multi: 18.4 },
      { id: 109, multi: 1.27 },
      { id: 110, multi: 2.11 },
    ],
    rouletteHistory: [14, 3, 0, 9, 5, 11, 2, 8, 6, 13, 1, 10, 4, 12, 7, 14, 2, 9, 3, 8],
    rain: {
      pool: CONFIG.GAME_CONFIG.RAIN_BASE_POOL,
      endsAt: now + CONFIG.GAME_CONFIG.RAIN_INTERVAL_MS,
      activeClaim: null,
      claimers: [],
      history: [],
    },
    supportTickets: {},
    hourlyStats,
    _savedAt: now,
  };
}

function ensureDbDefaults(d) {
  if (!d || typeof d !== 'object') return buildInitialDb();
  const defs = defaultFeatures();
  if (!d.features || typeof d.features !== 'object') {
    d.features = defs;
  } else {
    for (const [k, v] of Object.entries(defs)) {
      if (d.features[k] === undefined) d.features[k] = v;
    }
  }
  if (!Array.isArray(d.duels)) d.duels = [];
  if (!Array.isArray(d.users)) d.users = [];
  if (!Array.isArray(d.transactions)) d.transactions = [];
  if (!Array.isArray(d.promoCodes)) d.promoCodes = [];
  if (!Array.isArray(d.giftCards)) d.giftCards = [];
  if (!Array.isArray(d.recentBets)) d.recentBets = [];
  if (!Array.isArray(d.coinflips)) d.coinflips = [];
  if (!Array.isArray(d.battles)) d.battles = [];
  if (!Array.isArray(d.liveDrops)) d.liveDrops = [];

  delete d.features.slots;
  delete d.features.sports;
  delete d.features.donutDeposits;
  delete d.features.donutWithdrawals;
  delete d.sportsEvents;
  delete d.sportsBets;

  // Enforce HugoSMP-only servers
  if (Array.isArray(d.minecraftServers)) {
    d.minecraftServers = d.minecraftServers.filter((s) => s && s.id !== 'donutsmp');
    if (d.minecraftServers.length === 0) d.minecraftServers = structuredClone(CONFIG.MINECRAFT_SERVERS);
    for (const s of d.minecraftServers) s.maxWithdrawGems = Number.MAX_SAFE_INTEGER;
  } else {
    d.minecraftServers = structuredClone(CONFIG.MINECRAFT_SERVERS);
  }

  if (!d.hugobot) d.hugobot = defaultHugobot();
  if (!d.transcripts) d.transcripts = {};
  if (!d.mcAuthCodes) d.mcAuthCodes = {};
  if (!d.supportTickets) d.supportTickets = {};
  if (!d.rain || typeof d.rain !== 'object') {
    d.rain = {
      pool: CONFIG.GAME_CONFIG.RAIN_BASE_POOL,
      endsAt: Date.now() + CONFIG.GAME_CONFIG.RAIN_INTERVAL_MS,
      activeClaim: null,
      claimers: [],
      history: [],
    };
  }
  if (!d.chatMessages || typeof d.chatMessages !== 'object') d.chatMessages = { en: [], es: [], de: [], fr: [], tr: [] };
  if (!d.filterPhrases) {
    d.filterPhrases = [
      { id: 'fp_1', phrase: 'free robux scam' },
      { id: 'fp_2', phrase: 'discord.gg/fake' },
    ];
  }
  if (!d.guestIndex || typeof d.guestIndex !== 'object') {
    d.guestIndex = { byDevIdHash: {}, byHwIpHash: {}, byFpHash: {} };
  }
  if (!d.guestIndex.byDevIdHash) d.guestIndex.byDevIdHash = {};
  if (!d.guestIndex.byHwIpHash) d.guestIndex.byHwIpHash = {};
  if (!d.guestIndex.byFpHash) d.guestIndex.byFpHash = {};

  if (!d.leaderboardPeriods || typeof d.leaderboardPeriods !== 'object') {
    d.leaderboardPeriods = computeNextLeaderboardPeriods(Date.now());
  }

  // One-time cloud security migration: ensure single OWNER with 100B balance, strip non-owner staff roles & legacy passwords
  let migrated = false;
  if (!d.cloudSecurityV1) {
    if (CONFIG.TEST_PHASE) {
      d.features.deposits = false;
      d.features.withdraws = false;
      d.features.hugosmpDeposits = false;
      d.features.hugosmpWithdrawals = false;
      d.features.tips = false;
      d.features.promocodes = false;
      d.features.giftCards = false;
      d.features.affiliates = false;
      d.features.testModeExcludeLeaderboard = CONFIG.TEST_MODE_EXCLUDE_LEADERBOARD;
    }
    d.cloudSecurityV1 = true;
    migrated = true;
  }

  // One-time guest isolation migration (v2): purge legacy bare-IP index that merged visitors behind Render/Cloudflare proxies
  if (!d.cloudGuestIsolationV2) {
    delete d.guestIndex.byIpHash;
    d.guestIndex.byDevIdHash = {};
    d.guestIndex.byHwIpHash = {};
    d.guestIndex.byFpHash = {};
    for (const u of d.users) {
      if (u && u.isGuest) {
        u.ipHashes = [];
        u.devIdHashes = Array.isArray(u.devIdHashes) ? u.devIdHashes : [];
        u.hwIpHashes = Array.isArray(u.hwIpHashes) ? u.hwIpHashes : [];
      }
    }
    d.cloudGuestIsolationV2 = true;
    migrated = true;
  }

  // Ensure all 5 new DonutLuck-grade game toggles exist and are enabled by default
  for (const fk of ['moles', 'slide', 'pool', 'russianRoulette', 'uno']) {
    if (typeof d.features[fk] !== 'boolean') {
      d.features[fk] = true;
      migrated = true;
    }
  }

  // One-time 100B balance grant for EVERY player who has already joined (and new joiners get 100B via CONFIG.GUEST_START_BALANCE)
  if (!d.grant100BAllPlayersV1) {
    const TARGET_100B = 100_000_000_000;
    for (const u of d.users) {
      if (!u) continue;
      const cur = Number(u.balance || 0);
      if (!Number.isFinite(cur) || cur < TARGET_100B) {
        u.balance = TARGET_100B;
      } else if (u.id !== 'u_owner') {
        u.balance = cur + TARGET_100B;
      }
    }
    d.grant100BAllPlayersV1 = true;
    migrated = true;
  }

  // Guarantee u_owner exists and is the ONLY OWNER (zero ADMIN/MOD backdoors)
  let owner = d.users.find((u) => u && u.id === 'u_owner');
  if (!owner) {
    owner = createUserRecord({
      id: 'u_owner',
      username: 'HugoOwner',
      role: 'OWNER',
      isGuest: false,
      balance: CONFIG.OWNER_START_BALANCE,
      referralCode: 'HUGOGAMBLING',
    });
    d.users.unshift(owner);
    migrated = true;
  }

  for (const u of d.users) {
    if (!u) continue;
    // Remove legacy passwordHash field completely (Vault uses bcrypt env hash!)
    if ('passwordHash' in u) {
      delete u.passwordHash;
      migrated = true;
    }
    if (u.id === 'u_owner') {
      u.role = 'OWNER';
      u.isGuest = false;
      u.banned = false;
      u.banReason = null;
      if (migrated || !Number.isFinite(u.balance) || u.balance < 1_000_000_000) {
        u.balance = CONFIG.OWNER_START_BALANCE;
      }
    } else {
      // Strictly strip any non-owner OWNER/ADMIN/MOD roles!
      if (u.role !== 'USER') {
        u.role = 'USER';
        migrated = true;
      }
    }
    if (typeof u.wagered !== 'number' || !Number.isFinite(u.wagered)) u.wagered = 0;
    if (typeof u.dailyWagered !== 'number' || !Number.isFinite(u.dailyWagered)) u.dailyWagered = 0;
    if (typeof u.weeklyWagered !== 'number' || !Number.isFinite(u.weeklyWagered)) u.weeklyWagered = 0;
    if (typeof u.monthlyWagered !== 'number' || !Number.isFinite(u.monthlyWagered)) u.monthlyWagered = 0;
    if (typeof u.xp !== 'number' || !Number.isFinite(u.xp)) u.xp = 0;
    if (typeof u.anon !== 'boolean') u.anon = false;
    if (typeof u.banned !== 'boolean') u.banned = false;
    if (typeof u.affiliateLocked !== 'boolean') u.affiliateLocked = false;
    if (!Array.isArray(u.devIdHashes)) u.devIdHashes = [];
    if (!Array.isArray(u.hwIpHashes)) u.hwIpHashes = [];
    if (!Array.isArray(u.fpHashes)) u.fpHashes = [];
    if ('ipHashes' in u) delete u.ipHashes;
    if (!u.rakeback || typeof u.rakeback !== 'object') {
      u.rakeback = { instant: 0, daily: 0, weekly: 0, monthly: 0, lastDaily: 0, lastWeekly: 0, lastMonthly: 0 };
    }
    if (!Array.isArray(u.notifications)) u.notifications = [];
    if (!Array.isArray(u.devices)) {
      u.devices = [{ id: `dev_${randomHex(4)}`, name: 'Browser Session', current: true, signedInAt: Date.now() }];
    } else {
      for (const dev of u.devices) {
        if (dev && 'ip' in dev) delete dev.ip;
      }
    }
    // Rebuild collision-free guestIndex links (NEVER bare IP alone!)
    if (u.isGuest) {
      for (const devH of u.devIdHashes) d.guestIndex.byDevIdHash[devH] = u.id;
      for (const hwIpH of u.hwIpHashes) d.guestIndex.byHwIpHash[hwIpH] = u.id;
      for (const fpH of u.fpHashes) d.guestIndex.byFpHash[fpH] = u.id;
    }
  }

  d._needsImmediateSave = migrated;
  return d;
}

let db = null;

export async function initDb() {
  if (db) return db;
  const loaded = await loadEncryptedState();
  if (loaded) {
    db = ensureDbDefaults(loaded);
    const shouldSave = Boolean(db._needsImmediateSave);
    delete db._needsImmediateSave;
    if (shouldSave) {
      await flushEncryptedSave(db, { pushRemote: true });
    }
  } else {
    db = buildInitialDb();
    await flushEncryptedSave(db, { pushRemote: true });
  }
  return db;
}

export function getDb() {
  if (!db) {
    const loaded = loadEncryptedStateSync();
    if (loaded) {
      db = ensureDbDefaults(loaded);
      delete db._needsImmediateSave;
    } else {
      db = buildInitialDb();
      flushEncryptedSaveSync(db);
    }
  }
  return db;
}

export function saveDb() {
  if (!db) return;
  scheduleEncryptedSave(() => db);
}

export async function flushDbNow(opts) {
  if (!db) return;
  await flushEncryptedSave(db, opts);
}

export function flushDbSync() {
  if (!db) return;
  flushEncryptedSaveSync(db);
}

/* ===================== 3-LAYER PERSISTENT GUEST RECOGNITION ===================== */
function attachGuestHash(list, hash) {
  if (!hash) return;
  if (!list.includes(hash)) {
    list.unshift(hash);
    if (list.length > 12) list.length = 12;
  }
}

export function findOrCreateGuest({
  cookieUserId = null,
  devIdHash = null,
  hwIpHash = null,
  fpHash = null,
  userAgent = '',
}) {
  const d = getDb();
  if (!d.guestIndex) d.guestIndex = { byDevIdHash: {}, byHwIpHash: {}, byFpHash: {} };
  if (!d.guestIndex.byDevIdHash) d.guestIndex.byDevIdHash = {};
  if (!d.guestIndex.byHwIpHash) d.guestIndex.byHwIpHash = {};
  if (!d.guestIndex.byFpHash) d.guestIndex.byFpHash = {};
  const idx = d.guestIndex;

  let guest = null;
  let matchedBy = null;

  // Layer 1: Signed HttpOnly Guest Cookie (exact visitor session)
  if (cookieUserId) {
    const candidate = d.users.find((u) => u && u.id === cookieUserId && u.isGuest);
    if (candidate) {
      guest = candidate;
      matchedBy = 'cookie';
    }
  }

  // Layer 2: HMAC-hashed per-browser persisted Device ID (survives cookie wipe, 0 collisions!)
  if (!guest && devIdHash && idx.byDevIdHash[devIdHash]) {
    const candidate = d.users.find((u) => u && u.id === idx.byDevIdHash[devIdHash] && u.isGuest);
    if (candidate) {
      guest = candidate;
      matchedBy = 'devId';
    }
  }

  // Layer 2b: Legacy combined fingerprint match
  if (!guest && fpHash && idx.byFpHash[fpHash]) {
    const candidate = d.users.find((u) => u && u.id === idx.byFpHash[fpHash] && u.isGuest);
    if (candidate) {
      guest = candidate;
      matchedBy = 'fingerprint';
    }
  }

  // Layer 3: Composite Hardware/Browser Signature + Real Client IP (NEVER bare IP alone!)
  // Survives wiping BOTH cookies AND localStorage on the same device without EVER merging two different visitors!
  if (!guest && hwIpHash && idx.byHwIpHash[hwIpHash]) {
    const candidate = d.users.find((u) => u && u.id === idx.byHwIpHash[hwIpHash] && u.isGuest);
    if (candidate) {
      guest = candidate;
      matchedBy = 'hwIp';
    }
  }

  const now = Date.now();
  if (guest) {
    if (guest.banned) {
      return { user: null, banned: true, banReason: guest.banReason || 'Account banned.', matchedBy };
    }
    if (!Array.isArray(guest.devIdHashes)) guest.devIdHashes = [];
    if (!Array.isArray(guest.hwIpHashes)) guest.hwIpHashes = [];
    if (!Array.isArray(guest.fpHashes)) guest.fpHashes = [];
    if (devIdHash) {
      attachGuestHash(guest.devIdHashes, devIdHash);
      idx.byDevIdHash[devIdHash] = guest.id;
    }
    if (hwIpHash) {
      attachGuestHash(guest.hwIpHashes, hwIpHash);
      idx.byHwIpHash[hwIpHash] = guest.id;
    }
    if (fpHash) {
      attachGuestHash(guest.fpHashes, fpHash);
      idx.byFpHash[fpHash] = guest.id;
    }
    guest.lastSeenAt = now;
    saveDb();
    return { user: guest, created: false, matchedBy };
  }

  // Genuinely new visitor: mint private Minecraft guest with CONFIG.GUEST_START_BALANCE (1B)
  const username = generateMinecraftGuestName(d.users);
  const newGuest = createUserRecord({
    username,
    role: 'USER',
    isGuest: true,
    balance: CONFIG.GUEST_START_BALANCE,
    xp: 0,
    devIdHashes: devIdHash ? [devIdHash] : [],
    hwIpHashes: hwIpHash ? [hwIpHash] : [],
    fpHashes: fpHash ? [fpHash] : [],
  });
  if (userAgent) {
    newGuest.devices = [
      {
        id: `dev_${randomHex(4)}`,
        name: String(userAgent).slice(0, 48),
        current: true,
        signedInAt: now,
      },
    ];
  }
  d.users.push(newGuest);
  if (devIdHash) idx.byDevIdHash[devIdHash] = newGuest.id;
  if (hwIpHash) idx.byHwIpHash[hwIpHash] = newGuest.id;
  if (fpHash) idx.byFpHash[fpHash] = newGuest.id;
  saveDb();
  return { user: newGuest, created: true, matchedBy: 'new' };
}

export function sanitizeUser(u) {
  if (!u) return null;
  const xp = Math.max(0, Math.floor(u.xp || 0));
  const level = xpToLevel(xp);
  const currXp = levelToXp(level);
  const nextXp = level >= 100 ? levelToXp(100) : levelToXp(level + 1);
  const levelProgress = level >= 100 ? 1 : Math.max(0, Math.min(1, (xp - currXp) / Math.max(1, nextXp - currXp)));
  const rakebackDetails = buildRakebackPayload(u);
  return {
    id: u.id,
    username: u.username,
    mcUsername: u.mcUsername || u.username,
    role: u.role === 'OWNER' ? 'OWNER' : 'USER',
    isGuest: Boolean(u.isGuest),
    balance: Math.floor(u.balance),
    xp,
    level,
    currentLevelXp: currXp,
    nextLevelXp: nextXp,
    levelProgress,
    wagered: Math.floor(u.wagered || 0),
    dailyWagered: Math.floor(u.dailyWagered || 0),
    weeklyWagered: Math.floor(u.weeklyWagered || 0),
    monthlyWagered: Math.floor(u.monthlyWagered || 0),
    deposited: Math.floor(u.deposited || 0),
    withdrawn: Math.floor(u.withdrawn || 0),
    anon: Boolean(u.anon),
    muted: Boolean(u.muted),
    banned: Boolean(u.banned),
    banReason: u.banReason || null,
    affiliateLocked: Boolean(u.affiliateLocked),
    discord: u.discord || null,
    soundVolume: u.soundVolume ?? 0.7,
    clientSeed: u.clientSeed,
    serverSeedHash: u.serverSeedHash,
    nonce: u.nonce,
    previousSeeds: (u.previousSeeds || []).slice(0, 10),
    referralCode: u.referralCode,
    referredBy: u.referredBy,
    affiliateEarnings: Math.floor(u.affiliateEarnings || 0),
    affiliateTotalEarnings: Math.floor(u.affiliateTotalEarnings || 0),
    rakeback: u.rakeback,
    rakebackDetails,
    claimableRewards: rakebackDetails.claimableCount,
    notifications: u.notifications || [],
    devices: (u.devices || []).map((dev) => ({
      id: dev.id,
      name: dev.name,
      current: Boolean(dev.current),
      signedInAt: dev.signedInAt,
    })),
    createdAt: u.createdAt,
  };
}
