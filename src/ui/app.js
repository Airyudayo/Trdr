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

// Short error message in the corner, so failures are visible from any tab
let errorToastTimer = null;
function showErrorToast(message) {
  let el = document.getElementById('errorToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'errorToast';
    el.className = 'error-toast';
    el.setAttribute('role', 'alert');
    el.addEventListener('click', () => el.classList.remove('is-visible'));
    document.body.appendChild(el);
  }
  el.textContent = String(message || 'Something went wrong.').split('\n')[0];
  el.classList.add('is-visible');
  clearTimeout(errorToastTimer);
  errorToastTimer = setTimeout(() => el.classList.remove('is-visible'), 6000);
}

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
  onClipTabChange(btn.dataset.tab);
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
const statusDot = document.getElementById('statusDot');
let engineState = 'warn'; // warn = checking, ok = ready, error = setup needed

// Dot on the Settings button (seen when the side bar is collapsed): green ready, amber checking, red setup needed, blue rendering
function updateStatusDot() {
  if (!statusDot) return;
  const state = busy ? 'busy' : engineState;
  statusDot.className = `status-dot ${state}`;
  const label = { busy: 'Rendering', ok: 'Engine Ready', error: 'Setup Needed', warn: 'Checking...' }[state];
  settingsBtn?.setAttribute('title', `Settings · ${label}`);
}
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
const roundScoreCheck = document.getElementById('roundScoreCheck');
const roundScoreLabel = document.getElementById('roundScoreLabel');
const winByInput = document.getElementById('winByInput');
// Win By: 1 .. (winner's wins - loser's wins), per replay
function clampWinBy() {
  if (!winByInput) return 1;
  const max = Math.max(1, Number(winByInput.max) || 1);
  const v = Math.max(1, Math.min(max, Math.round(Number(winByInput.value) || 1)));
  winByInput.value = String(v);
  return v;
}
winByInput?.addEventListener('change', clampWinBy);
let countdownLockedByMode = false; // Quick Play: no countdown
let countdownBeforeRoundScore = null; // user's own Countdown choice, restored when Round Score Screen goes off

// Round Score Screen needs the countdown (the next round starts with it, like in TETR.IO)
function syncRoundScoreCountdown() {
  if (!roundScoreCheck) return;
  if (roundScoreCheck.checked && !roundScoreCheck.disabled) {
    if (countdownBeforeRoundScore === null) countdownBeforeRoundScore = countdownCheck.checked;
    countdownCheck.checked = true;
    countdownCheck.disabled = true;
    countdownLabel.title = 'Always on with Round Score Screen.';
  } else {
    if (countdownBeforeRoundScore !== null && !countdownLockedByMode) countdownCheck.checked = countdownBeforeRoundScore;
    countdownBeforeRoundScore = null;
    if (!countdownLockedByMode) {
      countdownCheck.disabled = false;
      countdownLabel.title = '';
    }
  }
}
roundScoreCheck?.addEventListener('change', syncRoundScoreCountdown);
const profileCheck = document.getElementById('profileCheck');
const scoreboardCheck = document.getElementById('scoreboardCheck');
const scoreboardLabel = document.getElementById('scoreboardLabel');
const winnerScreenCheck = document.getElementById('winnerScreenCheck');
const winnerScreenLabel = document.getElementById('winnerScreenLabel');
const resultScreenCheck = document.getElementById('resultScreenCheck');
const headerCheck = document.getElementById('headerCheck');
const splitRoundsCheck = document.getElementById('splitRoundsCheck');
const splitRoundsLabel = document.getElementById('splitRoundsLabel');
const winByField = document.getElementById('winByField');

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
const boardSizeRange = document.getElementById('boardSizeRange');
const boardSizeVal = document.getElementById('boardSizeVal');
const bouncinessRange = document.getElementById('bouncinessRange');
const bouncinessVal = document.getElementById('bouncinessVal');
const shakinessRange = document.getElementById('shakinessRange');
const shakinessVal = document.getElementById('shakinessVal');
const bgmVolumeRange = document.getElementById('bgmVolumeRange');
const bgmVolumeVal = document.getElementById('bgmVolumeVal');
const sfxVolumeRange = document.getElementById('sfxVolumeRange');
const masterVolumeRange = document.getElementById('masterVolumeRange');
const masterVolumeVal = document.getElementById('masterVolumeVal');
const stereoRange = document.getElementById('stereoRange');
const stereoVal = document.getElementById('stereoVal');
const sfxVolumeVal = document.getElementById('sfxVolumeVal');
const actionTextSelect = document.getElementById('actionTextSelect');
const sidesField = document.getElementById('sidesField');
const sidesSelect = document.getElementById('sidesSelect');

// Board sides for 2-player replays. TETR.IO lists the winner first (left), so swapping hides the result.
// Per replay, not saved: every newly opened replay starts with TETR.IO's order.
function setupSidesSelect(info) {
  if (!sidesField || !sidesSelect) return;
  const players = Array.isArray(info?.players) ? info.players : [];
  const show = !info?.singleplayer && players.length === 2;
  sidesField.classList.toggle('hidden', !show);
  sidesSelect.value = 'default';
  if (!show) return;
  const [a, b] = players;
  sidesSelect.options[0].textContent = `${a} left · ${b} right`;
  sidesSelect.options[1].textContent = `${b} left · ${a} right`;
}
const colorShadowCheck = document.getElementById('colorShadowCheck');
const kosCheck = document.getElementById('kosCheck');
const sirenCheck = document.getElementById('sirenCheck');
const bigB2bCheck = document.getElementById('bigB2bCheck');
const customBgInput = document.getElementById('customBgInput');
const customBgmInput = document.getElementById('customBgmInput');
const fireCheck = document.getElementById('fireCheck');
const spinCheck = document.getElementById('spinCheck');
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
  [boardSizeRange, boardSizeVal],
  [bouncinessRange, bouncinessVal],
  [shakinessRange, shakinessVal],
  [bgmVolumeRange, bgmVolumeVal],
  [sfxVolumeRange, sfxVolumeVal],
  [masterVolumeRange, masterVolumeVal],
  [stereoRange, stereoVal],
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
  ['boardSize', boardSizeRange],
  ['bounciness', bouncinessRange],
  ['shakiness', shakinessRange],
  ['bgmVolume', bgmVolumeRange],
  ['sfxVolume', sfxVolumeRange],
  ['masterVolume', masterVolumeRange],
  ['stereo', stereoRange],
  ['actionText', actionTextSelect],
  ['customBg', customBgInput],
  ['customBgm', customBgmInput],
];
const engineCheckControls = [
  ['colorShadow', colorShadowCheck],
  ['kos', kosCheck],
  ['fire', fireCheck],
  ['spin', spinCheck],
  ['siren', sirenCheck],
  ['bigb2b', bigB2bCheck],
];

// Quick Play replays use 100% Background Opacity (no tower shade); the user's own value comes back after
var qpBgActive = false;
var bgOpacityBeforeQp = null;

function applyQpBackgroundDefault(isQp) {
  if (isQp && !qpBgActive) {
    bgOpacityBeforeQp = bgOpacityRange.value;
    qpBgActive = true;
    bgOpacityRange.value = '100';
  } else if (!isQp && qpBgActive) {
    qpBgActive = false;
    bgOpacityRange.value = bgOpacityBeforeQp ?? '85';
  }
  const label = document.getElementById('bgOpacityVal');
  if (label) label.textContent = `${bgOpacityRange.value}%`;
}

function saveEngineConfig() {
  try {
    const data = {};
    for (const [key, el] of engineValueControls) data[key] = el.value;
    // don't let the Quick Play value replace the user's saved Background Opacity
    if (qpBgActive && bgOpacityBeforeQp !== null) data.bgOpacity = bgOpacityBeforeQp;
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
        if (key === 'actionText') {
          // TETR.IO's own values are all / some / off
          const legacy = { onlyimportant: 'some', none: 'off' };
          el.value = legacy[data[key]] || String(data[key]);
        } else if (key === 'shakiness') {
          el.value = String(Math.max(0, Math.min(110, Number(data[key]) || 0)));
        } else if (key === 'particles') {
          const n = Number(data[key]);
          el.value = String(Number.isFinite(n) ? Math.max(10, Math.min(150, n)) : 60);
        } else if (key === 'bloom' || key === 'chroma' || key === 'flashwave') {
          const n = Number(data[key]);
          el.value = String(Number.isFinite(n) ? Math.max(0, Math.min(200, n)) : 100);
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

// Render tab & toggles that apply to every replay: remembered between app launches.
// Saved only on the user's own changes; per-replay locks (Quick Play, singleplayer) don't overwrite them.
const RENDER_STORAGE_KEY = 'renderConfig';
const renderValueControls = [
  ['resolution', resSelect],
  ['fps', fpsSelect],
  ['encoder', encoderSelect],
  ['appearance', appearanceInput],
];
const renderCheckControls = [
  ['countdown', countdownCheck],
  ['roundScreen', roundScoreCheck],
  ['profile', profileCheck],
  ['winnerScreen', winnerScreenCheck],
  ['resultScreen', resultScreenCheck],
  ['splitRounds', splitRoundsCheck],
  ['scoreboard', scoreboardCheck],
  ['header', headerCheck],
];
let renderPrefs = {};
try {
  renderPrefs = JSON.parse(localStorage.getItem(RENDER_STORAGE_KEY) || '{}') || {};
} catch {
  renderPrefs = {};
}
function renderPref(key, fallback) {
  return typeof renderPrefs[key] === typeof fallback ? renderPrefs[key] : fallback;
}
function saveRenderPref(key, value) {
  renderPrefs[key] = value;
  try {
    localStorage.setItem(RENDER_STORAGE_KEY, JSON.stringify(renderPrefs));
  } catch {}
}
for (const [key, el] of renderValueControls) {
  if (!el) continue;
  const v = renderPrefs[key];
  if (typeof v === 'string' && (el.tagName !== 'SELECT' || [...el.options].some((o) => o.value === v))) el.value = v;
  el.addEventListener('change', () => saveRenderPref(key, el.value));
}
for (const [key, el] of renderCheckControls) {
  if (!el) continue;
  if (typeof renderPrefs[key] === 'boolean') el.checked = renderPrefs[key];
  el.addEventListener('change', () => {
    if (!el.disabled) saveRenderPref(key, el.checked);
  });
}
// Round Score Screen locks Countdown on; keep the user's own Countdown choice underneath
if (roundScoreCheck?.checked) {
  countdownCheck.checked = renderPref('countdown', false);
  syncRoundScoreCountdown();
}

resetEngineBtn.addEventListener('click', () => {
  graphicsSelect.value = 'high';
  bgOpacityRange.value = qpBgActive ? '100' : '85';
  if (qpBgActive) bgOpacityBeforeQp = '85';
  boardOpacityRange.value = '85';
  gridOpacityRange.value = '10';
  shadowOpacityRange.value = '15';
  particlesRange.value = '60';
  bloomRange.value = '100';
  chromaRange.value = '100';
  flashwaveRange.value = '100';
  boardSizeRange.value = '100';
  bouncinessRange.value = '100';
  shakinessRange.value = '100';
  bgmVolumeRange.value = '100';
  sfxVolumeRange.value = '100';
  masterVolumeRange.value = '100';
  stereoRange.value = '50';
  actionTextSelect.value = 'all';
  colorShadowCheck.checked = false;
  kosCheck.checked = true;
  fireCheck.checked = true;
  spinCheck.checked = true;
  sirenCheck.checked = true;
  bigB2bCheck.checked = false;
  customBgInput.value = '';
  customBgmInput.value = '';
  for (const [input, label] of rangeBindings) {
    label.textContent = `${input.value}%`;
  }
  saveEngineConfig();
  scheduleClip();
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
  updateClipUi();
  updateStatusDot();
}

async function refreshClientStatus() {
  const status = await window.api.getClientStatus();
  cachePathInput.value = status.cacheDir || '';
  if (status.ready) {
    clientBadge.textContent = 'Engine Ready';
    clientBadge.className = 'badge badge-ok';
    engineState = 'ok';
  } else {
    clientBadge.textContent = 'Setup Needed';
    clientBadge.className = 'badge badge-warn';
    engineState = 'error';
  }
  updateStatusDot();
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
    selectedReplayPath = info.path;
    metaFile.textContent = info.filename;
    metaPlayers.textContent = info.players.join(' vs ') || 'Unknown';
    metaMode.textContent = `${info.mode} · ${info.roundCount} round${info.roundCount > 1 ? 's' : ''}`;
    metaDuration.textContent = `~${info.estimatedSeconds}s`;
    replayMeta.classList.remove('hidden');
    setupSidesSelect(info);
    // Big B2B Counter only matters for Season 1 rules (B2B chaining, no surge)
    bigB2bCheck.disabled = !info.season1;
    onClipReplayLoaded(info);

    if (!outputInput.value.trim() || outputAutoGenerated) {
      const basePath = outputDirFromPath || info.path;
      outputInput.value = replaceBasename(basePath, buildSuggestedOutputFilename(info));
      outputAutoGenerated = true;
    }
    populateRoundsChecklist(info.roundCount || 1, Boolean(info.singleplayer));
    const modeLower = String(info.mode || '').toLowerCase();
    const isQp2 = modeLower === 'zenith' || modeLower === 'zenithex';
    applyQpBackgroundDefault(isQp2);
    countdownLockedByMode = isQp2;
    if (isQp2) {
      countdownCheck.checked = false;
      countdownCheck.disabled = true;
      countdownLabel.title = 'Countdown cannot be enabled for Quick Play 2 replays.';
    } else {
      countdownCheck.disabled = false;
      countdownLabel.title = '';
    }
    // Win By: custom-room Versus replays only (Tetra League and solo modes have no win-by rule)
    const isVersus = !info.singleplayer && modeLower !== 'league';
    winByField?.classList.toggle('hidden', !isVersus);
    if (winByInput) {
      const maxWb = isVersus ? Math.max(1, Number(info.maxWinBy) || 1) : 1;
      winByInput.max = String(maxWb);
      winByInput.value = '1';
      winByInput.disabled = !isVersus || maxWb <= 1;
    }
    // Split Round Clips: solo replays (Zenith included) are always a single round
    if (info.singleplayer) {
      splitRoundsCheck.checked = false;
      splitRoundsCheck.disabled = true;
      if (splitRoundsLabel) {
        splitRoundsLabel.title = isQp2
          ? 'Split Round Clips is not available for Quick Play 2 (Zenith) replays.'
          : 'Split Round Clips is only available for multiplayer (.ttrm) replays.';
      }
    } else {
      if (splitRoundsCheck.disabled) splitRoundsCheck.checked = renderPref('splitRounds', false);
      splitRoundsCheck.disabled = false;
      if (splitRoundsLabel) splitRoundsLabel.title = '';
    }
    if (roundScoreCheck) {
      // between-round screen: multiplayer replays only
      roundScoreCheck.disabled = Boolean(info.singleplayer);
      if (roundScoreCheck.disabled) roundScoreCheck.checked = false;
      roundScoreLabel.title = info.singleplayer
        ? 'Round Score Screen is only available for multiplayer (.ttrm) replays.'
        : "TETR.IO's big score screen between rounds";
      syncRoundScoreCountdown();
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
        if (winnerScreenCheck.disabled) winnerScreenCheck.checked = renderPref('winnerScreen', true);
        winnerScreenCheck.disabled = false;
        if (winnerScreenLabel) winnerScreenLabel.title = '';
      }
    }
    if (info.singleplayer) {
      scoreboardCheck.checked = false;
      scoreboardCheck.disabled = true;
      scoreboardLabel.title = 'Scoreboard cannot be enabled for singleplayer (.ttr) replays.';
    } else {
      if (scoreboardCheck.disabled) scoreboardCheck.checked = renderPref('scoreboard', true);
      scoreboardCheck.disabled = false;
      scoreboardLabel.title = '';
    }
    statusText.textContent = 'Replay loaded and ready to render.';
    updateButtons();
  } catch (err) {
    statusText.textContent = `Error loading replay: ${err.message}`;
    showErrorToast(`Couldn't load the replay: ${err.message}`);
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

async function loadReplayById(overrideId = null, { quiet = false } = {}) {
  const rawId = String(overrideId ?? replayIdInput?.value ?? '').trim();
  if (!rawId || busy) return false;
  if (fetchReplayBtn) fetchReplayBtn.disabled = true;
  statusText.textContent = `Downloading replay ${rawId}...`;
  searchResultsPanel?.classList.remove('open');
  try {
    const res = await window.api.fetchReplayById(rawId);
    outputAutoGenerated = true;
    await loadReplayFile(res.path, res.suggestedOutputPath);
    const renderTabBtn = document.querySelector('.tab-btn[data-tab="render"]');
    renderTabBtn?.click();
    return true;
  } catch (err) {
    statusText.textContent = `Error downloading replay: ${err.message}`;
    if (!quiet) showErrorToast(`Couldn't download replay ${rawId}: ${err.message}`);
    return false;
  } finally {
    updateButtons();
  }
}

// A bare replay ID like 65194989aef9 (12 or 24 hex characters, with at least one digit)
function isBareReplayId(raw) {
  const s = String(raw || '').trim();
  return /^(?:[0-9a-f]{12}|[0-9a-f]{24})$/i.test(s) && /\d/.test(s);
}

async function handleSearchReplay() {
  const raw = replayIdInput?.value.trim();
  if (!raw || busy) return;
  if (isReplayUrlOrId(raw)) {
    await loadReplayById(raw);
    return;
  }
  if (isBareReplayId(raw)) {
    // try it as a replay ID first; if that fails it may still be a username
    if (await loadReplayById(raw, { quiet: true })) return;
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
    showErrorToast(isBareReplayId(raw)
      ? `No replay or player found for "${raw}"`
      : `Search failed: ${err.message}`);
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
    particles: Math.max(0.1, Math.min(1.5, Number(particlesRange.value) / 100)),
    bloom: Math.max(0, Math.min(2, Number(bloomRange.value) / 100)),
    chroma: Math.max(0, Math.min(2, Number(chromaRange.value) / 100)),
    flashwave: Math.max(0, Math.min(2, Number(flashwaveRange.value) / 100)),
    zoom: Math.max(0.5, Math.min(1.3, Number(boardSizeRange.value) / 100)),
    // TETR.IO's stereo (how far sounds pan to their board's side); moved into its volume settings in the engine
    stereo: Math.max(0, Math.min(1, Number(stereoRange.value) / 100)),
    bounciness: Math.max(0, Math.min(2, Number(bouncinessRange.value) / 100)),
    shakiness: Math.max(0, Math.min(1.1, Number(shakinessRange.value) / 100)),
    actiontext: actionTextSelect.value,
    colorshadow: colorShadowCheck.checked,
    kos: kosCheck.checked,
    fire: fireCheck.checked,
    spin: spinCheck.checked,
    siren: sirenCheck.checked,
    bigb2b: bigB2bCheck.checked,
    // file paths, read by the engine (background: not used in Quick Play)
    custombg: customBgInput.value.trim(),
    custombgm: customBgmInput.value.trim(),
  };
  return {
    replayPath: selectedReplayPath,
    outputPath: outputInput.value.trim(),
    width,
    height,
    fps: Number(fpsSelect.value),
    roundsSpec: getSelectedRoundsSpec(),
    appearancePath: appearanceInput.value.trim(),
    tetrioPlus: getTetrioPlusConfig(),
    graphicsPreset: graphicsSelect.value,
    encoder: encoderSelect.value,
    bgOpacity: Number(bgOpacityRange.value),
    boardOpacity: Number(boardOpacityRange.value),
    // Master Volume scales both (Trdr mixes the audio itself)
    bgmVolume: (Number(bgmVolumeRange.value) / 100) * (Number(masterVolumeRange.value) / 100),
    sfxVolume: (Number(sfxVolumeRange.value) / 100) * (Number(masterVolumeRange.value) / 100),
    engineSettings,
    swapSides: sidesSelect?.value === 'swap' && !sidesField?.classList.contains('hidden'),
    countdown: countdownCheck.checked,
    firstRoundCountdown: firstRoundCountdownCheck ? firstRoundCountdownCheck.checked : true,
    showProfile: profileCheck.checked,
    showScoreboard: scoreboardCheck.checked,
    showWinnerScreen: winnerScreenCheck ? winnerScreenCheck.checked : true,
    showResultScreen: resultScreenCheck ? resultScreenCheck.checked : true,
    showHeader: headerCheck.checked,
    splitRounds: splitRoundsCheck.checked,
    roundScreen: Boolean(roundScoreCheck?.checked && !roundScoreCheck.disabled),
    winBy: clampWinBy(),
  };
}

// --- Engine tab preview: 3 s of gameplay, re-rendered on every setting change ---
var clipState = {
  info: null,
  round: 1,
  startSec: 0,
  seq: 0,
  timer: null,
  pending: false,
  running: false,
  error: '',
  latestGen: 0,
  hasVideo: false,
};
const CLIP_DUR_SEC = 3;
// Free the preview engine's memory when it isn't being used
const CLIP_IDLE_ENGINE_TAB_MS = 2 * 60 * 1000;
const CLIP_IDLE_OTHER_TAB_MS = 30 * 1000;
var clipEngineAlive = false;
var clipIdleTimer = null;

function armClipIdle() {
  clearTimeout(clipIdleTimer);
  clipIdleTimer = null;
  if (!clipEngineAlive) return;
  const onEngineTab = document.querySelector('.tab-btn.active')?.dataset.tab === 'engine';
  clipIdleTimer = setTimeout(() => {
    clipIdleTimer = null;
    if (clipState.running || clipState.timer) {
      armClipIdle(); // busy: check again later
      return;
    }
    clipEngineAlive = false;
    window.api.stopClip?.().catch(() => {});
  }, onEngineTab ? CLIP_IDLE_ENGINE_TAB_MS : CLIP_IDLE_OTHER_TAB_MS);
}

for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.addEventListener('click', () => setTimeout(armClipIdle, 0));
}

function clipEl(id) {
  return document.getElementById(id);
}

function pickClip(info) {
  const frames = Array.isArray(info.roundFrames) && info.roundFrames.length > 0
    ? info.roundFrames
    : [Number(info.totalFrames) || 0];
  const rounds = frames.map((f, i) => ({ round: i + 1, sec: (Number(f) || 0) / 60 }));
  let candidates = rounds.filter((r) => r.sec >= 12);
  if (candidates.length === 0) candidates = [rounds.slice().sort((a, b) => b.sec - a.sec)[0]];
  const c = candidates[Math.floor(Math.random() * candidates.length)];
  // Stay clear of the countdown and the KO, and don't fast-forward too far
  const hi = Math.max(0, Math.min(c.sec * 0.75, c.sec - CLIP_DUR_SEC - 4, 120));
  const lo = Math.min(hi, Math.max(5, c.sec * 0.25));
  clipState.round = info.singleplayer ? 1 : c.round;
  clipState.startSec = Math.round((lo + Math.random() * (hi - lo)) * 10) / 10;
}

function setClipOverlay(text) {
  const overlay = clipEl('clipOverlay');
  const overlayText = clipEl('clipOverlayText');
  if (!overlay) return;
  if (text) {
    if (overlayText) overlayText.textContent = text;
    overlay.classList.remove('hidden');
  } else {
    overlay.classList.add('hidden');
  }
}

function updateClipUi() {
  const badge = clipEl('clipBadge');
  const shuffle = clipEl('clipShuffleBtn');
  if (badge) {
    let label = 'IDLE';
    if (clipState.running) label = 'RENDERING';
    else if (clipState.pending) label = 'WAITING';
    else if (clipState.error) label = 'ERROR';
    else if (clipState.hasVideo) label = 'READY';
    badge.textContent = label;
    badge.classList.toggle('live', clipState.running);
  }
  if (shuffle) shuffle.disabled = !clipState.info || busy;
  if (clipState.pending && !busy && !clipState.timer && clipState.info) scheduleClip(300);
}

function syncClipPlayBtn() {
  const video = clipEl('clipVideo');
  const btn = clipEl('clipPlayBtn');
  if (!video || !btn) return;
  btn.classList.toggle('hidden', !clipState.hasVideo);
  const playing = !video.paused && !video.ended;
  btn.querySelector('.icon-play')?.classList.toggle('hidden', playing);
  btn.querySelector('.icon-pause')?.classList.toggle('hidden', !playing);
  btn.title = playing ? 'Pause' : 'Play';
  btn.setAttribute('aria-label', btn.title);
}

function toggleClipPlayback() {
  const video = clipEl('clipVideo');
  if (!video || !clipState.hasVideo) return;
  if (video.paused || video.ended) video.play().catch(() => {});
  else video.pause();
}

clipEl('clipPlayBtn')?.addEventListener('click', toggleClipPlayback);
clipEl('clipVideo')?.addEventListener('error', () => {
  const video = clipEl('clipVideo');
  if (!video?.getAttribute('src')) return;
  const err = video.error;
  // show why the clip can't play (e.g. a missing video decoder on Linux)
  setClipOverlay(`Can't play the preview clip (media error ${err?.code ?? '?'}${err?.message ? `: ${err.message}` : ''})`);
});
clipEl('clipVideo')?.addEventListener('click', toggleClipPlayback);
for (const ev of ['play', 'pause', 'ended']) {
  clipEl('clipVideo')?.addEventListener(ev, syncClipPlayBtn);
}

function hideClipVideo() {
  const video = clipEl('clipVideo');
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.classList.add('hidden');
  }
  releaseClipBlob();
  clipEl('clipPlaceholder')?.classList.remove('hidden');
  clipState.hasVideo = false;
  syncClipPlayBtn();
}

function scheduleClip(delayMs = 600) {
  if (!clipState.info) return;
  // the old clip no longer matches the settings: stop it
  if (clipState.hasVideo) {
    hideClipVideo();
    const title = clipEl('clipPlaceholderTitle');
    const sub = clipEl('clipPlaceholderSub');
    if (title) title.textContent = 'Settings changed';
    if (sub) sub.textContent = 'Re-rendering preview...';
  }
  clearTimeout(clipState.timer);
  clipState.timer = setTimeout(() => {
    clipState.timer = null;
    requestClip();
  }, delayMs);
}

async function requestClip() {
  clearTimeout(clipState.timer);
  clipState.timer = null;
  if (!selectedReplayPath || !clipState.info) return;
  if (typeof window.api?.renderClip !== 'function') {
    clipState.error = 'Preview is not available in this build.';
    setClipOverlay(clipState.error);
    updateClipUi();
    return;
  }
  if (busy) {
    clipState.pending = true;
    setClipOverlay(clipState.hasVideo ? 'Preview paused while rendering' : '');
    updateClipUi();
    return;
  }
  clipState.pending = false;
  clipState.error = '';
  const seq = ++clipState.seq;
  clipState.running = true;
  clipEngineAlive = true;
  clearTimeout(clipIdleTimer);
  setClipOverlay('Rendering preview...');
  if (!clipState.hasVideo) {
    const title = clipEl('clipPlaceholderTitle');
    const sub = clipEl('clipPlaceholderSub');
    if (title) title.textContent = 'Rendering preview...';
    if (sub) sub.textContent = `Round ${clipState.round} · ${clipState.startSec.toFixed(1)}s → ${(clipState.startSec + CLIP_DUR_SEC).toFixed(1)}s`;
  }
  updateClipUi();
  try {
    const res = await window.api.renderClip({
      ...buildJobOptions(),
      clip: `${clipState.round}:${clipState.startSec.toFixed(2)}:${CLIP_DUR_SEC}`,
    });
    if (seq !== clipState.seq) return;
    clipState.running = false;
    showClip(res.url);
  } catch (err) {
    if (seq !== clipState.seq) return;
    clipState.running = false;
    const msg = err?.message || String(err);
    if (msg !== 'superseded') {
      clipState.error = msg;
      setClipOverlay(`Preview failed: ${msg.split('\n')[0]}`);
    }
  } finally {
    if (seq === clipState.seq) {
      updateClipUi();
      armClipIdle();
    }
  }
}

var clipBlobUrl = null;

function releaseClipBlob() {
  if (clipBlobUrl) {
    URL.revokeObjectURL(clipBlobUrl);
    clipBlobUrl = null;
  }
}

async function showClip(url) {
  const video = clipEl('clipVideo');
  if (!video || !url) return;
  const seq = clipState.seq;
  // Load the clip into memory first: WebKitGTK (Linux) can't play video straight from the app:// protocol
  let src = url;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (seq !== clipState.seq) return;
    releaseClipBlob();
    clipBlobUrl = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'video/mp4' }));
    src = clipBlobUrl;
  } catch {
    if (seq !== clipState.seq) return;
  }
  video.src = src;
  video.classList.remove('hidden');
  clipEl('clipPlaceholder')?.classList.add('hidden');
  clipState.hasVideo = true;
  syncClipPlayBtn();
  setClipOverlay('');
  const info = clipEl('clipInfo');
  if (info) {
    const where = clipState.info?.singleplayer ? '' : `Round ${clipState.round} · `;
    info.textContent = `${where}${clipState.startSec.toFixed(1)}s → ${(clipState.startSec + CLIP_DUR_SEC).toFixed(1)}s · 720p · 30 FPS · press play to watch again`;
  }
  // only play when the Customize tab is open; otherwise wait until the user comes back to it
  if (document.querySelector('.tab-btn.active')?.dataset.tab === 'engine') playClipVideo();
  else clipState.pendingPlay = true;
  updateClipUi();
}

function playClipVideo() {
  const video = clipEl('clipVideo');
  if (!video || !clipState.hasVideo) return;
  clipState.pendingPlay = false;
  video.play().catch(() => {
    // autoplay with sound blocked: start muted, the user can unmute
    video.muted = true;
    video.play().catch(() => {});
  });
}

// Preview sound only on the Customize tab: pause when leaving it, play a finished-but-unseen clip on return
function onClipTabChange(tab) {
  const video = clipEl('clipVideo');
  if (!video) return;
  if (tab === 'engine') {
    if (clipState.pendingPlay) playClipVideo();
  } else if (!video.paused) {
    video.pause();
  }
  syncClipPlayBtn();
}

function handleClipProgress(data) {
  const gen = Number(data.gen) || 0;
  if (gen < clipState.latestGen) return;
  clipState.latestGen = gen;
  if (!clipState.running || !data.stage) return;
  const pct = typeof data.progress === 'number' ? ` · ${Math.round(Math.max(0, Math.min(1, data.progress)) * 100)}%` : '';
  setClipOverlay(`${data.stage}${pct}`);
}

function onClipReplayLoaded(info) {
  clipState.seq++;
  clipState.info = info;
  clipState.running = false;
  clipState.pending = false;
  clipState.error = '';
  hideClipVideo();
  setClipOverlay('');
  pickClip(info);
  scheduleClip(50);
}

async function stopClipForRender() {
  clearTimeout(clipState.timer);
  clipState.timer = null;
  clearTimeout(clipIdleTimer);
  clipIdleTimer = null;
  clipEngineAlive = false;
  if (clipState.running) clipState.pending = true;
  clipState.running = false;
  clipState.seq++;
  clipEl('clipVideo')?.pause();
  try {
    await window.api.stopClip?.();
  } catch {}
  updateClipUi();
}

clipEl('clipShuffleBtn')?.addEventListener('click', () => {
  if (!clipState.info || busy) return;
  pickClip(clipState.info);
  requestClip();
});

for (const el of [
  graphicsSelect,
  bgOpacityRange,
  boardOpacityRange,
  gridOpacityRange,
  shadowOpacityRange,
  particlesRange,
  bloomRange,
  chromaRange,
  flashwaveRange,
  boardSizeRange,
  bouncinessRange,
  shakinessRange,
  bgmVolumeRange,
  sfxVolumeRange,
  masterVolumeRange,
  stereoRange,
  actionTextSelect,
  sidesSelect,
  colorShadowCheck,
  kosCheck,
  fireCheck,
  spinCheck,
  sirenCheck,
  bigB2bCheck,
  scoreboardCheck,
  headerCheck,
]) {
  el?.addEventListener('change', () => scheduleClip());
}

window.api.onProgress((data) => {
  if (data.type === 'clip-progress') {
    handleClipProgress(data);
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

// --- Tetrio+ Integration (Engine Tab) ---
const TP_STORAGE_KEY = 'trdr_tetrio_plus_v1';
const tpEnabledCheck = document.getElementById('tpEnabledCheck');
const tpTpsePath = document.getElementById('tpTpsePath');
const tpLoadTpseBtn = document.getElementById('tpLoadTpseBtn');
const tpClearTpseBtn = document.getElementById('tpClearTpseBtn');
const tpSkinCheck = document.getElementById('tpSkinCheck');
const tpSkinPath = document.getElementById('tpSkinPath');
const tpSkinPickBtn = document.getElementById('tpSkinPickBtn');
const tpSkinClearBtn = document.getElementById('tpSkinClearBtn');
const tpGhostCheck = document.getElementById('tpGhostCheck');
const tpGhostPath = document.getElementById('tpGhostPath');
const tpGhostPickBtn = document.getElementById('tpGhostPickBtn');
const tpGhostClearBtn = document.getElementById('tpGhostClearBtn');
const tpConnectedSkinCheck = document.getElementById('tpConnectedSkinCheck');
const tpSfxCheck = document.getElementById('tpSfxCheck');
const tpSfxPath = document.getElementById('tpSfxPath');
const tpSfxPickBtn = document.getElementById('tpSfxPickBtn');
const tpSfxFolderBtn = document.getElementById('tpSfxFolderBtn');
const tpSfxClearBtn = document.getElementById('tpSfxClearBtn');
let tpSfxPaths = [];

function formatTpSfxDisplay(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return '';
  if (paths.length === 1) return paths[0];
  const names = paths.slice(0, 3).map((p) => p.split(/[\\/]/).pop()).filter(Boolean);
  return `${paths.length} audio files (${names.join(', ')}${paths.length > 3 ? ', ...' : ''})`;
}

function getTetrioPlusConfig() {
  return {
    enabled: tpEnabledCheck ? tpEnabledCheck.checked : false,
    tpsePath: tpTpsePath ? tpTpsePath.value.trim() : '',
    skinEnabled: tpSkinCheck ? tpSkinCheck.checked : true,
    skinPath: tpSkinPath ? tpSkinPath.value.trim() : '',
    ghostEnabled: tpGhostCheck ? tpGhostCheck.checked : true,
    ghostPath: tpGhostPath ? tpGhostPath.value.trim() : '',
    bgEnabled: false,
    bgPath: '',
    bgmEnabled: false,
    bgmPath: '',
    connectedSkin: tpConnectedSkinCheck ? tpConnectedSkinCheck.checked : true,
    sfxEnabled: tpSfxCheck ? tpSfxCheck.checked : true,
    sfxPaths: tpSfxPaths.slice(),
  };
}

function saveTetrioPlusConfig() {
  try {
    localStorage.setItem(TP_STORAGE_KEY, JSON.stringify(getTetrioPlusConfig()));
  } catch { }
}

function loadTetrioPlusConfig() {
  try {
    const raw = localStorage.getItem(TP_STORAGE_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return;
    if (typeof d.enabled === 'boolean' && tpEnabledCheck) tpEnabledCheck.checked = d.enabled;
    if (typeof d.tpsePath === 'string' && tpTpsePath) tpTpsePath.value = d.tpsePath;
    if (typeof d.skinEnabled === 'boolean' && tpSkinCheck) tpSkinCheck.checked = d.skinEnabled;
    if (typeof d.skinPath === 'string' && tpSkinPath) tpSkinPath.value = d.skinPath;
    if (typeof d.ghostEnabled === 'boolean' && tpGhostCheck) tpGhostCheck.checked = d.ghostEnabled;
    if (typeof d.ghostPath === 'string' && tpGhostPath) tpGhostPath.value = d.ghostPath;
    if (typeof d.connectedSkin === 'boolean' && tpConnectedSkinCheck) tpConnectedSkinCheck.checked = d.connectedSkin;
    if (typeof d.sfxEnabled === 'boolean' && tpSfxCheck) tpSfxCheck.checked = d.sfxEnabled;
    if (Array.isArray(d.sfxPaths)) {
      tpSfxPaths = d.sfxPaths.filter((p) => typeof p === 'string' && p.trim());
      if (tpSfxPath) {
        tpSfxPath.value = formatTpSfxDisplay(tpSfxPaths);
        tpSfxPath.title = tpSfxPaths.join('\n');
      }
    }
  } catch { }
}
loadTetrioPlusConfig();

function onTetrioPlusChanged() {
  saveTetrioPlusConfig();
  scheduleClip();
}

for (const el of [tpEnabledCheck, tpSkinCheck, tpGhostCheck, tpConnectedSkinCheck, tpSfxCheck]) {
  el?.addEventListener('change', onTetrioPlusChanged);
}

for (const [pickBtn, clearBtn, inputEl, kind] of [
  [tpLoadTpseBtn, tpClearTpseBtn, tpTpsePath, 'tpse'],
  [tpSkinPickBtn, tpSkinClearBtn, tpSkinPath, 'image'],
  [tpGhostPickBtn, tpGhostClearBtn, tpGhostPath, 'image'],
]) {
  pickBtn?.addEventListener('click', async () => {
    const picked = await window.api.pickTpAsset?.(kind);
    if (picked && inputEl) {
      inputEl.value = picked;
      onTetrioPlusChanged();
    }
  });
  clearBtn?.addEventListener('click', () => {
    if (inputEl) {
      inputEl.value = '';
      onTetrioPlusChanged();
    }
  });
}

for (const [btn, kind] of [
  [tpSfxPickBtn, 'sfx'],
  [tpSfxFolderBtn, 'sfx_folder'],
]) {
  btn?.addEventListener('click', async () => {
    const picked = await window.api.pickTpAsset?.(kind);
    const list = Array.isArray(picked)
      ? picked.filter((p) => typeof p === 'string' && p.trim())
      : (typeof picked === 'string' && picked.trim() ? [picked.trim()] : []);
    if (list.length > 0) {
      tpSfxPaths = list;
      if (tpSfxPath) {
        tpSfxPath.value = formatTpSfxDisplay(tpSfxPaths);
        tpSfxPath.title = tpSfxPaths.join('\n');
      }
      onTetrioPlusChanged();
    }
  });
}

tpSfxClearBtn?.addEventListener('click', () => {
  tpSfxPaths = [];
  if (tpSfxPath) {
    tpSfxPath.value = '';
    tpSfxPath.title = '';
  }
  onTetrioPlusChanged();
});

pickAppearanceBtn.addEventListener('click', async () => {
  const file = await window.api.pickAppearance();
  if (file) {
    appearanceInput.value = file;
    saveRenderPref('appearance', file);
    scheduleClip();
  }
});

// Custom background image & BGM (Customize tab)
for (const [kind, input] of [['background', customBgInput], ['bgm', customBgmInput]]) {
  const cap = kind === 'bgm' ? 'Bgm' : 'Bg';
  document.getElementById(`pickCustom${cap}Btn`)?.addEventListener('click', async () => {
    const file = await window.api.pickMedia(kind);
    if (!file) return;
    input.value = file;
    input.title = file;
    saveEngineConfig();
    scheduleClip();
  });
  document.getElementById(`clearCustom${cap}Btn`)?.addEventListener('click', () => {
    if (!input.value) return;
    input.value = '';
    input.title = '';
    saveEngineConfig();
    scheduleClip();
  });
}

clearAppearanceBtn.addEventListener('click', () => {
  appearanceInput.value = '';
  saveRenderPref('appearance', '');
  scheduleClip();
});

outputInput.addEventListener('input', () => {
  outputAutoGenerated = !outputInput.value.trim();
  updateButtons();
});

renderBtn.addEventListener('click', async () => {
  if (!selectedReplayPath || !outputInput.value.trim()) return;
  await stopClipForRender();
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
    if (!err.message?.includes('stopped')) showErrorToast(`Render failed: ${err.message}`);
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

// Engine sliders: -/+ buttons (step 1, hold to repeat) and snapping to round values while dragging
(() => {
  const SNAP_EVERY = 25; // 0, 25, 50, 75, 100, 125, ...
  const SNAP_WITHIN = 2;
  for (const input of document.querySelectorAll('#tab-engine input[type="range"]')) {
    const row = document.createElement('div');
    row.className = 'range-row';
    input.parentNode.insertBefore(row, input);
    const makeBtn = (label, delta) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'range-step';
      btn.textContent = label;
      btn.setAttribute('aria-label', delta < 0 ? 'Decrease' : 'Increase');
      const nudge = () => {
        const min = Number(input.min) || 0;
        const max = Number(input.max) || 100;
        const next = Math.max(min, Math.min(max, Number(input.value) + delta));
        if (next === Number(input.value)) return false;
        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      };
      let holdTimer = null;
      let changed = false;
      const stopHold = () => {
        if (holdTimer === null) return;
        clearTimeout(holdTimer);
        holdTimer = null;
        // one change event when the button is released, so the preview re-renders once
        if (changed) input.dispatchEvent(new Event('change', { bubbles: true }));
        changed = false;
      };
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        changed = nudge() || changed;
        const repeat = (delay) => {
          holdTimer = setTimeout(() => {
            changed = nudge() || changed;
            repeat(60);
          }, delay);
        };
        repeat(400);
      });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stopHold);
      return btn;
    };
    row.append(makeBtn('−', -1), input, makeBtn('+', 1));

    // Snap only while dragging with the mouse (arrow keys and -/+ stay exact)
    let dragging = false;
    input.addEventListener('pointerdown', () => {
      dragging = true;
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });
    // capture on the row runs before the slider's own listeners, so labels show the snapped value
    row.addEventListener(
      'input',
      (e) => {
        if (!dragging || e.target !== input) return;
        const v = Number(input.value);
        const nearest = Math.round(v / SNAP_EVERY) * SNAP_EVERY;
        if (v !== nearest && Math.abs(v - nearest) <= SNAP_WITHIN && nearest >= Number(input.min) && nearest <= Number(input.max)) {
          input.value = String(nearest);
        }
      },
      true
    );
  }
})();
