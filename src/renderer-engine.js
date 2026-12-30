const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { BrowserWindow, session, ipcMain } = require('electron');
const session_ = session;
const { installOfflineClientProtocol, hasPreparedClient, prepareClient, findFfmpegPath, ensureFfmpeg } = require('./client-cache');
const { HIDE_REPLAY_UI_CSS } = require('./client-patcher');
const { readReplay, buildTetrioPlusAppearance, parseRoundSelection } = require('./replay');

function getFfmpegPath(cacheDir = null) {
  return findFfmpegPath(cacheDir) || 'ffmpeg';
}

function extractYouTubeId(urlStr) {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'm.youtube.com') {
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/);
      if (m) return m[1];
    }
  } catch { }
  return null;
}

function runProcess(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (c) => { stdout += c.toString(); });
    proc.stderr.on('data', (c) => { stderr += c.toString(); });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} exited with code ${code}: ${stderr.slice(-500) || stdout.slice(-500)}`));
    });
  });
}

async function ensureYtDlp(cacheDir, onProgress = () => { }) {
  try {
    await runProcess('yt-dlp', ['--version']);
    return 'yt-dlp';
  } catch { }
  const binName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const binDir = path.join(path.dirname(path.resolve(cacheDir)), 'bin');
  const localBin = path.join(binDir, binName);
  if (fs.existsSync(localBin) && fs.statSync(localBin).size > 0) return localBin;

  await fsp.mkdir(binDir, { recursive: true });
  onProgress({ stage: 'Downloading yt-dlp for URL audio...', progress: 0.01 });
  const dlUrl = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${binName}`;
  const res = await fetch(dlUrl, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Failed to download yt-dlp (HTTP ${res.status})`);
  const ab = await res.arrayBuffer();
  const tmp = `${localBin}.part`;
  await fsp.writeFile(tmp, Buffer.from(ab));
  if (process.platform !== 'win32') await fsp.chmod(tmp, 0o755);
  await fsp.rename(tmp, localBin);
  return localBin;
}

async function fetchYouTubeTitle(urlStr) {
  if (!extractYouTubeId(urlStr)) return '';
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(urlStr)}&format=json`, { redirect: 'follow' });
    if (!res.ok) return '';
    const data = await res.json();
    return String(data?.title || '').trim();
  } catch {
    return '';
  }
}

async function resolveCustomMediaUrl(rawValue, kind, cacheDir, onProgress = () => { }) {
  const val = String(rawValue || '').trim();
  if (!val || !/^https?:\/\//i.test(val)) return { path: val, title: '' };

  const mediaDir = path.join(cacheDir, 'custom-media');
  await fsp.mkdir(mediaDir, { recursive: true });
  const hash = crypto.createHash('sha256').update(`${kind}:${val}`).digest('hex').slice(0, 20);
  const titleFile = path.join(mediaDir, `${hash}.title`);

  const existing = (await fsp.readdir(mediaDir).catch(() => []))
    .find((f) => f.startsWith(`${hash}.`) && !f.endsWith('.title') && !f.endsWith('.part'));
  if (existing) {
    const filePath = path.join(mediaDir, existing);
    const st = await fsp.stat(filePath).catch(() => null);
    if (st?.size > 0) {
      let title = (await fsp.readFile(titleFile, 'utf8').catch(() => '')).trim();
      if (!title && kind === 'bgm') {
        title = await fetchYouTubeTitle(val);
        if (!title) {
          try {
            const ytDlp = await ensureYtDlp(cacheDir, onProgress);
            const { stdout } = await runProcess(ytDlp, ['--no-playlist', '--get-title', val]);
            title = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() || '';
          } catch { }
        }
        if (title) await fsp.writeFile(titleFile, title).catch(() => { });
      }
      return { path: filePath, title };
    }
  }

  onProgress({ stage: `Downloading custom ${kind === 'bg' ? 'background' : 'BGM'} from URL...`, progress: 0.01 });

  if (kind === 'bg') {
    const ytId = extractYouTubeId(val);
    const targetUrl = ytId ? `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg` : val;
    let res = await fetch(targetUrl, { redirect: 'follow' });
    if (!res.ok && ytId) res = await fetch(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Failed to fetch background URL (HTTP ${res.status})`);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : '.jpg';
    const outPath = path.join(mediaDir, `${hash}${ext}`);
    await fsp.writeFile(outPath, Buffer.from(await res.arrayBuffer()));
    return { path: outPath, title: '' };
  }

  // BGM: direct audio link or YouTube/media link via yt-dlp
  const directExtMatch = new URL(val).pathname.match(/\.(mp3|ogg|wav|flac|m4a|aac|opus)$/i);
  if (directExtMatch) {
    const res = await fetch(val, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Failed to fetch BGM URL (HTTP ${res.status})`);
    const ext = directExtMatch[0].toLowerCase();
    const outPath = path.join(mediaDir, `${hash}${ext}`);
    await fsp.writeFile(outPath, Buffer.from(await res.arrayBuffer()));
    const rawName = decodeURIComponent(path.basename(new URL(val).pathname, ext));
    await fsp.writeFile(titleFile, rawName).catch(() => { });
    return { path: outPath, title: rawName };
  }

  const ytDlp = await ensureYtDlp(cacheDir, onProgress);
  const ffmpegBin = getFfmpegPath(cacheDir);
  const ffmpegDir = path.isAbsolute(ffmpegBin) ? path.dirname(ffmpegBin) : null;
  const outTpl = path.join(mediaDir, `${hash}.%(ext)s`);
  const ytArgs = [
    '--no-playlist',
    '-f', 'bestaudio',
    '-x', '--audio-format', 'mp3',
    '--no-simulate',
    '--print', 'title',
    '-o', outTpl,
  ];
  if (ffmpegDir) ytArgs.push('--ffmpeg-location', ffmpegDir);
  ytArgs.push(val);
  const { stdout } = await runProcess(ytDlp, ytArgs);
  let title = stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('[')).pop() || '';
  if (!title) title = await fetchYouTubeTitle(val);
  if (title) await fsp.writeFile(titleFile, title).catch(() => { });
  const saved = (await fsp.readdir(mediaDir).catch(() => []))
    .find((f) => f.startsWith(`${hash}.`) && !f.endsWith('.title') && !f.endsWith('.part'));
  if (!saved) throw new Error('yt-dlp finished but no audio file was produced.');
  return { path: path.join(mediaDir, saved), title };
}

async function resolveCustomBgmList(videoOverrides, cacheDir, onProgress = () => { }) {
  const rawList = Array.isArray(videoOverrides.custombgmlist) && videoOverrides.custombgmlist.length > 0
    ? videoOverrides.custombgmlist
    : (videoOverrides.custombgm ? [{ source: videoOverrides.custombgm, title: '', artist: '' }] : []);
  const resolved = [];
  for (const item of rawList) {
    const src = String(item?.source || '').trim();
    if (!src) continue;
    const r = await resolveCustomMediaUrl(src, 'bgm', cacheDir, onProgress);
    if (!r.path) continue;
    resolved.push({
      path: r.path,
      title: String(item?.title || '').trim() || r.title || '',
      artist: String(item?.artist || '').trim(),
    });
  }
  videoOverrides.custombgmlist = resolved;
  videoOverrides.custombgm = resolved[0]?.path || '';
  videoOverrides.custombgmtitle = resolved[0]?.title || '';

  const rawFloors = videoOverrides.qpbgmfloors && typeof videoOverrides.qpbgmfloors === 'object'
    ? videoOverrides.qpbgmfloors
    : null;
  const resolvedFloors = {};
  if (rawFloors) {
    for (let f = 1; f <= 10; f++) {
      const item = rawFloors[String(f)] || rawFloors[f];
      const src = String(item?.source || item?.path || '').trim();
      if (!src) continue;
      const r = await resolveCustomMediaUrl(src, 'bgm', cacheDir, onProgress);
      if (!r.path) continue;
      resolvedFloors[String(f)] = {
        path: r.path,
        title: String(item?.title || '').trim() || r.title || '',
        artist: String(item?.artist || '').trim(),
      };
    }
  }
  videoOverrides.qpbgmfloors = resolvedFloors;
}

function runFfmpeg(args, cacheDir = null, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Render stopped by user.'));
      return;
    }
    const proc = spawn(getFfmpegPath(cacheDir), args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    let killed = false;
    const onAbort = () => {
      killed = true;
      try { if (!proc.killed) proc.kill('SIGKILL'); } catch { }
      reject(new Error('Render stopped by user.'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      if (!killed) reject(new Error(`Failed to launch ffmpeg: ${err.message}`));
    });
    proc.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (killed) return;
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}:\n${stderr.slice(-1500)}`));
    });
  });
}

async function assertOutputWritable(absOutput) {
  const outDir = path.dirname(absOutput);
  const probe = path.join(outDir, `.trdr-write-test-${process.pid}-${Date.now()}`);
  try {
    await fsp.writeFile(probe, '');
    await fsp.rm(probe, { force: true });
  } catch (err) {
    throw new Error(
      `Can't write to the output folder "${outDir}" (${err.code || err.message}). ` +
      'Pick another folder, or allow Trdr in Windows Security > Controlled folder access.'
    );
  }
  if (fs.existsSync(absOutput)) {
    let fh = null;
    try {
      fh = await fsp.open(absOutput, 'r+');
    } catch (err) {
      throw new Error(
        `"${path.basename(absOutput)}" is open in another program or read-only (${err.code || err.message}). ` +
        'Close it (video player, editor, Discord upload) or choose another file name.'
      );
    } finally {
      await fh?.close().catch(() => { });
    }
  }
}

function nextFreePath(absOutput) {
  const dir = path.dirname(absOutput);
  const ext = path.extname(absOutput);
  const base = path.basename(absOutput, ext);
  for (let n = 2; n < 1000; n++) {
    const p = path.join(dir, `${base} (${n})${ext}`);
    if (!fs.existsSync(p)) return p;
  }
  return path.join(dir, `${base} (${Date.now()})${ext}`);
}

async function moveIntoPlace(tmpPath, absOutput) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await fsp.rm(absOutput, { force: true });
      await fsp.rename(tmpPath, absOutput);
      return absOutput;
    } catch (err) {
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  const alt = nextFreePath(absOutput);
  await fsp.rename(tmpPath, alt);
  return alt;
}

const encoderProbeCache = new Map();

function buildEncoderArgs(encoderName, crf, vaapiDevice = '/dev/dri/renderD128') {
  switch (encoderName) {
    case 'h264_nvenc':
      return {
        inputArgs: [],
        outputArgs: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String(crf), '-b:v', '0', '-pix_fmt', 'yuv420p'],
      };
    case 'h264_amf':
      return {
        inputArgs: [],
        outputArgs: ['-c:v', 'h264_amf', '-bf', '0', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf), '-pix_fmt', 'yuv420p'],
      };
    case 'h264_qsv':
      return {
        inputArgs: [],
        outputArgs: ['-c:v', 'h264_qsv', '-bf', '0', '-preset', 'veryfast', '-global_quality', String(crf), '-pix_fmt', 'nv12'],
      };
    case 'h264_vaapi': {
      const vaapiQp = Math.max(10, Math.min(51, Number(crf) - 4));
      return {
        inputArgs: ['-vaapi_device', vaapiDevice],
        outputArgs: [
          '-filter_threads',
          '4',
          '-sws_flags',
          'fast_bilinear',
          '-vf',
          'format=nv12,hwupload',
          '-c:v',
          'h264_vaapi',
          '-bf',
          '0',
          '-rc_mode',
          'CQP',
          '-qp',
          String(vaapiQp),
          '-g',
          '60',
        ],
      };
    }
    case 'h264_videotoolbox':
      return {
        inputArgs: [],
        outputArgs: [
          '-c:v',
          'h264_videotoolbox',
          '-q:v',
          String(Math.max(1, Math.min(100, Math.round(100 - crf * 2.5)))),
          '-pix_fmt',
          'yuv420p',
        ],
      };
    case 'libx264':
    default:
      return {
        inputArgs: [],
        outputArgs: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'],
      };
  }
}

function probeEncoder(ffmpegPath, encoderName, crf, vaapiDevice) {
  const cacheKey = `${ffmpegPath}::${encoderName}::${vaapiDevice || ''}`;
  if (encoderProbeCache.has(cacheKey)) {
    return Promise.resolve(encoderProbeCache.get(cacheKey));
  }
  return new Promise((resolve) => {
    const { inputArgs, outputArgs } = buildEncoderArgs(encoderName, crf, vaapiDevice);
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      ...inputArgs,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      '256x256',
      '-r',
      '30',
      '-i',
      'pipe:0',
      '-frames:v',
      '5',
      ...outputArgs,
      '-f',
      'null',
      '-',
    ];
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      encoderProbeCache.set(cacheKey, ok);
      resolve(ok);
    };
    const proc = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'ignore'] });
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch { }
      finish(false);
    }, 10000);
    proc.on('error', () => finish(false));
    proc.on('close', (code) => finish(code === 0));
    try {
      proc.stdin.on('error', () => { });
      const frameBuf = Buffer.alloc(256 * 256 * 4);
      for (let i = 0; i < 5; i++) {
        proc.stdin.write(frameBuf);
      }
      proc.stdin.end();
    } catch {
      finish(false);
    }
  });
}

async function resolveVideoEncoder(ffmpegPath, requested = 'auto', crf = 18, onProgress = () => { }) {
  const req = String(requested || 'auto').toLowerCase();
  if (req === 'libx264' || req === 'cpu') {
    return { name: 'libx264', fallback: false, ...buildEncoderArgs('libx264', crf) };
  }

  const platformAuto =
    process.platform === 'win32'
      ? ['h264_nvenc', 'h264_amf', 'h264_qsv']
      : process.platform === 'darwin'
        ? ['h264_videotoolbox']
        : ['h264_nvenc', 'h264_vaapi', 'h264_qsv'];

  const candidates = req === 'auto' ? platformAuto : [req];
  for (const cand of candidates) {
    if (cand === 'h264_vaapi') {
      for (const dev of ['/dev/dri/renderD128', '/dev/dri/renderD129']) {
        if (fs.existsSync(dev) && (await probeEncoder(ffmpegPath, 'h264_vaapi', crf, dev))) {
          return { name: 'h264_vaapi', fallback: false, ...buildEncoderArgs('h264_vaapi', crf, dev) };
        }
      }
    } else if (await probeEncoder(ffmpegPath, cand, crf)) {
      return { name: cand, fallback: false, ...buildEncoderArgs(cand, crf) };
    }
  }

  const fallback = req !== 'auto';
  if (fallback) {
    onProgress({ stage: `${req} unavailable, falling back to CPU (libx264)...`, progress: 0.02 });
  }
  return { name: 'libx264', fallback, ...buildEncoderArgs('libx264', crf) };
}

function createCapturePageHandler({ ses, width, height, isZenith }) {
  const liveAvatarCache = new Map();
  const resolveLiveAvatarUrl = async (meta) => {
    if (!meta || meta.role === 'anon' || (!meta.id && !meta.username)) return null;
    const key = String(meta.id || meta.username).toLowerCase();
    if (liveAvatarCache.has(key)) return liveAvatarCache.get(key);
    let url = null;
    try {
      const lookup = encodeURIComponent(String(meta.username || meta.id).toLowerCase());
      const res = await fetch(`https://ch.tetr.io/api/users/${lookup}`, {
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const json = await res.json();
        const u = json?.data;
        if (u?._id && u?.avatar_revision) {
          url = `https://tetr.io/user-content/avatars/${u._id}.jpg?rv=${u.avatar_revision}`;
        }
      }
    } catch { }
    liveAvatarCache.set(key, url);
    return url;
  };
  return async (_ev, payload) => {
    if (!payload || typeof payload.resultsHtml !== 'string') return null;
    let offWin = null;
    try {
      offWin = new BrowserWindow({
        width,
        height,
        show: false,
        transparent: true,
        frame: false,
        useContentSize: true,
        enableLargerThanScreen: true,
        webPreferences: {
          session: ses,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          offscreen: true,
        },
      });
      offWin.setContentSize(width, height);
      offWin.webContents.setZoomFactor(1);
      let latestImage = null;
      offWin.webContents.on('paint', (_e, _dirty, image) => {
        if (image && !image.isEmpty()) latestImage = image;
      });
      const footerBg = isZenith ? 'rgba(24, 28, 39, 0.92)' : 'rgba(24, 38, 28, 0.92)';
      const footerBorder = isZenith ? 'rgba(101, 116, 151, 0.55)' : 'rgba(110, 175, 125, 0.48)';
      const footerTextCol = isZenith ? '#b8c8eb' : '#d8f3dc';
      const extraCss = payload.isWaitstate
        ? `
        html, body { width: 100% !important; height: 100% !important; background: transparent !important; overflow: hidden !important; margin: 0 !important; padding: 0 !important; }
        #waitstate { display: block !important; opacity: 1 !important; animation: none !important; transition: none !important; }
        #waitstate::after, #waitstate_header, #waitstate_description, #waitstate_vs, #waitstate_a, #waitstate_b, #waitstate_next { animation: none !important; transition: none !important; }
        #waitstate_forfeit_shade, #waitstate_forfeit_true { display: none !important; }
        #waitstate_next { white-space: nowrap !important; }
        .waitstate_player.disconnected > div::after { display: none !important; }
      `
        : payload.isProfileModal
          ? `
        html, body { width: 100% !important; height: 100% !important; background: transparent !important; overflow: hidden !important; margin: 0 !important; padding: 0 !important; }
        .oob_modal.tetra_modal { position: relative !important; top: 0 !important; left: 0 !important; transform: none !important; margin: 24px !important; opacity: 1 !important; animation: none !important; transition: none !important; max-height: none !important; background-color: rgba(36, 62, 37, 0.91) !important; }
        .tetra_modal_close, .tetra_modal_action, .tetra_modal_jump { display: none !important; }
      `
          : `
        html, body { width: 100% !important; height: 100% !important; background: transparent !important; overflow: hidden !important; margin: 0 !important; padding: 0 !important; }
        #results { position: fixed !important; ${payload.isFullStats ? 'top: 0 !important; left: 0 !important; right: 0 !important; bottom: auto !important; height: auto !important; max-height: none !important; overflow: visible !important;' : 'inset: 0 !important; overflow: hidden !important; justify-content: safe center !important;'} margin: 0 auto !important; padding: ${payload.isFullStats ? '1.2vh 0 64px 0' : (isZenith ? '1.2vh 0 44px 0' : '2.5vh 0 44px 0')} !important; display: flex !important; flex-direction: column !important; align-items: center !important; zoom: ${isZenith ? '0.66' : '0.84'} !important; background: transparent !important; opacity: 1 !important; transform: none !important; transition: none !important; animation: none !important; }
        #results > .scroller_block { margin-left: auto !important; margin-right: auto !important; }
        #multilogview { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; height: auto !important; overflow: visible !important; background: transparent !important; opacity: 1 !important; transform: none !important; transition: none !important; animation: none !important; }
        #multilogview .right_scroller { position: relative !important; top: 0 !important; height: auto !important; max-height: none !important; overflow: visible !important; padding-top: 2.5vh !important; padding-bottom: 56px !important; margin: 0 auto !important; }
        #multilog { height: auto !important; max-height: none !important; overflow: visible !important; }
        #footer { position: fixed !important; left: 0 !important; right: 0 !important; bottom: 0 !important; margin: 0 !important; height: 34px !important; width: 100% !important; max-width: none !important; background: ${footerBg} !important; border-top: 1.5px solid ${footerBorder} !important; display: ${isZenith ? 'none' : 'flex'} !important; align-items: center !important; padding: 0 18px !important; box-sizing: border-box !important; z-index: 50 !important; opacity: 1 !important; transform: none !important; }
        #footer > *:not(#footer_text) { display: none !important; }
        #footer_text { font-family: HUN, sans-serif !important; font-size: 16px !important; font-weight: 600 !important; letter-spacing: 0.04em !important; color: ${footerTextCol} !important; text-transform: uppercase !important; line-height: 1 !important; white-space: nowrap !important; }
        #handling_item_arr::after, #handling_item_das::after { content: 'F'; opacity: .3; font-size: .6em; text-shadow: none; }
        #handling_item_sdf::after { content: 'X'; opacity: .3; font-size: .6em; text-shadow: none; }
        #results_starter_anchor, #results_replayinfo_anchor, .watchreplay, .tweetreplay, .downloadreplay, #resubmitreplay_results, .disputed_submission, .retry_submission, #ceriad-soloresults-lb, #multilog_back, #multilog_download, #multilog_watch { display: none !important; }
      `;
      if (payload.isWaitstate && Array.isArray(payload.waitstatePlayers)) {
        const liveA = await resolveLiveAvatarUrl(payload.waitstatePlayers[0]);
        const liveB = await resolveLiveAvatarUrl(payload.waitstatePlayers[1]);
        if (liveA) {
          payload.resultsHtml = payload.resultsHtml.replace(
            /(<img[^>]*id="waitstate_a_avatar"[^>]*src=")[^"]*(")/i,
            `$1${liveA}$2`
          );
        }
        if (liveB) {
          payload.resultsHtml = payload.resultsHtml.replace(
            /(<img[^>]*id="waitstate_b_avatar"[^>]*src=")[^"]*(")/i,
            `$1${liveB}$2`
          );
        }
      }
      const html = `<!DOCTYPE html><html class="${payload.htmlClass || ''}" style="${payload.htmlStyle || ''}"><head><base href="https://tetr.io/">${payload.headHtml || ''}<style>${extraCss}</style></head><body class="${payload.bodyClass || ''}" style="${payload.bodyStyle || ''}" ${payload.bodyDataAttrs || ''}>${payload.resultsHtml}${payload.footerHtml || ''}</body></html>`;
      await offWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`, {
        baseURLForDataURL: 'https://tetr.io/',
      });
      await offWin.webContents
        .executeJavaScript(
          `document.fonts.ready
            .then(() => Promise.all([...document.images].filter(i => !i.complete).map(i => new Promise(r => { i.onload = r; i.onerror = r; setTimeout(r, 2500); }))))
            .then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 220)))))`
        )
        .catch(() => { });
      if (payload.isWaitstate) {
        const wsBounds = await offWin.webContents
          .executeJavaScript(`(() => {
            const el = document.getElementById('waitstate');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const nextEl = document.getElementById('waitstate_next');
            const nr = nextEl ? nextEl.getBoundingClientRect() : r;
            const top = Math.min(r.top, nr.top);
            const bottom = Math.max(r.bottom, nr.bottom + 8);
            const rectOf = (id) => {
              const sEl = document.getElementById(id);
              if (!sEl) return null;
              const sr = sEl.getBoundingClientRect();
              return { x: sr.left, y: sr.top, width: sr.width, height: sr.height };
            };
            return {
              top,
              bottom,
              height: bottom - top,
              scoreRectA: rectOf('waitstate_a_score'),
              scoreRectB: rectOf('waitstate_b_score'),
              avatarRectA: rectOf('waitstate_a_avatar'),
              avatarRectB: rectOf('waitstate_b_avatar'),
            };
          })()`)
          .catch(() => null);
        latestImage = null;
        offWin.webContents.invalidate();
        for (let i = 0; i < 20; i++) {
          if (latestImage) break;
          await new Promise((r) => setTimeout(r, 40));
        }
        const pageImg = await offWin.webContents.capturePage();
        if (!pageImg || pageImg.isEmpty()) return null;
        return {
          dataUrl: pageImg.toDataURL(),
          top: wsBounds?.top ?? 0,
          bottom: wsBounds?.bottom ?? height,
          scoreRectA: wsBounds?.scoreRectA || null,
          scoreRectB: wsBounds?.scoreRectB || null,
          avatarRectA: wsBounds?.avatarRectA || null,
          avatarRectB: wsBounds?.avatarRectB || null,
        };
      }
      if (payload.isProfileModal) {
        const modalRect = await offWin.webContents
          .executeJavaScript(`(() => {
            const el = document.querySelector('.tetra_modal');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const pad = 16;
            const x = Math.max(0, Math.floor(r.left - pad));
            const y = Math.max(0, Math.floor(r.top - pad));
            const right = Math.min(${width}, Math.ceil(r.right + pad));
            const bottom = Math.min(${height}, Math.ceil(r.bottom + pad));
            return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
          })()`)
          .catch(() => null);
        latestImage = null;
        offWin.webContents.invalidate();
        for (let i = 0; i < 20; i++) {
          if (latestImage) break;
          await new Promise((r) => setTimeout(r, 40));
        }
        const pageImg = await offWin.webContents.capturePage(modalRect || undefined);
        if (!pageImg || pageImg.isEmpty()) return null;
        return { dataUrl: pageImg.toDataURL() };
      }
      const layoutInfo = await offWin.webContents
        .executeJavaScript(`(() => {
          const resEl = document.getElementById('results');
          if (${Number(payload.forcedRootFontPx) > 0 ? 'true' : 'false'}) {
            document.documentElement.style.setProperty('font-size', '${Number(payload.forcedRootFontPx) || 16}px', 'important');
          }
          if (${Number(payload.forcedResFontPx) > 0 ? 'true' : 'false'} && resEl) {
            resEl.style.setProperty('font-size', '${Number(payload.forcedResFontPx) || 16}px', 'important');
          }
          if (${Number(payload.forcedZoom) > 0 ? 'true' : 'false'} && resEl) {
            resEl.style.setProperty('zoom', '${Number(payload.forcedZoom) || 0.66}', 'important');
          } else if (${isZenith && !payload.isFullStats ? 'true' : 'false'} && resEl) {
            const avail = ${height} - 44;
            const curZoom = parseFloat(getComputedStyle(resEl).zoom) || 0.66;
            const zoomedH = resEl.scrollHeight * curZoom;
            if (zoomedH > avail && zoomedH > 0) {
              const nextZoom = Math.max(0.42, Math.min(0.75, curZoom * (avail / (zoomedH + 16))));
              resEl.style.setProperty('zoom', String(nextZoom), 'important');
            }
          }
          if (${payload.isFullStats && Number(payload.forcedTop) > 0 ? 'true' : 'false'} && resEl) {
            const curZ = parseFloat(getComputedStyle(resEl).zoom) || 0.66;
            resEl.style.setProperty('padding-top', Math.round(${Number(payload.forcedTop) || 0} / curZ) + 'px', 'important');
            const fb = [...resEl.children].find((c) => {
              const r = c.getBoundingClientRect();
              return r.height > 4 && r.width > 4;
            }) || resEl.querySelector('.scroller_block');
            if (fb) {
              const delta = ${Number(payload.forcedTop) || 0} - fb.getBoundingClientRect().top;
              if (Math.abs(delta) > 0.5) {
                const curPad = parseFloat(getComputedStyle(resEl).paddingTop) || 0;
                resEl.style.setProperty('padding-top', Math.max(0, Math.round(curPad + delta / curZ)) + 'px', 'important');
              }
            }
          }
          const cssW = window.innerWidth || ${width};
          const cssH = window.innerHeight || ${height};
          const cssToTarget = ${width} / Math.max(1, cssW);
          const mlView = document.getElementById('multilogview');
          const el = document.querySelector('#multilogview .right_scroller') || mlView || resEl;
          const playersEl = document.getElementById('multilogplayers');
          const ml = document.getElementById('multilog');
          const ft = document.getElementById('footer');
          const rawFooterH = ft ? Math.ceil(ft.getBoundingClientRect().height) : 0;
          if (!resEl && el && mlView && !${Number(payload.roundCount) > 7 ? 'true' : 'false'}) {
            const avail = Math.max(200, cssH - rawFooterH - 8);
            const curMlZoom = parseFloat(getComputedStyle(el).zoom) || 1;
            const zoomedH = el.scrollHeight * curMlZoom;
            if (zoomedH > avail && zoomedH > 0) {
              const nextMlZoom = Math.max(0.32, Math.min(1, curMlZoom * (avail / (zoomedH + 12))));
              el.style.setProperty('zoom', String(nextMlZoom), 'important');
            }
          }
          const rawRoundsTop = playersEl
            ? Math.max(0, Math.ceil(playersEl.getBoundingClientRect().bottom + 14))
            : (ml ? Math.max(0, Math.floor(ml.getBoundingClientRect().top)) : 0);
          const fullZoom = resEl ? (parseFloat(getComputedStyle(resEl).zoom) || 0.66) : 0.66;
          const mlZoom = el ? (parseFloat(getComputedStyle(el).zoom) || 1) : 1;
          const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
          const resFontPx = resEl ? (parseFloat(getComputedStyle(resEl).fontSize) || 16) : 16;
          const visibleChildren = resEl
            ? [...resEl.children].filter((c) => {
                const r = c.getBoundingClientRect();
                return r.height > 4 && r.width > 4;
              })
            : [];
          const firstBlock = visibleChildren[0] || (resEl ? resEl.querySelector('.scroller_block') : null);
          const lastBlock = visibleChildren.length > 0 ? visibleChildren[visibleChildren.length - 1] : null;
          const topOffset = firstBlock ? Math.max(0, Math.round(firstBlock.getBoundingClientRect().top)) : 0;
          const allRows = document.querySelectorAll('#multilog .multilog_result');
          const lastRow = allRows.length > 0 ? allRows[allRows.length - 1] : null;
          const mlBottom = Math.max(
            ml ? Math.ceil(ml.getBoundingClientRect().bottom) : 0,
            lastRow ? Math.ceil(lastRow.getBoundingClientRect().bottom) : 0
          ) + Math.max(56, rawFooterH + 20);
          const rawFullH = ${payload.isFullStats ? 'true' : 'false'} && resEl
            ? (lastBlock
                ? Math.ceil(lastBlock.getBoundingClientRect().bottom + 24)
                : Math.ceil(Math.max(resEl.getBoundingClientRect().height, resEl.scrollHeight * fullZoom)) + 24)
            : (${isZenith ? 'true' : 'false'} ? cssH : (el ? Math.max(Math.ceil(el.scrollHeight * mlZoom), mlBottom) : cssH));
          return {
            cssW,
            cssH,
            rawFullH,
            rawFooterH,
            fullH: Math.ceil(rawFullH * cssToTarget),
            roundsTop: Math.round(rawRoundsTop * cssToTarget),
            footerH: Math.round(rawFooterH * cssToTarget),
            usedZoom: fullZoom,
            topOffset,
            rootFontPx,
            resFontPx,
            dpr: window.devicePixelRatio || 1,
          };
        })()`)
        .catch(() => ({ cssW: width, cssH: height, rawFullH: height, rawFooterH: 0, fullH: height, roundsTop: 0, footerH: 0, usedZoom: 0.66, topOffset: 0, rootFontPx: 16, resFontPx: 16, dpr: 1 }));
      const cssW = Math.max(1, Number(layoutInfo.cssW) || width);
      const cssH = Math.max(1, Number(layoutInfo.cssH) || height);
      const maxCapCss = payload.isFullStats ? cssH * 6 : cssH * 4;
      const targetCssH = Math.max(cssH, Math.min(maxCapCss, Number(layoutInfo.rawFullH) || cssH));
      const targetH = Math.max(height, Math.round(targetCssH * (width / cssW)));
      const resizeForTall = !payload.isFullStats;
      const expectedCssH = resizeForTall ? targetCssH : cssH;
      if ((resizeForTall && targetCssH > cssH) || cssW !== width) {
        offWin.setContentSize(width, expectedCssH);
      }
      await offWin.webContents
        .executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120))))')
        .catch(() => { });
      latestImage = null;
      offWin.webContents.invalidate();
      for (let i = 0; i < 20; i++) {
        const imgScale = latestImage ? (latestImage.getSize().width / width) : 1;
        if (latestImage && latestImage.getSize().height >= Math.round(expectedCssH * imgScale)) break;
        await new Promise((r) => setTimeout(r, 40));
      }
      if (!latestImage || latestImage.isEmpty()) return null;
      const baseDataUrl = latestImage.toDataURL();
      const imgScale = Math.max(0.1, latestImage.getSize().width / cssW);
      const actualCssH = Math.max(1, Math.round(latestImage.getSize().height / imgScale));
      const extraSlices = [];
      if (targetCssH > actualCssH + 4) {
        const footerCssH = Number(layoutInfo.rawFooterH) || 0;
        const stepH = Math.max(100, actualCssH - footerCssH);
        for (let offset = stepH; offset < targetCssH; offset += stepH) {
          await offWin.webContents
            .executeJavaScript(`new Promise((resolve) => {
              const resEl = document.getElementById('results');
              const target = document.querySelector('#multilogview .right_scroller') || document.getElementById('multilogview') || resEl;
              if (target) {
                const z = parseFloat(getComputedStyle(target).zoom) || 1;
                if (target === resEl) {
                  target.style.setProperty('top', (-${offset} / z) + 'px', 'important');
                } else {
                  target.style.setProperty('margin-top', (-${offset} / z) + 'px', 'important');
                }
              }
              const ft = document.getElementById('footer');
              if (ft) ft.style.setProperty('display', 'none', 'important');
              requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 60)));
            })`)
            .catch(() => { });
          latestImage = null;
          offWin.webContents.invalidate();
          for (let j = 0; j < 20; j++) {
            if (latestImage) break;
            await new Promise((r) => setTimeout(r, 40));
          }
          if (latestImage && !latestImage.isEmpty()) {
            // offset in output pixels, which is what the stitching expects (differs when the page is scaled)
            extraSlices.push({ offset: Math.round(offset * (width / cssW)), dataUrl: latestImage.toDataURL() });
          }
        }
      }
      return {
        dataUrl: baseDataUrl,
        extraSlices: extraSlices.length > 0 ? extraSlices : undefined,
        captureW: width,
        targetH,
        actualCssH,
        roundsTop: Number(layoutInfo.roundsTop) || 0,
        footerH: Number(layoutInfo.footerH) || 0,
        usedZoom: Number(layoutInfo.usedZoom) || 0.66,
        topOffset: Number(layoutInfo.topOffset) || 0,
        rootFontPx: Number(layoutInfo.rootFontPx) || 16,
        resFontPx: Number(layoutInfo.resFontPx) || 16,
      };
    } catch {
      return null;
    } finally {
      try {
        if (offWin && !offWin.isDestroyed()) offWin.destroy();
      } catch { }
    }
  };
}

async function renderReplay({
  replayPath,
  outputPath,
  cacheDir,
  width = 1920,
  height = 1080,
  fps = 60,
  crf = 18,
  roundsSpec = '',
  appearancePath = '',
  graphicsPreset = 'high',
  encoder = 'auto',
  bgOpacity = 100,
  boardOpacity = 85,
  bgmVolume = 1,
  sfxVolume = 1,
  engineSettings = null,
  tetrioPlus = null,
  hudLayout = null,
  countdown = false,
  firstRoundCountdown = true,
  showProfile = true,
  showNowPlaying = false,
  showHeader = false,
  showScoreboard = true,
  showWinnerScreen = true,
  showFinishGame = true,
  showResultScreen = true,
  splitRounds = false,
  roundScreen = false,
  winBy = 1,
  clip = null,
  swapSides = false,
  signal = null,
  onProgress = () => { },
}) {
  const parsed = await readReplay(replayPath, { swapSides: Boolean(swapSides) });
  if (!parsed.singleplayer) applyWinBy(parsed.scoreboard, winBy);
  const modeLower = String(parsed.mode || '').toLowerCase();
  const isZenith = modeLower === 'zenith' || modeLower === 'zenithex';
  const countdownAllowed = !isZenith;
  const useRoundScreen = !clip && !parsed.singleplayer && Boolean(roundScreen);
  // the next round starts with the countdown after the score screen, like in TETR.IO
  const effectiveCountdown = countdownAllowed ? Boolean(countdown) || useRoundScreen : false;
  const effectiveFirstRoundCountdown = countdownAllowed ? Boolean(firstRoundCountdown) : false;
  const effectiveScoreboard = !parsed.singleplayer && Boolean(showScoreboard);
  const appearance = await buildTetrioPlusAppearance({ appearancePath, tetrioPlus });
  const clipRound = clip && !parsed.singleplayer
    ? Math.max(1, Math.min(parsed.roundCount, Math.round(Number(clip.round)) || 1))
    : null;
  const selectedRounds = clip
    ? (clipRound ? [clipRound] : null)
    : parseRoundSelection(roundsSpec, parsed.roundCount);

  if (!(await hasPreparedClient(cacheDir))) {
    onProgress({ stage: 'First-time setup: downloading TETR.IO client...', progress: 0.02 });
    await prepareClient({ cacheDir, replayPath, onProgress });
  }
  await ensureFfmpeg(cacheDir, onProgress);

  let absOutput = path.resolve(outputPath);
  const outDir = path.dirname(absOutput);
  await fsp.mkdir(outDir, { recursive: true });
  await assertOutputWritable(absOutput);

  // Use output directory on disk instead of /tmp (which is tmpfs RAM on Linux)
  const workDir = await fsp.mkdtemp(path.join(outDir, '.tetrio-render-tmp-'));
  const videoOnlyMkv = path.join(workDir, 'video.mkv');
  const rawAudioPath = path.join(workDir, 'audio.f32le');

  let aborted = Boolean(signal?.aborted);
  let rejectAbort = null;
  const abortPromise = new Promise((_resolve, reject) => {
    rejectAbort = reject;
  });
  abortPromise.catch(() => { });
  const raceAbort = (promise) => {
    if (aborted) return Promise.reject(new Error('Render stopped by user.'));
    return Promise.race([promise, abortPromise]);
  };
  const safeWriteStream = (stream, buf) =>
    new Promise((resolve) => {
      if (aborted || !stream || stream.destroyed || stream.writableEnded) {
        resolve();
        return;
      }
      try {
        if (stream.write(buf)) {
          resolve();
          return;
        }
      } catch {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        stream.removeListener('drain', done);
        stream.removeListener('close', done);
        stream.removeListener('error', done);
        signal?.removeEventListener('abort', done);
        resolve();
      };
      stream.once('drain', done);
      stream.once('close', done);
      stream.once('error', done);
      signal?.addEventListener('abort', done, { once: true });
    });

  let encoderMode = 'ffmpeg-pipe';
  const audioStream = fs.createWriteStream(rawAudioPath);
  audioStream.on('error', () => { });

  const ffmpegPath = getFfmpegPath(cacheDir);
  let resolvedEncoder = null;
  let videoProc = null;
  let videoStderr = '';
  let videoProcDone = Promise.resolve();

  function ensureVideoProc(mode = 'ffmpeg-pipe') {
    if (videoProc || aborted) return;
    if (mode === 'webcodecs') {
      encoderMode = 'webcodecs';
      console.log('[Encoder] Using WebCodecs VideoEncoder (GPU) + FFmpeg stream-copy remux');
      onProgress({ stage: 'Using encoder: WebCodecs (GPU)', encoder: 'webcodecs', progress: 0.02 });
      videoProc = spawn(
        ffmpegPath,
        ['-y', '-fflags', '+genpts', '-f', 'h264', '-r', String(fps), '-i', 'pipe:0', '-c:v', 'copy', videoOnlyMkv],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );
    } else {
      encoderMode = 'ffmpeg-pipe';
      videoProc = spawn(
        ffmpegPath,
        [
          ...resolvedEncoder.inputArgs,
          '-y',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          '-s',
          `${width}x${height}`,
          '-r',
          String(fps),
          '-i',
          'pipe:0',
          ...resolvedEncoder.outputArgs,
          videoOnlyMkv,
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );
    }
    videoProc.stdin.on('error', () => { });
    videoProc.stderr.on('data', (c) => {
      videoStderr += c.toString();
    });
    videoProcDone = new Promise((resolve, reject) => {
      videoProc.on('error', (err) => {
        if (aborted) resolve();
        else reject(new Error(`Failed to launch ffmpeg: ${err.message}`));
      });
      videoProc.on('close', (code) => {
        if (code === 0 || aborted) resolve();
        else reject(new Error(`ffmpeg video encoder exited with code ${code}:\n${videoStderr.slice(-1500)}`));
      });
    });
    // Prevent unhandled rejection when killed on Stop Render before await videoProcDone
    videoProcDone.catch(() => { });
  }

  resolvedEncoder = await resolveVideoEncoder(ffmpegPath, encoder, crf, onProgress);
  if (String(encoder || 'auto').toLowerCase() === 'libx264' || String(encoder || 'auto').toLowerCase() === 'cpu') {
    console.log(`[Encoder] Using ${resolvedEncoder.name}`);
    onProgress({ stage: `Using encoder: ${resolvedEncoder.name}`, encoder: resolvedEncoder.name, progress: 0.02 });
    ensureVideoProc('ffmpeg-pipe');
  }

  const videoOverrides = { ...(engineSettings || {}) };
  if (!isChristmasSeason()) videoOverrides.grinch = true;
  if (!isZenith && videoOverrides.custombg) {
    const resolvedBg = await resolveCustomMediaUrl(videoOverrides.custombg, 'bg', cacheDir, onProgress);
    videoOverrides.custombg = resolvedBg.path;
  }
  await resolveCustomBgmList(videoOverrides, cacheDir, onProgress);
  if (videoOverrides.actiontext === 'onlyimportant') videoOverrides.actiontext = 'some';
  else if (videoOverrides.actiontext === 'none') videoOverrides.actiontext = 'off';
  if (typeof videoOverrides.particles === 'number' && Number.isFinite(videoOverrides.particles)) {
    videoOverrides.particles = Math.max(0.1, Math.min(1.5, videoOverrides.particles));
  }
  for (const k of ['bloom', 'chroma', 'flashwave']) {
    if (typeof videoOverrides[k] === 'number' && Number.isFinite(videoOverrides[k])) {
      videoOverrides[k] = Math.max(0, Math.min(2, videoOverrides[k]));
    }
  }
  if (typeof videoOverrides.bounciness === 'number' && Number.isFinite(videoOverrides.bounciness)) {
    videoOverrides.bounciness = Math.max(0, Math.min(2, videoOverrides.bounciness));
  }
  if (typeof videoOverrides.shakiness === 'number' && Number.isFinite(videoOverrides.shakiness)) {
    videoOverrides.shakiness = Math.max(0, Math.min(1.1, videoOverrides.shakiness));
  }
  // Slider = TETR.IO's own Background setting (0% also needs background = 0, nobg alone keeps the image)
  if (Number.isFinite(Number(bgOpacity))) {
    videoOverrides.background = Math.max(0, Math.min(1, Number(bgOpacity) / 100));
    videoOverrides.nobg = Number(bgOpacity) === 0;
  }
  if (typeof boardOpacity === 'number' && !Number.isNaN(boardOpacity)) {
    videoOverrides.boardopacity = Math.max(0, Math.min(1, boardOpacity / 100));
  }

  const partition = `tetrio-render-${Date.now()}`;
  const ses = session.fromPartition(partition, { cache: false });
  const customBackground = isZenith ? '' : String(videoOverrides.custombg || '');
  await installOfflineClientProtocol(ses, cacheDir, { appearance, graphicsPreset, videoOverrides, customBackground });

  const onProgressIpc = (_ev, data) => {
    onProgress(data);
  };
  const onEncoderModeIpc = (_ev, mode) => {
    if (mode !== 'webcodecs' && !videoProc) {
      console.log(`[Encoder] Using ${resolvedEncoder.name}${resolvedEncoder.fallback ? ` (fallback from ${encoder})` : ''}`);
      onProgress({ stage: `Using encoder: ${resolvedEncoder.name}`, encoder: resolvedEncoder.name, progress: 0.02 });
    }
    ensureVideoProc(mode);
  };
  const onVideoChunkIpc = (_ev, buf) => {
    if (aborted) return;
    ensureVideoProc('webcodecs');
    return safeWriteStream(videoProc?.stdin, buf);
  };
  const onRawFrameIpc = (_ev, buf) => {
    if (aborted) return;
    ensureVideoProc('ffmpeg-pipe');
    return safeWriteStream(videoProc?.stdin, buf);
  };
  const onAudioChunkIpc = (_ev, buf) => {
    if (aborted) return;
    return safeWriteStream(audioStream, buf);
  };
  const onCapturePageIpc = createCapturePageHandler({ ses, width, height, isZenith });
  ipcMain.on('render:progress', onProgressIpc);
  ipcMain.on('render:encoder-mode', onEncoderModeIpc);
  ipcMain.handle('render:video-chunk', onVideoChunkIpc);
  ipcMain.handle('render:raw-frame', onRawFrameIpc);
  ipcMain.handle('render:audio-chunk', onAudioChunkIpc);
  ipcMain.handle('render:capture-page', onCapturePageIpc);

  const win = new BrowserWindow({
    width,
    height,
    show: false,
    useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, 'preload-tetrio.js'),
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  win.setContentSize(width, height);
  win.webContents.setZoomFactor(1);

  const onAbort = () => {
    aborted = true;
    try { rejectAbort?.(new Error('Render stopped by user.')); } catch { }
    try {
      if (!win.isDestroyed()) win.destroy();
    } catch { }
    try {
      if (videoProc && !videoProc.killed) videoProc.kill('SIGKILL');
    } catch { }
    try {
      audioStream.destroy();
    } catch { }
  };
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    if (aborted) throw new Error('Render stopped by user.');
    win.setMenuBarVisibility(false);
    win.webContents.on('console-message', (_ev, level, message) => {
      if (level >= 3) console.error('[TETR.IO render error]', message);
    });
    onProgress({ stage: 'Starting TETR.IO engine...', progress: 0.03 });
    await raceAbort(win.loadURL('https://tetr.io/'));

    // Inject CSS to completely remove TETR.IO's replay tool UI
    await raceAbort(win.webContents.insertCSS(HIDE_REPLAY_UI_CSS));

    // Inject export runner script
    const runnerSource = await fsp.readFile(path.join(__dirname, 'injected', 'export-runner.js'), 'utf8');
    await raceAbort(win.webContents.executeJavaScript(`${runnerSource}\n;true;`));

    const replayJson = JSON.stringify({ ...parsed.replay, id: null, shortid: null });
    const result = await raceAbort(win.webContents.executeJavaScript(
      `window.__runReplayExport(${JSON.stringify({
        replayJson,
        singleplayer: parsed.singleplayer,
        isZenith,
        width,
        height,
        fps,
        maxSeconds: parsed.estimatedSeconds,
        roundDurations: parsed.roundDurations || [],
        selectedRounds,
        showHeader,
        showScoreboard: effectiveScoreboard,
        showWinnerScreen: !clip && Boolean(showWinnerScreen),
        showFinishGame: Boolean(showFinishGame),
        showResultScreen: !clip && Boolean(showResultScreen),
        scoreboard: parsed.scoreboard,
        players: parsed.players || [],
        roundCount: parsed.roundCount,
        bgOpacity: Number(bgOpacity),
        bgmVolume: Number(bgmVolume),
        sfxVolume: Number(sfxVolume),
        countdown: effectiveCountdown,
        firstRoundCountdown: effectiveFirstRoundCountdown,
        showProfile: !clip && Boolean(showProfile),
        showNowPlaying: Boolean(showNowPlaying),
        roundScreen: useRoundScreen,
        hudLayout,
        encoder,
        crf,
        clip: clip ? { startSec: Math.max(0, Number(clip.startSec) || 0), durSec: Math.max(0.5, Number(clip.durSec) || 3) } : null,
      })})`
    ));
    if (aborted) throw new Error('Render stopped by user.');

    if (videoProc) {
      videoProc.stdin.end();
      await raceAbort(videoProcDone);
    }
    await raceAbort(new Promise((r) => audioStream.end(r)));

    onProgress({ stage: 'Muxing MP4 with FFmpeg...', progress: 0.94 });
    console.log(
      `[Render stats] encodedFrames=${result.encodedFrames}, simFrames=${result.totalSimulatedFrames}, fps=${fps}, sfx=${result.sfxCount}, bgmOps=${result.bgmOpsCount}`
    );

    const audioStat = await fsp.stat(rawAudioPath);
    const hasAudio = audioStat.size > 0;
    const sampleRate = result.sampleRate || 48000;

    const tmpOutput = path.join(workDir, 'output.mp4');
    if (hasAudio) {
      await runFfmpeg([
        '-y',
        '-i',
        videoOnlyMkv,
        '-f',
        'f32le',
        '-ar',
        String(sampleRate),
        '-ac',
        '2',
        '-i',
        rawAudioPath,
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        tmpOutput,
      ], cacheDir, signal);
    } else {
      await runFfmpeg(['-y', '-i', videoOnlyMkv, '-c:v', 'copy', '-movflags', '+faststart', tmpOutput], cacheDir, signal);
    }
    const requestedOutput = absOutput;
    absOutput = await moveIntoPlace(tmpOutput, absOutput);
    if (absOutput !== requestedOutput) {
      console.warn(`[Render] "${requestedOutput}" was locked; saved as "${absOutput}" instead.`);
      onProgress({ stage: `Output file was in use, saved as ${path.basename(absOutput)}`, progress: 0.96 });
    }

    const roundFiles = [];
    if (splitRounds && Array.isArray(result.roundRanges) && result.roundRanges.length > 1) {
      const base = path.basename(absOutput, path.extname(absOutput));
      const roundsDir = path.join(path.dirname(absOutput), `${base}-rounds`);
      await fsp.mkdir(roundsDir, { recursive: true });

      for (const rr of result.roundRanges) {
        const startSec = (rr.startFrame / fps).toFixed(4);
        const durSec = Math.max(0.1, (rr.endFrame - rr.startFrame) / fps).toFixed(4);
        const clipPath = path.join(roundsDir, `round-${String(rr.round).padStart(2, '0')}.mp4`);
        await runFfmpeg([
          '-y',
          '-ss',
          startSec,
          '-i',
          absOutput,
          '-t',
          durSec,
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          clipPath,
        ], cacheDir, signal);
        roundFiles.push(clipPath);
      }
    }

    onProgress({ stage: 'Render complete!', progress: 1 });
    return {
      outputPath: absOutput,
      roundFiles,
      frames: result.encodedFrames,
      fps,
      durationSec: result.encodedFrames / fps,
      encoderMode,
    };
  } catch (err) {
    if (aborted) throw new Error('Render stopped by user.');
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    ipcMain.removeListener('render:progress', onProgressIpc);
    ipcMain.removeListener('render:encoder-mode', onEncoderModeIpc);
    ipcMain.removeHandler('render:video-chunk');
    ipcMain.removeHandler('render:raw-frame');
    ipcMain.removeHandler('render:audio-chunk');
    ipcMain.removeHandler('render:capture-page');
    if (!win.isDestroyed()) win.destroy();
    try {
      if (videoProc && !videoProc.killed) videoProc.kill('SIGKILL');
    } catch { }
    try {
      audioStream.destroy();
    } catch { }
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => { });
    try {
      const entries = await fsp.readdir(outDir, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.isDirectory() && ent.name.startsWith('.tetrio-render-tmp-')) {
          await fsp.rm(path.join(outDir, ent.name), { recursive: true, force: true }).catch(() => { });
        }
      }
    } catch { }
    await Promise.race([
      ses.clearCache().catch(() => { }),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  }
}

// --- Engine preview clip server: one TETR.IO page stays loaded, each clip restarts the round in it ---
// Win By (not stored in replays): title becomes "<MODE> FT<n>+<wb>" like TETR.IO.
// First-to = the lowest value the score history allows (never below loser + 1), capped at the winner's wins.
function applyWinBy(scoreboard, winBy) {
  const wb = Math.max(1, Math.round(Number(winBy) || 1));
  if (!scoreboard?.final) return;
  const w = Math.max(scoreboard.final.s1, scoreboard.final.s2);
  const l = Math.min(scoreboard.final.s1, scoreboard.final.s2);
  if (wb <= 1 || w - l < wb) {
    scoreboard.winBy = 1;
    return;
  }
  // the match would have ended earlier at any state with max >= ft and lead >= wb
  let ft = l + 1;
  for (const st of scoreboard.perRound || []) {
    const hi = Math.max(st.s1, st.s2);
    if (Math.abs(st.s1 - st.s2) >= wb) ft = Math.max(ft, hi + 1);
  }
  ft = Math.min(ft, w);
  scoreboard.winBy = wb;
  scoreboard.ft = ft;
  const mode = String(scoreboard.title || '').replace(/\s*FT\d+.*$/, '');
  scoreboard.title = `${mode} FT${ft}+${wb}`;
}

function isChristmasSeason(now = new Date()) {
  return now.getUTCMonth() === 11 && now.getUTCDate() >= 5 && now.getUTCDate() <= 31;
}

function buildVideoOverrides({ engineSettings = null, bgOpacity = 100, boardOpacity = 85 }) {
  const videoOverrides = { ...(engineSettings || {}) };
  if (!isChristmasSeason()) videoOverrides.grinch = true;
  if (videoOverrides.actiontext === 'onlyimportant') videoOverrides.actiontext = 'some';
  else if (videoOverrides.actiontext === 'none') videoOverrides.actiontext = 'off';
  if (typeof videoOverrides.particles === 'number' && Number.isFinite(videoOverrides.particles)) {
    videoOverrides.particles = Math.max(0.1, Math.min(1.5, videoOverrides.particles));
  }
  for (const k of ['bloom', 'chroma', 'flashwave']) {
    if (typeof videoOverrides[k] === 'number' && Number.isFinite(videoOverrides[k])) {
      videoOverrides[k] = Math.max(0, Math.min(2, videoOverrides[k]));
    }
  }
  if (typeof videoOverrides.bounciness === 'number' && Number.isFinite(videoOverrides.bounciness)) {
    videoOverrides.bounciness = Math.max(0, Math.min(2, videoOverrides.bounciness));
  }
  if (typeof videoOverrides.shakiness === 'number' && Number.isFinite(videoOverrides.shakiness)) {
    videoOverrides.shakiness = Math.max(0, Math.min(1.1, videoOverrides.shakiness));
  }
  // Slider = TETR.IO's own Background setting (0% also needs background = 0, nobg alone keeps the image)
  if (Number.isFinite(Number(bgOpacity))) {
    videoOverrides.background = Math.max(0, Math.min(1, Number(bgOpacity) / 100));
    videoOverrides.nobg = Number(bgOpacity) === 0;
  }
  if (typeof boardOpacity === 'number' && !Number.isNaN(boardOpacity)) {
    videoOverrides.boardopacity = Math.max(0, Math.min(1, boardOpacity / 100));
  }
  return videoOverrides;
}

function buildBlankParsedReplay(is2P = true) {
  const emptyBoard = Array.from({ length: 40 }, () => Array(10).fill(null));
  const emptyStats = {
    lines: 0,
    level_lines: 0,
    level_lines_needed: 1,
    inputs: 0,
    holds: 0,
    score: 0,
    zenlevel: 1,
    zenprogress: 0,
    level: 1,
    combo: 0,
    topcombo: 0,
    combopower: 0,
    btb: 0,
    topbtb: 0,
    btbpower: 0,
    tspins: 0,
    piecesplaced: 0,
    clears: {
      singles: 0, doubles: 0, triples: 0, quads: 0, pentas: 0,
      realtspins: 0, minitspins: 0, minitspinsingles: 0, tspinsingles: 0,
      minitspindoubles: 0, tspindoubles: 0, minitspintriples: 0, tspintriples: 0,
      minitspinquads: 0, tspinquads: 0, tspinpentas: 0, allclear: 0,
    },
    garbage: { sent: 0, sent_nomult: 0, maxspike: 0, maxspike_nomult: 0, received: 0, attack: 0, cleared: 0 },
    kills: 0,
    finesse: { combo: 0, faults: 0, perfectpieces: 0 },
    zenith: {
      altitude: 0, rank: 1, peakrank: 1, avgrankpts: 0, floor: 0,
      targetingfactor: 3, targetinggrace: 0, totalbonus: 0,
      revives: 0, revivesTotal: 0, revivesMaxOfBoth: 0,
      speedrun: false, speedrun_seen: false, splits: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
    finaltime: 0,
  };
  const handling = { arr: 0, das: 6, dcd: 0, sdf: 41, safelock: true, cancel: false, may20g: true, irs: 'tap', ihs: 'tap' };

  if (!is2P) {
    const user = { id: '000000000000000000000001', username: 'player 1', avatar_revision: null, banner_revision: null, flags: 0, country: null };
    const replay = {
      id: null,
      gamemode: '40l',
      ts: new Date().toISOString(),
      users: [user],
      version: 1,
      replay: {
        frames: 300,
        events: [
          { frame: 0, type: 'start', data: {} },
          { frame: 4, type: 'keydown', data: { key: 'hold', subframe: 0 } },
          { frame: 6, type: 'keyup', data: { key: 'hold', subframe: 0 } },
          { frame: 300, type: 'end', data: {} },
        ],
        options: {
          version: 19,
          anchorseed: true,
          allow180: true,
          spinbonuses: 'all-mini+',
          objective_type: 'lines',
          objective_count: 40,
          slot_counter1: 'stopwatch',
          slot_counter2: 'lines',
          slot_counter3: 'pieces',
          slot_counter4: 'keys',
          slot_counter5: 'finesse',
          slot_bar2: 'progress',
          display_username: true,
          username: 'player 1',
          can_retry: true,
          nolockout: true,
          gameid: 1,
          seed: 1234567,
          seed_random: false,
          g: 0,
          gincrease: 0,
          countdown: false,
          precountdown: 0,
          prestart: 0,
          zoominto: 'fast',
          bgmnoreset: true,
          song: 'none',
          handling,
        },
        results: {
          aggregatestats: { apm: 0, pps: 0, vsscore: 0 },
          stats: emptyStats,
          gameoverreason: 'clear',
        },
      },
    };
    return {
      replay,
      singleplayer: true,
      mode: '40l',
      roundCount: 1,
      estimatedSeconds: 5,
      roundDurations: [5],
      players: [{ id: user.id, username: 'PLAYER 1' }],
      scoreboard: null,
    };
  }

  const u1 = { id: '000000000000000000000001', username: 'player 1', avatar_revision: null, banner_revision: null, flags: 0, country: null };
  const u2 = { id: '000000000000000000000002', username: 'player 2', avatar_revision: null, banner_revision: null, flags: 0, country: null };
  const makePlayerRound = (user, order, gameid, targetId, holdPiece) => ({
    id: user.id,
    username: user.username,
    active: true,
    naturalorder: order,
    shadows: [],
    shadowedBy: [null, null],
    alive: true,
    lifetime: 5000,
    stats: { apm: 0, pps: 0, vsscore: 0, garbagesent: 0, garbagereceived: 0, kills: 0, altitude: 0, rank: 1, targetingfactor: 3, targetinggrace: 0, btb: 0, revives: 0 },
    replay: {
      frames: 300,
      events: [
        { frame: 0, type: 'start', data: {} },
        {
          frame: 0,
          type: 'full',
          data: {
            game: {
              board: emptyBoard,
              bag: ['t', 'l', 'j', 's', 'z', 'o', 'i'],
              hold: { piece: holdPiece, locked: false },
              g: 0,
              controlling: {
                lShift: { held: false, arr: 0, das: 0, dir: -1 },
                rShift: { held: false, arr: 0, das: 0, dir: 1 },
                lastshift: -1,
                inputSoftdrop: false,
              },
              falling: { type: 't', x: 3, y: 18, r: 0, hy: 18, irs: 0, kick: 0, keys: 0, flags: 0, safelock: 0, locking: 0, lockresets: 0, rotresets: 0, skip: [] },
              handling,
              playing: true,
            },
            stats: emptyStats,
            diyusi: 0,
          },
        },
        { frame: 0, type: 'ige', data: { id: 0, frame: 0, type: 'target', data: { targets: [targetId] } } },
        { frame: 300, type: 'end', data: {} },
      ],
      options: {
        version: 19,
        seed: 1234567 + order,
        seed_random: false,
        countdown: false,
        countdown_count: 3,
        precountdown: 0,
        prestart: 0,
        mission: 'TETRA LEAGUE',
        mission_type: 'mission_league',
        zoominto: 'fast',
        slot_counter1: 'stopwatch',
        slot_counter2: 'attack',
        slot_counter3: 'pieces',
        slot_counter5: 'vs',
        slot_bar1: 'impending',
        display_username: true,
        hasgarbage: true,
        bgmnoreset: true,
        neverstopbgm: true,
        g: 0,
        gmargin: 7200,
        gincrease: 0,
        garbagemargin: 10800,
        garbageincrease: 0,
        openerphase: 14,
        spinbonuses: 'all-mini+',
        allow180: true,
        b2bcharging: true,
        b2bcharge_base: 3,
        nolockout: true,
        noextrawidth: true,
        song: 'none',
        latencymode: 'low',
        handling,
        gameid,
        username: user.username,
      },
      results: {
        aggregatestats: { apm: 0, pps: 0, vsscore: 0 },
        stats: emptyStats,
        gameoverreason: order === 0 ? 'winner' : 'topout',
      },
    },
  });

  const replay = {
    id: null,
    gamemode: 'league',
    ts: new Date().toISOString(),
    users: [u1, u2],
    version: 1,
    replay: {
      leaderboard: [
        { id: u1.id, username: u1.username, active: true, naturalorder: 0, shadows: [], shadowedBy: [null, null], wins: 0, stats: { apm: 0, pps: 0, vsscore: 0 } },
        { id: u2.id, username: u2.username, active: true, naturalorder: 1, shadows: [], shadowedBy: [null, null], wins: 0, stats: { apm: 0, pps: 0, vsscore: 0 } },
      ],
      rounds: [[
        makePlayerRound(u1, 0, 1001, 1002, 'i'),
        makePlayerRound(u2, 1, 1002, 1001, 'o'),
      ]],
    },
  };
  return {
    replay,
    singleplayer: false,
    mode: 'league',
    roundCount: 1,
    estimatedSeconds: 5,
    roundDurations: [5],
    players: [
      { id: u1.id, username: 'PLAYER 1' },
      { id: u2.id, username: 'PLAYER 2' },
    ],
    scoreboard: {
      title: 'TETRA LEAGUE FT5',
      p1Name: 'PLAYER 1',
      p2Name: 'PLAYER 2',
      perRound: [{ s1: 0, s2: 0 }],
      final: null,
    },
  };
}

function createClipServer({ cacheDir, emit }) {
  const width = 1280;
  const height = 720;
  const fps = 30;
  let session = null; // { key, ready, win, ses, parsed, isZenith, resolvedEncoder, cur, ipcRegistered }
  let queued = null;
  let running = false;
  let gen = 0;
  let activeAbort = null;
  let activeKeyHint = null;

  const preemptRunning = (nextMsg = null) => {
    if (!running) return;
    gen++;
    try { activeAbort?.abort(); } catch { }
    const s = session;
    if (s?.cur?.videoProc && !s.cur.videoProc.killed && s.cur.videoProc.exitCode === null) {
      try { s.cur.videoProc.kill('SIGKILL'); } catch { }
    }
    const nextReplay = nextMsg?.options?.replayPath || '';
    const sameReplay = Boolean(s && s.ready && activeKeyHint && nextReplay && activeKeyHint === nextReplay);
    if (sameReplay && s.win && !s.win.isDestroyed()) {
      s.win.webContents.executeJavaScript('window.__clipAbort = true').catch(() => {});
    } else if (s) {
      closeSession().catch(() => {});
    }
  };

  const closeSession = async () => {
    const s = session;
    session = null;
    if (!s) return;
    if (s.ipcRegistered) {
      ipcMain.removeListener('render:progress', s.onProgressIpc);
      ipcMain.removeListener('render:encoder-mode', s.onEncoderModeIpc);
      ipcMain.removeHandler('render:video-chunk');
      ipcMain.removeHandler('render:raw-frame');
      ipcMain.removeHandler('render:audio-chunk');
      ipcMain.removeHandler('render:capture-page');
      s.ipcRegistered = false;
    }
    try {
      if (s.win && !s.win.isDestroyed()) s.win.destroy();
    } catch { }
    try {
      await s.ses?.clearCache?.();
    } catch { }
  };

  const openSession = async (opts, key, progress, myGen) => {
    const useBlank = Boolean(opts.blankBoard) || !opts.replayPath;
    const parsed = useBlank
      ? buildBlankParsedReplay(opts.blankMode !== '1p')
      : await readReplay(opts.replayPath, { swapSides: Boolean(opts.swapSides) });
    if (myGen !== gen) return null;
    const modeLower = String(parsed.mode || '').toLowerCase();
    const isZenith = modeLower === 'zenith' || modeLower === 'zenithex';
    const appearance = await buildTetrioPlusAppearance({
      appearancePath: opts.appearancePath || '',
      tetrioPlus: opts.tetrioPlus || null,
    });
    if (!(await hasPreparedClient(cacheDir))) {
      progress({ stage: 'First-time setup: downloading TETR.IO client...', progress: 0.02 });
      await prepareClient({ cacheDir, replayPath: useBlank ? null : opts.replayPath, onProgress: progress });
    }
    await ensureFfmpeg(cacheDir, progress);
    const ffmpegPath = getFfmpegPath(cacheDir);
    const resolvedEncoder = await resolveVideoEncoder(ffmpegPath, 'auto', 18, () => { });

    const ses = session_.fromPartition(`tetrio-clip-${Date.now()}`, { cache: false });
    await installOfflineClientProtocol(ses, cacheDir, {
      appearance,
      graphicsPreset: opts.graphicsPreset || 'high',
      videoOverrides: buildVideoOverrides(opts),
      customBackground: isZenith ? '' : String(opts.engineSettings?.custombg || ''),
    });
    if (myGen !== gen) return null;

    const s = { key, ready: false, snapshotKey: null, ses, parsed, isZenith, ffmpegPath, resolvedEncoder, cur: null, win: null, ipcRegistered: false };
    session = s; // set before registering IPC handlers, so a failed start can still be cleaned up
    const ensureVideoProc = (cur, mode) => {
      if (cur.videoProc) return;
      const args = mode === 'webcodecs'
        ? ['-y', '-fflags', '+genpts', '-f', 'h264', '-r', String(fps), '-i', 'pipe:0', '-c:v', 'copy', cur.videoOnlyMkv]
        : [...resolvedEncoder.inputArgs, '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps),
          '-i', 'pipe:0', ...resolvedEncoder.outputArgs, cur.videoOnlyMkv];
      cur.videoProc = spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      let stderr = '';
      cur.videoProc.stderr.on('data', (c) => {
        stderr += c.toString();
      });
      cur.videoProcDone = new Promise((resolve, reject) => {
        cur.videoProc.on('error', (err) => reject(new Error(`Failed to launch ffmpeg: ${err.message}`)));
        cur.videoProc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`ffmpeg exited with code ${code}:\n${stderr.slice(-800)}`));
        });
      });
      // Prevent unhandled rejection if ffmpeg exits before videoProcDone is awaited
      cur.videoProcDone.catch(() => {});
    };
    const writeTo = (stream, buf) =>
      new Promise((resolve) => {
        if (!stream || stream.destroyed || stream.writableEnded) {
          resolve();
          return;
        }
        try {
          if (!stream.write(buf)) stream.once('drain', resolve);
          else resolve();
        } catch {
          resolve();
        }
      });
    s.onProgressIpc = (_ev, data) => {
      if (s.cur && data?.stage) s.cur.progress({ stage: data.stage, progress: data.progress });
    };
    s.onEncoderModeIpc = (_ev, mode) => {
      if (s.cur) ensureVideoProc(s.cur, mode);
    };
    ipcMain.on('render:progress', s.onProgressIpc);
    ipcMain.on('render:encoder-mode', s.onEncoderModeIpc);
    ipcMain.handle('render:video-chunk', (_ev, buf) => {
      if (!s.cur) return null;
      ensureVideoProc(s.cur, 'webcodecs');
      return writeTo(s.cur.videoProc.stdin, buf);
    });
    ipcMain.handle('render:raw-frame', (_ev, buf) => {
      if (!s.cur) return null;
      ensureVideoProc(s.cur, 'ffmpeg-pipe');
      return writeTo(s.cur.videoProc.stdin, buf);
    });
    ipcMain.handle('render:audio-chunk', (_ev, buf) => (s.cur ? writeTo(s.cur.audioStream, buf) : null));
    ipcMain.handle('render:capture-page', createCapturePageHandler({ ses, width, height, isZenith }));
    s.ipcRegistered = true;

    s.win = new BrowserWindow({
      width,
      height,
      show: false,
      useContentSize: true,
      enableLargerThanScreen: true,
      webPreferences: {
        session: ses,
        preload: path.join(__dirname, 'preload-tetrio.js'),
        contextIsolation: false,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });
    s.win.setContentSize(width, height);
    s.win.webContents.setZoomFactor(1);
    s.win.setMenuBarVisibility(false);
    progress({ stage: 'Starting TETR.IO engine...', progress: 0.05 });
    await s.win.loadURL('https://tetr.io/');
    if (myGen !== gen || s.win.isDestroyed()) return null;
    await s.win.webContents.insertCSS(HIDE_REPLAY_UI_CSS);
    const runnerSource = await fsp.readFile(path.join(__dirname, 'injected', 'export-runner.js'), 'utf8');
    if (myGen !== gen || s.win.isDestroyed()) return null;
    await s.win.webContents.executeJavaScript(`${runnerSource}\n;true;`);
    s.ready = true;
    return s;
  };

  const renderOne = async (msg, myGen, signal) => {
    const rawOpts = msg.options || {};
    const engineSettings = { ...(rawOpts.engineSettings || {}) };
    const id = msg.id;
    const progress = (p) => emit({ type: 'clip-progress', id, stage: p.stage, progress: p.progress });
    if (engineSettings.custombg) {
      const resolvedBg = await resolveCustomMediaUrl(engineSettings.custombg, 'bg', cacheDir, progress);
      engineSettings.custombg = resolvedBg.path;
    }
    await resolveCustomBgmList(engineSettings, cacheDir, progress);
    if (myGen !== gen) return null;
    const opts = { ...rawOpts, engineSettings };
    const key = JSON.stringify([opts.replayPath, opts.graphicsPreset || 'high', opts.appearancePath || '', Boolean(opts.swapSides), String(opts.engineSettings?.custombg || ''), opts.tetrioPlus || null]);
    if (!session || session.key !== key) {
      await closeSession();
      const opened = await openSession(opts, key, progress, myGen);
      if (!opened || myGen !== gen) {
        await closeSession();
        return null;
      }
    }
    const s = session;
    s.snapshotKey = null;
    const outputPath = path.resolve(msg.output);
    await fsp.mkdir(path.dirname(outputPath), { recursive: true });
    const workDir = await fsp.mkdtemp(path.join(path.dirname(outputPath), '.tetrio-clip-tmp-'));
    const cur = {
      progress,
      videoOnlyMkv: path.join(workDir, 'video.mkv'),
      rawAudioPath: path.join(workDir, 'audio.f32le'),
      videoProc: null,
      videoProcDone: null,
    };
    cur.audioStream = fs.createWriteStream(cur.rawAudioPath);
    s.cur = cur;
    try {
      const parsed = s.parsed;
      const clip = msg.clip || {};
      const round = parsed.singleplayer ? null : Math.max(1, Math.min(parsed.roundCount, Math.round(Number(clip.round)) || 1));
      const replayJson = JSON.stringify({ ...parsed.replay, id: null, shortid: null });
      const result = await s.win.webContents.executeJavaScript(
        `window.__clipAbort = false; window.__runReplayExport(${JSON.stringify({
          replayJson,
          singleplayer: parsed.singleplayer,
          isZenith: s.isZenith,
          width,
          height,
          fps,
          maxSeconds: parsed.estimatedSeconds,
          selectedRounds: round ? [round] : null,
          showHeader: Boolean(opts.showHeader),
          showScoreboard: !parsed.singleplayer && opts.showScoreboard !== false,
          showWinnerScreen: false,
          showResultScreen: false,
          scoreboard: parsed.scoreboard,
          players: parsed.players || [],
          roundCount: parsed.roundCount,
          hudLayout: opts.hudLayout || null,
          bgOpacity: Number(opts.bgOpacity ?? 85),
          bgmVolume: Number(opts.bgmVolume ?? 1),
          sfxVolume: Number(opts.sfxVolume ?? 1),
          countdown: !s.isZenith && Boolean(opts.countdown),
          firstRoundCountdown: !s.isZenith && opts.firstRoundCountdown !== false,
          showProfile: false,
          showNowPlaying: Boolean(opts.showNowPlaying),
          encoder: 'auto',
          crf: 18,
          clip: {
            startSec: Math.max(0, Number(clip.startSec) || 0),
            durSec: Math.max(0.5, Number(clip.durSec) || 3),
            persistent: true,
            video: buildVideoOverrides(opts),
          },
        })})`
      );
      if (myGen !== gen) return null;
      if (cur.videoProc) {
        cur.videoProc.stdin.end();
        await cur.videoProcDone;
      }
      await new Promise((r) => cur.audioStream.end(r));
      if (myGen !== gen) return null;
      progress({ stage: 'Saving preview...', progress: 0.95 });
      const hasAudio = (await fsp.stat(cur.rawAudioPath)).size > 0;
      const tmpOutput = path.join(workDir, 'clip.mp4');
      await runFfmpeg(
        hasAudio
          ? ['-y', '-i', cur.videoOnlyMkv, '-f', 'f32le', '-ar', String(result.sampleRate || 48000), '-ac', '2', '-i', cur.rawAudioPath,
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', tmpOutput]
          : ['-y', '-i', cur.videoOnlyMkv, '-c:v', 'copy', '-movflags', '+faststart', tmpOutput],
        cacheDir,
        signal
      );
      if (myGen !== gen) return null;
      await fsp.rename(tmpOutput, outputPath);
      return outputPath;
    } finally {
      s.cur = null;
      try {
        if (cur.videoProc && !cur.videoProc.killed && cur.videoProc.exitCode === null) cur.videoProc.kill('SIGKILL');
      } catch { }
      try {
        cur.audioStream.destroy();
      } catch { }
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => { });
    }
  };

  const snapshotOne = async (msg, myGen) => {
    const rawOpts = msg.options || {};
    const engineSettings = { ...(rawOpts.engineSettings || {}) };
    const id = msg.id;
    const progress = (p) => emit({ type: 'clip-progress', id, stage: p.stage, progress: p.progress });
    if (engineSettings.custombg) {
      const resolvedBg = await resolveCustomMediaUrl(engineSettings.custombg, 'bg', cacheDir, progress);
      engineSettings.custombg = resolvedBg.path;
    }
    if (myGen !== gen) return null;
    const opts = { ...rawOpts, engineSettings };
    const useBlank = Boolean(opts.blankBoard) || !opts.replayPath;
    const blankMode = opts.blankMode === '1p' ? '1p' : '2p';
    const key = JSON.stringify([
      useBlank ? `__blank_${blankMode}__` : opts.replayPath,
      opts.graphicsPreset || 'high',
      opts.appearancePath || '',
      useBlank ? false : Boolean(opts.swapSides),
      String(opts.engineSettings?.custombg || ''),
      opts.tetrioPlus || null,
    ]);
    const clip = msg.clip || {};
    const reqRound = useBlank ? 1 : (Math.round(Number(clip.round)) || 1);
    const reqStartSec = useBlank ? 0.6 : Math.max(0, Number(clip.startSec) || 0);
    const showProf = useBlank ? false : Boolean(opts.showProfile);
    const snapKey = JSON.stringify([key, reqRound, reqStartSec, showProf]);

    // Ultra-fast live re-render when the engine is already frozen at this exact frame
    if (session && session.key === key && session.snapshotKey === snapKey && session.win && !session.win.isDestroyed()) {
      const fastSnap = await session.win.webContents.executeJavaScript(
        `window.__updateLayoutSnapshot(${JSON.stringify({
          hudLayout: opts.hudLayout || null,
          showScoreboard: !session.parsed.singleplayer && opts.showScoreboard !== false,
          showNowPlaying: Boolean(opts.showNowPlaying),
          showProfile: showProf,
          video: buildVideoOverrides(opts),
        })})`
      );
      if (fastSnap && fastSnap.dataUrl) return fastSnap;
    }

    if (!session || session.key !== key) {
      await closeSession();
      const opened = await openSession({ ...opts, blankBoard: useBlank, blankMode }, key, progress, myGen);
      if (!opened || myGen !== gen) {
        await closeSession();
        return null;
      }
    }
    const s = session;
    s.snapshotKey = null;
    const parsed = s.parsed;
    const round = parsed.singleplayer ? null : Math.max(1, Math.min(parsed.roundCount, reqRound));
    const roundDur = Array.isArray(parsed.roundDurations) && round
      ? Number(parsed.roundDurations[round - 1]) || parsed.estimatedSeconds || 20
      : Number(parsed.estimatedSeconds) || 20;
    const safeStart = useBlank
      ? 0.6
      : (reqStartSec > 0
        ? Math.min(reqStartSec, Math.max(1.5, roundDur - 1.5))
        : Math.min(8, Math.max(2.5, roundDur * 0.25)));
    const replayJson = JSON.stringify({ ...parsed.replay, id: null, shortid: null });
    s.cur = { progress, videoProc: null, videoProcDone: null, audioStream: null };
    try {
      const snap = await s.win.webContents.executeJavaScript(
        `window.__clipAbort = false; window.__runReplayExport(${JSON.stringify({
          replayJson,
          singleplayer: parsed.singleplayer,
          isZenith: s.isZenith,
          width,
          height,
          fps,
          maxSeconds: parsed.estimatedSeconds,
          selectedRounds: round ? [round] : null,
          showHeader: Boolean(opts.showHeader),
          showScoreboard: !parsed.singleplayer && opts.showScoreboard !== false,
          showWinnerScreen: false,
          showResultScreen: false,
          scoreboard: parsed.scoreboard,
          players: parsed.players || [],
          roundCount: parsed.roundCount,
          hudLayout: opts.hudLayout || null,
          bgOpacity: Number(opts.bgOpacity ?? 85),
          bgmVolume: 0,
          sfxVolume: 0,
          countdown: false,
          firstRoundCountdown: false,
          showProfile: showProf,
          showNowPlaying: Boolean(opts.showNowPlaying),
          encoder: 'auto',
          crf: 18,
          clip: {
            startSec: safeStart,
            durSec: 0.2,
            persistent: true,
            snapshot: true,
            blankBoard: useBlank,
            video: buildVideoOverrides(opts),
          },
        })})`
      );
      if (snap && snap.dataUrl) {
        s.snapshotKey = snapKey;
        return snap;
      }
      throw new Error('Engine did not produce a layout preview frame.');
    } finally {
      s.cur = null;
    }
  };

  const drain = async () => {
    if (running) return;
    running = true;
    try {
      while (queued) {
        const msg = queued;
        queued = null;
        const isSnap = msg.cmd === 'snapshot';
        let result = null;
        let failure = null;
        const myGen = gen;
        activeAbort = new AbortController();
        activeKeyHint = msg.options?.replayPath || '';
        for (let attempt = 0; attempt < 2 && !result; attempt++) {
          if (myGen !== gen) break;
          const reused = Boolean(session);
          try {
            result = isSnap ? await snapshotOne(msg, myGen) : await renderOne(msg, myGen, activeAbort.signal);
            if (!result && myGen !== gen) break;
          } catch (err) {
            failure = err;
            const abortedCleanly = myGen !== gen && String(err?.message || '').includes('clip aborted') && session?.ready && queued?.options?.replayPath === activeKeyHint;
            if (!abortedCleanly) {
              await closeSession(); // start clean
            }
            // a reused page can be left in a bad state: retry once in a fresh engine
            if (!reused || queued || myGen !== gen) break;
          }
        }
        activeAbort = null;
        activeKeyHint = null;
        const errType = isSnap ? 'snapshot-error' : 'clip-error';
        if (myGen !== gen) {
          emit({ type: errType, id: msg.id, message: 'superseded' });
        } else if (result) {
          if (queued) emit({ type: errType, id: msg.id, message: 'superseded' });
          else if (isSnap) emit({ type: 'snapshot-done', id: msg.id, snapshot: result });
          else emit({ type: 'clip-done', id: msg.id, outputPath: result });
        } else {
          emit({ type: errType, id: msg.id, message: queued ? 'superseded' : String(failure?.message || failure) });
        }
      }
    } finally {
      activeAbort = null;
      activeKeyHint = null;
      running = false;
    }
  };

  return {
    render(msg) {
      if (queued) emit({ type: queued.cmd === 'snapshot' ? 'snapshot-error' : 'clip-error', id: queued.id, message: 'superseded' });
      // Immediately preempt any in-flight clip so the newly selected replay is prioritized instead of queuing up
      queued = { ...msg, cmd: 'render' };
      preemptRunning(msg);
      drain();
    },
    snapshot(msg) {
      if (queued) emit({ type: queued.cmd === 'snapshot' ? 'snapshot-error' : 'clip-error', id: queued.id, message: 'superseded' });
      queued = { ...msg, cmd: 'snapshot' };
      preemptRunning(msg);
      drain();
    },
    async close() {
      gen++;
      queued = null;
      try { activeAbort?.abort(); } catch { }
      await closeSession();
    },
  };
}

module.exports = {
  renderReplay,
  createClipServer,
};

