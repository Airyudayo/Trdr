const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');

/**
 * Parse a .ttr (singleplayer) or .ttrm (multiplayer) TETR.IO replay file.
 */
// Put the second player on the left: TETR.IO lists the winner first, so its board would always be on the left
function swapReplaySides(replay) {
  const holder = Array.isArray(replay.replay?.rounds) ? replay.replay : replay;
  if (!Array.isArray(holder.rounds)) return;
  const flip = (arr) => (Array.isArray(arr) && arr.length === 2 ? [arr[1], arr[0]] : arr);
  if (Array.isArray(holder.leaderboard)) holder.leaderboard = flip(holder.leaderboard);
  holder.rounds = holder.rounds.map((entries) => {
    if (!Array.isArray(entries)) return entries;
    for (const e of entries) {
      if (Array.isArray(e?.shadowedBy)) e.shadowedBy = flip(e.shadowedBy);
    }
    return flip(entries);
  });
  if (Array.isArray(replay.users)) replay.users = flip(replay.users);
}

async function readReplay(filePath, { swapSides = false } = {}) {
  const absPath = path.resolve(filePath);
  const rawText = await fs.readFile(absPath, 'utf8');
  let replay;
  try {
    replay = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`Invalid replay JSON in ${path.basename(absPath)}: ${err.message}`);
  }

  if (!replay || typeof replay !== 'object') {
    throw new Error('Replay file is not a valid JSON object.');
  }

  // .ttrm has `replay.replay.rounds` or `replay.rounds`; .ttr has `replay.replay` (single game) or `endcontext`
  const isMultiplayer = Array.isArray(replay.replay?.rounds) || Array.isArray(replay.rounds);
  const singleplayer = !isMultiplayer;
  if (isMultiplayer && swapSides) swapReplaySides(replay);

  let rounds = [];
  let players = [];
  let mode = replay.gamemode || replay.game?.gamemode || (singleplayer ? 'solo' : 'versus');

  if (singleplayer) {
    const events = replay.replay?.events || replay.events || [];
    const lastFrame = Math.max(
      Number(replay.replay?.frames) || 0,
      events.reduce((max, ev) => Math.max(max, Number(ev?.frame) || 0), 0)
    );
    const username =
      replay.user?.username ||
      replay.users?.[0]?.username ||
      replay.endcontext?.user?.username ||
      replay.replay?.options?.username ||
      'Player';
    players = [username];
    rounds = [{
      index: 1,
      frames: lastFrame,
      durationSec: Math.ceil(lastFrame / 60) + 6,
    }];
  } else {
    const rawRounds = replay.replay?.rounds || replay.rounds || [];
    if (rawRounds.length === 0) {
      throw new Error('Multiplayer replay contains no rounds.');
    }
    const leaderboard = replay.replay?.leaderboard || replay.leaderboard || [];
    players = leaderboard.map((p) => p.username || p.user?.username || 'Player').filter(Boolean);
    if (players.length === 0 && Array.isArray(rawRounds[0])) {
      players = rawRounds[0].map((entry) => entry.username || entry.id || 'Player');
    }

    rounds = rawRounds.map((roundEntries, idx) => {
      const entries = Array.isArray(roundEntries) ? roundEntries : [roundEntries];
      let maxFrame = 0;
      for (const entry of entries) {
        const events = entry?.replay?.events || entry?.events || [];
        for (const ev of events) {
          const f = Number(ev?.frame) || 0;
          if (f > maxFrame) maxFrame = f;
        }
      }
      return {
        index: idx + 1,
        frames: maxFrame,
        durationSec: Math.ceil(maxFrame / 60) + 10,
      };
    });
  }

  const totalFrames = rounds.reduce((sum, r) => sum + r.frames, 0);
  const estimatedSeconds = rounds.reduce((sum, r) => sum + r.durationSec, 0) + 5;

  // Compute cumulative scoreboard for multiplayer matches
  let scoreboard = null;
  if (!singleplayer) {
    const rawRounds = replay.replay?.rounds || replay.rounds || [];
    const leaderboard = replay.replay?.leaderboard || replay.leaderboard || [];
    const p1Name = (players[0] || 'PLAYER 1').toUpperCase();
    const p2Name = (players[1] || 'PLAYER 2').toUpperCase();
    const maxWins = Math.max(0, ...leaderboard.map((p) => Number(p.wins) || 0));
    const modeLabel = mode === 'league' ? 'TETRA LEAGUE' : String(mode || 'VERSUS').toUpperCase();
    const title = maxWins > 0 ? `${modeLabel} FT${maxWins}` : modeLabel;

    let s1 = 0;
    let s2 = 0;
    const perRound = [];
    for (const roundEntries of rawRounds) {
      const entries = Array.isArray(roundEntries) ? roundEntries : [roundEntries];
      perRound.push({ s1, s2 });
      const e1 = entries.find((e) => (e.username || '').toUpperCase() === p1Name) || entries[0];
      const e2 = entries.find((e) => (e.username || '').toUpperCase() === p2Name) || entries[1];
      if (e1?.alive && !e2?.alive) s1++;
      else if (e2?.alive && !e1?.alive) s2++;
    }

    const lb1 = leaderboard.find((p) => (p.username || p.user?.username || '').toUpperCase() === p1Name) || leaderboard[0];
    const lb2 = leaderboard.find((p) => (p.username || p.user?.username || '').toUpperCase() === p2Name) || leaderboard[1];
    const hasForfeitOrDisconnect = rawRounds.some((rd) =>
      (Array.isArray(rd) ? rd : [rd]).some((e) => {
        const evs = e?.replay?.events || e?.events || [];
        const endEv = evs.find((ev) => ev?.type === 'end');
        const rsn = e?.replay?.results?.gameoverreason || endEv?.data?.gameoverreason;
        return rsn === 'disconnect' || rsn === 'forfeit';
      })
    );
    const finalS1 = hasForfeitOrDisconnect && typeof lb1?.wins === 'number' ? Math.max(s1, lb1.wins) : s1;
    const finalS2 = hasForfeitOrDisconnect && typeof lb2?.wins === 'number' ? Math.max(s2, lb2.wins) : s2;
    const winner = finalS1 > finalS2 ? p1Name : finalS2 > finalS1 ? p2Name : ((lb1?.wins || 0) >= (lb2?.wins || 0) ? p1Name : p2Name);

    scoreboard = {
      title,
      p1Name,
      p2Name,
      perRound,
      final: {
        s1: finalS1,
        s2: finalS2,
        winner,
        winnerSide: winner === p1Name ? 1 : 2,
        p1Stats: {
          apm: lb1?.stats?.apm ?? null,
          pps: lb1?.stats?.pps ?? null,
          vs: lb1?.stats?.vsscore ?? null,
        },
        p2Stats: {
          apm: lb2?.stats?.apm ?? null,
          pps: lb2?.stats?.pps ?? null,
          vs: lb2?.stats?.vsscore ?? null,
        },
      },
    };
  }

  return {
    path: absPath,
    filename: path.basename(absPath),
    singleplayer,
    mode,
    players,
    rounds,
    roundCount: rounds.length,
    roundDurations: rounds.map((r) => Math.max(1, r.frames / 60)),
    totalFrames,
    estimatedSeconds,
    scoreboard,
    replay,
  };
}

/**
 * Parse a .ttc (TETR.IO config) or .tpse (TETR.IO PLUS pack) appearance file.
 */
async function readAppearanceFile(filePath) {
  if (!filePath) return null;
  const absPath = path.resolve(filePath);
  const ext = path.extname(absPath).toLowerCase();
  const raw = await fs.readFile(absPath, 'utf8');
  const data = JSON.parse(raw);

  if (ext === '.ttc') {
    return {
      type: 'ttc',
      video: data.video || null,
      audio: data.audio || null,
      assets: {},
    };
  }

  if (ext === '.tpse') {
    const assets = {};
    const decodeDataUrl = (val) => {
      if (typeof val !== 'string') return null;
      const m = val.match(/^data:([^;]+);base64,(.+)$/);
      if (!m) return null;
      return { contentType: m[1], body: Buffer.from(m[2], 'base64') };
    };

    const skinMap = {
      skin: ['/res/skins/minos/tetrio.png', '/res/skins/minos/tetrio.2x.png'],
      ghost: ['/res/skins/ghost/tetrio.png', '/res/skins/ghost/tetrio.2x.png'],
      skinAnim: ['/res/skins/minos/connected.png', '/res/skins/minos/connected.2x.png'],
      ghostAnim: ['/res/skins/ghost/connected.png', '/res/skins/ghost/connected.2x.png'],
    };
    for (const [key, urlPaths] of Object.entries(skinMap)) {
      const decoded = decodeDataUrl(data[key]);
      if (decoded) {
        for (const urlPath of urlPaths) assets[urlPath] = decoded;
      }
    }

    let bgOverride = null;
    if (Array.isArray(data.backgrounds) && data.backgrounds.length > 0) {
      const bg = decodeDataUrl(data.backgrounds[0]?.data || data.backgrounds[0]);
      if (bg) {
        assets['/res/bg/1.jpg'] = bg;
        bgOverride = bg;
      }
    }

    let bgmOverride = null;
    if (Array.isArray(data.music) && data.music.length > 0) {
      const firstMusic = data.music[0];
      const bgm = decodeDataUrl(firstMusic?.data || firstMusic?.src || firstMusic);
      if (bgm) bgmOverride = bgm;
    }

    let sfxAtlas = null;
    if (typeof data.customSounds === 'string' && data.customSoundAtlas && typeof data.customSoundAtlas === 'object') {
      sfxAtlas = {
        atlasDataUrl: data.customSounds,
        sprites: data.customSoundAtlas,
      };
    } else if (typeof data.customSoundAtlas === 'string' && data.customSounds && typeof data.customSounds === 'object') {
      sfxAtlas = {
        atlasDataUrl: data.customSoundAtlas,
        sprites: data.customSounds,
      };
    }

    return {
      type: 'tpse',
      video: null,
      audio: null,
      assets,
      bgOverride,
      bgmOverride,
      sfxAtlas,
    };
  }

  throw new Error(`Unsupported appearance file format: ${ext} (expected .ttc or .tpse)`);
}

function guessContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.ogg') return 'audio/ogg';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.flac') return 'audio/flac';
  return 'application/octet-stream';
}

async function readBinaryAsset(filePath) {
  if (!filePath) return null;
  const absPath = path.resolve(filePath);
  const body = await fs.readFile(absPath);
  return { contentType: guessContentType(absPath), body };
}

function convertStripSkinToTetrioSheet(pngBuffer, targetSize) {
  try {
    const { nativeImage } = require('electron');
    const srcImg = nativeImage.createFromBuffer(pngBuffer);
    const { width: sw, height: sh } = srcImg.getSize();
    // Detect horizontal 12-tile strip (e.g. 372x30)
    if (!sw || !sh || sw < sh * 10 || sw > sh * 14) return null;
    const src = srcImg.toBitmap(); // BGRA
    const strideX = sw === 372 && sh === 30 ? 31 : Math.floor(sw / 12);
    const tileW = Math.min(sh, strideX);
    const tileH = sh;

    const uhd = targetSize >= 512;
    const outW = uhd ? 512 : 256;
    const outH = outW;
    const a = uhd ? 92 : 46;
    const r = uhd ? 2 : 1;
    const cellStride = a + 2 * r;
    const dst = Buffer.alloc(outW * outH * 4, 0);

    // Map 12-tile strip indices -> TETR.IO 5x5 simple grid [col, row]
    // 0:Z, 1:L, 2:O, 3:S, 4:I, 5:J, 6:T, 8:gb, 9:d, 10:gbd
    const mapping = [
      [0, 0, 0],
      [1, 1, 0],
      [2, 2, 0],
      [3, 3, 0],
      [4, 4, 0],
      [5, 0, 1],
      [6, 1, 1],
      [9, 2, 1],
      [8, 3, 1],
      [10, 4, 1],
    ];

    for (const [tileIdx, col, row] of mapping) {
      const sx0 = tileIdx * strideX;
      const dx0 = r + col * cellStride;
      const dy0 = r + row * cellStride;
      for (let dy = -r; dy < a + r; dy++) {
        const clampedY = Math.max(0, Math.min(a - 1, dy));
        const sy = Math.min(tileH - 1, Math.floor(((clampedY + 0.5) * tileH) / a));
        const outY = dy0 + dy;
        for (let dx = -r; dx < a + r; dx++) {
          const clampedX = Math.max(0, Math.min(a - 1, dx));
          const sx = Math.min(sw - 1, sx0 + Math.floor(((clampedX + 0.5) * tileW) / a));
          const outX = dx0 + dx;
          const sOff = (sy * sw + sx) * 4;
          const dOff = (outY * outW + outX) * 4;
          dst[dOff] = src[sOff];
          dst[dOff + 1] = src[sOff + 1];
          dst[dOff + 2] = src[sOff + 2];
          dst[dOff + 3] = src[sOff + 3];
        }
      }
    }
    const outImg = nativeImage.createFromBitmap(dst, { width: outW, height: outH });
    return { contentType: 'image/png', body: outImg.toPNG() };
  } catch {
    return null;
  }
}

function isConnectedSheetImage(pngBuffer) {
  try {
    const { nativeImage } = require('electron');
    const { width: w, height: h } = nativeImage.createFromBuffer(pngBuffer).getSize();
    return w > 0 && h > 0 && w === h && w >= 512;
  } catch {
    return false;
  }
}

function isSupportedSfxExt(ext) {
  return ext === '.mp3' || ext === '.ogg' || ext === '.wav';
}

function registerSfxAudio(name, ext, audio, assets, sfxFiles) {
  if (!name || !audio) return;
  const route = `/__trdr_sfx/${encodeURIComponent(name)}${ext}`;
  assets[route] = audio;
  sfxFiles[name] = `https://tetr.io${route}`;
}

async function readZipAudioEntries(zipPath) {
  const buf = await fs.readFile(path.resolve(zipPath));
  let eocd = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return [];
  const totalEntries = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < totalEntries && ptr + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOffset = buf.readUInt32LE(ptr + 42);
    const entryName = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    ptr += 46 + nameLen + extraLen + commentLen;
    if (entryName.endsWith('/') || entryName.startsWith('__MACOSX/')) continue;
    const ext = path.extname(entryName).toLowerCase();
    if (!isSupportedSfxExt(ext)) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lhNameLen = buf.readUInt16LE(localOffset + 26);
    const lhExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    if (dataStart + compSize > buf.length) continue;
    const compressed = buf.subarray(dataStart, dataStart + compSize);
    let body = null;
    if (method === 0) body = Buffer.from(compressed);
    else if (method === 8) body = zlib.inflateRawSync(compressed);
    if (!body) continue;
    const name = path.basename(entryName, path.extname(entryName));
    out.push({ name, ext, audio: { contentType: guessContentType(entryName), body } });
  }
  return out;
}

async function collectFolderAudioFiles(dirPath, depth = 0) {
  if (depth > 3) return [];
  const entries = await fs.readdir(path.resolve(dirPath), { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      files.push(...await collectFolderAudioFiles(full, depth + 1));
    } else if (ent.isFile() && isSupportedSfxExt(path.extname(ent.name).toLowerCase())) {
      files.push(full);
    }
  }
  return files;
}

async function buildTetrioPlusAppearance({ appearancePath = '', tetrioPlus = null } = {}) {
  const base = appearancePath ? await readAppearanceFile(appearancePath).catch(() => null) : null;
  if (!tetrioPlus || !tetrioPlus.enabled) return base;

  const pack = tetrioPlus.tpsePath ? await readAppearanceFile(tetrioPlus.tpsePath).catch(() => null) : null;
  const assets = { ...(base?.assets || {}) };
  let bgOverride = base?.bgOverride || null;
  let bgmOverride = base?.bgmOverride || null;
  let sfxAtlas = base?.sfxAtlas || null;
  let sfxFiles = base?.sfxFiles ? { ...base.sfxFiles } : {};

  const skinEnabled = tetrioPlus.skinEnabled !== false;
  const ghostEnabled = tetrioPlus.ghostEnabled !== false;
  const bgEnabled = tetrioPlus.bgEnabled !== false;
  const sfxEnabled = tetrioPlus.sfxEnabled !== false;
  const bgmEnabled = tetrioPlus.bgmEnabled !== false;
  const connectedSkin = tetrioPlus.connectedSkin !== false;

  if (pack?.assets) {
    if (skinEnabled) {
      if (pack.assets['/res/skins/minos/tetrio.png']) {
        assets['/res/skins/minos/tetrio.png'] = pack.assets['/res/skins/minos/tetrio.png'];
        assets['/res/skins/minos/tetrio.2x.png'] = pack.assets['/res/skins/minos/tetrio.2x.png'] || pack.assets['/res/skins/minos/tetrio.png'];
      }
      if (connectedSkin && pack.assets['/res/skins/minos/connected.png']) {
        assets['/res/skins/minos/connected.png'] = pack.assets['/res/skins/minos/connected.png'];
        assets['/res/skins/minos/connected.2x.png'] = pack.assets['/res/skins/minos/connected.2x.png'] || pack.assets['/res/skins/minos/connected.png'];
      }
    }
    if (ghostEnabled) {
      if (pack.assets['/res/skins/ghost/tetrio.png']) {
        assets['/res/skins/ghost/tetrio.png'] = pack.assets['/res/skins/ghost/tetrio.png'];
        assets['/res/skins/ghost/tetrio.2x.png'] = pack.assets['/res/skins/ghost/tetrio.2x.png'] || pack.assets['/res/skins/ghost/tetrio.png'];
      }
      if (connectedSkin && pack.assets['/res/skins/ghost/connected.png']) {
        assets['/res/skins/ghost/connected.png'] = pack.assets['/res/skins/ghost/connected.png'];
        assets['/res/skins/ghost/connected.2x.png'] = pack.assets['/res/skins/ghost/connected.2x.png'] || pack.assets['/res/skins/ghost/connected.png'];
      }
    }
  }
  if (bgEnabled && pack?.bgOverride) bgOverride = pack.bgOverride;
  if (bgmEnabled && pack?.bgmOverride) bgmOverride = pack.bgmOverride;
  if (sfxEnabled && pack?.sfxAtlas) sfxAtlas = pack.sfxAtlas;
  if (sfxEnabled && Array.isArray(tetrioPlus.sfxPaths) && tetrioPlus.sfxPaths.length > 0) {
    for (const p of tetrioPlus.sfxPaths) {
      if (typeof p !== 'string' || !p.trim()) continue;
      const stat = await fs.stat(path.resolve(p)).catch(() => null);
      if (stat?.isDirectory()) {
        const folderFiles = await collectFolderAudioFiles(p);
        for (const fp of folderFiles) {
          const fext = path.extname(fp).toLowerCase();
          const name = path.basename(fp, path.extname(fp));
          const audio = await readBinaryAsset(fp).catch(() => null);
          registerSfxAudio(name, fext, audio, assets, sfxFiles);
        }
        continue;
      }
      const ext = path.extname(p).toLowerCase();
      if (ext === '.tpse') {
        const sfxPack = await readAppearanceFile(p).catch(() => null);
        if (sfxPack?.sfxAtlas) sfxAtlas = sfxPack.sfxAtlas;
      } else if (ext === '.zip') {
        const entries = await readZipAudioEntries(p).catch(() => []);
        for (const item of entries) {
          registerSfxAudio(item.name, item.ext, item.audio, assets, sfxFiles);
        }
      } else if (isSupportedSfxExt(ext)) {
        const name = path.basename(p, path.extname(p));
        const audio = await readBinaryAsset(p).catch(() => null);
        registerSfxAudio(name, ext, audio, assets, sfxFiles);
      }
    }
  }

  if (skinEnabled && tetrioPlus.skinPath) {
    const img = await readBinaryAsset(tetrioPlus.skinPath).catch(() => null);
    if (img) {
      const hdSheet = convertStripSkinToTetrioSheet(img.body, 256);
      const uhdSheet = convertStripSkinToTetrioSheet(img.body, 512);
      if (hdSheet && uhdSheet) {
        assets['/res/skins/minos/tetrio.png'] = hdSheet;
        assets['/res/skins/minos/tetrio.2x.png'] = uhdSheet;
      } else {
        assets['/res/skins/minos/tetrio.png'] = img;
        assets['/res/skins/minos/tetrio.2x.png'] = img;
        if (connectedSkin && isConnectedSheetImage(img.body)) {
          assets['/res/skins/minos/connected.png'] = img;
          assets['/res/skins/minos/connected.2x.png'] = img;
        }
      }
    }
  }
  if (ghostEnabled && tetrioPlus.ghostPath) {
    const img = await readBinaryAsset(tetrioPlus.ghostPath).catch(() => null);
    if (img) {
      const hdSheet = convertStripSkinToTetrioSheet(img.body, 256);
      const uhdSheet = convertStripSkinToTetrioSheet(img.body, 512);
      if (hdSheet && uhdSheet) {
        assets['/res/skins/ghost/tetrio.png'] = hdSheet;
        assets['/res/skins/ghost/tetrio.2x.png'] = uhdSheet;
      } else {
        assets['/res/skins/ghost/tetrio.png'] = img;
        assets['/res/skins/ghost/tetrio.2x.png'] = img;
        if (connectedSkin && isConnectedSheetImage(img.body)) {
          assets['/res/skins/ghost/connected.png'] = img;
          assets['/res/skins/ghost/connected.2x.png'] = img;
        }
      }
    }
  }
  if (bgEnabled && tetrioPlus.bgPath) {
    const img = await readBinaryAsset(tetrioPlus.bgPath).catch(() => null);
    if (img) {
      assets['/res/bg/1.jpg'] = img;
      bgOverride = img;
    }
  }
  if (bgmEnabled && tetrioPlus.bgmPath) {
    const audio = await readBinaryAsset(tetrioPlus.bgmPath).catch(() => null);
    if (audio) bgmOverride = audio;
  }

  return {
    type: pack?.type || base?.type || 'tpse',
    video: base?.video || null,
    audio: base?.audio || null,
    assets,
    bgOverride,
    bgmOverride,
    sfxAtlas,
    sfxFiles: Object.keys(sfxFiles).length > 0 ? sfxFiles : null,
    useConnectedSkin: connectedSkin && Boolean(assets['/res/skins/minos/connected.png'] || assets['/res/skins/ghost/connected.png']),
  };
}

function parseRoundSelection(spec, roundCount) {
  if (!spec || String(spec).trim() === '' || String(spec).trim().toLowerCase() === 'all') {
    return null;
  }
  const selected = new Set();
  for (const part of String(spec).split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const range = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      for (let i = Math.min(start, end); i <= Math.max(start, end); i++) {
        if (i >= 1 && i <= roundCount) selected.add(i);
      }
    } else {
      const num = Number(trimmed);
      if (Number.isInteger(num) && num >= 1 && num <= roundCount) {
        selected.add(num);
      }
    }
  }
  return selected.size > 0 ? [...selected].sort((a, b) => a - b) : null;
}

module.exports = {
  readReplay,
  readAppearanceFile,
  buildTetrioPlusAppearance,
  parseRoundSelection,
};

