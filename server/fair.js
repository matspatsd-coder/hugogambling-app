import crypto from 'node:crypto';

export const DEFAULT_PUBLIC_CLIENT_SEED =
  '00000000000000000003e5a54c2898a18d262eb5860e696441f8a4ebbff03697';

export const CHARSROLL = 15;
export const MAXROLL = 100000;

export const BJ_FACES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const BJ_SUITS = ['♥', '♠', '♦', '♣'];
export const BJ_DECK = BJ_SUITS.flatMap((suit) => BJ_FACES.map((face) => suit + face));

export function randomHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

export function hmacSha256(key, msg) {
  return crypto.createHmac('sha256', String(key)).update(String(msg)).digest('hex');
}

// Deterministic seeded PRNG for visual reels (Jackpot / Battles)
export function createSeededRng(seedStr) {
  let h = 2166136261 >>> 0;
  const s = String(seedStr || 'hugogambling');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ==================== 1. CASES & 2. CASE BATTLES ==================== */
// Exact HugoGambling formula:
// hmac = HMAC_SHA256(serverSeed, clientSeed + ':' + nonce)
// roll = (parseInt(hmac.slice(0, 15), 16) % 100000) + 1  (1..100000)
export function computeCaseRollNumber(serverSeed, clientSeed, nonce) {
  const hash = hmacSha256(serverSeed, `${clientSeed}:${nonce}`);
  const partHash = hash.slice(0, CHARSROLL);
  const roll = (parseInt(partHash, 16) % MAXROLL) + 1;
  return { roll, hash };
}

export function computeCaseRoll(serverSeed, clientSeed, nonce, items) {
  const { roll, hash } = computeCaseRollNumber(serverSeed, clientSeed, nonce);
  const totalProb = items.reduce((s, it) => s + Number(it.probability || 0), 0) || 100;
  let acc = 0;
  for (const it of items) {
    acc += (Number(it.probability || 0) / totalProb) * MAXROLL;
    if (roll <= Math.round(acc)) {
      return { item: it, roll, hash };
    }
  }
  return { item: items[items.length - 1], roll, hash };
}

// Battles nonce = roundIndex * slots + seatIndex
export function computeBattlePull(serverSeed, eosBlockHash, roundIndex, slots, seatIndex, items) {
  const nonce = roundIndex * slots + seatIndex;
  return { ...computeCaseRoll(serverSeed, eosBlockHash, nonce, items), nonce };
}

/* ==================== 3. ROULETTE ==================== */
// Exact HugoGambling formula: parseInt(HMAC_SHA256(serverSeed, clientSeed).substr(0, 8), 16) % 15
export function computeRouletteNumber(serverSeed, clientSeed = DEFAULT_PUBLIC_CLIENT_SEED) {
  const sha = hmacSha256(serverSeed, clientSeed || DEFAULT_PUBLIC_CLIENT_SEED);
  return parseInt(sha.substring(0, 8), 16) % 15;
}

export function rouletteColor(num) {
  if (num === 0) return 'gold';
  if (num >= 1 && num <= 7) return 'green';
  return 'red';
}

export function rouletteColorCode(color) {
  if (color === 0 || color === '0' || color === 'gold') return 'gold';
  if (color === 1 || color === '1' || color === 'green') return 'green';
  if (color === 2 || color === '2' || color === 'red') return 'red';
  return null;
}

/* ==================== 4. CRASH ==================== */
// Exact HugoGambling formula: 10% house edge + curve shaping above 2x (power 0.6)
export function computeCrashPoint(serverSeed, clientSeed = DEFAULT_PUBLIC_CLIENT_SEED) {
  const houseEdge = 10;
  const sha = hmacSha256(serverSeed, clientSeed || DEFAULT_PUBLIC_CLIENT_SEED);
  const hex = sha.substring(0, 8);
  const intVal = parseInt(hex, 16);

  let crashpoint = Math.max(1, (Math.pow(2, 32) / (intVal + 1)) * (1 - houseEdge / 100));
  if (crashpoint > 2) {
    crashpoint = 2 * Math.pow(crashpoint / 2, 0.6);
  }
  return Math.floor(crashpoint * 100) / 100;
}

/* ==================== 5. JACKPOT ==================== */
// Exact HugoGambling formula: 64-hex float to 7 decimals; 100 tickets per 1 gem
export function computeJackpotFloat(serverSeed, clientSeed) {
  const hashedValue = hmacSha256(serverSeed, clientSeed);
  const decimalNumber = parseInt(hashedValue, 16);
  const maxDecimalValue = parseInt('f'.repeat(64), 16);
  const floatNumber = decimalNumber / (maxDecimalValue - 1);
  return Number(Math.max(0, Math.min(0.9999999, floatNumber)).toFixed(7));
}

/* ==================== 6. COINFLIP ==================== */
// Exact HugoGambling formula: parseInt(hmac.charAt(1), 16) % 2 === 0 ? 'ice' : 'fire'
export function computeCoinflipSide(serverSeed, clientSeed) {
  const hashedValue = hmacSha256(serverSeed, clientSeed);
  const number = parseInt(hashedValue.charAt(1), 16);
  return number % 2 === 0 ? 'ice' : 'fire';
}

/* ==================== 7. BLACKJACK ==================== */
// Exact HugoGambling formula:
// seed = serverSeed + '-' + clientSeed + '-' + nonce + '-' + index
// hash = crypto.createHmac('sha256', seed).digest('hex')
// card = BJ_DECK[parseInt(hash.substring(0, 8), 16) % 52]
export function drawBlackjackCard(serverSeed, clientSeed, nonce, index) {
  const seed = `${serverSeed}-${clientSeed}-${nonce}-${index}`;
  const hash = crypto.createHmac('sha256', seed).digest('hex');
  return BJ_DECK[parseInt(hash.substring(0, 8), 16) % 52];
}

export function bjValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards || []) {
    const r = c.slice(1);
    if (r === 'A') {
      total += 11;
      aces++;
    } else if (r === 'K' || r === 'Q' || r === 'J') {
      total += 10;
    } else {
      total += parseInt(r, 10) || 0;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

export function evalPerfectPairs(a, b) {
  const faceA = a.slice(1), faceB = b.slice(1);
  if (faceA !== faceB) return null;
  const suitA = a[0], suitB = b[0];
  if (suitA === suitB) return { outcome: 'perfect', label: 'Perfect pair', pays: 25 };
  const isRed = (s) => s === '♥' || s === '♦';
  if (isRed(suitA) === isRed(suitB)) return { outcome: 'coloured', label: 'Coloured pair', pays: 10 };
  return { outcome: 'mixed', label: 'Mixed pair', pays: 5 };
}

export function eval21Plus3(p1, p2, d1) {
  const cards = [p1, p2, d1];
  const suit = (c) => c[0];
  const face = (c) => c.slice(1);
  const rank = (c) => BJ_FACES.indexOf(face(c)) + 1;
  const ranks = cards.map(rank).sort((x, y) => x - y);
  const sameSuit = cards.every((c) => suit(c) === suit(cards[0]));
  const sameRank = cards.every((c) => face(c) === face(cards[0]));
  const straight =
    (ranks[0] + 1 === ranks[1] && ranks[1] + 1 === ranks[2]) ||
    (ranks[0] === 1 && ranks[1] === 12 && ranks[2] === 13); // Q-K-A
  if (sameRank && sameSuit) return { outcome: 'suitedTrips', label: 'Suited trips', pays: 100 };
  if (straight && sameSuit) return { outcome: 'straightFlush', label: 'Straight flush', pays: 40 };
  if (sameRank) return { outcome: 'trips', label: 'Three of a kind', pays: 30 };
  if (straight) return { outcome: 'straight', label: 'Straight', pays: 10 };
  if (sameSuit) return { outcome: 'flush', label: 'Flush', pays: 4 };
  return null;
}

/* ==================== 8. MINES ==================== */
// Exact byte-generator Fisher-Yates shuffle over [0..24]
function* minesByteGenerator(serverSeed, clientSeed, nonce, cursor = 0) {
  let currentRound = Math.floor(cursor / 32);
  let currentRoundCursor = cursor - currentRound * 32;
  while (true) {
    const hmac = crypto.createHmac('sha256', String(serverSeed));
    hmac.update(`${clientSeed}:${nonce}:${currentRound}`);
    const buffer = hmac.digest();
    while (currentRoundCursor < 32) {
      yield Number(buffer[currentRoundCursor]);
      currentRoundCursor += 1;
    }
    currentRoundCursor = 0;
    currentRound += 1;
  }
}

export function generateMinesFloats(serverSeed, clientSeed, nonce, cursor, count) {
  const rng = minesByteGenerator(serverSeed, clientSeed, nonce, cursor);
  const floats = [];
  for (let i = 0; i < count; i++) {
    const b0 = rng.next().value;
    const b1 = rng.next().value;
    const b2 = rng.next().value;
    const b3 = rng.next().value;
    const value =
      b0 / 256 +
      b1 / (256 * 256) +
      b2 / (256 * 256 * 256) +
      b3 / (256 * 256 * 256 * 256);
    floats.push(value);
  }
  return floats;
}

export function computeMinesPositions(serverSeed, clientSeed, nonce, mineCount) {
  const count = Math.max(1, Math.min(24, Number(mineCount) || 3));
  const floats = generateMinesFloats(serverSeed, clientSeed, nonce, 0, count);
  const pool = Array.from({ length: 25 }, (_, i) => i);
  const mines = [];
  for (let i = 0; i < count; i++) {
    const pickIdx = Math.floor(floats[i] * pool.length);
    mines.push(pool.splice(pickIdx, 1)[0]);
  }
  return mines.sort((a, b) => a - b);
}

export function computeMinesMultiplier(mineCount, gemsFound) {
  if (gemsFound <= 0) return 1;
  let prob = 1;
  for (let i = 0; i < gemsFound; i++) {
    prob *= (25 - mineCount - i) / (25 - i);
  }
  // Consistent 3% house edge floored to 2 decimals (prevents +1% EV bug at 1 mine / 1 gem: 0.97 / 0.96 = 1.0104 -> 1.01x)
  const raw = 0.97 / prob;
  return Math.floor(raw * 100) / 100;
}

/* ==========================================================================
 * 9–16. EXACT 1:1 PROVABLY FAIR ALGORITHMS FOR THE 8 NEW HUGOGAMBLING GAMES
 * (Towers, Plinko, Dice Duels, Chicken, Upgrader, Slider, RPS, Keno)
 * ========================================================================== */

// Shared HMAC-SHA256 keystream Fisher-Yates shuffle with rejection sampling
function secureShuffle(array, seed) {
  const shuffled = [...array];
  let block = Buffer.alloc(0);
  let offset = 0;
  let counter = 0;

  const nextUInt32 = () => {
    if (offset + 4 > block.length) {
      block = crypto.createHmac('sha256', String(seed)).update(`shuffle-${counter}`).digest();
      counter += 1;
      offset = 0;
    }
    const value = block.readUInt32BE(offset);
    offset += 4;
    return value;
  };

  const nextIndex = (max) => {
    const range = max + 1;
    const limit = Math.floor(4294967296 / range) * range;
    let value = nextUInt32();
    while (value >= limit) value = nextUInt32();
    return value % range;
  };

  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = nextIndex(i);
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  return shuffled;
}

function createHmacUInt32Stream(seed, prefix = 'random') {
  let block = Buffer.alloc(0);
  let offset = 0;
  let counter = 0;
  return () => {
    if (offset + 4 > block.length) {
      block = crypto.createHmac('sha256', String(seed)).update(`${prefix}-${counter}`).digest();
      counter += 1;
      offset = 0;
    }
    const value = block.readUInt32BE(offset);
    offset += 4;
    return value;
  };
}

/* ==================== 9. TOWERS (8 FLOORS, 90% RTP) ==================== */
export const TOWERS_STEPS = { easy: 1.5, medium: 2, hard: 3 };

export function computeTowersMultiplier(risk, clearedFloors) {
  if (clearedFloors < 1) return 1;
  const step = TOWERS_STEPS[risk] || 1.5;
  return Math.round(0.9 * Math.pow(step, clearedFloors) * 100) / 100;
}

export function computeTowersDeck(serverSeed, clientSeed, nonce, risk = 'easy') {
  const r = ['easy', 'medium', 'hard'].includes(risk) ? risk : 'easy';
  const tilesPerRow = r === 'medium' ? 2 : 3;
  const losePerRow = r === 'hard' ? 2 : 1;
  const combined = `${serverSeed}-${nonce}-${clientSeed}`;
  const deck = [];
  for (let row = 0; row < 8; row++) {
    const baseRow = [];
    for (let t = 0; t < tilesPerRow; t++) {
      baseRow.push(t < losePerRow ? 'lose' : 'coin');
    }
    const rowHash = sha256(`${combined}-${row}`);
    deck.push(secureShuffle(baseRow, rowHash));
  }
  return deck;
}

/* ==================== 10. PLINKO (8–16 ROWS, 95% RTP) ==================== */
function comb(n, k) {
  let res = 1;
  for (let i = 0; i < k; i++) res = (res * (n - i)) / (i + 1);
  return res;
}

const EXACT_PLINKO_TABLES = {
  low: {
    8: [580, 220, 110, 93, 44, 93, 110, 220, 580],
    12: [1000, 310, 160, 140, 110, 92, 46, 92, 110, 140, 160, 310, 1000],
    16: [1600, 910, 200, 140, 140, 120, 110, 91, 46, 91, 110, 120, 140, 140, 200, 910, 1600],
  },
  medium: {
    8: [1300, 300, 130, 69, 27, 69, 130, 300, 1300],
    12: [3100, 1300, 380, 180, 110, 57, 25, 57, 110, 180, 380, 1300, 3100],
    16: [10800, 4000, 980, 490, 290, 150, 98, 49, 18, 49, 98, 150, 290, 490, 980, 4000, 10800],
  },
  high: {
    8: [2900, 390, 150, 30, 7, 30, 150, 390, 2900],
    12: [16700, 2400, 790, 200, 69, 20, 6, 20, 69, 200, 790, 2400, 16700],
    16: [97900, 12700, 2500, 880, 390, 200, 20, 20, 7, 20, 20, 200, 390, 880, 2500, 12700, 97900],
  },
};

export function getPlinkoTable(rows = 12, risk = 'medium') {
  const r = Math.max(8, Math.min(16, Math.floor(Number(rows) || 12)));
  const rKey = EXACT_PLINKO_TABLES[risk] ? risk : 'medium';
  if (EXACT_PLINKO_TABLES[rKey][r]) return EXACT_PLINKO_TABLES[rKey][r];
  const expMap = { low: 1.2, medium: 1.8, high: 2.6 };
  const exp = expMap[rKey] || 1.8;
  const probs = [];
  const weights = [];
  for (let k = 0; k <= r; k++) {
    probs.push(comb(r, k) / Math.pow(2, r));
    weights.push(1 + Math.pow(Math.abs(k - r / 2), exp));
  }
  const expected = probs.reduce((acc, p, idx) => acc + p * weights[idx], 0);
  return weights.map((w) => Math.round(((0.94 * w) / expected) * 100));
}

export function computePlinkoPath(serverSeed, clientSeed, nonce, rows = 16, risk = 'medium') {
  const r = Math.max(8, Math.min(16, Math.floor(Number(rows) || 16)));
  const hash = sha256(`${serverSeed}-${nonce}-${clientSeed}`);
  const nextUInt32 = createHmacUInt32Stream(hash, 'random');
  const path = [];
  let bucket = 0;
  for (let i = 0; i < r; i++) {
    const bit = (nextUInt32() / 4294967296) * 100 < 50 ? 1 : 0;
    path.push(bit);
    bucket += bit;
  }
  const table = getPlinkoTable(r, risk);
  const multiplierX100 = table[bucket] ?? 100;
  return { path, bucket, multiplierX100, multiplier: multiplierX100 / 100, hash };
}

/* ==================== 11. DICE DUELS (EOS BLOCK, 00.00–99.99) ==================== */
export function computeDuelRolls(gameId, serverSeed, publicSeed, playerCount = 2) {
  const count = Math.max(2, Math.min(5, Math.floor(Number(playerCount) || 2)));
  const rolls = [];
  let winnerIndex = 0;
  for (let i = 0; i < count; i++) {
    const hash = sha256(`${gameId}-${serverSeed}-${publicSeed}-${i}`);
    const roll = parseInt(hash.slice(0, 8), 16) % 10000;
    rolls.push(roll);
    if (roll >= rolls[winnerIndex]) winnerIndex = i; // exact tie -> later seat wins
  }
  return { rolls, winnerIndex };
}

/* ==================== 12. CHICKEN (4 MODES, 95% RTP) ==================== */
export const CHICKEN_LANES = { easy: 19, medium: 17, hard: 15, expert: 10 };
export const CHICKEN_MAX_MULT = { easy: 19.6, medium: 1117.2, hard: 15193.92, expert: 181060.88 };

export function getChickenMultipliers(risk = 'easy') {
  const r = CHICKEN_LANES[risk] ? risk : 'easy';
  const count = CHICKEN_LANES[r];
  const step = Math.pow(CHICKEN_MAX_MULT[r], 1 / count);
  const table = [100];
  for (let i = 1; i <= count; i++) {
    table.push(Math.round(100 * Math.pow(step, i)));
  }
  return table;
}

export function computeChickenLanes(serverSeed, clientSeed, nonce, risk = 'easy') {
  const r = CHICKEN_LANES[risk] ? risk : 'easy';
  const count = CHICKEN_LANES[r];
  const step = Math.pow(CHICKEN_MAX_MULT[r], 1 / count);
  const hash = sha256(`${serverSeed}-${nonce}-${clientSeed}`);
  const nextUInt32 = createHmacUInt32Stream(hash, 'random');
  const lanes = [];
  for (let d = 0; d < count; d++) {
    const surviveProb = d === 0 ? 0.95 / step : 1 / step;
    const crashProbPct = 100 * (1 - surviveProb);
    const val = (nextUInt32() / 4294967296) * 100;
    lanes.push(val < crashProbPct ? 1 : 0); // 1 = crash, 0 = safe
  }
  return lanes;
}

/* ==================== 13. UPGRADER (1.10x–1000x, 90% RTP) ==================== */
export function computeUpgraderChance(multX100) {
  const m = Math.max(110, Math.min(100_000, Math.round(Number(multX100) || 200)));
  return Math.floor((100 * 0.9 * 1_000_000) / m); // 0..1,000,000
}

export function computeUpgraderRoll(serverSeed, clientSeed, nonce) {
  const hash = sha256(`${serverSeed}-${nonce}-${clientSeed}`);
  const roll = Math.floor((parseInt(hash.slice(0, 13), 16) / Math.pow(2, 52)) * 1_000_000);
  return { roll, hash };
}

/* ==================== 14. SLIDER (0.00–100.00, 95% RTP) ==================== */
export function computeSliderMultiplier(target, mode = 'over') {
  const SCALE = 10000;
  const RTP_BP = 9500;
  const t = Math.max(10, Math.min(9990, Math.floor(Number(target) || 5050)));
  const chance = mode === 'under' ? t : SCALE - t;
  const clampedChance = Math.max(10, Math.min(8900, chance));
  const multX10000 = Math.floor((RTP_BP * SCALE) / clampedChance);
  return { chance: clampedChance, multX10000, multiplier: multX10000 / 10000 };
}

export function computeSliderRoll(serverSeed, clientSeed, nonce) {
  const hash = sha256(`${serverSeed}-${nonce}-${clientSeed}`);
  const roll = Math.floor((parseInt(hash.slice(0, 13), 16) / Math.pow(2, 52)) * 10000); // 0..9999
  return { roll, hash };
}

/* ==================== 15. ROCK PAPER SCISSORS (0.95 * 2^N, 95% RTP) ==================== */
export const RPS_HANDS = ['rock', 'paper', 'scissors'];

export function computeRpsMultiplier(wins) {
  if (wins < 1) return 1;
  return Math.floor(9500 * Math.pow(2, wins)) / 10000;
}

export function computeRpsHouseHand(serverSeed, clientSeed, nonce, step = 0) {
  const hash = sha256(`${serverSeed}-${nonce}-${clientSeed}-${step}`);
  const idx = Math.floor((parseInt(hash.slice(0, 13), 16) / Math.pow(2, 52)) * 3);
  return RPS_HANDS[idx] || 'rock';
}

/* ==================== 16. KENO (8x5 GRID, 1–40, UP TO 50,000x) ==================== */
// 100% verbatim payout matrix (values * 100) from KenoControls.vue (VT)
export const KENO_TABLES = {
  low: {
    1: [0, 380],
    2: [0, 190, 380],
    3: [0, 130, 230, 520],
    4: [0, 100, 170, 320, 670],
    5: [0, 0, 210, 370, 690, 1900],
    6: [0, 0, 150, 270, 450, 860, 2400],
    7: [0, 0, 110, 210, 350, 610, 1500, 3300],
    8: [0, 0, 90, 160, 270, 510, 890, 2200, 3600],
    9: [0, 0, 0, 170, 310, 530, 940, 2300, 3500, 10000],
    10: [0, 0, 0, 130, 230, 420, 720, 1600, 4200, 5700, 21500],
  },
  medium: {
    1: [0, 380],
    2: [0, 170, 510],
    3: [0, 0, 550, 1600],
    4: [0, 0, 260, 840, 2700],
    5: [0, 0, 150, 480, 1400, 4800],
    6: [0, 0, 0, 430, 1300, 4400, 14500],
    7: [0, 0, 0, 250, 760, 2300, 7300, 24000],
    8: [0, 0, 0, 0, 750, 2200, 7100, 24000, 84500],
    9: [0, 0, 0, 0, 430, 1300, 4000, 12500, 48000, 280000],
    10: [0, 0, 0, 0, 270, 810, 2400, 7200, 22000, 71500, 320000],
  },
  high: {
    1: [0, 380],
    2: [0, 0, 1600],
    3: [0, 0, 470, 2500],
    4: [0, 0, 0, 1800, 10000],
    5: [0, 0, 0, 660, 3600, 21000],
    6: [0, 0, 0, 0, 2600, 14500, 83000],
    7: [0, 0, 0, 0, 1000, 6200, 34000, 205000],
    8: [0, 0, 0, 0, 0, 4400, 24500, 145000, 980000],
    9: [0, 0, 0, 0, 0, 1900, 10500, 64500, 380000, 2295000],
    10: [0, 0, 0, 0, 0, 0, 8900, 48500, 265000, 1620000, 5000000],
  },
};

export function computeKenoDraw(serverSeed, clientSeed, nonce) {
  const pool = Array.from({ length: 40 }, (_, i) => i + 1);
  const drawn = [];
  for (let n = 0; n < 10; n++) {
    const hash = sha256(`${serverSeed}-${nonce}-${clientSeed}-${n}`);
    const idx = Math.floor((parseInt(hash.slice(0, 13), 16) / Math.pow(2, 52)) * pool.length);
    drawn.push(pool.splice(idx, 1)[0]);
  }
  return drawn;
}
