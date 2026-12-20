import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CONFIG } from './config.js';
import { deriveAesKey, aesEncryptJson, aesDecryptJson } from './security.js';

const AES_KEY = deriveAesKey(CONFIG.DB_ENC_KEY);
const ENC_PATH = path.join(CONFIG.DATA_DIR, 'db.enc');
const LEGACY_JSON_PATH = path.join(CONFIG.DATA_DIR, 'db.json');

const DISK_DEBOUNCE_MS = 350;
const HF_SYNC_DEBOUNCE_MS = 20_000;

let diskTimer = null;
let hfTimer = null;
let diskWriteChain = Promise.resolve();
let hfUploadInFlight = false;
let hfDirty = false;
let latestGetter = null;

function hasHfSync() {
  return Boolean(CONFIG.HF_TOKEN && CONFIG.HF_DATASET_REPO);
}

async function fetchRemoteEncryptedBuffer() {
  if (!hasHfSync()) return null;
  const repo = CONFIG.HF_DATASET_REPO.replace(/^\/+|\/+$/g, '');
  const url = `https://huggingface.co/datasets/${repo}/resolve/main/db.enc`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${CONFIG.HF_TOKEN}` },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const arrBuf = await res.arrayBuffer();
    return Buffer.from(arrBuf);
  } catch (err) {
    console.warn(`[Storage] Remote HF dataset pull skipped: ${err?.message || err}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function pushRemoteEncryptedBuffer(encBuf) {
  if (!hasHfSync() || !Buffer.isBuffer(encBuf)) return false;
  const repo = CONFIG.HF_DATASET_REPO.replace(/^\/+|\/+$/g, '');
  const url = `https://huggingface.co/api/datasets/${repo}/commit/main`;
  const ndjson =
    JSON.stringify({
      key: 'header',
      value: { summary: `Encrypted DB sync ${new Date().toISOString()}` },
    }) +
    '\n' +
    JSON.stringify({
      key: 'file',
      value: {
        content: encBuf.toString('base64'),
        path: 'db.enc',
        encoding: 'base64',
      },
    }) +
    '\n';

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CONFIG.HF_TOKEN}`,
        'Content-Type': 'application/x-ndjson',
      },
      body: ndjson,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.warn(`[Storage] Remote HF sync failed (${res.status}): ${txt.slice(0, 180)}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[Storage] Remote HF sync error: ${err?.message || err}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadEncryptedState() {
  fs.mkdirSync(CONFIG.DATA_DIR, { recursive: true });

  let localData = null;
  let localSavedAt = 0;

  // 1) Try local encrypted db.enc
  if (fs.existsSync(ENC_PATH)) {
    try {
      const buf = await fsp.readFile(ENC_PATH);
      const parsed = aesDecryptJson(buf, AES_KEY);
      if (parsed && typeof parsed === 'object') {
        localData = parsed;
        localSavedAt = Number(parsed._savedAt || 0);
      }
    } catch (err) {
      console.warn(`[Storage] Failed to decrypt local db.enc: ${err?.message || err}`);
    }
  }

  // 2) Seamless one-time migration from legacy plaintext db.json (then remove plaintext!)
  if (!localData && fs.existsSync(LEGACY_JSON_PATH)) {
    try {
      const parsed = JSON.parse(await fsp.readFile(LEGACY_JSON_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        localData = parsed;
        localSavedAt = Number(parsed._savedAt || Date.now());
        const encBuf = aesEncryptJson({ ...localData, _savedAt: localSavedAt }, AES_KEY);
        const tmp = `${ENC_PATH}.tmp`;
        await fsp.writeFile(tmp, encBuf, { mode: 0o600 });
        await fsp.rename(tmp, ENC_PATH);
        await fsp.unlink(LEGACY_JSON_PATH).catch(() => {});
        console.log('[Storage] Migrated legacy plaintext db.json -> AES-256-GCM db.enc and removed plaintext.');
      }
    } catch (err) {
      console.warn(`[Storage] Legacy db.json migration error: ${err?.message || err}`);
    }
  }

  // 3) Pull encrypted snapshot from Private Hugging Face Dataset (if configured)
  if (hasHfSync()) {
    const remoteBuf = await fetchRemoteEncryptedBuffer();
    if (remoteBuf) {
      try {
        const remoteData = aesDecryptJson(remoteBuf, AES_KEY);
        const remoteSavedAt = Number(remoteData?._savedAt || 0);
        if (remoteData && typeof remoteData === 'object' && (!localData || remoteSavedAt >= localSavedAt)) {
          localData = remoteData;
          // Mirror newest remote snapshot locally
          const tmp = `${ENC_PATH}.tmp`;
          await fsp.writeFile(tmp, remoteBuf, { mode: 0o600 });
          await fsp.rename(tmp, ENC_PATH);
          console.log('[Storage] Hydrated latest AES-256-GCM DB from private Hugging Face dataset.');
        }
      } catch (err) {
        console.warn(`[Storage] Remote HF db.enc decrypt failed: ${err?.message || err}`);
      }
    }
  }

  // Always remove any leftover plaintext db.json if db.enc exists
  if (fs.existsSync(ENC_PATH) && fs.existsSync(LEGACY_JSON_PATH)) {
    await fsp.unlink(LEGACY_JSON_PATH).catch(() => {});
  }

  return localData;
}

export function loadEncryptedStateSync() {
  fs.mkdirSync(CONFIG.DATA_DIR, { recursive: true });
  if (fs.existsSync(ENC_PATH)) {
    try {
      return aesDecryptJson(fs.readFileSync(ENC_PATH), AES_KEY);
    } catch {
      return null;
    }
  }
  if (fs.existsSync(LEGACY_JSON_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(LEGACY_JSON_PATH, 'utf8'));
      const encBuf = aesEncryptJson({ ...parsed, _savedAt: Date.now() }, AES_KEY);
      const tmp = `${ENC_PATH}.tmp`;
      fs.writeFileSync(tmp, encBuf, { mode: 0o600 });
      fs.renameSync(tmp, ENC_PATH);
      try {
        fs.unlinkSync(LEGACY_JSON_PATH);
      } catch {
        // ignore
      }
      return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

async function writeEncryptedDiskAtomic(state) {
  if (!state) return null;
  state._savedAt = Date.now();
  const encBuf = aesEncryptJson(state, AES_KEY);
  await fsp.mkdir(CONFIG.DATA_DIR, { recursive: true });
  const tmp = `${ENC_PATH}.tmp`;
  await fsp.writeFile(tmp, encBuf, { mode: 0o600 });
  await fsp.rename(tmp, ENC_PATH);
  return encBuf;
}

function triggerHfSyncLater() {
  if (!hasHfSync()) return;
  hfDirty = true;
  if (hfTimer) return;
  hfTimer = setTimeout(async () => {
    hfTimer = null;
    if (!hfDirty || hfUploadInFlight || !latestGetter) return;
    const state = latestGetter();
    if (!state) return;
    hfUploadInFlight = true;
    hfDirty = false;
    try {
      const encBuf = aesEncryptJson({ ...state, _savedAt: Date.now() }, AES_KEY);
      await pushRemoteEncryptedBuffer(encBuf);
    } finally {
      hfUploadInFlight = false;
      if (hfDirty) triggerHfSyncLater();
    }
  }, HF_SYNC_DEBOUNCE_MS);
  if (hfTimer.unref) hfTimer.unref();
}

export function scheduleEncryptedSave(stateGetter) {
  latestGetter = stateGetter;
  if (diskTimer) clearTimeout(diskTimer);
  diskTimer = setTimeout(() => {
    diskTimer = null;
    const state = stateGetter();
    if (!state) return;
    diskWriteChain = diskWriteChain
      .then(() => writeEncryptedDiskAtomic(state))
      .catch((err) => console.error('[Storage] Async disk save failed:', err?.message || err));
  }, DISK_DEBOUNCE_MS);
  if (diskTimer.unref) diskTimer.unref();
  triggerHfSyncLater();
}

export async function flushEncryptedSave(state, { pushRemote = true } = {}) {
  if (diskTimer) {
    clearTimeout(diskTimer);
    diskTimer = null;
  }
  if (hfTimer) {
    clearTimeout(hfTimer);
    hfTimer = null;
  }
  if (!state) return;
  let encBuf = null;
  diskWriteChain = diskWriteChain.then(async () => {
    encBuf = await writeEncryptedDiskAtomic(state);
  });
  await diskWriteChain;
  if (pushRemote && hasHfSync() && encBuf) {
    hfDirty = false;
    await pushRemoteEncryptedBuffer(encBuf);
  }
}

export function flushEncryptedSaveSync(state) {
  if (diskTimer) {
    clearTimeout(diskTimer);
    diskTimer = null;
  }
  if (!state) return;
  state._savedAt = Date.now();
  const encBuf = aesEncryptJson(state, AES_KEY);
  fs.mkdirSync(CONFIG.DATA_DIR, { recursive: true });
  const tmp = `${ENC_PATH}.tmp`;
  fs.writeFileSync(tmp, encBuf, { mode: 0o600 });
  fs.renameSync(tmp, ENC_PATH);
}

export function getEncryptedDbPath() {
  return ENC_PATH;
}
