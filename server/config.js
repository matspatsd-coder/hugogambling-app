import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.RENDER || process.env.SPACE_ID || process.env.HF_SPACE_ID || process.env.SPACE_HOST);

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');

const LOCAL_SECRETS_PATH = path.join(DATA_DIR, '.local-secrets.json');

function randHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randPassword(len = 24) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function loadOrBootstrapSecrets() {
  const envSecrets = {
    DB_ENC_KEY: (process.env.DB_ENC_KEY || '').trim(),
    JWT_SECRET: (process.env.JWT_SECRET || '').trim(),
    FP_HMAC_SECRET: (process.env.FP_HMAC_SECRET || '').trim(),
    ADMIN_SECRET_PATH: (process.env.ADMIN_SECRET_PATH || '').trim(),
    ADMIN_PASSWORD_HASH: (process.env.ADMIN_PASSWORD_HASH || '').trim(),
    ADMIN_MASTER_KEY: (process.env.ADMIN_MASTER_KEY || '').trim(),
    MC_BRIDGE_SECRET: (process.env.MC_BRIDGE_SECRET || '').trim(),
  };

  if (IS_PROD) {
    const missing = Object.entries(envSecrets)
      .filter(([, v]) => !v)
      .map(([k]) => k);
    if (missing.length > 0) {
      console.warn(
        `[Security] Production env vars missing (${missing.join(', ')}) — generating strong ephemeral 256-bit fallbacks for this runtime.`
      );
    }
    return {
      DB_ENC_KEY: envSecrets.DB_ENC_KEY || randHex(32),
      JWT_SECRET: envSecrets.JWT_SECRET || randHex(32),
      FP_HMAC_SECRET: envSecrets.FP_HMAC_SECRET || randHex(32),
      ADMIN_SECRET_PATH: envSecrets.ADMIN_SECRET_PATH || randHex(20),
      ADMIN_PASSWORD_HASH:
        envSecrets.ADMIN_PASSWORD_HASH || bcrypt.hashSync(randPassword(32), 12),
      ADMIN_MASTER_KEY: envSecrets.ADMIN_MASTER_KEY || randHex(32),
      MC_BRIDGE_SECRET: envSecrets.MC_BRIDGE_SECRET || randHex(24),
      localSecretsFile: null,
    };
  }

  // Local development: persist strong generated secrets once outside public/ (excluded from .dockerignore & deploys)
  let stored = {};
  try {
    if (fs.existsSync(LOCAL_SECRETS_PATH)) {
      stored = JSON.parse(fs.readFileSync(LOCAL_SECRETS_PATH, 'utf8')) || {};
    }
  } catch {
    stored = {};
  }

  let dirty = false;
  if (!stored.DB_ENC_KEY) {
    stored.DB_ENC_KEY = randHex(32);
    dirty = true;
  }
  if (!stored.JWT_SECRET) {
    stored.JWT_SECRET = randHex(32);
    dirty = true;
  }
  if (!stored.FP_HMAC_SECRET) {
    stored.FP_HMAC_SECRET = randHex(32);
    dirty = true;
  }
  if (!stored.ADMIN_SECRET_PATH) {
    stored.ADMIN_SECRET_PATH = randHex(16);
    dirty = true;
  }
  if (!stored.ADMIN_PASSWORD_HASH) {
    const devPw = randPassword(22);
    stored.DEV_VAULT_PASSWORD_PLAIN = devPw;
    stored.ADMIN_PASSWORD_HASH = bcrypt.hashSync(devPw, 10);
    dirty = true;
  }
  if (!stored.ADMIN_MASTER_KEY) {
    stored.ADMIN_MASTER_KEY = randHex(32);
    dirty = true;
  }
  if (!stored.MC_BRIDGE_SECRET) {
    stored.MC_BRIDGE_SECRET = randHex(24);
    dirty = true;
  }

  if (dirty) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_SECRETS_PATH, JSON.stringify(stored, null, 2), { mode: 0o600 });
  }

  return {
    DB_ENC_KEY: envSecrets.DB_ENC_KEY || stored.DB_ENC_KEY,
    JWT_SECRET: envSecrets.JWT_SECRET || stored.JWT_SECRET,
    FP_HMAC_SECRET: envSecrets.FP_HMAC_SECRET || stored.FP_HMAC_SECRET,
    ADMIN_SECRET_PATH: envSecrets.ADMIN_SECRET_PATH || stored.ADMIN_SECRET_PATH,
    ADMIN_PASSWORD_HASH: envSecrets.ADMIN_PASSWORD_HASH || stored.ADMIN_PASSWORD_HASH,
    ADMIN_MASTER_KEY: envSecrets.ADMIN_MASTER_KEY || stored.ADMIN_MASTER_KEY,
    MC_BRIDGE_SECRET: envSecrets.MC_BRIDGE_SECRET || stored.MC_BRIDGE_SECRET,
    localSecretsFile: LOCAL_SECRETS_PATH,
  };
}

const SECRETS = loadOrBootstrapSecrets();

function parseAllowedOrigins() {
  const defaults = [
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:7860',
    'http://127.0.0.1:7860',
    'https://huggingface.co',
  ];
  const extra = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.SPACE_HOST) {
    extra.push(`https://${String(process.env.SPACE_HOST).replace(/^https?:\/\//, '')}`);
  }
  if (process.env.RENDER_EXTERNAL_URL) {
    extra.push(String(process.env.RENDER_EXTERNAL_URL).replace(/\/+$/, ''));
  }
  return new Set([...defaults, ...extra]);
}

const TEST_PHASE = process.env.TEST_PHASE !== 'false';
const GUEST_START_BALANCE = Math.max(
  0,
  Math.floor(Number(process.env.GUEST_START_BALANCE ?? 100_000_000_000))
);
const OWNER_START_BALANCE = Math.max(
  0,
  Math.floor(Number(process.env.OWNER_START_BALANCE ?? 100_000_000_000))
);
const TEST_MODE_EXCLUDE_LEADERBOARD = process.env.TEST_MODE_EXCLUDE_LEADERBOARD !== 'false';

export const CONFIG = {
  IS_PROD,
  DATA_DIR,
  LOCAL_SECRETS_PATH: SECRETS.localSecretsFile,
  PORT: Number(process.env.PORT || (IS_PROD ? 7860 : 3001)),
  TRUST_PROXY: true,

  // Cryptographic secrets (zero hardcoded weak secrets)
  DB_ENC_KEY: SECRETS.DB_ENC_KEY,
  JWT_SECRET: SECRETS.JWT_SECRET,
  FP_HMAC_SECRET: SECRETS.FP_HMAC_SECRET,
  ADMIN_SECRET_PATH: SECRETS.ADMIN_SECRET_PATH,
  ADMIN_PASSWORD_HASH: SECRETS.ADMIN_PASSWORD_HASH,
  ADMIN_MASTER_KEY: SECRETS.ADMIN_MASTER_KEY,
  MC_BRIDGE_SECRET: SECRETS.MC_BRIDGE_SECRET,

  // Hugging Face Private Dataset persistent encrypted DB sync
  HF_TOKEN: (process.env.HF_TOKEN || '').trim(),
  HF_DATASET_REPO: (process.env.HF_DATASET_REPO || '').trim(),

  // Cloud Test-Phase & Economy Controls (1-env-var switchable to mainnet!)
  TEST_PHASE,
  GUEST_START_BALANCE,
  OWNER_START_BALANCE,
  TEST_MODE_EXCLUDE_LEADERBOARD,
  ALLOW_SIMULATED_MC_DEPOSIT: false,

  ALLOWED_ORIGINS: parseAllowedOrigins(),
  SITE_NAME: 'HugoGambling',
  DISCORD_URL: 'https://discord.gg/hugogambling',

  // 100% Minecraft In-Game Economy — HugoSMP Only (Zero Crypto / Zero Fiat / Zero DonutSMP)
  MINECRAFT_SERVERS: [
    {
      id: 'hugosmp',
      name: 'HUGOSMP',
      displayName: 'HugoSMP',
      serverIp: 'play.hugosmp.net',
      botName: 'HugoBank',
      icon: '/assets/icons/hugosmp.png',
      moneyPerMillionGems: 1_000_000,
      minDepositMoney: 100,
      minWithdrawGems: 1_000,
      maxWithdrawGems: Number.MAX_SAFE_INTEGER,
      botOnline: true,
      depositBonusPercent: 0,
      currencyLabel: 'HugoSMP $',
    },
  ],
  GAME_CONFIG: {
    CRASH_WAIT_MS: 10000,
    ROULETTE_BET_MS: 10000,
    ROULETTE_ROLL_MS: 5000,
    JACKPOT_BET_MS: 30000,
    JACKPOT_ROLL_MS: 5000,
    RAIN_INTERVAL_MS: 30 * 60 * 1000,
    RAIN_BASE_POOL: 25_000,
    MIN_BET: 10,
    MAX_BET: Number.MAX_SAFE_INTEGER,
  },
};

export function isOriginAllowed(origin) {
  if (!origin) return true; // Same-origin or server-to-server requests without Origin header
  if (CONFIG.ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.(hf\.space|onrender\.com)$/i.test(origin)) return true;
  if (!CONFIG.IS_PROD && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return false;
}

export function mcMoneyToGems(serverCfg, mcMoney) {
  return Math.floor((Number(mcMoney) / serverCfg.moneyPerMillionGems) * 1_000_000);
}

export function gemsToMcMoney(serverCfg, gems) {
  return Math.floor((Number(gems) / 1_000_000) * serverCfg.moneyPerMillionGems);
}
