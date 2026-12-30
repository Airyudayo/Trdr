const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { BrowserWindow, session, net } = require('electron');
const { patchTetrioClient } = require('./client-patcher');
const { readReplay } = require('./replay');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function isAllowedTetrioUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && (u.hostname === 'tetr.io' || u.hostname.endsWith('.tetr.io'));
  } catch {
    return false;
  }
}

const MAX_ENGINE_BACKUPS = 2; // keep at most 2 old backups + 1 active engine (3 versions total)

function extractEngineHv(gameKey) {
  const s = String(gameKey || '');
  const m = s.match(/[?&]hv=([^&]+)/i);
  return m ? m[1] : '';
}

function extractEngineBackupTag(gameKey) {
  const hv = extractEngineHv(gameKey);
  const datePart = hv.match(/(\d{8}T\d{6})/);
  if (datePart) return datePart[1];
  const clean = hv.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 32);
  return clean || String(Date.now());
}

async function parseBackupTimestamp(dirPath, dirName) {
  try {
    const raw = await fs.readFile(path.join(dirPath, 'manifest.json'), 'utf8');
    const m = JSON.parse(raw);
    const hv = extractEngineHv(m?.game);
    const dm = hv.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
    if (dm) {
      return Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +dm[4], +dm[5], +dm[6]);
    }
    const created = Date.parse(m?.created || '');
    if (Number.isFinite(created) && created > 0) return created;
  } catch { }
  const nm = dirName.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (nm) {
    return Date.UTC(+nm[1], +nm[2] - 1, +nm[3], +nm[4], +nm[5], +nm[6]);
  }
  try {
    const st = await fs.stat(dirPath);
    return st.mtimeMs || 0;
  } catch {
    return 0;
  }
}

async function pruneEngineBackups(absCache, maxBackups = MAX_ENGINE_BACKUPS) {
  const parent = path.dirname(absCache);
  const prefix = `${path.basename(absCache)}-backup-`;
  let entries;
  try {
    entries = await fs.readdir(parent, { withFileTypes: true });
  } catch {
    return [];
  }
  const backups = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || !ent.name.startsWith(prefix)) continue;
    const fullPath = path.join(parent, ent.name);
    const ts = await parseBackupTimestamp(fullPath, ent.name);
    backups.push({ name: ent.name, path: fullPath, ts });
  }
  // Newest first
  backups.sort((a, b) => b.ts - a.ts || b.name.localeCompare(a.name));
  const removed = [];
  for (let i = maxBackups; i < backups.length; i++) {
    try {
      await fs.rm(backups[i].path, { recursive: true, force: true });
      removed.push(backups[i].path);
    } catch { }
  }
  return removed;
}

async function listEngineBackups(cacheDir) {
  const absCache = path.resolve(cacheDir);
  const parent = path.dirname(absCache);
  const prefix = `${path.basename(absCache)}-backup-`;
  let entries;
  try {
    entries = await fs.readdir(parent, { withFileTypes: true });
  } catch {
    return [];
  }
  const backups = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || !ent.name.startsWith(prefix)) continue;
    const fullPath = path.join(parent, ent.name);
    let manifest;
    try {
      manifest = JSON.parse(await fs.readFile(path.join(fullPath, 'manifest.json'), 'utf8'));
      await fs.access(path.join(fullPath, 'objects'));
    } catch {
      continue;
    }
    const version = extractEngineHv(manifest?.game) || ent.name.slice(prefix.length);
    const ts = await parseBackupTimestamp(fullPath, ent.name);
    backups.push({ name: ent.name, version, ts });
  }
  backups.sort((a, b) => b.ts - a.ts || b.name.localeCompare(a.name));
  return backups;
}

async function rollbackEngine(cacheDir, backupName = null) {
  const absCache = path.resolve(cacheDir);
  const parent = path.dirname(absCache);
  const prefix = `${path.basename(absCache)}-backup-`;
  const backups = await listEngineBackups(absCache);
  if (!backups.length) {
    throw new Error('No engine backup found.');
  }
  const target = backupName
    ? backups.find((b) => b.name === backupName)
    : backups[0];
  if (!target || !target.name.startsWith(prefix) || path.basename(target.name) !== target.name) {
    throw new Error('Selected engine backup not found.');
  }
  const backupDir = path.join(parent, target.name);
  const targetManifest = await validatePreparedClient(backupDir);

  await fs.mkdir(absCache, { recursive: true });
  const dstObjects = path.join(absCache, 'objects');
  const dstManifest = path.join(absCache, 'manifest.json');
  const srcObjects = path.join(backupDir, 'objects');
  const srcManifest = path.join(backupDir, 'manifest.json');

  // Read current active version so we can swap it into a backup folder (preserving ability to switch back)
  let prevManifestRaw = null;
  let prevGameKey = '';
  try {
    prevManifestRaw = await fs.readFile(dstManifest, 'utf8');
    prevGameKey = JSON.parse(prevManifestRaw)?.game || '';
  } catch { }
  const prevObjectsTmp = path.join(absCache, `.objects-rollback-prev-${Date.now()}`);
  let hadPrevObjects = false;
  try {
    await fs.rename(dstObjects, prevObjectsTmp);
    hadPrevObjects = true;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  try {
    await fs.rename(srcObjects, dstObjects);
    await fs.rename(srcManifest, dstManifest);
  } catch (err) {
    if (hadPrevObjects) {
      await fs.rm(dstObjects, { recursive: true, force: true }).catch(() => { });
      await fs.rename(prevObjectsTmp, dstObjects).catch(() => { });
    }
    throw err;
  }
  await fs.rm(backupDir, { recursive: true, force: true }).catch(() => { });

  // Save previous active build as a backup (unless identical to the target version)
  const prevHv = extractEngineHv(prevGameKey);
  const targetHv = extractEngineHv(targetManifest?.game);
  if (hadPrevObjects && prevManifestRaw && prevHv && prevHv !== targetHv) {
    const prevTag = extractEngineBackupTag(prevGameKey);
    const prevBackupDir = path.join(parent, `${path.basename(absCache)}-backup-${prevTag}`);
    try {
      const exists = await fs.access(prevBackupDir).then(() => true, () => false);
      if (!exists) {
        await fs.mkdir(prevBackupDir, { recursive: true });
        await fs.writeFile(path.join(prevBackupDir, 'manifest.json'), prevManifestRaw, 'utf8');
        await fs.rename(prevObjectsTmp, path.join(prevBackupDir, 'objects'));
      } else {
        await fs.rm(prevObjectsTmp, { recursive: true, force: true }).catch(() => { });
      }
    } catch {
      await fs.rm(prevObjectsTmp, { recursive: true, force: true }).catch(() => { });
    }
  } else if (hadPrevObjects) {
    await fs.rm(prevObjectsTmp, { recursive: true, force: true }).catch(() => { });
  }

  await pruneEngineBackups(absCache, MAX_ENGINE_BACKUPS);
  return {
    version: targetHv || target.version,
    backups: await listEngineBackups(absCache),
  };
}

async function validatePreparedClient(cacheDir) {
  const manifestPath = path.join(cacheDir, 'manifest.json');
  const raw = await fs.readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(raw);

  if (
    manifest.format !== 1 ||
    !manifest.entries ||
    typeof manifest.game !== 'string' ||
    !manifest.entries[manifest.game] ||
    !manifest.entries['GET https://tetr.io/']
  ) {
    throw new Error('Incomplete TETR.IO client cache.');
  }

  const checked = new Set();
  for (const [key, entry] of Object.entries(manifest.entries)) {
    if (!key.startsWith('GET ') || !isAllowedTetrioUrl(key.slice(4))) {
      throw new Error(`Invalid cached URL key: ${key}`);
    }
    if (checked.has(entry.hash)) continue;
    const body = await fs.readFile(path.join(cacheDir, 'objects', entry.hash));
    if (sha256(body) !== entry.hash) {
      throw new Error(`Corrupt cached object: ${entry.hash}`);
    }
    checked.add(entry.hash);
  }

  const gameEntry = manifest.entries[manifest.game];
  const gameSource = await fs.readFile(path.join(cacheDir, 'objects', gameEntry.hash), 'utf8');
  patchTetrioClient(gameSource);
  return manifest;
}

async function hasPreparedClient(cacheDir) {
  try {
    await validatePreparedClient(cacheDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Downloads and caches TETR.IO's web client into cacheDir using a hidden Electron BrowserWindow.
 * Optionally loads a replay file so all audio/skin/background assets needed by that replay are cached.
 */
async function prepareClient({ cacheDir, replayPath = null, onProgress = () => { } }) {
  const absCache = path.resolve(cacheDir);
  await fs.mkdir(path.dirname(absCache), { recursive: true });
  const staging = await fs.mkdtemp(path.join(path.dirname(absCache), '.prepare-tetrio-'));
  const objectsDir = path.join(staging, 'objects');
  await fs.mkdir(objectsDir, { recursive: true });

  const manifest = {
    format: 1,
    created: new Date().toISOString(),
    game: 'GET https://tetr.io/js/tetrio.js',
    entries: {},
  };

  let bytesDownloaded = 0;
  let filesCount = 0;

  async function saveAsset(url, bodyBuffer, contentType, status = 200) {
    if (status !== 200 || !isAllowedTetrioUrl(url)) return;
    const hash = sha256(bodyBuffer);
    await fs.writeFile(path.join(objectsDir, hash), bodyBuffer);
    const key = `GET ${url}`;
    if (!manifest.entries[key]) {
      bytesDownloaded += bodyBuffer.length;
      filesCount++;
    }
    manifest.entries[key] = {
      hash,
      status,
      type: contentType || 'application/octet-stream',
    };
  }

  const setupPartition = `tetrio-setup-${Date.now()}`;
  const ses = session.fromPartition(setupPartition, { cache: false });

  // Block WebSockets during setup
  ses.webRequest.onBeforeRequest({ urls: ['wss://*/*', 'ws://*/*'] }, (_details, cb) => {
    cb({ cancel: true });
  });

  // Intercept and cache all https://tetr.io/* GET requests using Node fetch / net
  const { net } = require('electron');
  ses.protocol.handle('https', async (request) => {
    const url = request.url;
    if (!isAllowedTetrioUrl(url)) {
      return new Response('Blocked', { status: 403 });
    }

    const res = await net.fetch(url, {
      method: request.method,
      bypassCustomProtocolHandlers: true,
    });
    const status = res.status;
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);

    if (request.method === 'GET' && status === 200) {
      const parsed = new URL(url);
      if (parsed.pathname === '/js/tetrio.js') {
        manifest.game = `GET ${url}`;
        await saveAsset(url, buf, 'application/javascript', 200);
        const patched = patchTetrioClient(buf.toString('utf8'));
        onProgress({ stage: 'Patched TETR.IO engine', progress: 0.25, files: filesCount, bytes: bytesDownloaded });
        return new Response(patched, {
          status: 200,
          headers: { 'content-type': 'application/javascript', 'access-control-allow-origin': '*' },
        });
      }
      await saveAsset(url, buf, contentType, status);
      onProgress({ stage: `Downloading assets (${filesCount} files)`, progress: Math.min(0.6, 0.1 + filesCount * 0.005), files: filesCount, bytes: bytesDownloaded });
    }

    const headers = new Headers(res.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(buf, { status, headers });
  });

  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    webPreferences: {
      session: ses,
      contextIsolation: false,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  try {
    onProgress({ stage: 'Connecting to https://tetr.io...', progress: 0.05, files: 0, bytes: 0 });
    win.webContents.on('dom-ready', () => {
      win.webContents.executeJavaScript('window.__offlineMode = true;').catch(() => { });
    });

    await win.loadURL('https://tetr.io/');
    onProgress({ stage: 'Initializing TETR.IO client...', progress: 0.35, files: filesCount, bytes: bytesDownloaded });

    // Wait for DEVHOOK_LOAD_REPLAY_RAW and click #entry_button if visible
    for (let i = 0; i < 90; i++) {
      const ready = await win.webContents.executeJavaScript(`(() => {
        const btn = document.getElementById('entry_button');
        if (btn && btn.offsetParent !== null) btn.click();
        const preload = document.getElementById('preload');
        return typeof window.DEVHOOK_LOAD_REPLAY_RAW === 'function' &&
          preload && preload.classList.contains('ready') && preload.classList.contains('hidden');
      })()`);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    onProgress({ stage: 'Caching textures, fonts & audio...', progress: 0.65, files: filesCount, bytes: bytesDownloaded });

    if (replayPath) {
      const parsedReplay = await readReplay(replayPath);
      const rawJson = JSON.stringify({ ...parsedReplay.replay, id: null, shortid: null });
      const filename = parsedReplay.singleplayer ? 'input.ttr' : 'input.ttrm';
      await win.webContents.executeJavaScript(`(() => {
        const data = new DataTransfer();
        data.items.add(new File([${JSON.stringify(rawJson)}], ${JSON.stringify(filename)}, { type: 'application/json' }));
        document.getElementById('menus').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));
      })()`);

      const selector = parsedReplay.singleplayer ? '#watchreplay_results' : '#multilog .multilog_result';
      for (let i = 0; i < 30; i++) {
        const clicked = await win.webContents.executeJavaScript(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (el) { el.click(); return true; }
          return false;
        })()`);
        if (clicked) break;
        await new Promise((r) => setTimeout(r, 300));
      }

      // Let replay start briefly so BGM/SFX assets get fetched
      await new Promise((r) => setTimeout(r, 4000));
    } else {
      await new Promise((r) => setTimeout(r, 2500));
    }

    onProgress({ stage: 'Finalizing local cache...', progress: 0.9, files: filesCount, bytes: bytesDownloaded });
    // Pre-cache seasonal snow backgrounds (/res/bg/snowbgs/1..16.jpg) and Workshop Crafting assets
    const extraStaticUrls = [
      'https://tetr.io/res/bgm/cross-strike-dispatch.mp3',
      'https://tetr.io/res/elf-graphics.png',
      'https://tetr.io/res/frosty2023-snowcaps.png',
      'https://tetr.io/res/zenith-mods/elf.png',
      'https://tetr.io/res/zenith-mods/elf-back.png',
      'https://tetr.io/res/skins/board/generic/board.png?v=3',
      'https://tetr.io/res/skins/board/generic/queue.png',
      'https://tetr.io/res/skins/board/generic/grid.png',
      'https://tetr.io/res/skins/board/zenith/frosty/base.png',
      'https://tetr.io/res/skins/board/frosty2023/board.png',
      'https://tetr.io/res/skins/board/frosty2023/queue.png',
      'https://tetr.io/res/skins/board/frosty2023/grid.png',
      'https://tetr.io/res/skins/minos/tetrio.png',
      'https://tetr.io/res/crystal.png',
      'https://tetr.io/res/noise.gif',
    ];
    for (let bgIdx = 1; bgIdx <= 16; bgIdx++) {
      extraStaticUrls.push(`https://tetr.io/res/bg/snowbgs/${bgIdx}.jpg`);
    }
    for (const extraUrl of extraStaticUrls) {
      const extraKey = `GET ${extraUrl}`;
      if (manifest.entries[extraKey]) continue;
      try {
        const res = await net.fetch(extraUrl);
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const hash = sha256(buf);
          await fs.writeFile(path.join(objectsDir, hash), buf);
          manifest.entries[extraKey] = {
            hash,
            status: 200,
            type: res.headers.get('content-type') || 'application/octet-stream',
          };
        }
      } catch { }
    }
    // Preserve previously cached unversioned static media/background tiles (/res/panelsoil/, /res/bgm/, /res/sfx/, /res/bg/snowbgs/)
    // Skip versioned ?hv=... entries so stale files from older TETR.IO builds are not carried forward.
    try {
      const prevManifest = JSON.parse(await fs.readFile(path.join(absCache, 'manifest.json'), 'utf8'));
      for (const [k, entry] of Object.entries(prevManifest?.entries || {})) {
        if (manifest.entries[k] || !entry?.hash) continue;
        if (k.includes('?hv=')) continue;
        if (!/\/res\/(panelsoil|bgm|sfx|bg\/snowbgs|skins\/board)\//.test(k)) continue;
        const srcObj = path.join(absCache, 'objects', entry.hash);
        const dstObj = path.join(objectsDir, entry.hash);
        try {
          await fs.copyFile(srcObj, dstObj);
          manifest.entries[k] = entry;
        } catch { }
      }
    } catch { }
    await fs.writeFile(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    await validatePreparedClient(staging);

    // Atomically update only objects/ and manifest.json so runtime dirs (custom-media, replays, preview-clips) survive.
    // Automatically back up the previous engine version when updating to a new build, keeping at most 2 old backups (3 total).
    let absExists = false;
    try {
      await fs.access(absCache);
      absExists = true;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    if (!absExists) {
      await fs.rename(staging, absCache);
    } else {
      let prevManifestRaw = null;
      let prevGameKey = '';
      try {
        prevManifestRaw = await fs.readFile(path.join(absCache, 'manifest.json'), 'utf8');
        prevGameKey = JSON.parse(prevManifestRaw)?.game || '';
      } catch { }
      const prevHv = extractEngineHv(prevGameKey);
      const newHv = extractEngineHv(manifest.game);
      const shouldBackupOld = Boolean(prevManifestRaw && prevGameKey && prevHv && prevHv !== newHv);

      const dstObjects = path.join(absCache, 'objects');
      const oldObjects = path.join(absCache, `.objects-backup-${Date.now()}`);
      let hadOldObjects = false;
      try {
        await fs.rename(dstObjects, oldObjects);
        hadOldObjects = true;
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      try {
        await fs.rename(objectsDir, dstObjects);
        await fs.rename(path.join(staging, 'manifest.json'), path.join(absCache, 'manifest.json'));
      } catch (err) {
        if (hadOldObjects) {
          await fs.rm(dstObjects, { recursive: true, force: true }).catch(() => { });
          await fs.rename(oldObjects, dstObjects).catch(() => { });
        }
        throw err;
      }
      if (hadOldObjects) {
        let movedToBackup = false;
        if (shouldBackupOld) {
          const backupTag = extractEngineBackupTag(prevGameKey);
          const backupDir = path.join(path.dirname(absCache), `${path.basename(absCache)}-backup-${backupTag}`);
          try {
            const exists = await fs.access(backupDir).then(() => true, () => false);
            if (!exists) {
              await fs.mkdir(backupDir, { recursive: true });
              await fs.writeFile(path.join(backupDir, 'manifest.json'), prevManifestRaw, 'utf8');
              await fs.rename(oldObjects, path.join(backupDir, 'objects'));
              movedToBackup = true;
            }
          } catch { }
        }
        if (!movedToBackup) {
          await fs.rm(oldObjects, { recursive: true, force: true }).catch(() => { });
        }
      }
      await fs.rm(staging, { recursive: true, force: true }).catch(() => { });
      await pruneEngineBackups(absCache, MAX_ENGINE_BACKUPS);
    }
    await ensureFfmpeg(absCache, onProgress);

    onProgress({ stage: 'TETR.IO client ready!', progress: 1, files: filesCount, bytes: bytesDownloaded });
    return manifest;
  } finally {
    if (!win.isDestroyed()) win.destroy();
    await fs.rm(staging, { recursive: true, force: true }).catch(() => { });
  }
}

/**
 * Installs an offline-only HTTPS protocol handler on an Electron session serving from cacheDir.
 */
async function installOfflineClientProtocol(ses, cacheDir, { appearance = null, graphicsPreset = null, videoOverrides = null, customBackground = '' } = {}) {
  const manifest = await validatePreparedClient(cacheDir);
  const entries = new Map(Object.entries(manifest.entries));
  const byPath = new Map();
  for (const [key, entry] of entries) {
    const spaceIdx = key.indexOf(' ');
    const url = new URL(key.slice(spaceIdx + 1));
    byPath.set(`${key.slice(0, spaceIdx)} ${url.origin}${url.pathname}`, entry);
  }

  const bodyCache = new Map();
  async function getBody(entry) {
    if (!bodyCache.has(entry.hash)) {
      try {
        const buf = await fs.readFile(path.join(cacheDir, 'objects', entry.hash));
        bodyCache.set(entry.hash, buf);
      } catch (err) {
        if (err && err.code === 'ENOENT') return null;
        throw err;
      }
    }
    return bodyCache.get(entry.hash);
  }

  // Serialize manifest.json writes and limit concurrent live fetches to avoid rate-limits/races
  let manifestWriteChain = Promise.resolve();
  let manifestWriteScheduled = false;
  function scheduleManifestWrite() {
    if (manifestWriteScheduled) return;
    manifestWriteScheduled = true;
    manifestWriteChain = manifestWriteChain.then(async () => {
      await new Promise((r) => setTimeout(r, 150));
      manifestWriteScheduled = false;
      await fs.writeFile(path.join(cacheDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8').catch(() => { });
    });
  }

  const MAX_CONCURRENT_FETCHES = 6;
  let activeFetches = 0;
  const fetchQueue = [];
  const inflightFetches = new Map();
  // Fast offline circuit-breaker: if tetr.io / ch.tetr.io times out or is unreachable,
  // avoid stalling every uncached asset for tens of seconds during preview & render.
  let netOfflineUntil = 0;
  const isNetOffline = () => Date.now() < netOfflineUntil;
  const markNetOffline = (ms = 30000) => {
    netOfflineUntil = Math.max(netOfflineUntil, Date.now() + ms);
  };
  function withFetchSlot(fn) {
    return new Promise((resolve, reject) => {
      const run = () => {
        activeFetches++;
        Promise.resolve()
          .then(fn)
          .then(resolve, reject)
          .finally(() => {
            activeFetches--;
            const next = fetchQueue.shift();
            if (next) next();
          });
      };
      if (activeFetches < MAX_CONCURRENT_FETCHES) run();
      else fetchQueue.push(run);
    });
  }

  ses.webRequest.onBeforeRequest({ urls: ['wss://*/*', 'ws://*/*'] }, (_details, cb) => {
    cb({ cancel: true });
  });

  ses.protocol.handle('https', async (request) => {
    const url = new URL(request.url);
    if (!isAllowedTetrioUrl(request.url)) {
      return new Response('', { status: 403 });
    }

    // Custom background image (Customize tab): served in place of every regular TETR.IO background
    // (/res/bg/<n>.jpg; Quick Play's tower backgrounds live in /res/bg/zenith/ and are left alone)
    if (customBackground && request.method === 'GET' && /^\/res\/bg\/(?:snowbgs\/)?\d+\.jpg$/i.test(url.pathname)) {
      try {
        const body = await fs.readFile(customBackground);
        const ext = path.extname(customBackground).toLowerCase();
        const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        return new Response(body, { status: 200, headers: { 'content-type': type, 'access-control-allow-origin': '*' } });
      } catch { }
    }

    // Custom .tpse / Tetrio+ asset overrides
    if (request.method === 'GET' && appearance) {
      const exact = appearance.assets?.[url.pathname];
      if (exact) {
        return new Response(exact.body, {
          status: 200,
          headers: { 'content-type': exact.contentType, 'access-control-allow-origin': '*' },
        });
      }
      if (appearance.bgOverride && /^\/res\/bg\/(?:(?:snowbgs\/)?\d+|zenith\/[^/]+)\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname)) {
        return new Response(appearance.bgOverride.body, {
          status: 200,
          headers: { 'content-type': appearance.bgOverride.contentType, 'access-control-allow-origin': '*' },
        });
      }
      if (appearance.bgmOverride && /^\/res\/bgm\/.+\.(?:mp3|ogg|wav|flac)$/i.test(url.pathname)) {
        return new Response(appearance.bgmOverride.body, {
          status: 200,
          headers: { 'content-type': appearance.bgmOverride.contentType, 'access-control-allow-origin': '*' },
        });
      }
    }

    if (request.method === 'GET' && url.origin === 'https://tetr.io') {
      const resolveMatch = url.pathname.match(/^\/api\/users\/([^/]+)\/resolve$/);
      if (resolveMatch) {
        if (!isNetOffline()) {
          try {
            const target = decodeURIComponent(resolveMatch[1]).toLowerCase();
            const res = await net.fetch(`https://ch.tetr.io/api/users/${encodeURIComponent(target)}`, {
              bypassCustomProtocolHandlers: true,
              signal: AbortSignal.timeout(3000),
            });
            const data = res.ok ? await res.json() : null;
            if (data?.success && data?.data?._id) {
              return new Response(JSON.stringify({ success: true, _id: data.data._id }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              });
            }
            console.error('[client-cache] resolve failed:', res.status, target);
          } catch (err) {
            markNetOffline();
            console.warn('[client-cache] resolve offline/timeout:', err?.name || err?.message || err);
          }
        }
        return new Response(JSON.stringify({ success: false, error: 'User not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const userMatch = url.pathname.match(/^\/api\/users\/([^/]+)$/);
      if (userMatch) {
        if (!isNetOffline()) {
          try {
            const target = decodeURIComponent(userMatch[1]).toLowerCase();
            const [uRes, sRes] = await Promise.all([
              net.fetch(`https://ch.tetr.io/api/users/${encodeURIComponent(target)}`, {
                bypassCustomProtocolHandlers: true,
                signal: AbortSignal.timeout(3000),
              }),
              net.fetch(`https://ch.tetr.io/api/users/${encodeURIComponent(target)}/summaries`, {
                bypassCustomProtocolHandlers: true,
                signal: AbortSignal.timeout(3000),
              }),
            ]);
            const uJson = uRes.ok ? await uRes.json() : null;
            const sJson = sRes.ok ? await sRes.json() : null;
            if (uJson?.success && uJson?.data) {
              const u = uJson.data;
              const s = sJson?.success && sJson?.data ? sJson.data : {};
              const achList = Array.isArray(s.achievements) ? s.achievements : [];
              const featuredAchievements = Array.isArray(u.achievements)
                ? u.achievements
                  .map((item) => (typeof item === 'number' ? achList.find((a) => a.k === item) : item))
                  .filter(Boolean)
                : [];
              const payload = {
                success: true,
                user: {
                  ...u,
                  achievements: featuredAchievements,
                  friendCount: u.friend_count || 0,
                  oldusernames: u.oldusernames || [],
                  league: s.league || null,
                  records: {
                    '40l': s['40l'] || null,
                    blitz: s.blitz || null,
                    zenith: s.zenith || null,
                    zenithex: s.zenithex || null,
                  },
                },
              };
              return new Response(JSON.stringify(payload), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              });
            }
            console.error('[client-cache] user failed:', uRes.status, sRes.status, target);
          } catch (err) {
            markNetOffline();
            console.warn('[client-cache] user offline/timeout:', err?.name || err?.message || err);
          }
        }
        return new Response(JSON.stringify({ success: false, error: 'User not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.pathname.startsWith('/user-content/')) {
        if (isNetOffline()) return new Response('', { status: 404 });
        try {
          return await net.fetch(url.href, {
            bypassCustomProtocolHandlers: true,
            signal: AbortSignal.timeout(3000),
          });
        } catch {
          markNetOffline();
          return new Response('', { status: 404 });
        }
      }
    }

    const key = `${request.method} ${url.href}`;
    let entry = entries.get(key) || byPath.get(`${request.method} ${url.origin}${url.pathname}`);
    if (!entry && request.method === 'GET' && !isNetOffline()) {
      const fetchKey = url.href;
      if (!inflightFetches.has(fetchKey)) {
        inflightFetches.set(
          fetchKey,
          withFetchSlot(async () => {
            if (isNetOffline()) return null;
            const { net } = require('electron');
            const timeoutMs = url.pathname.startsWith('/api/') ? 2500 : 5000;
            try {
              const res = await net.fetch(url.href, {
                bypassCustomProtocolHandlers: true,
                signal: AbortSignal.timeout(timeoutMs),
              });
              if (res.status === 200) {
                const buf = Buffer.from(await res.arrayBuffer());
                const hash = sha256(buf);
                await fs.writeFile(path.join(cacheDir, 'objects', hash), buf);
                const type = res.headers.get('content-type') || 'application/octet-stream';
                const cachedEntry = { hash, status: 200, type };
                entries.set(key, cachedEntry);
                byPath.set(`${request.method} ${url.origin}${url.pathname}`, cachedEntry);
                bodyCache.set(hash, buf);
                manifest.entries[key] = cachedEntry;
                scheduleManifestWrite();
                return cachedEntry;
              }
              return null;
            } catch {
              markNetOffline();
              return null;
            }
          }).finally(() => {
            inflightFetches.delete(fetchKey);
          })
        );
      }
      entry = await inflightFetches.get(fetchKey);
    }
    if (!entry && request.method === 'GET' && /^\/res\/skins\/board\/frosty2023\/(board|queue|grid)\.png$/i.test(url.pathname)) {
      const fallbackName = url.pathname.split('/').pop().toLowerCase();
      entry = byPath.get(`GET https://tetr.io/res/skins/board/generic/${fallbackName}`) || null;
    }
    if (!entry) {
      return new Response('', { status: 404 });
    }

    let body = await getBody(entry);
    if (!body) {
      return new Response('', { status: 404 });
    }
    if (url.pathname === '/js/tetrio.js') {
      const patched = patchTetrioClient(body.toString('utf8'), { appearance, graphicsPreset, videoOverrides });
      body = Buffer.from(patched, 'utf8');
    }

    return new Response(body, {
      status: entry.status,
      headers: {
        'content-type': entry.type,
        'access-control-allow-origin': '*',
      },
    });
  });

  return manifest;
}

let cachedSystemFfmpeg = undefined;

function isRunnableFfmpeg(binPath) {
  try {
    execFileSync(binPath, ['-version'], {
      timeout: 5000,
      stdio: 'ignore',
      windowsHide: true,
    });
    return true;
  } catch {
    return false;
  }
}

function getCommonFfmpegDirs() {
  if (process.platform !== 'win32') return [];
  const dirs = [
    'C:\\ffmpeg\\bin',
    'C:\\Program Files\\ffmpeg\\bin',
    'C:\\Program Files (x86)\\ffmpeg\\bin',
  ];
  if (process.env.LOCALAPPDATA) {
    dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'));
  }
  dirs.push(path.join(process.env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin'));
  if (process.env.USERPROFILE) {
    dirs.push(path.join(process.env.USERPROFILE, 'scoop', 'shims'));
  }
  return dirs;
}

function findSystemFfmpeg() {
  if (cachedSystemFfmpeg && fsSync.existsSync(cachedSystemFfmpeg)) {
    return cachedSystemFfmpeg;
  }
  if (cachedSystemFfmpeg === null) {
    // Allow re-detection if the user installed FFmpeg since last check
    cachedSystemFfmpeg = undefined;
  }
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const searchDirs = [];
  const pathEnv = process.env.PATH || process.env.Path || '';
  for (const rawDir of pathEnv.split(path.delimiter)) {
    const dir = rawDir.trim().replace(/^"+|"+$/g, '');
    if (dir) searchDirs.push(dir);
  }
  searchDirs.push(...getCommonFfmpegDirs());

  const seen = new Set();
  for (const dir of searchDirs) {
    const candidate = path.join(dir, binName);
    const key = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fsSync.statSync(candidate).isFile() && isRunnableFfmpeg(candidate)) {
        cachedSystemFfmpeg = candidate;
        return candidate;
      }
    } catch { }
  }
  cachedSystemFfmpeg = null;
  return null;
}

function findFfmpegPath(cacheDir = null) {
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  if (process.resourcesPath) {
    const bundled = path.join(process.resourcesPath, 'bin', binName);
    if (fsSync.existsSync(bundled)) return bundled;
  }
  if (cacheDir) {
    const userBin = path.join(path.dirname(path.resolve(cacheDir)), 'bin', binName);
    if (fsSync.existsSync(userBin)) return userBin;
  }
  return findSystemFfmpeg();
}

function readZip64Extra(extraBuf, needUncomp, needComp, needLocalOff) {
  let pos = 0;
  let uncompSize = null;
  let compSize = null;
  let localHeaderOff = null;
  while (pos + 4 <= extraBuf.length) {
    const headerId = extraBuf.readUInt16LE(pos);
    const dataSize = extraBuf.readUInt16LE(pos + 2);
    if (headerId === 0x0001 && pos + 4 + dataSize <= extraBuf.length) {
      let off = pos + 4;
      const end = off + dataSize;
      if (needUncomp && off + 8 <= end) {
        uncompSize = Number(extraBuf.readBigUInt64LE(off));
        off += 8;
      }
      if (needComp && off + 8 <= end) {
        compSize = Number(extraBuf.readBigUInt64LE(off));
        off += 8;
      }
      if (needLocalOff && off + 8 <= end) {
        localHeaderOff = Number(extraBuf.readBigUInt64LE(off));
      }
      break;
    }
    pos += 4 + dataSize;
  }
  return { uncompSize, compSize, localHeaderOff };
}

function extractMemberFromZip(zipBuf, suffix) {
  let eocd = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('Invalid FFmpeg zip archive');
  let cdOffset = zipBuf.readUInt32LE(eocd + 16);
  let totalEntries = zipBuf.readUInt16LE(eocd + 10);
  if ((cdOffset === 0xffffffff || totalEntries === 0xffff) && eocd >= 20 && zipBuf.readUInt32LE(eocd - 20) === 0x07064b50) {
    const zip64EocdOff = Number(zipBuf.readBigUInt64LE(eocd - 12));
    if (zip64EocdOff + 56 <= zipBuf.length && zipBuf.readUInt32LE(zip64EocdOff) === 0x06064b50) {
      totalEntries = Number(zipBuf.readBigUInt64LE(zip64EocdOff + 32));
      cdOffset = Number(zipBuf.readBigUInt64LE(zip64EocdOff + 48));
    }
  }
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > zipBuf.length || zipBuf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(pos + 10);
    let compSize = zipBuf.readUInt32LE(pos + 20);
    const uncompSize = zipBuf.readUInt32LE(pos + 24);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    let localHeaderOff = zipBuf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen + extraLen > zipBuf.length) break;
    const name = zipBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    if (name.endsWith(suffix)) {
      if (compSize === 0xffffffff || localHeaderOff === 0xffffffff || uncompSize === 0xffffffff) {
        const extraBuf = zipBuf.subarray(pos + 46 + nameLen, pos + 46 + nameLen + extraLen);
        const z64 = readZip64Extra(
          extraBuf,
          uncompSize === 0xffffffff,
          compSize === 0xffffffff,
          localHeaderOff === 0xffffffff,
        );
        if (z64.compSize !== null) compSize = z64.compSize;
        if (z64.localHeaderOff !== null) localHeaderOff = z64.localHeaderOff;
      }
      if (localHeaderOff + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOff) !== 0x04034b50) {
        throw new Error('Corrupt local file header in FFmpeg archive');
      }
      const lNameLen = zipBuf.readUInt16LE(localHeaderOff + 26);
      const lExtraLen = zipBuf.readUInt16LE(localHeaderOff + 28);
      const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > zipBuf.length) {
        throw new Error('Truncated FFmpeg archive entry');
      }
      const compData = zipBuf.subarray(dataStart, dataStart + compSize);
      if (method === 0) return Buffer.from(compData);
      if (method === 8) return zlib.inflateRawSync(compData);
      throw new Error(`Unsupported zip compression method: ${method}`);
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`Could not find ${suffix} in FFmpeg archive`);
}

async function downloadToFile(url, destPath, { onProgress = () => { }, connectTimeoutMs = 20000, stallTimeoutMs = 30000 } = {}) {
  const controller = new AbortController();
  let timer = null;
  let timedOutReason = null;
  const resetTimer = (ms, reason) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timedOutReason = reason;
      controller.abort();
    }, ms);
  };

  let out = null;
  try {
    resetTimer(connectTimeoutMs, `Connection timed out after ${Math.round(connectTimeoutMs / 1000)}s`);
    const res = await net.fetch(url, {
      bypassCustomProtocolHandlers: true,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const totalHeader = Number(res.headers.get('content-length') || 0);
    const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0;
    let received = 0;
    let lastReport = 0;

    const emit = (force = false) => {
      const now = Date.now();
      if (!force && now - lastReport < 150) return;
      lastReport = now;
      onProgress(received, total);
    };

    if (!res.body || typeof res.body.getReader !== 'function') {
      resetTimer(stallTimeoutMs, 'Download stalled');
      const buf = Buffer.from(await res.arrayBuffer());
      received = buf.length;
      await fs.writeFile(destPath, buf);
      emit(true);
      return received;
    }

    out = fsSync.createWriteStream(destPath);
    const streamError = new Promise((_, reject) => {
      out.once('error', reject);
    });
    const reader = res.body.getReader();
    emit(true);
    while (true) {
      resetTimer(stallTimeoutMs, `Download stalled for ${Math.round(stallTimeoutMs / 1000)}s`);
      const { done, value } = await Promise.race([reader.read(), streamError]);
      if (done) break;
      const chunk = Buffer.from(value);
      received += chunk.length;
      if (!out.write(chunk)) {
        await new Promise((resolve, reject) => {
          out.once('drain', resolve);
          out.once('error', reject);
        });
      }
      emit(false);
    }
    await new Promise((resolve, reject) => {
      out.once('finish', resolve);
      out.once('error', reject);
      out.end();
    });
    out = null;
    emit(true);
    return received;
  } catch (err) {
    if (timedOutReason) throw new Error(timedOutReason);
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (out) {
      try { out.destroy(); } catch { }
    }
  }
}

async function ensureFfmpeg(cacheDir, onProgress = () => { }) {
  if (process.platform !== 'win32') return null;
  const existing = findFfmpegPath(cacheDir);
  if (existing) return existing;

  const userBin = path.join(path.dirname(path.resolve(cacheDir)), 'bin', 'ffmpeg.exe');
  await fs.mkdir(path.dirname(userBin), { recursive: true });
  onProgress({ stage: 'Downloading FFmpeg (first-time setup)...', progress: 0.92 });
  const urls = [
    'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
    'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
  ];
  const zipTmp = `${userBin}.zip.part`;
  const exeTmp = `${userBin}.part`;
  let lastErr = null;
  for (const url of urls) {
    try {
      await downloadToFile(url, zipTmp, {
        onProgress: (received, total) => {
          const gotMb = (received / (1024 * 1024)).toFixed(1);
          if (total > 0) {
            const totalMb = (total / (1024 * 1024)).toFixed(1);
            const ratio = Math.max(0, Math.min(1, received / total));
            onProgress({
              stage: `Downloading FFmpeg (${gotMb} / ${totalMb} MB)...`,
              progress: 0.92 + ratio * 0.04,
            });
          } else {
            const ratio = Math.min(0.95, received / (100 * 1024 * 1024));
            onProgress({
              stage: `Downloading FFmpeg (${gotMb} MB)...`,
              progress: 0.92 + ratio * 0.038,
            });
          }
        },
      });
      onProgress({ stage: 'Extracting ffmpeg.exe...', progress: 0.96 });
      const zipBuf = await fs.readFile(zipTmp);
      const exeBuf = extractMemberFromZip(zipBuf, '/bin/ffmpeg.exe');
      await fs.writeFile(exeTmp, exeBuf);
      await fs.rename(exeTmp, userBin);
      if (!isRunnableFfmpeg(userBin)) {
        await fs.rm(userBin, { force: true }).catch(() => { });
        throw new Error('Downloaded ffmpeg.exe failed verification');
      }
      return userBin;
    } catch (err) {
      lastErr = err;
    } finally {
      await fs.rm(zipTmp, { force: true }).catch(() => { });
      await fs.rm(exeTmp, { force: true }).catch(() => { });
    }
  }
  throw new Error(`Failed to download ffmpeg.exe: ${lastErr?.message || 'unknown error'}`);
}

module.exports = {
  hasPreparedClient,
  validatePreparedClient,
  prepareClient,
  listEngineBackups,
  rollbackEngine,
  pruneEngineBackups,
  findSystemFfmpeg,
  findFfmpegPath,
  ensureFfmpeg,
  installOfflineClientProtocol,
};

