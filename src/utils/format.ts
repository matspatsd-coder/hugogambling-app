import { playSound, setMasterVolumePercent } from './sound';

export function formatGems(n: number | undefined | null): string {
  const v = Math.floor(Number(n || 0));
  return v.toLocaleString('en-US');
}

// Exact HugoGambling gi(t) from index_core_app.js:3729 — omits .00 for whole integers!
export function formatCents(n: number | undefined | null): string {
  const raw = Math.abs(Number(n || 0));
  const cents = Math.floor(Math.round((raw - Math.floor(raw)) * 100));
  if (!cents) return '';
  return `.${String(cents).padStart(2, '0')}`;
}

// Compact Gems notation for mobile battle arena / tight UIs (1.5M, 250K, etc.)
export function formatCompactGems(n: number | undefined | null): string {
  const v = Number(n || 0);
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${Number((abs / 1e12).toFixed(2))}T`;
  if (abs >= 1e9) return `${sign}${Number((abs / 1e9).toFixed(2))}B`;
  if (abs >= 1e6) return `${sign}${Number((abs / 1e6).toFixed(2))}M`;
  if (abs >= 1e3) return `${sign}${Number((abs / 1e3).toFixed(1))}K`;
  return formatGems(v);
}

// DonutSMP /pay short formatter (matches core/minecraft_money_format.js)
export function formatShortMcMoney(n: number): string {
  const v = Math.max(0, Number(n || 0));
  if (v >= 1e12) return `${Number((v / 1e12).toPrecision(3))}t`;
  if (v >= 1e9) return `${Number((v / 1e9).toPrecision(3))}b`;
  if (v >= 1e6) return `${Number((v / 1e6).toPrecision(3))}m`;
  if (v >= 1e3) return `${Number((v / 1e3).toPrecision(3))}k`;
  return String(Math.floor(v));
}

// Exact HugoGambling shorthand input parser (k/m/b/t + comma stripping from index_core_app.js Li/ea)
export function parseGemsInput(raw: string): number {
  const cleaned = String(raw || '').trim().toLowerCase().replace(/,/g, '').replace(/\s+/g, '');
  if (!cleaned) return 0;
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([kmbt])?$/);
  if (!match) {
    const digits = cleaned.replace(/[^0-9.]/g, '');
    const parsed = parseFloat(digits);
    return Number.isFinite(parsed) ? Math.floor(parsed) : 0;
  }
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return 0;
  const suffix = match[2];
  const mult = suffix === 'k' ? 1e3 : suffix === 'm' ? 1e6 : suffix === 'b' ? 1e9 : suffix === 't' ? 1e12 : 1;
  return Math.floor(num * mult);
}

export function formatGemsInputDisplay(raw: string | number): string {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.floor(raw).toLocaleString('en-US') : '0';
  }
  const trimmed = String(raw || '').replace(/,/g, '').trim();
  if (!trimmed) return '';
  if (/[kmbt]$/i.test(trimmed)) return trimmed;
  const parts = trimmed.split('.');
  const intDigits = parts[0].replace(/[^0-9]/g, '');
  if (!intDigits && parts.length === 1) return '';
  const formattedInt = intDigits ? Number(intDigits).toLocaleString('en-US') : '0';
  return parts.length > 1 ? `${formattedInt}.${parts[1].replace(/[^0-9]/g, '').slice(0, 2)}` : formattedInt;
}

export function formatTimeShort(ts: number): string {
  return new Date(ts).toLocaleTimeString();
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatLongCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

// Exact 100-level XP table from HugoGambling index_core_app.js:2164-2201 (lt)
export const LEVEL_XP_TABLE: Record<number, number> = {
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
  .map(([lv, req]) => [Number(lv), req] as [number, number])
  .sort((a, b) => b[1] - a[1]);

export function xpForLevel(level: number): number {
  const clamped = Math.max(1, Math.min(100, Math.floor(level)));
  return LEVEL_XP_TABLE[clamped] ?? 0;
}

export const levelToXp = xpForLevel;

export function xpToLevel(xp = 0): number {
  const safeXp = Math.max(0, Number(xp || 0));
  if (safeXp >= 100_000_000) return 100;
  for (const [lv, req] of LEVEL_ENTRIES_DESC) {
    if (safeXp >= req) return lv;
  }
  return 1;
}

export function getXpProgress(xp = 0): {
  level: number;
  nextLevel: number;
  currentXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  percent: number;
} {
  const safeXp = Math.max(0, Number(xp || 0));
  const level = xpToLevel(safeXp);
  const currentLevelXp = xpForLevel(level);
  if (level >= 100) {
    return {
      level: 100,
      nextLevel: 100,
      currentXp: safeXp,
      currentLevelXp,
      nextLevelXp: 100_000_000,
      percent: 100,
    };
  }
  const nextLevel = level + 1;
  const nextLevelXp = xpForLevel(nextLevel);
  const span = Math.max(1, nextLevelXp - currentLevelXp);
  const percent = Math.max(0, Math.min(100, ((safeXp - currentLevelXp) / span) * 100));
  return { level, nextLevel, currentXp: safeXp, currentLevelXp, nextLevelXp, percent };
}

// Exact HugoGambling level tier thresholds (from 11_core_ui_effects_and_badges.js)
export function levelTier(level: number): '' | 'green' | 'blue' | 'pink' | 'gem' | 'fire' {
  if (level < 2) return '';
  if (level < 26) return 'green';
  if (level < 51) return 'blue';
  if (level < 76) return 'pink';
  if (level < 100) return 'gem';
  return 'fire';
}

// Exact HugoGambling case rarity color & sword watermark (from 06_cases_and_battles_spinners.js)
export function rarityTier(price: number): 'gray' | 'blue' | 'pink' | 'red' | 'gold' {
  if (price < 1_000) return 'gray';
  if (price < 10_000) return 'blue';
  if (price < 50_000) return 'pink';
  if (price < 250_000) return 'red';
  return 'gold';
}

export function raritySword(price: number): string {
  if (price >= 250_000) return '/assets/icons/fancygoldsword.png';
  if (price >= 50_000) return '/assets/icons/fancyredsword.png';
  if (price >= 10_000) return '/assets/icons/fancypurplesword.png';
  if (price >= 1_000) return '/assets/icons/fancybluesword.png';
  return '/assets/icons/fancygraysword.png';
}

// Map demo/bot usernames to real iconic Mojang Minecraft skins so mc-heads.net never renders empty
const MC_SKIN_ALIASES: Record<string, string> = {
  witherbot: 'MHF_WSkeleton',
  blazebot: 'MHF_Blaze',
  creeperbot: 'MHF_Creeper',
  enderbot: 'MHF_Enderman',
  golembot: 'MHF_Golem',
  zombiebot: 'MHF_Zombie',
  skeletonbot: 'MHF_Skeleton',
  housebot: 'MHF_Herobrine',
  hugoowner: 'Notch',
  hugoadmin: 'jeb_',
  hugoplayer: 'Steve',
  steveplayer: 'Steve',
  diamondking: 'Dream',
  netheritelord: 'Technoblade',
  redstonemaster: 'MumboJumbo',
  enderqueen: 'Alex',
  emeraldwhale: 'Sparklez',
};

function resolveSkinName(username?: string | null): string {
  const clean = (username || 'Steve').replace(/[^A-Za-z0-9_]/g, '') || 'Steve';
  const alias = MC_SKIN_ALIASES[clean.toLowerCase()];
  return alias || clean;
}

// Minecraft player head avatar (uses mc-heads.net with fallback to local anon.svg)
export function mcAvatarUrl(username?: string | null, size = 48): string {
  if (!username || username === 'Anonymous' || username === '?') return '/assets/icons/anon.svg';
  return `https://mc-heads.net/avatar/${encodeURIComponent(resolveSkinName(username))}/${size}`;
}

export function mcBodyUrl(username?: string | null, height = 160): string {
  return `https://mc-heads.net/body/${encodeURIComponent(resolveSkinName(username))}/${height}`;
}

// Unified HugoGambling sound playback delegating to src/utils/sound.ts (respects master volume + mute!)
export function setGlobalSfxVolume(v: number) {
  const pct = v <= 1 ? Math.round(v * 100) : Math.round(v);
  setMasterVolumePercent(pct);
}

const LEGACY_SFX_ALIAS: Record<string, string> = {
  casetick: 'tick',
  tile0: 'mines_tile_0',
  tile1: 'mines_tile_1',
  tile2: 'mines_tile_2',
  winorcashout: 'win',
  cash: 'deposit',
  mine: 'lose',
  carddeal: 'card',
};

export function playSfx(name: string, mult = 0.4) {
  const mapped = LEGACY_SFX_ALIAS[name] || name;
  playSound(mapped, mult);
}

// Exact Safari WebP vs WebM detection (from 03_alpha_animation_loader.js)
export const IS_SAFARI_ALPHA =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
    (/Safari\//.test(navigator.userAgent) &&
      !/Chrome|Chromium|CriOS|Edg|OPR|Android|Firefox/.test(navigator.userAgent)));

export const HOUSE_GAMES = [
  { key: 'battles', title: 'CASE BATTLES', type: 'PVP', path: '/battles', img: '/assets/gamemodes/battles.png', icon: '/assets/icons/battles.svg', desc: 'Open Minecraft cases head-to-head in 1v1, 1v1v1, 1v1v1v1, or 2v2 battles. Highest (or Crazy lowest) value wins the entire pot!' },
  { key: 'mines', title: 'MINES', type: 'HOUSE', path: '/mines', img: '/assets/gamemodes/mines.png', icon: '/assets/icons/mines.svg', desc: 'Pick safe emerald tiles across a 5x5 grid while avoiding hidden creeper bombs. Cash out anytime!' },
  { key: 'roulette', title: 'ROULETTE', type: 'HOUSE', path: '/roulette', img: '/assets/gamemodes/roulette.png', icon: '/assets/icons/roulette.svg', desc: 'Bet on Green Totem (2x), Red Totem (2x), or Gold H (14x) on the live 15-slot multiplayer wheel.' },
  { key: 'coinflip', title: 'COINFLIP', type: 'PVP', path: '/coinflip', img: '/assets/gamemodes/coinflip.png', icon: '/assets/icons/coinflip.svg', desc: 'Create or join a 50/50 Fire vs Ice coinflip lobby against other players or a bot.' },
  { key: 'cases', title: 'CASES', type: 'PVP', path: '/cases', img: '/assets/gamemodes/cases.png', icon: '/assets/icons/cases.svg', desc: 'Unbox 35 authentic Minecraft cases from Farm Case to Dragon Case with up to 4 simultaneous reels.' },
  { key: 'jackpot', title: 'JACKPOT', type: 'PVP', path: '/jackpot', img: '/assets/gamemodes/jackpot.png', icon: '/assets/icons/jackpot.svg', desc: 'Deposit Gems into the shared pot. Your chance to win equals your share of the pot!' },
  { key: 'crash', title: 'CRASH', type: 'HOUSE', path: '/crash', img: '/assets/gamemodes/crash.png', icon: '/assets/icons/crash.svg', desc: 'Watch the rocket blast through the End Dimension as the multiplier climbs. Cash out before it explodes!' },
  { key: 'blackjack', title: 'BLACKJACK', type: 'HOUSE', path: '/blackjack', img: '/assets/gamemodes/blackjack.png', icon: '/assets/icons/blackjack.svg', desc: 'Classic Blackjack with Perfect Pairs & 21+3 side bets. Wins pay 1.9x, Blackjack pays 2.375x.' },
  { key: 'towers', title: 'TOWERS', type: 'HOUSE', path: '/towers', img: '/assets/gamemodes/towers.png', icon: '/assets/icons/towers.svg', desc: 'Climb 8 floors of hidden Emeralds & TNT on Easy, Medium, or Hard up to 5,904.90x with 3D flip & Auto-Path!' },
  { key: 'plinko', title: 'PLINKO', type: 'HOUSE', path: '/plinko', img: '/assets/gamemodes/plinko.png', icon: '/assets/icons/plinko.svg', desc: 'Drop multiple glowing balls down an 8, 12, or 16 row Plinko pyramid with 9 risk matrices up to 979x!' },
  { key: 'duels', title: 'DICE DUELS', type: 'PVP', path: '/duels', img: '/assets/gamemodes/duels.png', icon: '/assets/icons/duels.svg', desc: 'Battle 2–5 players (or call bots!) in live 4-digit slot-reel dice duels (00.00–99.99). Highest roll wins the pot!' },
  { key: 'chicken', title: 'CHICKEN', type: 'HOUSE', path: '/chicken', img: '/assets/gamemodes/chicken.png', icon: '/assets/icons/chicken.svg', desc: 'Cross a busy 2D Canvas highway lane by lane past 56 speeding cars across 4 difficulties up to 181,060x!' },
  { key: 'upgrader', title: 'UPGRADER', type: 'HOUSE', path: '/upgrader', img: '/assets/gamemodes/upgrader.png', icon: '/assets/icons/upgrader.svg', desc: 'Spin the 60-tick target wheel from 1.10x to 1,000x with silky easing, Auto-Bet & 94% RTP!' },
  { key: 'slider', title: 'SLIDER', type: 'HOUSE', path: '/slider', img: '/assets/gamemodes/slider.png', icon: '/assets/icons/slider.svg', desc: 'Classic 0.00–100.00 Over/Under slider with instant Flip, smooth cubic-ease marker and 95% RTP.' },
  { key: 'rps', title: 'RPS', type: 'PVP', path: '/rps', img: '/assets/gamemodes/rps.png', icon: '/assets/icons/rps.svg', desc: '1v1 Best-of-Three pixel-hand Rock Paper Scissors showdown against players or bots. First to 2 wins 1.88x!' },
  { key: 'keno', title: 'KENO', type: 'HOUSE', path: '/keno', img: '/assets/gamemodes/keno.png', icon: '/assets/icons/keno.svg', desc: 'Pick 1–10 numbers on the 8×5 grid (1–40) with Low/Medium/High risk payouts up to 50,000x!' },
  { key: 'pool', title: '8-BALL POOL', type: 'PVP', path: '/pool', img: '/assets/gamemodes/pool.png', icon: '/assets/icons/pool.svg', desc: 'Real 3D-spin 8-Ball Pool with ghostball aiming, ball-in-hand & called 8-ball pockets! Play PvP or vs Bot for 1.88x.' },
  { key: 'russian-roulette', title: 'RUSSIAN ROULETTE', type: 'PVP', path: '/russian-roulette', img: '/assets/gamemodes/russian-roulette.png', icon: '/assets/icons/russian-roulette.svg', desc: '6 chambers, 1 live round & 1 Pass each. Face the barrel in animated Minecraft 1v1 duels for 1.88x!' },
  { key: 'uno', title: 'UNO', type: 'PVP', path: '/uno', img: '/assets/gamemodes/uno.png', icon: '/assets/icons/uno.svg', desc: 'Classic 1v1 108-card UNO with Skip, Reverse, +2 & Wild +4. Empty your hand first to claim 1.88x Gems!' },
  { key: 'moles', title: 'MOLES', type: 'HOUSE', path: '/moles', img: '/assets/gamemodes/moles.png', icon: '/assets/icons/moles.svg', desc: 'Whack hidden pixel moles across 7 holes & 8 climbing levels up to 1,000x with hotkeys 1–7, R & C!' },
  { key: 'slide', title: 'SLIDE', type: 'HOUSE', path: '/slide', img: '/assets/gamemodes/slide.png', icon: '/assets/icons/slide.svg', desc: 'Set your target multiplier (1.01x–1,000x) and glide the 41-card strip to beat the line for 94% RTP!' },
];
