const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { BrowserWindow, session, ipcMain } = require('electron');
const session_ = session;
const { installOfflineClientProtocol, hasPreparedClient, prepareClient, ensureFfmpeg } = require('./client-cache');
const { HIDE_REPLAY_UI_CSS } = require('./client-patcher');
const { readReplay, readAppearanceFile, parseRoundSelection } = require('./replay');

function getFfmpegPath(cacheDir = null) {
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  if (process.resourcesPath) {
    const bundled = path.join(process.resourcesPath, 'bin', binName);
    if (fs.existsSync(bundled)) return bundled;
  }
  if (cacheDir) {
    const userBin = path.join(path.dirname(path.resolve(cacheDir)), 'bin', binName);
    if (fs.existsSync(userBin)) return userBin;
  }
  return 'ffmpeg';
}

function runFfmpeg(args, cacheDir = null) {
  return new Promise((resolve, reject) => {
    const proc = spawn(getFfmpegPath(cacheDir), args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => reject(new Error(`Failed to launch ffmpeg: ${err.message}`)));
    proc.on('close', (code) => {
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
      await fh?.close().catch(() => {});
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
      const extraCss = payload.isProfileModal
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
        .catch(() => {});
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
            .catch(() => {});
          latestImage = null;
          offWin.webContents.invalidate();
          for (let j = 0; j < 20; j++) {
            if (latestImage) break;
            await new Promise((r) => setTimeout(r, 40));
          }
          if (latestImage && !latestImage.isEmpty()) {
            extraSlices.push({ offset, dataUrl: latestImage.toDataURL() });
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
  countdown = false,
  firstRoundCountdown = true,
  showProfile = true,
  showHeader = false,
  showScoreboard = true,
  showWinnerScreen = true,
  showResultScreen = true,
  splitRounds = false,
  clip = null,
  signal = null,
  onProgress = () => { },
}) {
  const parsed = await readReplay(replayPath);
  const modeLower = String(parsed.mode || '').toLowerCase();
  const isZenith = modeLower === 'zenith' || modeLower === 'zenithex';
  const countdownAllowed = !isZenith;
  const effectiveCountdown = countdownAllowed ? Boolean(countdown) : false;
  const effectiveFirstRoundCountdown = countdownAllowed ? Boolean(firstRoundCountdown) : false;
  const effectiveScoreboard = !parsed.singleplayer && Boolean(showScoreboard);
  const appearance = appearancePath ? await readAppearanceFile(appearancePath) : null;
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

  let encoderMode = 'ffmpeg-pipe';
  const audioStream = fs.createWriteStream(rawAudioPath);

  const ffmpegPath = getFfmpegPath(cacheDir);
  let resolvedEncoder = null;
  let videoProc = null;
  let videoStderr = '';
  let videoProcDone = null;

  function ensureVideoProc(mode = 'ffmpeg-pipe') {
    if (videoProc) return;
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
    videoProc.stderr.on('data', (c) => {
      videoStderr += c.toString();
    });
    videoProcDone = new Promise((resolve, reject) => {
      videoProc.on('error', (err) => reject(new Error(`Failed to launch ffmpeg: ${err.message}`)));
      videoProc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg video encoder exited with code ${code}:\n${videoStderr.slice(-1500)}`));
      });
    });
  }

  resolvedEncoder = await resolveVideoEncoder(ffmpegPath, encoder, crf, onProgress);
  if (String(encoder || 'auto').toLowerCase() === 'libx264' || String(encoder || 'auto').toLowerCase() === 'cpu') {
    console.log(`[Encoder] Using ${resolvedEncoder.name}`);
    onProgress({ stage: `Using encoder: ${resolvedEncoder.name}`, encoder: resolvedEncoder.name, progress: 0.02 });
    ensureVideoProc('ffmpeg-pipe');
  }

  const videoOverrides = { ...(engineSettings || {}) };
  if (typeof videoOverrides.bounciness === 'number' && Number.isFinite(videoOverrides.bounciness)) {
    videoOverrides.bounciness = Math.max(0, Math.min(2, videoOverrides.bounciness));
  }
  if (typeof videoOverrides.shakiness === 'number' && Number.isFinite(videoOverrides.shakiness)) {
    videoOverrides.shakiness = Math.max(0, Math.min(1.1, videoOverrides.shakiness));
  }
  if (Number(bgOpacity) === 0) videoOverrides.nobg = true;
  // Slider = TETR.IO's own Background setting
  else if (Number.isFinite(Number(bgOpacity))) videoOverrides.background = Math.max(0, Math.min(1, Number(bgOpacity) / 100));
  if (typeof boardOpacity === 'number' && !Number.isNaN(boardOpacity)) {
    videoOverrides.boardopacity = Math.max(0, Math.min(1, boardOpacity / 100));
  }

  const partition = `tetrio-render-${Date.now()}`;
  const ses = session.fromPartition(partition, { cache: false });
  await installOfflineClientProtocol(ses, cacheDir, { appearance, graphicsPreset, videoOverrides });

  const globalFrameCache = new Map();
  const MAX_GLOBAL_CACHE = 150;
  let lastGlobalTimeSec = 0;
  const onProgressIpc = (_ev, data) => {
    if ((data?.type === 'preview-ready' || data?.type === 'preview-frame') && typeof data.timeSec === 'number' && Number.isFinite(data.timeSec)) {
      lastGlobalTimeSec = data.timeSec;
    }
    if (data?.type === 'preview-frame' && typeof data.timeSec === 'number') {
      const key = Math.round(data.timeSec * 60);
      if (globalFrameCache.size >= MAX_GLOBAL_CACHE) {
        const firstKey = globalFrameCache.keys().next().value;
        if (firstKey !== undefined) globalFrameCache.delete(firstKey);
      }
      globalFrameCache.set(key, data);
    }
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
    ensureVideoProc('webcodecs');
    return new Promise((resolve) => {
      if (!videoProc.stdin.write(buf)) {
        videoProc.stdin.once('drain', resolve);
      } else {
        resolve();
      }
    });
  };
  const onRawFrameIpc = (_ev, buf) => {
    ensureVideoProc('ffmpeg-pipe');
    return new Promise((resolve) => {
      if (!videoProc.stdin.write(buf)) {
        videoProc.stdin.once('drain', resolve);
      } else {
        resolve();
      }
    });
  };
  const onAudioChunkIpc = (_ev, buf) => {
    return new Promise((resolve) => {
      if (!audioStream.write(buf)) {
        audioStream.once('drain', resolve);
      } else {
        resolve();
      }
    });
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

  let aborted = false;
  const onAbort = () => {
    aborted = true;
    try {
      if (!win.isDestroyed()) win.destroy();
    } catch { }
    try {
      if (videoProc && !videoProc.killed) videoProc.kill('SIGKILL');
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
    await win.loadURL('https://tetr.io/');

    // Inject CSS to completely remove TETR.IO's replay tool UI
    await win.webContents.insertCSS(HIDE_REPLAY_UI_CSS);

    // Inject export runner script
    const runnerSource = await fsp.readFile(path.join(__dirname, 'injected', 'export-runner.js'), 'utf8');
    await win.webContents.executeJavaScript(`${runnerSource}\n;true;`);

    const replayJson = JSON.stringify({ ...parsed.replay, id: null, shortid: null });
    const result = await win.webContents.executeJavaScript(
      `window.__runReplayExport(${JSON.stringify({
        replayJson,
        singleplayer: parsed.singleplayer,
        isZenith,
        width,
        height,
        fps,
        maxSeconds: parsed.estimatedSeconds,
        selectedRounds,
        showHeader,
        showScoreboard: effectiveScoreboard,
        showWinnerScreen: !clip && Boolean(showWinnerScreen),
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
        encoder,
        crf,
        clip: clip ? { startSec: Math.max(0, Number(clip.startSec) || 0), durSec: Math.max(0.5, Number(clip.durSec) || 3) } : null,
      })})`
    );
    if (aborted) throw new Error('Render stopped by user.');

    if (videoProc) {
      videoProc.stdin.end();
      await videoProcDone;
    }
    await new Promise((r) => audioStream.end(r));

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
      ], cacheDir);
    } else {
      await runFfmpeg(['-y', '-i', videoOnlyMkv, '-c:v', 'copy', '-movflags', '+faststart', tmpOutput], cacheDir);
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
        ], cacheDir);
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
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => { });
    try {
      const entries = await fsp.readdir(outDir, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.isDirectory() && ent.name.startsWith('.tetrio-render-tmp-')) {
          await fsp.rm(path.join(outDir, ent.name), { recursive: true, force: true }).catch(() => {});
        }
      }
    } catch {}
    await ses.clearCache().catch(() => {});
  }
}

// --- Engine preview clip server: one TETR.IO page stays loaded, each clip restarts the round in it ---
function buildVideoOverrides({ engineSettings = null, bgOpacity = 100, boardOpacity = 85 }) {
  const videoOverrides = { ...(engineSettings || {}) };
  if (typeof videoOverrides.bounciness === 'number' && Number.isFinite(videoOverrides.bounciness)) {
    videoOverrides.bounciness = Math.max(0, Math.min(2, videoOverrides.bounciness));
  }
  if (typeof videoOverrides.shakiness === 'number' && Number.isFinite(videoOverrides.shakiness)) {
    videoOverrides.shakiness = Math.max(0, Math.min(1.1, videoOverrides.shakiness));
  }
  if (Number(bgOpacity) === 0) videoOverrides.nobg = true;
  else if (Number.isFinite(Number(bgOpacity))) {
    videoOverrides.nobg = false;
    videoOverrides.background = Math.max(0, Math.min(1, Number(bgOpacity) / 100));
  }
  if (typeof boardOpacity === 'number' && !Number.isNaN(boardOpacity)) {
    videoOverrides.boardopacity = Math.max(0, Math.min(1, boardOpacity / 100));
  }
  return videoOverrides;
}

function createClipServer({ cacheDir, emit }) {
  const width = 1280;
  const height = 720;
  const fps = 30;
  let session = null; // { key, win, ses, parsed, isZenith, resolvedEncoder, cur }
  let queued = null;
  let running = false;

  const closeSession = async () => {
    const s = session;
    session = null;
    if (!s) return;
    ipcMain.removeListener('render:progress', s.onProgressIpc);
    ipcMain.removeListener('render:encoder-mode', s.onEncoderModeIpc);
    ipcMain.removeHandler('render:video-chunk');
    ipcMain.removeHandler('render:raw-frame');
    ipcMain.removeHandler('render:audio-chunk');
    try {
      if (!s.win.isDestroyed()) s.win.destroy();
    } catch { }
    await s.ses.clearCache().catch(() => { });
  };

  const openSession = async (opts, key, progress) => {
    const parsed = await readReplay(opts.replayPath);
    const modeLower = String(parsed.mode || '').toLowerCase();
    const isZenith = modeLower === 'zenith' || modeLower === 'zenithex';
    const appearance = opts.appearancePath ? await readAppearanceFile(opts.appearancePath) : null;
    if (!(await hasPreparedClient(cacheDir))) {
      progress({ stage: 'First-time setup: downloading TETR.IO client...', progress: 0.02 });
      await prepareClient({ cacheDir, replayPath: opts.replayPath, onProgress: progress });
    }
    await ensureFfmpeg(cacheDir, progress);
    const ffmpegPath = getFfmpegPath(cacheDir);
    const resolvedEncoder = await resolveVideoEncoder(ffmpegPath, 'auto', 18, () => { });

    const ses = session_.fromPartition(`tetrio-clip-${Date.now()}`, { cache: false });
    await installOfflineClientProtocol(ses, cacheDir, {
      appearance,
      graphicsPreset: opts.graphicsPreset || 'high',
      videoOverrides: buildVideoOverrides(opts),
    });

    const s = { key, ses, parsed, isZenith, ffmpegPath, resolvedEncoder, cur: null, win: null };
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
    };
    const writeTo = (stream, buf) =>
      new Promise((resolve) => {
        if (!stream.write(buf)) stream.once('drain', resolve);
        else resolve();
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
    session = s;
    progress({ stage: 'Starting TETR.IO engine...', progress: 0.05 });
    await s.win.loadURL('https://tetr.io/');
    await s.win.webContents.insertCSS(HIDE_REPLAY_UI_CSS);
    const runnerSource = await fsp.readFile(path.join(__dirname, 'injected', 'export-runner.js'), 'utf8');
    await s.win.webContents.executeJavaScript(`${runnerSource}\n;true;`);
    return s;
  };

  const renderOne = async (msg) => {
    const opts = msg.options || {};
    const id = msg.id;
    const progress = (p) => emit({ type: 'clip-progress', id, stage: p.stage, progress: p.progress });
    const key = JSON.stringify([opts.replayPath, opts.graphicsPreset || 'high', opts.appearancePath || '']);
    if (!session || session.key !== key) {
      await closeSession();
      await openSession(opts, key, progress);
    }
    const s = session;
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
          bgOpacity: Number(opts.bgOpacity ?? 85),
          bgmVolume: Number(opts.bgmVolume ?? 1),
          sfxVolume: Number(opts.sfxVolume ?? 1),
          countdown: !s.isZenith && Boolean(opts.countdown),
          firstRoundCountdown: !s.isZenith && opts.firstRoundCountdown !== false,
          showProfile: false,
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
      if (cur.videoProc) {
        cur.videoProc.stdin.end();
        await cur.videoProcDone;
      }
      await new Promise((r) => cur.audioStream.end(r));
      progress({ stage: 'Saving preview...', progress: 0.95 });
      const hasAudio = (await fsp.stat(cur.rawAudioPath)).size > 0;
      const tmpOutput = path.join(workDir, 'clip.mp4');
      await runFfmpeg(
        hasAudio
          ? ['-y', '-i', cur.videoOnlyMkv, '-f', 'f32le', '-ar', String(result.sampleRate || 48000), '-ac', '2', '-i', cur.rawAudioPath,
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', tmpOutput]
          : ['-y', '-i', cur.videoOnlyMkv, '-c:v', 'copy', '-movflags', '+faststart', tmpOutput],
        cacheDir
      );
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

  const drain = async () => {
    if (running) return;
    running = true;
    try {
      while (queued) {
        const msg = queued;
        queued = null;
        try {
          const outputPath = await renderOne(msg);
          if (queued) emit({ type: 'clip-error', id: msg.id, message: 'superseded' });
          else emit({ type: 'clip-done', id: msg.id, outputPath });
        } catch (err) {
          const message = String(err?.message || err);
          const aborted = message.includes('clip aborted');
          emit({ type: 'clip-error', id: msg.id, message: aborted || queued ? 'superseded' : message });
          if (!aborted) await closeSession(); // start clean next time
        }
      }
    } finally {
      running = false;
    }
  };

  return {
    render(msg) {
      if (queued) emit({ type: 'clip-error', id: queued.id, message: 'superseded' });
      queued = msg;
      if (running && session?.win && !session.win.isDestroyed()) {
        // stop the clip being rendered now; the new one starts right after
        session.win.webContents.executeJavaScript('window.__clipAbort = true; true;').catch(() => { });
      }
      drain();
    },
    async close() {
      queued = null;
      await closeSession();
    },
  };
}

async function previewReplay({
  replayPath,
  cacheDir,
  width = 1920,
  height = 1080,
  roundsSpec = '',
  appearancePath = '',
  graphicsPreset = 'high',
  bgOpacity = 100,
  boardOpacity = 85,
  engineSettings = null,
  countdown = false,
  firstRoundCountdown = true,
  showProfile = true,
  showHeader = false,
  showScoreboard = true,
  showWinnerScreen = true,
  showResultScreen = true,
  onProgress = () => {},
  registerController = () => {},
  signal = null,
}) {
  if (!hasPreparedClient(cacheDir)) {
    await prepareClient({ cacheDir, replayPath, onProgress });
  }

  const parsed = await readReplay(replayPath);
  const selectedRounds = parseRoundSelection(roundsSpec, parsed.roundCount);
  const appearance = appearancePath ? await readAppearanceFile(appearancePath) : null;
  const modeLower = String(parsed.mode || '').toLowerCase();
  const isZenith = Boolean(parsed.singleplayer && (modeLower === 'zenith' || modeLower === 'zenithex'));

  const fullW = Math.max(320, Math.round(Number(width) || 1920));
  const fullH = Math.max(180, Math.round(Number(height) || 1080));
  // Scale preview viewport to max 960px wide while preserving exact aspect ratio
  const aspect = Math.max(0.2, fullW / fullH);
  const prevW = Math.min(960, fullW);
  const prevH = Math.max(180, Math.round(prevW / aspect));

  const videoOverrides = { ...(engineSettings || {}) };
  if (typeof videoOverrides.bounciness === 'number' && Number.isFinite(videoOverrides.bounciness)) {
    videoOverrides.bounciness = Math.max(0, Math.min(2, videoOverrides.bounciness));
  }
  if (typeof videoOverrides.shakiness === 'number' && Number.isFinite(videoOverrides.shakiness)) {
    videoOverrides.shakiness = Math.max(0, Math.min(1.1, videoOverrides.shakiness));
  }
  if (Number(bgOpacity) === 0) videoOverrides.nobg = true;
  // Slider = TETR.IO's own Background setting
  else if (Number.isFinite(Number(bgOpacity))) videoOverrides.background = Math.max(0, Math.min(1, Number(bgOpacity) / 100));
  if (typeof boardOpacity === 'number' && !Number.isNaN(boardOpacity)) {
    videoOverrides.boardopacity = Math.max(0, Math.min(1, boardOpacity / 100));
  }

  const partition = `tetrio-preview-${Date.now()}`;
  const ses = session.fromPartition(partition, { cache: false });
  await installOfflineClientProtocol(ses, cacheDir, { appearance, graphicsPreset, videoOverrides });

  const globalFrameCache = new Map();
  const MAX_GLOBAL_CACHE = 150;
  let lastGlobalTimeSec = 0;
  const onProgressIpc = (_ev, data) => {
    if ((data?.type === 'preview-ready' || data?.type === 'preview-frame') && typeof data.timeSec === 'number' && Number.isFinite(data.timeSec)) {
      lastGlobalTimeSec = data.timeSec;
    }
    if (data?.type === 'preview-frame' && typeof data.timeSec === 'number') {
      const key = Math.round(data.timeSec * 60);
      if (globalFrameCache.size >= MAX_GLOBAL_CACHE) {
        const firstKey = globalFrameCache.keys().next().value;
        if (firstKey !== undefined) globalFrameCache.delete(firstKey);
      }
      globalFrameCache.set(key, data);
    }
    onProgress(data);
  };
  const onCapturePageIpc = createCapturePageHandler({ ses, width: fullW, height: fullH, isZenith });
  ipcMain.on('render:progress', onProgressIpc);
  ipcMain.handle('render:capture-page', onCapturePageIpc);

  const win = new BrowserWindow({
    width: prevW,
    height: prevH,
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
  win.setContentSize(prevW, prevH);
  win.webContents.setZoomFactor(1);

  let stopped = false;
  const stopPreview = () => {
    if (stopped) return;
    stopped = true;
    try {
      if (!win.isDestroyed()) {
        win.webContents.executeJavaScript('window.__previewControl?.stop?.()').catch(() => {});
        win.destroy();
      }
    } catch {}
  };
  if (signal) {
    if (signal.aborted) stopPreview();
    else signal.addEventListener('abort', stopPreview, { once: true });
  }

  const runnerSource = await fsp.readFile(path.join(__dirname, 'injected', 'preview-runner.js'), 'utf8');
  const replayJson = JSON.stringify({ ...parsed.replay, id: null, shortid: null });

  const bootSession = async (initialRound = selectedRounds?.[0] || 1, initialTimeSec = 0) => {
    if (stopped || win.isDestroyed()) return;
    win.setMenuBarVisibility(false);
    await win.loadURL('https://tetr.io/');
    await win.webContents.insertCSS(HIDE_REPLAY_UI_CSS);
    await win.webContents.executeJavaScript(`${runnerSource}\n;true;`);
    return win.webContents.executeJavaScript(
      `window.__runReplayPreview(${JSON.stringify({
        replayJson,
        singleplayer: parsed.singleplayer,
        isZenith,
        width: prevW,
        height: prevH,
        bgOpacity: Number(bgOpacity),
        scoreboard: parsed.scoreboard,
        showScoreboard: Boolean(showScoreboard),
        showWinnerScreen: Boolean(showWinnerScreen),
        showResultScreen: Boolean(showResultScreen),
        showHeader: Boolean(showHeader),
        showProfile: Boolean(showProfile),
        players: parsed.players,
        countdown: Boolean(countdown),
        firstRoundCountdown: Boolean(firstRoundCountdown),
        selectedRounds,
        roundDurations: parsed.roundDurations || [],
        initialRound,
        initialTimeSec,
      })})`
    );
  };

  let pendingReload = null;
  const execCtrl = async (code) => {
    if (stopped || win.isDestroyed()) return null;
    try {
      return await win.webContents.executeJavaScript(code);
    } catch {
      return null;
    }
  };

  let cacheOutOfSync = false;
  const seekGlobalImpl = async (timeSec) => {
    const target = Math.max(0, Number(timeSec) || 0);
    const key = Math.round(target * 60);
    const cached = globalFrameCache.get(key);
    if (cached) {
      cacheOutOfSync = true;
      lastGlobalTimeSec = Number(cached.timeSec) || target;
      onProgress({ ...cached, playing: false });
      return;
    }
    cacheOutOfSync = false;
    const res = await execCtrl(`window.__previewControl?.seekGlobal?.(${target})`);
    if (res && res.needsReload) {
      pendingReload = { round: Number(res.round) || 1, timeSec: Number(res.timeSec) || 0 };
      await execCtrl('window.__previewControl?.stop?.()');
    }
  };

  registerController({
    play: async () => {
      if (cacheOutOfSync) {
        cacheOutOfSync = false;
        const res = await execCtrl(`window.__previewControl?.seekGlobal?.(${lastGlobalTimeSec})`);
        if (res && res.needsReload) {
          pendingReload = { round: Number(res.round) || 1, timeSec: Number(res.timeSec) || 0 };
          await execCtrl('window.__previewControl?.stop?.()');
          return;
        }
      }
      return execCtrl('window.__previewControl?.play?.()');
    },
    pause: () => execCtrl('window.__previewControl?.pause?.()'),
    step: (frames = 1) => seekGlobalImpl(Math.max(0, lastGlobalTimeSec + (Number(frames) || 1) / 60)),
    seek: async (roundNum, timeSec) => {
      cacheOutOfSync = false;
      const arg = typeof roundNum === 'string' ? JSON.stringify(roundNum) : (Number(roundNum) || 1);
      const res = await execCtrl(`window.__previewControl?.seek?.(${arg}, ${Number(timeSec) || 0})`);
      if (res && res.needsReload) {
        pendingReload = { round: Number(res.round) || 1, timeSec: Number(res.timeSec) || 0 };
        await execCtrl('window.__previewControl?.stop?.()');
      }
    },
    seekGlobal: seekGlobalImpl,
    updateOptions: (opts) => {
      globalFrameCache.clear();
      return execCtrl(`window.__previewControl?.updateOptions?.(${JSON.stringify(opts || {})})`);
    },
    stop: stopPreview,
  });

  try {
    let nextInit = { round: selectedRounds?.[0] || 1, timeSec: 0 };
    while (!stopped && !win.isDestroyed()) {
      pendingReload = null;
      await bootSession(nextInit.round, nextInit.timeSec);
      if (pendingReload && !stopped && !win.isDestroyed()) {
        nextInit = pendingReload;
        continue;
      }
      break;
    }
  } finally {
    signal?.removeEventListener('abort', stopPreview);
    ipcMain.removeListener('render:progress', onProgressIpc);
    ipcMain.removeHandler('render:capture-page');
    if (!win.isDestroyed()) win.destroy();
    await ses.clearCache().catch(() => {});
  }
}

module.exports = {
  renderReplay,
  previewReplay,
  createClipServer,
};

