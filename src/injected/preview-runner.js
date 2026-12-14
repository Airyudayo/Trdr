// Interactive TETR.IO engine preview runner (Media Encoder-style full render preview)
window.__runReplayPreview = async function ({
  replayJson,
  singleplayer,
  isZenith = false,
  width = 960,
  height = 540,
  bgOpacity = 100,
  scoreboard = null,
  showScoreboard = true,
  showWinnerScreen = true,
  showResultScreen = true,
  showHeader = false,
  showProfile = true,
  players = [],
  countdown = false,
  firstRoundCountdown = true,
  selectedRounds = null,
  roundDurations = [],
  initialRound = 1,
  initialTimeSec = 0,
}) {
  window.__disableReplayCountdown = Boolean(isZenith);
  window.__enableReplayCountdown = isZenith ? false : Boolean(countdown);
  const bridge = window.__rendererBridge;

  bridge.sendProgress({ type: 'preview-status', stage: 'Starting TETR.IO engine...', progress: 0.1 });

  // 1. Wait for TETR.IO engine (__native), preload, & entry screen
  let offlineEntered = false;
  for (let i = 0; i < 120; i++) {
    const preload = document.getElementById('preload');
    const btn = document.getElementById('entry_button');
    if (btn && !offlineEntered && (btn.offsetParent !== null || preload?.classList.contains('ready'))) {
      btn.click();
      offlineEntered = true;
    }
    const patchClose = document.querySelector('.patchnotes .pri, .patchnotes button');
    if (patchClose) patchClose.click();
    if (
      window.__native &&
      preload &&
      preload.classList.contains('ready') &&
      preload.classList.contains('hidden')
    ) {
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  const native = window.__native;
  if (!native) throw new Error('TETR.IO engine (__native) did not initialize.');

  // 2. Import replay via drag-and-drop onto #menus
  bridge.sendProgress({ type: 'preview-status', stage: 'Loading replay into engine...', progress: 0.35 });
  const data = new DataTransfer();
  data.items.add(
    new File([replayJson], singleplayer ? 'input.ttr' : 'input.ttrm', { type: 'application/json' })
  );
  document.getElementById('menus').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));

  const startSelector = singleplayer ? '#watchreplay_results' : '#multilog .multilog_result';
  let startEl = null;
  for (let i = 0; i < 60; i++) {
    startEl = document.querySelector(startSelector);
    if (startEl && startEl.offsetParent !== null) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!startEl || startEl.offsetParent === null) throw new Error('TETR.IO did not open replay import dialog.');

  // Lock viewport & PixiJS WebGL buffer to preview resolution
  try {
    Object.defineProperty(window, 'innerWidth', { get: () => width, configurable: true });
    Object.defineProperty(window, 'innerHeight', { get: () => height, configurable: true });
    Object.defineProperty(window, 'devicePixelRatio', { get: () => 1, configurable: true });
  } catch { }
  try {
    if (native.app?.renderer) {
      native.app.renderer.resolution = 1;
      native.app.renderer.resize(width, height);
    }
    if (native.foreground?.renderer) {
      native.foreground.renderer.resolution = 1;
      native.foreground.renderer.resize(width, height);
    }
  } catch { }
  window.dispatchEvent(new Event('resize'));
  await new Promise((r) => setTimeout(r, 120));

  const loadImg = (url) =>
    url
      ? new Promise((resolve) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => resolve(null);
          im.src = url;
        })
      : Promise.resolve(null);

  // Capture opening player profile cards BEFORE freezing timers
  const loadedProfiles = [];
  const targetPlayers = (Array.isArray(players) ? players : []).slice(0, singleplayer ? 1 : 2);
  if (showProfile && typeof native.openProfile === 'function' && targetPlayers.length > 0) {
    bridge.sendProgress({ type: 'preview-status', stage: 'Fetching player profiles...', progress: 0.55 });
    const prevJsonFlag = window.X_USE_JSON_API_USE_ON_BOT_ACCOUNT_ONLY;
    window.X_USE_JSON_API_USE_ON_BOT_ACCOUNT_ONLY = true;
    try {
      for (const p of targetPlayers) {
        const pName = typeof p === 'string' ? p : p?.username;
        if (!pName || pName.startsWith('Player ')) {
          loadedProfiles.push(null);
          continue;
        }
        try {
          for (const m of document.querySelectorAll('.oob_modal.tetra_modal')) m.remove();
          native.openProfile({ username: String(pName).toLowerCase() });
          let modal = null;
          for (let w = 0; w < 24; w++) {
            const candidate = document.querySelector('.oob_modal.tetra_modal');
            const nameEl = candidate?.querySelector('.username, .profile_username, h1, h2');
            if (candidate && nameEl && nameEl.textContent.trim().length > 0) {
              modal = candidate;
              break;
            }
            await new Promise((r) => setTimeout(r, 120));
          }
          if (modal) {
            await new Promise((r) => setTimeout(r, 180));
            const headHtml = [...document.querySelectorAll('head link[rel="stylesheet"], head style')]
              .map((el) => el.outerHTML)
              .join('\n');
            const clone = modal.cloneNode(true);
            const captured = await bridge.capturePage({
              headHtml,
              htmlClass: document.documentElement.className,
              htmlStyle: document.documentElement.getAttribute('style') || '',
              bodyClass: document.body.className,
              bodyStyle: document.body.getAttribute('style') || '',
              bodyDataAttrs: [...document.body.attributes]
                .filter((a) => a.name.startsWith('data-'))
                .map((a) => `${a.name}="${String(a.value).replace(/"/g, '&quot;')}"`)
                .join(' '),
              resultsHtml: clone.outerHTML,
              footerHtml: '',
              isProfileModal: true,
            });
            const closeBtn = modal.querySelector('.tetra_modal_close');
            if (closeBtn) closeBtn.click();
            else modal.remove();
            if (captured?.dataUrl) {
              const cardImg = await loadImg(captured.dataUrl);
              loadedProfiles.push(cardImg ? { cardImg } : null);
            } else {
              loadedProfiles.push(null);
            }
          } else {
            document.querySelector('.oob_modal.tetra_modal')?.remove();
            loadedProfiles.push(null);
          }
        } catch {
          loadedProfiles.push(null);
        }
      }
    } finally {
      window.X_USE_JSON_API_USE_ON_BOT_ACCOUNT_ONLY = prevJsonFlag;
    }
  }

  // Mute & stub audio in preview window (preview is visual only)
  try {
    native.audio?.BgmKill?.();
    native.audio?.BgmSetVolume?.(0);
    if (native.audio) {
      native.audio.BgmPlaySmoothly = () => {};
      native.audio.BgmPlaySmoothlyWithRandom = () => {};
      native.audio.BgmPlay = () => {};
    }
    if (native.audio?._context?.suspend) {
      native.audio._context.suspend().catch(() => {});
    }
  } catch { }

  window.__timeline.freeze();
  window.__timeline.restartOrigin();
  window.__offlineSfx = { push() {}, length: 0 };

  native.app.ticker.remove(native.app.render, native.app);
  native.app.renderer.clearBeforeRender = true;
  if (native.foreground?.renderer) {
    if (native.foreground.ticker && native.foreground.render) {
      native.foreground.ticker.remove(native.foreground.render, native.foreground);
    }
    native.foreground.renderer.clearBeforeRender = true;
  }

  const dataReplayEl = document.getElementById('data_replay');
  const roundCount = !singleplayer ? Math.max(1, document.querySelectorAll('#multilog .multilog_result').length) : 1;
  const targetRounds =
    Array.isArray(selectedRounds) && selectedRounds.length > 0
      ? selectedRounds.filter((r) => r >= 1 && r <= roundCount)
      : Array.from({ length: roundCount }, (_, idx) => idx + 1);
  if (targetRounds.length === 0) targetRounds.push(1);

  const hasFinalSequence = Boolean(showResultScreen) && targetRounds.includes(roundCount);
  const hasWinnerScreen = Boolean(showWinnerScreen) && targetRounds.includes(roundCount) && !singleplayer && Boolean(scoreboard?.final);
  const winnerDurationSec = hasWinnerScreen ? 5.0 : 0;

  let zenithSplitsSec = [];
  if (isZenith) {
    try {
      const parsedReplay = JSON.parse(replayJson);
      const rawSplits = parsedReplay?.replay?.results?.stats?.zenith?.splits;
      if (Array.isArray(rawSplits)) {
        zenithSplitsSec = rawSplits
          .map((ms, idx) => ({ floor: idx + 2, sec: Number(ms) / 1000 }))
          .filter((s) => Number.isFinite(s.sec) && s.sec > 0);
      }
    } catch { }
  }

  const actualRoundDurations = new Map();
  for (let idx = 0; idx < targetRounds.length; idx++) {
    const r = targetRounds[idx];
    const baseDur = Math.max(1, Number(roundDurations?.[r - 1]) || 10);
    const hasCd = !isZenith && (Boolean(countdown) || (Boolean(firstRoundCountdown) && idx === 0));
    actualRoundDurations.set(r, baseDur + (hasCd ? 2.2 : 0.4));
  }
  let resultTotalDurSec = hasFinalSequence ? 9.0 : 0;

  const getTimelineLayout = () => {
    const segments = [];
    const markers = [];
    let cursor = 0;
    for (const r of targetRounds) {
      const dur = actualRoundDurations.get(r) || 10;
      const start = cursor;
      const end = cursor + dur;
      segments.push({ type: 'round', round: r, start, end, dur });
      if (start > 0) {
        markers.push({ timeSec: start, label: `R${r}`, kind: 'round' });
      }
      if (isZenith && zenithSplitsSec.length > 0) {
        for (const sp of zenithSplitsSec) {
          const t = start + 0.4 + sp.sec;
          if (t < end - 0.15) {
            markers.push({ timeSec: t, label: `F${sp.floor}`, kind: 'floor' });
          }
        }
      }
      cursor = end;
    }
    if (hasWinnerScreen) {
      if (cursor > 0) {
        markers.push({ timeSec: cursor, label: 'Win', kind: 'winner' });
      }
      segments.push({ type: 'winner', round: roundCount, start: cursor, end: cursor + winnerDurationSec, dur: winnerDurationSec });
      cursor += winnerDurationSec;
    }
    if (hasFinalSequence) {
      if (cursor > 0) {
        markers.push({ timeSec: cursor, label: 'Result', kind: 'result' });
      }
      segments.push({ type: 'result', round: roundCount, start: cursor, end: cursor + resultTotalDurSec, dur: resultTotalDurSec });
      cursor += resultTotalDurSec;
    }
    return { segments, markers, totalDurationSec: Math.max(1, cursor) };
  };

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false });
  try {
    await document.fonts.load('900 32px HUN');
    await document.fonts.load('16px HUN');
  } catch {}
  const font = 'HUN, "Segoe UI", system-ui, sans-serif';
  const REF_FONT = `HUN, ${font}`;
  const refRoundRect = (x, y, w, h, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  };
  const boardShiftX = !singleplayer ? -Math.round(width * 0.0025) : 0;

  // Keep the boards in TETR.IO's normal stacking order: the board further right is drawn on top,
  // so the right player's action text (L-SPIN, B2B...) appears over the left player's NEXT queue.
  // Both boards get the same zIndex (their scale), so the tie falls back to the order the boards
  // were added to the scene, which under Trdr's stepped clock sometimes ends up reversed.
  const keepBoardOrder = () => {
    const stage = native.app?.stage;
    if (!stage) return;
    const layers = [];
    const visit = (node, depth) => {
      if (!node?.children || depth > 3) return;
      for (const c of node.children) {
        if (c && (c.name === 'gSceneBG' || c.name === 'gSceneFG')) layers.push(c);
        else visit(c, depth + 1);
      }
    };
    visit(stage, 0);
    // Only compare boards of the same round: during a round change the old round's boards slide out
    // while the new ones slide in at nearly the same x, so ranking all of them by x made them swap
    // back and forth. Each board remembers the round it first appeared in; newer rounds stay on top.
    const gen = window.__trdrBoardGen || 0;
    const seen = (window.__trdrBoardSeen ??= new WeakMap());
    for (const layer of layers) {
      const boards = layer.children.filter((c) => c && !c.destroyed && c.visible);
      for (const b of boards) if (!seen.has(b)) seen.set(b, gen);
      if (boards.length < 2) continue;
      boards.sort((a, b) => seen.get(a) - seen.get(b) || a.x - b.x);
      boards.forEach((b, rank) => {
        const z = Math.round((Number(b.zIndex) || 0) * 1000) / 1000 + rank * 1e-6;
        if (b.zIndex !== z) b.zIndex = z;
      });
    }
  };
  const centerGameplayStage = () => {
    try { if (!singleplayer) keepBoardOrder(); } catch {}
    if (!boardShiftX || !native.app?.stage?.children) return;
    const ch = native.app.stage.children;
    const bgIdx = ch.findIndex((c) => c?.name === 'bgContainer');
    const startIdx = bgIdx >= 0 ? bgIdx + 1 : 3;
    for (let k = startIdx; k < ch.length; k++) {
      if (ch[k]) ch[k].x = boardShiftX;
    }
    if (native.foreground?.stage) {
      native.foreground.stage.x = boardShiftX;
    }
  };

  const drawMatchScoreboard = ({ s1, s2, flashSide = 0, flashElapsedSec = 999, offsetY = 0, alpha = 1 }) => {
    if (!scoreboard || singleplayer || alpha <= 0.005) return;
    const hk = height / 1080;
    const k = 1.00 * hk; // Game+ scale
    const cx = width / 2;
    const top = 16 * hk + offsetY;
    const radius = 4 * hk;
    const titleH = 22 * k;
    const rowGap = 0; // title and score row form one block
    const rowH = 40 * k;
    const plateW = 176 * k;
    const sepW = 30 * k;
    const nameGap = 10 * k;
    const left = cx - sepW / 2 - plateW;
    const fullW = plateW * 2 + sepW;
    const flash =
      flashSide && flashElapsedSec >= 0 && flashElapsedSec < 1.2 ? Math.pow(1 - flashElapsedSec / 1.2, 1.5) : 0;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.textBaseline = 'middle';

    refRoundRect(left, top, fullW, titleH, [radius, radius, 0, 0], 'rgba(0, 0, 0, 0.6)');
    ctx.font = `normal ${16 * k}px ${REF_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillText(scoreboard.title, cx, top + titleH / 2 + 1 * hk);

    const y = top + titleH + rowGap;
    const fScore = `900 ${32 * k}px ${REF_FONT}`;
    const drawPoint = (x, col, dark, glowBox, glowName, name, score, rightSide, f) => {
      const g = ctx.createLinearGradient(rightSide ? x : x + plateW, 0, rightSide ? x + plateW : x, 0);
      const inner = `rgba(${dark.map((v, i) => Math.round(v + (col[i] - v) * 0.5 * f)).join(', ')}, ${(0.85 + 0.13 * f).toFixed(3)})`;
      // dark behind the name (readable on any background), player colour glowing at the outer edge
      g.addColorStop(0, inner);
      g.addColorStop(0.55, `rgba(${dark.map((v, i) => Math.round(v + (col[i] - v) * 0.25)).join(', ')}, 0.7)`);
      g.addColorStop(1, `rgba(${dark.map((v, i) => Math.round(v + (col[i] - v) * 0.9)).join(', ')}, 0.6)`);
      refRoundRect(x, y, plateW, rowH, [0, 0, radius, radius], g);

      ctx.font = fScore;
      const bw0 = ctx.measureText(String(score)).width + 20 * k;
      const pop = 1; // no grow on the score flash (glow/brighten only)
      const bw = bw0 * pop;
      const bh = rowH * pop;
      const bx0 = rightSide ? x : x + plateW - bw0;
      ctx.save();
      if (f > 0.01) {
        ctx.shadowColor = glowBox;
        ctx.shadowBlur = 24 * hk * f;
      }
      refRoundRect(
        bx0 + (bw0 - bw) / 2,
        y + (rowH - bh) / 2,
        bw,
        bh,
        radius,
        `rgba(${col.map((v) => Math.round(v + (255 - v) * 0.55 * f)).join(', ')}, 0.9)`
      );
      ctx.restore();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(score), bx0 + bw0 / 2, y + rowH / 2 + 2 * hk);

      const maxW = plateW - bw0 - nameGap - 8 * k;
      let px = 15 * k;
      ctx.font = `900 ${px}px ${REF_FONT}`;
      const nw = ctx.measureText(name).width;
      if (nw > maxW) {
        px *= maxW / nw;
        ctx.font = `900 ${px}px ${REF_FONT}`;
      }
      ctx.save();
      if (f > 0.01) {
        ctx.shadowColor = glowName;
        ctx.shadowBlur = 14 * hk * f;
      }
      const base = col.map((v) => v * 0.35 + 165);
      ctx.fillStyle = `rgb(${base.map((v) => Math.round(v + (255 - v) * f)).join(', ')})`;
      ctx.textAlign = rightSide ? 'left' : 'right';
      ctx.fillText(name, rightSide ? bx0 + bw0 + nameGap : bx0 - nameGap, y + rowH / 2 + 1 * hk);
      ctx.restore();
    };
    drawPoint(left, [0, 90, 255], [10, 25, 62], '#60a5fa', '#93c5fd',
      String(scoreboard.p1Name || '').toUpperCase(), s1, false, flashSide === 1 ? flash : 0);
    drawPoint(cx + sepW / 2, [255, 0, 0], [62, 12, 12], '#f87171', '#fca5a5',
      String(scoreboard.p2Name || '').toUpperCase(), s2, true, flashSide === 2 ? flash : 0);

    ctx.font = `normal ${32 * k}px ${REF_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.fillText('-', cx, y + rowH / 2 + 2 * hk);

    ctx.restore();
  };

  const failedBaseTextures = new WeakSet();
  const hasUnloadedTextures = () => {
    if (window.__zenithPres?._panelSoil?.root?._hasUnloadedTextures) return true;
    const cache = native.pixi?.utils?.BaseTextureCache;
    if (cache) {
      for (const key in cache) {
        const bt = cache[key];
        if (!bt || bt.destroyed || bt.valid || failedBaseTextures.has(bt)) continue;
        const res = bt.resource;
        if (!res) continue;
        const src = res.source;
        if (src && typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
          if (src.complete && src.naturalWidth === 0) {
            failedBaseTextures.add(bt);
            continue;
          }
          return true;
        }
        if (res.url || res.src || res.bitmap === null) return true;
      }
    }
    return false;
  };
  const waitForTextures = async (timeoutMs = 8000) => {
    if (!hasUnloadedTextures()) return;
    const deadline = window.__timeline.wallNow() + timeoutMs;
    while (hasUnloadedTextures() && window.__timeline.wallNow() < deadline) {
      await window.__timeline.yield();
    }
    const cache = native.pixi?.utils?.BaseTextureCache;
    if (cache) {
      for (const key in cache) {
        const bt = cache[key];
        if (bt && !bt.destroyed && !bt.valid) failedBaseTextures.add(bt);
      }
    }
  };

  let phase = 'round'; // 'round' | 'winner' | 'result'
  let phaseTimeSec = 0;
  let currentRound = targetRounds[0];
  let currentRoundTimeSec = 0;
  let started = false;
  let roundFinished = false;
  let playing = false;
  let busy = false;
  let destroyed = false;
  let playLoopRunning = false;
  let resolvePreviewDone = null;
  let cachedResultState = null;
  let roundTexturesReady = false;
  const frameCache = new Map();
  const MAX_FRAME_CACHE = 120;
  const rtEl = document.getElementById('replaytools');
  const replayElGlobal = document.getElementById('replay');

  const renderPixiBackground = () => {
    if (window.__zenithPres?._panelSoil?.darkover) {
      window.__zenithPres._panelSoil.darkover.alpha = 0;
    }
    centerGameplayStage();
    native.app.renderer.clear();
    native.app.renderer.render(native.app.stage);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    if (window.__zenithPres) {
      ctx.save();
      ctx.filter = 'brightness(1.62)';
    }
    ctx.drawImage(native.app.view, 0, 0, native.app.view.width, native.app.view.height, 0, 0, width, height);
    if (window.__zenithPres) ctx.restore();
    if (native.foreground?.view && native.foreground.view.width > 0) {
      native.foreground.renderer.clear();
      native.foreground.renderer.render(native.foreground.stage);
      ctx.drawImage(native.foreground.view, 0, 0, native.foreground.view.width, native.foreground.view.height, 0, 0, width, height);
    }
  };

  const renderRoundFrame = () => {
    renderPixiBackground();
    if (showScoreboard && scoreboard && !singleplayer) {
      const prevScores = currentRound >= 2 ? scoreboard.perRound?.[currentRound - 2] : null;
      const scores = scoreboard.perRound?.[currentRound - 1] || { s1: 0, s2: 0 };
      const scoredSide = prevScores ? (scores.s1 > prevScores.s1 ? 1 : scores.s2 > prevScores.s2 ? 2 : 0) : 0;
      drawMatchScoreboard({
        s1: scores.s1,
        s2: scores.s2,
        flashSide: scoredSide,
        flashElapsedSec: currentRoundTimeSec,
      });
    }
    if (showHeader) {
      const spans = dataReplayEl ? [...dataReplayEl.querySelectorAll(':scope > span')].map((el) => el.textContent) : [];
      const label = singleplayer
        ? spans.filter(Boolean).join(' · ')
        : `${spans[0] || ''} VS ${spans[1] || ''} · ROUND ${currentRound} / ${roundCount}`;
      ctx.fillStyle = '#080808dd';
      ctx.fillRect(0, 0, width, height * 0.055);
      ctx.fillStyle = '#ff8a00';
      ctx.font = `bold ${Math.round(height * 0.028)}px ${font}`;
      ctx.fillText('TETR.IO', width * 0.02, height * 0.038);
      ctx.fillStyle = '#ffffff';
      ctx.font = `${Math.round(height * 0.024)}px ${font}`;
      ctx.fillText(label, width * 0.13, height * 0.036);
    }

    const rIdx = targetRounds.indexOf(currentRound);
    if (rIdx === 0 && currentRoundTimeSec >= 0.45 && currentRoundTimeSec <= 4.45 && loadedProfiles.some(Boolean)) {
      const easeOut = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
      let alpha = 1;
      let slideFrac = 0;
      if (currentRoundTimeSec < 0.8) {
        const u = easeOut((currentRoundTimeSec - 0.45) / 0.35);
        alpha = u;
        slideFrac = 1 - u;
      } else if (currentRoundTimeSec > 4.1) {
        const u = easeOut((currentRoundTimeSec - 4.1) / 0.35);
        alpha = 1 - u;
        slideFrac = u;
      }
      const scale = height / 1080;
      const isTwo = !singleplayer && loadedProfiles[1];
      const maxW = Math.round((isTwo ? 640 : 740) * scale);
      const maxH = Math.round((isTwo ? 380 : 420) * scale);
      const marginX = Math.round(32 * scale);
      const drawProfileCard = (prof, side) => {
        if (!prof?.cardImg) return;
        const imgW = prof.cardImg.naturalWidth || prof.cardImg.width || maxW;
        const imgH = prof.cardImg.naturalHeight || prof.cardImg.height || Math.round(maxW * 0.45);
        const fit = Math.min(maxW / imgW, maxH / imgH);
        const drawW = Math.round(imgW * fit);
        const drawH = Math.round(imgH * fit);
        const cardY = Math.round(height - drawH - 28 * scale);
        const isRight = side === 1;
        const baseX = isTwo ? (isRight ? width - marginX - drawW : marginX) : Math.round((width - drawW) / 2);
        const offsetX = isTwo ? (isRight ? 1 : -1) * Math.round(70 * scale * slideFrac) : 0;
        const offsetY = isTwo ? 0 : Math.round(50 * scale * slideFrac);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(prof.cardImg, baseX + offsetX, cardY + offsetY, drawW, drawH);
        ctx.restore();
      };
      drawProfileCard(loadedProfiles[0], 0);
      if (isTwo) drawProfileCard(loadedProfiles[1], 1);
    }
  };

  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const easeOutQuad = (t) => 1 - Math.pow(1 - t, 2);
  const sampleKeyframes = (p, frames, easeFn) => {
    if (p <= frames[0].p) return frames[0];
    const last = frames[frames.length - 1];
    if (p >= last.p) return last;
    for (let i = 0; i < frames.length - 1; i++) {
      const a = frames[i];
      const b = frames[i + 1];
      if (p >= a.p && p <= b.p) {
        const u = easeFn((p - a.p) / (b.p - a.p));
        const out = {};
        for (const k of Object.keys(a)) {
          if (k !== 'p') out[k] = a[k] + (b[k] - a[k]) * u;
        }
        return out;
      }
    }
    return last;
  };
  const kfVictory = [{ p: 0, opacity: 0 }, { p: 0.05, opacity: 1 }, { p: 0.9, opacity: 1 }, { p: 1, opacity: 0 }];
  const kfHeader = [{ p: 0, tx: 96, br: 1 }, { p: 0.2, tx: 6, br: 1 }, { p: 0.25, tx: 5, br: 2 }, { p: 0.9, tx: 3, br: 1 }, { p: 1, tx: -54, br: 1 }];
  const kfShine = [{ p: 0, scaleY: 0.5, opacity: 0 }, { p: 0.05, scaleY: 1, opacity: 1 }, { p: 0.9, scaleY: 1.5, opacity: 1 }, { p: 1, scaleY: 2.5, opacity: 1 }];
  const kfRadial = [{ p: 0, scale: 1, opacity: 0 }, { p: 0.1, scale: 1, opacity: 1 }, { p: 1, scale: 1.5, opacity: 0 }];
  const kfVictor = [{ p: 0, tx: 92, br: 1 }, { p: 0.05, tx: 2, br: 2 }, { p: 0.1, tx: 1.75, br: 1.1 }, { p: 0.9, tx: -1, br: 1 }, { p: 1, tx: -58, br: 1 }];
  const kfSub = [{ p: 0, tx: 108, br: 1 }, { p: 0.05, tx: 1, br: 2 }, { p: 0.9, tx: -1, br: 1 }, { p: 1, tx: -42, br: 1 }];

  const renderWinnerFrame = (tSec) => {
    const finalInfo = scoreboard.final;
    const vw = width / 100;
    const vh = height / 100;
    const maxRadius = Math.hypot(width, height) / 2;

    renderPixiBackground();
    const vState = sampleKeyframes(tSec / 5.0, kfVictory, easeInOut);
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.533 * vState.opacity).toFixed(4)})`;
    ctx.fillRect(0, 0, width, height);

    if (tSec >= 1.0) {
      const rad = sampleKeyframes((tSec - 1.0) / 4.0, kfRadial, (t) => t);
      const radAlpha = rad.opacity * vState.opacity;
      if (radAlpha > 0.001) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.024 * radAlpha).toFixed(4)})`;
        const ringStep = 20 * rad.scale;
        ctx.lineWidth = 10 * rad.scale;
        for (let r = 15 * rad.scale; r < maxRadius; r += ringStep) {
          ctx.beginPath();
          ctx.arc(50 * vw, 50 * vh, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
      const shine = sampleKeyframes((tSec - 1.0) / 4.0, kfShine, easeInOut);
      const shineAlpha = shine.opacity * vState.opacity;
      if (shineAlpha > 0.001) {
        ctx.save();
        ctx.globalAlpha = shineAlpha;
        const shineH = 18 * vw * shine.scaleY;
        const shineTop = 50 * vh - shineH / 2;
        const shineGrad = ctx.createLinearGradient(0, shineTop, 0, shineTop + shineH);
        shineGrad.addColorStop(0, 'rgba(255, 221, 0, 0)');
        shineGrad.addColorStop(0.5, 'rgba(255, 221, 0, 0.133)');
        shineGrad.addColorStop(1, 'rgba(255, 221, 0, 0)');
        ctx.fillStyle = shineGrad;
        ctx.fillRect(0, shineTop, width, shineH);
        ctx.restore();
      }
      const vic = sampleKeyframes((tSec - 1.0) / 4.0, kfVictor, easeInOut);
      ctx.save();
      ctx.globalAlpha = vState.opacity;
      if (vic.br > 1.01) ctx.filter = `brightness(${vic.br.toFixed(2)})`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = `900 ${Math.round(8 * vw)}px ${font}`;
      ctx.shadowColor = '#ffff00';
      ctx.shadowBlur = 1.0 * vw;
      ctx.fillStyle = '#ffaa00';
      const victorX = 50 * vw + vic.tx * vw;
      const victorY = 50 * vh - 3.5 * vw;
      ctx.fillText(finalInfo.winner, victorX, victorY);
      ctx.lineWidth = Math.max(1, 0.08 * vw);
      ctx.strokeStyle = '#ffff00';
      ctx.strokeText(finalInfo.winner, victorX, victorY);
      ctx.restore();
    }

    const hdr = sampleKeyframes(tSec / 5.0, kfHeader, easeOutQuad);
    ctx.save();
    ctx.globalAlpha = vState.opacity;
    if (hdr.br > 1.01) ctx.filter = `brightness(${hdr.br.toFixed(2)})`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `900 ${Math.round(4 * vw)}px ${font}`;
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('WINNER!', (8 + hdr.tx) * vw, 50 * vh - 9 * vw);
    ctx.restore();

    if (tSec >= 2.0) {
      const sub = sampleKeyframes((tSec - 2.0) / 3.0, kfSub, easeInOut);
      ctx.save();
      ctx.globalAlpha = vState.opacity;
      if (sub.br > 1.01) ctx.filter = `brightness(${sub.br.toFixed(2)})`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.font = `900 ${Math.round(2.5 * vw)}px ${font}`;
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(scoreboard.title, (92 + sub.tx) * vw, 50 * vh + 5 * vw);
      ctx.restore();
    }
    ctx.restore();

    if (showScoreboard && scoreboard && !singleplayer && scoreboard.final && tSec < 0.75) {
      const slideU = easeOutQuad(tSec / 0.75);
      const scale = height / 1080;
      drawMatchScoreboard({
        s1: scoreboard.final.s1,
        s2: scoreboard.final.s2,
        flashSide: scoreboard.final.winnerSide,
        flashElapsedSec: tSec,
        offsetY: -100 * scale * slideU,
        alpha: 1 - slideU,
      });
    }
  };

  const ensureResultCaptured = async () => {
    if (cachedResultState) return cachedResultState;
    bridge.sendProgress({ type: 'preview-status', stage: 'Capturing result screen...', progress: 0.9 });

    if (window.__zenithPres) {
      window.__zenithPres.primary = null;
      if (window.__zenithPres.multiplex?.games) window.__zenithPres.multiplex.games.self = null;
    }

    const targetResultId = singleplayer ? 'results' : 'multilogview';
    for (let w = 0; w < 50; w++) {
      window.__timeline.step(1000 / 60);
      for (let s = 0; s < 4; s++) await Promise.resolve();
      const resEl = document.getElementById(targetResultId);
      if (resEl && !resEl.classList.contains('hidden')) break;
    }

    let nativeResultImg = null;
    let fullResultImg = null;
    let resultRoundsTop = 0;
    let resultFooterH = 0;
    let fullFooterH = 0;
    const resEl = document.getElementById(targetResultId);
    if (resEl) {
      const footerEl = document.getElementById('footer');
      let footerHtml = '';
      if (footerEl) {
        const footerClone = footerEl.cloneNode(true);
        footerClone.classList.remove('hidden', 'thidden');
        footerHtml = footerClone.outerHTML;
      }
      const headHtml = [...document.querySelectorAll('head link[rel="stylesheet"], head style')].map((el) => el.outerHTML).join('\n');
      const bodyDataAttrs = [...document.body.attributes]
        .filter((a) => a.name.startsWith('data-'))
        .map((a) => `${a.name}="${String(a.value).replace(/"/g, '&quot;')}"`)
        .join(' ');
      const captureRes = async (elToCapture, extra = {}) => {
        const clone = elToCapture.cloneNode(true);
        clone.classList.remove('hidden', 'thidden');
        return bridge.capturePage({
          headHtml,
          htmlClass: document.documentElement.className,
          htmlStyle: document.documentElement.getAttribute('style') || '',
          bodyClass: document.body.className,
          bodyStyle: document.body.getAttribute('style') || '',
          bodyDataAttrs,
          resultsHtml: clone.outerHTML,
          footerHtml,
          ...extra,
        });
      };
      const assembleCaptured = async (cap) => {
        const url = typeof cap === 'string' ? cap : cap?.dataUrl;
        const baseImg = await loadImg(url);
        if (!baseImg || typeof cap !== 'object' || !Array.isArray(cap?.extraSlices) || cap.extraSlices.length === 0) {
          return baseImg;
        }
        const capW = Number(cap.captureW) || width;
        const natScale = baseImg.width / capW;
        const fullPxH = Math.max(baseImg.height, Math.round((Number(cap.targetH) || height) * natScale));
        const stitched = document.createElement('canvas');
        stitched.width = baseImg.width;
        stitched.height = fullPxH;
        const sctx = stitched.getContext('2d');
        const fPx = Math.round((Number(cap.footerH) || 0) * natScale);
        const baseBodyH = Math.max(1, baseImg.height - fPx);
        sctx.drawImage(baseImg, 0, 0, baseImg.width, baseBodyH, 0, 0, baseImg.width, baseBodyH);
        for (const sl of cap.extraSlices) {
          const simg = await loadImg(sl.dataUrl);
          if (!simg) continue;
          const dy = Math.round(sl.offset * natScale);
          const drawH = Math.min(simg.height, fullPxH - fPx - dy);
          if (drawH > 0) {
            sctx.clearRect(0, dy, stitched.width, drawH);
            sctx.drawImage(simg, 0, 0, simg.width, drawH, 0, dy, stitched.width, drawH);
          }
        }
        if (fPx > 0) {
          sctx.drawImage(baseImg, 0, baseImg.height - fPx, baseImg.width, fPx, 0, fullPxH - fPx, stitched.width, fPx);
        }
        return stitched;
      };

      const captured = await captureRes(resEl, { roundCount });
      resultRoundsTop = typeof captured === 'object' && captured ? Number(captured.roundsTop) || 0 : 0;
      resultFooterH = typeof captured === 'object' && captured ? Number(captured.footerH) || 0 : 0;
      const usedZoom = typeof captured === 'object' && captured ? Number(captured.usedZoom) || undefined : undefined;
      const topOffset = typeof captured === 'object' && captured ? Number(captured.topOffset) || 0 : 0;
      const rootFontPx = typeof captured === 'object' && captured ? Number(captured.rootFontPx) || undefined : undefined;
      const resFontPx = typeof captured === 'object' && captured ? Number(captured.resFontPx) || undefined : undefined;
      nativeResultImg = await assembleCaptured(captured);
      if (nativeResultImg && nativeResultImg.width > 0) {
        const capToPrev = width / nativeResultImg.width;
        resultRoundsTop = Math.round(resultRoundsTop * capToPrev);
        resultFooterH = Math.round(resultFooterH * capToPrev);
      }

      if (isZenith) {
        const fullBtn = document.getElementById('results_stats_set_full');
        const ovBtn = document.getElementById('results_stats_set_overview');
        const fullTbl = document.getElementById('results_stats_full');
        const ovTbl = document.getElementById('results_stats_overview');
        if (fullBtn) fullBtn.click();
        fullBtn?.classList.add('active');
        ovBtn?.classList.remove('active');
        fullTbl?.classList.remove('hidden');
        ovTbl?.classList.add('hidden');
        for (let s = 0; s < 4; s++) await Promise.resolve();
        const capturedFull = await captureRes(resEl, {
          isFullStats: true,
          forcedZoom: usedZoom,
          forcedTop: topOffset,
          forcedRootFontPx: rootFontPx,
          forcedResFontPx: resFontPx,
        });
        fullFooterH = typeof capturedFull === 'object' && capturedFull ? Number(capturedFull.footerH) || 0 : resultFooterH;
        fullResultImg = await assembleCaptured(capturedFull);
        if (fullResultImg && fullResultImg.width > 0) {
          fullFooterH = Math.round(fullFooterH * (width / fullResultImg.width));
        }
      }
    }

    const isZenithTabs = Boolean(isZenith && nativeResultImg && fullResultImg);
    const scale = height / 1080;
    const zenithFooterText = (document.getElementById('footer_text')?.textContent || '').trim().toUpperCase();
    const fH = isZenithTabs ? Math.round(36 * scale) : (fullFooterH > 0 && fullFooterH < height ? fullFooterH : 0);
    const fullImgScale = isZenithTabs ? (fullResultImg.width / width) : 1;
    const maxScrollY = isZenithTabs
      ? Math.max(0, Math.round(fullResultImg.height / fullImgScale) - (height - fH))
      : (nativeResultImg ? Math.max(0, Math.round(nativeResultImg.height / (nativeResultImg.width / width)) - height) : 0);
    const overviewDur = 2.5;
    const fullPreScrollDur = isZenithTabs ? 0.35 : 0;
    const scrollDur = isZenithTabs ? Math.max(4.0, Math.min(12.0, maxScrollY / 75)) : 0;
    const holdEndDur = isZenithTabs ? 2.0 : 0;
    const resultDurationSec = isZenithTabs
      ? overviewDur + fullPreScrollDur + scrollDur + holdEndDur
      : (maxScrollY > 0 ? Math.min(14.0, 8.5 + maxScrollY / 75) : 8.5);
    const fadeOutDur = 0.5;
    resultTotalDurSec = resultDurationSec + fadeOutDur;

    cachedResultState = {
      nativeResultImg,
      fullResultImg,
      resultRoundsTop,
      resultFooterH,
      isZenithTabs,
      zenithFooterText,
      fH,
      fullImgScale,
      maxScrollY,
      overviewDur,
      fullPreScrollDur,
      scrollDur,
      resultDurationSec,
      fadeOutDur,
    };
    return cachedResultState;
  };

  const renderResultFrame = (tSec) => {
    const st = cachedResultState;
    if (!st) return;
    const easeOutCubic = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
    const scale = height / 1080;

    renderPixiBackground();
    const slideProgress = easeOutCubic(tSec / 0.42);
    const slideOffsetX = (st.nativeResultImg ? width * 0.14 : width) * (1 - slideProgress);
    const bgAlpha = Math.min(1, tSec / 0.3);

    ctx.save();
    ctx.fillStyle = st.nativeResultImg ? `rgba(0, 0, 0, ${(0.22 * bgAlpha).toFixed(3)})` : `rgba(6, 12, 8, ${(0.68 * bgAlpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.translate(slideOffsetX, 0);
    ctx.globalAlpha = easeOutCubic(tSec / 0.35);

    if (st.isZenithTabs && tSec >= st.overviewDur) {
      const scrollStartSec = st.overviewDur + st.fullPreScrollDur;
      const sp = st.scrollDur > 0 ? Math.max(0, Math.min(1, (tSec - scrollStartSec) / st.scrollDur)) : 1;
      const easeScroll = sp < 0.5 ? 2 * sp * sp : 1 - Math.pow(-2 * sp + 2, 2) / 2;
      const scrollY = Math.round(st.maxScrollY * easeScroll);
      const srcScrollY = Math.round(scrollY * st.fullImgScale);
      const viewH = height - st.fH;
      const srcViewH = Math.round(viewH * st.fullImgScale);
      ctx.drawImage(st.fullResultImg, 0, srcScrollY, st.fullResultImg.width, srcViewH, 0, 0, width, viewH);
    } else if (st.nativeResultImg) {
      const natScale = st.nativeResultImg.width / width;
      let scrollY = 0;
      if (!st.isZenithTabs && st.maxScrollY > 0 && tSec > 0.85) {
        const sDur = Math.max(1.0, st.resultDurationSec - 1.55);
        const sp = Math.max(0, Math.min(1, (tSec - 0.85) / sDur));
        const easeScroll = sp < 0.5 ? 2 * sp * sp : 1 - Math.pow(-2 * sp + 2, 2) / 2;
        scrollY = Math.round(st.maxScrollY * easeScroll);
      }
      const footerH = st.resultFooterH > 0 && st.resultFooterH < height ? st.resultFooterH : 0;
      if (!st.isZenithTabs && st.resultRoundsTop > 0 && st.resultRoundsTop < height - footerH) {
        const srcTop = Math.round(st.resultRoundsTop * natScale);
        const srcScroll = Math.round(scrollY * natScale);
        const viewH = height - st.resultRoundsTop - footerH;
        const srcViewH = Math.round(viewH * natScale);
        const srcFH = Math.round(footerH * natScale);
        const bodyMaxSrcY = Math.max(srcTop, st.nativeResultImg.height - srcFH);
        const clampedSrcViewH = Math.max(0, Math.min(srcViewH, bodyMaxSrcY - (srcTop + srcScroll)));
        const clampedDstViewH = Math.round(clampedSrcViewH / natScale);
        ctx.drawImage(st.nativeResultImg, 0, 0, st.nativeResultImg.width, srcTop, 0, 0, width, st.resultRoundsTop);
        if (clampedDstViewH > 0) {
          ctx.drawImage(st.nativeResultImg, 0, srcTop + srcScroll, st.nativeResultImg.width, clampedSrcViewH, 0, st.resultRoundsTop, width, clampedDstViewH);
        }
        if (footerH > 0) {
          ctx.drawImage(st.nativeResultImg, 0, st.nativeResultImg.height - srcFH, st.nativeResultImg.width, srcFH, 0, height - footerH, width, footerH);
        }
      } else if (!st.isZenithTabs && footerH > 0 && st.maxScrollY > 0) {
        const viewH = height - footerH;
        const srcScroll = Math.round(scrollY * natScale);
        const srcViewH = Math.round(viewH * natScale);
        const srcFH = Math.round(footerH * natScale);
        const bodyMaxSrcY = Math.max(0, st.nativeResultImg.height - srcFH);
        const clampedSrcViewH = Math.max(0, Math.min(srcViewH, bodyMaxSrcY - srcScroll));
        const clampedDstViewH = Math.round(clampedSrcViewH / natScale);
        if (clampedDstViewH > 0) {
          ctx.drawImage(st.nativeResultImg, 0, srcScroll, st.nativeResultImg.width, clampedSrcViewH, 0, 0, width, clampedDstViewH);
        }
        ctx.drawImage(st.nativeResultImg, 0, st.nativeResultImg.height - srcFH, st.nativeResultImg.width, srcFH, 0, height - footerH, width, footerH);
      } else {
        ctx.drawImage(st.nativeResultImg, 0, Math.round(scrollY * natScale), st.nativeResultImg.width, Math.round(height * natScale), 0, 0, width, height);
      }
    }

    if (st.isZenithTabs && st.zenithFooterText) {
      ctx.save();
      ctx.fillStyle = 'rgba(24, 28, 39, 0.94)';
      ctx.fillRect(0, height - st.fH, width, st.fH);
      ctx.fillStyle = 'rgba(101, 116, 151, 0.55)';
      ctx.fillRect(0, height - st.fH, width, Math.max(1, Math.round(2 * scale)));
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.round(16 * scale)}px ${font}`;
      ctx.fillStyle = '#b8c8eb';
      ctx.fillText(st.zenithFooterText, Math.round(20 * scale), height - st.fH / 2);
      ctx.restore();
    }
    ctx.restore();

    if (tSec >= st.resultDurationSec) {
      const fadeOutAlpha = Math.max(0, Math.min(1, (tSec - st.resultDurationSec) / st.fadeOutDur));
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeOutAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    }
  };

  const getGlobalTimeSec = () => {
    const { segments } = getTimelineLayout();
    const seg = segments.find((s) => s.type === phase && (phase !== 'round' || s.round === currentRound));
    if (!seg) return 0;
    return seg.start + (phase === 'round' ? currentRoundTimeSec : phaseTimeSec);
  };

  const emitPreviewFrame = () => {
    if (phase === 'winner') renderWinnerFrame(phaseTimeSec);
    else if (phase === 'result') renderResultFrame(phaseTimeSec);
    else renderRoundFrame();

    const { totalDurationSec, markers } = getTimelineLayout();
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (phase === 'round') {
      const tickKey = `round:${currentRound}:${Math.round(currentRoundTimeSec * 60)}`;
      if (frameCache.size >= MAX_FRAME_CACHE) {
        const firstKey = frameCache.keys().next().value;
        if (firstKey !== undefined) frameCache.delete(firstKey);
      }
      frameCache.set(tickKey, {
        dataUrl,
        phase,
        round: currentRound,
        timeSec: currentRoundTimeSec,
        globalTimeSec: Math.min(totalDurationSec, getGlobalTimeSec()),
        durationSec: totalDurationSec,
      });
    }
    bridge.sendProgress({
      type: 'preview-frame',
      dataUrl,
      phase,
      round: currentRound,
      totalRounds: roundCount,
      rounds: targetRounds,
      hasWinnerScreen,
      hasResultScreen: hasFinalSequence,
      timeSec: Math.min(totalDurationSec, getGlobalTimeSec()),
      durationSec: totalDurationSec,
      markers,
      playing,
    });
  };

  const initialStageChildren = (native.app?.stage?.children || []).map((c) => new Set(c?.children || []));

  const cleanupLeakedStageChildren = () => {
    const stageChildren = native.app?.stage?.children || [];
    for (let i = 0; i < stageChildren.length; i++) {
      const container = stageChildren[i];
      const keep = initialStageChildren[i];
      if (!container?.children || !keep) continue;
      for (let j = container.children.length - 1; j >= 0; j--) {
        const child = container.children[j];
        if (!keep.has(child)) {
          container.removeChild(child);
        }
      }
    }
  };

  const exitReplayView = async () => {
    const replayEl = document.getElementById('replay');
    const resultsEl = document.getElementById('results');
    const multiEl = document.getElementById('multilogview');
    const resultsOpen = resultsEl && !resultsEl.classList.contains('hidden');
    if (replayEl && !replayEl.classList.contains('hidden')) {
      const backBtn = document.querySelector('#exit_replay, #replaytools_exit, #replay_exit, #replay_back, #replay .back, #replaytools .back, [data-action="exit"]');
      if (backBtn) backBtn.click();
      for (const target of [document, document.body, window]) {
        try {
          target?.dispatchEvent?.(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
        } catch {}
      }
      for (let i = 0; i < 180; i++) {
        window.__timeline.step(1000 / 60);
        await Promise.resolve();
        if (replayEl.classList.contains('hidden')) break;
      }
    }
    if (replayEl && !replayEl.classList.contains('hidden')) {
      // Previous game did not exit cleanly; do not force-hide or start another game on top
      return false;
    }
    const startReady = startEl && startEl.offsetParent !== null && !resultsOpen;
    if (startReady) {
      cleanupLeakedStageChildren();
      return true;
    }
    // Re-open import dialog in-place when #replay is already hidden (e.g. from #results or #multilogview)
    try {
      resultsEl?.classList.add('hidden');
      if (!singleplayer && multiEl && !multiEl.classList.contains('hidden')) {
        const cand = document.querySelector(startSelector);
        if (cand && cand.offsetParent !== null) {
          startEl = cand;
          cleanupLeakedStageChildren();
          return true;
        }
      }
      multiEl?.classList.add('hidden');
      const reData = new DataTransfer();
      reData.items.add(new File([replayJson], singleplayer ? 'input.ttr' : 'input.ttrm', { type: 'application/json' }));
      document.getElementById('menus')?.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: reData }));
      for (let w = 0; w < 120; w++) {
        window.__timeline.step(1000 / 60);
        await Promise.resolve();
        const cand = document.querySelector(startSelector);
        if (cand && cand.offsetParent !== null) {
          startEl = cand;
          cleanupLeakedStageChildren();
          return true;
        }
      }
    } catch {}
    const okExit = Boolean(startEl && startEl.offsetParent !== null);
    if (okExit) cleanupLeakedStageChildren();
    return okExit;
  };

  const startRound = async (roundNum) => {
    const exited = await exitReplayView();
    if (!exited) return false;

    phase = 'round';
    phaseTimeSec = 0;
    currentRound = roundNum;
    currentRoundTimeSec = 0;
    started = false;
    roundFinished = false;
    const rIdx = Math.max(0, targetRounds.indexOf(roundNum));
    window.__enableReplayCountdown = isZenith ? false : (Boolean(countdown) || (Boolean(firstRoundCountdown) && rIdx === 0));

    if (!singleplayer) {
      let roundBtn = null;
      for (let w = 0; w < 120; w++) {
        const btns = document.querySelectorAll('#multilog .multilog_result');
        const candidate = btns[roundNum - 1];
        if (candidate && candidate.offsetParent !== null) {
          roundBtn = candidate;
          break;
        }
        window.__timeline.step(1000 / 60);
        await Promise.resolve();
      }
      if (!roundBtn) return false;
      window.__trdrBoardGen = (window.__trdrBoardGen || 0) + 1; // new round: its boards rank above older ones
      roundBtn.click();
    } else {
      startEl.click();
    }

    for (let i = 0; i < 120; i++) {
      window.__timeline.step(1000 / 60);
      await Promise.resolve();
      const replayEl = document.getElementById('replay');
      if (replayEl && !replayEl.classList.contains('hidden')) break;
    }

    if (window.__offlineBgmJobs?.size) {
      await Promise.allSettled([...window.__offlineBgmJobs]);
    }
    if (!roundTexturesReady) {
      await waitForTextures(8000);
      roundTexturesReady = true;
    }
    return true;
  };

  const stepTicks = async (ticks) => {
    const games = singleplayer ? null : native.games;
    const isMulti = !singleplayer && Boolean(dataReplayEl);
    for (let t = 0; t < ticks; t++) {
      window.__timeline.step(1000 / 60);
      currentRoundTimeSec += 1 / 60;

      if (!started) {
        if (
          (!rtEl || !rtEl.classList.contains('hidden')) &&
          ((games && games.length > 0) || (rtEl && !rtEl.classList.contains('disabled')))
        ) {
          started = true;
        }
      } else {
        if ((rtEl && rtEl.classList.contains('hidden')) || (replayElGlobal && replayElGlobal.classList.contains('hidden'))) {
          roundFinished = true;
          actualRoundDurations.set(currentRound, Math.max(0.5, currentRoundTimeSec));
          return false;
        }
        if (isMulti && (t % 15 === 0 || t === ticks - 1)) {
          const roundText = dataReplayEl.children[2]?.textContent;
          const curRound = Number(roundText || dataReplayEl.textContent?.match(/round\s+(\d+)/i)?.[1] || currentRound);
          if (curRound !== currentRound) {
            roundFinished = true;
            actualRoundDurations.set(currentRound, Math.max(0.5, currentRoundTimeSec));
            return false;
          }
        }
      }
      if (t % 300 === 299) {
        await Promise.resolve();
      }
    }
    await Promise.resolve();
    return true;
  };

  const finishRoundToEnd = async (roundNum) => {
    if (phase !== 'round' || currentRound !== roundNum || !roundFinished) {
      if (phase !== 'round' || currentRound !== roundNum) {
        const ok = await startRound(roundNum);
        if (!ok) return false;
      }
      const maxTicks = Math.ceil(((actualRoundDurations.get(roundNum) || 60) + 15) * 60);
      await stepTicks(maxTicks);
    }
    return true;
  };

  let playLoopGen = 0;

  const stopPlaybackLoop = () => {
    playing = false;
    playLoopGen++;
  };

  const startPlayLoop = async (gen) => {
    if (!playing || destroyed || gen !== playLoopGen) return;
    playLoopRunning = true;
    try {
      while (playing && !destroyed && gen === playLoopGen) {
        const t0 = window.__timeline.wallNow();
        if (!busy) {
          busy = true;
          try {
            if (!playing || destroyed || gen !== playLoopGen) break;
            if (phase === 'round') {
              const ok = await stepTicks(2);
              if (!playing || destroyed || gen !== playLoopGen) break;
              if (!ok || roundFinished) {
                const idx = targetRounds.indexOf(currentRound);
                if (idx >= 0 && idx + 1 < targetRounds.length) {
                  await startRound(targetRounds[idx + 1]);
                } else if (hasWinnerScreen) {
                  phase = 'winner';
                  phaseTimeSec = 0;
                } else if (hasFinalSequence) {
                  await ensureResultCaptured();
                  phase = 'result';
                  phaseTimeSec = 0;
                } else {
                  playing = false;
                }
              }
              if (gen === playLoopGen) emitPreviewFrame();
            } else if (phase === 'winner') {
              window.__timeline.step(1000 / 30);
              phaseTimeSec += 1 / 30;
              if (phaseTimeSec >= winnerDurationSec) {
                await ensureResultCaptured();
                phase = 'result';
                phaseTimeSec = 0;
              }
              if (gen === playLoopGen) emitPreviewFrame();
            } else if (phase === 'result') {
              window.__timeline.step(1000 / 30);
              phaseTimeSec += 1 / 30;
              if (phaseTimeSec >= resultTotalDurSec) {
                phaseTimeSec = resultTotalDurSec;
                playing = false;
              }
              if (gen === playLoopGen) emitPreviewFrame();
            }
          } finally {
            busy = false;
          }
        }
        const elapsed = window.__timeline.wallNow() - t0;
        const waitMs = Math.max(1, Math.round(1000 / 30 - elapsed));
        if (playing && !destroyed && gen === playLoopGen) {
          if (typeof window.__timeline.sleep === 'function') {
            await window.__timeline.sleep(waitMs);
          } else {
            await window.__timeline.yield();
          }
        }
      }
    } finally {
      if (gen === playLoopGen) playLoopRunning = false;
    }
  };

  window.__previewControl = {
    async play() {
      if (destroyed) return;
      if (phase === 'result' && phaseTimeSec >= resultTotalDurSec - 0.05) {
        await this.seekGlobal(0);
      }
      if (!playing) {
        playing = true;
        const gen = ++playLoopGen;
        emitPreviewFrame();
        startPlayLoop(gen);
      }
    },
    pause() {
      stopPlaybackLoop();
      emitPreviewFrame();
    },
    async step(frames = 1) {
      stopPlaybackLoop();
      const delta = Number(frames) || 1;
      const g = Math.max(0, getGlobalTimeSec() + delta / 60);
      await this.seekGlobal(g);
    },
    async seekGlobal(globalSec) {
      const { segments, totalDurationSec } = getTimelineLayout();
      const clamped = Math.max(0, Math.min(totalDurationSec, Number(globalSec) || 0));
      let seg = segments[segments.length - 1];
      for (const s of segments) {
        if (clamped <= s.end + 1e-6) {
          seg = s;
          break;
        }
      }
      const localSec = Math.max(0, clamped - seg.start);
      return this.seek(seg.type === 'round' ? seg.round : seg.type, localSec);
    },
    async seek(target, timeSec = 0) {
      const wasPlaying = playing;
      stopPlaybackLoop();
      while (busy) await window.__timeline.yield();
      busy = true;
      try {
        if (target === 'winner' && hasWinnerScreen) {
          const ok = await finishRoundToEnd(roundCount);
          if (!ok) return { needsReload: true, round: roundCount, timeSec: 0 };
          phase = 'winner';
          phaseTimeSec = Math.max(0, Math.min(winnerDurationSec, Number(timeSec) || 0));
          emitPreviewFrame();
        } else if (target === 'result' && hasFinalSequence) {
          const ok = await finishRoundToEnd(roundCount);
          if (!ok) return { needsReload: true, round: roundCount, timeSec: 0 };
          await ensureResultCaptured();
          phase = 'result';
          phaseTimeSec = Math.max(0, Math.min(resultTotalDurSec, Number(timeSec) || 0));
          emitPreviewFrame();
        } else {
          const targetRound = targetRounds.includes(Number(target)) ? Number(target) : targetRounds[0];
          const targetTime = Math.max(0, Number(timeSec) || 0);
          const cacheKey = `round:${targetRound}:${Math.round(targetTime * 60)}`;
          const cached = frameCache.get(cacheKey);
          if (cached) {
            const { totalDurationSec, markers } = getTimelineLayout();
            bridge.sendProgress({
              type: 'preview-frame',
              dataUrl: cached.dataUrl,
              phase: 'round',
              round: targetRound,
              totalRounds: roundCount,
              rounds: targetRounds,
              hasWinnerScreen,
              hasResultScreen: hasFinalSequence,
              timeSec: Math.min(totalDurationSec, cached.globalTimeSec),
              durationSec: totalDurationSec,
              playing: false,
            });
            return { ok: true };
          }
          if (phase === 'round' && targetRound === currentRound && roundFinished && targetTime >= currentRoundTimeSec) {
            const idx = targetRounds.indexOf(currentRound);
            if (idx >= 0 && idx + 1 < targetRounds.length) {
              return this.seek(targetRounds[idx + 1], 0);
            }
            if (hasWinnerScreen) return this.seek('winner', 0);
            if (hasFinalSequence) return this.seek('result', 0);
          }
          if (phase !== 'round' || targetRound !== currentRound || targetTime < currentRoundTimeSec || roundFinished) {
            const restarted = await startRound(targetRound);
            if (!restarted) {
              return { needsReload: true, round: targetRound, timeSec: targetTime };
            }
          }
          const remainingTicks = Math.max(0, Math.round((targetTime - currentRoundTimeSec) * 60));
          if (remainingTicks > 0) {
            await stepTicks(remainingTicks);
          }
          emitPreviewFrame();
        }
        if (wasPlaying) {
          playing = true;
          startPlayLoop();
        }
        return { ok: true };
      } finally {
        busy = false;
      }
    },
    updateOptions(opts = {}) {
      if (typeof opts.bgOpacity === 'number' && Number.isFinite(opts.bgOpacity)) {
        bgOpacity = opts.bgOpacity;
      }
      if (typeof opts.showScoreboard === 'boolean') {
        showScoreboard = opts.showScoreboard;
      }
      if (typeof opts.showHeader === 'boolean') {
        showHeader = opts.showHeader;
      }
      frameCache.clear();
      emitPreviewFrame();
    },
    stop() {
      destroyed = true;
      stopPlaybackLoop();
      if (resolvePreviewDone) resolvePreviewDone();
    },
  };

  // Start initial round & seek if requested
  const ok = await startRound(targetRounds.includes(initialRound) ? initialRound : targetRounds[0]);
  if (!ok) throw new Error('Failed to start replay preview.');
  if (initialTimeSec > 0) {
    const okStep = await stepTicks(Math.round(initialTimeSec * 60));
    if (!okStep || roundFinished) {
      if (hasWinnerScreen) {
        phase = 'winner';
        phaseTimeSec = 0;
      } else if (hasFinalSequence) {
        await ensureResultCaptured();
        phase = 'result';
        phaseTimeSec = 0;
      }
    }
  }
  await waitForTextures(4000);
  const initLayout = getTimelineLayout();
  bridge.sendProgress({
    type: 'preview-ready',
    rounds: targetRounds,
    totalRounds: roundCount,
    hasWinnerScreen,
    hasResultScreen: hasFinalSequence,
    roundDurations: targetRounds.map((r) => actualRoundDurations.get(r)),
    round: currentRound,
    phase,
    timeSec: getGlobalTimeSec(),
    durationSec: initLayout.totalDurationSec,
    markers: initLayout.markers,
  });
  emitPreviewFrame();

  await new Promise((resolve) => {
    resolvePreviewDone = resolve;
    if (destroyed) resolve();
  });
};
true;
