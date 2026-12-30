// Runs inside the hidden TETR.IO Electron window to export a replay cleanly
// with TETR.IO's replay tool UI completely removed.
window.__runReplayExport = async function ({
  replayJson,
  singleplayer,
  isZenith = false,
  width,
  height,
  fps,
  maxSeconds,
  roundDurations = [], // seconds of play per round (from the replay), for the progress bar / ETA
  selectedRounds,
  showHeader = false,
  showScoreboard = true,
  showWinnerScreen = true,
  showFinishGame = true,
  showResultScreen = true,
  scoreboard = null,
  players = [],
  roundCount = 1,
  bgOpacity = 100,
  bgmVolume = 1,
  sfxVolume = 1,
  countdown = false,
  firstRoundCountdown = true,
  showProfile = true,
  showNowPlaying = false,
  encoder = 'auto',
  crf = 18,
  roundScreen = false, // TETR.IO's big score screen between rounds
  hudLayout = null, // { board, scoreboard, profile } custom HUD offsets & scale
  clip = null, // { startSec, durSec }: only encode this part of the round (Engine preview)
}) {
  // solo replays (40L, Blitz...): the Countdown toggle alone decides: on = 3-2-1 before GO!, off = GO! only
  window.__disableReplayCountdown = Boolean(isZenith) || (Boolean(singleplayer) && !countdown);
  // Round Score Screen: the replay waits until the score screen is over (1.5 s + about 5 s after the KO) before
  // the next round, so the KO / winner-board animation plays out underneath it like in a live match
  window.__trdrNextRoundDelay = roundScreen && !clip ? 6433 : 0;
  // sounds left out of the render (by name); 'boardappear' after a Round Score Screen
  window.__trdrMuteSfx = new Set();
  window.__trdrMuteWindow = null;
  window.__trdrPrecountdown = 0; // ms between the boards appearing and "3" (0 = Trdr's usual 400 ms)
  window.__enableReplayCountdown = isZenith ? false : Boolean(countdown);
  const bridge = window[Symbol.for('trdr.ipc.bridge')];
  // Engine preview: the page stays loaded between clips, so later clips skip the setup
  const reuse = Boolean(clip?.persistent && window.__clipCtx);
  window.__trdrAutoNextInto = null;

  // 1. Wait for TETR.IO engine (__native), preload, & entry screen
  let offlineEntered = false;
  for (let i = 0; i < (reuse ? 0 : 120); i++) {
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
    await new Promise((r) => setTimeout(r, 250));
  }

  const native = window.__native;
  if (!native) throw new Error('TETR.IO engine (__native) did not initialize.');

  // 2. Import replay via drag-and-drop onto #menus
  const startSelector = singleplayer ? '#watchreplay_results' : '#multilog .multilog_result';
  let startEl = null;
  if (reuse) {
    startEl = await window.__clipCtx.backToStart();
  } else {
    bridge.sendProgress({ stage: 'Loading replay into TETR.IO engine...', progress: 0.05 });
    const data = new DataTransfer();
    data.items.add(
      new File([replayJson], singleplayer ? 'input.ttr' : 'input.ttrm', { type: 'application/json' })
    );
    document.getElementById('menus').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));

    for (let i = 0; i < 60; i++) {
      startEl = document.querySelector(startSelector);
      if (startEl && startEl.offsetParent !== null) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  if (!startEl || startEl.offsetParent === null) throw new Error('TETR.IO did not open replay import dialog.');

  // Ensure TETR.IO's stage layout & PixiJS WebGL buffer match the exact requested resolution
  if (!reuse) {
    // Lock viewport dimensions & DPR to requested render resolution so OS screen size / DPI never clamps PixiJS quality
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
    await new Promise((r) => setTimeout(r, 150));
    try {
      if (native.app?.renderer && (native.app.view?.width !== width || native.app.view?.height !== height)) {
        native.app.renderer.resize(width, height);
      }
      if (native.foreground?.renderer && (native.foreground.view?.width !== width || native.foreground.view?.height !== height)) {
        native.foreground.renderer.resize(width, height);
      }
    } catch { }
  }

  // Capture TETR.IO's native .tetra_modal profile cards BEFORE freezing timers
  const loadedProfiles = [];
  const targetPlayers = (Array.isArray(players) ? players : []).slice(0, singleplayer ? 1 : 2);
  if (showProfile && typeof native.openProfile === 'function' && targetPlayers.length > 0) {
    bridge.sendProgress({ stage: 'Fetching player profiles...', progress: 0.025 });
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

          let modalEl = null;
          for (let i = 0; i < 60; i++) {
            const candidate = document.querySelector('.oob_modal.tetra_modal');
            if (candidate && !candidate.classList.contains('busy')) {
              modalEl = candidate;
              break;
            }
            await new Promise((r) => setTimeout(r, 100));
          }
          if (modalEl) {
            await new Promise((r) => setTimeout(r, 250));
            const headHtml = [...document.querySelectorAll('head link[rel="stylesheet"], head style')]
              .map((el) => el.outerHTML)
              .join('');
            const bodyDataAttrs = [...document.body.attributes]
              .filter((a) => a.name.startsWith('data-'))
              .map((a) => `${a.name}="${a.value.replace(/"/g, '&quot;')}"`)
              .join(' ');
            const captured = await bridge.capturePage({
              isProfileModal: true,
              headHtml,
              htmlClass: document.documentElement.className,
              htmlStyle: document.documentElement.getAttribute('style') || '',
              bodyClass: document.body.className,
              bodyStyle: document.body.getAttribute('style') || '',
              bodyDataAttrs,
              resultsHtml: modalEl.outerHTML,
            });
            const closeBtn = modalEl.querySelector('.tetra_modal_close');
            if (closeBtn) closeBtn.click();
            else modalEl.remove();
            await new Promise((r) => setTimeout(r, 80));

            if (captured?.dataUrl) {
              const cardImg = await new Promise((resolve) => {
                const im = new Image();
                im.onload = () => resolve(im);
                im.onerror = () => resolve(null);
                im.src = captured.dataUrl;
              });
              loadedProfiles.push(cardImg ? { username: pName, cardImg } : null);
            } else {
              loadedProfiles.push(null);
            }
          } else {
            const stuck = document.querySelector('.oob_modal.tetra_modal');
            if (stuck) {
              const closeBtn = stuck.querySelector('.tetra_modal_close');
              if (closeBtn) closeBtn.click();
              else stuck.remove();
            }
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

  // 3. Freeze virtual clock right before starting replay playback
  try {
    native.audio?.BgmKill?.();
  } catch { }
  window.__timeline.freeze();
  if (!reuse) window.__timeline.restartOrigin();
  window.__offlineSfx.length = 0;

  if (clip?.persistent && !window.__clipCtx) {
    // Remember the start screen so later clips can go back to it and restart a round
    const initialStageChildren = (native.app?.stage?.children || []).map((c) => new Set(c?.children || []));
    const cleanupLeakedStageChildren = () => {
      const stageChildren = native.app?.stage?.children || [];
      for (let k = 0; k < stageChildren.length; k++) {
        const container = stageChildren[k];
        const keep = initialStageChildren[k];
        if (!container?.children || !keep) continue;
        for (let j = container.children.length - 1; j >= 0; j--) {
          if (!keep.has(container.children[j])) container.removeChild(container.children[j]);
        }
      }
    };
    const findStart = () => {
      const cand = document.querySelector(startSelector);
      return cand && cand.offsetParent !== null ? cand : null;
    };
    window.__clipCtx = {
      async backToStart() {
        const replayEl = document.getElementById('replay');
        if (replayEl && !replayEl.classList.contains('hidden')) {
          const backBtn = document.querySelector('#exit_replay, #replaytools_exit, #replay_exit, #replay_back, #replay .back, #replaytools .back, [data-action="exit"]');
          if (backBtn) backBtn.click();
          for (const target of [document, document.body, window]) {
            try {
              target?.dispatchEvent?.(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
            } catch { }
          }
          for (let k = 0; k < 180; k++) {
            window.__timeline.step(1000 / 60);
            await Promise.resolve();
            if (replayEl.classList.contains('hidden')) break;
          }
        }
        if (replayEl && !replayEl.classList.contains('hidden')) return null;
        document.getElementById('results')?.classList.add('hidden');
        let found = findStart();
        if (!found) {
          // re-import the replay to get its start screen back
          document.getElementById('multilogview')?.classList.add('hidden');
          const reData = new DataTransfer();
          reData.items.add(new File([replayJson], singleplayer ? 'input.ttr' : 'input.ttrm', { type: 'application/json' }));
          document.getElementById('menus')?.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: reData }));
          for (let k = 0; k < 120 && !found; k++) {
            window.__timeline.step(1000 / 60);
            await Promise.resolve();
            found = findStart();
          }
        }
        if (found) cleanupLeakedStageChildren();
        return found;
      },
    };
  }

  // Engine preview: apply the current settings to the running game
  if (clip?.video && native.settings?.video) {
    try {
      Object.assign(native.settings.video, clip.video);
    } catch { }
    // some settings (background, bloom, chromatic aberration) only take effect when TETR.IO re-applies them
    try {
      window.__trdrApplySettings?.();
    } catch { }
    try {
      window.__trdrRebuildFilters?.();
    } catch { }
    // Board Size (TETR.IO zoom) is applied by the layout pass that runs on resize
    if (reuse) {
      try {
        window.dispatchEvent(new Event('resize'));
      } catch { }
    }
  }
  // Match Name (Versus replays): replaces VERSUS in the match title (scorebar, Round Score Screen, winner screen)
  // TETR.IO's font draws consecutive dots as one low bar: turn … into ... and put thin spaces (U+2009) before and between the dots of a run (single dots untouched)
  const matchName = String(native.settings?.video?.matchname || '').trim().slice(0, 32).toUpperCase()
    .replace(/\u2026/g, '...').replace(/([^\s.])(?=\.\.)/g, '$1\u2009').replace(/\.(?=\.)/g, '.\u2009');
  if (matchName && scoreboard && !singleplayer && /^VERSUS\b/.test(String(scoreboard.title || ''))) {
    scoreboard.title = String(scoreboard.title).replace(/^VERSUS/, matchName);
  }
  // Big B2B Counter (Season 1 replays): read by the patched B2B counter when a board is created
  try { window.__trdrBigB2B = native.settings?.video?.bigb2b === true; } catch { }
  try { window.__trdrOldAttackStyle = native.settings?.video?.oldattack === true; } catch { }
  // Pro Mode (40L / Blitz): TETR.IO reads it from its own 40L / Blitz game options when it opens a replay
  try {
    const pro = native.settings?.video?.pro === true;
    window.__trdrPro = pro;
    if (native.settings) {
      native.settings.gameoptions = native.settings.gameoptions || {};
      native.settings.gameoptions.pro_40l = pro;
      native.settings.gameoptions.pro_blitz = pro;
    }
  } catch { }

  // Background Music (Customize > Audio): default (TETR.IO's replay music), calm / battle (one of
  // TETR.IO's own songs, played by TETR.IO with its loop points and loudness) or custom (a file, mixed in
  // at the end). Quick Play (Zenith) supports default tower music or custom (playlist / per-floor).
  const bgmMode = (() => {
    const m = String(native.settings?.video?.bgmmode || '').toLowerCase();
    if (isZenith) return m === 'custom' ? 'custom' : 'default';
    if (['default', 'calm', 'battle', 'blitz', 'custom'].includes(m)) return m;
    return String(native.settings?.video?.custombgm || '').trim() ? 'custom' : 'default'; // older settings
  })();
  // blitz: TETR.IO's Blitz music (hyper velocity, 2 minutes, doesn't loop)
  const bgmTrack = bgmMode === 'blitz' ? 'hyper-velocity' : bgmMode === 'calm' || bgmMode === 'battle' ? String(native.settings?.video?.bgmtrack || '').trim() : '';
  window.__trdrBgmAfterGame = false; // set at the last KO: from then on the winner / result music plays as usual
  if (bgmTrack && native.audio && !native.audio.__trdrBgmWrapped) {
    native.audio.__trdrBgmWrapped = true;
    for (const fn of ['BgmPlaySmoothly', 'BgmPlaySmoothlyWithRandom']) {
      const orig = native.audio[fn];
      if (typeof orig !== 'function') continue;
      native.audio[fn] = function (track, ...rest) {
        const t = window.__trdrBgmTrack && !window.__trdrBgmAfterGame && track ? window.__trdrBgmTrack : track;
        return orig.call(this, t, ...rest);
      };
    }
  }
  window.__trdrBgmTrack = bgmTrack || null;
  window.__trdrLoopTrack = bgmMode === 'blitz' ? 'hyper-velocity' : null; // plays again from the start after 2 minutes

  // Stereo Width lives in TETR.IO's volume settings; it arrives with the video settings
  try {
    const st = Number(native.settings?.video?.stereo);
    if (Number.isFinite(st) && native.settings?.volume) native.settings.volume.stereo = Math.max(0, Math.min(1, st));
  } catch { }

  // Determine target rounds to render
  const targetRounds =
    Array.isArray(selectedRounds) && selectedRounds.length > 0
      ? selectedRounds
      : Array.from({ length: Math.max(1, roundCount) }, (_, idx) => idx + 1);

  let pixiDetached = false;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false });

  let videoEncoder = null;
  let webCodecsError = null;
  let pendingChunkSend = Promise.resolve();
  let pendingRawFrames = [];

  const initWebCodecs = async () => {
    const reqEnc = String(encoder || 'auto').toLowerCase();
    if (reqEnc !== 'auto' && reqEnc !== 'webcodecs') return false; // explicit FFmpeg encoder chosen: skip WebCodecs
    if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return false;

    const pixelScale = (width * height) / (1920 * 1080);
    const fpsScale = fps / 60;
    const crfFactor = Math.pow(2, (18 - Number(crf || 18)) / 6);
    const targetBitrate = Math.round(Math.max(5_000_000, Math.min(30_000_000, 15_000_000 * pixelScale * fpsScale * crfFactor)));
    const codecs = ['avc1.640033', 'avc1.640034', 'avc1.64002A', 'avc1.640028', 'avc1.4D402A', 'avc1.42E028'];

    // Hardware first, then Chromium's built-in software H.264 (no per-frame copies to FFmpeg)
    for (const hwPref of ['prefer-hardware', 'no-preference'])
      for (const codec of codecs) {
        const cfg = {
          codec,
          width,
          height,
          bitrate: targetBitrate,
          framerate: fps,
          hardwareAcceleration: hwPref,
          latencyMode: 'realtime',
          bitrateMode: 'variable',
          avc: { format: 'annexb' },
        };
        try {
          const sup = await VideoEncoder.isConfigSupported(cfg);
          if (!sup?.supported) continue;
          const enc = new VideoEncoder({
            output: () => { },
            error: (err) => {
              webCodecsError = err || new Error('WebCodecs VideoEncoder error');
            },
          });
          enc.configure(sup.config || cfg);
          // Smoke-test 1 blank frame so drivers that fail lazily on first encode fall back cleanly
          const testVf = new VideoFrame(canvas, { timestamp: 0, duration: Math.round(1_000_000 / fps) });
          try {
            enc.encode(testVf, { keyFrame: true });
          } finally {
            testVf.close();
          }
          await enc.flush();
          if (webCodecsError || enc.state !== 'configured') {
            try { enc.close(); } catch { }
            webCodecsError = null;
            continue;
          }
          enc.close();

          // Re-create clean encoder for real stream (no dummy frame in output)
          pendingChunkSend = Promise.resolve();
          const realEnc = new VideoEncoder({
            output: (chunk) => {
              const buf = new Uint8Array(chunk.byteLength);
              chunk.copyTo(buf);
              pendingChunkSend = pendingChunkSend.then(() => bridge.sendVideoChunk(buf));
            },
            error: (err) => {
              webCodecsError = err || new Error('WebCodecs VideoEncoder error');
            },
          });
          realEnc.configure(sup.config || cfg);
          videoEncoder = realEnc;
          return true;
        } catch {
          webCodecsError = null;
        }
      }
    return false;
  };

  // Reset any previous frozen layout snapshot context before starting a new export/clip/snapshot
  window.__layoutSnapCtx = null;
  let activeHudLayout = hudLayout;
  let activeShowScoreboard = showScoreboard;
  let activeShowNowPlaying = showNowPlaying;
  let activeShowProfile = showProfile;

  const usingWebCodecs = clip?.snapshot ? false : await initWebCodecs();
  if (!clip?.snapshot) bridge.notifyEncoderMode?.(usingWebCodecs ? 'webcodecs' : 'ffmpeg-pipe');

  const boardShiftX = !singleplayer ? -Math.round(width * 0.0018) : 0;
  const boardShiftY = !singleplayer ? Math.round(height * 0.0435) : 0;
  // Right board on top, so its action text isn't hidden under the left board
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
    // Rank only within the same round; newer rounds stay on top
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
  const COUNTER_SLOT_TO_KEY = {
    pieces: 'pps',
    pieces_duo: 'pps',
    stopwatch: 'time',
    timer: 'time',
    attack: 'attack',
    attack_duo: 'attack',
    vs: 'vs',
    lines: 'lines',
    score: 'score',
    spp: 'score',
    finesse: 'finesse',
    finesse_l: 'finesse',
    level: 'level',
    keys: 'inputs',
    garbage: 'other',
    kills: 'other',
    kills_duo: 'other',
    allclears: 'other',
    hold: 'other',
    placement: 'other',
  };

  const getLiveBoards = () => {
    const reg = window.__trdrBoards;
    if (!reg || !reg.size) return [];
    const live = [];
    for (const b of reg) {
      if (!b || !b.H || !b.H.holder || b.H.holder.destroyed || b.S?.destroyed) {
        reg.delete(b);
        continue;
      }
      if (b.H.board && b.H.board !== b) {
        reg.delete(b);
        continue;
      }
      if (b.IsFullMode && !b.IsFullMode()) continue;
      if (!b.H.holder.parent || !b.H.holder.visible || b.H.holder.worldVisible === false) continue;
      live.push(b);
    }
    return live;
  };

  const getBoardUnitScale = (b) => {
    for (let s = 1; s <= 5; s++) {
      const c = b.elements?.get?.(`counter${s}`);
      if (c?.text_title && c?.text_value) {
        const ty = c.text_title.__trdrBaseY ?? c.text_title.y;
        const vy = c.text_value.__trdrBaseY ?? c.text_value.y;
        const diff = Math.abs(vy - ty);
        if (diff > 5) return Math.max(0.5, Math.min(4, diff / 23));
      }
    }
    return height > 1080 ? 2 : 1;
  };

  const getElCfg = (els, key) => {
    const raw = els && typeof els === 'object' ? els[key] : null;
    if (!raw || typeof raw !== 'object') return null;
    const visible = raw.visible !== false;
    const dx = Number(raw.dx) || 0;
    const dy = Number(raw.dy) || 0;
    const scale = Math.max(0.4, Math.min(2.0, Number(raw.scale) || 1));
    const opRaw = Number(raw.opacity);
    const opacity = Number.isFinite(opRaw) ? Math.max(0, Math.min(1, opRaw)) : 1;
    const isDefault = visible && dx === 0 && dy === 0 && Math.abs(scale - 1) < 1e-4 && Math.abs(opacity - 1) < 1e-4;
    return { visible, dx, dy, scale, opacity, isDefault };
  };

  const applyStaticNodes = (nodes, anchorNode, cfg, unitScale) => {
    const valid = nodes.filter((n) => n && !n.destroyed);
    if (!valid.length) return;
    const touched = valid.some((n) => n.__trdrElTouched);
    if (!cfg || cfg.isDefault) {
      if (!touched) return;
      for (const n of valid) {
        if (!n.__trdrElTouched) continue;
        n.x = n.__trdrBaseX;
        n.y = n.__trdrBaseY;
        n.scale?.set?.(n.__trdrBaseSX, n.__trdrBaseSY);
        n.visible = n.__trdrBaseVisible;
        n.alpha = n.__trdrBaseAlpha;
        n.__trdrElTouched = false;
      }
      return;
    }
    for (const n of valid) {
      if (!n.__trdrElTouched) {
        n.__trdrBaseX = n.x;
        n.__trdrBaseY = n.y;
        n.__trdrBaseSX = n.scale ? n.scale.x : 1;
        n.__trdrBaseSY = n.scale ? n.scale.y : 1;
        n.__trdrBaseVisible = n.visible !== false;
        n.__trdrBaseAlpha = typeof n.alpha === 'number' ? n.alpha : 1;
        n.__trdrElTouched = true;
      }
    }
    const anc = anchorNode && !anchorNode.destroyed && anchorNode.__trdrElTouched ? anchorNode : valid[0];
    const ax = anc.__trdrBaseX;
    const ay = anc.__trdrBaseY;
    const ox = cfg.dx * unitScale;
    const oy = cfg.dy * unitScale;
    const sc = cfg.scale;
    for (const n of valid) {
      n.x = ax + ox + (n.__trdrBaseX - ax) * sc;
      n.y = ay + oy + (n.__trdrBaseY - ay) * sc;
      n.scale?.set?.(n.__trdrBaseSX * sc, n.__trdrBaseSY * sc);
      n.visible = cfg.visible ? n.__trdrBaseVisible : false;
      n.alpha = cfg.visible ? n.__trdrBaseAlpha * cfg.opacity : 0;
    }
  };

  const applyAnimatedNode = (n, cfg, unitScale) => {
    if (!n || n.destroyed) return;
    const prevDx = n.__trdrDynDx || 0;
    const prevDy = n.__trdrDynDy || 0;
    const prevSc = n.__trdrDynSc || 1;
    const prevOp = n.__trdrDynOp ?? 1;
    const hasPrev = prevDx !== 0 || prevDy !== 0 || prevSc !== 1 || prevOp !== 1 || n.__trdrDynHidden;
    if (!cfg || cfg.isDefault) {
      if (!hasPrev) return;
      n.x -= prevDx;
      n.y -= prevDy;
      if (n.scale && prevSc !== 1 && prevSc > 1e-4) {
        n.scale.set(n.scale.x / prevSc, n.scale.y / prevSc);
      }
      if (n.__trdrDynHidden) {
        n.visible = true;
        n.__trdrDynHidden = false;
      }
      if (prevOp !== 1 && prevOp > 1e-4) {
        n.alpha = Math.min(1, n.alpha / prevOp);
      }
      n.__trdrDynDx = 0;
      n.__trdrDynDy = 0;
      n.__trdrDynSc = 1;
      n.__trdrDynOp = 1;
      return;
    }
    const nextDx = cfg.dx * unitScale;
    const nextDy = cfg.dy * unitScale;
    const nextSc = cfg.scale;
    const nextOp = cfg.visible ? cfg.opacity : 0;
    n.x = n.x - prevDx + nextDx;
    n.y = n.y - prevDy + nextDy;
    if (n.scale && prevSc > 1e-4 && nextSc !== prevSc) {
      const ratio = nextSc / prevSc;
      n.scale.set(n.scale.x * ratio, n.scale.y * ratio);
    }
    if (!cfg.visible) {
      if (n.visible) n.__trdrDynHidden = true;
      n.visible = false;
    } else if (n.__trdrDynHidden) {
      n.visible = true;
      n.__trdrDynHidden = false;
    }
    if (nextOp !== prevOp) {
      const baseAlpha = prevOp > 1e-4 ? Math.min(1, n.alpha / prevOp) : 1;
      n.alpha = baseAlpha * nextOp;
    }
    n.__trdrDynDx = nextDx;
    n.__trdrDynDy = nextDy;
    n.__trdrDynSc = nextSc;
    n.__trdrDynOp = nextOp;
  };

  const applyBoardElementsLayout = (hud) => {
    const elsShared = hud?.elements;
    const elsP1 = hud?.elementsP1;
    const elsP2 = hud?.elementsP2;
    const rawBoards = getLiveBoards();
    if (!rawBoards.length) return;
    // Sort left-to-right so index 0 is always P1 (left) and index 1 is always P2 (right)
    const boards = [...rawBoards].sort((a, b) => {
      const ax = (a.H?.holder?.x ?? 0) - (a.H?.holder?.__trdrBoardPrevDx || 0);
      const bx = (b.H?.holder?.x ?? 0) - (b.H?.holder?.__trdrBoardPrevDx || 0);
      return ax - bx;
    });

    const resolveCfg = (bIdx, key, fallbackKey = null) => {
      const perBoard = bIdx === 0 ? elsP1 : elsP2;
      const pick = (k) => {
        if (!k) return null;
        if (perBoard && Object.prototype.hasOwnProperty.call(perBoard, k)) return getElCfg(perBoard, k);
        if (elsShared && Object.prototype.hasOwnProperty.call(elsShared, k)) return getElCfg(elsShared, k);
        return null;
      };
      return pick(key) || (fallbackKey ? pick(fallbackKey) : null);
    };

    const hScale = height / 1080;
    const b1Dx = (Number(hud?.board?.dx) || 0) * hScale;
    const b1Dy = (Number(hud?.board?.dy) || 0) * hScale;
    const b1Sc = Math.max(0.5, Math.min(1.5, Number(hud?.board?.scale) || 1));
    const hasB2 = !singleplayer && hud?.board2 && typeof hud.board2 === 'object';
    const b2Dx = hasB2 ? (Number(hud.board2.dx) || 0) * hScale : b1Dx;
    const b2Dy = hasB2 ? (Number(hud.board2.dy) || 0) * hScale : b1Dy;
    const b2Sc = hasB2 ? Math.max(0.5, Math.min(1.5, Number(hud.board2.scale) || 1)) : b1Sc;
    // Base stage shift uses P1 (shared) offset; any P2 delta or per-board scale is applied on holder directly
    const baseStageDx = b1Dx;
    const baseStageDy = b1Dy;

    boards.forEach((b, bIdx) => {
      // 0. Per-board independent offset & scale on holder (delta-safe with TETR.IO bounce/shake)
      const holder = b.H?.holder;
      if (holder && !holder.destroyed) {
        const parentScale = Math.abs(holder.parent?.worldTransform?.a || 1) || 1;
        const targetDx = ((bIdx === 1 ? b2Dx : b1Dx) - baseStageDx) / parentScale;
        const targetDy = ((bIdx === 1 ? b2Dy : b1Dy) - baseStageDy) / parentScale;
        const targetSc = bIdx === 1 ? b2Sc : b1Sc;
        const prevDx = holder.__trdrBoardPrevDx || 0;
        const prevDy = holder.__trdrBoardPrevDy || 0;
        const prevSc = holder.__trdrBoardPrevSc || 1;
        if (targetDx !== 0 || targetDy !== 0 || targetSc !== 1 || prevDx !== 0 || prevDy !== 0 || prevSc !== 1) {
          holder.x = holder.x - prevDx + targetDx;
          holder.y = holder.y - prevDy + targetDy;
          if (holder.scale && prevSc > 1e-4 && targetSc !== prevSc) {
            const ratio = targetSc / prevSc;
            holder.scale.set(holder.scale.x * ratio, holder.scale.y * ratio);
          }
          holder.__trdrBoardPrevDx = targetDx;
          holder.__trdrBoardPrevDy = targetDy;
          holder.__trdrBoardPrevSc = targetSc;
        }
      }

      const u = getBoardUnitScale(b);
      const opts = b.S?.setoptions || {};
      // 1. Counters (counter1..5 mapped semantically via slot_counter1..5)
      for (let slot = 1; slot <= 5; slot++) {
        const el = b.elements?.get?.(`counter${slot}`);
        if (!el) continue;
        const slotType = String(opts[`slot_counter${slot}`] || '');
        const key = COUNTER_SLOT_TO_KEY[slotType] || `counter${slot}`;
        const cfg = resolveCfg(bIdx, key);
        applyStaticNodes([el.text_title, el.text_value, el.text_subtitle], el.text_title, cfg, u);
      }
      // 2. Hold box (+ held piece inside nsp)
      const holdEl = b.elements?.get?.('hold');
      if (holdEl) {
        applyStaticNodes([holdEl.nspbg, holdEl.nsp], holdEl.nsp, resolveCfg(bIdx, 'hold'), u);
      }
      // 3. Next queue (+ preview pieces inside nsp)
      const nextEl = b.elements?.get?.('next');
      if (nextEl) {
        applyStaticNodes([nextEl.nspbg, nextEl.nsp], nextEl.nsp, resolveCfg(bIdx, 'next'), u);
      }
      // 4. Username nameplate under board
      const userEl = b.elements?.get?.('username');
      if (userEl) {
        applyStaticNodes([userEl.bg, userEl.fg, userEl.text], userEl.bg, resolveCfg(bIdx, 'username'), u);
      }
      // 5. Replay ribbon tag
      const repEl = b.elements?.get?.('replaytag');
      if (repEl?.spr) {
        applyStaticNodes([repEl.spr], repEl.spr, resolveCfg(bIdx, 'replayTag'), u);
      }
      // 6. Garbage Bar (bar1) & Progress Bar (bar2) separately (with legacy 'bars' fallback)
      const bar1 = b.elements?.get?.('bar1');
      if (bar1?.nsp) applyStaticNodes([bar1.nsp], bar1.nsp, resolveCfg(bIdx, 'garbageBar', 'bars'), u);
      const bar2 = b.elements?.get?.('bar2');
      if (bar2?.nsp) applyStaticNodes([bar2.nsp], bar2.nsp, resolveCfg(bIdx, 'progressBar', 'bars'), u);
      // 7. B2B badge (animated dynamically)
      const b2bCfg = resolveCfg(bIdx, 'b2b');
      const b2bEl = b.elements?.get?.('b2b');
      if (b2bEl) {
        applyAnimatedNode(b2bEl.text, b2bCfg, u);
        applyAnimatedNode(b2bEl.spr, b2bCfg, u);
      }
      // 8. Individual Action Text callouts: tspin, clear, combo, also (with legacy 'actionText' fallback)
      for (const fxName of ['tspin', 'clear', 'combo', 'also']) {
        const fx = b.effects?.get?.(fxName);
        if (fx?.text) applyAnimatedNode(fx.text, resolveCfg(bIdx, fxName, 'actionText'), u);
      }
    });
  };

  const collectLayoutElementBounds = () => {
    const boards = getLiveBoards();
    const activeSet = new Set();
    const bounds = {};
    const inspectorBoxes = [];
    if (!boards.length) return { activeElements: [], elementBounds: {}, inspectorBoxes: [] };

    const sx = 1920 / Math.max(1, width);
    const sy = 1080 / Math.max(1, height);
    const unionBounds = (nodes) => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      let refParent = null;
      for (const n of nodes) {
        if (!n || n.destroyed || !n.visible) continue;
        try {
          const r = n.getBounds();
          if (!r || !(r.width > 0 || r.height > 0)) continue;
          if (r.x < minX) minX = r.x;
          if (r.y < minY) minY = r.y;
          if (r.x + r.width > maxX) maxX = r.x + r.width;
          if (r.y + r.height > maxY) maxY = r.y + r.height;
          if (!refParent && n.parent) refParent = n.parent;
        } catch { }
      }
      if (!Number.isFinite(minX)) return null;
      const worldScale = Math.abs(refParent?.worldTransform?.a || 1);
      return {
        x: minX * sx,
        y: minY * sy,
        w: Math.max(20, (maxX - minX) * sx),
        h: Math.max(18, (maxY - minY) * sy),
        worldScaleX: worldScale * sx,
        worldScaleY: Math.abs(refParent?.worldTransform?.d || worldScale) * sy,
      };
    };

    // Sort boards left-to-right
    const sorted = [...boards].sort((a, b) => {
      const ax = a.H?.holder?.getBounds?.()?.x ?? 0;
      const bx = b.H?.holder?.getBounds?.()?.x ?? 0;
      return ax - bx;
    });

    const allHolders = sorted.map((b) => b.H?.holder).filter(Boolean);
    const boardBox = unionBounds(allHolders);
    if (boardBox) {
      bounds.board = {
        cx: boardBox.x + boardBox.w / 2,
        cy: boardBox.y + boardBox.h / 2,
        w: boardBox.w,
        h: boardBox.h,
      };
    }

    sorted.forEach((b, bIdx) => {
      const u = getBoardUnitScale(b);
      const opts = b.S?.setoptions || {};
      const addBox = (key, nodes, tag, category, recordPrimary = true) => {
        if (key !== 'board' && key !== 'board2') activeSet.add(key);
        const box = unionBounds(nodes);
        if (!box) return;
        const dxPer1080 = box.worldScaleX > 0.01 ? 1 / (box.worldScaleX * u) : 1;
        const dyPer1080 = box.worldScaleY > 0.01 ? 1 / (box.worldScaleY * u) : 1;
        const entry = {
          id: `b${bIdx}:${key}:${tag}`,
          boardIndex: bIdx,
          key,
          tag,
          category,
          x: Math.round(box.x),
          y: Math.round(box.y),
          w: Math.round(box.w),
          h: Math.round(box.h),
          cx: box.x + box.w / 2,
          cy: box.y + box.h / 2,
          dxPer1080,
          dyPer1080,
        };
        inspectorBoxes.push(entry);
        if (recordPrimary && bIdx === 0 && !bounds[key]) {
          bounds[key] = entry;
        }
      };

      // Well / playfield border (P1 = 'board', P2 = 'board2')
      const bgEl = b.elements?.get?.('background');
      const gridEl = b.elements?.get?.('grid');
      const borderEl = b.elements?.get?.('border');
      const wellNodes = [bgEl?.bg, bgEl?.nsp, gridEl?.grid, gridEl?.sprite, borderEl?.nsp, borderEl?.border].filter(Boolean);
      if (wellNodes.length) {
        addBox(bIdx === 1 ? 'board2' : 'board', wellNodes, `board[${bIdx}].well`, 'board', false);
      }

      // Counters (counter1..5)
      for (let slot = 1; slot <= 5; slot++) {
        const el = b.elements?.get?.(`counter${slot}`);
        if (!el || (!el.text_title && !el.text_value)) continue;
        const slotType = String(opts[`slot_counter${slot}`] || '');
        const key = COUNTER_SLOT_TO_KEY[slotType] || `counter${slot}`;
        addBox(key, [el.text_title, el.text_value, el.text_subtitle], `board[${bIdx}].${key}`, 'hud');
      }

      // Hold & Next
      const holdEl = b.elements?.get?.('hold');
      if (holdEl?.nsp) addBox('hold', [holdEl.nspbg, holdEl.nsp], `board[${bIdx}].hold`, 'pieces');
      const nextEl = b.elements?.get?.('next');
      if (nextEl?.nsp) addBox('next', [nextEl.nspbg, nextEl.nsp], `board[${bIdx}].next`, 'pieces');

      // Username & Replay tag
      const userEl = b.elements?.get?.('username');
      if (userEl?.bg || userEl?.text) addBox('username', [userEl.bg, userEl.text], `board[${bIdx}].username`, 'hud');
      const repEl = b.elements?.get?.('replaytag');
      if (repEl?.spr) addBox('replayTag', [repEl.spr], `board[${bIdx}].replaytag`, 'hud');

      // Separate Bars
      const bar1 = b.elements?.get?.('bar1');
      if (bar1?.nsp) addBox('garbageBar', [bar1.nsp], `board[${bIdx}].garbagebar`, 'bars');
      const bar2 = b.elements?.get?.('bar2');
      if (bar2?.nsp) addBox('progressBar', [bar2.nsp], `board[${bIdx}].progressbar`, 'bars');

      // Separate Callouts: b2b, tspin, clear, combo, also
      const b2bEl = b.elements?.get?.('b2b');
      if (b2bEl?.text || b2bEl?.spr) {
        addBox('b2b', [b2bEl.text, b2bEl.spr], `board[${bIdx}].callout.b2b`, 'callouts');
      }
      for (const fxName of ['tspin', 'clear', 'combo', 'also']) {
        const fx = b.effects?.get?.(fxName);
        if (fx?.text) {
          addBox(fxName, [fx.text], `board[${bIdx}].callout.${fxName}`, 'callouts');
        }
      }
      activeSet.add('b2b');
      activeSet.add('tspin');
      activeSet.add('clear');
      activeSet.add('combo');
      activeSet.add('also');
    });

    return { activeElements: [...activeSet], elementBounds: bounds, inspectorBoxes };
  };

  const centerGameplayStage = () => {
    try { if (!singleplayer) keepBoardOrder(); } catch { }
    try { applyBoardElementsLayout(activeHudLayout); } catch { }
    const hScale = height / 1080;
    const boardDxPx = Math.round((Number(activeHudLayout?.board?.dx) || 0) * hScale);
    const boardDyPx = Math.round((Number(activeHudLayout?.board?.dy) || 0) * hScale);
    const hasHud = boardDxPx !== 0 || boardDyPx !== 0;
    if (!boardShiftX && !boardShiftY && !hasHud && !window.__trdrHudApplied) return;
    if (!native.app?.stage?.children) return;
    const ch = native.app.stage.children;
    const bgIdx = ch.findIndex((c) => c?.name === 'bgContainer');
    const startIdx = bgIdx >= 0 ? bgIdx + 1 : 3;
    const applyStageTransform = (node) => {
      if (!node) return;
      if (node.__trdrLastSetX !== node.x) node.__trdrBaseX = node.x;
      if (node.__trdrLastSetY !== node.y) node.__trdrBaseY = node.y;
      const baseX = boardShiftX ? boardShiftX : (node.__trdrBaseX ?? 0);
      const baseY = (node.__trdrBaseY ?? 0) + boardShiftY;
      if (!hasHud) {
        if (boardShiftX || boardShiftY || node.__trdrLastSetX !== undefined || node.__trdrLastSetY !== undefined) {
          node.x = baseX;
          node.y = baseY;
          if (boardShiftX || boardShiftY) {
            node.__trdrLastSetX = node.x;
            node.__trdrLastSetY = node.y;
          } else {
            delete node.__trdrLastSetX;
            delete node.__trdrLastSetY;
          }
        } else {
          delete node.__trdrLastSetX;
          delete node.__trdrLastSetY;
        }
        return;
      }
      node.x = baseX + boardDxPx;
      node.y = baseY + boardDyPx;
      node.__trdrLastSetX = node.x;
      node.__trdrLastSetY = node.y;
    };
    for (let k = startIdx; k < ch.length; k++) {
      applyStageTransform(ch[k]);
    }
    if (native.foreground?.stage) {
      applyStageTransform(native.foreground.stage);
    }
    window.__trdrHudApplied = hasHud;
  };

  const emitFrame = async ({ forceKeyFrame = false } = {}) => {
    if (videoEncoder && !webCodecsError) {
      while (videoEncoder.encodeQueueSize > 8) {
        await window.__timeline.yield();
      }
      const vf = new VideoFrame(canvas, {
        timestamp: Math.round((encodedCount * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      });
      try {
        videoEncoder.encode(vf, { keyFrame: forceKeyFrame || encodedCount % (fps * 2) === 0 });
      } finally {
        vf.close();
      }
      if (webCodecsError) throw webCodecsError;
    } else {
      if (pendingRawFrames.length >= 4) await pendingRawFrames.shift();
      const imgData = ctx.getImageData(0, 0, width, height);
      pendingRawFrames.push(bridge.sendRawFrame(new Uint8Array(imgData.data.buffer)));
    }
    recordQpFloorFrame();
    encodedCount++;
  };

  // Lightweight 320x180 preview canvas for real-time Media Encoder-style monitor
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = 320;
  previewCanvas.height = 180;
  const previewCtx = previewCanvas.getContext('2d', { alpha: false });

  const dataReplayEl = document.getElementById('data_replay');
  try {
    await document.fonts.load(`900 32px HUN`);
    await document.fonts.load(`16px HUN`);
  } catch { }
  const font = dataReplayEl ? getComputedStyle(dataReplayEl).fontFamily : 'sans-serif';

  const REF_FONT = `HUN, ${font}`;
  // Match title that doesn't fit its box (a long Match Name): split into lines at spaces (or inside a word
  // that is too long by itself), using the context's current font
  const wrapTitle = (c, text, maxW) => {
    const words = String(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (!line || c.measureText(next).width <= maxW) {
        line = next;
      } else {
        lines.push(line);
        line = word;
      }
      while (c.measureText(line).width > maxW && line.length > 1) {
        let k = line.length - 1;
        while (k > 1 && c.measureText(line.slice(0, k)).width > maxW) k--;
        lines.push(line.slice(0, k));
        line = line.slice(k);
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  };
  const refRoundRect = (x, y, w, h, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  };
  const drawMatchScoreboard = ({ s1, s2, flashSide = 0, flashElapsedSec = 999, offsetY = 0, alpha = 1 }) => {
    if (alpha <= 0.005) return;
    const hk = height / 1080;
    const sbDx = (Number(activeHudLayout?.scoreboard?.dx) || 0) * hk;
    const sbDy = (Number(activeHudLayout?.scoreboard?.dy) || 0) * hk;
    const sbScale = Math.max(0.5, Math.min(1.5, Number(activeHudLayout?.scoreboard?.scale) || 1));
    const k = 1.00 * hk * sbScale; // Game+ scale
    const cx = width / 2 + sbDx;
    const top = 16 * hk + offsetY + sbDy; // #referee top: 1em
    const radius = 4 * hk;
    const rowGap = 0; // title and score row form one block
    const rowH = 40 * k;
    const plateW = 176 * k; // fixed 11em
    const sepW = 30 * k;
    const nameGap = 10 * k;
    const left = cx - sepW / 2 - plateW;
    const fullW = plateW * 2 + sepW;
    const flash =
      flashSide && flashElapsedSec >= 0 && flashElapsedSec < 1.2 ? Math.pow(1 - flashElapsedSec / 1.2, 1.5) : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textBaseline = 'middle';

    // Title bar: a title too wide for the strip (a long Match Name) is squeezed sideways to fit
    const titleH = 22 * k;
    refRoundRect(left, top, fullW, titleH, [radius, radius, 0, 0], 'rgba(0, 0, 0, 0.6)');
    ctx.font = `normal ${16 * k}px ${REF_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    {
      const maxTitleW = fullW - 12 * k;
      const tw = ctx.measureText(scoreboard.title).width;
      ctx.save();
      ctx.translate(cx, top + titleH / 2 + 1 * hk);
      if (tw > maxTitleW) ctx.scale(maxTitleW / tw, 1);
      ctx.fillText(scoreboard.title, 0, 0);
      ctx.restore();
    }

    const y = top + titleH + rowGap;
    const fScore = `900 ${32 * k}px ${REF_FONT}`;
    const drawPoint = (x, col, dark, glowBox, glowName, name, score, rightSide, f) => {
      // Trdr gradient: solid dark tint near the score box, fading to transparent outward
      const g = ctx.createLinearGradient(rightSide ? x : x + plateW, 0, rightSide ? x + plateW : x, 0);
      const inner = `rgba(${dark.map((v, i) => Math.round(v + (col[i] - v) * 0.5 * f)).join(', ')}, ${(0.85 + 0.13 * f).toFixed(3)})`;
      // dark behind the name, player colour at the outer edge
      g.addColorStop(0, inner);
      g.addColorStop(0.55, `rgba(${dark.map((v, i) => Math.round(v + (col[i] - v) * 0.25)).join(', ')}, 0.7)`);
      g.addColorStop(1, `rgba(${dark.map((v, i) => Math.round(v + (col[i] - v) * 0.9)).join(', ')}, 0.6)`);
      refRoundRect(x, y, plateW, rowH, [0, 0, radius, radius], g);

      // Score box (pops and brightens on the flash)
      ctx.font = fScore;
      const bw0 = ctx.measureText(String(score)).width + 20 * k;
      const pop = 1; // no grow on flash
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

      // Name (glows white on the flash)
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

  const npEl = document.getElementById('now_playing');
  const npJpEl = document.getElementById('now_playing_jp');
  let npState = { track: null, trackIdx: -1, text: '', jpText: '', active: false, showStartSec: -1, fadeStartSec: -1, customShown: false };
  let customBgmTracks = null;
  let qpFloorBgmTracks = null; // { [floorNum]: { floor, path, title, artist, buffer, duration } }
  let qpHasCustomBgm = false;
  let qpFloorSegments = []; // [{ floor, startFrame, endFrame }]
  let qpActiveFloor = 1;
  let qpPendingFloor = 1;
  let qpPendingFloorFrames = 0;
  let qpLastFloorTrack = null;
  let qpPlaylistStartFrame = null;

  const ZENITH_FLOOR_THRESHOLDS = [0, 50, 150, 300, 450, 650, 850, 1100, 1350, 1650];
  const getCurrentZenithFloor = () => {
    try {
      const g = window.__zenithPres?.primary;
      const st = g?.getZenithSpeedrunState?.();
      const f = Number(st?.floor);
      if (Number.isFinite(f) && f >= 1 && f <= 10) return Math.round(f);
      const alt = Number(g?.getZenithAltitude?.() ?? 0);
      let floor = 1;
      for (let i = 0; i < ZENITH_FLOOR_THRESHOLDS.length; i++) {
        if (alt >= ZENITH_FLOOR_THRESHOLDS[i]) floor = i + 1;
      }
      return floor;
    } catch {
      return 1;
    }
  };

  const resolveQpFloorSelection = (floor, fallbackFloorTrack = null) => {
    const fTrack = qpFloorBgmTracks?.[floor];
    if (fTrack) return { kind: 'floor', key: `f:${floor}`, track: fTrack };
    if (Array.isArray(customBgmTracks) && customBgmTracks.length > 0) {
      return { kind: 'playlist', key: 'playlist', tracks: customBgmTracks };
    }
    if (fallbackFloorTrack) {
      return { kind: 'floor', key: `f:${fallbackFloorTrack.floor}`, track: fallbackFloorTrack };
    }
    return null;
  };

  const recordQpFloorFrame = () => {
    if (!isZenith || bgmMode !== 'custom' || !qpHasCustomBgm) return;
    if (customBgmStartFrame === null || customBgmEndFrame !== null) return;
    const rawFloor = getCurrentZenithFloor();
    if (qpFloorSegments.length === 0) {
      qpActiveFloor = rawFloor;
      qpPendingFloor = rawFloor;
      qpPendingFloorFrames = 0;
      const sel0 = resolveQpFloorSelection(qpActiveFloor, null);
      if (sel0?.kind === 'floor') qpLastFloorTrack = sel0.track;
      else if (sel0?.kind === 'playlist') qpPlaylistStartFrame = encodedCount;
      qpFloorSegments.push({ floor: qpActiveFloor, startFrame: encodedCount, endFrame: encodedCount + 1 });
      return;
    }
    if (rawFloor !== qpActiveFloor) {
      if (rawFloor === qpPendingFloor) {
        qpPendingFloorFrames++;
      } else {
        qpPendingFloor = rawFloor;
        qpPendingFloorFrames = 1;
      }
      const debounceFrames = Math.max(1, Math.round(0.25 * fps));
      if (qpPendingFloorFrames >= debounceFrames) {
        qpActiveFloor = rawFloor;
        qpPendingFloorFrames = 0;
        const prev = qpFloorSegments[qpFloorSegments.length - 1];
        const sel = resolveQpFloorSelection(qpActiveFloor, qpLastFloorTrack);
        if (sel?.kind === 'floor') qpLastFloorTrack = sel.track;
        else if (sel?.kind === 'playlist' && qpPlaylistStartFrame === null) qpPlaylistStartFrame = encodedCount;
        if (prev.floor !== qpActiveFloor) {
          qpFloorSegments.push({ floor: qpActiveFloor, startFrame: encodedCount, endFrame: encodedCount + 1 });
          return;
        }
      }
    } else {
      qpPendingFloor = rawFloor;
      qpPendingFloorFrames = 0;
    }
    qpFloorSegments[qpFloorSegments.length - 1].endFrame = encodedCount + 1;
  };

  const formatCustomTrackLine = (tr) => {
    const fallbackName = (String(tr.path || '').split(/[\\/]/).pop() || String(tr.path || '')).replace(/\.[^.]+$/, '');
    const titleText = (tr.title || fallbackName).trim();
    return (tr.artist ? `${tr.artist} - ${titleText}` : titleText).toUpperCase();
  };

  const drawNowPlayingToast = (forceSnapshot = false) => {
    if (!forceSnapshot && !showNowPlaying) return;
    if (!forceSnapshot && !(Number(bgmVolume) > 0)) return;
    if (!forceSnapshot && document.body?.dataset?.graphics === 'minimal') return;
    const nowSec = window.__timeline.seconds;
    if (!forceSnapshot) {
      const customBgmPath = String(native.settings?.video?.custombgm || '').trim();
      const qpSel = isZenith && bgmMode === 'custom' && qpHasCustomBgm && customBgmStartFrame !== null && customBgmEndFrame === null
        ? resolveQpFloorSelection(qpActiveFloor, qpLastFloorTrack)
        : null;
      const usingCustomBgm = isZenith
        ? Boolean(qpSel)
        : (bgmMode === 'custom' && Boolean(customBgmPath) && customBgmStartFrame !== null && customBgmEndFrame === null);

      if (usingCustomBgm) {
        if (isZenith && qpSel?.kind === 'floor') {
          const key = `__custom_floor__:${qpSel.track.floor}`;
          if (npState.track !== key) {
            npState = {
              track: key,
              trackIdx: qpSel.track.floor,
              text: formatCustomTrackLine(qpSel.track),
              jpText: '',
              active: true,
              showStartSec: nowSec,
              fadeStartSec: nowSec + 5,
              customShown: true,
            };
          }
        } else if (Array.isArray(customBgmTracks) && customBgmTracks.length > 0) {
          const totalCycleSec = customBgmTracks.reduce((s, tr) => s + tr.duration, 0);
          const startF = isZenith && qpPlaylistStartFrame !== null ? qpPlaylistStartFrame : customBgmStartFrame;
          const elapsed = Math.max(0, (encodedCount - startF) / fps);
          const pos = totalCycleSec > 0 ? (elapsed % totalCycleSec) : 0;
          let acc = 0;
          let activeIdx = 0;
          for (let k = 0; k < customBgmTracks.length; k++) {
            if (pos < acc + customBgmTracks[k].duration || k === customBgmTracks.length - 1) {
              activeIdx = k;
              break;
            }
            acc += customBgmTracks[k].duration;
          }
          const key = `__custom__:${activeIdx}`;
          if (npState.track !== key) {
            npState = {
              track: key,
              trackIdx: activeIdx,
              text: formatCustomTrackLine(customBgmTracks[activeIdx]),
              jpText: '',
              active: true,
              showStartSec: nowSec,
              fadeStartSec: nowSec + 5,
              customShown: true,
            };
          }
        } else if (!npState.customShown) {
          const customTitle = String(native.settings?.video?.custombgmtitle || '').trim();
          const base = customTitle || (customBgmPath.split(/[\\/]/).pop() || customBgmPath).replace(/\.[^.]+$/, '');
          npState = { track: '__custom__', trackIdx: 0, text: base.toUpperCase(), jpText: '', active: true, showStartSec: nowSec, fadeStartSec: nowSec + 5, customShown: true };
        }
      } else if (npEl) {
        const curTrack = native.audio?.BgmGetCurrent?.() || '';
        if (curTrack && curTrack !== 'silence' && curTrack !== 'none' && curTrack !== npState.track) {
          npState.track = curTrack;
          if (npEl.classList.contains('hidden')) {
            try { window.__trdrShowNowPlaying?.(curTrack); } catch { }
          }
        }
        const isHidden = npEl.classList.contains('hidden');
        const txt = (npEl.textContent || '').trim();
        const jpTxt = npJpEl && !npJpEl.classList.contains('hidden') ? (npJpEl.textContent || '').trim() : '';
        if (!isHidden && txt) {
          if (!npState.active || npState.text !== txt) {
            npState = { track: npState.track, text: txt, jpText: jpTxt, active: true, showStartSec: nowSec, fadeStartSec: -1, customShown: false };
          } else if (jpTxt) {
            npState.jpText = jpTxt;
          }
        } else if (npState.active && npState.fadeStartSec < 0) {
          npState.fadeStartSec = nowSec;
        }
      }
    }

    if (!npState.text) return;
    let alpha = npState.showStartSec >= 0 ? Math.min(1, Math.max(0, (nowSec - npState.showStartSec) / 0.8)) : 1;
    if (npState.fadeStartSec >= 0) {
      const fadeElapsed = nowSec - npState.fadeStartSec;
      if (fadeElapsed >= 2.0) {
        npState.active = false;
        npState.text = '';
        npState.jpText = '';
        return;
      }
      if (fadeElapsed > 0) alpha *= 1 - fadeElapsed / 2.0;
    }
    if (alpha <= 0.005) return;

    const hk = height / 1080;
    const npCfg = activeHudLayout?.nowPlaying;
    const npDx = (Number(npCfg?.dx) || 0) * hk;
    const npDy = (Number(npCfg?.dy) || 0) * hk;
    const npScale = Math.max(0.5, Math.min(1.5, Number(npCfg?.scale) || 1));
    const cx = width / 2 + npDx;
    const drawNpLine = (text, fontPx, yPos, baseline, baseAlpha) => {
      if (!text) return;
      ctx.save();
      ctx.globalAlpha = baseAlpha;
      ctx.font = `normal ${fontPx}px ${REF_FONT}`;
      ctx.textBaseline = baseline;
      ctx.shadowColor = '#000000';
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 2 * hk;
      ctx.shadowBlur = 4 * hk;

      const icon = '\u01FF'; // TETR.IO HUN font music note glyph
      const iconGap = 0.25 * fontPx;
      const iconW = ctx.measureText(icon).width;
      const textW = ctx.measureText(text).width;
      const totalW = iconW + iconGap + textW;
      const startX = cx - totalW / 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.fillText(icon, startX, yPos);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, startX + iconW + iconGap, yPos);
      ctx.restore();
    };

    if (singleplayer) {
      const topY = 56 * hk + npDy;
      drawNpLine(npState.text, 24 * hk * npScale, topY, 'top', alpha);
      if (npState.jpText) {
        drawNpLine(npState.jpText, 12.8 * hk * npScale, topY + 26 * hk * npScale, 'top', alpha * 0.5);
      }
    } else {
      drawNpLine(npState.text, 24 * hk * npScale, height - ((npState.jpText ? 82 : 72) * hk - npDy), 'bottom', alpha);
      if (npState.jpText) {
        drawNpLine(npState.jpText, 12.8 * hk * npScale, height - (60 * hk - npDy), 'bottom', alpha * 0.5);
      }
    }
  };

  // Round Score Screen: TETR.IO's #scoreslide (big score between rounds), drawn from its CSS
  const ssClamp = (v) => Math.max(0, Math.min(1, v));
  const ssEaseOut = (u) => 1 - (1 - u) * (1 - u);
  const ssPing = (tp, dur, base, peak, peakAt) => {
    const p = tp / dur;
    if (p >= 1) return base;
    if (p < peakAt) return base + (peak - base) * ssEaseOut(p / peakAt);
    return peak - (peak - base) * ssEaseOut((p - peakAt) / (1 - peakAt));
  };
  let ssLayer = null;
  // CSS cubic-bezier timing (x -> y)
  const ssBezier = (x1, y1, x2, y2) => (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const cx = (t) => 3 * x1 * t * (1 - t) * (1 - t) + 3 * x2 * t * t * (1 - t) + t * t * t;
    const cy = (t) => 3 * y1 * t * (1 - t) * (1 - t) + 3 * y2 * t * t * (1 - t) + t * t * t;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if (cx(mid) < x) lo = mid;
      else hi = mid;
    }
    return cy((lo + hi) / 2);
  };
  const ssBannerEase = ssBezier(0.57, 0, 0.99, 0.38);
  // MATCH POINT / TIEBREAKER / DEUCE, same rules as TETR.IO (first-to & win by from the Render tab's Win By)
  const ssBannerFor = (after) => {
    const ft = Number(scoreboard?.ft) || Number(String(scoreboard?.title || '').match(/FT(\d+)/)?.[1]) || 0;
    const wb = Math.max(1, Number(scoreboard?.winBy) || 1);
    if (!ft) return null;
    const a = after.s1;
    const b = after.s2;
    const e = Math.max(ft, Math.min(a, b) + wb);
    const i = e - a;
    const o = e - b;
    if (i === 1 && o === 1) return { text: 'TIEBREAKER', kind: 3 };
    if (i === 1) return { text: 'MATCH POINT', kind: 1 };
    if (o === 1) return { text: 'MATCH POINT', kind: 2 };
    if (wb === 2 && Math.max(a, b) >= ft - 1 && i === wb && o === wb) return { text: 'DEUCE', kind: 4 };
    return null;
  };
  const drawScoreslideBanner = (L, t, banner) => {
    const bt = t - 1.5;
    if (!banner || bt < 0 || bt >= 3.5) return;
    const W = width;
    const H = height;
    const p = bt / 3.5;
    const seg = (a, b) => ssBannerEase((p - a) / (b - a));
    let opacity = 1;
    let sx = 1;
    let sy = 1;
    let dx = 0;
    let dy = 0;
    const flyOut = p >= 0.6 ? seg(0.6, 1) : 0;
    if (banner.kind <= 2) {
      if (p < 0.1) {
        const u = seg(0, 0.1);
        opacity = u;
        sy = u;
      }
      dx = (banner.kind === 1 ? -1 : 1) * 2 * W * flyOut;
    } else {
      if (p < 0.1) {
        const u = seg(0, 0.1);
        opacity = u;
        sx = sy = 2.5 - 1.5 * u;
      }
      dy = (banner.kind === 3 ? 1 : -1) * 0.3 * H * flyOut;
    }
    const fsz = 0.04 * H;
    L.save();
    L.font = `900 ${fsz}px ${REF_FONT}`;
    const tw = L.measureText(banner.text).width;
    const bw = tw + 2 * fsz;
    const bh = fsz * 1.3;
    const cx = W / 2 + dx;
    const cy = 0.887 * H + dy;
    L.globalAlpha = opacity;
    L.translate(cx, cy);
    L.scale(sx, sy);
    const n = 0.66 * fsz;
    L.beginPath();
    L.moveTo(-bw / 2, 0);
    L.lineTo(-bw / 2 + n, -bh / 2);
    L.lineTo(bw / 2 - n, -bh / 2);
    L.lineTo(bw / 2, 0);
    L.lineTo(bw / 2 - n, bh / 2);
    L.lineTo(-bw / 2 + n, bh / 2);
    L.closePath();
    L.fillStyle = ['#005aff', '#ff0000', '#ffa800', '#b69dea'][banner.kind - 1];
    L.fill();
    L.fillStyle = banner.kind <= 2 ? '#ffffff' : '#000000';
    L.textAlign = 'center';
    L.textBaseline = 'middle';
    L.fillText(banner.text, 0, fsz * 0.08);
    L.restore();
  };
  // the halves start sliding out 3.95 s in (matched frame by frame against TETR.IO)
  const SS_OUT = 3.95;
  const SS_START = 1.5 + 2 / 60; // seconds after the KO
  const drawScoreslide = (t, before, after, side) => {
    const W = width;
    const H = height;
    const vw = W / 100;
    const vh = H / 100;
    const px = W / 1920;
    let op;
    let off;
    let hdr;
    if (t < SS_OUT) {
      const tin = t - 0.02;
      op = ssClamp(tin / 0.3);
      off = 50 * vw * (1 - ssEaseOut(ssClamp(tin / 0.25)));
      hdr = 1 - ssEaseOut(ssClamp(tin / 0.3));
    } else {
      const u = t - SS_OUT;
      op = 1 - ssClamp(u / 0.3);
      off = 50 * vw * ssEaseOut(ssClamp(u / 0.8));
      hdr = ssEaseOut(ssClamp(u / 0.3));
    }
    if (op <= 0) return;
    if (!ssLayer || ssLayer.width !== W || ssLayer.height !== H) {
      ssLayer = document.createElement('canvas');
      ssLayer.width = W;
      ssLayer.height = H;
    }
    const L = ssLayer.getContext('2d');
    L.clearRect(0, 0, W, H);
    L.fillStyle = 'rgba(0, 0, 0, 0.867)';
    L.fillRect(0, 0, W, H);
    const pinged = t >= 1.5;
    const tp = t - 1.5;
    const fs = 20 * vw;
    const top = 50 * vh - 10 * vw;
    const pw = 50 * vw - 2 * px;
    for (const s of [1, 2]) {
      const [r, g, b] = s === 1 ? [0, 90, 255] : [255, 0, 0];
      const col = (a) => `rgba(${r}, ${g}, ${b}, ${a})`;
      const x0 = s === 1 ? -off : W / 2 + 2 * px + off;
      const isPing = pinged && side === s;
      // ::before (panel gradient)
      L.save();
      L.globalAlpha = isPing ? ssPing(tp, 2, 0.1, 1, 0.05) : 0.1;
      const gr = s === 1 ? L.createLinearGradient(x0, 0, x0 + pw, 0) : L.createLinearGradient(x0 + pw, 0, x0, 0);
      gr.addColorStop(0, col(0.1));
      gr.addColorStop(Math.max(0, (pw - 2 * vw) / pw), col(0.3));
      gr.addColorStop(1, col(1));
      L.fillStyle = gr;
      L.fillRect(x0, 0, pw, H);
      L.restore();
      // ::after (glow at the middle line)
      L.save();
      L.globalAlpha = isPing ? ssPing(tp, 2, 0.3, 1, 0.05) : 0.3;
      const aw = pw - 40 * vw;
      const ax = s === 1 ? x0 + 40 * vw : x0;
      L.beginPath();
      L.rect(ax, 0, aw, H);
      L.clip();
      L.translate(s === 1 ? ax + aw : ax, H / 2);
      L.scale(aw, H / 2);
      const rg = L.createRadialGradient(0, 0, 0, 0, 0, 1);
      rg.addColorStop(0, col(1));
      rg.addColorStop(1, col(0));
      L.fillStyle = rg;
      L.fillRect(-2, -2, 4, 4);
      L.restore();
      // border at the middle
      L.fillStyle = col(1);
      L.fillRect(s === 1 ? x0 + pw : x0 - 2 * px, 0, 2 * px, H);
      // score
      const val = String(pinged ? (s === 1 ? after.s1 : after.s2) : (s === 1 ? before.s1 : before.s2));
      const tx = s === 1 ? x0 + pw - 4 * vw : x0 + 4 * vw;
      L.save();
      if (isPing) {
        const sc = ssPing(tp, 1, 1, 1.3, 0.1);
        const oy = top + 0.5 * fs;
        L.translate(tx, oy);
        L.scale(sc, sc);
        L.translate(-tx, -oy);
      }
      L.font = `900 ${fs}px ${REF_FONT}`;
      L.textAlign = s === 1 ? 'right' : 'left';
      L.textBaseline = 'alphabetic';
      const by = top + 0.85 * fs;
      L.shadowColor = 'rgba(255, 255, 255, 0.667)';
      L.shadowBlur = 32 * px;
      L.fillStyle = '#aaaaaa';
      L.fillText(val, tx, by + 0.3 * vw);
      L.shadowColor = 'transparent';
      L.shadowBlur = 0;
      L.fillStyle = '#ffffff';
      L.fillText(val, tx, by);
      L.restore();
      // name
      L.save();
      L.font = `900 ${3 * vw}px ${REF_FONT}`;
      L.textAlign = s === 1 ? 'right' : 'left';
      L.textBaseline = 'alphabetic';
      L.shadowColor = '#ffffff';
      L.shadowBlur = 16 * px;
      L.fillStyle = '#ffffff';
      const name = String((s === 1 ? scoreboard?.p1Name : scoreboard?.p2Name) || '').toUpperCase();
      L.fillText(name, s === 1 ? x0 + pw - 4.75 * vw : x0 + 4.75 * vw, top + 1.208 * fs);
      L.restore();
    }
    drawScoreslideBanner(L, t, ssBannerFor(after));
    // header (mode + FT)
    const title = String(scoreboard?.title || 'VERSUS');
    const hfs = 2 * vw;
    L.font = `900 ${hfs}px ${REF_FONT}`;
    const hLines = wrapTitle(L, title, W * 0.8);
    const bw = Math.max(...hLines.map((ln) => L.measureText(ln).width)) + 4 * vw;
    const bh = hfs * 1.15 * hLines.length + 0.8 * vw;
    const hx = W / 2 - bw / 2;
    const hy = -hdr * bh;
    L.fillStyle = '#000000';
    L.beginPath();
    L.moveTo(hx, hy);
    L.lineTo(hx + bw, hy);
    L.lineTo(hx + bw - vw, hy + bh);
    L.lineTo(hx + vw, hy + bh);
    L.closePath();
    L.fill();
    L.fillStyle = '#aaaaaa';
    L.textAlign = 'center';
    L.textBaseline = 'alphabetic';
    hLines.forEach((ln, li) => L.fillText(ln, W / 2, hy + 0.6 * vw + hfs * 0.9 + li * hfs * 1.15));
    ctx.save();
    ctx.globalAlpha = op;
    ctx.drawImage(ssLayer, 0, 0);
    ctx.restore();
  };
  // TETR.IO's "scoreslide_ultra" smoke (Ultra graphics only): fire particles streaming from the middle line
  // towards the scorer's side. Same settings as TETR.IO's particle spawner, stepped at 60 Hz.
  const ssSmoke = { img: null, tinted: new Map() };
  const loadSmokeTexture = async () => {
    if (ssSmoke.img) return ssSmoke.img;
    try {
      const img = new Image();
      img.src = '/res/particles/fire.png';
      await img.decode();
      ssSmoke.img = img;
    } catch { }
    return ssSmoke.img;
  };
  const smokeTint = (rgb) => {
    const key = rgb.join(',');
    if (ssSmoke.tinted.has(key)) return ssSmoke.tinted.get(key);
    const img = ssSmoke.img;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(img, 0, 0);
    ssSmoke.tinted.set(key, c);
    return c;
  };
  const createSmoke = (right) => {
    const particles = Math.max(0.1, Number(native.settings?.video?.particles) || 0.6);
    const res = native.foreground?.renderer?.resolution || 1;
    const uscale = (v) => (res * 1.8 * v) / Math.max(0.75, Math.min(2, particles + 0.4));
    const rnd = (a, b) => a + Math.random() * (b - a);
    // tint [0x0000ff, 0x44ffff] (left) / [0xff0000, 0xff8800] (right): random per channel
    const tintLo = right ? [255, 0, 0] : [0, 0, 255];
    const tintHi = right ? [255, 136, 0] : [68, 255, 255];
    const tints = Array.from({ length: 8 }, () => tintLo.map((lo, k) => Math.round(rnd(lo, tintHi[k]))));
    const W = window.innerWidth || width;
    const H = window.innerHeight || height;
    const lineX = W / 2 + (right ? 100 : -100);
    const perFrame = (100 * particles) / 60;
    return { right, parts: [], spawnerLife: 0, W, H, lineX, perFrame, tints, rnd, uscale };
  };
  const stepSmoke = (sm) => {
    const { rnd } = sm;
    // spawner: 2.5 s, freq(100) per second
    if (sm.spawnerLife < 2.5) {
      sm.spawnerLife += 1 / 60;
      const a = sm.perFrame;
      const n = a < 1 ? (Math.random() <= a ? 1 : 0) : Math.ceil(a);
      for (let s = 0; s < n; s++) {
        const life = rnd(1.5, 3);
        const steps = 60 * life;
        const alpha = rnd(0.05, 0.1);
        const speed = rnd(0, 1000);
        const ff = rnd(5, 30);
        const fa = rnd(-30, 30);
        sm.parts.push({
          x: sm.lineX,
          y: Math.random() * sm.H,
          t: 0,
          life,
          alpha,
          alphaInc: -alpha / steps,
          mult: 0,
          multInc: 3 / steps,
          speed,
          speedInc: (rnd(0, 1800) - speed) / steps,
          dir: sm.right ? rnd(45, 135) : rnd(225, 315),
          ff,
          ffInc: (rnd(2, 10) - ff) / steps,
          fa,
          faInc: (rnd(-30, 30) - fa) / steps,
          scale: rnd(sm.uscale(1.2), sm.uscale(4.5)),
          angle: rnd(0, 360),
          angleSpeed: rnd(-200, 200),
          tint: sm.tints[Math.floor(Math.random() * sm.tints.length)],
        });
      }
    }
    sm.parts = sm.parts.filter((p) => {
      p.t += 1 / 60;
      if (p.t >= p.life) return false;
      p.alpha += p.alphaInc;
      p.mult += p.multInc;
      p.speed += p.speedInc;
      const d = ((p.dir + Math.sin(p.t * p.ff) * p.fa) * Math.PI) / 180;
      p.x += Math.sin(d) * (p.speed / 60);
      p.y -= Math.cos(d) * (p.speed / 60);
      p.ff += p.ffInc;
      p.fa += p.faInc;
      p.angle += p.angleSpeed / 60;
      return true;
    });
  };
  // alphaMul / dx: the smoke fades & slides away together with the score screen
  const drawSmoke = (sm, alphaMul = 1, dx = 0) => {
    if (!ssSmoke.img || !sm.parts.length || alphaMul <= 0) return;
    const k = width / sm.W;
    const tw = ssSmoke.img.naturalWidth;
    const th = ssSmoke.img.naturalHeight;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of sm.parts) {
      const a = p.alpha * Math.min(1, p.mult);
      if (a <= 0.001) continue;
      ctx.globalAlpha = Math.min(1, a) * alphaMul;
      ctx.setTransform(1, 0, 0, 1, p.x * k + dx, p.y * k);
      ctx.rotate((p.angle * Math.PI) / 180);
      const sc = p.scale * k;
      ctx.drawImage(smokeTint(p.tint), (-tw * sc) / 2, (-th * sc) / 2, tw * sc, th * sc);
    }
    ctx.restore();
  };

  // Score screen over the live game: set up when it appears, then drawn every frame (t = seconds since it appeared)
  const startRoundScore = async (roundNum) => {
    const before = scoreboard.perRound?.[roundNum - 1] || { s1: 0, s2: 0 };
    const after = scoreboard.perRound?.[roundNum] || before;
    const side = after.s1 > before.s1 ? 1 : after.s2 > before.s2 ? 2 : 0;
    const useSmoke = side !== 0 && native.settings?.video?.graphics === 'ultra' && Boolean(await loadSmokeTexture());
    const cues = [[0, 'scoreslide_in'], [1.5, 'showscore'], [SS_OUT, 'scoreslide_out']];
    // TIEBREAKER / DEUCE also ring the all-clear sound, like TETR.IO
    if ((ssBannerFor(after)?.kind || 0) >= 3) cues.push([1.85, 'allclear']);
    return { before, after, side, cues, cuesDone: new Set(), smoke: useSmoke ? createSmoke(side === 2) : null, smokeSteps: 0, startI: 0 };
  };
  const drawRoundScoreFrame = (rs, t) => {
    rs.cues.forEach(([at, name], k) => {
      if (t >= at && !rs.cuesDone.has(k)) {
        rs.cuesDone.add(k);
        try { native.audio?.SePlay?.(name); } catch { }
      }
    });
    drawScoreslide(t, rs.before, rs.after, rs.side);
    if (rs.smoke && t >= 1.5) {
      // particles live on TETR.IO's foreground layer, above the score screen
      const target = Math.floor((t - 1.5) * 60);
      while (rs.smokeSteps < target) {
        stepSmoke(rs.smoke);
        rs.smokeSteps++;
      }
      // same fade & slide as the score screen's halves
      let mul = 1;
      let off = 0;
      if (t >= SS_OUT) {
        mul = 1 - ssClamp((t - SS_OUT) / 0.3);
        off = 50 * (width / 100) * ssEaseOut(ssClamp((t - SS_OUT) / 0.8));
      }
      drawSmoke(rs.smoke, mul, rs.side === 1 ? -off : off);
    }
  };

  // 4. Simulation & Frame Capture Loop across all selected rounds
  const maxFramesPerRound = Math.ceil(maxSeconds * fps);
  const roundRanges = [];
  let customBgmEndFrame = null; // video frame where the winner/result screens start (custom BGM stops there)
  let customBgmStartFrame = null; // video frame of the first GO! (custom BGM starts there, like TETR.IO's music)
  let restoreInterRoundBgm = null;
  let finalFlashOffset = null; // last round: final score already shown before the winner screen
  try {
    if (window.__tpWantConnectedSkin) window.DEVHOOK_CONNECTED_SKIN?.();
    await window.__tpEnsureCustomSfx?.(native.audio?._context || window.__offlinePrimaryAudioCtx);
  } catch { }
  // Custom BGM (Customize > Audio): supports a multi-track playlist, plays sequentially with fade-out at each song's end,
  // loops back to the first track, while winner & result screens keep their own music
  const CUSTOM_BGM_GAIN = 0.75;
  const loadCustomBgmList = async (sr) => {
    if (bgmMode !== 'custom' || !(bgmVolume > 0) || typeof bridge.readFile !== 'function') return null;
    const rawList = Array.isArray(native.settings?.video?.custombgmlist) && native.settings.video.custombgmlist.length > 0
      ? native.settings.video.custombgmlist
      : (String(native.settings?.video?.custombgm || '').trim()
        ? [{ path: String(native.settings?.video?.custombgm).trim(), title: String(native.settings?.video?.custombgmtitle || '').trim(), artist: '' }]
        : []);
    const rawFloors = isZenith && native.settings?.video?.qpbgmfloors && typeof native.settings.video.qpbgmfloors === 'object'
      ? native.settings.video.qpbgmfloors
      : {};
    const hasFloorEntries = Object.keys(rawFloors).some((k) => String(rawFloors[k]?.path || '').trim());
    if (!rawList.length && !hasFloorEntries) return null;
    const key = JSON.stringify([sr, rawList, rawFloors]);
    const cached = window.__trdrCustomBgmList;
    if (cached && cached.key === key) {
      qpFloorBgmTracks = cached.floorTracks || null;
      qpHasCustomBgm = Boolean(cached.tracks.length || (cached.floorTracks && Object.keys(cached.floorTracks).length));
      return cached.tracks.length ? cached.tracks : (qpHasCustomBgm ? [] : null);
    }
    const tracks = [];
    const decodePath = async (p) => {
      const bytes = await bridge.readFile(p);
      return await new OfflineAudioContext(2, 1, sr).decodeAudioData(bytes);
    };
    for (const item of rawList) {
      const p = String(item?.path || '').trim();
      if (!p) continue;
      try {
        const buffer = await decodePath(p);
        if (buffer.length > 0) {
          tracks.push({
            path: p,
            title: String(item?.title || '').trim(),
            artist: String(item?.artist || '').trim(),
            buffer,
            duration: buffer.length / buffer.sampleRate,
          });
        }
      } catch (e) {
        console.warn('[trdr] custom BGM track could not be loaded:', p, e);
      }
    }
    const floorTracks = {};
    if (isZenith) {
      for (let f = 1; f <= 10; f++) {
        const item = rawFloors[String(f)] || rawFloors[f];
        const p = String(item?.path || '').trim();
        if (!p) continue;
        try {
          const buffer = await decodePath(p);
          if (buffer.length > 0) {
            floorTracks[f] = {
              floor: f,
              path: p,
              title: String(item?.title || '').trim(),
              artist: String(item?.artist || '').trim(),
              buffer,
              duration: buffer.length / buffer.sampleRate,
            };
          }
        } catch (e) {
          console.warn(`[trdr] custom QP floor ${f} BGM could not be loaded:`, p, e);
        }
      }
    }
    const floorCount = Object.keys(floorTracks).length;
    if (!tracks.length && !floorCount) {
      bridge.sendProgress({ stage: 'Custom BGM could not be read, using TETR.IO music', progress: 0.9 });
      qpFloorBgmTracks = null;
      qpHasCustomBgm = false;
      return null;
    }
    qpFloorBgmTracks = floorCount ? floorTracks : null;
    qpHasCustomBgm = true;
    window.__trdrCustomBgmList = { key, tracks, floorTracks: qpFloorBgmTracks };
    return tracks;
  };
  try {
    const preCtx = window.__offlinePrimaryAudioCtx || native.audio?._context;
    customBgmTracks = await loadCustomBgmList(preCtx?.sampleRate || 48000);
  } catch { }
  const wallStart = window.__timeline.wallNow();

  let encodedCount = 0;
  // Progress bar: based on video time encoded vs the planned length of the whole video, so it moves
  // smoothly through every round and the winner/result screens (ETA comes from this)
  let plannedSec = 0;
  for (let k = 0; k < targetRounds.length; k++) {
    const rn = targetRounds[k];
    plannedSec += (Number(roundDurations[rn - 1]) || 60) + 4; // countdown, KO, round change
    if (roundScreen && !clip && !singleplayer && targetRounds[k + 1] === rn + 1) plannedSec += 6.4;
  }
  if (!clip && !singleplayer && showWinnerScreen && scoreboard?.final && targetRounds[targetRounds.length - 1] === roundCount) plannedSec += 5;
  let plannedResultSec = !clip && showResultScreen ? 9 : 0;
  let lastProgress = 0.08;
  const videoProgress = () => {
    const total = Math.max(1, plannedSec + plannedResultSec);
    const p = 0.08 + 0.81 * Math.min(1, encodedCount / fps / total);
    lastProgress = Math.max(lastProgress, Math.min(0.89, p));
    return lastProgress;
  };
  let skipRoundFlash = false; // the score bar already flashed before the Round Score Screen
  let totalSimFrames = 0;
  let finishedAll = true;

  for (let rIdx = 0; rIdx < targetRounds.length; rIdx++) {
    const roundNum = targetRounds[rIdx];
    // Opened by the game's own next-round flow?
    const autoAdvanced = !singleplayer && window.__trdrAutoNextInto === roundNum;
    window.__trdrAutoNextInto = null;
    if (!autoAdvanced) {
      window.__enableReplayCountdown = isZenith
        ? false
        : singleplayer
          ? Boolean(countdown) // Opening Countdown (Settings) is for multiplayer only
          : Boolean(countdown) || (Boolean(firstRoundCountdown) && rIdx === 0 && roundNum === 1); // Opening Countdown: only when the render starts at round 1
    }

    if (autoAdvanced) {
      if (restoreInterRoundBgm) {
        restoreInterRoundBgm();
        restoreInterRoundBgm = null;
      }
      window.__trdrBoardGen = (window.__trdrBoardGen || 0) + 1; // newer round on top
    } else if (!singleplayer) {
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
      if (!roundBtn) {
        throw new Error(`Could not find replay button for round ${roundNum}.`);
      }
      if (restoreInterRoundBgm) {
        restoreInterRoundBgm();
        restoreInterRoundBgm = null;
      }
      window.__trdrBoardGen = (window.__trdrBoardGen || 0) + 1; // newer round on top
      roundBtn.click();
    } else {
      startEl.click();
    }

    // Pre-detect forfeit/disconnect BEFORE setting autoNext so TETR.IO's ga() never schedules the
    // next round behind the board animation / #waitstate overlay.
    let roundIsForfeit = false;
    let roundForfeitReason = null;
    let roundLastFrame = 0;
    let parsedForfeitMeta = null;
    if (!singleplayer) {
      try {
        parsedForfeitMeta = JSON.parse(replayJson);
        const rdList = parsedForfeitMeta?.replay?.rounds || parsedForfeitMeta?.rounds || [];
        const curRd = rdList[roundNum - 1];
        const entries = Array.isArray(curRd) ? curRd : curRd ? [curRd] : [];
        for (const ent of entries) {
          const evs = ent?.replay?.events || [];
          const endEv = evs.find((ev) => ev?.type === 'end');
          const rsn = ent?.replay?.results?.gameoverreason || endEv?.data?.gameoverreason;
          if (rsn === 'disconnect' || rsn === 'forfeit') {
            roundIsForfeit = true;
            roundForfeitReason = rsn;
          }
          let f = Number(ent?.replay?.frames) || 0;
          for (const ev of evs) {
            const ef = Number(ev?.frame) || 0;
            if (ef > f) f = ef;
          }
          if (f > roundLastFrame) roundLastFrame = f;
        }
      } catch { }
    }

    // Consecutive rounds: use TETR.IO's next-round mode (original transition), except on forfeit/disconnect
    // rounds where we show our board animation + #waitstate and advance manually via #exit_replay.
    const autoNext = !singleplayer && !roundIsForfeit && targetRounds[rIdx + 1] === roundNum + 1;
    document.getElementById('replaytools_button_nextround')?.classList.toggle('active', autoNext);
    let nextCountdownSet = false;
    let roundEndFrame = -1;
    let koFrame = -1;
    const boardsStillShowing = () => {
      const stage = native.app?.stage;
      if (!stage) return false;
      const screenH = native.app.screen?.height || height;
      let showing = false;
      const visit = (node, depth) => {
        if (!node?.children || depth > 3 || showing) return;
        for (const c of node.children) {
          if (c && (c.name === 'gSceneBG' || c.name === 'gSceneFG')) {
            for (const b of c.children) {
              if (!b || b.destroyed || !b.visible || b.alpha <= 0.02) continue;
              const bnd = b.getBounds();
              if (bnd.bottom > 0 && bnd.top < screenH) showing = true;
            }
          } else visit(c, depth + 1);
        }
      };
      visit(stage, 0);
      return showing;
    };
    let rtWasEnabled = false;

    // Step only until the replay view opens (#replay is visible), BEFORE the countdown plays
    // (skipped if the game already opened this round)
    for (let i = 0; i < (autoAdvanced ? 0 : 120); i++) {
      window.__timeline.step(1000 / 60);
      await Promise.resolve();
      const replayEl = document.getElementById('replay');
      if (replayEl && !replayEl.classList.contains('hidden')) break;
    }

    // Wait for any BGM decoding jobs for this round
    if (window.__offlineBgmJobs?.size) {
      await Promise.allSettled([...window.__offlineBgmJobs]);
    }

    // Wait for initial PixiJS & Zenith textures to finish loading/decoding before capturing Frame 1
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
    const waitForTextures = async (timeoutMs = 10000) => {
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
    await waitForTextures(15000);

    if (!pixiDetached) {
      native.app.ticker.remove(native.app.render, native.app);
      native.app.renderer.clearBeforeRender = true;
      if (native.foreground?.renderer) {
        native.foreground.renderer.clearBeforeRender = true;
      }
      pixiDetached = true;
    }

    const roundStartFrame = encodedCount;
    const audioStartSec = window.__timeline.seconds;
    let roundScreenDone = false;
    let roundScoreRun = null; // Round Score Screen playing over this round's ending
    const skipFlashThisRound = skipRoundFlash;
    skipRoundFlash = false;
    const isFinalRound = rIdx === targetRounds.length - 1 && (singleplayer || roundNum === roundCount);
    const shouldShowWinnerScreen = isFinalRound && !singleplayer && Boolean(scoreboard?.final) && Boolean(showWinnerScreen);
    // Last round of this render (also when specific rounds were picked): the result screen follows it
    const isLastChosen = rIdx === targetRounds.length - 1;
    const shouldShowResultScreen = isLastChosen && Boolean(showResultScreen);
    const shouldDeferResultBgm = shouldShowWinnerScreen && shouldShowResultScreen;
    const shouldMuteInterRoundBgm = !isLastChosen && !singleplayer;
    let deferredResultBgm = null;
    let deferredResultBgmIsRandom = false;
    const origBgmPlaySmoothly = native.audio?.BgmPlaySmoothly;
    const origBgmPlaySmoothlyWithRandom = native.audio?.BgmPlaySmoothlyWithRandom;
    const origBgmFadeOut = native.audio?.BgmFadeOut;
    const RESULT_FALLBACK_BGM = 'shikiichi-made-mousukoshi';
    let roundBgmTrack = null;
    const toResultTrack = (track) =>
      track && (track === roundBgmTrack || track === 'shiroi-hyoutan') ? RESULT_FALLBACK_BGM : track;
    let bgmDeferredWrapped = false;
    const ensureResultBgmDeferred = () => {
      if ((!shouldDeferResultBgm && !shouldMuteInterRoundBgm) || bgmDeferredWrapped || !native.audio) return;
      bgmDeferredWrapped = true;
      try { roundBgmTrack = native.audio.BgmGetCurrent?.() ?? null; } catch { }
      if (typeof origBgmPlaySmoothly === 'function') {
        native.audio.BgmPlaySmoothly = (track) => {
          deferredResultBgm = toResultTrack(track);
          deferredResultBgmIsRandom = false;
        };
      }
      if (shouldMuteInterRoundBgm && typeof origBgmFadeOut === 'function') {
        native.audio.BgmFadeOut = () => { };
      }
      if (typeof origBgmPlaySmoothlyWithRandom === 'function') {
        native.audio.BgmPlaySmoothlyWithRandom = (track) => {
          deferredResultBgm = toResultTrack(track);
          deferredResultBgmIsRandom = true;
        };
      }
    };
    const restoreResultBgm = () => {
      if (!bgmDeferredWrapped || !native.audio) return;
      if (typeof origBgmPlaySmoothly === 'function') {
        native.audio.BgmPlaySmoothly = origBgmPlaySmoothly;
      }
      if (typeof origBgmPlaySmoothlyWithRandom === 'function') {
        native.audio.BgmPlaySmoothlyWithRandom = origBgmPlaySmoothlyWithRandom;
      }
      if (typeof origBgmFadeOut === 'function') {
        native.audio.BgmFadeOut = origBgmFadeOut;
      }
      bgmDeferredWrapped = false;
    };

    let started = false;
    let roundFinished = false;
    let simulationSteps = 0;
    let clipAudioStart = null;
    let playStartSimStep = -1;
    let forfeitEndQueued = false;
    let forfeitInfo = null;
    if (!singleplayer && roundIsForfeit && parsedForfeitMeta) {
      try {
        const rdList = parsedForfeitMeta?.replay?.rounds || parsedForfeitMeta?.rounds || [];
        const curRd = rdList[roundNum - 1];
        const entries = Array.isArray(curRd) ? curRd : curRd ? [curRd] : [];
        const usersArr = Array.isArray(parsedForfeitMeta?.users) ? parsedForfeitMeta.users : [];
        const lbArr = Array.isArray(parsedForfeitMeta?.replay?.leaderboard) ? parsedForfeitMeta.replay.leaderboard : [];
        const findMeta = (nameUpper, fallbackIdx) => {
          const ent = entries.find((x) => (x?.username || '').toUpperCase() === nameUpper) || entries[fallbackIdx] || {};
          const lb =
            lbArr.find((x) => (x?.username || '').toUpperCase() === nameUpper) ||
            (ent?.id && lbArr.find((x) => x?.id === ent.id)) ||
            lbArr[fallbackIdx] ||
            {};
          const targetId = lb.id || ent.id || '';
          const u =
            (targetId && usersArr.find((x) => (x?.id || x?._id) === targetId)) ||
            usersArr.find((x) => (x?.username || '').toUpperCase() === nameUpper) ||
            usersArr[fallbackIdx] ||
            {};
          const evs = ent?.replay?.events || [];
          const endEv = evs.find((ev) => ev?.type === 'end');
          const rsn = ent?.replay?.results?.gameoverreason || endEv?.data?.gameoverreason || '';
          const disconnected = ent?.active === false || lb?.active === false || rsn === 'disconnect' || rsn === 'forfeit';
          return {
            id: u.id || u._id || lb.id || ent.id || '',
            username: (u.username || lb.username || ent.username || nameUpper || '').toUpperCase(),
            avatarRevision: u.avatar_revision ?? null,
            role: u.role || '',
            active: !disconnected,
            reason: rsn,
          };
        };
        const p1NameUpper = (scoreboard?.p1Name || entries[0]?.username || '').toUpperCase();
        const p2NameUpper = (scoreboard?.p2Name || entries[1]?.username || '').toUpperCase();
        const curScores = scoreboard?.perRound?.[roundNum - 1] || { s1: 0, s2: 0 };
        const nextScores = scoreboard?.perRound?.[roundNum] || null;
        const afterS1 = isFinalRound && scoreboard?.final ? scoreboard.final.s1 : (nextScores ? nextScores.s1 : curScores.s1);
        const afterS2 = isFinalRound && scoreboard?.final ? scoreboard.final.s2 : (nextScores ? nextScores.s2 : curScores.s2);
        const beforeS1 = curScores.s1;
        const beforeS2 = curScores.s2;
        forfeitInfo = {
          p1: findMeta(p1NameUpper, 0),
          p2: findMeta(p2NameUpper, 1),
          beforeS1,
          beforeS2,
          afterS1,
          afterS2,
          reason: roundForfeitReason || 'disconnect',
        };
      } catch { }
    }

    for (let i = 0; i < maxFramesPerRound; i++) {
      if (clip && window.__clipAbort) throw new Error('clip aborted');
      if (clip && i / fps >= clip.startSec + clip.durSec) {
        roundFinished = true;
        break;
      }
      // Simulate game at fixed 60 Hz
      const targetStep = Math.round(((i + 1) * 60) / fps);
      while (simulationSteps < targetStep) {
        window.__timeline.step(1000 / 60);
        simulationSteps++;
        totalSimFrames++;
      }

      const games = singleplayer ? null : native.games;
      const rt = document.getElementById('replaytools');
      const replayEl = document.getElementById('replay');
      if (
        (!rt || !rt.classList.contains('hidden')) &&
        ((games && games.length > 0) || (rt && !rt.classList.contains('disabled')))
      ) {
        started = true;
      }

      const replayClosed = (rt && rt.classList.contains('hidden')) || (replayEl && replayEl.classList.contains('hidden'));
      if (started && replayClosed) {
        // Last round with winner screen: let the surviving board finish fading out first
        if (shouldShowWinnerScreen) {
          if (roundEndFrame < 0) roundEndFrame = i;
          const waited = (i - roundEndFrame) / fps;
          if (waited < 3.5 && boardsStillShowing()) {
            // keep capturing
          } else {
            roundFinished = true;
            break;
          }
        } else {
          roundFinished = true;
          break;
        }
      }

      if (rt && !rt.classList.contains('disabled')) {
        rtWasEnabled = true;
        if (playStartSimStep < 0) playStartSimStep = simulationSteps;
        if (customBgmStartFrame === null) customBgmStartFrame = encodedCount;
      }
      // Forfeit/disconnect rounds: end promptly after the final replay frame instead of freezing on
      // TETR.IO's 10s winner timeout or waiting until maxFramesPerRound.
      const useForfeitSequence = Boolean(
        roundIsForfeit && !clip && !singleplayer && forfeitInfo
      );
      const forfeitReachedEnd =
        roundIsForfeit &&
        playStartSimStep >= 0 &&
        (simulationSteps - playStartSimStep) >= roundLastFrame + 30;
      if (useForfeitSequence && (forfeitReachedEnd || (rtWasEnabled && rt?.classList.contains('disabled')))) {
        if (!forfeitEndQueued) {
          forfeitEndQueued = true;
          roundFinished = true;
          break;
        }
      }
      if (koFrame < 0 && ((rtWasEnabled && rt?.classList.contains('disabled')) || (!useForfeitSequence && forfeitReachedEnd))) {
        koFrame = i;
        if (isLastChosen) window.__trdrBgmAfterGame = true;
        // last round: the music fades out on the KO (0.5 s), TETR.IO's BGM and custom BGM alike.
        // Not Zenith: its music ends itself with the ending of the part that's playing (every floor,
        // normal / reversed / expert), which TETR.IO starts when the run is over
        if (isLastChosen && !clip && !isZenith && (shouldShowWinnerScreen || shouldShowResultScreen)) {
          try { (origBgmFadeOut || native.audio?.BgmFadeOut)?.call(native.audio, 0.5); } catch { }
          customBgmEndFrame = encodedCount + Math.round(0.5 * fps);
        } else if (isZenith && bgmMode === 'custom' && qpHasCustomBgm && !clip && customBgmEndFrame === null) {
          customBgmEndFrame = encodedCount + Math.round(0.5 * fps);
        }
      }
      if (!useForfeitSequence && roundIsForfeit && koFrame >= 0 && (i - koFrame) / fps >= 2.0) {
        roundFinished = true;
        break;
      }
      if (autoNext && rtWasEnabled && rt?.classList.contains('disabled') && !nextCountdownSet) {
        // round ended: hand the next round its countdown setting
        window.__enableReplayCountdown = isZenith ? false : Boolean(countdown);
        nextCountdownSet = true;
      }

      if (!singleplayer && started && dataReplayEl) {
        const curSpans = [...dataReplayEl.querySelectorAll(':scope > span')].map((el) => el.textContent);
        const curRound = Number(curSpans[2] || dataReplayEl.textContent?.match(/round\s+(\d+)/i)?.[1] || roundNum);
        if (curRound !== roundNum) {
          if (autoNext && curRound === roundNum + 1) window.__trdrAutoNextInto = curRound;
          roundFinished = true;
          break;
        }
      }

      if ((shouldDeferResultBgm || shouldMuteInterRoundBgm) && started && (!rt || (!rt.classList.contains('disabled') && !rt.classList.contains('hidden')))) {
        ensureResultBgmDeferred();
      }

      // Let microtasks settle deterministically and wait for any newly triggered BGM fetch/decode
      for (let s = 0; s < 2; s++) await Promise.resolve();
      for (let pass = 0; pass < 3 && window.__offlineBgmJobs?.size; pass++) {
        await Promise.allSettled([...window.__offlineBgmJobs]);
        try { native.audio?.BgmDynUpdate?.(); } catch { }
        for (let s = 0; s < 2; s++) await Promise.resolve();
      }

      if (window.__zenithPres?._panelSoil?.darkover) {
        // Quick Play: TETR.IO shades the tower between 80% dark and none. The slider runs linearly across
        // that range: 0% = 80% dark (TETR.IO's darkest), 100% = no shade (TETR.IO's brightest).
        const bgSetting = Number(native.settings?.video?.background ?? bgOpacity / 100);
        const bgFrac = Math.max(0, Math.min(1, Number.isFinite(bgSetting) ? bgSetting : 1));
        window.__zenithPres._panelSoil.darkover.alpha = 0.8 * (1 - bgFrac);
      }

      if (i < 60) {
        await waitForTextures(8000);
      }

      if (clip) {
        // Fast-forward (simulate only) until the clip starts
        if (i / fps < clip.startSec) {
          if (i % 60 === 0) {
            bridge.sendProgress({
              stage: `Seeking to preview clip (${(i / fps).toFixed(0)}s / ${clip.startSec.toFixed(0)}s)`,
              progress: 0.1 + 0.4 * Math.min(1, i / fps / Math.max(1, clip.startSec)),
            });
            await window.__timeline.yield();
          }
          // Pre-roll: draw the last 2 s before the clip (not encoded), so effects held back
          // while fast-forwarding play out here instead of bursting on the clip's first frame
          if (i / fps >= clip.startSec - 2) {
            try {
              centerGameplayStage();
              native.app.renderer.clear();
              native.app.renderer.render(native.app.stage);
              if (native.foreground?.view && native.foreground.view.width > 0) {
                native.foreground.renderer.clear();
                native.foreground.renderer.render(native.foreground.stage);
              }
            } catch { }
          }
          continue;
        }
        if (clipAudioStart === null) {
          clipAudioStart = audioStartSec + i / fps;
          await waitForTextures(4000);
        }
      }

      // Layout Editor live engine snapshot: freeze right at this mid-game frame and return a crisp frame + live element bounds!
      if (clip?.snapshot) {
        if (clip.blankBoard) {
          // On Blank Board preview: keep the well spotless (hide falling/ghost) and spawn crisp sample callouts
          // so the user can clearly see & position B2B and Action Text alongside every counter & board element!
          for (const b of getLiveBoards()) {
            try {
              const falling = b.elements?.get?.('falling');
              if (falling?.falling) falling.falling.visible = false;
              const b2bEl = b.elements?.get?.('b2b');
              if (b2bEl && !b2bEl.text) {
                b2bEl.create(4);
                if (b2bEl.text) b2bEl.text.alpha = 1;
                if (b2bEl.spr) b2bEl.spr.alpha = 1;
              }
              const tspinFx = b.effects?.get?.('tspin');
              if (tspinFx && !tspinFx.text) {
                tspinFx.create('T-SPIN');
                if (tspinFx.text) tspinFx.text.alpha = 1;
              }
              const clearFx = b.effects?.get?.('clear');
              if (clearFx && !clearFx.text) {
                clearFx.create('DOUBLE');
                if (clearFx.text) clearFx.text.alpha = 1;
              }
              const comboFx = b.effects?.get?.('combo');
              if (comboFx && !comboFx.text) {
                comboFx.create('2 COMBO');
                if (comboFx.text) comboFx.text.alpha = 1;
              }
            } catch { }
          }
        }
        const renderSnapshotFrame = (nextOpts = {}) => {
          if ('hudLayout' in nextOpts) activeHudLayout = nextOpts.hudLayout;
          if ('showScoreboard' in nextOpts) activeShowScoreboard = Boolean(nextOpts.showScoreboard);
          if ('showNowPlaying' in nextOpts) activeShowNowPlaying = Boolean(nextOpts.showNowPlaying);
          if ('showProfile' in nextOpts) activeShowProfile = Boolean(nextOpts.showProfile);
          if (nextOpts.video && native.settings?.video) {
            const zoomChanged = nextOpts.video.zoom !== undefined && nextOpts.video.zoom !== native.settings.video.zoom;
            try { Object.assign(native.settings.video, nextOpts.video); } catch { }
            try { window.__trdrApplySettings?.(); } catch { }
            try { window.__trdrRebuildFilters?.(); } catch { }
            if (zoomChanged) {
              try { window.dispatchEvent(new Event('resize')); } catch { }
            }
          }
          if (window.__zenithPres?._panelSoil?.darkover) {
            const bgSetting = Number(native.settings?.video?.background ?? bgOpacity / 100);
            const bgFrac = Math.max(0, Math.min(1, Number.isFinite(bgSetting) ? bgSetting : 1));
            window.__zenithPres._panelSoil.darkover.alpha = 0.8 * (1 - bgFrac);
          }

          centerGameplayStage();
          native.app.renderer.clear();
          native.app.renderer.render(native.app.stage);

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

          if (activeShowScoreboard && scoreboard && !singleplayer) {
            const scores = scoreboard.perRound?.[roundNum - 1] || { s1: 0, s2: 0 };
            drawMatchScoreboard({ s1: scores.s1, s2: scores.s2, flashSide: 0, offsetY: 0, alpha: 1 });
          }

          if (activeShowProfile && loadedProfiles.some(Boolean)) {
            const baseScale = height / 1080;
            const isTwo = !singleplayer && loadedProfiles[1];
            const marginX = Math.round(32 * baseScale);
            const drawSnapProf = (prof, side) => {
              if (!prof || !prof.cardImg) return;
              const pCfg = side === 1 && activeHudLayout?.profile2 ? activeHudLayout.profile2 : activeHudLayout?.profile;
              const pOpacityRaw = Number(pCfg?.opacity);
              const pOpacity = Number.isFinite(pOpacityRaw) ? Math.max(0, Math.min(1, pOpacityRaw)) : 1;
              if (pOpacity <= 0) return;
              const pScale = Math.max(0.5, Math.min(1.5, Number(pCfg?.scale) || 1));
              const pDxRaw = Number(pCfg?.dx) || 0;
              const pDyRaw = Number(pCfg?.dy) || 0;
              const pDx = pDxRaw * baseScale;
              const pDy = pDyRaw * baseScale;
              const scale = baseScale * pScale;
              const maxW = Math.round((isTwo ? 640 : 740) * scale);
              const maxH = Math.round((isTwo ? 380 : 420) * scale);
              const imgW = prof.cardImg.naturalWidth || prof.cardImg.width || maxW;
              const imgH = prof.cardImg.naturalHeight || prof.cardImg.height || Math.round(maxW * 0.45);
              const fit = Math.min(maxW / imgW, maxH / imgH);
              const drawW = Math.round(imgW * fit);
              const drawH = Math.round(imgH * fit);
              const topBlend = Math.max(0, Math.min(1, -pDyRaw / 500));
              const bottomAnchoredY = height - drawH - 28 * baseScale + pDy;
              const topAnchoredY = (1080 - (isTwo ? 240 : 280) * pScale - 28 + pDyRaw) * baseScale;
              const rawCardY = bottomAnchoredY * (1 - topBlend) + topAnchoredY * topBlend;
              const minY = Math.round(16 * baseScale);
              const maxY = Math.max(minY, Math.round(height - drawH - 16 * baseScale));
              const cardY = Math.max(minY, Math.min(maxY, Math.round(rawCardY)));
              const isRight = side === 1;
              const baseX = isTwo
                ? (isRight ? width - marginX - drawW : marginX) + pDx
                : Math.round((width - drawW) / 2 + pDx);
              ctx.save();
              ctx.globalAlpha = pOpacity;
              ctx.drawImage(prof.cardImg, baseX, cardY, drawW, drawH);
              ctx.restore();
            };
            drawSnapProf(loadedProfiles[0], 0);
            if (isTwo) drawSnapProf(loadedProfiles[1], 1);
          }

          if (activeShowNowPlaying) {
            const savedNp = { ...npState };
            if (!npState.active || !npState.text) {
              npState = {
                ...npState,
                active: true,
                text: npState.text || 'NOW PLAYING - TETR.IO BGM',
                jpText: '',
                showStartSec: -1,
                fadeStartSec: -1,
              };
            } else {
              npState.showStartSec = -1;
              npState.fadeStartSec = -1;
            }
            drawNowPlayingToast(true);
            npState = savedNp;
          }

          const { activeElements, elementBounds, inspectorBoxes } = collectLayoutElementBounds();
          return {
            dataUrl: canvas.toDataURL('image/jpeg', 0.9),
            width,
            height,
            singleplayer: Boolean(singleplayer),
            isZenith: Boolean(isZenith),
            blankBoard: Boolean(clip.blankBoard),
            activeElements,
            elementBounds,
            inspectorBoxes,
          };
        };

        window.__layoutSnapCtx = { renderFrame: renderSnapshotFrame };
        return renderSnapshotFrame();
      }

      // Round Score Screen: SS_START after the KO, drawn over the live game (the replay waits for it to finish)
      if (
        roundScreen && autoNext && !isFinalRound && !clip && !singleplayer && scoreboard &&
        !roundScreenDone && koFrame >= 0 && (i - koFrame) / fps >= SS_START
      ) {
        roundScreenDone = true;
        roundScoreRun = await startRoundScore(roundNum);
        roundScoreRun.startI = i;
        // the next round's boards come in without TETR.IO's board-appear whoosh
        window.__trdrMuteSfx.add('boardappear');
        // and nothing but the countdown while the next round's boards come in (it starts about 4.9 s from now)
        // after a score screen the boards settle for a moment before the countdown, like a live match
        window.__trdrPrecountdown = 1033;
        window.__trdrMuteWindow = [window.__timeline.seconds + 4.75, window.__timeline.seconds + 6.6];
        skipRoundFlash = true;
      }

      // Render Pixi stage to WebGL canvas synchronously (with clearBeforeRender = true)
      centerGameplayStage();
      native.app.renderer.clear();
      native.app.renderer.render(native.app.stage);

      {
        // black base under the canvas
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
      }
      if (window.__zenithPres) {
        ctx.save();
        ctx.filter = 'brightness(1.62)';
      }
      ctx.drawImage(
        native.app.view,
        0,
        0,
        native.app.view.width,
        native.app.view.height,
        0,
        0,
        width,
        height
      );
      if (window.__zenithPres) {
        ctx.restore();
      }
      if (native.foreground?.view && native.foreground.view.width > 0) {
        native.foreground.renderer.clear();
        native.foreground.renderer.render(native.foreground.stage);
        ctx.drawImage(
          native.foreground.view,
          0,
          0,
          native.foreground.view.width,
          native.foreground.view.height,
          0,
          0,
          width,
          height
        );
      }

      if (showScoreboard && scoreboard && !singleplayer) {
        const prevScores = roundNum >= 2 ? scoreboard.perRound?.[roundNum - 2] : null;
        const scores = scoreboard.perRound?.[roundNum - 1] || { s1: 0, s2: 0 };
        const scoredSide = prevScores ? (scores.s1 > prevScores.s1 ? 1 : scores.s2 > prevScores.s2 ? 2 : 0) : 0;
        // Last round: show the final score 1 s after the KO, like a normal round change
        const sinceKo = koFrame >= 0 ? (i - koFrame) / fps : -1;
        // Slide top scoreboard up smoothly when Round Score Screen appears, and glide back down when it finishes
        let sbOffsetY = 0;
        let sbAlpha = 1;
        if (roundScoreRun) {
          const tRs = (i - roundScoreRun.startI) / fps;
          const hk = height / 1080;
          const hideY = -140 * hk;
          const easeInOutSine = (u) => -(Math.cos(Math.PI * Math.max(0, Math.min(1, u))) - 1) / 2;
          const easeInOutCubic = (u) => {
            const c = Math.max(0, Math.min(1, u));
            return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
          };
          const easeOutQuart = (u) => 1 - Math.pow(1 - Math.max(0, Math.min(1, u)), 4);
          if (tRs >= 0 && tRs < 0.65) {
            const u = tRs / 0.65;
            sbOffsetY = hideY * easeInOutCubic(u);
            sbAlpha = 1 - easeInOutSine(u);
          } else if (tRs >= 0.65 && tRs < 4.25) {
            sbOffsetY = hideY;
            sbAlpha = 0;
          } else if (tRs >= 4.25 && tRs < 5.0) {
            const u = (tRs - 4.25) / 0.75;
            sbOffsetY = hideY * (1 - easeOutQuart(u));
            sbAlpha = easeInOutSine(u);
          }
        }
        if (shouldShowWinnerScreen && scoreboard.final && sinceKo >= 1) {
          finalFlashOffset = sinceKo - 1 + 1 / fps;
          drawMatchScoreboard({
            s1: scoreboard.final.s1,
            s2: scoreboard.final.s2,
            flashSide: scoreboard.final.winnerSide,
            flashElapsedSec: sinceKo - 1,
            offsetY: sbOffsetY,
            alpha: sbAlpha,
          });
        } else if (roundScreen && autoNext && !isFinalRound && !clip && koFrame >= 0 && sinceKo >= SS_START) {
          // Round Score Screen: the bar shows the new score as soon as the score screen appears (no flash)
          const nx = scoreboard.perRound?.[roundNum] || scores;
          drawMatchScoreboard({ s1: nx.s1, s2: nx.s2, flashSide: 0, offsetY: sbOffsetY, alpha: sbAlpha });
        } else {
          drawMatchScoreboard({
            s1: scores.s1,
            s2: scores.s2,
            // Flash only when the previous round was rendered right before this one: a render that starts
            // mid-match (or jumps over rounds) shows the score as it stands, without a flash
            flashSide: skipFlashThisRound || targetRounds[rIdx - 1] !== roundNum - 1 ? 0 : scoredSide,
            flashElapsedSec: i / fps,
            offsetY: sbOffsetY,
            alpha: sbAlpha,
          });
        }
      }

      if (showHeader) {
        const spans = dataReplayEl
          ? [...dataReplayEl.querySelectorAll(':scope > span')].map((el) => el.textContent)
          : [];
        const label = singleplayer
          ? spans.filter(Boolean).join(' · ')
          : `${spans[0] || ''} VS ${spans[1] || ''} · ROUND ${roundNum} / ${roundCount}`;
        ctx.fillStyle = '#080808dd';
        ctx.fillRect(0, 0, width, height * 0.055);
        ctx.fillStyle = '#ff8a00';
        ctx.font = `bold ${Math.round(height * 0.028)}px ${font}`;
        ctx.fillText('TETR.IO', width * 0.02, height * 0.038);
        ctx.fillStyle = '#ffffff';
        ctx.font = `${Math.round(height * 0.024)}px ${font}`;
        ctx.fillText(label, width * 0.13, height * 0.036);
      }

      // Opening player profile card overlay (Round 1: 0.45s -> 4.45s, 4s duration after fade-in)
      const profSec = i / fps;
      if (rIdx === 0 && profSec >= 0.45 && profSec <= 4.45 && loadedProfiles.some(Boolean)) {
        const easeOut = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
        let alpha = 1;
        let slideFrac = 0;
        if (profSec < 0.8) {
          const u = easeOut((profSec - 0.45) / 0.35);
          alpha = u;
          slideFrac = 1 - u;
        } else if (profSec > 4.1) {
          const u = easeOut((profSec - 4.1) / 0.35);
          alpha = 1 - u;
          slideFrac = u;
        }

        const baseScale = height / 1080;
        const isTwo = !singleplayer && loadedProfiles[1];
        const marginX = Math.round(32 * baseScale);

        const drawProfileCard = (prof, side) => {
          if (!prof || !prof.cardImg) return;
          const pCfg = side === 1 && activeHudLayout?.profile2 ? activeHudLayout.profile2 : activeHudLayout?.profile;
          const pOpacityRaw = Number(pCfg?.opacity);
          const pOpacity = Number.isFinite(pOpacityRaw) ? Math.max(0, Math.min(1, pOpacityRaw)) : 1;
          if (pOpacity <= 0) return;
          const pScale = Math.max(0.5, Math.min(1.5, Number(pCfg?.scale) || 1));
          const pDxRaw = Number(pCfg?.dx) || 0;
          const pDyRaw = Number(pCfg?.dy) || 0;
          const pDx = pDxRaw * baseScale;
          const pDy = pDyRaw * baseScale;
          const scale = baseScale * pScale;
          const maxW = Math.round((isTwo ? 640 : 740) * scale);
          const maxH = Math.round((isTwo ? 380 : 420) * scale);
          const imgW = prof.cardImg.naturalWidth || prof.cardImg.width || maxW;
          const imgH = prof.cardImg.naturalHeight || prof.cardImg.height || Math.round(maxW * 0.45);
          const fit = Math.min(maxW / imgW, maxH / imgH);
          const drawW = Math.round(imgW * fit);
          const drawH = Math.round(imgH * fit);
          // Blend from bottom-aligned (dy = 0) to top-aligned when dragged up so P1 & P2 align evenly and never clip at the top
          const topBlend = Math.max(0, Math.min(1, -pDyRaw / 500));
          const bottomAnchoredY = height - drawH - 28 * baseScale + pDy;
          const topAnchoredY = (1080 - (isTwo ? 240 : 280) * pScale - 28 + pDyRaw) * baseScale;
          const rawCardY = bottomAnchoredY * (1 - topBlend) + topAnchoredY * topBlend;
          const minY = Math.round(16 * baseScale);
          const maxY = Math.max(minY, Math.round(height - drawH - 16 * baseScale));
          const cardY = Math.max(minY, Math.min(maxY, Math.round(rawCardY)));
          const isRight = side === 1;
          const baseX = isTwo
            ? (isRight ? width - marginX - drawW : marginX) + pDx
            : Math.round((width - drawW) / 2 + pDx);
          const offsetX = isTwo
            ? (isRight ? 1 : -1) * Math.round(70 * scale * slideFrac)
            : 0;
          const offsetY = isTwo ? 0 : Math.round(50 * scale * slideFrac);

          ctx.save();
          ctx.globalAlpha = alpha * pOpacity;
          ctx.drawImage(prof.cardImg, baseX + offsetX, cardY + offsetY, drawW, drawH);
          ctx.restore();
        };

        drawProfileCard(loadedProfiles[0], 0);
        if (isTwo) {
          drawProfileCard(loadedProfiles[1], 1);
        }
      }

      // TETR.IO shout overlays: "FINISH" when a round completes, "GAME!" when the match ends
      // Drawn before Round Score Screen so FINISH sits behind it.
      if (showFinishGame && koFrame >= 0) {
        const sinceKo = (i - koFrame) / fps;
        const isMatchEnd = !singleplayer && isFinalRound;
        const shoutText = isMatchEnd ? 'GAME!' : 'FINISH';
        const shoutDur = isMatchEnd ? 3.0 : 5.0;
        if (sinceKo >= 0 && sinceKo < shoutDur) {
          const pRaw = sinceKo / shoutDur;
          // CSS ease-out approximation
          const p = 1 - Math.pow(1 - Math.max(0, Math.min(1, pRaw)), 2.2);
          let alpha, sc, bright;
          if (p <= 0.1) {
            const u = p / 0.1;
            alpha = u;
            sc = 1 + 0.3 * u;
            bright = 4 - 2.5 * u;
          } else {
            const u = (p - 0.1) / 0.9;
            alpha = 1 - u;
            sc = 1.3 - 0.2 * u;
            bright = 1.5 - 0.5 * u;
          }
          if (alpha > 0.005) {
            const fontSize = Math.round(isMatchEnd ? width * 0.08 : height * 0.09);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(width / 2, height / 2);
            ctx.scale(sc, sc);
            ctx.font = `900 ${fontSize}px ${font}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (bright > 1.05) ctx.filter = `brightness(${Math.min(bright, 2.2).toFixed(2)})`;
            ctx.shadowColor = '#ffa200';
            ctx.shadowBlur = Math.round(32 * (height / 1080));
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;
            ctx.lineWidth = Math.max(2, fontSize * 0.04);
            ctx.strokeStyle = '#ffff00';
            ctx.fillStyle = '#ffa200';
            ctx.strokeText(shoutText, 0, 0);
            ctx.fillText(shoutText, 0, 0);
            ctx.restore();
          }
        }
      }

      if (roundScoreRun) {
        const t = (i - roundScoreRun.startI) / fps;
        if (t < 5) drawRoundScoreFrame(roundScoreRun, t);
      }

      // Fade in at the start of the video (Round 1: 0s -> 0.45s)
      if (rIdx === 0) {
        const fadeSec = i / fps;
        if (fadeSec < 0.45) {
          const alpha = 1 - Math.pow(Math.min(1, fadeSec / 0.45), 0.7);
          if (alpha > 0.005) {
            ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
            ctx.fillRect(0, 0, width, height);
          }
        }
      }

      drawNowPlayingToast();

      await emitFrame();

      const previewInterval = Math.max(10, Math.round(fps / 4));
      if (i % previewInterval === 0) {
        const elapsedWall = (window.__timeline.wallNow() - wallStart) / 1000;
        const renderedSec = encodedCount / fps;
        previewCtx.drawImage(canvas, 0, 0, 320, 180);
        const previewDataUrl = previewCanvas.toDataURL('image/jpeg', 0.65);
        bridge.sendProgress({
          stage: `Rendering round ${roundNum}/${roundCount} (${renderedSec.toFixed(1)}s)`,
          progress: videoProgress(),
          renderedSeconds: renderedSec,
          frame: encodedCount,
          speed: elapsedWall > 0.1 ? renderedSec / elapsedWall : 0,
          round: roundNum,
          totalRounds: roundCount,
          previewDataUrl,
        });
        await window.__timeline.yield();
      }
    }

    const rangeAudioStart = clipAudioStart !== null ? clipAudioStart : audioStartSec;
    const audioEndSec = rangeAudioStart + (encodedCount - roundStartFrame) / fps;
    if (clip && encodedCount === roundStartFrame) {
      throw new Error('Preview clip starts after the round ends.');
    }
    if (!roundFinished) finishedAll = false;
    // Note: roundRanges.push() runs AFTER the forfeitEndQueued block so Phase 1 (board anim)
    // and Phase 2 (#waitstate) are included in this round's audio/video window instead of
    // shifting all subsequent rounds' audio earlier by 2.2s–6.0s.

    // Forfeit/disconnect end sequence:
    // 1) Play end-of-round board animation (winner zooms big & fades out, loser drops down)
    // 2) Mid-match disconnect (!isFinalRound): show TETR.IO's built-in #waitstate ("MATCH SUSPENDED") then advance
    // 3) Final-round disconnect (isFinalRound): skip #waitstate and go straight to Winner / Result Screen
    if (forfeitEndQueued && forfeitInfo && !clip && !singleplayer) {
      // Stop TETR.IO's auto-next & pause live replay immediately so next round never starts during #waitstate
      try {
        document.getElementById('replaytools_button_nextround')?.classList.remove('active');
        const playBtn = document.getElementById('replaytools_button_playpause');
        const rtEl = document.getElementById('replaytools');
        if (playBtn && rtEl && !rtEl.classList.contains('disabled') && playBtn.innerHTML !== 'ǣ') {
          playBtn.click();
        }
      } catch { }
      if (!isFinalRound) {
        ensureResultBgmDeferred();
        try { (origBgmFadeOut || native.audio?.BgmFadeOut)?.call(native.audio, 0.4); } catch { }
      }
      // Also mute stray gameplay SFX during the suspend sequence while keeping forfeit SFX audible
      const prevMuteWin = window.__trdrMuteWindow;
      window.__trdrMuteWindow = null;

      const cubicBezier = (x1, y1, x2, y2) => (t) => {
        const u = Math.max(0, Math.min(1, t));
        if (u <= 0 || u >= 1) return u;
        let lo = 0;
        let hi = 1;
        for (let k = 0; k < 20; k++) {
          const mid = (lo + hi) / 2;
          const bx = 3 * (1 - mid) * (1 - mid) * mid * x1 + 3 * (1 - mid) * mid * mid * x2 + mid * mid * mid;
          if (bx < u) lo = mid;
          else hi = mid;
        }
        const m = (lo + hi) / 2;
        return 3 * (1 - m) * (1 - m) * m * y1 + 3 * (1 - m) * m * m * y2 + m * m * m;
      };
      const easeWinner = cubicBezier(0.1, 0.16, 0.94, 0.06);
      const easeLoser = cubicBezier(0.37, 0.06, 0.75, 0.56);

      const winnerSide =
        forfeitInfo.p1.active && !forfeitInfo.p2.active
          ? 1
          : forfeitInfo.p2.active && !forfeitInfo.p1.active
            ? 2
            : forfeitInfo.afterS1 >= forfeitInfo.afterS2
              ? 1
              : 2;

      const snapshotForfeitBoards = () => {
        const items = [];
        const stage = native.app?.stage;
        if (!stage) return items;
        const layers = [];
        const visit = (node, depth) => {
          if (!node?.children || depth > 3) return;
          for (const c of node.children) {
            if (c && (c.name === 'gSceneBG' || c.name === 'gSceneFG')) layers.push(c);
            else visit(c, depth + 1);
          }
        };
        visit(stage, 0);
        const gen = window.__trdrBoardGen || 0;
        const seen = window.__trdrBoardSeen;
        for (const layer of layers) {
          let boards = layer.children.filter((c) => c && !c.destroyed && c.visible);
          if (seen) {
            const cur = boards.filter((b) => seen.get(b) === gen);
            if (cur.length >= 2) boards = cur;
          }
          if (boards.length < 2) continue;
          const b0 = boards.map((node) => {
            const bnd = node.getBounds?.();
            const cx = bnd ? bnd.x + bnd.width / 2 : node.x;
            return { node, bnd, cx };
          });
          b0.sort((a, b) => a.cx - b.cx);
          b0.slice(0, 2).forEach((entry, idx) => {
            const n = entry.node;
            let lcx = n.x;
            let lcy = n.y;
            if (entry.bnd && n.parent?.toLocal) {
              try {
                const pt = n.parent.toLocal({
                  x: entry.bnd.x + entry.bnd.width / 2,
                  y: entry.bnd.y + entry.bnd.height / 2,
                });
                lcx = pt.x;
                lcy = pt.y;
              } catch { }
            }
            items.push({
              node: n,
              side: idx === 0 ? 1 : 2,
              x0: n.x,
              y0: n.y,
              sx0: n.scale?.x ?? 1,
              sy0: n.scale?.y ?? 1,
              a0: n.alpha ?? 1,
              r0: n.rotation ?? 0,
              lcx,
              lcy,
              dropDist: Math.max(height * 1.15, (entry.bnd?.height || height * 0.7) * 1.8),
            });
          });
        }
        return items;
      };

      const boardItems = snapshotForfeitBoards();
      const applyBoardAnim = (tSec) => {
        const winP = easeWinner(Math.min(1, Math.max(0, tSec / 2.2)));
        const loseDelay = 0.2;
        const loseP = easeLoser(Math.min(1, Math.max(0, (tSec - loseDelay) / 1.0)));
        const tiltDir = winnerSide === 1 ? 1 : -1;
        for (const it of boardItems) {
          const n = it.node;
          if (!n || n.destroyed) continue;
          if (it.side === winnerSide) {
            const s = 1 + 1.0 * winP;
            n.scale?.set?.(it.sx0 * s, it.sy0 * s);
            n.x = it.lcx - (it.lcx - it.x0) * s;
            n.y = it.lcy - (it.lcy - it.y0) * s;
            n.alpha = it.a0 * (1 - winP);
          } else {
            n.y = it.y0 + it.dropDist * loseP;
            n.rotation = it.r0 + 0.3 * tiltDir * loseP;
          }
        }
      };

      // Phase 1: Board animation (winner zooms out & fades, loser drops) + GAME! / FINISH shout
      const boardAnimDur = isFinalRound ? 2.4 : 2.2;
      const shoutDur = isFinalRound ? 2.4 : 2.0;
      const boardAnimFrames = Math.round(fps * boardAnimDur);
      let baSimSteps = 0;

      if (isLastChosen) window.__trdrBgmAfterGame = true;
      try {
        native.audio?.SePlay?.('topout');
        native.audio?.SePlay?.('finish');
        if (isLastChosen && !isZenith && (shouldShowWinnerScreen || shouldShowResultScreen)) {
          (origBgmFadeOut || native.audio?.BgmFadeOut)?.call(native.audio, 0.5);
        }
      } catch { }
      if (isLastChosen && (shouldShowWinnerScreen || shouldShowResultScreen) && customBgmEndFrame === null) {
        customBgmEndFrame = encodedCount + Math.round(0.5 * fps);
      }

      const renderStageAndScore = (tSb, useFinalScore, skipScore = false) => {
        centerGameplayStage();
        native.app.renderer.clear();
        native.app.renderer.render(native.app.stage);
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(native.app.view, 0, 0, native.app.view.width, native.app.view.height, 0, 0, width, height);
        if (native.foreground?.view && native.foreground.view.width > 0) {
          native.foreground.renderer.clear();
          native.foreground.renderer.render(native.foreground.stage);
          ctx.drawImage(native.foreground.view, 0, 0, native.foreground.view.width, native.foreground.view.height, 0, 0, width, height);
        }
        if (!skipScore && showScoreboard && scoreboard) {
          if (useFinalScore && scoreboard.final) {
            finalFlashOffset = tSb + 1 / fps;
            drawMatchScoreboard({
              s1: forfeitInfo.afterS1,
              s2: forfeitInfo.afterS2,
              flashSide: scoreboard.final.winnerSide,
              flashElapsedSec: tSb,
            });
          } else {
            const curScores = scoreboard.perRound?.[roundNum - 1] || { s1: forfeitInfo.beforeS1, s2: forfeitInfo.beforeS2 };
            drawMatchScoreboard({
              s1: curScores.s1,
              s2: curScores.s2,
              flashSide: 0,
            });
          }
        }
      };

      const drawEndShout = (sinceEnd) => {
        if (!showFinishGame || sinceEnd < 0 || sinceEnd >= shoutDur) return;
        const shoutText = isFinalRound ? 'GAME!' : 'FINISH';
        const pRaw = Math.min(1, sinceEnd / shoutDur);
        const p = 1 - Math.pow(1 - pRaw, 2.2);
        let alpha, sc, bright;
        if (p <= 0.1) {
          const u = p / 0.1;
          alpha = u;
          sc = 1 + 0.3 * u;
          bright = 4 - 2.5 * u;
        } else {
          const u = (p - 0.1) / 0.9;
          alpha = 1 - u;
          sc = 1.3 - 0.2 * u;
          bright = 1.5 - 0.5 * u;
        }
        if (alpha <= 0.005) return;
        const fontSize = Math.round(isFinalRound ? width * 0.08 : height * 0.09);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(width / 2, height / 2);
        ctx.scale(sc, sc);
        ctx.font = `900 ${fontSize}px ${font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (bright > 1.05) ctx.filter = `brightness(${Math.min(bright, 2.2).toFixed(2)})`;
        ctx.shadowColor = '#ffa200';
        ctx.shadowBlur = Math.round(32 * (height / 1080));
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = Math.max(2, fontSize * 0.04);
        ctx.strokeStyle = '#ffff00';
        ctx.fillStyle = '#ffa200';
        ctx.strokeText(shoutText, 0, 0);
        ctx.fillText(shoutText, 0, 0);
        ctx.restore();
      };

      for (let bf = 0; bf < boardAnimFrames; bf++) {
        const targetStep = Math.round(((bf + 1) * 60) / fps);
        while (baSimSteps < targetStep) {
          window.__timeline.step(1000 / 60);
          baSimSteps++;
        }
        for (let s = 0; s < 4; s++) await Promise.resolve();
        if (window.__offlineBgmJobs?.size) {
          await Promise.allSettled([...window.__offlineBgmJobs]);
        }
        const tSec = bf / fps;
        const animT = (bf / Math.max(1, boardAnimFrames - 1)) * 2.2;
        applyBoardAnim(animT);
        renderStageAndScore(Math.max(0, tSec - 1.0), isFinalRound && tSec >= 1.0);
        drawEndShout(tSec);
        drawNowPlayingToast();
        await emitFrame();
        const baPreviewInterval = Math.max(10, Math.round(fps / 4));
        if (bf % baPreviewInterval === 0) {
          const elapsedWall = (window.__timeline.wallNow() - wallStart) / 1000;
          const renderedSec = encodedCount / fps;
          previewCtx.drawImage(canvas, 0, 0, 320, 180);
          bridge.sendProgress({
            stage: `Rendering round ${roundNum}/${roundCount} (${renderedSec.toFixed(1)}s)`,
            progress: videoProgress(),
            renderedSeconds: renderedSec,
            frame: encodedCount,
            speed: elapsedWall > 0.1 ? renderedSec / elapsedWall : 0,
            round: roundNum,
            totalRounds: roundCount,
            previewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.65),
          });
          await window.__timeline.yield();
        }
      }

      // Ensure both boards have fully disappeared before #waitstate or Winner Screen begins
      // (cubicBezier(0.1,0.16,0.94,0.06) holds partial alpha until t=1.0).
      applyBoardAnim(2.2);
      for (const it of boardItems) {
        if (it.node && !it.node.destroyed) {
          it.node.alpha = 0;
          it.node.visible = false;
        }
      }

      // Phase 2: Built-in TETR.IO #waitstate ONLY for mid-match disconnects (!isFinalRound)
      const wsOrig = !isFinalRound ? document.getElementById('waitstate') : null;
      if (wsOrig) {
        try { native.audio?.BgmSetLowPass?.(true); } catch { }
        const wsHeadHtml = [
          ...document.head.querySelectorAll('style, link[rel="stylesheet"], link[rel="preload"]'),
        ]
          .map((el) => el.outerHTML)
          .join('\n');
        const wsBodyDataAttrs = [...document.body.attributes]
          .filter((a) => a.name.startsWith('data-'))
          .map((a) => `${a.name}="${String(a.value).replace(/"/g, '&quot;')}"`)
          .join(' ');
        const wsHtmlClass = document.documentElement.className;
        const wsHtmlStyle = document.documentElement.getAttribute('style') || '';
        const wsBodyClass = document.body.className;
        const wsBodyStyle = document.body.getAttribute('style') || '';

        const defaultAvatarUrl = (p) => {
          if (!p || p.role === 'anon' || !p.id) return '/res/avatar.png';
          try {
            const gen = window.__trdrDefaultAvatar?.(p.id);
            if (gen) return gen;
          } catch { }
          return '/res/avatar.png';
        };
        const avatarUrl = (p) => {
          if (!p || p.role === 'anon' || !p.id) return '/res/avatar.png';
          if (p.avatarRevision) return `/user-content/avatars/${p.id}.jpg?rv=${p.avatarRevision}`;
          return defaultAvatarUrl(p);
        };
        const escHtml = (s) =>
          String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        const isDisconnect = forfeitInfo.reason !== 'forfeit';
        const discDesc = isDisconnect ? 'Disconnected' : 'Forfeited';
        const headerText = 'MATCH SUSPENDED';
        const discPlayer = !forfeitInfo.p1.active
          ? forfeitInfo.p1
          : !forfeitInfo.p2.active
            ? forfeitInfo.p2
            : winnerSide === 1
              ? forfeitInfo.p2
              : forfeitInfo.p1;
        const winPlayer = winnerSide === 1 ? forfeitInfo.p1 : forfeitInfo.p2;
        const discName = escHtml(discPlayer?.username || 'A player');
        const winName = escHtml(winPlayer?.username || 'The opponent');
        const awardedPoint =
          forfeitInfo.afterS1 !== forfeitInfo.beforeS1 || forfeitInfo.afterS2 !== forfeitInfo.beforeS2;
        const descLine2 = awardedPoint
          ? `${winName} wins a point for the round.`
          : 'The match will resume shortly.';
        const descHtml = isDisconnect
          ? `${discName} has disconnected, but returned to continue the match.<br>${descLine2}`
          : `${discName} has forfeited the round.<br>${descLine2}`;

        const captureWaitstateVariant = async ({ s1, s2, countdownNum, hideScoreSide = 0, onlyScoreSide = 0 }) => {
          const clone = wsOrig.cloneNode(true);
          clone.classList.remove('hidden', 'hiding', 'appearing');
          const setTxt = (id, v) => {
            const el = clone.querySelector(`#${id}`);
            if (el) el.textContent = String(v);
          };
          const setHtml = (id, v) => {
            const el = clone.querySelector(`#${id}`);
            if (el) el.innerHTML = String(v);
          };
          setTxt('waitstate_header', headerText);
          setHtml('waitstate_description', descHtml);
          setTxt('waitstate_a_username', forfeitInfo.p1.username);
          setTxt('waitstate_b_username', forfeitInfo.p2.username);
          setTxt('waitstate_a_score', s1);
          setTxt('waitstate_b_score', s2);
          if (hideScoreSide === 1) {
            const sa = clone.querySelector('#waitstate_a_score');
            if (sa) sa.style.visibility = 'hidden';
          } else if (hideScoreSide === 2) {
            const sb = clone.querySelector('#waitstate_b_score');
            if (sb) sb.style.visibility = 'hidden';
          }
          if (onlyScoreSide === 1 || onlyScoreSide === 2) {
            clone.style.setProperty('background', 'none', 'important');
            clone.style.setProperty('border', 'none', 'important');
            clone.style.setProperty('box-shadow', 'none', 'important');
            clone.style.setProperty('visibility', 'hidden', 'important');
            const targetScore = clone.querySelector(onlyScoreSide === 1 ? '#waitstate_a_score' : '#waitstate_b_score');
            if (targetScore) targetScore.style.setProperty('visibility', 'visible', 'important');
          }
          setTxt('waitstate_a_desc', forfeitInfo.p1.active ? '' : discDesc);
          setTxt('waitstate_b_desc', forfeitInfo.p2.active ? '' : discDesc);
          const pa = clone.querySelector('#waitstate_a');
          const pb = clone.querySelector('#waitstate_b');
          if (pa) pa.classList.toggle('disconnected', !forfeitInfo.p1.active);
          if (pb) pb.classList.toggle('disconnected', !forfeitInfo.p2.active);
          const avA = clone.querySelector('#waitstate_a_avatar');
          const avB = clone.querySelector('#waitstate_b_avatar');
          if (avA) {
            const fbA = defaultAvatarUrl(forfeitInfo.p1).replace(/'/g, "\\'");
            avA.setAttribute('src', avatarUrl(forfeitInfo.p1));
            avA.setAttribute('onerror', `this.onerror=null;this.src='${fbA}'`);
          }
          if (avB) {
            const fbB = defaultAvatarUrl(forfeitInfo.p2).replace(/'/g, "\\'");
            avB.setAttribute('src', avatarUrl(forfeitInfo.p2));
            avB.setAttribute('onerror', `this.onerror=null;this.src='${fbB}'`);
          }
          setHtml('waitstate_next', `NEXT ROUND STARTS IN <span>${countdownNum}</span>`);
          return bridge.capturePage({
            isWaitstate: true,
            waitstatePlayers: [forfeitInfo.p1, forfeitInfo.p2],
            headHtml: wsHeadHtml,
            htmlClass: wsHtmlClass,
            htmlStyle: wsHtmlStyle,
            bodyClass: wsBodyClass,
            bodyStyle: wsBodyStyle,
            bodyDataAttrs: wsBodyDataAttrs,
            resultsHtml: clone.outerHTML,
            footerHtml: '',
          });
        };

        const loadWsImg = (url) =>
          url
            ? new Promise((resolve) => {
              const im = new Image();
              im.onload = () => resolve(im);
              im.onerror = () => resolve(null);
              im.src = url;
            })
            : Promise.resolve(null);

        const scoredSideWs =
          forfeitInfo.afterS1 > forfeitInfo.beforeS1
            ? 1
            : forfeitInfo.afterS2 > forfeitInfo.beforeS2
              ? 2
              : 0;
        const cap3 = await captureWaitstateVariant({ s1: forfeitInfo.beforeS1, s2: forfeitInfo.beforeS2, countdownNum: 3 });
        const cap2 = await captureWaitstateVariant({ s1: forfeitInfo.afterS1, s2: forfeitInfo.afterS2, countdownNum: 2 });
        const cap1 = await captureWaitstateVariant({ s1: forfeitInfo.afterS1, s2: forfeitInfo.afterS2, countdownNum: 1 });
        const capBlank = scoredSideWs
          ? await captureWaitstateVariant({ s1: forfeitInfo.afterS1, s2: forfeitInfo.afterS2, countdownNum: 2, hideScoreSide: scoredSideWs })
          : null;
        const capOldDigit = scoredSideWs
          ? await captureWaitstateVariant({ s1: forfeitInfo.beforeS1, s2: forfeitInfo.beforeS2, countdownNum: 3, onlyScoreSide: scoredSideWs })
          : null;
        const capNewDigit = scoredSideWs
          ? await captureWaitstateVariant({ s1: forfeitInfo.afterS1, s2: forfeitInfo.afterS2, countdownNum: 2, onlyScoreSide: scoredSideWs })
          : null;
        const img3 = await loadWsImg(cap3?.dataUrl);
        const img2 = await loadWsImg(cap2?.dataUrl);
        const img1 = await loadWsImg(cap1?.dataUrl);
        const imgBlank = capBlank ? await loadWsImg(capBlank.dataUrl) : null;
        const imgOldDigit = capOldDigit ? await loadWsImg(capOldDigit.dataUrl) : null;
        const imgNewDigit = capNewDigit ? await loadWsImg(capNewDigit.dataUrl) : null;
        const wsScoreRect =
          scoredSideWs === 1
            ? (cap2?.scoreRectA || cap3?.scoreRectA || null)
            : scoredSideWs === 2
              ? (cap2?.scoreRectB || cap3?.scoreRectB || null)
              : null;
        const wsAvatarRectA = cap2?.avatarRectA || cap3?.avatarRectA || null;
        const wsAvatarRectB = cap2?.avatarRectB || cap3?.avatarRectB || null;

        // Decode TETR.IO's animated /res/noise.gif (6 frames, 100ms each) so the disconnected
        // avatar static overlay animates identically to the live engine instead of freezing on frame 0.
        const loadNoiseFrames = async () => {
          const out = [];
          try {
            if (typeof ImageDecoder === 'function') {
              const res = await fetch('/res/noise.gif');
              if (res.ok) {
                const buf = await res.arrayBuffer();
                const dec = new ImageDecoder({ data: buf, type: 'image/gif' });
                await dec.tracks.ready;
                const count = dec.tracks.selectedTrack?.frameCount || 0;
                for (let fi = 0; fi < count; fi++) {
                  const { image } = await dec.decode({ frameIndex: fi });
                  const c = document.createElement('canvas');
                  c.width = image.displayWidth || 32;
                  c.height = image.displayHeight || 32;
                  c.getContext('2d').drawImage(image, 0, 0);
                  image.close();
                  out.push(c);
                }
                dec.close();
              }
            }
          } catch { }
          if (!out.length) {
            // Deterministic fallback grain matching 32x32 GIF
            for (let fi = 0; fi < 6; fi++) {
              const c = document.createElement('canvas');
              c.width = 32;
              c.height = 32;
              const cx2 = c.getContext('2d');
              const imgData = cx2.createImageData(32, 32);
              let seed = (fi + 1) * 2654435761;
              for (let p = 0; p < imgData.data.length; p += 4) {
                seed = (seed * 1664525 + 1013904223) >>> 0;
                const v = (seed >>> 24) & 255;
                imgData.data[p] = v;
                imgData.data[p + 1] = v;
                imgData.data[p + 2] = v;
                imgData.data[p + 3] = 255;
              }
              cx2.putImageData(imgData, 0, 0);
              out.push(c);
            }
          }
          return out;
        };
        const noiseFrames =
          !forfeitInfo.p1.active || !forfeitInfo.p2.active ? await loadNoiseFrames() : [];

        if (img3 || img2 || img1) {
          const wsTop = Number(cap3?.top ?? cap2?.top ?? cap1?.top ?? height * 0.25);
          const wsBottom = Number(cap3?.bottom ?? cap2?.bottom ?? cap1?.bottom ?? height * 0.75);
          const wsCenterY = (wsTop + wsBottom) / 2;
          const wsHalfH = Math.max(1, (wsBottom - wsTop) / 2);
          const scoreChanged =
            forfeitInfo.beforeS1 !== forfeitInfo.afterS1 || forfeitInfo.beforeS2 !== forfeitInfo.afterS2;

          const easeOutWs = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 2.2);
          const easeInWs = (t) => Math.pow(Math.max(0, Math.min(1, t)), 2.2);

          const wsOpenEnd = 0.4;
          const wsTick3End = 1.4;
          const wsTick2End = 2.4;
          const wsTick1End = 3.4;
          const wsCloseEnd = 3.8;
          const wsFrames = Math.round(fps * wsCloseEnd);
          let wsSimSteps = 0;
          let played3 = false;
          let played2 = false;
          let played1 = false;

          for (let wf = 0; wf < wsFrames; wf++) {
            const targetStep = Math.round(((wf + 1) * 60) / fps);
            while (wsSimSteps < targetStep) {
              window.__timeline.step(1000 / 60);
              wsSimSteps++;
            }
            for (let s = 0; s < 4; s++) await Promise.resolve();
            if (window.__offlineBgmJobs?.size) {
              await Promise.allSettled([...window.__offlineBgmJobs]);
            }

            const tSec = wf / fps;
            if (!played3 && tSec >= wsOpenEnd) {
              played3 = true;
              try { native.audio?.SePlay?.('timer2'); } catch { }
            }
            if (!played2 && tSec >= wsTick3End) {
              played2 = true;
              try {
                native.audio?.SePlay?.('timer2');
                if (scoreChanged) native.audio?.SePlay?.('showscore');
              } catch { }
            }
            if (!played1 && tSec >= wsTick2End) {
              played1 = true;
              try { native.audio?.SePlay?.('timer2'); } catch { }
            }

            for (const it of boardItems) {
              if (it.node && !it.node.destroyed) {
                it.node.alpha = 0;
                it.node.visible = false;
              }
            }
            const scoredSide =
              forfeitInfo.afterS1 > forfeitInfo.beforeS1
                ? 1
                : forfeitInfo.afterS2 > forfeitInfo.beforeS2
                  ? 2
                  : 0;
            renderStageAndScore(0, false, true);
            if (showScoreboard && scoreboard) {
              if (tSec >= wsTick3End) {
                drawMatchScoreboard({
                  s1: forfeitInfo.afterS1,
                  s2: forfeitInfo.afterS2,
                  flashSide: scoredSide,
                  flashElapsedSec: tSec - wsTick3End,
                });
              } else {
                drawMatchScoreboard({
                  s1: forfeitInfo.beforeS1,
                  s2: forfeitInfo.beforeS2,
                  flashSide: 0,
                });
              }
            }

            const activeImg = (tSec < wsTick3End ? img3 : tSec < wsTick2End ? img2 : img1) || img2 || img1 || img3;
            let clipFrac = 1;
            let shiftY = 0;
            let alpha = 1;
            let pinkFlash = 0;
            if (tSec < wsOpenEnd) {
              const u = easeOutWs(tSec / wsOpenEnd);
              clipFrac = u;
              shiftY = (1 - u) * (wsHalfH * 0.25);
              alpha = u;
              pinkFlash = 1 - u;
            } else if (tSec >= wsTick1End) {
              const u = easeInWs((tSec - wsTick1End) / (wsCloseEnd - wsTick1End));
              clipFrac = 1 - u;
              shiftY = -u * (wsHalfH * 0.25);
              alpha = 1 - u;
            }
            if (alpha > 0.005 && clipFrac > 0.005) {
              ctx.save();
              ctx.globalAlpha = alpha;
              if (tSec < wsOpenEnd || tSec >= wsTick1End) {
                const visHalf = wsHalfH * clipFrac;
                const drawTop = Math.max(0, wsCenterY - visHalf);
                const drawH = Math.min(height - drawTop, visHalf * 2);
                ctx.beginPath();
                ctx.rect(0, drawTop + shiftY, width, drawH);
                ctx.clip();
              }
              const rollDur = 0.45;
              const isRolling = Boolean(
                scoreChanged &&
                imgBlank &&
                imgOldDigit &&
                imgNewDigit &&
                wsScoreRect &&
                tSec >= wsTick3End &&
                tSec < wsTick3End + rollDur
              );
              // Draw imgBlank as the base while rolling so the backdrop alpha is never doubled
              ctx.drawImage(isRolling ? imgBlank : activeImg, 0, shiftY, width, height);
              if (isRolling) {
                const ruRaw = (tSec - wsTick3End) / rollDur;
                const ru = 1 - Math.pow(1 - Math.max(0, Math.min(1, ruRaw)), 3);
                const padX = 8 * (width / 1280);
                const padY = 4 * (height / 720);
                const rx = Math.max(0, wsScoreRect.x - padX);
                const ry = Math.max(0, wsScoreRect.y - padY);
                const rw = Math.min(width - rx, wsScoreRect.width + padX * 2);
                const rh = Math.min(height - ry, wsScoreRect.height + padY * 2);
                const travel = rh * 0.85;
                const srcScaleX = imgOldDigit.width / width;
                const srcScaleY = imgOldDigit.height / height;

                ctx.save();
                ctx.beginPath();
                ctx.rect(rx, ry + shiftY, rw, rh);
                ctx.clip();
                // Old score (transparent cutout) slides up & fades out
                ctx.save();
                ctx.globalAlpha = alpha * (1 - ru);
                ctx.drawImage(
                  imgOldDigit,
                  rx * srcScaleX,
                  ry * srcScaleY,
                  rw * srcScaleX,
                  rh * srcScaleY,
                  rx,
                  ry + shiftY - ru * travel,
                  rw,
                  rh
                );
                ctx.restore();
                // New score (transparent cutout) slides up from below & fades in
                ctx.save();
                ctx.globalAlpha = alpha * ru;
                ctx.drawImage(
                  imgNewDigit,
                  rx * srcScaleX,
                  ry * srcScaleY,
                  rw * srcScaleX,
                  rh * srcScaleY,
                  rx,
                  ry + shiftY + (1 - ru) * travel,
                  rw,
                  rh
                );
                ctx.restore();
                ctx.restore();
              }
              // Animate TETR.IO's /res/noise.gif (10fps, opacity 0.25, color-burn) over disconnected avatar(s)
              if (noiseFrames.length > 0) {
                const nFrame = noiseFrames[Math.floor(tSec * 10) % noiseFrames.length];
                const drawDiscNoise = (ar) => {
                  if (!ar || !nFrame) return;
                  const rad = 6 * (height / 720);
                  ctx.save();
                  ctx.beginPath();
                  if (typeof ctx.roundRect === 'function') {
                    ctx.roundRect(ar.x, ar.y + shiftY, ar.width, ar.height, rad);
                  } else {
                    ctx.rect(ar.x, ar.y + shiftY, ar.width, ar.height);
                  }
                  ctx.clip();
                  ctx.globalCompositeOperation = 'color-burn';
                  ctx.globalAlpha = alpha * 0.25;
                  ctx.drawImage(nFrame, ar.x, ar.y + shiftY, ar.width, ar.height);
                  ctx.restore();
                };
                if (!forfeitInfo.p1.active) drawDiscNoise(wsAvatarRectA);
                if (!forfeitInfo.p2.active) drawDiscNoise(wsAvatarRectB);
              }
              if (pinkFlash > 0.01) {
                ctx.fillStyle = `rgba(255, 73, 155, ${(pinkFlash * 0.7).toFixed(3)})`;
                ctx.fillRect(0, wsTop + shiftY, width, wsBottom - wsTop);
              }
              ctx.restore();
            }

            drawNowPlayingToast();
            await emitFrame();
            const wsPreviewInterval = Math.max(10, Math.round(fps / 4));
            if (wf % wsPreviewInterval === 0) {
              const elapsedWall = (window.__timeline.wallNow() - wallStart) / 1000;
              const renderedSec = encodedCount / fps;
              previewCtx.drawImage(canvas, 0, 0, 320, 180);
              bridge.sendProgress({
                stage: `Rendering round ${roundNum}/${roundCount} (MATCH SUSPENDED)`,
                progress: videoProgress(),
                renderedSeconds: renderedSec,
                frame: encodedCount,
                speed: elapsedWall > 0.1 ? renderedSec / elapsedWall : 0,
                round: roundNum,
                totalRounds: roundCount,
                previewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.65),
              });
              await window.__timeline.yield();
            }
          }
          try { native.audio?.BgmSetLowPass?.(false); } catch { }
          if (scoreChanged) skipRoundFlash = true;
        }
      }

      // Return to #multilog and wait past TETR.IO's 500ms/1000ms exit cleanup timers (which clear
      // the active replay array `ta` and call `endNow()`) before clicking the next round.
      // Shift the timeline origin forward by the silent gap so recorded audio stays locked to video.
      if (!isFinalRound && rIdx + 1 < targetRounds.length) {
        ensureResultBgmDeferred();
        const gapStartTime = window.__timeline.time;
        const savedSfxLen = window.__offlineSfx?.length || 0;
        try {
          const exitBtn = document.getElementById('exit_replay');
          if (exitBtn) exitBtn.click();
        } catch { }
        for (let w = 0; w < 240; w++) {
          window.__timeline.step(1000 / 60);
          await Promise.resolve();
          const replayHidden = document.getElementById('replay')?.classList.contains('hidden');
          const btns = document.querySelectorAll('#multilog .multilog_result');
          if (w >= 75 && replayHidden && btns[targetRounds[rIdx + 1] - 1]?.offsetParent !== null) break;
        }
        if (window.__offlineSfx && window.__offlineSfx.length > savedSfxLen) {
          window.__offlineSfx.length = savedSfxLen;
        }
        window.__timeline.advanceOrigin?.(window.__timeline.time - gapStartTime);
        window.__trdrAutoNextInto = null;
      }
      window.__trdrMuteWindow = prevMuteWin;
    }

    roundRanges.push({
      round: roundNum,
      startFrame: roundStartFrame,
      endFrame: encodedCount,
      audioStartSec: rangeAudioStart,
      audioEndSec: rangeAudioStart + (encodedCount - roundStartFrame) / fps,
    });

    if (isLastChosen && (shouldShowWinnerScreen || shouldShowResultScreen) && customBgmEndFrame === null) customBgmEndFrame = encodedCount;
    if (shouldMuteInterRoundBgm) restoreInterRoundBgm = restoreResultBgm;

    // Play TETR.IO's built-in victory SFX + render TETR.IO's exact #victory CSS @keyframes animation
    if (shouldShowWinnerScreen) {
      const finalInfo = scoreboard.final;
      ensureResultBgmDeferred();
      try {
        native.audio?.BgmFadeOut?.(0.5);
        native.audio?.SePlay?.('victory');
      } catch { }

      const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      const easeOut = (t) => 1 - Math.pow(1 - t, 2);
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

      const kfVictory = [
        { p: 0, opacity: 0 },
        { p: 0.05, opacity: 1 },
        { p: 0.9, opacity: 1 },
        { p: 1, opacity: 0 },
      ];
      const kfHeader = [
        { p: 0, tx: 96, br: 1 },
        { p: 0.2, tx: 6, br: 1 },
        { p: 0.25, tx: 5, br: 2 },
        { p: 0.9, tx: 3, br: 1 },
        { p: 1, tx: -54, br: 1 },
      ];
      const kfShine = [
        { p: 0, scaleY: 0.5, opacity: 0 },
        { p: 0.05, scaleY: 1, opacity: 1 },
        { p: 0.9, scaleY: 1.5, opacity: 1 },
        { p: 1, scaleY: 2.5, opacity: 1 },
      ];
      const kfRadial = [
        { p: 0, scale: 1, opacity: 0 },
        { p: 0.1, scale: 1, opacity: 1 },
        { p: 1, scale: 1.5, opacity: 0 },
      ];
      const kfVictor = [
        { p: 0, tx: 92, br: 1 },
        { p: 0.05, tx: 2, br: 2 },
        { p: 0.1, tx: 1.75, br: 1.1 },
        { p: 0.9, tx: -1, br: 1 },
        { p: 1, tx: -58, br: 1 },
      ];
      const kfSub = [
        { p: 0, tx: 108, br: 1 },
        { p: 0.05, tx: 1, br: 2 },
        { p: 0.9, tx: -1, br: 1 },
        { p: 1, tx: -42, br: 1 },
      ];

      const victoryFrames = Math.round(fps * 5.0);
      const vw = width / 100;
      const vh = height / 100;
      const maxRadius = Math.hypot(width, height) / 2;
      let victorySimSteps = 0;

      for (let vf = 0; vf < victoryFrames; vf++) {
        const targetStep = Math.round(((vf + 1) * 60) / fps);
        while (victorySimSteps < targetStep) {
          window.__timeline.step(1000 / 60);
          victorySimSteps++;
        }
        for (let s = 0; s < 4; s++) await Promise.resolve();
        if (window.__offlineBgmJobs?.size) {
          await Promise.allSettled([...window.__offlineBgmJobs]);
        }

        // Keep TETR.IO's Pixi stage animating underneath
        centerGameplayStage();
        native.app.renderer.clear();
        native.app.renderer.render(native.app.stage);
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(native.app.view, 0, 0, native.app.view.width, native.app.view.height, 0, 0, width, height);
        if (native.foreground?.view && native.foreground.view.width > 0) {
          native.foreground.renderer.clear();
          native.foreground.renderer.render(native.foreground.stage);
          ctx.drawImage(native.foreground.view, 0, 0, native.foreground.view.width, native.foreground.view.height, 0, 0, width, height);
        }

        const tSec = vf / fps;
        const vState = sampleKeyframes(tSec / 5.0, kfVictory, easeInOut);

        ctx.save();
        // #victory backdrop (#0008)
        ctx.fillStyle = `rgba(0, 0, 0, ${(0.533 * vState.opacity).toFixed(4)})`;
        ctx.fillRect(0, 0, width, height);

        // #victory_radial (4s 1s VC_radial linear both)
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

          // #victory_shine (4s 1s VC_shine ease-in-out both)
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

          // #victory_victor (4s 1s VC_victor ease-in-out both)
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

        // #victory_header (5s VC_header ease-out both)
        const hdr = sampleKeyframes(tSec / 5.0, kfHeader, easeOut);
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

        // #victory_sub (3s 2s VC_sub ease-in-out both)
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
          wrapTitle(ctx, scoreboard.title, 84 * vw).forEach((ln, li) =>
            ctx.fillText(ln, (92 + sub.tx) * vw, 50 * vh + 5 * vw + li * 2.9 * vw)
          );
          ctx.restore();
        }

        ctx.restore();

        if (showScoreboard && scoreboard && !singleplayer && scoreboard.final && tSec < 0.75) {
          const slideU = easeOut(tSec / 0.75);
          const scale = height / 1080;
          drawMatchScoreboard({
            s1: scoreboard.final.s1,
            s2: scoreboard.final.s2,
            flashSide: scoreboard.final.winnerSide,
            flashElapsedSec: (finalFlashOffset ?? 0) + tSec,
            offsetY: -100 * scale * slideU,
            alpha: 1 - slideU,
          });
        }

        drawNowPlayingToast();

        await emitFrame({ forceKeyFrame: vf === 0 });

        if (vf % Math.max(10, Math.round(fps / 4)) === 0) {
          previewCtx.drawImage(canvas, 0, 0, 320, 180);
          bridge.sendProgress({
            stage: `Rendering TETR.IO Winner Screen (${((vf + 1) / fps).toFixed(1)}s)`,
            progress: videoProgress(),
            renderedSeconds: encodedCount / fps,
            frame: encodedCount,
            round: roundNum,
            totalRounds: roundCount,
            previewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.65),
          });
          await window.__timeline.yield();
        }
      }
      const lastRange = roundRanges[roundRanges.length - 1];
      lastRange.endFrame = encodedCount;
      lastRange.audioEndSec = lastRange.audioStartSec + (encodedCount - lastRange.startFrame) / fps;
      restoreResultBgm();
    }

    // Render TETR.IO #results screen (populated by engine DOM) with right-to-left slide animation
    if (shouldShowResultScreen) {
      restoreResultBgm();
      if (window.__zenithPres) {
        window.__zenithPres.primary = null;
        if (window.__zenithPres.multiplex?.games) {
          window.__zenithPres.multiplex.games.self = null;
        }
        try {
          native.audio?.BgmDynSetParam?.('state', 0);
        } catch { }
      }
      try {
        if (deferredResultBgm) {
          if (deferredResultBgmIsRandom) {
            native.audio?.BgmPlaySmoothlyWithRandom?.(deferredResultBgm);
          } else {
            native.audio?.BgmPlaySmoothly?.(deferredResultBgm);
          }
        }
      } catch { }

      let nativeResultImg = null;
      let fullResultImg = null;
      let resultRoundsTop = 0;
      let resultFooterH = 0;
      let fullFooterH = 0;
      const targetResultId = singleplayer ? 'results' : 'multilogview';
      // Step virtual clock ~0.7s so TETR.IO's on("end") timeout populates & opens #results / #multilogview
      for (let w = 0; w < 50; w++) {
        window.__timeline.step(1000 / 60);
        for (let s = 0; s < 4; s++) await Promise.resolve();
        if (window.__offlineBgmJobs?.size) {
          await Promise.allSettled([...window.__offlineBgmJobs]);
        }
        const resEl = document.getElementById(targetResultId);
        if (resEl && !resEl.classList.contains('hidden')) break;
      }
      const resEl = document.getElementById(targetResultId);
      if (resEl) {
        const footerEl = document.getElementById('footer');
        let footerHtml = '';
        if (footerEl) {
          const footerClone = footerEl.cloneNode(true);
          footerClone.classList.remove('hidden', 'thidden');
          footerHtml = footerClone.outerHTML;
        }
        const headHtml = [...document.querySelectorAll('head link[rel="stylesheet"], head style')]
          .map((el) => el.outerHTML)
          .join('\n');
        const bodyDataAttrs = [...document.body.attributes]
          .filter((a) => a.name.startsWith('data-'))
          .map((a) => `${a.name}="${String(a.value).replace(/"/g, '&quot;')}"`)
          .join(' ');
        const htmlClass = document.documentElement.className;
        const htmlStyle = document.documentElement.getAttribute('style') || '';
        const bodyClass = document.body.className;
        const bodyStyle = document.body.getAttribute('style') || '';

        const captureRes = async (elToCapture, extra = {}) => {
          const clone = elToCapture.cloneNode(true);
          clone.classList.remove('hidden', 'thidden');
          return bridge.capturePage({
            headHtml,
            htmlClass,
            htmlStyle,
            bodyClass,
            bodyStyle,
            bodyDataAttrs,
            resultsHtml: clone.outerHTML,
            footerHtml,
            ...extra,
          });
        };

        const loadImg = (url) =>
          url
            ? new Promise((resolve) => {
              const im = new Image();
              im.onload = () => resolve(im);
              im.onerror = () => resolve(null);
              im.src = url;
            })
            : Promise.resolve(null);

        const assembleCaptured = async (cap) => {
          const url = typeof cap === 'string' ? cap : cap?.dataUrl;
          const baseImg = await loadImg(url);
          if (!baseImg || typeof cap !== 'object' || !Array.isArray(cap?.extraSlices) || cap.extraSlices.length === 0) {
            return baseImg;
          }
          const natScale = baseImg.width / width;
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

        // Match Name: TETR.IO's own result screen says VERSUS too
        if (matchName && !singleplayer) {
          try {
            const walker = document.createTreeWalker(resEl, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              if (/\bVERSUS\b/i.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/\bVERSUS\b/gi, matchName);
            }
          } catch { }
        }
        const captured = await captureRes(resEl, { roundCount });
        resultRoundsTop = typeof captured === 'object' && captured ? Number(captured.roundsTop) || 0 : 0;
        resultFooterH = typeof captured === 'object' && captured ? Number(captured.footerH) || 0 : 0;
        const usedZoom = typeof captured === 'object' && captured ? Number(captured.usedZoom) || undefined : undefined;
        const topOffset = typeof captured === 'object' && captured ? Number(captured.topOffset) || 0 : 0;
        const rootFontPx = typeof captured === 'object' && captured ? Number(captured.rootFontPx) || undefined : undefined;
        const resFontPx = typeof captured === 'object' && captured ? Number(captured.resFontPx) || undefined : undefined;
        nativeResultImg = await assembleCaptured(captured);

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
        }
      }

      const isZenithTabs = Boolean(isZenith && nativeResultImg && fullResultImg);
      const scale = height / 1080;
      const zenithFooterText = (document.getElementById('footer_text')?.textContent || '').trim().toUpperCase();
      const fH = isZenithTabs ? Math.round(36 * scale) : (fullFooterH > 0 && fullFooterH < height ? fullFooterH : 0);
      const fullImgScale = isZenithTabs ? (fullResultImg.width / width) : 1;
      // Where the Full stats actually are in the capture (the page is transparent around them)
      const contentRows = (img, srcH = img.height) => {
        try {
          const w = Math.max(1, Math.round(img.width / 4));
          const h = Math.max(1, Math.round(srcH / 4));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const cx2 = c.getContext('2d');
          cx2.drawImage(img, 0, 0, img.width, srcH, 0, 0, w, h);
          const d = cx2.getImageData(0, 0, w, h).data;
          let top = -1;
          let bottom = -1;
          for (let y = 0; y < h; y++) {
            for (let i = y * w * 4 + 3; i < (y + 1) * w * 4; i += 4) {
              if (d[i] > 8) {
                if (top < 0) top = y;
                bottom = y;
                break;
              }
            }
          }
          return top < 0 ? null : { top: (top * srcH) / h, bottom: ((bottom + 1) * srcH) / h };
        } catch {
          return null;
        }
      };
      const fullRows = isZenithTabs ? contentRows(fullResultImg) : null;
      const fullMargin = Math.round(24 * scale);
      const fullContentH = fullRows ? (fullRows.bottom - fullRows.top) / fullImgScale : 0;
      // Fits on screen: show it centered right away instead of where the overview started
      const fullCentered = Boolean(fullRows) && fullContentH + 2 * fullMargin <= height - fH;
      // Other modes: the capture can be a bit taller than the screen even when everything on it fits (empty
      // space below the stats), which made the results start low and drift up. When the content fits, it
      // doesn't scroll: solo results (40L / Blitz...) sit centered above the footer from the first frame,
      // multiplayer results stay where TETR.IO puts them.
      let resultFits = false;
      let soloShiftY = null;
      if (!isZenithTabs && nativeResultImg) {
        const natS = nativeResultImg.width / width;
        const footDst = resultFooterH > 0 && resultFooterH < height ? resultFooterH : 0;
        const bodySrcH = Math.max(1, Math.round(nativeResultImg.height - footDst * natS));
        const rows = contentRows(nativeResultImg, bodySrcH);
        const viewH = height - footDst;
        if (rows) {
          const top = rows.top / natS;
          const bottom = rows.bottom / natS;
          resultFits = bottom - top <= viewH;
          if (resultFits && singleplayer && !isZenith) soloShiftY = Math.round((viewH - (bottom - top)) / 2 - top);
          else if (resultFits && bottom > viewH) resultFits = false; // fits, but only if moved: keep the scroll
        }
      }
      const maxScrollY = isZenithTabs
        ? (fullCentered ? 0 : Math.max(0, Math.round(fullResultImg.height / fullImgScale) - (height - fH)))
        : (nativeResultImg && !resultFits ? Math.max(0, Math.round(nativeResultImg.height / (nativeResultImg.width / width)) - height) : 0);
      const overviewDur = 2.5;
      const fullPreScrollDur = isZenithTabs ? 0.35 : 0;
      const scrollDur = isZenithTabs && !fullCentered ? Math.max(4.0, Math.min(12.0, maxScrollY / 75)) : 0;
      const holdEndDur = isZenithTabs ? (fullCentered ? 5.0 : 2.0) : 0;
      const resultDurationSec = isZenithTabs
        ? overviewDur + fullPreScrollDur + scrollDur + holdEndDur
        : (maxScrollY > 0 ? Math.min(14.0, 8.5 + maxScrollY / 75) : 8.5);
      const fadeOutDur = 0.5;
      const resultFrames = Math.round(fps * (resultDurationSec + fadeOutDur));
      // real length is known now: re-plan so the bar ends where the screen ends (never goes backwards)
      plannedSec = encodedCount / fps;
      plannedResultSec = resultDurationSec + fadeOutDur;
      let bgmFadedOut = false;
      const cx = width / 2;
      let resultSimSteps = 0;

      // Read real engine-populated stats from TETR.IO's #results DOM for singleplayer (.ttr)
      const soloHeader = (document.getElementById('result_header')?.textContent || 'END RESULT').trim().toUpperCase();
      const soloBigScore = (document.getElementById('result_result')?.textContent || '').trim();
      const soloStats = [...document.querySelectorAll('#results_stats_overview tr')]
        .map((tr) => {
          const cells = tr.querySelectorAll('th, td');
          if (cells.length < 2) return null;
          return {
            label: (cells[0].textContent || '').trim().toUpperCase(),
            value: (cells[1].textContent || '').trim(),
          };
        })
        .filter((r) => r && r.label && r.value)
        .slice(0, 12);
      const handlingArr = (document.getElementById('handling_item_arr')?.textContent || '2').trim();
      const handlingDas = (document.getElementById('handling_item_das')?.textContent || '10').trim();
      const handlingSdf = (document.getElementById('handling_item_sdf')?.textContent || '6').trim();
      const replayFooter = (document.getElementById('replayid_results')?.textContent || '').trim().toUpperCase();

      const easeOutCubic = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

      const drawScrollerCard = (x, y, w, h) => {
        ctx.fillStyle = 'rgba(18, 35, 23, 0.88)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(128, 196, 142, 0.28)';
        ctx.lineWidth = Math.max(1, 1.5 * scale);
        ctx.strokeRect(x, y, w, h);
      };

      const drawBigScoreText = (text, centerX, centerY) => {
        const m = text.match(/^([^.\s]+)(\.[^A-Za-z\s]+)?(\s*[A-Za-z]+)?$/);
        if (!m) {
          ctx.font = `900 ${Math.round(86 * scale)}px ${font}`;
          ctx.fillStyle = '#d4f5da';
          ctx.fillText(text, centerX, centerY);
          return;
        }
        const mainPart = m[1] || '';
        const decPart = m[2] || '';
        const unitPart = m[3] || '';
        const fMain = `900 ${Math.round(88 * scale)}px ${font}`;
        const fDec = `900 ${Math.round(54 * scale)}px ${font}`;
        const fUnit = `900 ${Math.round(40 * scale)}px ${font}`;

        ctx.font = fMain;
        const wMain = ctx.measureText(mainPart).width;
        ctx.font = fDec;
        const wDec = decPart ? ctx.measureText(decPart).width : 0;
        ctx.font = fUnit;
        const wUnit = unitPart ? ctx.measureText(unitPart).width : 0;

        let curX = centerX - (wMain + wDec + wUnit) / 2;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const baseY = centerY + 28 * scale;

        ctx.font = fMain;
        ctx.fillStyle = '#d4f5da';
        ctx.fillText(mainPart, curX, baseY);
        curX += wMain;

        if (decPart) {
          ctx.font = fDec;
          ctx.fillStyle = '#b4e3be';
          ctx.fillText(decPart, curX, baseY);
          curX += wDec;
        }
        if (unitPart) {
          ctx.font = fUnit;
          ctx.fillStyle = '#84b08e';
          ctx.fillText(unitPart, curX, baseY);
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
      };

      for (let rf = 0; rf < resultFrames; rf++) {
        const targetStep = Math.round(((rf + 1) * 60) / fps);
        while (resultSimSteps < targetStep) {
          window.__timeline.step(1000 / 60);
          resultSimSteps++;
        }
        for (let s = 0; s < 4; s++) await Promise.resolve();
        if (window.__offlineBgmJobs?.size) {
          await Promise.allSettled([...window.__offlineBgmJobs]);
        }

        native.app.renderer.clear();
        native.app.renderer.render(native.app.stage);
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

        const tSec = rf / fps;
        const slideProgress = easeOutCubic(tSec / 0.42);
        const slideOffsetX = (nativeResultImg ? width * 0.14 : width) * (1 - slideProgress);
        const bgAlpha = Math.min(1, tSec / 0.3);

        ctx.save();
        // TETR.IO's menu backdrop (#menus: #000A, 67% black) dims the game background behind the results
        ctx.fillStyle = nativeResultImg
          ? `rgba(0, 0, 0, ${(0.667 * bgAlpha).toFixed(3)})`
          : `rgba(6, 12, 8, ${(0.68 * bgAlpha).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);

        // Slide & fade #results in from right to left
        ctx.translate(slideOffsetX, 0);
        ctx.globalAlpha = easeOutCubic(tSec / 0.35);

        const blockW = Math.round(width * 0.7);
        const blockX = Math.round(cx - blockW / 2);

        if (isZenithTabs && tSec >= overviewDur) {
          const scrollStartSec = overviewDur + fullPreScrollDur;
          const sp = scrollDur > 0 ? Math.max(0, Math.min(1, (tSec - scrollStartSec) / scrollDur)) : 1;
          const easeScroll = sp < 0.5 ? 2 * sp * sp : 1 - Math.pow(-2 * sp + 2, 2) / 2;
          const scrollY = Math.round(maxScrollY * easeScroll);
          const srcScrollY = Math.round(scrollY * fullImgScale);
          const viewH = height - fH;
          if (fullCentered) {
            const boxH = fullContentH + 2 * fullMargin;
            const srcY = Math.max(0, Math.round(fullRows.top - fullMargin * fullImgScale));
            const srcH = Math.round(boxH * fullImgScale);
            ctx.drawImage(fullResultImg, 0, srcY, fullResultImg.width, srcH, 0, Math.round((viewH - boxH) / 2), width, Math.round(boxH));
          } else {
            const srcViewH = Math.round(viewH * fullImgScale);
            ctx.drawImage(fullResultImg, 0, srcScrollY, fullResultImg.width, srcViewH, 0, 0, width, viewH);
          }
        } else if (nativeResultImg && soloShiftY !== null) {
          // solo results that fit: centered above the footer, no scrolling
          const natScale = nativeResultImg.width / width;
          const footerH = resultFooterH > 0 && resultFooterH < height ? resultFooterH : 0;
          const srcFH = Math.round(footerH * natScale);
          const bodySrcH = Math.max(1, nativeResultImg.height - srcFH);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width, height - footerH);
          ctx.clip();
          ctx.drawImage(nativeResultImg, 0, 0, nativeResultImg.width, bodySrcH, 0, soloShiftY, width, Math.round(bodySrcH / natScale));
          ctx.restore();
          if (footerH > 0) {
            ctx.drawImage(nativeResultImg, 0, nativeResultImg.height - srcFH, nativeResultImg.width, srcFH, 0, height - footerH, width, footerH);
          }
        } else if (nativeResultImg) {
          const natScale = nativeResultImg.width / width;
          let scrollY = 0;
          if (!isZenithTabs && maxScrollY > 0 && tSec > 0.85) {
            const scrollDur = Math.max(1.0, resultDurationSec - 1.55);
            const sp = Math.max(0, Math.min(1, (tSec - 0.85) / scrollDur));
            const easeScroll = sp < 0.5 ? 2 * sp * sp : 1 - Math.pow(-2 * sp + 2, 2) / 2;
            scrollY = Math.round(maxScrollY * easeScroll);
          }
          const footerH = resultFooterH > 0 && resultFooterH < height ? resultFooterH : 0;
          if (!isZenithTabs && resultRoundsTop > 0 && resultRoundsTop < height - footerH) {
            // Keep player score header fixed at top & #footer fixed at bottom, scroll only #multilog rounds
            const srcTop = Math.round(resultRoundsTop * natScale);
            const srcScroll = Math.round(scrollY * natScale);
            const viewH = height - resultRoundsTop - footerH;
            const srcViewH = Math.round(viewH * natScale);
            const srcFH = Math.round(footerH * natScale);
            const bodyMaxSrcY = Math.max(srcTop, nativeResultImg.height - srcFH);
            const clampedSrcViewH = Math.max(0, Math.min(srcViewH, bodyMaxSrcY - (srcTop + srcScroll)));
            const clampedDstViewH = Math.round(clampedSrcViewH / natScale);
            ctx.drawImage(nativeResultImg, 0, 0, nativeResultImg.width, srcTop, 0, 0, width, resultRoundsTop);
            if (clampedDstViewH > 0) {
              ctx.drawImage(nativeResultImg, 0, srcTop + srcScroll, nativeResultImg.width, clampedSrcViewH, 0, resultRoundsTop, width, clampedDstViewH);
            }
            if (footerH > 0) {
              ctx.drawImage(nativeResultImg, 0, nativeResultImg.height - srcFH, nativeResultImg.width, srcFH, 0, height - footerH, width, footerH);
            }
          } else if (!isZenithTabs && footerH > 0 && maxScrollY > 0) {
            const viewH = height - footerH;
            const srcScroll = Math.round(scrollY * natScale);
            const srcViewH = Math.round(viewH * natScale);
            const srcFH = Math.round(footerH * natScale);
            const bodyMaxSrcY = Math.max(0, nativeResultImg.height - srcFH);
            const clampedSrcViewH = Math.max(0, Math.min(srcViewH, bodyMaxSrcY - srcScroll));
            const clampedDstViewH = Math.round(clampedSrcViewH / natScale);
            if (clampedDstViewH > 0) {
              ctx.drawImage(nativeResultImg, 0, srcScroll, nativeResultImg.width, clampedSrcViewH, 0, 0, width, clampedDstViewH);
            }
            ctx.drawImage(nativeResultImg, 0, nativeResultImg.height - srcFH, nativeResultImg.width, srcFH, 0, height - footerH, width, footerH);
          } else {
            ctx.drawImage(nativeResultImg, 0, Math.round(scrollY * natScale), nativeResultImg.width, Math.round(height * natScale), 0, 0, width, height);
          }
        } else if (!singleplayer && scoreboard?.final) {
          const finalInfo = scoreboard.final;
          const topCardY = Math.round(70 * scale);
          const topCardH = Math.round(230 * scale);
          drawScrollerCard(blockX, topCardY, blockW, topCardH);

          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.font = `700 ${Math.round(24 * scale)}px ${font}`;
          ctx.fillStyle = '#b4dec0';
          ctx.fillText(scoreboard.title, blockX + 24 * scale, topCardY + 18 * scale);

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `900 ${Math.round(58 * scale)}px ${font}`;
          ctx.fillStyle = finalInfo.winnerSide === 1 ? '#60a5fa' : '#f87171';
          ctx.fillText(`WINNER: ${finalInfo.winner}`, cx, topCardY + 115 * scale);

          ctx.font = `900 ${Math.round(44 * scale)}px ${font}`;
          ctx.fillStyle = '#d4f5da';
          ctx.fillText(`${finalInfo.s1}  -  ${finalInfo.s2}`, cx, topCardY + 182 * scale);

          const statsY = topCardY + topCardH + Math.round(22 * scale);
          const statsH = Math.round(410 * scale);
          drawScrollerCard(blockX, statsY, blockW, statsH);

          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.font = `700 ${Math.round(24 * scale)}px ${font}`;
          ctx.fillStyle = '#b4dec0';
          ctx.fillText('MATCH STATS', blockX + 24 * scale, statsY + 18 * scale);

          const cardW = Math.round((blockW - 84 * scale) / 2);
          const cardH = Math.round(310 * scale);
          const cardY = statsY + Math.round(68 * scale);

          const drawPlayerCard = (x, name, score, stats, isWinner, accent) => {
            ctx.fillStyle = isWinner ? 'rgba(26, 48, 32, 0.92)' : 'rgba(14, 24, 18, 0.85)';
            ctx.strokeStyle = isWinner ? '#fbbf24' : 'rgba(128, 196, 142, 0.22)';
            ctx.lineWidth = isWinner ? 2.5 * scale : 1.2 * scale;
            ctx.fillRect(x, cardY, cardW, cardH);
            ctx.strokeRect(x, cardY, cardW, cardH);

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (isWinner) {
              ctx.fillStyle = '#fbbf24';
              ctx.font = `700 ${Math.round(15 * scale)}px ${font}`;
              ctx.fillText('★ WINNER', x + cardW / 2, cardY + 28 * scale);
            }
            ctx.fillStyle = accent;
            ctx.font = `900 ${Math.round(32 * scale)}px ${font}`;
            ctx.fillText(name, x + cardW / 2, cardY + 72 * scale);

            ctx.fillStyle = '#ffffff';
            ctx.font = `900 ${Math.round(48 * scale)}px ${font}`;
            ctx.fillText(String(score), x + cardW / 2, cardY + 132 * scale);

            const rows = [
              ['APM', stats?.apm != null ? Number(stats.apm).toFixed(1) : '-'],
              ['PPS', stats?.pps != null ? Number(stats.pps).toFixed(2) : '-'],
              ['VS', stats?.vs != null ? Number(stats.vs).toFixed(1) : '-'],
            ];
            ctx.font = `600 ${Math.round(20 * scale)}px ${font}`;
            rows.forEach(([lbl, val], idx) => {
              const ry = cardY + (200 + idx * 36) * scale;
              ctx.textAlign = 'left';
              ctx.fillStyle = '#8cb594';
              ctx.fillText(lbl, x + 36 * scale, ry);
              ctx.textAlign = 'right';
              ctx.fillStyle = '#e6f7e9';
              ctx.fillText(val, x + cardW - 36 * scale, ry);
            });
          };

          drawPlayerCard(blockX + 24 * scale, scoreboard.p1Name, finalInfo.s1, finalInfo.p1Stats, finalInfo.winnerSide === 1, '#60a5fa');
          drawPlayerCard(blockX + 24 * scale + cardW + 36 * scale, scoreboard.p2Name, finalInfo.s2, finalInfo.p2Stats, finalInfo.winnerSide === 2, '#f87171');
        } else {
          // Singleplayer (.ttr: 40L / Blitz / QP2) exact #results 3-block layout
          const card1Y = Math.round(68 * scale);
          const card1H = Math.round(220 * scale);
          drawScrollerCard(blockX, card1Y, blockW, card1H);

          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.font = `700 ${Math.round(26 * scale)}px ${font}`;
          ctx.fillStyle = '#b4dec0';
          ctx.fillText(soloHeader, blockX + 24 * scale, card1Y + 18 * scale);

          if (soloBigScore) {
            drawBigScoreText(soloBigScore, cx, card1Y + 125 * scale);
          }

          // Card 2: STATS block with OVERVIEW | FULL tabs + key-value table
          const card2Y = card1Y + card1H + Math.round(18 * scale);
          const rowH = Math.round(33 * scale);
          const rowsCount = Math.max(1, soloStats.length);
          const card2H = Math.round(118 * scale + rowsCount * rowH + 16 * scale);
          drawScrollerCard(blockX, card2Y, blockW, card2H);

          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.font = `700 ${Math.round(26 * scale)}px ${font}`;
          ctx.fillStyle = '#b4dec0';
          ctx.fillText('STATS', blockX + 24 * scale, card2Y + 18 * scale);

          // OVERVIEW | FULL tab bar
          const tabY = card2Y + Math.round(60 * scale);
          const tabW = Math.round((blockW - 48 * scale) / 2);
          const tabH = Math.round(34 * scale);
          ctx.fillStyle = 'rgba(10, 20, 14, 0.85)';
          ctx.fillRect(blockX + 24 * scale, tabY, tabW, tabH);
          ctx.strokeStyle = 'rgba(140, 210, 155, 0.45)';
          ctx.lineWidth = Math.max(1, scale);
          ctx.strokeRect(blockX + 24 * scale, tabY, tabW, tabH);

          ctx.fillStyle = 'rgba(42, 74, 50, 0.55)';
          ctx.fillRect(blockX + 24 * scale + tabW, tabY, tabW, tabH);

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `700 ${Math.round(16 * scale)}px ${font}`;
          ctx.fillStyle = '#e6f7e9';
          ctx.fillText('OVERVIEW', blockX + 24 * scale + tabW / 2, tabY + tabH / 2);
          ctx.fillStyle = '#9ec4a6';
          ctx.fillText('FULL', blockX + 24 * scale + tabW * 1.5, tabY + tabH / 2);

          // Stats table rows
          const tableStartY = tabY + tabH + Math.round(18 * scale);
          ctx.font = `600 ${Math.round(18 * scale)}px ${font}`;
          soloStats.forEach((st, idx) => {
            const ry = tableStartY + idx * rowH + rowH / 2;
            if (idx > 0) {
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(blockX + 24 * scale, tableStartY + idx * rowH);
              ctx.lineTo(blockX + blockW - 24 * scale, tableStartY + idx * rowH);
              ctx.stroke();
            }
            ctx.textAlign = 'left';
            ctx.fillStyle = '#8cb594';
            ctx.fillText(st.label, blockX + 24 * scale, ry);
            ctx.textAlign = 'right';
            ctx.fillStyle = '#e6f7e9';
            ctx.fillText(st.value, blockX + blockW - 24 * scale, ry);
          });

          // Card 3: HANDLING block (ARR / DAS / SDF)
          const card3Y = card2Y + card2H + Math.round(18 * scale);
          const card3H = Math.round(145 * scale);
          if (card3Y + card3H < height - 44 * scale) {
            drawScrollerCard(blockX, card3Y, blockW, card3H);
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.font = `700 ${Math.round(26 * scale)}px ${font}`;
            ctx.fillStyle = '#b4dec0';
            ctx.fillText('HANDLING', blockX + 24 * scale, card3Y + 18 * scale);

            const colW = (blockW - 48 * scale) / 3;
            const handlingCols = [
              ['ARR', `${handlingArr}F`],
              ['DAS', `${handlingDas}F`],
              ['SDF', handlingSdf === '∞' || handlingSdf.toLowerCase() === 'infinity' ? '∞X' : `${handlingSdf}X`],
            ];
            handlingCols.forEach(([lbl, val], idx) => {
              const colX = blockX + 24 * scale + colW * idx;
              if (idx > 0) {
                ctx.strokeStyle = 'rgba(128, 196, 142, 0.16)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(colX, card3Y + 62 * scale);
                ctx.lineTo(colX, card3Y + card3H - 18 * scale);
                ctx.stroke();
              }
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.font = `700 ${Math.round(13 * scale)}px ${font}`;
              ctx.fillStyle = '#6c9274';
              ctx.fillText(lbl, colX + colW / 2, card3Y + 72 * scale);

              ctx.font = `900 ${Math.round(44 * scale)}px ${font}`;
              ctx.fillStyle = '#d4f5da';
              ctx.fillText(val, colX + colW / 2, card3Y + 106 * scale);
            });
          }

          // Bottom footer bar
          if (replayFooter) {
            ctx.fillStyle = 'rgba(8, 14, 10, 0.85)';
            ctx.fillRect(0, height - 34 * scale, width, 34 * scale);
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.font = `600 ${Math.round(14 * scale)}px ${font}`;
            ctx.fillStyle = '#9ec4a6';
            ctx.fillText(replayFooter, 16 * scale, height - 17 * scale);
          }
        }
        if (isZenithTabs && zenithFooterText) {
          ctx.fillStyle = 'rgba(24, 28, 39, 0.92)';
          ctx.fillRect(0, height - fH, width, fH);
          ctx.fillStyle = 'rgba(101, 116, 151, 0.55)';
          ctx.fillRect(0, height - fH, width, Math.max(1, Math.round(1.5 * scale)));
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.font = `600 ${Math.round(17 * scale)}px ${font}`;
          ctx.fillStyle = '#b8c8eb';
          ctx.fillText(zenithFooterText, Math.round(18 * scale), height - fH / 2);
        }
        ctx.restore();

        if (tSec >= resultDurationSec) {
          if (!bgmFadedOut) {
            bgmFadedOut = true;
            try {
              native.audio?.BgmFadeOut?.(fadeOutDur);
            } catch { }
          }
          const fadeOutAlpha = Math.max(0, Math.min(1, (tSec - resultDurationSec) / fadeOutDur));
          ctx.fillStyle = `rgba(0, 0, 0, ${fadeOutAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, width, height);
        }

        await emitFrame({ forceKeyFrame: rf === 0 || rf === Math.round(fps * 0.45) });

        if (rf % Math.max(10, Math.round(fps / 4)) === 0) {
          previewCtx.drawImage(canvas, 0, 0, 320, 180);
          bridge.sendProgress({
            stage: `Rendering Result Screen (${((rf + 1) / fps).toFixed(1)}s)`,
            progress: videoProgress(),
            renderedSeconds: encodedCount / fps,
            frame: encodedCount,
            round: roundNum,
            totalRounds: roundCount,
            previewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.65),
          });
          await window.__timeline.yield();
        }
      }
      const lastRange = roundRanges[roundRanges.length - 1];
      lastRange.endFrame = encodedCount;
      lastRange.audioEndSec = lastRange.audioStartSec + (encodedCount - lastRange.startFrame) / fps;
    }
  }

  // Flush any remaining video frames/chunks before audio mixing
  if (pendingRawFrames.length > 0) {
    await Promise.all(pendingRawFrames);
    pendingRawFrames.length = 0;
  }
  if (videoEncoder) {
    await videoEncoder.flush();
    videoEncoder.close();
    videoEncoder = null;
    await pendingChunkSend;
    if (webCodecsError) throw webCodecsError;
  }

  // 5. Render offline audio (BGM + SFX) aligned per round
  if (window.__zenithPres) {
    try {
      window.__zenithPres.Stop();
    } catch { }
    window.__zenithPres = null;
  }
  if (window.__offlineBgmJobs?.size) {
    await Promise.allSettled([...window.__offlineBgmJobs]);
  }
  bridge.sendProgress({ stage: 'Mixing BGM & SFX audio...', progress: 0.9 });

  // Writes the playlist sequentially into [beginSample, endSample) with a 1.5s fade-out at the end of every song
  const mixCustomBgm = (left, right, total, tracks, songStartSec, endSample, sr, replace, beginSample = 0) => {
    if (!Array.isArray(tracks) || !tracks.length) return;
    const gain = bgmVolume * CUSTOM_BGM_GAIN;
    const end = Math.min(total, endSample);
    const endFadeLen = Math.round(0.5 * sr);
    if (replace) {
      for (let j = 0; j < Math.min(end, beginSample); j++) {
        left[j] = 0;
        right[j] = 0;
      }
    }
    const chData = tracks.map((tr) => ({
      c0: tr.buffer.getChannelData(0),
      c1: tr.buffer.numberOfChannels > 1 ? tr.buffer.getChannelData(1) : tr.buffer.getChannelData(0),
      len: tr.buffer.length,
      songFadeLen: Math.min(Math.round(1.5 * sr), Math.floor(tr.buffer.length * 0.25)),
    }));
    const totalSamplesCycle = chData.reduce((s, d) => s + d.len, 0);
    if (!totalSamplesCycle) return;
    let initOffset = Math.round(Math.max(0, songStartSec) * sr) % totalSamplesCycle;
    let trackIdx = 0;
    let trackPos = 0;
    for (let k = 0; k < chData.length; k++) {
      if (initOffset < chData[k].len) {
        trackIdx = k;
        trackPos = initOffset;
        break;
      }
      initOffset -= chData[k].len;
    }
    for (let j = Math.max(0, beginSample); j < end; j++) {
      const cur = chData[trackIdx];
      let g = j > end - endFadeLen && end < total ? (gain * (end - j)) / endFadeLen : gain;
      if (cur.songFadeLen > 0 && trackPos >= cur.len - cur.songFadeLen) {
        g *= Math.max(0, (cur.len - trackPos) / cur.songFadeLen);
      }
      const l = cur.c0[trackPos] * g;
      const r = cur.c1[trackPos] * g;
      if (replace) {
        left[j] = l;
        right[j] = r;
      } else {
        left[j] = Math.max(-1, Math.min(1, left[j] + l));
        right[j] = Math.max(-1, Math.min(1, right[j] + r));
      }
      if (++trackPos >= cur.len) {
        trackIdx = (trackIdx + 1) % chData.length;
        trackPos = 0;
      }
    }
  };
  // Mixes Quick Play per-floor custom music (with fallback to main playlist or prior floor track)
  const mixQpFloorBgm = (left, right, total, sr, replace, frameOffset = 0, endSampleLimit = total) => {
    if (!isZenith || bgmMode !== 'custom' || !qpHasCustomBgm || !qpFloorSegments.length) return false;
    const gain = bgmVolume * CUSTOM_BGM_GAIN;
    const end = Math.min(total, endSampleLimit);
    const fadeInLen = Math.round(0.15 * sr);
    const fadeOutLen = Math.round(0.45 * sr);
    const endFadeLen = Math.round(0.5 * sr);

    // Resolve each raw floor segment into { startSample, endSample, key, kind, track } and merge identical adjacent keys
    const merged = [];
    let lastFloorTrack = null;
    for (const seg of qpFloorSegments) {
      const s0 = Math.max(0, Math.round(((seg.startFrame - frameOffset) / fps) * sr));
      const s1 = Math.min(end, Math.round(((seg.endFrame - frameOffset) / fps) * sr));
      if (s1 <= s0) continue;
      const sel = resolveQpFloorSelection(seg.floor, lastFloorTrack);
      if (sel?.kind === 'floor') lastFloorTrack = sel.track;
      const key = sel ? sel.key : '__native__';
      const prev = merged[merged.length - 1];
      if (prev && prev.key === key) {
        prev.endSample = s1;
      } else {
        merged.push({ startSample: s0, endSample: s1, key, sel });
      }
    }
    if (!merged.some((m) => m.sel)) return false;

    const playlistData = Array.isArray(customBgmTracks) && customBgmTracks.length > 0
      ? customBgmTracks.map((tr) => ({
        c0: tr.buffer.getChannelData(0),
        c1: tr.buffer.numberOfChannels > 1 ? tr.buffer.getChannelData(1) : tr.buffer.getChannelData(0),
        len: tr.buffer.length,
        songFadeLen: Math.min(Math.round(1.5 * sr), Math.floor(tr.buffer.length * 0.25)),
      }))
      : null;
    let plTrackIdx = 0;
    let plTrackPos = 0;

    // Zero native BGM before the first custom segment only when replacing
    const firstCustomStart = merged.find((m) => m.sel)?.startSample ?? end;
    if (replace) {
      for (let j = 0; j < Math.min(end, firstCustomStart); j++) {
        // Keep native BGM untouched before first custom track starts
      }
    }

    for (let mIdx = 0; mIdx < merged.length; mIdx++) {
      const seg = merged[mIdx];
      if (!seg.sel) continue;
      const segLen = seg.endSample - seg.startSample;
      const hasPrevCustom = mIdx > 0 && Boolean(merged[mIdx - 1].sel);
      const hasNextCustom = mIdx + 1 < merged.length && Boolean(merged[mIdx + 1].sel);
      const isFinalEnd = seg.endSample >= end && end < total;
      const segFadeIn = hasPrevCustom ? Math.min(fadeInLen, Math.floor(segLen * 0.25)) : 0;
      const segFadeOut = isFinalEnd
        ? Math.min(endFadeLen, Math.floor(segLen * 0.5))
        : (hasNextCustom ? Math.min(fadeOutLen, Math.floor(segLen * 0.25)) : 0);

      if (seg.sel.kind === 'floor') {
        const tr = seg.sel.track;
        const c0 = tr.buffer.getChannelData(0);
        const c1 = tr.buffer.numberOfChannels > 1 ? tr.buffer.getChannelData(1) : c0;
        const len = tr.buffer.length;
        const songFadeLen = Math.min(Math.round(1.5 * sr), Math.floor(len * 0.25));
        let pos = 0;
        for (let j = seg.startSample; j < seg.endSample; j++) {
          let g = gain;
          const off = j - seg.startSample;
          if (segFadeIn > 0 && off < segFadeIn) g *= off / segFadeIn;
          if (segFadeOut > 0 && j >= seg.endSample - segFadeOut) g *= Math.max(0, (seg.endSample - j) / segFadeOut);
          if (songFadeLen > 0 && pos >= len - songFadeLen) g *= Math.max(0, (len - pos) / songFadeLen);
          const l = c0[pos] * g;
          const r = c1[pos] * g;
          if (replace) {
            left[j] = l;
            right[j] = r;
          } else {
            left[j] = Math.max(-1, Math.min(1, left[j] + l));
            right[j] = Math.max(-1, Math.min(1, right[j] + r));
          }
          if (++pos >= len) pos = 0;
        }
      } else if (seg.sel.kind === 'playlist' && playlistData) {
        for (let j = seg.startSample; j < seg.endSample; j++) {
          const cur = playlistData[plTrackIdx];
          let g = gain;
          const off = j - seg.startSample;
          if (segFadeIn > 0 && off < segFadeIn) g *= off / segFadeIn;
          if (segFadeOut > 0 && j >= seg.endSample - segFadeOut) g *= Math.max(0, (seg.endSample - j) / segFadeOut);
          if (cur.songFadeLen > 0 && plTrackPos >= cur.len - cur.songFadeLen) {
            g *= Math.max(0, (cur.len - plTrackPos) / cur.songFadeLen);
          }
          const l = cur.c0[plTrackPos] * g;
          const r = cur.c1[plTrackPos] * g;
          if (replace) {
            left[j] = l;
            right[j] = r;
          } else {
            left[j] = Math.max(-1, Math.min(1, left[j] + l));
            right[j] = Math.max(-1, Math.min(1, right[j] + r));
          }
          if (++plTrackPos >= cur.len) {
            plTrackIdx = (plTrackIdx + 1) % playlistData.length;
            plTrackPos = 0;
          }
        }
      }
    }
    return true;
  };
  const totalTimelineSec = Math.max(0.1, window.__timeline.seconds + 0.1);
  const audioCtx = window.__offlinePrimaryAudioCtx || native.audio?._context;
  let sampleRate = 48000;

  if (clip && audioCtx && typeof audioCtx.__renderOfflineMixWindow === 'function') {
    // Clip: only mix the clip's own few seconds
    const rr = roundRanges[0];
    const durSec = (rr.endFrame - rr.startFrame) / fps;
    const customBgm = customBgmTracks !== null ? customBgmTracks : (await loadCustomBgmList(audioCtx.sampleRate || 48000));
    const useCustomClip = isZenith ? (bgmMode === 'custom' && qpHasCustomBgm && qpFloorSegments.length > 0) : Boolean(customBgm && customBgm.length);
    const mix = await audioCtx.__renderOfflineMixWindow(rr.audioStartSec, durSec, { bgmVolume: useCustomClip ? 0 : bgmVolume, sfxVolume });
    sampleRate = mix.sampleRate;
    if (isZenith && useCustomClip) {
      mixQpFloorBgm(mix.left, mix.right, mix.totalSamples, sampleRate, false, rr.startFrame, mix.totalSamples);
    } else if (customBgm && customBgm.length) {
      mixCustomBgm(mix.left, mix.right, mix.totalSamples, customBgm, rr.audioStartSec, mix.totalSamples, sampleRate, false);
    }
    const chunkSize = 262144;
    for (let offset = 0; offset < mix.totalSamples; offset += chunkSize) {
      const len = Math.min(chunkSize, mix.totalSamples - offset);
      const interleaved = new Float32Array(len * 2);
      for (let k = 0; k < len; k++) {
        interleaved[k * 2] = mix.left[offset + k];
        interleaved[k * 2 + 1] = mix.right[offset + k];
      }
      await bridge.sendAudioChunk(interleaved);
    }
  } else if (audioCtx && typeof audioCtx.__renderOfflineMix === 'function') {
    // Mix the music on the video clock so it doesn't jump between rounds
    const customBgm = customBgmTracks !== null ? customBgmTracks : (await loadCustomBgmList(audioCtx.sampleRate || 48000));
    const useCustom = isZenith ? (bgmMode === 'custom' && qpHasCustomBgm && qpFloorSegments.length > 0) : Boolean(customBgm && customBgm.length);
    const splitBgm = roundRanges.length > 1 || useCustom;
    const mix = await audioCtx.__renderOfflineMix(totalTimelineSec, { bgmVolume: splitBgm ? 0 : bgmVolume, sfxVolume });
    sampleRate = mix.sampleRate;
    let bgmMix = null;
    if (splitBgm && bgmVolume > 0) {
      const segs = roundRanges.map((rr) => {
        const v0 = rr.startFrame / fps;
        const dur = (rr.endFrame - rr.startFrame) / fps;
        return { t0: rr.audioStartSec, t1: rr.audioStartSec + dur, v0, v1: v0 + dur };
      });
      const toVideoTime = (t) => {
        if (t <= segs[0].t0) return segs[0].v0 + (t - segs[0].t0);
        for (let k = 0; k < segs.length; k++) {
          const sg = segs[k];
          if (t <= sg.t1) return sg.v0 + (t - sg.t0);
          const next = segs[k + 1];
          if (next && t < next.t0) return sg.v1; // inside a between-rounds gap: hold
        }
        const last = segs[segs.length - 1];
        return last.v1 + (t - last.t1);
      };
      const videoSec = segs[segs.length - 1].v1 + 0.1;
      bgmMix = await audioCtx.__renderOfflineMix(videoSec, { bgmVolume, sfxVolume: 0, mapBgmTime: toVideoTime });
      if (useCustom) {
        const endSample = customBgmEndFrame !== null ? Math.round((customBgmEndFrame / fps) * bgmMix.sampleRate) : bgmMix.totalSamples;
        const beginSample = customBgmStartFrame !== null ? Math.round((customBgmStartFrame / fps) * bgmMix.sampleRate) : 0;
        if (isZenith) {
          mixQpFloorBgm(bgmMix.left, bgmMix.right, bgmMix.totalSamples, bgmMix.sampleRate, true, 0, endSample);
        } else {
          mixCustomBgm(bgmMix.left, bgmMix.right, bgmMix.totalSamples, customBgm, 0, endSample, bgmMix.sampleRate, true, beginSample);
        }
      }
    }

    const chunkSize = 262144;
    let totalAudioSamplesSent = 0;
    for (const rr of roundRanges) {
      const targetCumulativeSamples = Math.round((rr.endFrame / fps) * sampleRate);
      const neededSamples = Math.max(0, targetCumulativeSamples - totalAudioSamplesSent);
      const startSample = Math.max(0, Math.round(rr.audioStartSec * sampleRate));
      const endSample = Math.min(mix.totalSamples, startSample + neededSamples);
      const chunkStartTotal = totalAudioSamplesSent;
      totalAudioSamplesSent += Math.max(0, endSample - startSample);
      for (let offset = startSample; offset < endSample; offset += chunkSize) {
        const len = Math.min(chunkSize, endSample - offset);
        const interleaved = new Float32Array(len * 2);
        const outBase = chunkStartTotal + (offset - startSample);
        for (let k = 0; k < len; k++) {
          let l = mix.left[offset + k];
          let r = mix.right[offset + k];
          if (bgmMix) {
            const j = outBase + k;
            if (j < bgmMix.totalSamples) {
              l = Math.max(-1, Math.min(1, l + bgmMix.left[j]));
              r = Math.max(-1, Math.min(1, r + bgmMix.right[j]));
            }
          }
          interleaved[k * 2] = l;
          interleaved[k * 2 + 1] = r;
        }
        await bridge.sendAudioChunk(interleaved);
      }
    }
  }

  return {
    encodedFrames: encodedCount,
    totalSimulatedFrames: totalSimFrames,
    fps,
    sampleRate,
    finished: finishedAll,
    roundRanges,
    sfxCount: window.__offlineSfx?.length || 0,
    bgmOpsCount: window.__offlineBgmOps?.length || 0,
  };
};

window.__updateLayoutSnapshot = function (nextOpts) {
  if (!window.__layoutSnapCtx || typeof window.__layoutSnapCtx.renderFrame !== 'function') {
    return null;
  }
  return window.__layoutSnapCtx.renderFrame(nextOpts || {});
};
true;
