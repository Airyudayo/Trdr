const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');
const { app, BrowserWindow, ipcMain, dialog, shell, net } = require('electron');
const { hasPreparedClient, prepareClient, listEngineBackups, rollbackEngine, findSystemFfmpeg } = require('./client-cache');
const { readReplay } = require('./replay');
const { renderReplay, createClipServer } = require('./renderer-engine');
const pkg = require('../package.json');

// Ensure WebGL & autoplay work reliably in headless/hidden render windows
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('force_high_performance_gpu');

function getCacheDir() {
  return path.join(app.getPath('userData'), 'tetrio-client');
}

function parseCliArgs(argv) {
  const args = argv.slice(1).filter((a) => a !== '.' && !a.startsWith('--inspect'));
  const cliIdx = args.indexOf('--cli');
  if (cliIdx === -1) return null;

  const rest = args.slice(cliIdx + 1);
  const opts = {
    input: null,
    output: null,
    width: 1920,
    height: 1080,
    fps: 60,
    crf: 18,
    rounds: '',
    appearance: '',
    graphics: 'high',
    encoder: 'auto',
    bgOpacity: 85,
    boardOpacity: 85,
    bgmVolume: 1,
    sfxVolume: 1,
    engineSettings: null,
    tetrioPlus: null,
    hudLayout: null,
    countdown: false,
    firstRoundCountdown: true,
    profile: true,
    header: false,
    scoreboard: true,
    winnerScreen: true,
    finishGame: true,
    resultScreen: true,
    splitRounds: false,
    roundScreen: false,
    winBy: 1,
    clip: null,
    clipServer: false,
    swapSides: false,
    setupOnly: false,
    json: false,
  };

  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--width') opts.width = Number(rest[++i]);
    else if (a === '--height') opts.height = Number(rest[++i]);
    else if (a === '--fps') opts.fps = Number(rest[++i]);
    else if (a === '--crf') opts.crf = Number(rest[++i]);
    else if (a === '--rounds') opts.rounds = rest[++i] || '';
    else if (a === '--appearance') opts.appearance = rest[++i] || '';
    else if (a === '--graphics') opts.graphics = rest[++i] || 'high';
    else if (a === '--encoder') opts.encoder = rest[++i] || 'auto';
    else if (a === '--bg-opacity') opts.bgOpacity = Number(rest[++i]);
    else if (a === '--board-opacity') opts.boardOpacity = Number(rest[++i]);
    else if (a === '--bgm-volume') opts.bgmVolume = Number(rest[++i]);
    else if (a === '--sfx-volume') opts.sfxVolume = Number(rest[++i]);
    else if (a === '--engine-settings') {
      try {
        opts.engineSettings = JSON.parse(rest[++i] || '{}');
      } catch {
        opts.engineSettings = null;
      }
    }
    else if (a === '--tetrio-plus') {
      try {
        opts.tetrioPlus = JSON.parse(rest[++i] || 'null');
      } catch {
        opts.tetrioPlus = null;
      }
    } else if (a === '--hud-layout') {
      try {
        opts.hudLayout = JSON.parse(rest[++i] || 'null');
      } catch {
        opts.hudLayout = null;
      }
    }
    else if (a === '--no-countdown') opts.countdown = false;
    else if (a === '--countdown') opts.countdown = true;
    else if (a === '--no-first-countdown') opts.firstRoundCountdown = false;
    else if (a === '--first-countdown') opts.firstRoundCountdown = true;
    else if (a === '--no-profile') opts.profile = false;
    else if (a === '--profile') opts.profile = true;
    else if (a === '--no-now-playing') opts.nowPlaying = false;
    else if (a === '--now-playing') opts.nowPlaying = true;
    else if (a === '--no-scoreboard') opts.scoreboard = false;
    else if (a === '--scoreboard') opts.scoreboard = true;
    else if (a === '--no-winner-screen') opts.winnerScreen = false;
    else if (a === '--winner-screen') opts.winnerScreen = true;
    else if (a === '--no-finish-game') opts.finishGame = false;
    else if (a === '--finish-game') opts.finishGame = true;
    else if (a === '--no-result-screen') opts.resultScreen = false;
    else if (a === '--result-screen') opts.resultScreen = true;
    else if (a === '--header') opts.header = true;
    else if (a === '--split-rounds') opts.splitRounds = true;
    else if (a === '--round-screen') opts.roundScreen = true;
    else if (a === '--win-by') opts.winBy = Number(rest[++i]) || 1;
    else if (a === '--clip-server') opts.clipServer = true;
    else if (a === '--swap-sides') opts.swapSides = true;
    else if (a === '--clip') {
      // --clip <round>:<startSec>:<durSec>
      const [r, s, d] = String(rest[++i] || '').split(':').map(Number);
      if (Number.isFinite(s)) opts.clip = { round: Number.isFinite(r) ? r : 1, startSec: s, durSec: Number.isFinite(d) ? d : 3 };
    }
    else if (a === '--setup') opts.setupOnly = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else positional.push(a);
  }

  opts.input = positional[0] || null;
  opts.output = positional[1] || (opts.input ? opts.input.replace(/\.(ttrm?|json)$/i, '') + '.mp4' : null);
  return opts;
}

async function runCli(opts) {
  if (opts.help || (!opts.setupOnly && !opts.clipServer && !opts.input)) {
    console.log(`
Trdr — TETR.IO Renderer (uses TETR.IO engine with replay UI removed)

Usage:
  ./render.sh <input.ttr|input.ttrm> [output.mp4] [options]
  ./render.sh --setup [sample.ttrm]

Options:
  --width <px>        Output width (default: 1920)
  --height <px>       Output height (default: 1080)
  --fps <num>         Output FPS (default: 60)
  --crf <num>         x264 CRF when using FFmpeg fallback (default: 18)
  --rounds <list>     Rounds to render, e.g. "1,3,5" or "2-4"
  --appearance <file> Optional .ttc or .tpse appearance file
  --graphics <preset> high | medium | low | minimal (default: high)
  --encoder <name>    auto | libx264 | h264_nvenc | h264_amf | h264_qsv | h264_vaapi (default: auto)
  --bg-opacity <0..100>   Background opacity percentage (default: 100; the app recommends 85, 100 for Quick Play 2)
  --board-opacity <0..100> Board opacity percentage (default: 85)
  --no-countdown      Skip 3-2-1 countdown (still shows GO!)
  --no-profile        Skip fetching & showing player profile cards
  --no-scoreboard     Hide match scoreboard overlay
  --header            Draw minimal match info header bar
  --split-rounds      Also export individual round clips
  --round-screen      TETR.IO's big score screen between rounds (turns on --countdown)
  --win-by <n>        The match's win-by setting (score screens & title), default 1
  --swap-sides        Put the second player's board on the left (TETR.IO puts the winner on the left)
`);
    app.quit(0);
    return;
  }

  const cacheDir = getCacheDir();
  const emitJson = (obj) => {
    if (opts.json) {
      process.stdout.write(`@@JSON@@${JSON.stringify(obj)}\n`);
    }
  };
  if (opts.setupOnly) {
    if (!opts.json) console.log(`Preparing TETR.IO client cache in ${cacheDir}...`);
    await prepareClient({
      cacheDir,
      replayPath: opts.input,
      onProgress: (p) => {
        if (opts.json) emitJson({ type: 'progress', ...p });
        else console.log(`[${Math.round((p.progress || 0) * 100)}%] ${p.stage}`);
      },
    });
    if (opts.json) emitJson({ type: 'setup-done', ready: true, cacheDir });
    else console.log('TETR.IO client setup complete.');
    app.quit(0);
    return;
  }

  if (opts.clipServer) {
    // Engine-tab preview: stays running, renders clips on request (commands over a local TCP port)
    const server = createClipServer({ cacheDir: getCacheDir(), emit: (obj) => process.stdout.write(`@@JSON@@${JSON.stringify(obj)}\n`) });
    let finish;
    const finished = new Promise((r) => {
      finish = r;
    });
    const handleLine = (line) => {
      if (!line) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.cmd === 'render') server.render(msg);
      else if (msg.cmd === 'snapshot') server.snapshot(msg);
      else if (msg.cmd === 'stop') finish();
    };
    const net = require('node:net');
    const controlServer = net.createServer((sock) => {
      sock.setEncoding('utf8');
      let buf = '';
      sock.on('data', (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          handleLine(line);
        }
      });
      sock.on('close', () => finish()); // UI went away
      sock.on('error', () => {});
    });
    controlServer.on('error', () => {});
    controlServer.listen(0, '127.0.0.1', () => {
      process.stdout.write(`@@JSON@@${JSON.stringify({ type: 'control-port', port: controlServer.address().port })}\n`);
    });
    await finished;
    controlServer.close();
    await server.close();
    app.quit(0);
    return;
  }

  let lastLog = 0;
  const result = await renderReplay({
    replayPath: opts.input,
    outputPath: opts.output,
    cacheDir,
    width: opts.width,
    height: opts.height,
    fps: opts.fps,
    crf: opts.crf,
    roundsSpec: opts.rounds,
    appearancePath: opts.appearance,
    graphicsPreset: opts.graphics,
    encoder: opts.encoder,
    bgOpacity: opts.bgOpacity,
    boardOpacity: opts.boardOpacity,
    bgmVolume: opts.bgmVolume,
    sfxVolume: opts.sfxVolume,
    engineSettings: opts.engineSettings || undefined,
    tetrioPlus: opts.tetrioPlus || undefined,
    hudLayout: opts.hudLayout || undefined,
    countdown: opts.countdown,
    firstRoundCountdown: opts.firstRoundCountdown,
    showProfile: opts.profile,
    showNowPlaying: opts.nowPlaying === true,
    showHeader: opts.header,
    showScoreboard: opts.scoreboard,
    showWinnerScreen: opts.winnerScreen,
    showFinishGame: opts.finishGame,
    showResultScreen: opts.resultScreen,
    splitRounds: opts.clip ? false : opts.splitRounds,
    roundScreen: opts.clip ? false : opts.roundScreen,
    winBy: opts.winBy,
    clip: opts.clip,
    swapSides: opts.swapSides,
    onProgress: (p) => {
      if (opts.json) {
        const now = Date.now();
        if (now - lastLog > 120 || p.progress === 1 || p.encoder || p.previewDataUrl) {
          lastLog = now;
          emitJson({ type: 'progress', ...p });
        }
        return;
      }
      const now = Date.now();
      if (now - lastLog > 400 || p.progress === 1) {
        lastLog = now;
        const pct = Math.round((p.progress || 0) * 100);
        const spd = p.speed ? ` (${p.speed.toFixed(2)}x)` : '';
        console.log(`[${pct}%] ${p.stage}${spd}`);
      }
    },
  });

  if (opts.json) {
    emitJson({ type: 'done', ...result });
  } else {
    console.log(`\nSaved: ${result.outputPath} (${result.frames} frames, ${result.durationSec.toFixed(2)}s, ${result.encoderMode})`);
    if (result.roundFiles.length > 0) {
      console.log(`Round clips (${result.roundFiles.length}):`);
      for (const f of result.roundFiles) console.log(`  - ${f}`);
    }
  }
  await new Promise((resolve) => process.stdout.write('', resolve));
  app.quit(0);
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 920,
    height: 760,
    minWidth: 760,
    minHeight: 640,
    backgroundColor: '#0e1015',
    title: 'Trdr — TETR.IO Renderer',
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.on('dom-ready', () => {
    win.webContents.executeJavaScript(`window.__trdrVersion = ${JSON.stringify(pkg.version || '0.0.0')};`).catch(() => {});
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  return win;
}

let isCliMode = false;
let clearMusicOnExit = true;

const MUSIC_CACHE_EXTS = new Set(['.mp3', '.ogg', '.wav', '.flac', '.m4a', '.aac', '.opus', '.webm', '.title', '.part']);

function extractHv(text) {
  const m = String(text || '').match(/[?&]hv=([^"'&<>\s]+)/);
  return m ? m[1].trim() : null;
}

async function getCachedEngineVersion(cacheDir) {
  try {
    const raw = await fsp.readFile(path.join(cacheDir, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(raw);
    return extractHv(manifest?.game);
  } catch {
    return null;
  }
}

async function clearMusicCacheDir(cacheDir) {
  const mediaDir = path.join(cacheDir, 'custom-media');
  let files = 0;
  let bytes = 0;
  try {
    const entries = await fsp.readdir(mediaDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!MUSIC_CACHE_EXTS.has(ext)) continue;
      const p = path.join(mediaDir, ent.name);
      const st = await fsp.stat(p).catch(() => null);
      if (await fsp.unlink(p).then(() => true, () => false)) {
        files++;
        bytes += st?.size || 0;
      }
    }
  } catch {}
  return { files, bytes };
}

function runExecFile(bin, args) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 15000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function findBinCandidates(cacheDir, baseName) {
  const exe = process.platform === 'win32' ? `${baseName}.exe` : baseName;
  const out = [];
  if (cacheDir) {
    const userBin = path.join(path.dirname(path.resolve(cacheDir)), 'bin', exe);
    if (fs.existsSync(userBin)) out.push(userBin);
    const bundled = path.join(process.resourcesPath || '', 'bin', exe);
    if (bundled && fs.existsSync(bundled)) out.push(bundled);
  }
  if (baseName === 'ffmpeg') {
    const sys = findSystemFfmpeg();
    if (sys && !out.includes(sys)) out.push(sys);
  }
  out.push(exe);
  return out;
}

function parseDurationText(txt) {
  const lines = String(txt || '').split(/\r?\n/).reverse();
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    const n = Number(t);
    if (Number.isFinite(n) && n > 0) return n;
    const parts = t.split(':').map(Number);
    if ((parts.length === 2 || parts.length === 3) && parts.every((x) => Number.isFinite(x) && x >= 0)) {
      const total = parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (total > 0) return total;
    }
  }
  return null;
}

function parseFfmpegDuration(stderr) {
  const m = String(stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const total = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number.isFinite(total) && total > 0 ? total : null;
}

async function getAudioDuration(source, cacheDir) {
  const raw = String(source || '').trim();
  if (!raw) return { duration: null };
  const isUrl = /^https?:\/\//i.test(raw);
  let duration = null;
  if (isUrl) {
    if (/youtube\.com\/|youtu\.be\/|music\.youtube\.com\//i.test(raw)) {
      try {
        const res = await net.fetch(raw, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const html = await res.text();
          const m = html.match(/"lengthSeconds":"(\d+)"/);
          if (m && Number(m[1]) > 0) duration = Number(m[1]);
        }
      } catch {}
    }
    if (!duration) {
      for (const bin of findBinCandidates(cacheDir, 'yt-dlp')) {
        const { err, stdout } = await runExecFile(bin, ['--no-playlist', '--no-warnings', '--print', 'duration', raw]);
        if (!err) {
          duration = parseDurationText(stdout);
          if (duration) break;
        }
      }
    }
    if (!duration) {
      for (const bin of findBinCandidates(cacheDir, 'ffprobe')) {
        const { err, stdout } = await runExecFile(bin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', raw]);
        if (!err) {
          duration = parseDurationText(stdout);
          if (duration) break;
        }
      }
    }
  } else {
    const local = raw.replace(/^file:\/\//i, '');
    if (fs.existsSync(local)) {
      for (const bin of findBinCandidates(cacheDir, 'ffprobe')) {
        const { err, stdout } = await runExecFile(bin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', local]);
        if (!err) {
          duration = parseDurationText(stdout);
          if (duration) break;
        }
      }
      if (!duration) {
        for (const bin of findBinCandidates(cacheDir, 'ffmpeg')) {
          const { stderr } = await runExecFile(bin, ['-hide_banner', '-i', local]);
          duration = parseFfmpegDuration(stderr);
          if (duration) break;
        }
      }
    }
  }
  return { duration };
}

function findB2bOptions(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 8) return null;
  if (Object.prototype.hasOwnProperty.call(obj, 'b2bchaining')) return obj;
  for (const val of Array.isArray(obj) ? obj : Object.values(obj)) {
    const found = findB2bOptions(val, depth + 1);
    if (found) return found;
  }
  return null;
}

function formatMs(ms) {
  const totalSec = Math.max(0, (Number(ms) || 0) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
}

async function fetchModeRecent(userId, mode, targetUser) {
  try {
    const res = await net.fetch(`https://ch.tetr.io/api/users/${encodeURIComponent(userId)}/records/${encodeURIComponent(mode)}/recent`, {
      headers: { 'User-Agent': `Trdr/${pkg.version || '0.9.0'}` },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return [];
    const parsed = await res.json();
    const entries = parsed?.data?.entries;
    if (!Array.isArray(entries)) return [];
    const out = [];
    for (const e of entries) {
      const rid = e?.replayid;
      if (!rid) continue;
      const ts = e?.ts || '';
      let title = rid;
      let subtitle = mode;
      if (mode === 'league') {
        const lb = e?.results?.leaderboard;
        if (Array.isArray(lb) && lb.length >= 2) {
          const p1 = String(lb[0]?.username || '?').toUpperCase();
          const w1 = Number(lb[0]?.wins) || 0;
          const p2 = String(lb[1]?.username || '?').toUpperCase();
          const w2 = Number(lb[1]?.wins) || 0;
          title = `${p1}  ${w1} - ${w2}  ${p2}`;
          subtitle = p1.toLowerCase() === String(targetUser || '').toLowerCase() ? 'Victory' : 'Defeat';
        } else {
          title = 'Tetra League Match';
          subtitle = rid;
        }
      } else if (mode === 'zenith') {
        const alt = Number(e?.results?.stats?.zenith?.altitude) || 0;
        const ft = Number(e?.results?.stats?.finaltime) || 0;
        title = `${alt.toFixed(1)} m`;
        subtitle = `Time ${formatMs(ft)}`;
      } else if (mode === '40l') {
        const ft = Number(e?.results?.stats?.finaltime) || 0;
        const pieces = Number(e?.results?.stats?.piecesplaced) || 0;
        title = formatMs(ft);
        subtitle = `${pieces} pieces`;
      } else if (mode === 'blitz') {
        const score = Number(e?.results?.stats?.score) || 0;
        const lines = Number(e?.results?.stats?.lines) || 0;
        title = `${score} pts`;
        subtitle = `${lines} lines`;
      }
      const item = { replayId: rid, ts, title, subtitle };
      if (mode === 'league') {
        item.detail = {
          rounds: e?.results?.rounds ?? null,
          leaderboard: e?.results?.leaderboard ?? null,
          league: e?.extras?.league ?? null,
        };
      }
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

app.whenReady().then(async () => {
  const cliOpts = parseCliArgs(process.argv);
  if (cliOpts) {
    isCliMode = true;
    try {
      await runCli(cliOpts);
    } catch (err) {
      if (cliOpts.json) {
        process.stdout.write(`@@JSON@@${JSON.stringify({ type: 'error', message: err.message })}\n`);
      } else {
        console.error('Error:', err.message);
      }
      app.exit(1);
    }
    return;
  }

  const mainWin = createMainWindow();
  const cacheDir = getCacheDir();

  const sendProgress = (data) => {
    if (!mainWin.isDestroyed()) {
      mainWin.webContents.send('app:progress', data);
    }
  };

  ipcMain.handle('app:client-status', async () => ({
    ready: await hasPreparedClient(cacheDir),
    version: await getCachedEngineVersion(cacheDir),
    cacheDir,
  }));

  let teardownClipSession = null;
  let currentRenderAbortRef = null;

  ipcMain.handle('app:setup-client', async (_ev, replayPath) => {
    // Close any active preview session before replacing the engine cache on disk
    if (teardownClipSession) await teardownClipSession();
    await prepareClient({
      cacheDir,
      replayPath: replayPath || null,
      onProgress: sendProgress,
    });
    return { ready: true, cacheDir };
  });

  ipcMain.handle('app:list-engine-backups', async () => listEngineBackups(cacheDir));

  ipcMain.handle('app:rollback-engine', async (_ev, backupName) => {
    if (currentRenderAbortRef?.()) {
      throw new Error('Cannot rollback while a render is in progress.');
    }
    if (teardownClipSession) await teardownClipSession();
    return rollbackEngine(cacheDir, backupName || null);
  });

  ipcMain.handle('dialog:pick-replay', async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Select TETR.IO Replays',
      filters: [{ name: 'TETR.IO Replays', extensions: ['ttr', 'ttrm', 'json'] }],
      properties: ['openFile', 'multiSelections'],
    });
    return res.canceled ? null : res.filePaths;
  });

  ipcMain.handle('dialog:pick-output', async (_ev, defaultPath) => {
    const res = await dialog.showSaveDialog(mainWin, {
      title: 'Save MP4 Video',
      defaultPath: defaultPath || 'replay.mp4',
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
    });
    return res.canceled ? null : res.filePath;
  });

  ipcMain.handle('dialog:pick-output-dir', async (_ev, current) => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Choose Default Output Folder',
      defaultPath: current && fs.existsSync(current) ? current : undefined,
      properties: ['openDirectory'],
    });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:pick-media', async (_ev, kind) => {
    if (kind === 'bgm') {
      const res = await dialog.showOpenDialog(mainWin, {
        title: 'Select Custom BGM (one or more audio files)',
        filters: [{ name: 'Audio', extensions: ['mp3', 'ogg', 'wav', 'flac', 'm4a', 'aac', 'opus'] }],
        properties: ['openFile', 'multiSelections'],
      });
      return res.canceled ? null : res.filePaths;
    }
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Select Custom Background',
      filters: [{ name: 'Image', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:pick-appearance', async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Select TETR.IO Config (.ttc) or TETR.IO+ (.tpse)',
      filters: [{ name: 'TETR.IO Appearance', extensions: ['ttc', 'tpse'] }],
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:pick-tp-asset', async (_ev, kind) => {
    if (kind === 'sfx') {
      const res = await dialog.showOpenDialog(mainWin, {
        title: 'Select Custom SFX (.tpse, .zip, .mp3, .ogg, .wav)',
        filters: [
          { name: 'Custom SFX (.tpse, .zip, audio)', extensions: ['tpse', 'zip', 'mp3', 'ogg', 'wav'] },
          { name: 'TETR.IO+ Pack (.tpse)', extensions: ['tpse'] },
          { name: 'Audio (.mp3, .ogg, .wav)', extensions: ['mp3', 'ogg', 'wav'] },
          { name: 'ZIP Archive (.zip)', extensions: ['zip'] },
        ],
        properties: ['openFile', 'multiSelections'],
      });
      return res.canceled ? null : res.filePaths;
    }
    if (kind === 'sfx_folder') {
      const res = await dialog.showOpenDialog(mainWin, {
        title: 'Select Custom SFX Folder',
        properties: ['openDirectory'],
      });
      return res.canceled ? null : res.filePaths;
    }
    const cfg =
      kind === 'image'
        ? { title: 'Select Custom Image (PNG / JPG / WEBP)', filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] }
        : kind === 'audio'
          ? { title: 'Select Custom BGM Audio (OGG / MP3 / WAV / FLAC)', filters: [{ name: 'Audio', extensions: ['ogg', 'mp3', 'wav', 'flac'] }] }
          : { title: 'Select TETR.IO+ Pack (.tpse)', filters: [{ name: 'TETR.IO+ Pack', extensions: ['tpse'] }] };
    const res = await dialog.showOpenDialog(mainWin, { ...cfg, properties: ['openFile'] });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('app:inspect-replay', async (_ev, filePath) => {
    const info = await readReplay(filePath);
    const opts = findB2bOptions(info.replay);
    const season1 = !info.singleplayer && Boolean(opts && opts.b2bchaining === true && !opts.b2bcharging);
    const lb = info.replay?.replay?.leaderboard || info.replay?.leaderboard || [];
    const wins = Array.isArray(lb) ? lb.map((p) => Number(p?.wins) || 0).sort((a, b) => b - a) : [];
    const maxWinBy = !info.singleplayer && wins.length >= 2 ? Math.max(1, wins[0] - wins[1]) : 1;
    return {
      path: info.path,
      filename: info.filename,
      singleplayer: info.singleplayer,
      mode: info.mode,
      players: info.players,
      roundCount: info.roundCount,
      totalFrames: info.totalFrames,
      estimatedSeconds: info.estimatedSeconds,
      roundFrames: (info.rounds || []).map((r) => r.frames),
      season1,
      maxWinBy,
    };
  });

  ipcMain.handle('app:search-player-replays', async (_ev, rawUsername) => {
    const uname = String(rawUsername || '').trim().toLowerCase();
    if (uname.length < 2 || uname.length > 32 || !/^[a-z0-9_-]+$/.test(uname)) {
      throw new Error('Invalid username.');
    }
    const headers = { 'User-Agent': `Trdr/${pkg.version || '0.9.0'}` };
    const res = await net.fetch(`https://ch.tetr.io/api/users/${encodeURIComponent(uname)}`, {
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`Player "${uname}" not found.`);
    const parsed = await res.json();
    const d = parsed?.success === true ? parsed.data : null;
    if (!d?._id) throw new Error(`Player "${uname}" not found.`);
    const userId = d._id;
    const username = d.username || uname;
    const [sumRes, league, zenith, lines40, blitz] = await Promise.all([
      net
        .fetch(`https://ch.tetr.io/api/users/${encodeURIComponent(userId)}/summaries/league`, {
          headers,
          signal: AbortSignal.timeout(12000),
        })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchModeRecent(userId, 'league', username),
      fetchModeRecent(userId, 'zenith', username),
      fetchModeRecent(userId, '40l', username),
      fetchModeRecent(userId, 'blitz', username),
    ]);
    const sd = sumRes?.data || {};
    const rank = sd.rank && sd.rank !== 'z' ? sd.rank.toLowerCase() : d.league?.rank && d.league.rank !== 'z' ? d.league.rank.toLowerCase() : null;
    return {
      id: userId,
      username,
      country: d.country || null,
      avatarRevision: d.avatar_revision > 0 ? d.avatar_revision : null,
      tr: sd.tr > 0 ? sd.tr : d.league?.tr > 0 ? d.league.tr : null,
      rank,
      standing: sd.standing > 0 ? sd.standing : null,
      league,
      zenith,
      lines40,
      blitz,
    };
  });

  ipcMain.handle('app:get-player-mini', async (_ev, userId) => {
    const uid = String(userId || '').trim();
    if (!uid) throw new Error('Missing user ID.');
    const res = await net.fetch(`https://ch.tetr.io/api/users/${encodeURIComponent(uid)}`, {
      headers: { 'User-Agent': `Trdr/${pkg.version || '0.9.0'}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error('Failed to fetch user.');
    const d = (await res.json())?.data;
    if (!d) throw new Error('User not found.');
    return {
      id: d._id || uid,
      username: d.username || '',
      country: d.country || null,
      avatarRevision: d.avatar_revision > 0 ? d.avatar_revision : null,
    };
  });

  ipcMain.handle('app:fetch-replay-by-id', async (_ev, rawInput) => {
    const raw = String(rawInput || '').trim();
    const rMatch = raw.match(/(?:^|[#/:\s])r:([a-zA-Z0-9_-]{6,32})/i) || raw.match(/\/(?:replay|r)\/([a-zA-Z0-9_-]{6,32})/i);
    const id = (rMatch ? rMatch[1] : raw.replace(/^r:/i, '')).trim();
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(id)) {
      throw new Error('Invalid Replay ID. Example: 6e4710799417 or https://tetr.io/#r:6e4710799417');
    }

    const res = await net.fetch(`https://inoue.szy.lol/api/replay/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(res.status === 404 ? `Replay "${id}" not found.` : `Failed to download replay (HTTP ${res.status}).`);
    }
    const text = await res.text();
    let parsedJson;
    try {
      parsedJson = JSON.parse(text);
    } catch {
      throw new Error('Downloaded replay is not valid JSON.');
    }
    if (!parsedJson || typeof parsedJson !== 'object' || parsedJson.success === false) {
      throw new Error(parsedJson?.error || `Replay "${id}" not found.`);
    }

    const isMulti = Array.isArray(parsedJson.replay?.rounds) || Array.isArray(parsedJson.rounds);
    const ext = isMulti ? '.ttrm' : '.ttr';
    const replaysDir = path.join(getCacheDir(), 'replays');
    await fsp.rm(replaysDir, { recursive: true, force: true }).catch(() => {});
    await fsp.mkdir(replaysDir, { recursive: true });
    const savedPath = path.join(replaysDir, `${id}${ext}`);
    await fsp.writeFile(savedPath, text, 'utf8');

    return {
      id,
      path: savedPath,
      suggestedOutputPath: path.join(app.getPath('downloads'), `${id}.mp4`),
    };
  });

  let currentRenderAbort = null;
  currentRenderAbortRef = () => Boolean(currentRenderAbort);
  let nextClipId = 1;
  const clipWaiters = new Map();
  const clipServer = createClipServer({
    cacheDir,
    emit: (obj) => {
      if (obj?.type === 'clip-progress') {
        sendProgress(obj);
      } else if (obj?.type === 'clip-done') {
        const w = clipWaiters.get(obj.id);
        if (w) {
          clipWaiters.delete(obj.id);
          w.resolve(obj.outputPath);
        }
      } else if (obj?.type === 'snapshot-done') {
        const w = clipWaiters.get(obj.id);
        if (w) {
          clipWaiters.delete(obj.id);
          w.resolve(obj.snapshot);
        }
      } else if (obj?.type === 'clip-error' || obj?.type === 'snapshot-error') {
        const w = clipWaiters.get(obj.id);
        if (w) {
          clipWaiters.delete(obj.id);
          if (obj.message === 'superseded') w.resolve(null);
          else w.reject(new Error(obj.message || 'Preview failed.'));
        }
      }
    },
  });

  teardownClipSession = async () => {
    for (const [, w] of clipWaiters) w.resolve(null);
    clipWaiters.clear();
    await clipServer.close().catch(() => {});
  };

  ipcMain.handle('app:render-clip', async (_ev, options) => {
    if (currentRenderAbort) return { superseded: true };
    const dir = path.join(cacheDir, 'preview-clips');
    await fsp.mkdir(dir, { recursive: true });
    const id = nextClipId++;
    const outPath = path.join(dir, `clip-${id}.mp4`);
    const parts = String(options?.clip || '1:0:4').split(':');
    const clip = {
      round: Number(parts[0]) || 1,
      startSec: Number(parts[1]) || 0,
      durSec: Number(parts[2]) || 4,
    };
    const finalPath = await new Promise((resolve, reject) => {
      clipWaiters.set(id, { resolve, reject });
      clipServer.render({
        id,
        output: outPath,
        clip,
        options: {
          ...options,
          replayPath: options?.replayPath || options?.input,
        },
      });
    });
    if (!finalPath) return { superseded: true };
    return { url: pathToFileURL(finalPath).toString() };
  });

  ipcMain.handle('app:render-layout-preview', async (_ev, options) => {
    if (currentRenderAbort) return { superseded: true };
    const id = nextClipId++;
    const parts = String(options?.clip || '1:0:1').split(':');
    const clip = {
      round: Number(parts[0]) || 1,
      startSec: Number(parts[1]) || 0,
      durSec: 0.2,
    };
    const snap = await new Promise((resolve, reject) => {
      clipWaiters.set(id, { resolve, reject });
      clipServer.snapshot({
        id,
        clip,
        options: {
          ...options,
          replayPath: options?.replayPath || options?.input,
        },
      });
    });
    if (!snap) return { superseded: true };
    return snap;
  });

  ipcMain.handle('app:get-layout-assets', async () => {
    try {
      const manifestRaw = await fsp.readFile(path.join(cacheDir, 'manifest.json'), 'utf8');
      const entries = JSON.parse(manifestRaw)?.entries || {};
      const findAsset = async (patterns, fallbackMime) => {
        for (const pat of patterns) {
          for (const [k, ent] of Object.entries(entries)) {
            if (!ent?.hash || !k.startsWith('GET ')) continue;
            const pathname = k.slice(4).split('?')[0];
            if (pathname.endsWith(pat)) {
              try {
                const buf = await fsp.readFile(path.join(cacheDir, 'objects', ent.hash));
                const mime = ent.type || fallbackMime;
                return `data:${mime};base64,${buf.toString('base64')}`;
              } catch { }
            }
          }
        }
        return null;
      };
      return {
        hunFont: await findAsset(['/res/font/hun2.ttf', '/res/font/hun.ttf'], 'font/ttf'),
        queuePng: await findAsset(['/res/skins/board/generic/queue.png'], 'image/png'),
        gridPng: await findAsset(['/res/skins/board/generic/grid.png'], 'image/png'),
        boardPng: await findAsset(['/res/skins/board/generic/board.png'], 'image/png'),
        minoPng: await findAsset(['/res/skins/minos/tetrio.2x.png', '/res/skins/minos/tetrio.png'], 'image/png'),
      };
    } catch {
      return {};
    }
  });

  ipcMain.handle('app:stop-clip', async () => {
    for (const [, w] of clipWaiters) w.resolve(null);
    clipWaiters.clear();
    await clipServer.close().catch(() => {});
    return true;
  });

  ipcMain.handle('app:open-folder', async (_ev, filePath) => {
    if (filePath) shell.showItemInFolder(filePath);
  });

  ipcMain.handle('app:open-external', async (_ev, url) => {
    if (url && /^https?:\/\//i.test(String(url))) await shell.openExternal(String(url));
  });

  ipcMain.handle('app:check-update', async () => {
    const current = pkg.version || '0.0.0';
    const parseVer = (v) => {
      const clean = String(v || '').trim().replace(/^[vV]/, '').split('-')[0];
      return clean.split('.').map((p) => Number(p) || 0);
    };
    const cmpVer = (a, b) => {
      for (let i = 0; i < 3; i++) {
        if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0);
      }
      return 0;
    };
    let tag = '';
    let releaseUrl = 'https://github.com/Airyudayo/Trdr/releases';
    let releaseName = '';
    try {
      const res = await net.fetch('https://api.github.com/repos/Airyudayo/Trdr/releases/latest', {
        headers: { 'User-Agent': `Trdr/${current}`, Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      tag = String(data?.tag_name || '');
      releaseUrl = data?.html_url || releaseUrl;
      releaseName = data?.name || tag;
    } catch {
      // Fallback to the public redirect URL (avoids GitHub REST API 403 rate limits)
      const redir = await net.fetch('https://github.com/Airyudayo/Trdr/releases/latest', {
        headers: { 'User-Agent': `Trdr/${current}` },
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      const m = String(redir?.url || '').match(/\/releases\/tag\/([^/?#]+)/);
      if (!m) throw new Error('Could not check latest release on GitHub.');
      tag = decodeURIComponent(m[1]);
      releaseUrl = redir.url;
      releaseName = tag;
    }
    const latest = tag.replace(/^[vV]/, '');
    return {
      currentVersion: current,
      latestVersion: latest,
      hasUpdate: Boolean(latest) && cmpVer(parseVer(latest), parseVer(current)) > 0,
      releaseUrl,
      releaseName,
    };
  });

  ipcMain.handle('app:check-engine-update', async () => {
    const ready = await hasPreparedClient(cacheDir);
    const current = await getCachedEngineVersion(cacheDir);
    const res = await net.fetch('https://tetr.io/', {
      headers: { 'User-Agent': `Trdr/${pkg.version || '0.9.0'}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Failed to reach tetr.io (HTTP ${res.status})`);
    const html = await res.text();
    const latest = extractHv(html);
    if (!latest) throw new Error('Could not determine live TETR.IO engine version.');
    return {
      ready,
      currentVersion: current,
      latestVersion: latest,
      hasUpdate: !ready || current !== latest,
    };
  });

  ipcMain.handle('app:get-audio-duration', async (_ev, source) => getAudioDuration(source, cacheDir));
  ipcMain.handle('app:clear-music-cache', async () => clearMusicCacheDir(cacheDir));
  ipcMain.handle('app:set-clear-music-on-exit', async (_ev, enabled) => {
    clearMusicOnExit = Boolean(enabled);
    return { enabled: clearMusicOnExit };
  });

  ipcMain.handle('app:start-render', async (_ev, options) => {
    if (currentRenderAbort) {
      throw new Error('A render is already in progress.');
    }
    currentRenderAbort = new AbortController();
    // Tear down any active preview clip session first so its IPC handlers don't collide with renderReplay
    for (const [, w] of clipWaiters) w.resolve(null);
    clipWaiters.clear();
    await clipServer.close().catch(() => {});
    try {
      return await renderReplay({
        ...options,
        cacheDir,
        signal: currentRenderAbort.signal,
        onProgress: sendProgress,
      });
    } finally {
      currentRenderAbort = null;
    }
  });

  ipcMain.handle('app:stop-render', async () => {
    if (currentRenderAbort) {
      currentRenderAbort.abort();
      return true;
    }
    return false;
  });
});

app.on('will-quit', () => {
  // only the Electron UI cleans up its downloads: the engine processes the native UI starts (setup,
  // preview, render) quit all the time and would delete a replay it just downloaded for rendering
  if (isCliMode) return;
  try {
    fs.rmSync(path.join(getCacheDir(), 'replays'), { recursive: true, force: true });
    if (clearMusicOnExit) {
      const mediaDir = path.join(getCacheDir(), 'custom-media');
      if (fs.existsSync(mediaDir)) {
        for (const name of fs.readdirSync(mediaDir)) {
          if (MUSIC_CACHE_EXTS.has(path.extname(name).toLowerCase())) {
            try { fs.unlinkSync(path.join(mediaDir, name)); } catch {}
          }
        }
      }
    }
  } catch {}
});

app.on('window-all-closed', () => {
  if (isCliMode) return;
  if (process.platform !== 'darwin') app.quit();
});

