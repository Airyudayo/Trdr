// Tabs, Sliding Indicator, Theme & Settings Modal
const tabBtns = document.querySelectorAll('.tab-btn');
const tabPanels = document.querySelectorAll('.tab-panel');
const tabIndicator = document.getElementById('tabIndicator');
const settingsBtn = document.getElementById('settingsBtn');
const settingsModal = document.getElementById('settingsModal');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const doneSettingsBtn = document.getElementById('doneSettingsBtn');
const themeSelect = document.getElementById('themeSelect');
const disableBlurCheck = document.getElementById('disableBlurCheck');
const firstRoundCountdownCheck = document.getElementById('firstRoundCountdownCheck');
const autoCheckUpdateCheck = document.getElementById('autoCheckUpdateCheck');
const showUpToDateToastCheck = document.getElementById('showUpToDateToastCheck');
const checkUpdateBtn = document.getElementById('checkUpdateBtn');
const updateCheckStatus = document.getElementById('updateCheckStatus');
const updateToast = document.getElementById('updateToast');
const updateToastTitle = document.getElementById('updateToastTitle');
const updateToastSub = document.getElementById('updateToastSub');
const updateToastOpenBtn = document.getElementById('updateToastOpenBtn');
const updateToastCloseBtn = document.getElementById('updateToastCloseBtn');

function moveTabIndicator(btn) {
  if (!btn || !tabIndicator) return;
  tabIndicator.style.height = `${btn.offsetHeight - 20}px`;
  tabIndicator.style.transform = `translateY(${btn.offsetTop + 10}px)`;
}

function applyTheme(theme) {
  const mode = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', mode);
  themeSelect.value = mode;
  localStorage.setItem('appTheme', mode);
}

function applyDisableBlur(disabled) {
  const on = Boolean(disabled);
  document.documentElement.classList.toggle('no-blur', on);
  if (disableBlurCheck) disableBlurCheck.checked = on;
  localStorage.setItem('disableBlur', on ? '1' : '0');
}

applyTheme(localStorage.getItem('appTheme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));
applyDisableBlur(localStorage.getItem('disableBlur') === '1');
disableBlurCheck?.addEventListener('change', () => applyDisableBlur(disableBlurCheck.checked));

function applyFirstRoundCountdown(enabled) {
  const on = Boolean(enabled);
  if (firstRoundCountdownCheck) firstRoundCountdownCheck.checked = on;
  localStorage.setItem('firstRoundCountdown', on ? '1' : '0');
}
applyFirstRoundCountdown(localStorage.getItem('firstRoundCountdown') !== '0');
firstRoundCountdownCheck?.addEventListener('change', () => applyFirstRoundCountdown(firstRoundCountdownCheck.checked));

let latestReleaseUrl = 'https://github.com/Airyudayo/Trdr/releases';
let updateToastHideTimer = null;
function applyAutoCheckUpdate(enabled) {
  const on = Boolean(enabled);
  if (autoCheckUpdateCheck) autoCheckUpdateCheck.checked = on;
  localStorage.setItem('autoCheckUpdate', on ? '1' : '0');
}
applyAutoCheckUpdate(localStorage.getItem('autoCheckUpdate') !== '0');
autoCheckUpdateCheck?.addEventListener('change', () => applyAutoCheckUpdate(autoCheckUpdateCheck.checked));

function applyShowUpToDateToast(enabled) {
  const on = Boolean(enabled);
  if (showUpToDateToastCheck) showUpToDateToastCheck.checked = on;
  localStorage.setItem('showUpToDateToast', on ? '1' : '0');
}
applyShowUpToDateToast(localStorage.getItem('showUpToDateToast') !== '0');
showUpToDateToastCheck?.addEventListener('change', () => applyShowUpToDateToast(showUpToDateToastCheck.checked));

function showUpdateToast() {
  if (!updateToast) return;
  updateToast.classList.remove('hidden');
  void updateToast.offsetWidth;
  updateToast.classList.add('is-visible');
}

function hideUpdateToast() {
  if (!updateToast) return;
  updateToast.classList.remove('is-visible');
}

updateToast?.addEventListener('transitionend', (e) => {
  if (e.propertyName === 'transform' && !updateToast.classList.contains('is-visible')) {
    updateToast.classList.add('hidden');
  }
});

async function runUpdateCheck({ silent = false } = {}) {
  if (!window.api?.checkUpdate) return;
  if (checkUpdateBtn) checkUpdateBtn.disabled = true;
  if (!silent && updateCheckStatus) updateCheckStatus.textContent = 'Checking GitHub Releases...';
  if (updateToastHideTimer) {
    clearTimeout(updateToastHideTimer);
    updateToastHideTimer = null;
  }
  try {
    const res = await window.api.checkUpdate();
    if (res?.hasUpdate) {
      latestReleaseUrl = res.releaseUrl || latestReleaseUrl;
      if (updateCheckStatus) updateCheckStatus.textContent = `Update available: v${res.latestVersion}`;
      if (updateToastTitle) updateToastTitle.textContent = `Update available: v${res.latestVersion}`;
      if (updateToastSub) updateToastSub.textContent = `Current: v${res.currentVersion} · GitHub Release`;
      updateToastOpenBtn?.classList.remove('hidden');
      showUpdateToast();
    } else {
      const curVer = res?.currentVersion || '0.5.0';
      if (updateCheckStatus) {
        updateCheckStatus.textContent = `Up to date (v${curVer})`;
      }
      if (showUpToDateToastCheck?.checked || !silent) {
        if (updateToastTitle) updateToastTitle.textContent = 'Trdr is up to date';
        if (updateToastSub) updateToastSub.textContent = `Latest version: v${curVer}`;
        updateToastOpenBtn?.classList.add('hidden');
        showUpdateToast();
        updateToastHideTimer = setTimeout(() => {
          hideUpdateToast();
        }, 5000);
      }
    }
  } catch (err) {
    if (!silent && updateCheckStatus) {
      updateCheckStatus.textContent = `Check failed: ${err?.message || err}`;
    }
  } finally {
    if (checkUpdateBtn) checkUpdateBtn.disabled = false;
  }
}

checkUpdateBtn?.addEventListener('click', () => runUpdateCheck({ silent: false }));
updateToastOpenBtn?.addEventListener('click', () => window.api?.openExternal?.(latestReleaseUrl));
updateToastCloseBtn?.addEventListener('click', () => hideUpdateToast());
setTimeout(() => {
  if (autoCheckUpdateCheck?.checked) runUpdateCheck({ silent: true });
}, 1500);

// Tab switching with a directional slide: the new page enters from below when the
// target tab sits lower in the sidebar, and from above when it sits higher.
const TAB_ENTER_PX = 40;
const TAB_LEAVE_PX = 20;
const TAB_EASE_OUT = 'cubic-bezier(0.1, 0.9, 0.2, 1)';
const tabBtnList = Array.from(tabBtns);
const reduceMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const panelAnims = new WeakMap();

function cancelPanelAnim(panel) {
  const anim = panelAnims.get(panel);
  if (anim) {
    anim.cancel();
    panelAnims.delete(panel);
  }
}

function playPanelAnim(panel, keyframes, options) {
  cancelPanelAnim(panel);
  const anim = panel.animate(keyframes, options);
  panelAnims.set(panel, anim);
  return anim;
}

function switchTab(btn) {
  const currentBtn = document.querySelector('.tab-btn.active');
  if (!btn || btn === currentBtn) return;

  const prevPanel = document.querySelector('.tab-panel.active');
  const nextPanel = document.getElementById(`tab-${btn.dataset.tab}`);
  if (!nextPanel) return;

  tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
  moveTabIndicator(btn);

  // Drop leftovers from a previous, still-running transition.
  tabPanels.forEach((p) => {
    if (p !== prevPanel && p !== nextPanel) {
      cancelPanelAnim(p);
      p.classList.remove('active', 'leaving');
    }
  });
  nextPanel.classList.remove('leaving');
  nextPanel.classList.add('active');
  nextPanel.scrollTop = 0;

  if (reduceMotionQuery.matches) {
    cancelPanelAnim(nextPanel);
    if (prevPanel && prevPanel !== nextPanel) {
      cancelPanelAnim(prevPanel);
      prevPanel.classList.remove('active', 'leaving');
    }
    return;
  }

  // +1 = moving down the sidebar (content rises from below), -1 = moving up.
  const dir = tabBtnList.indexOf(btn) > tabBtnList.indexOf(currentBtn) ? 1 : -1;

  if (prevPanel && prevPanel !== nextPanel) {
    prevPanel.classList.remove('active');
    prevPanel.classList.add('leaving');
    playPanelAnim(
      prevPanel,
      [
        { opacity: 1, transform: 'translateY(0)' },
        { opacity: 0, transform: `translateY(${-dir * TAB_LEAVE_PX}px)` },
      ],
      { duration: 140, easing: 'cubic-bezier(0.7, 0, 1, 1)', fill: 'forwards' }
    ).onfinish = () => {
      cancelPanelAnim(prevPanel);
      prevPanel.classList.remove('leaving');
    };
  }

  playPanelAnim(
    nextPanel,
    [
      { opacity: 0, transform: `translateY(${dir * TAB_ENTER_PX}px)` },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: 340, delay: 60, easing: TAB_EASE_OUT, fill: 'backwards' }
  ).onfinish = () => cancelPanelAnim(nextPanel);
}

for (const btn of tabBtns) {
  btn.addEventListener('click', () => switchTab(btn));
}

window.addEventListener('resize', () => {
  moveTabIndicator(document.querySelector('.tab-btn.active'));
});
requestAnimationFrame(() => moveTabIndicator(document.querySelector('.tab-btn.active')));

// Collapsible sidebar: icons only, expands over the content on hover
const appEl = document.querySelector('.app');
const sidebar = document.querySelector('.topbar');
const navToggleBtn = document.getElementById('navToggleBtn');

function setSidebarCollapsed(collapsed) {
  appEl.classList.toggle('nav-collapsed', collapsed);
  navToggleBtn.setAttribute('aria-expanded', String(!collapsed));
  localStorage.setItem('navCollapsed', String(collapsed));
}

setSidebarCollapsed(localStorage.getItem('navCollapsed') !== 'false');
navToggleBtn.addEventListener('click', () => {
  const collapse = !appEl.classList.contains('nav-collapsed');
  setSidebarCollapsed(collapse);
  // Stay collapsed until the pointer leaves, so the click has a visible result
  sidebar.classList.toggle('hold', collapse);
  navToggleBtn.blur();
});
sidebar.addEventListener('mouseleave', () => sidebar.classList.remove('hold'));

function toggleSettings(open) {
  settingsModal.classList.toggle('open', open);
  settingsModal.setAttribute('aria-hidden', open ? 'false' : 'true');
}
settingsBtn.addEventListener('click', () => toggleSettings(true));
closeSettingsBtn.addEventListener('click', () => toggleSettings(false));
doneSettingsBtn.addEventListener('click', () => toggleSettings(false));
settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) toggleSettings(false);
});

// Client & Appearance Settings
const clientBadge = document.getElementById('clientBadge');
const cachePathInput = document.getElementById('cachePathInput');
const setupBtn = document.getElementById('setupBtn');
const appearanceInput = document.getElementById('appearanceInput');
const pickAppearanceBtn = document.getElementById('pickAppearanceBtn');
const clearAppearanceBtn = document.getElementById('clearAppearanceBtn');

// Render Tab Elements
const dropZone = document.getElementById('dropZone');
const pickReplayBtn = document.getElementById('pickReplayBtn');
const replayIdInput = document.getElementById('replayIdInput');
const fetchReplayBtn = document.getElementById('fetchReplayBtn');
const replayMeta = document.getElementById('replayMeta');
const metaFile = document.getElementById('metaFile');
const metaPlayers = document.getElementById('metaPlayers');
const metaMode = document.getElementById('metaMode');
const metaDuration = document.getElementById('metaDuration');
const outputInput = document.getElementById('outputInput');
const pickOutputBtn = document.getElementById('pickOutputBtn');
const resSelect = document.getElementById('resSelect');
const fpsSelect = document.getElementById('fpsSelect');
const roundsDropdown = document.getElementById('roundsDropdown');
const roundsDropdownBtn = document.getElementById('roundsDropdownBtn');
const roundsSummary = document.getElementById('roundsSummary');
const roundsDropdownMenu = document.getElementById('roundsDropdownMenu');
const roundsAllBtn = document.getElementById('roundsAllBtn');
const roundsNoneBtn = document.getElementById('roundsNoneBtn');
const roundsChecklist = document.getElementById('roundsChecklist');
const countdownCheck = document.getElementById('countdownCheck');
const countdownLabel = document.getElementById('countdownLabel');
const profileCheck = document.getElementById('profileCheck');
const scoreboardCheck = document.getElementById('scoreboardCheck');
const scoreboardLabel = document.getElementById('scoreboardLabel');
const winnerScreenCheck = document.getElementById('winnerScreenCheck');
const winnerScreenLabel = document.getElementById('winnerScreenLabel');
const resultScreenCheck = document.getElementById('resultScreenCheck');
const headerCheck = document.getElementById('headerCheck');
const splitRoundsCheck = document.getElementById('splitRoundsCheck');

// Live Render Monitor Elements
const encoderBadge = document.getElementById('encoderBadge');
const livePreviewImg = document.getElementById('livePreviewImg');
const livePreviewPlaceholder = document.getElementById('livePreviewPlaceholder');
const teleFrame = document.getElementById('teleFrame');
const teleTime = document.getElementById('teleTime');
const teleRound = document.getElementById('teleRound');
const teleSpeed = document.getElementById('teleSpeed');
const statusText = document.getElementById('statusText');
const pctText = document.getElementById('pctText');
const progressBar = document.getElementById('progressBar');
const renderBtn = document.getElementById('renderBtn');
const stopBtn = document.getElementById('stopBtn');
const openFolderBtn = document.getElementById('openFolderBtn');

// Engine Tab Elements (Graphics + Gameplay)
const graphicsSelect = document.getElementById('graphicsSelect');
const encoderSelect = document.getElementById('encoderSelect');
const bgOpacityRange = document.getElementById('bgOpacityRange');
const bgOpacityVal = document.getElementById('bgOpacityVal');
const boardOpacityRange = document.getElementById('boardOpacityRange');
const boardOpacityVal = document.getElementById('boardOpacityVal');
const gridOpacityRange = document.getElementById('gridOpacityRange');
const gridOpacityVal = document.getElementById('gridOpacityVal');
const shadowOpacityRange = document.getElementById('shadowOpacityRange');
const shadowOpacityVal = document.getElementById('shadowOpacityVal');
const particlesRange = document.getElementById('particlesRange');
const particlesVal = document.getElementById('particlesVal');
const bloomRange = document.getElementById('bloomRange');
const bloomVal = document.getElementById('bloomVal');
const chromaRange = document.getElementById('chromaRange');
const chromaVal = document.getElementById('chromaVal');
const flashwaveRange = document.getElementById('flashwaveRange');
const flashwaveVal = document.getElementById('flashwaveVal');
const bouncinessRange = document.getElementById('bouncinessRange');
const bouncinessVal = document.getElementById('bouncinessVal');
const shakinessRange = document.getElementById('shakinessRange');
const shakinessVal = document.getElementById('shakinessVal');
const bgmVolumeRange = document.getElementById('bgmVolumeRange');
const bgmVolumeVal = document.getElementById('bgmVolumeVal');
const sfxVolumeRange = document.getElementById('sfxVolumeRange');
const sfxVolumeVal = document.getElementById('sfxVolumeVal');
const actionTextSelect = document.getElementById('actionTextSelect');
const colorShadowCheck = document.getElementById('colorShadowCheck');
const kosCheck = document.getElementById('kosCheck');
const fireCheck = document.getElementById('fireCheck');
const spinCheck = document.getElementById('spinCheck');
const invertCheck = document.getElementById('invertCheck');
const resetEngineBtn = document.getElementById('resetEngineBtn');

const rangeBindings = [
  [bgOpacityRange, bgOpacityVal],
  [boardOpacityRange, boardOpacityVal],
  [gridOpacityRange, gridOpacityVal],
  [shadowOpacityRange, shadowOpacityVal],
  [particlesRange, particlesVal],
  [bloomRange, bloomVal],
  [chromaRange, chromaVal],
  [flashwaveRange, flashwaveVal],
  [bouncinessRange, bouncinessVal],
  [shakinessRange, shakinessVal],
  [bgmVolumeRange, bgmVolumeVal],
  [sfxVolumeRange, sfxVolumeVal],
];

const ENGINE_STORAGE_KEY = 'engineConfig';
const engineValueControls = [
  ['graphics', graphicsSelect],
  ['bgOpacity', bgOpacityRange],
  ['boardOpacity', boardOpacityRange],
  ['gridOpacity', gridOpacityRange],
  ['shadowOpacity', shadowOpacityRange],
  ['particles', particlesRange],
  ['bloom', bloomRange],
  ['chroma', chromaRange],
  ['flashwave', flashwaveRange],
  ['bounciness', bouncinessRange],
  ['shakiness', shakinessRange],
  ['bgmVolume', bgmVolumeRange],
  ['sfxVolume', sfxVolumeRange],
  ['actionText', actionTextSelect],
];
const engineCheckControls = [
  ['colorShadow', colorShadowCheck],
  ['kos', kosCheck],
  ['fire', fireCheck],
  ['spin', spinCheck],
  ['invert', invertCheck],
];

function saveEngineConfig() {
  try {
    const data = {};
    for (const [key, el] of engineValueControls) data[key] = el.value;
    for (const [key, el] of engineCheckControls) data[key] = el.checked;
    localStorage.setItem(ENGINE_STORAGE_KEY, JSON.stringify(data));
  } catch { }
}

function loadEngineConfig() {
  try {
    const raw = localStorage.getItem(ENGINE_STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return;
    for (const [key, el] of engineValueControls) {
      if (data[key] !== undefined) {
        if (key === 'shakiness') {
          el.value = String(Math.max(0, Math.min(110, Number(data[key]) || 0)));
        } else {
          el.value = String(data[key]);
        }
      }
    }
    for (const [key, el] of engineCheckControls) {
      if (typeof data[key] === 'boolean') el.checked = data[key];
    }
    for (const [input, label] of rangeBindings) {
      label.textContent = `${input.value}%`;
    }
  } catch { }
}

for (const [input, label] of rangeBindings) {
  input.addEventListener('input', () => {
    label.textContent = `${input.value}%`;
    saveEngineConfig();
  });
}

for (const [, el] of [
  ['graphics', graphicsSelect],
  ['actionText', actionTextSelect],
  ...engineCheckControls,
]) {
  el.addEventListener('change', saveEngineConfig);
}

loadEngineConfig();

resetEngineBtn.addEventListener('click', () => {
  graphicsSelect.value = 'high';
  bgOpacityRange.value = '85';
  boardOpacityRange.value = '85';
  gridOpacityRange.value = '10';
  shadowOpacityRange.value = '15';
  particlesRange.value = '60';
  bloomRange.value = '100';
  chromaRange.value = '50';
  flashwaveRange.value = '100';
  bouncinessRange.value = '100';
  shakinessRange.value = '100';
  bgmVolumeRange.value = '100';
  sfxVolumeRange.value = '100';
  actionTextSelect.value = 'all';
  colorShadowCheck.checked = false;
  kosCheck.checked = true;
  fireCheck.checked = true;
  spinCheck.checked = true;
  invertCheck.checked = false;
  for (const [input, label] of rangeBindings) {
    label.textContent = `${input.value}%`;
  }
  saveEngineConfig();
});

let selectedReplayPath = null;
let lastOutputPath = null;
let busy = false;
let totalReplayRounds = 0;
let isSingleplayerReplay = false;

function getSelectedRoundsSpec() {
  const boxes = [...roundsChecklist.querySelectorAll('input[type="checkbox"]')];
  if (boxes.length === 0) return '';
  const checked = boxes.filter((b) => b.checked).map((b) => b.value);
  if (checked.length === 0 || checked.length === boxes.length) return '';
  return checked.join(',');
}

function updateRoundsSummary() {
  const boxes = [...roundsChecklist.querySelectorAll('input[type="checkbox"]')];
  if (boxes.length === 0) {
    roundsSummary.textContent = 'All Rounds';
    return;
  }
  const checked = boxes.filter((b) => b.checked).map((b) => b.value);
  if (checked.length === boxes.length) {
    roundsSummary.textContent = `All (${boxes.length})`;
  } else if (checked.length === 0) {
    roundsSummary.textContent = 'None selected';
  } else if (checked.length === 1) {
    roundsSummary.textContent = `Round ${checked[0]}`;
  } else {
    roundsSummary.textContent = `Rounds ${checked.join(', ')}`;
  }
}

function populateRoundsChecklist(roundCount, singleplayer = false) {
  totalReplayRounds = roundCount;
  isSingleplayerReplay = Boolean(singleplayer);
  roundsChecklist.innerHTML = '';
  roundsDropdownMenu.classList.add('hidden');

  if (singleplayer) {
    roundsDropdownBtn.disabled = true;
    roundsSummary.textContent = 'Solo (1)';
    roundsDropdown.setAttribute('data-tooltip', 'Solo replays (.ttr / 40L / Blitz) only have 1 round.');
    return;
  }

  roundsDropdown.removeAttribute('data-tooltip');
  for (let i = 1; i <= roundCount; i++) {
    const label = document.createElement('label');
    label.className = 'check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = String(i);
    cb.checked = true;
    cb.addEventListener('change', () => {
      updateRoundsSummary();
      updateButtons();
    });
    const span = document.createElement('span');
    span.textContent = `Round ${i}`;
    label.appendChild(cb);
    label.appendChild(span);
    roundsChecklist.appendChild(label);
  }
  roundsDropdownBtn.disabled = roundCount <= 0;
  updateRoundsSummary();
}

roundsDropdownBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  roundsDropdownMenu.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  if (!roundsDropdown.contains(e.target)) {
    roundsDropdownMenu.classList.add('hidden');
  }
});

roundsAllBtn.addEventListener('click', () => {
  roundsChecklist.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = true;
  });
  updateRoundsSummary();
  updateButtons();
});

roundsNoneBtn.addEventListener('click', () => {
  roundsChecklist.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = false;
  });
  updateRoundsSummary();
  updateButtons();
});

function updateButtons() {
  const anyRoundSelected =
    isSingleplayerReplay ||
    totalReplayRounds === 0 ||
    roundsChecklist.querySelectorAll('input[type="checkbox"]:checked').length > 0;
  renderBtn.disabled = busy || !selectedReplayPath || !outputInput.value.trim() || !anyRoundSelected;
  setupBtn.disabled = busy;
  if (fetchReplayBtn) fetchReplayBtn.disabled = busy || !replayIdInput?.value.trim();
  stopBtn.classList.toggle('hidden', !busy);
  stopBtn.disabled = !busy;
  updatePreviewUi();
}

async function refreshClientStatus() {
  const status = await window.api.getClientStatus();
  cachePathInput.value = status.cacheDir || '';
  if (status.ready) {
    clientBadge.textContent = 'Engine Ready';
    clientBadge.className = 'badge badge-ok';
  } else {
    clientBadge.textContent = 'Setup Needed';
    clientBadge.className = 'badge badge-warn';
  }
}

let outputAutoGenerated = true;

function sanitizeFilenamePart(name) {
  return String(name || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildSuggestedOutputFilename(info) {
  const players = Array.isArray(info.players) ? info.players.map(sanitizeFilenamePart).filter(Boolean) : [];
  if (!info.singleplayer) {
    const p1 = players[0] || 'Player_1';
    const p2 = players[1] || 'Player_2';
    return `${p1}_vs_${p2}.mp4`;
  }
  const player = players[0] || 'Player';
  const modeLower = String(info.mode || '').toLowerCase();
  const modeMap = {
    zenith: 'Zenith',
    zenithex: 'Zenith',
    '40l': '40lines',
    blitz: 'blitz',
  };
  const modeLabel = modeMap[modeLower] || sanitizeFilenamePart(info.mode || 'solo') || 'solo';
  return `${player}_${modeLabel}.mp4`;
}

function replaceBasename(filePath, newFilename) {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (idx === -1) return newFilename;
  return filePath.slice(0, idx + 1) + newFilename;
}

async function loadReplayFile(filePath, outputDirFromPath = null) {
  try {
    const info = await window.api.inspectReplay(filePath);
    if (previewActive) {
      await window.api.stopPreview();
      previewActive = false;
      previewReady = false;
      previewPlaying = false;
      previewDirty = false;
      previewTimeSec = 0;
      previewMarkers = [];
      renderPreviewMarkers([], 1);
      if (previewRoundsBar) previewRoundsBar.innerHTML = '';
      if (previewViewportImg) {
        previewViewportImg.removeAttribute('src');
        previewViewportImg.classList.add('hidden');
      }
      if (previewPlaceholder) previewPlaceholder.classList.remove('hidden');
      if (previewPlaceholderTitle) previewPlaceholderTitle.textContent = 'No active preview';
      if (previewPlaceholderSub) previewPlaceholderSub.textContent = 'Click "Load Preview" to boot TETR.IO engine and scrub frames before rendering';
      if (previewBadge) {
        previewBadge.textContent = 'IDLE';
        previewBadge.classList.remove('live');
      }
      if (previewStatusText) previewStatusText.textContent = 'Replay changed · Click "Load Preview" to preview the new replay';
    }
    selectedReplayPath = info.path;
    metaFile.textContent = info.filename;
    metaPlayers.textContent = info.players.join(' vs ') || 'Unknown';
    metaMode.textContent = `${info.mode} · ${info.roundCount} round${info.roundCount > 1 ? 's' : ''}`;
    metaDuration.textContent = `~${info.estimatedSeconds}s`;
    replayMeta.classList.remove('hidden');
    if (previewMetaLine) {
      previewMetaLine.textContent = `${info.filename} · ${info.players.join(' vs ') || 'Solo'} · ${info.mode} (${info.roundCount} round${info.roundCount > 1 ? 's' : ''})`;
    }
    updatePreviewUi();
    if (previewTabBtn) {
      previewTabBtn.classList.remove('is-attention');
      void previewTabBtn.offsetWidth;
      previewTabBtn.classList.add('is-attention');
    }

    if (!outputInput.value.trim() || outputAutoGenerated) {
      const basePath = outputDirFromPath || info.path;
      outputInput.value = replaceBasename(basePath, buildSuggestedOutputFilename(info));
      outputAutoGenerated = true;
    }
    populateRoundsChecklist(info.roundCount || 1, Boolean(info.singleplayer));
    const modeLower = String(info.mode || '').toLowerCase();
    const isQp2 = modeLower === 'zenith' || modeLower === 'zenithex';
    if (isQp2) {
      countdownCheck.checked = false;
      countdownCheck.disabled = true;
      countdownLabel.title = 'Countdown cannot be enabled for Quick Play 2 replays.';
    } else {
      countdownCheck.disabled = false;
      countdownLabel.title = '';
    }
    if (winnerScreenCheck) {
      if (isQp2 || info.singleplayer) {
        winnerScreenCheck.checked = false;
        winnerScreenCheck.disabled = true;
        if (winnerScreenLabel) {
          winnerScreenLabel.title = isQp2
            ? 'Winner Screen is not available for Quick Play 2 (Zenith) replays.'
            : 'Winner Screen is only available for multiplayer (.ttrm) replays.';
        }
      } else {
        if (winnerScreenCheck.disabled) winnerScreenCheck.checked = true;
        winnerScreenCheck.disabled = false;
        if (winnerScreenLabel) winnerScreenLabel.title = '';
      }
    }
    if (info.singleplayer) {
      scoreboardCheck.checked = false;
      scoreboardCheck.disabled = true;
      scoreboardLabel.title = 'Scoreboard cannot be enabled for singleplayer (.ttr) replays.';
    } else {
      if (scoreboardCheck.disabled) scoreboardCheck.checked = true;
      scoreboardCheck.disabled = false;
      scoreboardLabel.title = '';
    }
    statusText.textContent = 'Replay loaded and ready to render.';
    updateButtons();
  } catch (err) {
    statusText.textContent = `Error loading replay: ${err.message}`;
  }
}

const searchResultsPanel = document.getElementById('searchResultsPanel');
const searchPlayerAvatar = document.getElementById('searchPlayerAvatar');
const searchPlayerFlag = document.getElementById('searchPlayerFlag');
const searchPlayerName = document.getElementById('searchPlayerName');
const searchPlayerRankWrap = document.getElementById('searchPlayerRankWrap');
const searchPlayerRankIcon = document.getElementById('searchPlayerRankIcon');
const searchPlayerStanding = document.getElementById('searchPlayerStanding');
const searchPlayerMeta = document.getElementById('searchPlayerMeta');
const searchReplayList = document.getElementById('searchReplayList');
const clearSearchBtn = document.getElementById('clearSearchBtn');
const closeSearchPanelBtn = document.getElementById('closeSearchPanelBtn');
const searchTabIndicator = document.getElementById('searchTabIndicator');
const searchTabBtns = [...document.querySelectorAll('.search-tab')];
const searchBarWrap = document.querySelector('.search-bar-wrap');

let lastSearchResult = null;
let activeSearchMode = 'league';
let expandedLeagueReplayId = null;

function fmtDecHtml(num, digits = 2) {
  const n = Number(num);
  if (!Number.isFinite(n)) return '-';
  const s = n.toFixed(digits);
  const dot = s.indexOf('.');
  if (dot < 0) return s;
  const intPart = Number(s.slice(0, dot)).toLocaleString();
  return `${intPart}<span class="dec">${s.slice(dot)}</span>`;
}

function fmtRoundTime(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `:${String(s).padStart(2, '0')}`;
}

const defaultAvatarCache = new Map();

function md5Hex(str) {
  function cmn(q, a, b, x, s, t) {
    a = (((a + q) | 0) + ((x + t) | 0)) | 0;
    return (((a << s) | (a >>> (32 - s))) + b) | 0;
  }
  const ff = (a, b, c, d, x, s, t) => cmn((b & c) | (~b & d), a, b, x, s, t);
  const gg = (a, b, c, d, x, s, t) => cmn((b & d) | (c & ~d), a, b, x, s, t);
  const hh = (a, b, c, d, x, s, t) => cmn(b ^ c ^ d, a, b, x, s, t);
  const ii = (a, b, c, d, x, s, t) => cmn(c ^ (b | ~d), a, b, x, s, t);
  const bytes = new TextEncoder().encode(str);
  const n = bytes.length;
  const words = new Int32Array((((n + 8) >> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[n >> 2] |= 0x80 << ((n % 4) * 8);
  words[words.length - 2] = n * 8;
  let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
  for (let i = 0; i < words.length; i += 16) {
    const oa = a, ob = b, oc = c, od = d;
    a = ff(a, b, c, d, words[i], 7, -680876936); d = ff(d, a, b, c, words[i + 1], 12, -389564586);
    c = ff(c, d, a, b, words[i + 2], 17, 606105819); b = ff(b, c, d, a, words[i + 3], 22, -1044525330);
    a = ff(a, b, c, d, words[i + 4], 7, -176418897); d = ff(d, a, b, c, words[i + 5], 12, 1200080426);
    c = ff(c, d, a, b, words[i + 6], 17, -1473231341); b = ff(b, c, d, a, words[i + 7], 22, -45705983);
    a = ff(a, b, c, d, words[i + 8], 7, 1770035416); d = ff(d, a, b, c, words[i + 9], 12, -1958414417);
    c = ff(c, d, a, b, words[i + 10], 17, -42063); b = ff(b, c, d, a, words[i + 11], 22, -1990404162);
    a = ff(a, b, c, d, words[i + 12], 7, 1804603682); d = ff(d, a, b, c, words[i + 13], 12, -40341101);
    c = ff(c, d, a, b, words[i + 14], 17, -1502002290); b = ff(b, c, d, a, words[i + 15], 22, 1236535329);
    a = gg(a, b, c, d, words[i + 1], 5, -165796510); d = gg(d, a, b, c, words[i + 6], 9, -1069501632);
    c = gg(c, d, a, b, words[i + 11], 14, 643717713); b = gg(b, c, d, a, words[i], 20, -373897302);
    a = gg(a, b, c, d, words[i + 5], 5, -701558691); d = gg(d, a, b, c, words[i + 10], 9, 38016083);
    c = gg(c, d, a, b, words[i + 15], 14, -660478335); b = gg(b, c, d, a, words[i + 4], 20, -405537848);
    a = gg(a, b, c, d, words[i + 9], 5, 568446438); d = gg(d, a, b, c, words[i + 14], 9, -1019803690);
    c = gg(c, d, a, b, words[i + 3], 14, -187363961); b = gg(b, c, d, a, words[i + 8], 20, 1163531501);
    a = gg(a, b, c, d, words[i + 13], 5, -1444681467); d = gg(d, a, b, c, words[i + 2], 9, -51403784);
    c = gg(c, d, a, b, words[i + 7], 14, 1735328473); b = gg(b, c, d, a, words[i + 12], 20, -1926607734);
    a = hh(a, b, c, d, words[i + 5], 4, -378558); d = hh(d, a, b, c, words[i + 8], 11, -2022574463);
    c = hh(c, d, a, b, words[i + 11], 16, 1839030562); b = hh(b, c, d, a, words[i + 14], 23, -35309556);
    a = hh(a, b, c, d, words[i + 1], 4, -1530992060); d = hh(d, a, b, c, words[i + 4], 11, 1272893353);
    c = hh(c, d, a, b, words[i + 7], 16, -155497632); b = hh(b, c, d, a, words[i + 10], 23, -1094730640);
    a = hh(a, b, c, d, words[i + 13], 4, 681279174); d = hh(d, a, b, c, words[i], 11, -358537222);
    c = hh(c, d, a, b, words[i + 3], 16, -722521979); b = hh(b, c, d, a, words[i + 6], 23, 76029189);
    a = hh(a, b, c, d, words[i + 9], 4, -640364487); d = hh(d, a, b, c, words[i + 12], 11, -421815835);
    c = hh(c, d, a, b, words[i + 15], 16, 530742520); b = hh(b, c, d, a, words[i + 2], 23, -995338651);
    a = ii(a, b, c, d, words[i], 6, -198630844); d = ii(d, a, b, c, words[i + 7], 10, 1126891415);
    c = ii(c, d, a, b, words[i + 14], 15, -1416354905); b = ii(b, c, d, a, words[i + 5], 21, -57434055);
    a = ii(a, b, c, d, words[i + 12], 6, 1700485571); d = ii(d, a, b, c, words[i + 3], 10, -1894986606);
    c = ii(c, d, a, b, words[i + 10], 15, -1051523); b = ii(b, c, d, a, words[i + 1], 21, -2054922799);
    a = ii(a, b, c, d, words[i + 8], 6, 1873313359); d = ii(d, a, b, c, words[i + 15], 10, -30611744);
    c = ii(c, d, a, b, words[i + 6], 15, -1560198380); b = ii(b, c, d, a, words[i + 13], 21, 1309151649);
    a = ii(a, b, c, d, words[i + 4], 6, -145523070); d = ii(d, a, b, c, words[i + 11], 10, -1120210379);
    c = ii(c, d, a, b, words[i + 2], 15, 718787259); b = ii(b, c, d, a, words[i + 9], 21, -343485551);
    a = (a + oa) | 0; b = (b + ob) | 0; c = (c + oc) | 0; d = (d + od) | 0;
  }
  return [a, b, c, d].map((w) =>
    [0, 8, 16, 24].map((sh) => ((w >>> sh) & 0xff).toString(16).padStart(2, '0')).join('')
  ).join('');
}

function tetrioDefaultAvatar(userId) {
  const key = String(userId || '');
  if (!key) return '';
  if (defaultAvatarCache.has(key)) return defaultAvatarCache.get(key);
  const hash = md5Hex(key);
  let t = parseInt(hash.slice(-7), 16) / 268435455;
  let s = 0.65, l = 0.48;
  s *= l < 0.5 ? l : 1 - l;
  l += s;
  const k = (t *= 6) % 1 * (s * 2);
  const arr = [l, l - k, l - s * 2, l - s * 2, l - s * 2 + k, l];
  const r = Math.round(255 * arr[~~t % 6]);
  const g = Math.round(255 * arr[(16 | t) % 6]);
  const b = Math.round(255 * arr[(8 | t) % 6]);
  const fg = `rgb(${r},${g},${b})`;
  const cell = 42, margin = 45;
  let rects = '';
  for (let i = 0; i < 15; i++) {
    if (parseInt(hash[i], 16) % 2 !== 0) continue;
    if (i < 5) {
      rects += `<rect x="${2 * cell + margin}" y="${i * cell + margin}" width="${cell}" height="${cell}"/>`;
    } else if (i < 10) {
      const y = (i - 5) * cell + margin;
      rects += `<rect x="${cell + margin}" y="${y}" width="${cell}" height="${cell}"/><rect x="${3 * cell + margin}" y="${y}" width="${cell}" height="${cell}"/>`;
    } else {
      const y = (i - 10) * cell + margin;
      rects += `<rect x="${margin}" y="${y}" width="${cell}" height="${cell}"/><rect x="${4 * cell + margin}" y="${y}" width="${cell}" height="${cell}"/>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" style="background-color:rgba(0,0,0,0.7843137254901961)"><g style="fill:${fg};stroke:${fg};stroke-width:0.15">${rects}</g></svg>`;
  const uri = `data:image/svg+xml;base64,${btoa(svg)}`;
  defaultAvatarCache.set(key, uri);
  return uri;
}

function getPlayerAvatarSrc(id, avatarRevision) {
  if (!id) return '';
  if (avatarRevision) return `https://tetr.io/user-content/avatars/${encodeURIComponent(id)}.jpg?rv=${avatarRevision}`;
  return tetrioDefaultAvatar(id);
}

function buildPlayerCardHtml(player, side, rid) {
  const name = String(player.username || '?').toUpperCase();
  const avatarSrc = getPlayerAvatarSrc(player.id, player.avatarRevision);
  const avatarHtml = avatarSrc
    ? `<img id="tlAvatar-${rid}-${side}" class="tl-player-avatar" src="${avatarSrc}" alt="" />`
    : `<div id="tlAvatar-${rid}-${side}" class="tl-player-avatar placeholder">${name.slice(0, 1)}</div>`;
  const flagHtml = player.country
    ? `<img id="tlFlag-${rid}-${side}" class="tl-player-flag" src="https://tetr.io/res/flags/${String(player.country).toLowerCase()}.png" alt="" />`
    : `<img id="tlFlag-${rid}-${side}" class="tl-player-flag hidden" alt="" />`;
  const nameRow = `<div class="tl-player-name-row"><strong>${name}</strong>${flagHtml}</div>`;
  return side === 1
    ? `<div class="tl-player-card">${avatarHtml}${nameRow}</div>`
    : `<div class="tl-player-card">${nameRow}${avatarHtml}</div>`;
}

function buildRatingDelta(before, after, invertGood = false, digits = 2, isRank = false) {
  if (before == null || after == null) return `<td class="tl-delta flat">-</td>`;
  if (isRank) {
    const diff = Number(before) - Number(after);
    if (diff === 0) return `<td class="tl-delta flat">—</td>`;
    const cls = diff > 0 ? 'pos' : 'neg';
    const arrow = diff > 0 ? '↗' : '↘';
    return `<td class="tl-delta ${cls}">${arrow} ${Math.abs(diff).toLocaleString()}</td>`;
  }
  const diff = Number(after) - Number(before);
  if (Math.abs(diff) < 1e-4) return `<td class="tl-delta flat">0</td>`;
  const isGood = invertGood ? diff < 0 : diff > 0;
  const cls = isGood ? 'pos' : 'neg';
  const sign = diff > 0 ? '+' : '';
  return `<td class="tl-delta ${cls}">${sign}${fmtDecHtml(diff, digits)}</td>`;
}

function fitLeagueDrawer(drawerBox) {
  const body = drawerBox?.querySelector('.tl-body');
  const grid = drawerBox?.querySelector('.tl-grid');
  if (!body || !grid) return;
  grid.style.transform = 'none';
  body.style.height = 'auto';
  let availW = body.clientWidth;
  if (searchResultsPanel?.classList.contains('tl-expanded')) {
    const targetPanelW = Math.min(920, window.innerWidth - 24);
    const chrome = Math.max(0, searchResultsPanel.clientWidth - availW);
    availW = Math.max(availW, targetPanelW - 2 - chrome);
  }
  const gridW = grid.scrollWidth;
  const gridH = grid.scrollHeight;
  if (availW > 0 && gridW > availW) {
    const s = Math.max(0.4, availW / gridW);
    grid.style.transform = `scale(${s})`;
    body.style.height = `${Math.ceil(gridH * s)}px`;
  }
}

function populateLeagueDrawer(item, drawerBox) {
  const detail = item?.detail;
  const rounds = Array.isArray(detail?.rounds) ? detail.rounds : [];
  if (!detail || rounds.length === 0) return;

  const lb = Array.isArray(detail.leaderboard) ? detail.leaderboard : [];
  const searchedId = lastSearchResult?.id || '';
  const p1Lb = lb.find((p) => p.id === searchedId) || lb[0] || {};
  const p2Lb = lb.find((p) => p.id !== p1Lb.id) || lb[1] || {};
  const p1 = {
    id: p1Lb.id || searchedId,
    username: p1Lb.username || lastSearchResult?.username || 'P1',
    country: p1Lb.id === searchedId ? lastSearchResult?.country : null,
    avatarRevision: p1Lb.id === searchedId ? lastSearchResult?.avatarRevision : null,
  };
  const p2 = {
    id: p2Lb.id || '',
    username: p2Lb.username || 'P2',
    country: null,
    avatarRevision: null,
  };

  const rRows = {
    headerTop: ['<th>ROUND</th>'],
    p1Sent: ['<td class="tl-lbl">SENT</td>'],
    p1Vs: ['<td class="tl-lbl">VS</td>'],
    p1Pps: ['<td class="tl-lbl">PPS</td>'],
    p1Apm: ['<td class="tl-lbl">APM</td>'],
    time: ['<td class="tl-lbl">TIME</td>'],
    p2Apm: ['<td class="tl-lbl">APM</td>'],
    p2Pps: ['<td class="tl-lbl">PPS</td>'],
    p2Vs: ['<td class="tl-lbl">VS</td>'],
    p2Sent: ['<td class="tl-lbl">SENT</td>'],
    headerBot: ['<th>ROUND</th>'],
  };

  rounds.forEach((pair, idx) => {
    const arr = Array.isArray(pair) ? pair : [];
    const e1 = arr.find((e) => e.id === p1.id) || arr[0] || {};
    const e2 = arr.find((e) => e.id === p2.id) || arr[1] || {};
    const s1 = e1.stats || {};
    const s2 = e2.stats || {};
    const p1Won = Boolean(e1.alive && !e2.alive);
    const c1 = p1Won ? 'win-p1' : 'loss-p1';
    const c2 = !p1Won ? 'win-p2' : 'loss-p2';
    const life = Math.max(Number(e1.lifetime) || 0, Number(e2.lifetime) || 0);

    const g1 = Number(s1.garbagesent) || 0, g2 = Number(s2.garbagesent) || 0;
    const v1 = Number(s1.vsscore) || 0, v2 = Number(s2.vsscore) || 0;
    const pp1 = Number(s1.pps) || 0, pp2 = Number(s2.pps) || 0;
    const a1 = Number(s1.apm) || 0, a2 = Number(s2.apm) || 0;

    rRows.headerTop.push(`<th>${idx + 1}</th>`);
    rRows.p1Sent.push(`<td class="tl-val ${c1}${g1 >= g2 ? ' hi' : ''}">${g1}</td>`);
    rRows.p1Vs.push(`<td class="tl-val ${c1}${v1 >= v2 ? ' hi' : ''}">${fmtDecHtml(v1, 2)}</td>`);
    rRows.p1Pps.push(`<td class="tl-val ${c1}${pp1 >= pp2 ? ' hi' : ''}">${fmtDecHtml(pp1, 2)}</td>`);
    rRows.p1Apm.push(`<td class="tl-val ${c1}${a1 >= a2 ? ' hi' : ''}">${fmtDecHtml(a1, 2)}</td>`);
    rRows.time.push(`<td class="tl-time ${p1Won ? 't-p1' : 't-p2'}">${fmtRoundTime(life)}</td>`);
    rRows.p2Apm.push(`<td class="tl-val ${c2}${a2 >= a1 ? ' hi' : ''}">${fmtDecHtml(a2, 2)}</td>`);
    rRows.p2Pps.push(`<td class="tl-val ${c2}${pp2 >= pp1 ? ' hi' : ''}">${fmtDecHtml(pp2, 2)}</td>`);
    rRows.p2Vs.push(`<td class="tl-val ${c2}${v2 >= v1 ? ' hi' : ''}">${fmtDecHtml(v2, 2)}</td>`);
    rRows.p2Sent.push(`<td class="tl-val ${c2}${g2 >= g1 ? ' hi' : ''}">${g2}</td>`);
    rRows.headerBot.push(`<th>${idx + 1}</th>`);
  });

  const roundTableHtml = `<table class="tl-table">
    <tr>${rRows.headerTop.join('')}</tr>
    <tr>${rRows.p1Sent.join('')}</tr>
    <tr>${rRows.p1Vs.join('')}</tr>
    <tr>${rRows.p1Pps.join('')}</tr>
    <tr>${rRows.p1Apm.join('')}</tr>
    <tr>${rRows.time.join('')}</tr>
    <tr>${rRows.p2Apm.join('')}</tr>
    <tr>${rRows.p2Pps.join('')}</tr>
    <tr>${rRows.p2Vs.join('')}</tr>
    <tr>${rRows.p2Sent.join('')}</tr>
    <tr>${rRows.headerBot.join('')}</tr>
  </table>`;

  const lgMap = detail.league || {};
  const pair1 = Array.isArray(lgMap[p1.id]) ? lgMap[p1.id] : null;
  const pair2 = Array.isArray(lgMap[p2.id]) ? lgMap[p2.id] : null;
  const rankCell = (obj) => {
    if (!obj) return '<td class="tl-val">-</td>';
    const r = obj.rank && obj.rank !== 'z'
      ? `<img class="tl-rating-icon" src="https://tetr.io/res/league-ranks/${String(obj.rank).toLowerCase()}.png" alt="" />`
      : '';
    const pl = obj.placement > 0 ? `#${Number(obj.placement).toLocaleString()}` : '-';
    return `<td class="tl-val"><span class="tl-rating-cell">${r}${pl}</span></td>`;
  };
  let ratingTableHtml = '';
  if (pair1 && pair2 && pair1.length >= 2 && pair2.length >= 2) {
    const [b1, a1] = pair1;
    const [b2, a2] = pair2;
    ratingTableHtml = `<table class="tl-table">
      <tr><th></th><th>BEFORE</th><th>AFTER</th><th></th></tr>
      <tr><td class="tl-lbl">RANK</td>${rankCell(b1)}${rankCell(a1)}${buildRatingDelta(b1.placement, a1.placement, true, 0, true)}</tr>
      <tr><td class="tl-lbl">RD</td><td class="tl-val">${fmtDecHtml(b1.rd, 2)}</td><td class="tl-val">${fmtDecHtml(a1.rd, 2)}</td>${buildRatingDelta(b1.rd, a1.rd, true, 2)}</tr>
      <tr><td class="tl-lbl">GLICKO</td><td class="tl-val">${fmtDecHtml(b1.glicko, 2)}</td><td class="tl-val">${fmtDecHtml(a1.glicko, 2)}</td>${buildRatingDelta(b1.glicko, a1.glicko, false, 2)}</tr>
      <tr><td class="tl-lbl">TR</td><td class="tl-val">${fmtDecHtml(b1.tr, 2)}</td><td class="tl-val">${fmtDecHtml(a1.tr, 2)}</td>${buildRatingDelta(b1.tr, a1.tr, false, 2)}</tr>
      <tr class="tl-spacer"><td colspan="4"></td></tr>
      <tr><td class="tl-lbl">TR</td><td class="tl-val">${fmtDecHtml(b2.tr, 2)}</td><td class="tl-val">${fmtDecHtml(a2.tr, 2)}</td>${buildRatingDelta(b2.tr, a2.tr, false, 2)}</tr>
      <tr><td class="tl-lbl">GLICKO</td><td class="tl-val">${fmtDecHtml(b2.glicko, 2)}</td><td class="tl-val">${fmtDecHtml(a2.glicko, 2)}</td>${buildRatingDelta(b2.glicko, a2.glicko, false, 2)}</tr>
      <tr><td class="tl-lbl">RD</td><td class="tl-val">${fmtDecHtml(b2.rd, 2)}</td><td class="tl-val">${fmtDecHtml(a2.rd, 2)}</td>${buildRatingDelta(b2.rd, a2.rd, true, 2)}</tr>
      <tr><td class="tl-lbl">RANK</td>${rankCell(b2)}${rankCell(a2)}${buildRatingDelta(b2.placement, a2.placement, true, 0, true)}</tr>
      <tr><th></th><th>BEFORE</th><th>AFTER</th><th></th></tr>
    </table>`;
  }

  drawerBox.innerHTML = `
    <div class="tl-body">
      <div class="tl-grid">
        <div class="tl-players">${buildPlayerCardHtml(p1, 1, item.replayId)}${buildPlayerCardHtml(p2, 2, item.replayId)}</div>
        ${roundTableHtml}
        ${ratingTableHtml}
      </div>
    </div>
    <div class="tl-inline-footer">
      <button type="button" class="btn btn-accent btn-sm tl-select-btn">Select</button>
    </div>
  `;

  drawerBox.querySelector('.tl-select-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    loadReplayById(item.replayId);
  });

  requestAnimationFrame(() => fitLeagueDrawer(drawerBox));

  if (p2.id && typeof window.api.getPlayerMini === 'function') {
    window.api.getPlayerMini(p2.id).then((mini) => {
      if (!mini) return;
      if (mini.country) {
        const fl = document.getElementById(`tlFlag-${item.replayId}-2`);
        if (fl) {
          fl.src = `https://tetr.io/res/flags/${String(mini.country).toLowerCase()}.png`;
          fl.classList.remove('hidden');
        }
      }
      if (mini.id) {
        const old = document.getElementById(`tlAvatar-${item.replayId}-2`);
        const src = getPlayerAvatarSrc(mini.id, mini.avatarRevision);
        if (old && src) {
          if (old.tagName === 'IMG') {
            old.src = src;
          } else {
            const img = document.createElement('img');
            img.id = `tlAvatar-${item.replayId}-2`;
            img.className = 'tl-player-avatar';
            img.src = src;
            old.replaceWith(img);
          }
        }
      }
    }).catch(() => {});
  }
}

function updateSearchTabIndicator() {
  if (!searchTabIndicator) return;
  const active = searchTabBtns.find((b) => b.dataset.mode === activeSearchMode);
  if (!active) return;
  searchTabIndicator.style.width = `${active.offsetWidth}px`;
  searchTabIndicator.style.transform = `translateX(${active.offsetLeft}px)`;
}

function isReplayUrlOrId(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  return (
    /(?:^|[#/:\s])r:[a-zA-Z0-9_-]{6,32}/i.test(s) ||
    /\/(?:replay|r)\/[a-zA-Z0-9_-]{6,32}/i.test(s) ||
    /^https?:\/\//i.test(s)
  );
}

function formatSearchDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderSearchReplayList() {
  if (!searchReplayList || !lastSearchResult) return;
  const items = Array.isArray(lastSearchResult[activeSearchMode]) ? lastSearchResult[activeSearchMode] : [];
  expandedLeagueReplayId = null;
  searchResultsPanel?.classList.remove('tl-expanded');
  searchReplayList.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'search-empty';
    empty.textContent = 'No recent replays found for this mode.';
    searchReplayList.appendChild(empty);
    return;
  }
  items.forEach((item, idx) => {
    const entryWrap = document.createElement('div');
    entryWrap.className = 'search-entry';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-item';
    btn.style.animationDelay = `${Math.min(idx, 10) * 18}ms`;
    const main = document.createElement('div');
    main.className = 'search-item-main';
    const title = document.createElement('strong');
    title.textContent = item.title || item.replayId;
    const sub = document.createElement('small');
    sub.textContent = item.subtitle || '';
    main.append(title, sub);

    const meta = document.createElement('div');
    meta.className = 'search-item-meta';
    const dateEl = document.createElement('span');
    dateEl.textContent = formatSearchDate(item.ts);
    const idEl = document.createElement('code');
    idEl.textContent = item.replayId;
    meta.append(dateEl, idEl);

    btn.append(main, meta);

    let drawer = null;
    let drawerBox = null;
    if (activeSearchMode === 'league' && item.detail?.rounds?.length) {
      drawer = document.createElement('div');
      drawer.className = 'tl-inline-drawer';
      const inner = document.createElement('div');
      inner.className = 'tl-inline-inner';
      drawerBox = document.createElement('div');
      drawerBox.className = 'tl-inline-box';
      inner.appendChild(drawerBox);
      drawer.appendChild(inner);
    }

    btn.addEventListener('click', () => {
      if (!drawer || !drawerBox) {
        loadReplayById(item.replayId);
        return;
      }
      const isSame = expandedLeagueReplayId === item.replayId;
      // Collapse any previously opened drawer
      searchReplayList.querySelectorAll('.search-item.expanded').forEach((el) => el.classList.remove('expanded'));
      searchReplayList.querySelectorAll('.tl-inline-drawer.open').forEach((el) => el.classList.remove('open'));
      if (isSame) {
        expandedLeagueReplayId = null;
        searchResultsPanel?.classList.remove('tl-expanded');
        requestAnimationFrame(updateSearchTabIndicator);
        return;
      }
      expandedLeagueReplayId = item.replayId;
      if (!drawerBox.dataset.built) {
        drawerBox.dataset.built = '1';
        populateLeagueDrawer(item, drawerBox);
      }
      btn.classList.add('expanded');
      drawer.classList.add('open');
      searchResultsPanel?.classList.add('tl-expanded');
      fitLeagueDrawer(drawerBox);
      const scrollEntryToTop = () => {
        if (!searchReplayList) return;
        const targetTop = Math.max(0, entryWrap.offsetTop - searchReplayList.offsetTop);
        searchReplayList.scrollTo({ top: targetTop, behavior: 'smooth' });
      };
      requestAnimationFrame(() => {
        updateSearchTabIndicator();
        scrollEntryToTop();
      });
      const onDrawerEnd = (ev) => {
        if (ev.propertyName !== 'grid-template-rows') return;
        drawer.removeEventListener('transitionend', onDrawerEnd);
        if (drawer.classList.contains('open')) scrollEntryToTop();
      };
      drawer.addEventListener('transitionend', onDrawerEnd);
    });

    entryWrap.appendChild(btn);
    if (drawer) entryWrap.appendChild(drawer);
    searchReplayList.appendChild(entryWrap);
  });
}

function showSearchPanel(res) {
  lastSearchResult = res;
  if (searchPlayerName) searchPlayerName.textContent = res.username || '-';
  if (searchPlayerAvatar) {
    const src = getPlayerAvatarSrc(res.id, res.avatarRevision);
    if (src) {
      searchPlayerAvatar.src = src;
      searchPlayerAvatar.classList.remove('hidden');
    } else {
      searchPlayerAvatar.removeAttribute('src');
      searchPlayerAvatar.classList.add('hidden');
    }
  }
  if (searchPlayerFlag) {
    if (res.country) {
      searchPlayerFlag.src = `https://tetr.io/res/flags/${String(res.country).toLowerCase()}.png`;
      searchPlayerFlag.title = String(res.country).toUpperCase();
      searchPlayerFlag.classList.remove('hidden');
    } else {
      searchPlayerFlag.removeAttribute('src');
      searchPlayerFlag.classList.add('hidden');
    }
  }
  if (searchPlayerRankWrap && searchPlayerRankIcon && searchPlayerStanding) {
    if (res.rank || res.standing > 0) {
      if (res.rank) {
        searchPlayerRankIcon.src = `https://tetr.io/res/league-ranks/${String(res.rank).toLowerCase()}.png`;
        searchPlayerRankIcon.title = String(res.rank).toUpperCase();
        searchPlayerRankIcon.classList.remove('hidden');
      } else {
        searchPlayerRankIcon.classList.add('hidden');
      }
      searchPlayerStanding.textContent = res.standing > 0 ? `#${Number(res.standing).toLocaleString()}` : '';
      searchPlayerRankWrap.classList.remove('hidden');
    } else {
      searchPlayerRankWrap.classList.add('hidden');
    }
  }
  if (searchPlayerMeta) {
    const parts = [];
    if (res.tr) parts.push(`${Math.round(res.tr).toLocaleString()} TR`);
    searchPlayerMeta.textContent = parts.join(' • ');
  }
  for (const mode of ['league', 'zenith', 'lines40', 'blitz']) {
    const el = document.querySelector(`.search-count[data-count="${mode}"]`);
    if (el) el.textContent = String((res[mode] || []).length);
  }
  // Pick first non-empty mode if current is empty
  if (!((res[activeSearchMode] || []).length > 0)) {
    const firstNonEmpty = ['league', 'zenith', 'lines40', 'blitz'].find((m) => (res[m] || []).length > 0);
    if (firstNonEmpty) activeSearchMode = firstNonEmpty;
  }
  for (const tb of searchTabBtns) {
    tb.classList.toggle('active', tb.dataset.mode === activeSearchMode);
  }
  renderSearchReplayList();
  searchResultsPanel?.classList.add('open');
  requestAnimationFrame(updateSearchTabIndicator);
}

async function loadReplayById(overrideId = null) {
  const rawId = String(overrideId ?? replayIdInput?.value ?? '').trim();
  if (!rawId || busy) return;
  if (fetchReplayBtn) fetchReplayBtn.disabled = true;
  statusText.textContent = `Downloading replay ${rawId}...`;
  searchResultsPanel?.classList.remove('open');
  try {
    const res = await window.api.fetchReplayById(rawId);
    outputAutoGenerated = true;
    await loadReplayFile(res.path, res.suggestedOutputPath);
    const renderTabBtn = document.querySelector('.tab-btn[data-tab="render"]');
    renderTabBtn?.click();
  } catch (err) {
    statusText.textContent = `Error downloading replay: ${err.message}`;
  } finally {
    updateButtons();
  }
}

async function handleSearchReplay() {
  const raw = replayIdInput?.value.trim();
  if (!raw || busy) return;
  if (isReplayUrlOrId(raw)) {
    await loadReplayById(raw);
    return;
  }
  if (typeof window.api.searchPlayerReplays !== 'function') {
    await loadReplayById(raw);
    return;
  }
  if (fetchReplayBtn) fetchReplayBtn.disabled = true;
  statusText.textContent = `Searching player "${raw}"...`;
  try {
    const res = await window.api.searchPlayerReplays(raw);
    showSearchPanel(res);
    statusText.textContent = `Found replays for ${res.username}.`;
  } catch (err) {
    statusText.textContent = `Search failed: ${err.message}`;
    searchResultsPanel?.classList.remove('open');
  } finally {
    updateButtons();
  }
}

searchTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    activeSearchMode = btn.dataset.mode || 'league';
    searchTabBtns.forEach((b) => b.classList.toggle('active', b === btn));
    updateSearchTabIndicator();
    renderSearchReplayList();
  });
});

closeSearchPanelBtn?.addEventListener('click', () => searchResultsPanel?.classList.remove('open'));
clearSearchBtn?.addEventListener('click', () => {
  if (replayIdInput) replayIdInput.value = '';
  clearSearchBtn.classList.add('hidden');
  searchResultsPanel?.classList.remove('open');
  updateButtons();
});

fetchReplayBtn?.addEventListener('click', handleSearchReplay);
replayIdInput?.addEventListener('input', () => {
  clearSearchBtn?.classList.toggle('hidden', !replayIdInput.value.trim());
  updateButtons();
});
replayIdInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    handleSearchReplay();
  } else if (e.key === 'Escape') {
    searchResultsPanel?.classList.remove('open');
  }
});
document.addEventListener('click', (e) => {
  if (searchBarWrap && !searchBarWrap.contains(e.target)) {
    searchResultsPanel?.classList.remove('open');
  }
});
window.addEventListener('resize', () => {
  if (searchResultsPanel?.classList.contains('open')) {
    updateSearchTabIndicator();
    const openBox = searchReplayList?.querySelector('.tl-inline-drawer.open .tl-inline-box');
    if (openBox) fitLeagueDrawer(openBox);
  }
});

function buildJobOptions() {
  const [width, height] = resSelect.value.split('x').map(Number);
  const engineSettings = {
    gridopacity: Number(gridOpacityRange.value) / 100,
    shadowopacity: Number(shadowOpacityRange.value) / 100,
    particles: Number(particlesRange.value) / 100,
    bloom: Number(bloomRange.value) / 100,
    chroma: Number(chromaRange.value) / 100,
    flashwave: Number(flashwaveRange.value) / 100,
    bounciness: Math.max(0, Math.min(2, Number(bouncinessRange.value) / 100)),
    shakiness: Math.max(0, Math.min(1.1, Number(shakinessRange.value) / 100)),
    actiontext: actionTextSelect.value,
    colorshadow: colorShadowCheck.checked,
    kos: kosCheck.checked,
    fire: fireCheck.checked,
    spin: spinCheck.checked,
    invert: invertCheck.checked,
  };
  return {
    replayPath: selectedReplayPath,
    outputPath: outputInput.value.trim(),
    width,
    height,
    fps: Number(fpsSelect.value),
    roundsSpec: getSelectedRoundsSpec(),
    appearancePath: appearanceInput.value.trim(),
    graphicsPreset: graphicsSelect.value,
    encoder: encoderSelect.value,
    bgOpacity: Number(bgOpacityRange.value),
    boardOpacity: Number(boardOpacityRange.value),
    bgmVolume: Number(bgmVolumeRange.value) / 100,
    sfxVolume: Number(sfxVolumeRange.value) / 100,
    engineSettings,
    countdown: countdownCheck.checked,
    firstRoundCountdown: firstRoundCountdownCheck ? firstRoundCountdownCheck.checked : true,
    showProfile: profileCheck.checked,
    showScoreboard: scoreboardCheck.checked,
    showWinnerScreen: winnerScreenCheck ? winnerScreenCheck.checked : true,
    showResultScreen: resultScreenCheck ? resultScreenCheck.checked : true,
    showHeader: headerCheck.checked,
    splitRounds: splitRoundsCheck.checked,
  };
}

// --- Media Encoder-style Preview Tab ---
const previewTabBtn = document.querySelector('.tab-btn[data-tab="preview"]');
const previewMetaLine = document.getElementById('previewMetaLine');
const previewBadge = document.getElementById('previewBadge');
const previewLoadBtn = document.getElementById('previewLoadBtn');
const previewStopBtn = document.getElementById('previewStopBtn');
const previewViewportImg = document.getElementById('previewViewportImg');
const previewPlaceholder = document.getElementById('previewPlaceholder');
const previewPlaceholderTitle = document.getElementById('previewPlaceholderTitle');
const previewPlaceholderSub = document.getElementById('previewPlaceholderSub');
const previewTimeCurrent = document.getElementById('previewTimeCurrent');
const previewTimeTotal = document.getElementById('previewTimeTotal');
const previewTimelineMarkers = document.getElementById('previewTimelineMarkers');
const previewSeekRange = document.getElementById('previewSeekRange');
const previewPlayBtn = document.getElementById('previewPlayBtn');
const previewBack5Btn = document.getElementById('previewBack5Btn');
const previewStepBackBtn = document.getElementById('previewStepBackBtn');
const previewStepFwdBtn = document.getElementById('previewStepFwdBtn');
const previewFwd5Btn = document.getElementById('previewFwd5Btn');
const previewRoundsBar = document.getElementById('previewRoundsBar');
const previewStatusText = document.getElementById('previewStatusText');
const previewSettingsSummary = document.getElementById('previewSettingsSummary');

let previewActive = false;
let previewReady = false;
let previewPlaying = false;
let previewPhase = 'round';
let previewRound = 1;
let previewRounds = [1];
let previewHasWinner = false;
let previewHasResult = false;
let previewTimeSec = 0;
let previewDurationSec = 60;
let previewMarkers = [];
let previewSeeking = false;
let previewDirty = false;

function formatTimecode(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

function syncPreviewTabVisibility(visible) {
  if (!previewTabBtn) return;
  const show = Boolean(visible);
  const wasVisible = previewTabBtn.classList.contains('is-visible');
  if (show === wasVisible) return;
  previewTabBtn.classList.toggle('is-visible', show);
  previewTabBtn.setAttribute('aria-hidden', show ? 'false' : 'true');
  previewTabBtn.tabIndex = show ? 0 : -1;
  if (!show && previewTabBtn.classList.contains('active')) {
    document.querySelector('.tab-btn[data-tab="render"]')?.click();
  }
}

previewTabBtn?.addEventListener('animationend', () => {
  previewTabBtn.classList.remove('is-attention');
});
previewTabBtn?.addEventListener('click', () => {
  previewTabBtn.classList.remove('is-attention');
});

previewTabBtn?.addEventListener('transitionend', (e) => {
  if (e.propertyName === 'height') {
    moveTabIndicator(document.querySelector('.tab-btn.active'));
  }
});

function updatePreviewUi() {
  syncPreviewTabVisibility(!busy && Boolean(selectedReplayPath));
  if (previewLoadBtn) {
    previewLoadBtn.disabled = busy || !selectedReplayPath;
    previewLoadBtn.textContent = previewActive ? 'Reload Preview' : 'Load Preview';
  }
  if (previewStopBtn) previewStopBtn.classList.toggle('hidden', !previewActive);
  const canCtrl = previewActive && previewReady;
  if (previewPlayBtn) {
    previewPlayBtn.disabled = !canCtrl;
    previewPlayBtn.textContent = previewPlaying ? 'Stop' : 'Play';
  }
  if (previewSeekRange) previewSeekRange.disabled = !canCtrl;
  if (previewBack5Btn) previewBack5Btn.disabled = !canCtrl;
  if (previewStepBackBtn) previewStepBackBtn.disabled = !canCtrl;
  if (previewStepFwdBtn) previewStepFwdBtn.disabled = !canCtrl;
  if (previewFwd5Btn) previewFwd5Btn.disabled = !canCtrl;
  if (previewTimeCurrent) previewTimeCurrent.textContent = formatTimecode(previewTimeSec);
  if (previewTimeTotal) previewTimeTotal.textContent = formatTimecode(previewDurationSec);
  if (previewSeekRange && !previewSeeking) {
    previewSeekRange.max = String(Math.max(1, previewDurationSec));
    previewSeekRange.value = String(Math.min(previewDurationSec, previewTimeSec));
  }
  if (previewSettingsSummary) {
    previewSettingsSummary.textContent = `${resSelect.value.replace('x', ' × ')} · ${graphicsSelect.value} · BG ${bgOpacityRange.value}% · Board ${boardOpacityRange.value}%`;
  }
  if (previewRoundsBar) {
    for (const btn of previewRoundsBar.querySelectorAll('.preview-round-btn')) {
      const target = btn.dataset.target;
      const isActive = previewPhase === 'round'
        ? target === String(previewRound)
        : target === previewPhase;
      btn.classList.toggle('active', isActive);
      btn.disabled = !canCtrl;
    }
  }
}

function renderPreviewMarkers(markers, durationSec) {
  if (!previewTimelineMarkers) return;
  previewTimelineMarkers.innerHTML = '';
  const total = Math.max(1, Number(durationSec) || 1);
  const list = Array.isArray(markers) ? markers : [];
  let lastPct = -10;
  for (const m of list) {
    const t = Number(m?.timeSec);
    if (!Number.isFinite(t) || t <= 0 || t >= total) continue;
    const pct = (t / total) * 100;
    const tick = document.createElement('span');
    tick.className = `preview-marker preview-marker-${m.kind || 'round'}`;
    tick.style.left = `${pct.toFixed(3)}%`;
    if (m.label && pct - lastPct >= 2.0) {
      const lbl = document.createElement('span');
      lbl.className = 'preview-marker-label';
      lbl.textContent = m.label;
      tick.appendChild(lbl);
      lastPct = pct;
    }
    previewTimelineMarkers.appendChild(tick);
  }
}

function renderPreviewRounds(rounds, hasWinner = false, hasResult = false) {
  if (!previewRoundsBar) return;
  previewRoundsBar.innerHTML = '';
  const list = Array.isArray(rounds) && rounds.length > 0 ? rounds : [1];
  if (list.length > 1) {
    for (const r of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preview-round-btn' + (previewPhase === 'round' && r === previewRound ? ' active' : '');
      btn.dataset.target = String(r);
      btn.textContent = `R${r}`;
      btn.addEventListener('click', () => {
        if (!previewActive || !previewReady) return;
        previewStatusText.textContent = `Jumping to Round ${r}...`;
        window.api.previewCommand({ cmd: 'round', round: r });
      });
      previewRoundsBar.appendChild(btn);
    }
  }
  if (hasWinner) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preview-round-btn' + (previewPhase === 'winner' ? ' active' : '');
    btn.dataset.target = 'winner';
    btn.textContent = 'Winner';
    btn.addEventListener('click', () => {
      if (!previewActive || !previewReady) return;
      previewStatusText.textContent = 'Jumping to Winner Screen...';
      window.api.previewCommand({ cmd: 'seek', round: 'winner', timeSec: 0 });
    });
    previewRoundsBar.appendChild(btn);
  }
  if (hasResult) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preview-round-btn' + (previewPhase === 'result' ? ' active' : '');
    btn.dataset.target = 'result';
    btn.textContent = 'Result';
    btn.addEventListener('click', () => {
      if (!previewActive || !previewReady) return;
      previewStatusText.textContent = 'Capturing Result Screen...';
      window.api.previewCommand({ cmd: 'seek', round: 'result', timeSec: 0 });
    });
    previewRoundsBar.appendChild(btn);
  }
}

function syncPreviewOptions(needsReload = false) {
  updatePreviewUi();
  if (!previewActive || !previewReady) return;
  if (!needsReload) {
    window.api.previewCommand({
      cmd: 'updateOptions',
      options: {
        bgOpacity: Number(bgOpacityRange.value),
        showScoreboard: scoreboardCheck.checked,
        showHeader: headerCheck.checked,
      },
    });
    return;
  }
  previewDirty = true;
  if (previewBadge) {
    previewBadge.textContent = 'OUTDATED';
    previewBadge.classList.remove('live');
  }
  if (previewStatusText) {
    previewStatusText.textContent = 'Settings changed · Reloading or switch to Preview to apply';
  }
}

for (const el of [bgOpacityRange, scoreboardCheck, headerCheck]) {
  el?.addEventListener('change', () => syncPreviewOptions(false));
}
bgOpacityRange?.addEventListener('input', () => syncPreviewOptions(false));

for (const el of [
  resSelect,
  graphicsSelect,
  boardOpacityRange,
  countdownCheck,
  firstRoundCountdownCheck,
  profileCheck,
  winnerScreenCheck,
  resultScreenCheck,
  appearanceInput,
  gridOpacityRange,
  shadowOpacityRange,
  particlesRange,
  bloomRange,
  chromaRange,
  flashwaveRange,
  bouncinessRange,
  shakinessRange,
  actionTextSelect,
  colorShadowCheck,
  kosCheck,
  fireCheck,
  spinCheck,
  invertCheck,
]) {
  el?.addEventListener('change', () => syncPreviewOptions(true));
}
roundsChecklist?.addEventListener('change', () => syncPreviewOptions(true));
clearAppearanceBtn?.addEventListener('click', () => syncPreviewOptions(true));

document.querySelector('.tab-btn[data-tab="preview"]')?.addEventListener('click', async () => {
  if (previewDirty && previewActive && selectedReplayPath && !busy) {
    previewDirty = false;
    previewLoadBtn?.click();
  }
});

previewLoadBtn?.addEventListener('click', async () => {
  if (!selectedReplayPath || busy) return;
  previewDirty = false;
  previewActive = true;
  previewReady = false;
  previewPlaying = false;
  previewTimeSec = 0;
  previewMarkers = [];
  renderPreviewMarkers([], 1);
  previewBadge.textContent = 'LOADING';
  previewBadge.classList.remove('live');
  previewStatusText.textContent = 'Booting TETR.IO engine for preview...';
  previewPlaceholderTitle.textContent = 'Starting TETR.IO engine...';
  previewPlaceholderSub.textContent = 'Loading replay & textures';
  previewViewportImg.classList.add('hidden');
  previewPlaceholder.classList.remove('hidden');
  updatePreviewUi();
  await window.api.startPreview(buildJobOptions());
});

previewStopBtn?.addEventListener('click', async () => {
  await window.api.stopPreview();
  previewActive = false;
  previewReady = false;
  previewPlaying = false;
  previewBadge.textContent = 'IDLE';
  previewBadge.classList.remove('live');
  previewStatusText.textContent = 'Preview stopped.';
  previewMarkers = [];
  renderPreviewMarkers([], 1);
  updatePreviewUi();
});

previewPlayBtn?.addEventListener('click', () => {
  if (!previewActive || !previewReady) return;
  const wantPlay = !previewPlaying;
  previewPlaying = wantPlay;
  updatePreviewUi();
  window.api.previewCommand({ cmd: wantPlay ? 'play' : 'pause' });
});

previewStepBackBtn?.addEventListener('click', () => {
  if (!previewActive || !previewReady) return;
  previewStatusText.textContent = 'Stepping -1 frame...';
  window.api.previewCommand({ cmd: 'step', frames: -1 });
});

previewStepFwdBtn?.addEventListener('click', () => {
  if (!previewActive || !previewReady) return;
  window.api.previewCommand({ cmd: 'step', frames: 1 });
});

previewBack5Btn?.addEventListener('click', () => {
  if (!previewActive || !previewReady) return;
  const target = Math.max(0, previewTimeSec - 5);
  previewStatusText.textContent = `Rendering frame at ${formatTimecode(target)}...`;
  window.api.previewCommand({ cmd: 'seek', global: true, timeSec: target });
});

previewFwd5Btn?.addEventListener('click', () => {
  if (!previewActive || !previewReady) return;
  const target = Math.min(previewDurationSec, previewTimeSec + 5);
  previewStatusText.textContent = `Rendering frame at ${formatTimecode(target)}...`;
  window.api.previewCommand({ cmd: 'seek', global: true, timeSec: target });
});

previewSeekRange?.addEventListener('input', () => {
  previewSeeking = true;
  previewTimeCurrent.textContent = formatTimecode(previewSeekRange.value);
});

previewSeekRange?.addEventListener('change', () => {
  previewSeeking = false;
  if (!previewActive || !previewReady) return;
  const target = Number(previewSeekRange.value) || 0;
  previewStatusText.textContent = `Rendering frame at ${formatTimecode(target)}...`;
  window.api.previewCommand({ cmd: 'seek', global: true, timeSec: target });
});

window.api.onProgress((data) => {
  if (data.type === 'preview-status') {
    if (data.stage) previewStatusText.textContent = data.stage;
    return;
  }
  if (data.type === 'preview-ready') {
    previewReady = true;
    previewPhase = data.phase || 'round';
    previewRounds = Array.isArray(data.rounds) && data.rounds.length > 0 ? data.rounds : [1];
    previewRound = Number(data.round) || previewRounds[0];
    previewHasWinner = Boolean(data.hasWinnerScreen);
    previewHasResult = Boolean(data.hasResultScreen);
    previewTimeSec = Number(data.timeSec) || 0;
    previewDurationSec = Number(data.durationSec) || 60;
    previewMarkers = Array.isArray(data.markers) ? data.markers : [];
    previewBadge.textContent = 'READY';
    previewBadge.classList.add('live');
    previewStatusText.textContent = `Preview ready · Round ${previewRound}/${data.totalRounds || previewRounds.length}`;
    renderPreviewRounds(previewRounds, previewHasWinner, previewHasResult);
    renderPreviewMarkers(previewMarkers, previewDurationSec);
    updatePreviewUi();
    return;
  }
  if (data.type === 'preview-frame') {
    if (data.dataUrl) {
      previewViewportImg.src = data.dataUrl;
      previewViewportImg.classList.remove('hidden');
      previewPlaceholder.classList.add('hidden');
    }
    previewPlaying = Boolean(data.playing);
    previewPhase = data.phase || 'round';
    previewRound = Number(data.round) || previewRound;
    previewTimeSec = Number(data.timeSec) || 0;
    if (Number(data.durationSec) > 0) previewDurationSec = Number(data.durationSec);
    if (Array.isArray(data.markers)) {
      previewMarkers = data.markers;
      renderPreviewMarkers(previewMarkers, previewDurationSec);
    }
    previewBadge.textContent = previewPlaying ? 'PLAYING' : 'FRAME';
    previewBadge.classList.toggle('live', previewPlaying);
    const phaseLabel = previewPhase === 'winner'
      ? 'Winner Screen'
      : (previewPhase === 'result' ? 'Result Screen' : `Round ${previewRound}/${data.totalRounds || previewRounds.length}`);
    previewStatusText.textContent = `${phaseLabel} · ${formatTimecode(previewTimeSec)}`;
    updatePreviewUi();
    return;
  }
  if (data.type === 'preview-error') {
    previewActive = false;
    previewReady = false;
    previewPlaying = false;
    previewBadge.textContent = 'ERROR';
    previewBadge.classList.remove('live');
    previewStatusText.textContent = data.message || 'Preview failed.';
    previewMarkers = [];
    renderPreviewMarkers([], 1);
    updatePreviewUi();
    return;
  }
  if (data.type === 'preview-stopped') {
    previewActive = false;
    previewReady = false;
    previewPlaying = false;
    previewBadge.textContent = 'IDLE';
    previewBadge.classList.remove('live');
    previewMarkers = [];
    renderPreviewMarkers([], 1);
    updatePreviewUi();
    return;
  }
  if (data.encoder) encoderBadge.textContent = data.encoder.toUpperCase();
  if (data.stage) statusText.textContent = data.stage;
  if (typeof data.progress === 'number') {
    const pct = Math.round(Math.max(0, Math.min(1, data.progress)) * 100);
    progressBar.style.width = `${pct}%`;
    pctText.textContent = `${pct}%`;
  }
  if (typeof data.frame === 'number') teleFrame.textContent = String(data.frame);
  if (typeof data.renderedSeconds === 'number') teleTime.textContent = `${data.renderedSeconds.toFixed(1)}s`;
  if (data.round) teleRound.textContent = data.totalRounds ? `${data.round}/${data.totalRounds}` : String(data.round);
  if (data.speed) teleSpeed.textContent = `${data.speed.toFixed(2)}x`;
  if (data.previewDataUrl) {
    livePreviewImg.src = data.previewDataUrl;
    livePreviewImg.classList.remove('hidden');
    livePreviewPlaceholder.classList.add('hidden');
  }
});

setupBtn.addEventListener('click', async () => {
  busy = true;
  updateButtons();
  openFolderBtn.classList.add('hidden');
  try {
    await window.api.setupClient(selectedReplayPath);
    await refreshClientStatus();
    statusText.textContent = 'TETR.IO engine cached successfully.';
  } catch (err) {
    statusText.textContent = `Setup failed: ${err.message}`;
  } finally {
    busy = false;
    updateButtons();
  }
});

pickReplayBtn.addEventListener('click', async () => {
  const filePath = await window.api.pickReplay();
  if (filePath) await loadReplayFile(filePath);
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragover');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (file?.path) await loadReplayFile(file.path);
});

pickOutputBtn.addEventListener('click', async () => {
  const out = await window.api.pickOutput(outputInput.value || 'replay.mp4');
  if (out) {
    outputInput.value = out;
    outputAutoGenerated = false;
    updateButtons();
  }
});

pickAppearanceBtn.addEventListener('click', async () => {
  const file = await window.api.pickAppearance();
  if (file) appearanceInput.value = file;
});

clearAppearanceBtn.addEventListener('click', () => {
  appearanceInput.value = '';
});

outputInput.addEventListener('input', () => {
  outputAutoGenerated = !outputInput.value.trim();
  updateButtons();
});

renderBtn.addEventListener('click', async () => {
  if (!selectedReplayPath || !outputInput.value.trim()) return;
  if (previewActive) {
    await window.api.stopPreview();
    previewActive = false;
    previewReady = false;
    previewPlaying = false;
    updatePreviewUi();
  }
  busy = true;
  updateButtons();
  openFolderBtn.classList.add('hidden');
  progressBar.style.width = '0%';
  pctText.textContent = '0%';
  teleFrame.textContent = '0';
  teleTime.textContent = '0.0s';
  teleRound.textContent = '-';
  teleSpeed.textContent = '-';
  encoderBadge.textContent = 'RENDERING';
  encoderBadge.classList.add('live');

  try {
    const res = await window.api.startRender(buildJobOptions());
    lastOutputPath = res.outputPath;
    await refreshClientStatus();
    teleFrame.textContent = String(res.frames);
    teleTime.textContent = `${res.durationSec.toFixed(1)}s`;
    encoderBadge.textContent = 'DONE';
    encoderBadge.classList.remove('live');
    statusText.textContent = `Done! Saved ${res.frames} frames (${res.durationSec.toFixed(1)}s).`;
    openFolderBtn.classList.remove('hidden');
  } catch (err) {
    encoderBadge.textContent = 'STOPPED';
    encoderBadge.classList.remove('live');
    statusText.textContent = err.message?.includes('stopped') ? 'Render stopped.' : `Render failed: ${err.message}`;
  } finally {
    busy = false;
    updateButtons();
  }
});

stopBtn.addEventListener('click', async () => {
  stopBtn.disabled = true;
  statusText.textContent = 'Stopping render...';
  await window.api.stopRender();
});

openFolderBtn.addEventListener('click', () => {
  if (lastOutputPath) window.api.openFolder(lastOutputPath);
});

refreshClientStatus();
updateButtons();

// Frameless window drag region & _ □ × controls (native UI)
const windowControls = document.getElementById('windowControls');
if (typeof window.api?.windowAction === 'function') {
  document.getElementById('winMinBtn')?.addEventListener('click', () => window.api.windowAction('minimize'));
  document.getElementById('winMaxBtn')?.addEventListener('click', () => window.api.windowAction('maximize'));
  document.getElementById('winCloseBtn')?.addEventListener('click', () => window.api.windowAction('close'));
  const dragTargets = document.querySelectorAll('.window-header, .topbar');
  for (const el of dragTargets) {
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, input, select, a, label, .search-bar, .search-panel')) return;
      window.api.windowAction('drag');
    });
    el.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, input, select, a, label, .search-bar, .search-panel')) return;
      window.api.windowAction('maximize');
    });
  }
} else {
  windowControls?.classList.add('hidden');
}
