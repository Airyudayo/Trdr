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
const autoUpdateEngineCheck = document.getElementById('autoUpdateEngineCheck');
const checkEngineUpdateBtn = document.getElementById('checkEngineUpdateBtn');
const engineBackupSelect = document.getElementById('engineBackupSelect');
const rollbackEngineBtn = document.getElementById('rollbackEngineBtn');
const engineUpdateStatus = document.getElementById('engineUpdateStatus');
const clearMusicOnExitCheck = document.getElementById('clearMusicOnExitCheck');
const clearMusicCacheBtn = document.getElementById('clearMusicCacheBtn');
const musicCacheStatus = document.getElementById('musicCacheStatus');
const toastStack = document.getElementById('toastStack');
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

let themeTransitionTimer = null;
function applyTheme(theme, animate = false) {
  const mode = theme === 'light' ? 'light' : 'dark';
  if (animate) {
    document.documentElement.classList.add('theme-transitioning');
    if (themeTransitionTimer) clearTimeout(themeTransitionTimer);
    themeTransitionTimer = setTimeout(() => {
      document.documentElement.classList.remove('theme-transitioning');
      themeTransitionTimer = null;
    }, 350);
  }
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
themeSelect.addEventListener('change', () => applyTheme(themeSelect.value, true));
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

function applyAutoUpdateEngine(enabled) {
  const on = Boolean(enabled);
  if (autoUpdateEngineCheck) autoUpdateEngineCheck.checked = on;
  localStorage.setItem('autoUpdateEngine', on ? '1' : '0');
}
// Migrate default to OFF once so existing installs don't silently overwrite a working cached engine
if (!localStorage.getItem('autoUpdateEngineDefaultOff')) {
  localStorage.setItem('autoUpdateEngine', '0');
  localStorage.setItem('autoUpdateEngineDefaultOff', '1');
}
applyAutoUpdateEngine(localStorage.getItem('autoUpdateEngine') === '1');
autoUpdateEngineCheck?.addEventListener('change', () => applyAutoUpdateEngine(autoUpdateEngineCheck.checked));

function applyClearMusicOnExit(enabled) {
  const on = Boolean(enabled);
  if (clearMusicOnExitCheck) clearMusicOnExitCheck.checked = on;
  localStorage.setItem('clearMusicOnExit', on ? '1' : '0');
  window.api?.setClearMusicOnExit?.(on);
  if (musicCacheStatus) {
    musicCacheStatus.textContent = on
      ? 'Cached music is cleared when closing Trdr'
      : 'Cached music is kept between sessions';
  }
}
applyClearMusicOnExit(localStorage.getItem('clearMusicOnExit') !== '0');
clearMusicOnExitCheck?.addEventListener('change', () => applyClearMusicOnExit(clearMusicOnExitCheck.checked));
clearMusicCacheBtn?.addEventListener('click', async () => {
  if (!window.api?.clearMusicCache) return;
  clearMusicCacheBtn.disabled = true;
  if (musicCacheStatus) musicCacheStatus.textContent = 'Clearing music cache...';
  try {
    const res = await window.api.clearMusicCache();
    const files = Number(res?.files) || 0;
    const bytes = Number(res?.bytes) || 0;
    if (files === 0) {
      if (musicCacheStatus) musicCacheStatus.textContent = 'Music cache is already empty';
    } else {
      const mb = (bytes / (1024 * 1024)).toFixed(2);
      if (musicCacheStatus) musicCacheStatus.textContent = `Cleared ${files} file${files === 1 ? '' : 's'} (${mb} MB)`;
    }
  } catch (err) {
    if (musicCacheStatus) musicCacheStatus.textContent = `Clear failed: ${err?.message || err}`;
  } finally {
    clearMusicCacheBtn.disabled = false;
  }
});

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

let engineUpdateRunning = false;
let engineSetupToast = null; // { el, titleEl, subEl, fillEl, start, smoothed, dismiss }
function shortEngineHv(hv) {
  return String(hv || '').split('.')[0] || String(hv || '');
}
function engineEtaText(p) {
  if (!engineSetupToast || p <= 0) return '';
  const elapsed = (performance.now() - engineSetupToast.start) / 1000;
  if (p >= 0.995) return ' · finishing…';
  if (p < 0.04 || elapsed < 2) return ' · estimating…';
  const raw = (elapsed / p) * (1 - p);
  engineSetupToast.smoothed = engineSetupToast.smoothed == null ? raw : engineSetupToast.smoothed * 0.8 + raw * 0.2;
  const left = Math.max(0, Math.round(engineSetupToast.smoothed));
  return ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
}
function openEngineProgressToast(title, initialSub = 'Starting...') {
  if (!toastStack) return null;
  if (engineSetupToast?.dismiss) engineSetupToast.dismiss();

  const el = document.createElement('div');
  el.className = 'update-toast';
  el.setAttribute('role', 'status');

  const textWrap = document.createElement('div');
  textWrap.className = 'update-toast-text';
  const titleEl = document.createElement('strong');
  titleEl.textContent = title;
  const subEl = document.createElement('span');
  subEl.textContent = initialSub;
  const bar = document.createElement('div');
  bar.className = 'engine-toast-bar';
  const fillEl = document.createElement('div');
  fillEl.className = 'engine-toast-fill';
  bar.appendChild(fillEl);
  textWrap.append(titleEl, subEl, bar);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn';
  closeBtn.title = 'Dismiss';
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.textContent = '✕';

  el.append(textWrap, closeBtn);
  toastStack.appendChild(el);
  void el.offsetWidth;
  el.classList.add('is-visible');

  let timer = null;
  const dismiss = (delayMs = 0) => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (delayMs > 0) {
      timer = setTimeout(() => {
        el.classList.remove('is-visible');
      }, delayMs);
    } else {
      el.classList.remove('is-visible');
    }
  };
  closeBtn.addEventListener('click', () => dismiss(0));
  el.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'transform' && !el.classList.contains('is-visible')) {
      el.remove();
    }
  });

  engineSetupToast = {
    el,
    titleEl,
    subEl,
    fillEl,
    start: performance.now(),
    smoothed: null,
    dismiss,
  };
  return engineSetupToast;
}
function updateEngineProgressToast(data) {
  if (!engineSetupToast) return;
  const p = typeof data?.progress === 'number' ? Math.max(0, Math.min(1, data.progress)) : null;
  const pct = p !== null ? Math.round(p * 100) : null;
  if (p !== null) engineSetupToast.fillEl.style.width = `${pct}%`;
  const stage = data?.stage || 'Installing TETR.IO engine...';
  const pctPart = pct !== null ? `${pct}%${engineEtaText(p)}` : '';
  engineSetupToast.subEl.textContent = pctPart ? `${stage} (${pctPart})` : stage;
}
async function runEngineSetup({ title = 'Installing TETR.IO Engine', initialSub = 'Connecting to https://tetr.io...', replayPath = selectedReplayPath } = {}) {
  const toast = openEngineProgressToast(title, initialSub);
  try {
    await window.api.setupClient(replayPath);
    const st = await window.api.getClientStatus().catch(() => null);
    const verShort = shortEngineHv(st?.version);
    if (toast && engineSetupToast === toast) {
      toast.titleEl.textContent = 'TETR.IO Engine Ready';
      toast.subEl.textContent = verShort
        ? `Installation complete (100%) · Version ${verShort}`
        : 'Installation complete (100%)';
      toast.fillEl.style.width = '100%';
      toast.dismiss(4200);
      engineSetupToast = null;
    }
    await refreshEngineBackups();
    return st;
  } catch (err) {
    if (toast && engineSetupToast === toast) {
      toast.titleEl.textContent = 'Engine Setup Failed';
      toast.subEl.textContent = String(err?.message || err);
      toast.dismiss(6000);
      engineSetupToast = null;
    }
    throw err;
  }
}
async function runEngineUpdateCheck({ silent = false, autoUpdate = true } = {}) {
  if (!window.api?.checkEngineUpdate || engineUpdateRunning) return;
  engineUpdateRunning = true;
  if (checkEngineUpdateBtn) checkEngineUpdateBtn.disabled = true;
  if (!silent && engineUpdateStatus) engineUpdateStatus.textContent = 'Checking TETR.IO...';
  try {
    const res = await window.api.checkEngineUpdate();
    const latestShort = shortEngineHv(res?.latestVersion);
    const curShort = shortEngineHv(res?.currentVersion);
    if (!res?.ready && silent) {
      if (engineUpdateStatus) engineUpdateStatus.textContent = 'Setup needed';
      return;
    }
    if (res?.hasUpdate) {
      if (engineUpdateStatus) {
        engineUpdateStatus.textContent = res.ready
          ? `Update available (${curShort || '?'} → ${latestShort})`
          : `Setup needed (${latestShort})`;
      }
      if (autoUpdate && !busy && !queueRunning) {
        busy = true;
        updateButtons();
        openFolderBtn.classList.add('hidden');
        if (engineUpdateStatus) engineUpdateStatus.textContent = `Updating to ${latestShort}...`;
        try {
          await runEngineSetup({
            title: `Updating TETR.IO Engine (${latestShort})`,
            initialSub: 'Preparing update...',
            replayPath: selectedReplayPath,
          });
          await refreshClientStatus();
          statusText.textContent = `TETR.IO engine updated (${latestShort}).`;
          if (engineUpdateStatus) engineUpdateStatus.textContent = `Up to date (${latestShort})`;
        } catch (err) {
          statusText.textContent = `Engine update failed: ${err?.message || err}`;
          if (engineUpdateStatus) engineUpdateStatus.textContent = `Update failed: ${err?.message || err}`;
        } finally {
          busy = false;
          updateButtons();
        }
      }
    } else {
      if (engineUpdateStatus) engineUpdateStatus.textContent = `Up to date (${latestShort || curShort})`;
      if (!silent) {
        showCornerNotice('TETR.IO Engine Up to Date', `Latest build: ${latestShort || curShort}`);
      }
    }
  } catch (err) {
    if (!silent && engineUpdateStatus) {
      engineUpdateStatus.textContent = `Check failed: ${err?.message || err}`;
    }
  } finally {
    engineUpdateRunning = false;
    if (checkEngineUpdateBtn) checkEngineUpdateBtn.disabled = false;
  }
}
checkEngineUpdateBtn?.addEventListener('click', () => runEngineUpdateCheck({ silent: false, autoUpdate: Boolean(autoUpdateEngineCheck?.checked) }));

async function refreshEngineBackups() {
  if (!engineBackupSelect || !rollbackEngineBtn || !window.api?.listEngineBackups) return;
  try {
    const backups = await window.api.listEngineBackups();
    engineBackupSelect.innerHTML = '';
    if (!Array.isArray(backups) || backups.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No backup available';
      engineBackupSelect.appendChild(opt);
      engineBackupSelect.disabled = true;
      rollbackEngineBtn.disabled = true;
      return;
    }
    backups.forEach((b, idx) => {
      const opt = document.createElement('option');
      opt.value = b.name;
      const ver = shortEngineHv(b.version) || b.version || b.name;
      opt.textContent = idx === 0 ? `Backup: ${ver} (newest)` : `Backup: ${ver}`;
      engineBackupSelect.appendChild(opt);
    });
    engineBackupSelect.disabled = false;
    rollbackEngineBtn.disabled = busy || queueRunning;
  } catch {
    engineBackupSelect.disabled = true;
    rollbackEngineBtn.disabled = true;
  }
}

rollbackEngineBtn?.addEventListener('click', async () => {
  if (!window.api?.rollbackEngine || busy || queueRunning) return;
  const targetName = engineBackupSelect?.value || '';
  if (!targetName) return;
  busy = true;
  rollbackEngineBtn.disabled = true;
  updateButtons();
  try {
    const res = await window.api.rollbackEngine(targetName);
    const verShort = shortEngineHv(res?.version) || res?.version || '';
    await refreshClientStatus();
    await refreshEngineBackups();
    if (engineUpdateStatus) engineUpdateStatus.textContent = verShort ? `Rolled back (${verShort})` : 'Rolled back';
    statusText.textContent = verShort ? `Rolled back TETR.IO engine to ${verShort}.` : 'Rolled back TETR.IO engine.';
    showCornerNotice('TETR.IO Engine Rolled Back', verShort ? `Active version: ${verShort}` : 'Previous backup restored');
  } catch (err) {
    const msg = err?.message || String(err);
    statusText.textContent = `Rollback failed: ${msg}`;
    if (engineUpdateStatus) engineUpdateStatus.textContent = `Rollback failed: ${msg}`;
    showCornerNotice('Rollback Failed', msg, 6000);
  } finally {
    busy = false;
    updateButtons();
    await refreshEngineBackups();
  }
});

refreshEngineBackups();
function showCornerNotice(title, sub, durationMs = 4200) {
  if (!toastStack) return;
  const flipToastStack = (mutate) => {
    const prev = new Map();
    for (const item of toastStack.querySelectorAll('.update-toast.is-visible:not(.hidden)')) {
      prev.set(item, item.getBoundingClientRect().top);
    }
    mutate();
    for (const [item, oldTop] of prev) {
      if (!item.isConnected) continue;
      const dy = oldTop - item.getBoundingClientRect().top;
      if (Math.abs(dy) > 0.5) {
        item.animate(
          [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }],
          { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      }
    }
  };

  const el = document.createElement('div');
  el.className = 'update-toast';
  el.setAttribute('role', 'status');

  const textWrap = document.createElement('div');
  textWrap.className = 'update-toast-text';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const span = document.createElement('span');
  span.textContent = sub;
  textWrap.append(strong, span);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn';
  closeBtn.title = 'Dismiss';
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.textContent = '✕';

  el.append(textWrap, closeBtn);
  flipToastStack(() => {
    toastStack.appendChild(el);
  });
  void el.offsetWidth;
  el.classList.add('is-visible');

  let timer = null;
  const dismiss = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    el.classList.remove('is-visible');
  };
  closeBtn.addEventListener('click', dismiss);
  el.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'transform' && !el.classList.contains('is-visible')) {
      flipToastStack(() => el.remove());
    }
  });
  if (durationMs > 0) {
    timer = setTimeout(dismiss, durationMs);
  }
}

updateToastOpenBtn?.addEventListener('click', () => window.api?.openExternal?.(latestReleaseUrl));
updateToastCloseBtn?.addEventListener('click', () => hideUpdateToast());
setTimeout(() => {
  if (autoCheckUpdateCheck?.checked) runUpdateCheck({ silent: true });
  if (autoUpdateEngineCheck?.checked && !welcomeModal?.classList.contains('open')) {
    runEngineUpdateCheck({ silent: true, autoUpdate: true });
  }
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
  // Badge: "Engine Busy" while rendering / setting up, back to the engine state after
  if (clientBadge && engineState !== 'warn') {
    if (busy) {
      clientBadge.textContent = 'Engine Busy';
      clientBadge.className = 'badge badge-busy';
    } else if (clientBadge.textContent === 'Engine Busy') {
      clientBadge.textContent = engineState === 'ok' ? 'Engine Ready' : 'Setup Needed';
      clientBadge.className = `badge ${engineState === 'ok' ? 'badge-ok' : 'badge-warn'}`;
    }
  }
  const label = { busy: 'Rendering', ok: 'Engine Ready', error: 'Setup Needed', warn: 'Checking...' }[state];
  settingsBtn?.setAttribute('title', `Settings · ${label}`);
}
const cachePathInput = document.getElementById('cachePathInput');
const setupBtn = document.getElementById('setupBtn');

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
const nowPlayingCheck = document.getElementById('nowPlayingCheck');
const nowPlayingLabel = document.getElementById('nowPlayingLabel');
const scoreboardCheck = document.getElementById('scoreboardCheck');
const scoreboardLabel = document.getElementById('scoreboardLabel');
const winnerScreenCheck = document.getElementById('winnerScreenCheck');
const winnerScreenLabel = document.getElementById('winnerScreenLabel');
const finishGameCheck = document.getElementById('finishGameCheck');
const resultScreenCheck = document.getElementById('resultScreenCheck');
const headerCheck = document.getElementById('headerCheck');
const splitRoundsCheck = document.getElementById('splitRoundsCheck');
const splitRoundsLabel = document.getElementById('splitRoundsLabel');
const winByField = document.getElementById('winByField');
const matchNameInput = document.getElementById('matchNameInput');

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
const addQueueBtn = document.getElementById('addQueueBtn');
const queuePanel = document.getElementById('queuePanel');
const queueList = document.getElementById('queueList');
const clearQueueBtn = document.getElementById('clearQueueBtn');
const pauseQueueBtn = document.getElementById('pauseQueueBtn');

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
const proCheck = document.getElementById('proCheck');
const sirenCheck = document.getElementById('sirenCheck');
const grinchCheck = document.getElementById('grinchCheck');
const grinchLabel = document.getElementById('grinchLabel');
const oldAttackCheck = document.getElementById('oldAttackCheck');
const oldAttackLabel = document.getElementById('oldAttackLabel');
const OLD_ATTACK_UNLOCK_KEY = 'trdr.oldAttackUnlocked';
let oldAttackUnlocked = false;
let currentReplayIsSeason1 = false;
let bigB2bEggStep = 0;
let bigB2bWasOff = false;
try { oldAttackUnlocked = localStorage.getItem(OLD_ATTACK_UNLOCK_KEY) === '1'; } catch { oldAttackUnlocked = false; }
function syncOldAttackVisibility() {
  oldAttackLabel?.classList.toggle('hidden', !oldAttackUnlocked);
}
syncOldAttackVisibility();
const bigB2bCheck = document.getElementById('bigB2bCheck');
const customBgInput = document.getElementById('customBgInput');
const customBgmInput = document.getElementById('customBgmInput');
const customBgField = document.getElementById('customBgField');
const bgModeSelect = document.getElementById('bgModeSelect');
const bgNumberInput = document.getElementById('bgNumberInput');
const customBgRow = document.getElementById('customBgRow');
const tetrioBgRow = document.getElementById('tetrioBgRow');
const TETRIO_BG_COUNT = 35;
const TETRIO_SNOW_BG_COUNT = 16;
function isChristmasSeason(now = new Date()) {
  return now.getUTCMonth() === 11 && now.getUTCDate() >= 5 && now.getUTCDate() <= 31;
}
function syncGrinchVisibility() {
  grinchLabel?.classList.toggle('hidden', !isChristmasSeason());
}
syncGrinchVisibility();
function parseTetrioBgId(raw) {
  const s = String(raw || '').trim();
  if (s.startsWith('snow-')) {
    const num = Number(s.slice(5));
    if (Number.isFinite(num) && num >= 1 && num <= TETRIO_SNOW_BG_COUNT) return { id: `snow-${num}`, kind: 'snow', num };
    return null;
  }
  const num = Number(s);
  if (Number.isFinite(num) && num >= 1 && num <= TETRIO_BG_COUNT) return { id: String(num), kind: 'normal', num };
  return null;
}
const tetrioBgUrl = (raw) => {
  const p = parseTetrioBgId(raw);
  if (!p) return '';
  return p.kind === 'snow' ? `https://tetr.io/res/bg/snowbgs/${p.num}.jpg` : `https://tetr.io/res/bg/${p.num}.jpg`;
};
const tetrioBgLabel = (raw) => {
  const p = parseTetrioBgId(raw);
  if (!p) return 'TETR.IO Background';
  return p.kind === 'snow' ? `Snow Background ${p.num}` : `TETR.IO Background ${p.num}`;
};
// Background: default (random) / tetrio (bgNumber, picked in a popup) / custom (file or URL)
function syncBgUi() {
  const parsed = parseTetrioBgId(bgNumberInput.value);
  const valid = parsed && (parsed.kind !== 'snow' || isChristmasSeason()) ? parsed : null;
  if (parsed && !valid) bgNumberInput.value = '';
  const tOpt = bgModeSelect.querySelector('option[value="tetrio"]');
  if (tOpt) {
    tOpt.textContent = valid
      ? (valid.kind === 'snow' ? `TETR.IO Background (Snow ${valid.num})` : `TETR.IO Background (${valid.num})`)
      : 'TETR.IO Background';
  }
  customBgRow.classList.toggle('hidden', bgModeSelect.value !== 'custom');
  tetrioBgRow.classList.toggle('hidden', bgModeSelect.value !== 'tetrio');
}
function effectiveCustomBg() {
  if (bgModeSelect.value === 'tetrio') {
    const parsed = parseTetrioBgId(bgNumberInput.value);
    if (parsed && (parsed.kind !== 'snow' || isChristmasSeason())) return tetrioBgUrl(parsed.id);
    return '';
  }
  if (bgModeSelect.value === 'custom') return customBgInput.value.trim();
  return '';
}
const bgmGroup = document.getElementById('bgmGroup');
const bgmModeSelect = document.getElementById('bgmModeSelect');
const bgmTrackField = document.getElementById('bgmTrackField');
const bgmTrackSelect = document.getElementById('bgmTrackSelect');
const customBgmField = document.getElementById('customBgmField');
// TETR.IO's own in-game music (its CALM / BATTLE lists): [id, title]. TETR.IO plays them with their
// loop points, and downloads a song the first time it's used.
const BGM_TRACKS = {
  calm: [
    ["kaze-no-sanpomichi", "WIND TRAIL \u2014 CHIKA"],
    ["honemi-ni-shimiiru-karasukaze", "PIERCING WIND \u2014 KVK"],
    ["inorimichite", "INORIMICHITE \u2014 CHIKA"],
    ["muscat-to-shiroi-osara", "MUSCAT AND WHITE DISHES \u2014 TAKAHASHI TAKASHI"],
    ["natsuzora-to-syukudai", "SUMMER SKY AND HOMEWORK \u2014 TAKAHASHI TAKASHI"],
    ["akindo", "AKINDO \u2014 CHIKA"],
    ["yoru-no-niji", "RAINBOW OF THE NIGHT \u2014 AIBA MAKOTO"],
    ["akai-tsuchi-wo-funde", "STEP ON THE SCARLET SOIL \u2014 KAMOKING"],
    ["burari-tokyo", "HANGING OUT IN TOKYO \u2014 MEESAN"],
    ["prism", "PRISM \u2014 AIBA MAKOTO"],
    ["fuyu-no-jinkoueisei", "WINTER SATELLITE \u2014 SUDO MIKADUKI"],
    ["hatsuyuki", "FIRST SNOW \u2014 YOSHI"],
    ["kansen-gairo", "MAIN STREET \u2014 CHIKA"],
    ["21seiki-no-hitobito", "TWENTY-FIRST CENTURY PEOPLE \u2014 OMEGANE"],
    ["haru-wo-machinagara", "WAITING FOR SPRING TO COME \u2014 OMEGANE"],
    ["go-go-go-summer", "GO GO GO SUMMER \u2014 NOBUHAMU"],
    ["sasurai-no-hitoritabi", "LONELY JOURNEY \u2014 NAOKI HIRAI"],
    ["wakana", "YOUNG LEAVES \u2014 CHIKA"],
    ["zange-no-ma", "CONFESSION \u2014 OMEGANE"],
    ["subarashii-nichijou", "AMAZING EVERYDAY \u2014 TSUTOMU"],
    ["asphalt", "ASPHALT \u2014 CHIKA"],
    ["madobe-no-hidamari", "BY THE SUNLIT WINDOW \u2014 CHIKA"],
    ["minamoto", "ORIGIN \u2014 CHIKA"],
    ["sora-no-sakura", "CHERRY BLOSSOM SEASON \u2014 CHIKA"],
    ["suiu", "RAINDROPS \u2014 CHIKA"],
    ["freshherb-wreath-wo-genkan-ni", "ENTRANCE WREATH \u2014 CHIKA"]
  ],
  battle: [
    ["back-water", "BACKWATER \u2014 KAMOKING"],
    ["burning-heart", "BURNING HEART \u2014 KAMOKING"],
    ["hayate-no-sei", "STORM SPIRIT \u2014 KAMOKING"],
    ["ice-eyes", "ICE EYES \u2014 KAMOKING"],
    ["ima-koso", "THE TIME IS NOW \u2014 TOMOKI"],
    ["risky-area", "RISKY AREA \u2014 MIKIYA KOMABA"],
    ["chiheisen-wo-koete", "OVER THE HORIZON \u2014 KAMOKING"],
    ["moyase-toushi-yobisamase-tamashii", "BURNING SPIRIT, AWAKENING SOUL \u2014 KAMOKING"],
    ["naraku-heno-abyssmaze", "MAZE OF THE ABYSS \u2014 KAMOKING"],
    ["samurai-sword", "SAMURAI SWORD \u2014 KAMOKING"],
    ["super-machine-soul", "SUPER MACHINE SOUL \u2014 KAMOKING"],
    ["uchuu-5239", "UNIVERSE 5239 \u2014 KAMOKING"],
    ["ultra-super-heros", "ULTRA SUPER HEROES \u2014 KAMOKING"]
  ],
};
// Calm / Battle: show how many soundtracks each list has
for (const o of bgmModeSelect?.options || []) {
  const n = BGM_TRACKS[o.value]?.length;
  if (n) o.textContent = `${o.textContent} (${n} soundtracks)`;
}
function fillBgmTracks(mode, keepId) {
  const list = BGM_TRACKS[mode] || [];
  bgmTrackSelect.innerHTML = '';
  for (const [id, title] of list) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = title;
    bgmTrackSelect.appendChild(o);
  }
  if (keepId && list.some(([id]) => id === keepId)) bgmTrackSelect.value = keepId;
}
const ZENITH_FLOORS = [
  { floor: 1, name: 'Hall of Beginnings', alt: '0–50m' },
  { floor: 2, name: 'The Hotel', alt: '50–150m' },
  { floor: 3, name: 'The Casino', alt: '150–300m' },
  { floor: 4, name: 'The Arena', alt: '300–450m' },
  { floor: 5, name: 'The Museum', alt: '450–650m' },
  { floor: 6, name: 'Abandoned Offices', alt: '650–850m' },
  { floor: 7, name: 'The Laboratory', alt: '850–1100m' },
  { floor: 8, name: 'The Core', alt: '1100–1350m' },
  { floor: 9, name: 'Corruption', alt: '1350–1650m' },
  { floor: 10, name: 'Platform of the Gods', alt: '1650m+' },
];
const qpFloorBgmSection = document.getElementById('qpFloorBgmSection');
const qpFloorBgmListEl = document.getElementById('qpFloorBgmList');
const clearQpFloorBgmBtn = document.getElementById('clearQpFloorBgmBtn');
let qpBgmFloors = {}; // { "1".."10": { source, title, artist } }
var isQpBgmActive = false;
var bgmModeBeforeQp = null;

function applyQpBgmMode(isQp) {
  if (isQp && !isQpBgmActive) {
    isQpBgmActive = true;
    bgmModeBeforeQp = bgmModeSelect.value;
    if (bgmModeSelect.value !== 'custom') bgmModeSelect.value = 'default';
  } else if (!isQp && isQpBgmActive) {
    isQpBgmActive = false;
    if (bgmModeBeforeQp && bgmModeSelect.value === 'default') {
      bgmModeSelect.value = bgmModeBeforeQp;
    }
    bgmModeBeforeQp = null;
  }
  syncBgmUi();
}

function syncBgmUi() {
  for (const o of bgmModeSelect?.options || []) {
    if (o.value === 'default') {
      o.textContent = isQpBgmActive ? 'Default (Tower Music)' : 'Default';
    } else if (o.value === 'calm' || o.value === 'battle' || o.value === 'blitz') {
      o.hidden = isQpBgmActive;
      o.disabled = isQpBgmActive;
    }
  }
  if (isQpBgmActive && bgmModeSelect.value !== 'custom') bgmModeSelect.value = 'default';
  const mode = bgmModeSelect.value;
  bgmTrackField.classList.toggle('hidden', isQpBgmActive || (mode !== 'calm' && mode !== 'battle'));
  customBgmField.classList.toggle('hidden', mode !== 'custom');
  qpFloorBgmSection?.classList.toggle('hidden', !(isQpBgmActive && mode === 'custom'));
}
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

// Customize toggles locked by the loaded replay (Pro Mode, Big B2B Counter) show the value they have while
// locked (off). The user's own choice is kept in data-pref and comes back when the toggle unlocks.
function setCheckLock(el, locked, lockedValue = false) {
  if (!el) return;
  if (locked) {
    if (el.dataset.pref === undefined) el.dataset.pref = el.checked ? '1' : '0';
    el.checked = lockedValue;
    el.disabled = true;
  } else {
    if (el.dataset.pref !== undefined) el.checked = el.dataset.pref === '1';
    delete el.dataset.pref;
    el.disabled = false;
  }
}
const checkPref = (el) => (el.disabled && el.dataset.pref !== undefined ? el.dataset.pref === '1' : el.checked);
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
  ['bgMode', bgModeSelect],
  ['bgNumber', bgNumberInput],
  ['customBgm', customBgmInput],
  ['bgmMode', bgmModeSelect],
  ['bgmTrack', bgmTrackSelect],
];
const engineCheckControls = [
  ['colorShadow', colorShadowCheck],
  ['pro', proCheck],
  ['fire', fireCheck],
  ['spin', spinCheck],
  ['siren', sirenCheck],
  ['grinch', grinchCheck],
  ['oldattack', oldAttackCheck],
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

const customBgmPlaylistEl = document.getElementById('customBgmPlaylist');
const customBgmTotalEl = document.getElementById('customBgmTotal');
const addCustomBgmUrlBtn = document.getElementById('addCustomBgmUrlBtn');
let customBgmList = [];

function parseArtistAndTitle(raw, fallbackAuthor = '') {
  let s = String(raw || '').trim();
  if (!s) return { title: '', artist: '' };
  // Strip leading/trailing 【...】 tags and common MV/audio suffixes
  s = s.replace(/^(?:\s*【[^】]*】\s*)+/, '').replace(/(?:\s*【[^】]*】\s*)+$/, '').trim();
  s = s.replace(/\s*[\[(](?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?(?:\s*video)?|mv)|hd|hq|4k|audio\s*only)[\])]\s*$/i, '').trim();
  const sep = s.match(/^(.+?)\s+(?:-|–|—)\s+(.+)$/);
  if (sep) {
    const left = sep[1].trim();
    const right = sep[2].trim();
    if (/\b(?:ft\.?|feat\.?|featuring|cv\.?)\b/i.test(right) && !/\b(?:ft\.?|feat\.?|featuring|cv\.?)\b/i.test(left)) {
      return { title: left, artist: right };
    }
    return { artist: left, title: right };
  }
  const jpQuote = s.match(/^(.+?)\s*「([^」]+)」(?:\s*.*)?$/);
  if (jpQuote) {
    return { artist: jpQuote[1].trim(), title: jpQuote[2].trim() };
  }
  const slash = s.match(/^(.+?)\s+\/\s+(.+)$/);
  if (slash) {
    return { title: slash[1].trim(), artist: slash[2].trim() };
  }
  const topicAuthor = String(fallbackAuthor || '').match(/^(.+?)\s*-\s*Topic$/i);
  if (topicAuthor) {
    return { artist: topicAuthor[1].trim(), title: s };
  }
  return { artist: '', title: s };
}

function parseTrackMeta(src) {
  const s = String(src || '').trim();
  if (!s) return { title: '', artist: '' };
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const m = u.pathname.match(/\/([^/]+)\.(?:mp3|ogg|wav|flac|m4a|aac|opus)$/i);
      if (m) return parseArtistAndTitle(decodeURIComponent(m[1]));
    } catch {}
    return { title: '', artist: '' };
  }
  const base = (s.split(/[\\/]/).pop() || s).replace(/\.[^.]+$/, '');
  return parseArtistAndTitle(base);
}

function formatPlaylistDisplayName(item) {
  const t = String(item?.title || '').trim();
  const a = String(item?.artist || '').trim();
  if (t) return a ? `${a} - ${t}` : t;
  const s = String(item?.source || '');
  return /^https?:\/\//i.test(s) ? s : (s.split(/[\\/]/).pop() || s);
}

async function resolvePlaylistItemTitle(item) {
  const s = String(item?.source || '').trim();
  if (!s || item.title || !/^https?:\/\//i.test(s)) return;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (!['youtube.com', 'youtu.be', 'music.youtube.com', 'm.youtube.com'].includes(host)) return;
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(s)}&format=json`);
    if (!res.ok) return;
    const data = await res.json();
    const rawTitle = String(data?.title || '').trim();
    if (rawTitle && !item.title) {
      const parsed = parseArtistAndTitle(rawTitle, data?.author_name || '');
      item.title = parsed.title;
      if (!item.artist && parsed.artist) item.artist = parsed.artist;
      renderCustomBgmPlaylist();
      saveEngineConfig();
    }
  } catch {}
}

function updateCustomBgmTotal() {
  if (!customBgmTotalEl) return;
  if (customBgmList.length === 0) {
    customBgmTotalEl.classList.add('hidden');
    customBgmTotalEl.textContent = '';
    return;
  }
  let totalSec = 0;
  let known = 0;
  let pending = 0;
  for (const item of customBgmList) {
    if (typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0) {
      totalSec += item.duration;
      known++;
    } else if (item._durationLoading) {
      pending++;
    }
  }
  customBgmTotalEl.classList.remove('hidden');
  if (known === 0 && pending > 0) {
    customBgmTotalEl.textContent = 'Total duration: calculating…';
  } else if (known === 0) {
    customBgmTotalEl.textContent = 'Total duration: —';
  } else {
    const rounded = Math.round(totalSec);
    customBgmTotalEl.textContent = pending > 0
      ? `Total duration: ${rounded}s (calculating remaining…)`
      : `Total duration: ${rounded}s`;
  }
}

async function resolvePlaylistItemDuration(item) {
  if (!item || !window.api?.getAudioDuration) return;
  if (typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0) return;
  if (item._durationAttempted) return;
  item._durationAttempted = true;
  item._durationLoading = true;
  updateCustomBgmTotal();
  try {
    const res = await window.api.getAudioDuration(item.source);
    const dur = Number(res?.duration);
    if (Number.isFinite(dur) && dur > 0) {
      item.duration = dur;
      saveEngineConfig();
    }
  } catch {}
  item._durationLoading = false;
  updateCustomBgmTotal();
}

function renderCustomBgmPlaylist() {
  if (!customBgmPlaylistEl) return;
  customBgmPlaylistEl.classList.toggle('hidden', customBgmList.length === 0);
  updateCustomBgmTotal();
  customBgmPlaylistEl.innerHTML = '';
  const showMeta = nowPlayingCheck ? nowPlayingCheck.checked : true;
  customBgmList.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'bgm-track-item';

    const head = document.createElement('div');
    head.className = 'bgm-track-head';
    const num = document.createElement('span');
    num.className = 'bgm-track-num';
    num.textContent = `${idx + 1}.`;
    const src = document.createElement('span');
    src.className = 'bgm-track-src';
    src.textContent = formatPlaylistDisplayName(item);
    src.title = item.source;

    const actions = document.createElement('div');
    actions.className = 'bgm-track-actions';
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'btn btn-secondary btn-sm';
    upBtn.textContent = '↑';
    upBtn.title = 'Move up';
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => {
      if (idx === 0) return;
      [customBgmList[idx - 1], customBgmList[idx]] = [customBgmList[idx], customBgmList[idx - 1]];
      renderCustomBgmPlaylist();
    for (const entry of customBgmList) {
      resolvePlaylistItemTitle(entry);
      resolvePlaylistItemDuration(entry);
    }
      saveEngineConfig();
      scheduleClip();
    });
    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'btn btn-secondary btn-sm';
    downBtn.textContent = '↓';
    downBtn.title = 'Move down';
    downBtn.disabled = idx === customBgmList.length - 1;
    downBtn.addEventListener('click', () => {
      if (idx >= customBgmList.length - 1) return;
      [customBgmList[idx], customBgmList[idx + 1]] = [customBgmList[idx + 1], customBgmList[idx]];
      renderCustomBgmPlaylist();
    for (const entry of customBgmList) {
      resolvePlaylistItemTitle(entry);
      resolvePlaylistItemDuration(entry);
    }
      saveEngineConfig();
      scheduleClip();
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-secondary btn-sm';
    delBtn.textContent = '✕';
    delBtn.title = 'Remove';
    delBtn.addEventListener('click', () => {
      customBgmList.splice(idx, 1);
      renderCustomBgmPlaylist();
    for (const entry of customBgmList) {
      resolvePlaylistItemTitle(entry);
      resolvePlaylistItemDuration(entry);
    }
      saveEngineConfig();
      scheduleClip();
    });
    actions.append(upBtn, downBtn, delBtn);
    head.append(num, src, actions);
    row.appendChild(head);

    if (showMeta) {
      const meta = document.createElement('div');
      meta.className = 'bgm-track-meta';
      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.placeholder = 'Title (optional)';
      titleInput.value = item.title || '';
      titleInput.addEventListener('input', () => {
        item.title = titleInput.value;
        src.textContent = formatPlaylistDisplayName(item);
        saveEngineConfig();
      });
      titleInput.addEventListener('change', () => scheduleClip());

      const artistInput = document.createElement('input');
      artistInput.type = 'text';
      artistInput.placeholder = 'Artist (optional)';
      artistInput.value = item.artist || '';
      artistInput.addEventListener('input', () => {
        item.artist = artistInput.value;
        src.textContent = formatPlaylistDisplayName(item);
        saveEngineConfig();
      });
      artistInput.addEventListener('change', () => scheduleClip());

      meta.append(titleInput, artistInput);
      row.appendChild(meta);
    }

    customBgmPlaylistEl.appendChild(row);
  });
}

function addCustomBgmSources(sources) {
  const list = (Array.isArray(sources) ? sources : [sources])
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  if (!list.length) return;
  for (const s of list) {
    const meta = parseTrackMeta(s);
    const entry = { source: s, title: meta.title, artist: meta.artist };
    customBgmList.push(entry);
    resolvePlaylistItemTitle(entry);
    resolvePlaylistItemDuration(entry);
  }
  renderCustomBgmPlaylist();
  saveEngineConfig();
  scheduleClip();
}

async function resolveQpFloorItemTitle(floorKey, item) {
  const s = String(item?.source || '').trim();
  if (!s || item.title || !/^https?:\/\//i.test(s)) return;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (!['youtube.com', 'youtu.be', 'music.youtube.com', 'm.youtube.com'].includes(host)) return;
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(s)}&format=json`);
    if (!res.ok) return;
    const data = await res.json();
    const rawTitle = String(data?.title || '').trim();
    if (rawTitle && qpBgmFloors[floorKey] === item && !item.title) {
      const parsed = parseArtistAndTitle(rawTitle, data?.author_name || '');
      item.title = parsed.title;
      if (!item.artist && parsed.artist) item.artist = parsed.artist;
      renderQpFloorBgmList();
      saveEngineConfig();
    }
  } catch {}
}

function setQpFloorBgm(floor, source) {
  const key = String(floor);
  const s = String(source || '').trim();
  if (!s) {
    delete qpBgmFloors[key];
  } else {
    const prev = qpBgmFloors[key];
    const meta = parseTrackMeta(s);
    const entry = {
      source: s,
      title: prev && prev.source === s ? prev.title : meta.title,
      artist: prev && prev.source === s ? prev.artist : meta.artist,
    };
    qpBgmFloors[key] = entry;
    resolveQpFloorItemTitle(key, entry);
  }
  renderQpFloorBgmList();
  saveEngineConfig();
  scheduleClip();
}

function renderQpFloorBgmList() {
  if (!qpFloorBgmListEl) return;
  qpFloorBgmListEl.innerHTML = '';
  const showMeta = nowPlayingCheck ? nowPlayingCheck.checked : true;
  for (const f of ZENITH_FLOORS) {
    const key = String(f.floor);
    const item = qpBgmFloors[key] || null;
    const row = document.createElement('div');
    row.className = 'qp-floor-bgm-row';

    const head = document.createElement('div');
    head.className = 'qp-floor-bgm-row-head';
    const badge = document.createElement('span');
    badge.className = 'qp-floor-badge';
    badge.textContent = `F${f.floor}`;
    const nameEl = document.createElement('span');
    nameEl.className = 'qp-floor-name';
    nameEl.textContent = f.name;
    const altEl = document.createElement('span');
    altEl.className = 'qp-floor-alt';
    altEl.textContent = f.alt;
    head.append(badge, nameEl, altEl);
    row.appendChild(head);

    const inputRow = document.createElement('div');
    inputRow.className = 'input-row';
    const srcInput = document.createElement('input');
    srcInput.type = 'text';
    srcInput.placeholder = 'Fallback to playlist (or paste path / URL)';
    srcInput.value = item?.source || '';
    srcInput.title = item?.source || '';
    srcInput.addEventListener('change', () => setQpFloorBgm(f.floor, srcInput.value));
    srcInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        setQpFloorBgm(f.floor, srcInput.value);
      }
    });

    const browseBtn = document.createElement('button');
    browseBtn.type = 'button';
    browseBtn.className = 'btn btn-secondary btn-sm';
    browseBtn.textContent = 'Browse';
    browseBtn.addEventListener('click', async () => {
      const picked = await window.api.pickMedia('bgm');
      if (!picked) return;
      const src = Array.isArray(picked) ? picked[0] : picked;
      if (src) setQpFloorBgm(f.floor, src);
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn btn-secondary btn-sm';
    clearBtn.textContent = '✕';
    clearBtn.title = `Clear F${f.floor} track`;
    clearBtn.disabled = !item?.source;
    clearBtn.addEventListener('click', () => setQpFloorBgm(f.floor, ''));

    inputRow.append(srcInput, browseBtn, clearBtn);
    row.appendChild(inputRow);

    if (showMeta && item?.source) {
      const meta = document.createElement('div');
      meta.className = 'bgm-track-meta';
      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.placeholder = 'Title (optional)';
      titleInput.value = item.title || '';
      titleInput.addEventListener('input', () => {
        item.title = titleInput.value;
        saveEngineConfig();
      });
      titleInput.addEventListener('change', () => scheduleClip());

      const artistInput = document.createElement('input');
      artistInput.type = 'text';
      artistInput.placeholder = 'Artist (optional)';
      artistInput.value = item.artist || '';
      artistInput.addEventListener('input', () => {
        item.artist = artistInput.value;
        saveEngineConfig();
      });
      artistInput.addEventListener('change', () => scheduleClip());

      meta.append(titleInput, artistInput);
      row.appendChild(meta);
    }

    qpFloorBgmListEl.appendChild(row);
  }
}

clearQpFloorBgmBtn?.addEventListener('click', () => {
  qpBgmFloors = {};
  renderQpFloorBgmList();
  saveEngineConfig();
  scheduleClip();
});

function saveEngineConfig() {
  try {
    const data = {};
    for (const [key, el] of engineValueControls) data[key] = el.value;
    // don't let the Quick Play value replace the user's saved Background Opacity / BGM mode
    if (qpBgActive && bgOpacityBeforeQp !== null) data.bgOpacity = bgOpacityBeforeQp;
    if (isQpBgmActive && bgmModeBeforeQp && data.bgmMode === 'default') data.bgmMode = bgmModeBeforeQp;
    for (const [key, el] of engineCheckControls) data[key] = checkPref(el);
    data.customBgmList = customBgmList;
    data.qpBgmFloors = qpBgmFloors;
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
        } else if (key === 'bgmMode') {
          el.value = ['default', 'calm', 'battle', 'blitz', 'custom'].includes(data[key]) ? data[key] : 'default';
        } else if (key === 'bgMode') {
          el.value = ['default', 'tetrio', 'custom'].includes(data[key]) ? data[key] : 'default';
        } else if (key === 'bgNumber') {
          const n = Math.round(Number(data[key]));
          el.value = n >= 1 && n <= TETRIO_BG_COUNT ? String(n) : '';
        } else if (key === 'bgmTrack') {
          fillBgmTracks(bgmModeSelect.value, String(data[key]));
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
      if (typeof data[key] !== 'boolean') continue;
      if (el.disabled && el.dataset.pref !== undefined) el.dataset.pref = data[key] ? '1' : '0';
      else el.checked = data[key];
    }
    // settings from before Background Music: a chosen file means Custom
    if (data.bgmMode === undefined && String(data.customBgm || '').trim()) bgmModeSelect.value = 'custom';
    // settings from before the Background choice: a chosen image means Custom
    if (data.bgMode === undefined) bgModeSelect.value = String(data.customBg || '').trim() ? 'custom' : 'default';
    if (bgModeSelect.value === 'tetrio' && !bgNumberInput.value) bgModeSelect.value = 'default';
    syncBgUi();
    if (Array.isArray(data.customBgmList)) {
      customBgmList = data.customBgmList
        .filter((t) => t && typeof t.source === 'string' && t.source.trim())
        .map((t) => ({ source: t.source.trim(), title: String(t.title || ''), artist: String(t.artist || '') }));
    } else if (String(data.customBgm || '').trim()) {
      const s = String(data.customBgm).trim();
      const meta = parseTrackMeta(s);
      customBgmList = [{ source: s, title: meta.title, artist: meta.artist }];
    }
    renderCustomBgmPlaylist();
    for (const entry of customBgmList) {
      resolvePlaylistItemTitle(entry);
      resolvePlaylistItemDuration(entry);
    }
    qpBgmFloors = {};
    if (data.qpBgmFloors && typeof data.qpBgmFloors === 'object') {
      for (let f = 1; f <= 10; f++) {
        const key = String(f);
        const t = data.qpBgmFloors[key];
        if (t && typeof t.source === 'string' && t.source.trim()) {
          qpBgmFloors[key] = {
            source: t.source.trim(),
            title: String(t.title || ''),
            artist: String(t.artist || ''),
          };
        }
      }
    }
    renderQpFloorBgmList();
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
// no replay loaded yet: both start locked (off)
setCheckLock(proCheck, true);
setCheckLock(bigB2bCheck, true);

// Customize presets: named snapshots of every Customize setting (the same data as the saved engineConfig).
// Stored in localStorage 'enginePresets' as [{ name, data, savedAt }].
const PRESET_STORAGE_KEY = 'enginePresets';
const presetModal = document.getElementById('presetModal');
const presetList = document.getElementById('presetList');
const presetNameInput = document.getElementById('presetNameInput');
let presetRenaming = -1;
let presetConfirmDelete = -1;
let presetMenuOpen = -1;
let presetLastLoaded = null;
function readPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(PRESET_STORAGE_KEY) || '[]');
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === 'string' && typeof p.data === 'string') : [];
  } catch {
    return [];
  }
}
function writePresets(list) {
  try { localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(list)); } catch {}
  renderPresetList();
}
function currentEngineSnapshot() {
  saveEngineConfig();
  return localStorage.getItem(ENGINE_STORAGE_KEY) || '{}';
}
function presetTime(t) {
  try { return new Date(t).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; }
}
function uniquePresetName(name, list, skip = -1) {
  const base = name.trim().slice(0, 40) || 'Preset';
  const taken = new Set(list.filter((_, i) => i !== skip).map((p) => p.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`.toLowerCase())) return `${base} (${n})`;
}
function saveCurrentAsPreset() {
  const list = readPresets();
  const name = uniquePresetName(presetNameInput?.value || `Preset ${list.length + 1}`, list);
  list.unshift({ name, data: currentEngineSnapshot(), savedAt: Date.now() });
  presetLastLoaded = name;
  if (presetNameInput) presetNameInput.value = '';
  writePresets(list);
}
function loadPreset(p) {
  try {
    JSON.parse(p.data);
    localStorage.setItem(ENGINE_STORAGE_KEY, p.data);
    loadEngineConfig();
    syncBgmUi();
    saveEngineConfig();
    scheduleClip();
    presetLastLoaded = p.name;
    closePresetModal();
  } catch (err) {
    showErrorToast(`Couldn't load preset "${p.name}": ${err.message}`);
  }
}
function presetButton(text, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn btn-sm ${cls}`;
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}
function renderPresetList() {
  if (!presetList) return;
  const list = readPresets();
  presetList.innerHTML = '';
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'preset-empty';
    empty.textContent = 'No presets yet. Type a name above and press Save Current.';
    presetList.appendChild(empty);
    return;
  }
  list.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'preset-row' + (p.name === presetLastLoaded ? ' active' : '');
    if (i === presetRenaming) {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 40;
      input.value = p.name;
      input.autocomplete = 'off';
      const commit = () => {
        const all = readPresets();
        const name = uniquePresetName(input.value || p.name, all, i);
        if (presetLastLoaded === all[i].name) presetLastLoaded = name;
        all[i].name = name;
        presetRenaming = -1;
        writePresets(all);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { e.stopPropagation(); presetRenaming = -1; renderPresetList(); }
      });
      row.append(input, presetButton('Save', 'btn-primary', commit), presetButton('Cancel', 'btn-secondary', () => {
        presetRenaming = -1;
        renderPresetList();
      }));
      presetList.appendChild(row);
      setTimeout(() => { input.focus(); input.select(); }, 0);
      return;
    }
    const name = document.createElement('div');
    name.className = 'preset-name';
    name.title = p.name;
    const title = document.createElement('strong');
    title.textContent = p.name;
    const when = document.createElement('small');
    when.textContent = `Saved ${presetTime(p.savedAt)}`;
    name.append(title, when);
    row.append(
      name,
      presetButton('Apply', 'btn-primary', () => loadPreset(p)),
      presetButton('Overwrite', 'btn-secondary', () => {
        const all = readPresets();
        all[i] = { ...all[i], data: currentEngineSnapshot(), savedAt: Date.now() };
        presetLastLoaded = all[i].name;
        writePresets(all);
      }),
    );
    // ⋮ menu: Rename / Delete
    const more = document.createElement('div');
    more.className = 'preset-more';
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'preset-more-btn';
    moreBtn.title = 'More';
    moreBtn.setAttribute('aria-label', 'More options');
    moreBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      presetMenuOpen = presetMenuOpen === i ? -1 : i;
      presetConfirmDelete = -1;
      renderPresetList();
    });
    more.appendChild(moreBtn);
    if (presetMenuOpen === i) {
      const menu = document.createElement('div');
      menu.className = 'preset-menu';
      menu.addEventListener('click', (e) => e.stopPropagation());
      const item = (text, cls, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `preset-menu-item ${cls}`;
        b.textContent = text;
        b.addEventListener('click', fn);
        menu.appendChild(b);
      };
      item('Rename', '', () => {
        presetRenaming = i;
        presetMenuOpen = -1;
        renderPresetList();
      });
      item(i === presetConfirmDelete ? 'Confirm Delete' : 'Delete', 'danger', () => {
        if (presetConfirmDelete !== i) {
          presetConfirmDelete = i;
          renderPresetList();
          return;
        }
        const all = readPresets();
        if (presetLastLoaded === all[i]?.name) presetLastLoaded = null;
        all.splice(i, 1);
        presetConfirmDelete = -1;
        presetMenuOpen = -1;
        writePresets(all);
      });
      more.appendChild(menu);
      // fixed position: the popup's scroll area would clip a menu that hangs below the last row
      requestAnimationFrame(() => {
        const r = moreBtn.getBoundingClientRect();
        const h = menu.offsetHeight;
        const below = r.bottom + 4 + h <= window.innerHeight - 8;
        menu.style.top = `${below ? r.bottom + 4 : r.top - 4 - h}px`;
        menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
      });
    }
    row.appendChild(more);
    presetList.appendChild(row);
  });
}
function openPresetModal({ focusName = false } = {}) {
  if (!presetModal) return;
  presetRenaming = -1;
  presetConfirmDelete = -1;
  presetMenuOpen = -1;
  renderPresetList();
  presetModal.classList.add('open');
  presetModal.setAttribute('aria-hidden', 'false');
  if (focusName) setTimeout(() => presetNameInput?.focus(), 0);
}
function closePresetModal() {
  presetModal?.classList.remove('open');
  presetModal?.setAttribute('aria-hidden', 'true');
}
document.getElementById('managePresetsBtn')?.addEventListener('click', () => openPresetModal());
document.getElementById('savePresetBtn')?.addEventListener('click', () => openPresetModal({ focusName: true }));
document.getElementById('presetCloseBtn')?.addEventListener('click', closePresetModal);
document.getElementById('presetCreateBtn')?.addEventListener('click', saveCurrentAsPreset);
presetNameInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') saveCurrentAsPreset();
});
presetModal?.addEventListener('mousedown', (e) => {
  if (e.target === presetModal) closePresetModal();
});
// a click anywhere else closes an open ⋮ menu
presetList?.addEventListener('scroll', () => {
  if (presetMenuOpen !== -1) {
    presetMenuOpen = -1;
    renderPresetList();
  }
});
presetModal?.addEventListener('click', () => {
  if (presetMenuOpen !== -1) {
    presetMenuOpen = -1;
    presetConfirmDelete = -1;
    renderPresetList();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !presetModal?.classList.contains('open')) return;
  if (presetMenuOpen !== -1) {
    presetMenuOpen = -1;
    presetConfirmDelete = -1;
    renderPresetList();
  } else {
    closePresetModal();
  }
});

if (!bgmTrackSelect.options.length) fillBgmTracks(bgmModeSelect.value);
syncBgmUi();
bgmModeSelect.addEventListener('change', () => {
  fillBgmTracks(bgmModeSelect.value);
  syncBgmUi();
  saveEngineConfig();
  scheduleClip();
});
bgmTrackSelect.addEventListener('change', () => {
  saveEngineConfig();
  scheduleClip();
});
// I'm Feeling Lucky: a random song from the current list (Calm or Battle), never the one already picked
document.getElementById('bgmLuckyBtn')?.addEventListener('click', () => {
  const ids = [...bgmTrackSelect.options].map((o) => o.value).filter((v) => v !== bgmTrackSelect.value);
  if (!ids.length) return;
  bgmTrackSelect.value = ids[Math.floor(Math.random() * ids.length)];
  saveEngineConfig();
  scheduleClip();
});

// Render tab & toggles that apply to every replay: remembered between app launches.
// Saved only on the user's own changes; per-replay locks (Quick Play, singleplayer) don't overwrite them.
const RENDER_STORAGE_KEY = 'renderConfig';
const renderValueControls = [
  ['resolution', resSelect],
  ['fps', fpsSelect],
  ['encoder', encoderSelect],
];
const renderCheckControls = [
  ['countdown', countdownCheck],
  ['roundScreen', roundScoreCheck],
  ['profile', profileCheck],
  ['nowPlaying', nowPlayingCheck],
  ['winnerScreen', winnerScreenCheck],
  ['finishGame', finishGameCheck],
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
  proCheck.checked = false;
  if (proCheck.disabled) proCheck.dataset.pref = '0';
  fireCheck.checked = true;
  spinCheck.checked = true;
  sirenCheck.checked = true;
  grinchCheck.checked = false;
  if (oldAttackCheck) oldAttackCheck.checked = false;
  bigB2bCheck.checked = false;
  if (bigB2bCheck.disabled) bigB2bCheck.dataset.pref = '0';
  customBgInput.value = '';
  bgModeSelect.value = 'default';
  bgNumberInput.value = '';
  syncBgUi();
  customBgmInput.value = '';
  bgmModeSelect.value = 'default';
  fillBgmTracks('default');
  syncBgmUi();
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

// Specific rounds picked (not all): Round Score Screen and Winner Screen are greyed out; picking all rounds
// again brings back the user's own settings. Countdown keeps its state. Result Screen still works (after the
// last picked round).
let roundsPartialLock = false;
const PARTIAL_ROUNDS_TIP = 'Not available when specific rounds are picked. Pick all rounds to use it.';
function applyPartialRoundsLock() {
  const boxes = [...roundsChecklist.querySelectorAll('input[type="checkbox"]')];
  const partial = boxes.length > 0 && boxes.some((b) => !b.checked);
  if (partial && !roundsPartialLock) {
    roundsPartialLock = true;
    if (roundScoreCheck && !roundScoreCheck.disabled) {
      roundScoreCheck.checked = false;
      roundScoreCheck.disabled = true;
      roundScoreLabel.title = PARTIAL_ROUNDS_TIP;
      // Round Score Screen locked Countdown on: unlock it but keep its current state
      countdownBeforeRoundScore = null;
      if (!countdownLockedByMode) {
        countdownCheck.disabled = false;
        countdownLabel.title = '';
      }
    }
    if (winnerScreenCheck && !winnerScreenCheck.disabled) {
      winnerScreenCheck.checked = false;
      winnerScreenCheck.disabled = true;
      if (winnerScreenLabel) winnerScreenLabel.title = PARTIAL_ROUNDS_TIP;
    }
  } else if (!partial && roundsPartialLock) {
    roundsPartialLock = false;
    if (roundScoreCheck && roundScoreLabel.title === PARTIAL_ROUNDS_TIP) {
      roundScoreCheck.disabled = false;
      roundScoreCheck.checked = renderPref('roundScreen', roundScoreCheck.defaultChecked);
      roundScoreLabel.title = "TETR.IO's big score screen between rounds";
      syncRoundScoreCountdown();
    }
    if (winnerScreenCheck && winnerScreenLabel?.title === PARTIAL_ROUNDS_TIP) {
      winnerScreenCheck.disabled = false;
      winnerScreenCheck.checked = renderPref('winnerScreen', true);
      winnerScreenLabel.title = '';
    }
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
    applyPartialRoundsLock();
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
      applyPartialRoundsLock();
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
  applyPartialRoundsLock();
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
  applyPartialRoundsLock();
  updateButtons();
});

roundsNoneBtn.addEventListener('click', () => {
  roundsChecklist.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = false;
  });
  updateRoundsSummary();
  applyPartialRoundsLock();
  updateButtons();
});

function updateButtons() {
  const anyRoundSelected =
    isSingleplayerReplay ||
    totalReplayRounds === 0 ||
    roundsChecklist.querySelectorAll('input[type="checkbox"]:checked').length > 0;
  const singleReady = !busy && Boolean(selectedReplayPath) && Boolean(outputInput.value.trim()) && anyRoundSelected;
  if (addQueueBtn) addQueueBtn.disabled = !singleReady;
  // one Render button: it renders the queue while the queue has waiting items, otherwise this replay
  const waiting = Array.isArray(renderQueue) ? renderQueue.filter((q) => q.status === 'waiting').length : 0;
  if (queueRunning) {
    renderBtn.textContent = 'Rendering Queue…';
    renderBtn.disabled = true;
  } else if (waiting > 0) {
    renderBtn.textContent = `Render Queue (${waiting})`;
    renderBtn.disabled = busy;
  } else {
    renderBtn.textContent = 'Render MP4';
    renderBtn.disabled = !singleReady;
  }
  if (typeof renderQueueUi === 'function') renderQueueUi();
  setupBtn.disabled = busy;
  if (fetchReplayBtn) fetchReplayBtn.disabled = busy || !replayIdInput?.value.trim();
  stopBtn.classList.toggle('hidden', !busy);
  // stopping a queue also stops the items after this one
  stopBtn.textContent = queueRunning ? 'Stop Queue' : 'Stop Render';
  if (pauseQueueBtn) {
    pauseQueueBtn.classList.toggle('hidden', !queueRunning);
    pauseQueueBtn.textContent = queuePauseRequested ? 'Pausing after this one…' : 'Pause Queue';
    pauseQueueBtn.classList.toggle('is-armed', Boolean(queuePauseRequested));
    // only one of the two at a time: stopping greys out Pause, a pending pause greys out Stop
    // (click Pause again to take it back and get Stop back)
    pauseQueueBtn.disabled = Boolean(queueStopRequested);
  }
  stopBtn.disabled = !busy || Boolean(queueRunning && queuePauseRequested);
  updateClipUi();
  updateStatusDot();
}

async function refreshClientStatus() {
  const status = await window.api.getClientStatus();
  cachePathInput.value = status.cacheDir || '';
  // Setup when there's no client yet (first run, or skipped on the welcome screen), Update once one is there
  setupBtn.textContent = status.ready ? 'Update' : 'Setup';
  if (status.ready) {
    clientBadge.textContent = 'Engine Ready';
    clientBadge.className = 'badge badge-ok';
    engineState = 'ok';
    if (engineUpdateStatus && status.version && !engineUpdateRunning) {
      engineUpdateStatus.textContent = `Current version: ${shortEngineHv(status.version)}`;
    }
  } else {
    clientBadge.textContent = 'Setup Needed';
    clientBadge.className = 'badge badge-warn';
    engineState = 'error';
    if (engineUpdateStatus && !engineUpdateRunning) {
      engineUpdateStatus.textContent = 'Setup needed';
    }
  }
  updateStatusDot();
}

let outputAutoGenerated = true;

// Settings > Default Output Folder: new output names go here instead of next to the replay.
// Asked once on first launch; empty = old behaviour (replay's folder).
const OUTPUT_DIR_KEY = 'outputDir';
const outputDirInput = document.getElementById('outputDirInput');
const pickOutputDirBtn = document.getElementById('pickOutputDirBtn');
function getOutputDir() {
  return localStorage.getItem(OUTPUT_DIR_KEY) || '';
}
function joinDir(dir, name) {
  return /[\\/]$/.test(dir) ? dir + name : dir + (dir.includes('\\') ? '\\' : '/') + name;
}
async function chooseOutputDir() {
  const picked = await window.api.pickOutputDir(getOutputDir() || null);
  if (!picked) return false;
  localStorage.setItem(OUTPUT_DIR_KEY, picked);
  if (outputDirInput) outputDirInput.value = picked;
  // Re-point an auto-named output at the new folder
  if (outputAutoGenerated && outputInput.value.trim()) {
    outputInput.value = joinDir(picked, outputInput.value.trim().split(/[\\/]/).pop());
  }
  updateButtons();
  return true;
}
if (outputDirInput) outputDirInput.value = getOutputDir();
pickOutputDirBtn?.addEventListener('click', () => chooseOutputDir());
// Welcome popup: shown once on first launch (intro, credits, default output folder; can be skipped)
const welcomeModal = document.getElementById('welcomeModal');
const welcomeOutputDir = document.getElementById('welcomeOutputDir');
const welcomeDoneBtn = document.getElementById('welcomeDoneBtn');
function closeWelcome() {
  localStorage.setItem('welcomeSeen', '1');
  welcomeModal?.classList.remove('open');
  document.body.classList.remove('welcome-open');
  welcomeModal?.setAttribute('aria-hidden', 'true');
}
document.getElementById('welcomePickDirBtn')?.addEventListener('click', async () => {
  if (await chooseOutputDir()) {
    if (welcomeOutputDir) welcomeOutputDir.value = getOutputDir();
    if (welcomeDoneBtn) welcomeDoneBtn.disabled = false;
  }
});
// Engine setup from the welcome screen (same as Settings > Setup / Update)
const welcomeEngineStatus = document.getElementById('welcomeEngineStatus');
const welcomeSetupBtn = document.getElementById('welcomeSetupBtn');
function setWelcomeEngine(text, ok) {
  if (!welcomeEngineStatus) return;
  welcomeEngineStatus.textContent = text;
  welcomeEngineStatus.className = `badge ${ok ? 'badge-ok' : 'badge-warn'}`;
}
async function refreshWelcomeEngine() {
  try {
    const st = await window.api.getClientStatus();
    setWelcomeEngine(st.ready ? 'Engine Ready' : 'Setup Needed', st.ready);
    if (welcomeSetupBtn) welcomeSetupBtn.disabled = Boolean(st.ready) || busy;
  } catch {
    setWelcomeEngine('Setup Needed', false);
  }
}
welcomeSetupBtn?.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  updateButtons();
  welcomeSetupBtn.disabled = true;
  setWelcomeEngine('Setting up...', false);
  try {
    await runEngineSetup({
      title: 'Installing TETR.IO Engine',
      initialSub: 'Downloading client...',
      replayPath: selectedReplayPath,
    });
    await refreshClientStatus();
    statusText.textContent = 'TETR.IO engine cached successfully.';
  } catch (err) {
    statusText.textContent = `Setup failed: ${err.message}`;
    setWelcomeEngine('Setup Failed', false);
    welcomeEngineStatus.title = err.message;
    welcomeSetupBtn.disabled = false;
    return;
  } finally {
    busy = false;
    updateButtons();
  }
  await refreshWelcomeEngine();
});
document.getElementById('welcomeSkipBtn')?.addEventListener('click', closeWelcome);
welcomeDoneBtn?.addEventListener('click', closeWelcome);
if (welcomeModal && !localStorage.getItem('welcomeSeen')) {
  if (welcomeOutputDir) welcomeOutputDir.value = getOutputDir();
  if (welcomeDoneBtn) welcomeDoneBtn.disabled = !getOutputDir();
  refreshWelcomeEngine();
  welcomeModal.classList.add('open');
  document.body.classList.add('welcome-open');
  welcomeModal.setAttribute('aria-hidden', 'false');
}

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
    '40l': '40L',
    blitz: 'Blitz',
  };
  const modeLabel = modeMap[modeLower] || sanitizeFilenamePart(info.mode || 'solo') || 'solo';
  return `${player}_${modeLabel}.mp4`;
}

function replaceBasename(filePath, newFilename) {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (idx === -1) return newFilename;
  return filePath.slice(0, idx + 1) + newFilename;
}

async function loadReplayFile(filePath, outputDirFromPath = null, { recent = true } = {}) {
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
    setCheckLock(bigB2bCheck, !info.season1);
    currentReplayIsSeason1 = Boolean(info.season1);
    bigB2bEggStep = 0;
    bigB2bWasOff = !bigB2bCheck.checked;
    // Pro Mode is a 40L / Blitz option in TETR.IO
    const proMode = String(info.mode || '').toLowerCase();
    setCheckLock(proCheck, proMode !== '40l' && proMode !== 'blitz');
    hudPreview2P = !info.singleplayer;
    if (hudModeBtn) hudModeBtn.textContent = hudPreview2P ? 'Preview: 2P Versus' : 'Preview: 1P Solo';
    updateHudUi();
    onClipReplayLoaded(info);

    if (!outputInput.value.trim() || outputAutoGenerated) {
      const name = buildSuggestedOutputFilename(info);
      const outDir = getOutputDir();
      outputInput.value = outDir ? joinDir(outDir, name) : replaceBasename(outputDirFromPath || info.path, name);
      outputAutoGenerated = true;
    }
    populateRoundsChecklist(info.roundCount || 1, Boolean(info.singleplayer));
    const modeLower = String(info.mode || '').toLowerCase();
    const isQp2 = modeLower === 'zenith' || modeLower === 'zenithex';
    applyQpBackgroundDefault(isQp2);
    // Old Attack Style is a Season 1 look: locked off for Quick Play
    setCheckLock(oldAttackCheck, isQp2);
    // Quick Play keeps its own tower background, while supporting default or custom (playlist / per-floor) music
    customBgField?.classList.toggle('hidden', isQp2);
    bgmGroup?.classList.remove('hidden');
    applyQpBgmMode(isQp2);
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
          ? 'Split Round Clips is not available for Quick Play 2 replays.'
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
    if (nowPlayingCheck) {
      {
        // Quick Play too: Workshop Crafting plays one song, normal runs the tower music
        if (nowPlayingCheck.disabled) nowPlayingCheck.checked = renderPref('nowPlaying', false);
        nowPlayingCheck.disabled = false;
        if (nowPlayingLabel) nowPlayingLabel.title = '';
      }
      syncHudDisabledStates();
      renderCustomBgmPlaylist();
      renderQpFloorBgmList();
    }
    if (winnerScreenCheck) {
      if (isQp2 || info.singleplayer) {
        winnerScreenCheck.checked = false;
        winnerScreenCheck.disabled = true;
        if (winnerScreenLabel) {
          winnerScreenLabel.title = isQp2
            ? 'Winner Screen is not available for Quick Play 2 replays.'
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
    if (recent) rememberRecentReplay({ kind: 'file', path: info.path }, info);
    return info;
  } catch (err) {
    statusText.textContent = `Error loading replay: ${err.message}`;
    showErrorToast(`Couldn't load the replay: ${err.message}`);
    return false;
  }
}

// Recent replays: the last 10 replays that loaded, newest first (localStorage 'recentReplays').
// Files keep their path; downloads keep the Replay ID / URL that was typed, so they download again
// (the downloaded copy is only a cache). Shown under the search bar when the empty search box is focused.
const RECENT_MAX = 10;
const recentPanel = document.getElementById('recentPanel');
const recentKey = (e) => (e.kind === 'id' ? `id:${e.id}` : `file:${String(e.path).toLowerCase()}`);
function readRecentReplays() {
  try {
    const list = JSON.parse(localStorage.getItem('recentReplays') || '[]');
    return Array.isArray(list)
      ? list.filter((r) => r && ((r.kind === 'id' && r.id) || ((r.kind === 'file' || !r.kind) && typeof r.path === 'string')))
          .map((r) => ({ kind: r.kind || 'file', ...r }))
      : [];
  } catch {
    return [];
  }
}
function writeRecentReplays(list) {
  try { localStorage.setItem('recentReplays', JSON.stringify(list.slice(0, RECENT_MAX))); } catch {}
  if (recentPanel && !recentPanel.classList.contains('hidden')) renderRecentPanel();
}
function rememberRecentReplay(entry, info) {
  const e = {
    ...entry,
    name: info?.filename || (entry.path ? String(entry.path).split(/[\\/]/).pop() : entry.id),
    players: (info?.players || []).join(' vs '),
    mode: info?.mode || '',
  };
  writeRecentReplays([e, ...readRecentReplays().filter((r) => recentKey(r) !== recentKey(e))]);
}
function forgetRecentReplay(entry) {
  writeRecentReplays(readRecentReplays().filter((r) => recentKey(r) !== recentKey(entry)));
}
let recentActive = -1;
function renderRecentPanel() {
  if (!recentPanel) return;
  const list = readRecentReplays();
  recentPanel.innerHTML = '';
  if (!list.length) {
    hideRecentPanel();
    return;
  }
  const head = document.createElement('div');
  head.className = 'recent-head';
  head.innerHTML = '<span>Recent replays</span>';
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'link-btn';
  clear.textContent = 'Clear';
  clear.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    writeRecentReplays([]);
    hideRecentPanel();
  });
  head.appendChild(clear);
  recentPanel.appendChild(head);
  list.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'recent-item' + (i === recentActive ? ' active' : '');
    row.setAttribute('role', 'option');
    row.title = r.kind === 'id' ? r.id : r.path;
    const kind = document.createElement('span');
    kind.className = 'recent-kind';
    kind.textContent = r.kind === 'id' ? 'Online' : 'File';
    const main = document.createElement('span');
    main.className = 'recent-main';
    main.textContent = r.players || r.name;
    const sub = document.createElement('span');
    sub.className = 'recent-sub';
    sub.textContent = ` · ${[r.mode, r.kind === 'id' ? r.id : r.name].filter(Boolean).join(' · ')}`;
    main.appendChild(sub);
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'recent-remove';
    rm.title = 'Remove from recents';
    rm.textContent = '✕';
    rm.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      forgetRecentReplay(r);
    });
    row.append(kind, main, rm);
    // mousedown (not click) so the search box doesn't lose focus and close the list first
    row.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      openRecentReplay(r);
    });
    recentPanel.appendChild(row);
  });
}
function showRecentPanel() {
  if (!recentPanel || busy) return;
  if (!readRecentReplays().length) return;
  searchResultsPanel?.classList.remove('open');
  recentActive = -1;
  recentPanel.classList.remove('hidden');
  renderRecentPanel();
}
function hideRecentPanel() {
  recentPanel?.classList.add('hidden');
  recentActive = -1;
}
async function openRecentReplay(r) {
  hideRecentPanel();
  replayIdInput?.blur();
  if (r.kind === 'id') {
    if (replayIdInput) replayIdInput.value = '';
    if (!(await loadReplayById(r.id))) return;
    return;
  }
  // a file that was moved or deleted drops off the list
  const info = await loadReplayFile(r.path);
  if (!info) forgetRecentReplay(r);
  else document.querySelector('.tab-btn[data-tab="render"]')?.click();
}
replayIdInput?.addEventListener('focus', () => {
  if (!replayIdInput.value.trim()) showRecentPanel();
});
replayIdInput?.addEventListener('blur', () => hideRecentPanel());
replayIdInput?.addEventListener('input', () => {
  if (replayIdInput.value.trim()) hideRecentPanel();
  else showRecentPanel();
});
replayIdInput?.addEventListener('keydown', (e) => {
  if (!recentPanel || recentPanel.classList.contains('hidden')) return;
  const list = readRecentReplays();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = list.length;
    recentActive = e.key === 'ArrowDown' ? (recentActive + 1) % n : (recentActive - 1 + n) % n;
    renderRecentPanel();
  } else if (e.key === 'Enter' && recentActive >= 0 && list[recentActive]) {
    e.preventDefault();
    e.stopImmediatePropagation();
    openRecentReplay(list[recentActive]);
  } else if (e.key === 'Escape') {
    hideRecentPanel();
  }
});

const REPLAY_EXT = /\.(ttrm?|json)$/i;
// Several replays at once (drag & drop or Browse): each one is loaded and added to the Render Queue with the
// current settings. A single replay just loads, like before.
async function openReplayFiles(paths) {
  const files = (Array.isArray(paths) ? paths : [paths]).filter((p) => typeof p === 'string' && REPLAY_EXT.test(p));
  if (!files.length) return;
  if (files.length === 1 || busy) {
    if (files.length > 1) showErrorToast('A render is running: only the first replay was loaded. Add the rest after it finishes.');
    await loadReplayFile(files[0]);
    return;
  }
  let added = 0;
  for (const f of files) {
    if (!(await loadReplayFile(f))) continue;
    if (addQueueBtn && !addQueueBtn.disabled) {
      addQueueBtn.click();
      added++;
    }
  }
  statusText.textContent = `Added ${added} of ${files.length} replays to the Render Queue.`;
}
{
  const v = document.getElementById('aboutVersion');
  if (v) v.textContent = window.__trdrVersion ? `v${window.__trdrVersion}` : '-';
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
    const info = await loadReplayFile(res.path, res.suggestedOutputPath, { recent: false });
    if (!info) return false;
    rememberRecentReplay({ kind: 'id', id: rawId }, info);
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
    // Pro Mode (40L / Blitz): the objective left (lines / time) behind the board and the stack hint
    pro: !proCheck.disabled && proCheck.checked,
    fire: fireCheck.checked,
    spin: spinCheck.checked,
    siren: sirenCheck.checked,
    // TETR.IO's Grinch Mode: no festive skin/sounds/music (Workshop Crafting runs keep their festive board)
    grinch: grinchCheck.checked,
    oldattack: Boolean(oldAttackUnlocked && oldAttackCheck?.checked),
    bigb2b: bigB2bCheck.checked,
    // file paths, read by the engine (background: not used in Quick Play)
    custombg: effectiveCustomBg(),
    custombgm: customBgmList[0]?.source || customBgmInput.value.trim(),
    custombgmlist: customBgmList.map((t) => ({ source: t.source, title: t.title || '', artist: t.artist || '' })),
    qpbgmfloors: isQpBgmActive
      ? Object.fromEntries(
        Object.entries(qpBgmFloors)
          .filter(([, t]) => t && String(t.source || '').trim())
          .map(([k, t]) => [k, { source: t.source.trim(), title: t.title || '', artist: t.artist || '' }])
      )
      : {},
    // Background Music: default / calm / battle (bgmtrack = TETR.IO song id) / custom (custombgm file / QP per-floor)
    bgmmode: isQpBgmActive && bgmModeSelect.value !== 'custom' ? 'default' : bgmModeSelect.value,
    bgmtrack: bgmTrackSelect.value || '',
    // Match Name (Versus replays): replaces VERSUS wherever the match is named; empty = VERSUS
    matchname: winByField && !winByField.classList.contains('hidden') ? matchNameInput.value.trim().slice(0, 32) : '',
  };
  return {
    replayPath: selectedReplayPath,
    outputPath: outputInput.value.trim(),
    width,
    height,
    fps: Number(fpsSelect.value),
    roundsSpec: getSelectedRoundsSpec(),
    appearancePath: '',
    tetrioPlus: getTetrioPlusConfig(),
    hudLayout: getHudLayout(),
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
    showNowPlaying: Boolean(nowPlayingCheck?.checked && !nowPlayingCheck.disabled),
    showScoreboard: scoreboardCheck.checked,
    showWinnerScreen: winnerScreenCheck ? winnerScreenCheck.checked : true,
    showFinishGame: finishGameCheck ? finishGameCheck.checked : true,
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

function isCustomizeTabActive() {
  return Boolean(document.getElementById('tab-engine')?.classList.contains('active'));
}

function scheduleClip(delayMs = 600) {
  if (!clipState.info) return;
  if (typeof isHudTabActive === 'function' && isHudTabActive()) {
    clipState.dirtyForEngine = true;
    scheduleLayoutPreview(Math.min(delayMs, 220));
    return;
  }
  // Preview engine only starts when the user is on the Customize tab
  if (!isCustomizeTabActive()) {
    clearTimeout(clipState.timer);
    clipState.timer = null;
    clipState.dirtyForEngine = true;
    if (clipState.hasVideo) hideClipVideo();
    const title = clipEl('clipPlaceholderTitle');
    const sub = clipEl('clipPlaceholderSub');
    if (title) title.textContent = 'Preview ready';
    if (sub) sub.textContent = 'Open the Customize tab to render a preview clip.';
    return;
  }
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
  if (!isCustomizeTabActive()) {
    clipState.dirtyForEngine = true;
    return;
  }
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
    if (res?.superseded || !res?.url) return;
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
    info.textContent = `${where}${clipState.startSec.toFixed(1)}s → ${(clipState.startSec + CLIP_DUR_SEC).toFixed(1)}s · 720p · 30 FPS · press play to watch`;
  }
  // a finished preview waits on its first frame with the play button; it doesn't start by itself
  clipState.pendingPlay = false;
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

// Preview sound only on the Customize tab: pause when leaving it, start rendering only when opening Customize
function onClipTabChange(tab) {
  const video = clipEl('clipVideo');
  if (video) {
    if (tab === 'engine') {
      if (clipState.pendingPlay) playClipVideo();
    } else if (!video.paused) {
      video.pause();
    }
    syncClipPlayBtn();
  }
  if (tab !== 'engine') {
    clearTimeout(clipState.timer);
    clipState.timer = null;
  }
  if (tab === 'hud') {
    if (typeof updateHudUi === 'function') updateHudUi();
    if (typeof scheduleLayoutPreview === 'function') scheduleLayoutPreview(40);
  } else if (tab === 'engine' && clipState.info && !busy && (clipState.dirtyForEngine || (!clipState.hasVideo && !clipState.running))) {
    clipState.dirtyForEngine = false;
    scheduleClip(60);
  }
}

function handleClipProgress(data) {
  if (typeof handleHudSnapProgress === 'function' && handleHudSnapProgress(data)) return;
  const gen = Number(data.gen) || 0;
  if (gen < clipState.latestGen) return;
  clipState.latestGen = gen;
  if (!clipState.running || !data.stage) return;
  const pct = typeof data.progress === 'number' ? ` · ${Math.round(Math.max(0, Math.min(1, data.progress)) * 100)}%` : '';
  setClipOverlay(`${data.stage}${pct}`);
}

function onClipReplayLoaded(info) {
  clearTimeout(clipState.timer);
  clipState.timer = null;
  clipState.seq++;
  clipState.info = info;
  const wasRunning = clipState.running;
  clipState.running = false;
  clipState.pending = false;
  clipState.dirtyForEngine = true;
  clipState.error = '';
  hideClipVideo();
  setClipOverlay('');
  pickClip(info);
  if (typeof onHudReplayLoaded === 'function') onHudReplayLoaded(info);
  if (typeof isHudTabActive === 'function' && isHudTabActive()) {
    scheduleLayoutPreview(50);
  } else if (isCustomizeTabActive()) {
    clipState.dirtyForEngine = false;
    scheduleClip(60);
  } else {
    // Do not start preview engine until the user clicks into Customize; stop any stale preview from previous replay
    if (wasRunning || clipEngineAlive) {
      clipEngineAlive = false;
      window.api.stopClip?.().catch(() => {});
    }
    const title = clipEl('clipPlaceholderTitle');
    const sub = clipEl('clipPlaceholderSub');
    if (title) title.textContent = 'Preview ready';
    if (sub) sub.textContent = 'Open the Customize tab to render a preview clip.';
  }
  updateClipUi();
}

async function stopClipForRender() {
  clearTimeout(clipState.timer);
  clipState.timer = null;
  clearTimeout(clipIdleTimer);
  clipIdleTimer = null;
  clipEngineAlive = false;
  if (typeof resetHudSnapshotForRender === 'function') resetHudSnapshotForRender();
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
  proCheck,
  fireCheck,
  spinCheck,
  sirenCheck,
  grinchCheck,
  oldAttackCheck,
  bigB2bCheck,
  scoreboardCheck,
  headerCheck,
  customBgInput,
  customBgmInput,
]) {
  el?.addEventListener('change', () => scheduleClip());
}
bigB2bCheck?.addEventListener('change', () => {
  if (oldAttackUnlocked || !currentReplayIsSeason1 || bigB2bCheck.disabled) return;
  if (!bigB2bCheck.checked) {
    bigB2bWasOff = true;
    return;
  }
  if (!bigB2bWasOff) return;
  bigB2bWasOff = false;
  bigB2bEggStep++;
  if (bigB2bEggStep === 2) {
    showCornerNotice('Curiosity killed the cat.', 'Leave old things buried.');
  } else if (bigB2bEggStep === 3) {
    showCornerNotice("Play with fire and you'll get burned.", 'Still poking around?');
  } else if (bigB2bEggStep === 4) {
    showCornerNotice('Ignorance is bliss, you know.', "One more and there's no going back...");
  } else if (bigB2bEggStep >= 5) {
    oldAttackUnlocked = true;
    try { localStorage.setItem(OLD_ATTACK_UNLOCK_KEY, '1'); } catch {}
    syncOldAttackVisibility();
    showCornerNotice('...but satisfaction brought it back.', 'Old Attack Style unlocked!', 5000);
  }
});
for (const el of [customBgInput, customBgmInput]) {
  el?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    }
  });
}

// Time left for the running render: from how long the progress so far took (smoothed so it doesn't jump)
let renderEta = null; // { start, smoothed } while a render runs
function renderEtaText(p) {
  if (!renderEta || p <= 0) return '';
  const elapsed = (performance.now() - renderEta.start) / 1000;
  if (p >= 0.995) return ' · finishing…';
  if (p < 0.02 || elapsed < 3) return ' · estimating…';
  const raw = (elapsed / p) * (1 - p);
  renderEta.smoothed = renderEta.smoothed == null ? raw : renderEta.smoothed * 0.85 + raw * 0.15;
  const left = Math.max(0, Math.round(renderEta.smoothed));
  return ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
}

window.api.onProgress((data) => {
  if (data.type === 'clip-progress') {
    handleClipProgress(data);
    return;
  }
  if (engineSetupToast) updateEngineProgressToast(data);
  if (data.encoder) encoderBadge.textContent = data.encoder.toUpperCase();
  if (data.stage) statusText.textContent = data.stage;
  if (typeof data.progress === 'number') {
    const p = Math.max(0, Math.min(1, data.progress));
    const pct = Math.round(p * 100);
    progressBar.style.width = `${pct}%`;
    pctText.textContent = `${pct}%${renderEtaText(p)}`;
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
    await runEngineSetup({
      title: setupBtn.textContent === 'Update' ? 'Updating TETR.IO Engine' : 'Installing TETR.IO Engine',
      initialSub: 'Connecting to https://tetr.io...',
      replayPath: selectedReplayPath,
    });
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
  const picked = await window.api.pickReplay();
  if (picked) await openReplayFiles(picked);
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragover');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  const paths = [...(e.dataTransfer?.files || [])].map((f) => f.path).filter(Boolean);
  if (paths.length) await openReplayFiles(paths);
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

// TETR.IO+ options only show while it's enabled
function syncTetrioPlusBody() {
  document.getElementById('tpBody')?.classList.toggle('hidden', !tpEnabledCheck?.checked);
}
tpEnabledCheck?.addEventListener('change', syncTetrioPlusBody);
syncTetrioPlusBody();

for (const [pickBtn, clearBtn, inputEl, kind] of [
  [tpLoadTpseBtn, tpClearTpseBtn, tpTpsePath, 'tpse'],
  [tpSkinPickBtn, tpSkinClearBtn, tpSkinPath, 'image'],
  [tpGhostPickBtn, tpGhostClearBtn, tpGhostPath, 'image'],
]) {
  pickBtn?.addEventListener('click', async () => {
    const picked = await window.api.pickTpAsset?.(kind);
    if (picked && inputEl) {
      inputEl.value = picked;
      if (kind === 'tpse' && tpSfxPaths.length > 0) {
        tpSfxPaths = [];
        if (tpSfxPath) {
          tpSfxPath.value = '';
          tpSfxPath.title = '';
        }
      }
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

// Custom background image & BGM (Customize tab)
const bgPickModal = document.getElementById('bgPickModal');
const bgPickGrid = document.getElementById('bgPickGrid');
const bgPickSnowSection = document.getElementById('bgPickSnowSection');
const bgPickSnowGrid = document.getElementById('bgPickSnowGrid');
const bgPickPreviewImg = document.getElementById('bgPickPreviewImg');
const bgPickPreviewLabel = document.getElementById('bgPickPreviewLabel');
let bgPickSelected = '1';
let bgPickPrevMode = 'default';
function bgPickShow(rawId) {
  const parsed = parseTetrioBgId(rawId);
  const id = parsed ? parsed.id : '1';
  bgPickSelected = id;
  bgPickPreviewImg.src = tetrioBgUrl(id);
  bgPickPreviewLabel.textContent = tetrioBgLabel(id);
  for (const grid of [bgPickSnowGrid, bgPickGrid]) {
    if (!grid) continue;
    for (const b of grid.children) b.classList.toggle('selected', b.dataset.id === id);
  }
}
// grid thumbnails: each background is loaded once, one at a time, and drawn small onto a canvas;
// only the preview card shows a full-size image
let bgThumbsLoading = false;
async function loadBgThumbs() {
  if (bgThumbsLoading) return;
  bgThumbsLoading = true;
  const btns = [
    ...(isChristmasSeason() && bgPickSnowGrid ? [...bgPickSnowGrid.children] : []),
    ...bgPickGrid.children,
  ];
  for (const b of btns) {
    if (b.dataset.drawn) continue;
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = tetrioBgUrl(b.dataset.id);
      await img.decode();
      const cv = b.querySelector('canvas');
      const ctx = cv.getContext('2d');
      ctx.imageSmoothingQuality = 'medium';
      const sc = Math.max(cv.width / img.naturalWidth, cv.height / img.naturalHeight);
      const w = img.naturalWidth * sc, h = img.naturalHeight * sc;
      ctx.drawImage(img, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
      img.src = '';
      b.dataset.drawn = '1';
    } catch {}
    await new Promise((r) => setTimeout(r, 0));
  }
  bgThumbsLoading = false;
}
function populateBgGrid(grid, count, prefix, labelPrefix) {
  if (!grid || grid.children.length) return;
  for (let n = 1; n <= count; n++) {
    const id = prefix ? `${prefix}${n}` : String(n);
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = id;
    b.title = `${labelPrefix} ${n}`;
    b.innerHTML = `<canvas width="160" height="90"></canvas><span>${n}</span>`;
    b.addEventListener('click', () => bgPickShow(id));
    b.addEventListener('dblclick', () => { bgPickShow(id); useBgPick(); });
    grid.appendChild(b);
  }
}
function openBgPickModal() {
  const xmas = isChristmasSeason();
  bgPickSnowSection?.classList.toggle('hidden', !xmas);
  if (xmas) populateBgGrid(bgPickSnowGrid, TETRIO_SNOW_BG_COUNT, 'snow-', 'Snow Background');
  populateBgGrid(bgPickGrid, TETRIO_BG_COUNT, '', 'TETR.IO Background');
  const cur = parseTetrioBgId(bgNumberInput.value);
  const initial = cur && (cur.kind !== 'snow' || xmas) ? cur.id : '1';
  bgPickShow(initial);
  loadBgThumbs();
  bgPickModal.classList.add('open');
  bgPickModal.setAttribute('aria-hidden', 'false');
  (bgPickSnowGrid?.querySelector('.selected') || bgPickGrid.querySelector('.selected'))?.scrollIntoView({ block: 'nearest' });
}
function closeBgPickModal(cancelled) {
  bgPickModal.classList.remove('open');
  bgPickModal.setAttribute('aria-hidden', 'true');
  // cancelled with no background picked yet: go back to the previous choice
  if (cancelled && !parseTetrioBgId(bgNumberInput.value)) {
    bgModeSelect.value = bgPickPrevMode === 'tetrio' ? 'default' : bgPickPrevMode;
    syncBgUi();
  }
}
function useBgPick() {
  bgNumberInput.value = bgPickSelected || '1';
  bgModeSelect.value = 'tetrio';
  closeBgPickModal(false);
  syncBgUi();
  saveEngineConfig();
  scheduleClip();
}
bgModeSelect.addEventListener('focus', () => { bgPickPrevMode = bgModeSelect.value; });
bgModeSelect.addEventListener('mousedown', () => { bgPickPrevMode = bgModeSelect.value; });
bgModeSelect.addEventListener('change', () => {
  syncBgUi();
  if (bgModeSelect.value === 'tetrio') { openBgPickModal(); return; }
  saveEngineConfig();
  scheduleClip();
});
document.getElementById('changeTetrioBgBtn')?.addEventListener('click', () => { bgPickPrevMode = 'tetrio'; openBgPickModal(); });
document.getElementById('bgPickUseBtn')?.addEventListener('click', useBgPick);
document.getElementById('bgPickCancelBtn')?.addEventListener('click', () => closeBgPickModal(true));
document.getElementById('bgPickCloseBtn')?.addEventListener('click', () => closeBgPickModal(true));
bgPickModal?.addEventListener('mousedown', (e) => { if (e.target === bgPickModal) closeBgPickModal(true); });
document.addEventListener('keydown', (e) => {
  if (!bgPickModal?.classList.contains('open')) return;
  if (e.key === 'Escape') closeBgPickModal(true);
  else if (e.key === 'Enter') useBgPick();
});
syncBgUi();
document.getElementById('pickCustomBgBtn')?.addEventListener('click', async () => {
  const file = await window.api.pickMedia('background');
  const picked = Array.isArray(file) ? file[0] : file;
  if (!picked) return;
  customBgInput.value = picked;
  customBgInput.title = picked;
  saveEngineConfig();
  scheduleClip();
});
document.getElementById('clearCustomBgBtn')?.addEventListener('click', () => {
  if (!customBgInput.value) return;
  customBgInput.value = '';
  customBgInput.title = '';
  saveEngineConfig();
  scheduleClip();
});

document.getElementById('pickCustomBgmBtn')?.addEventListener('click', async () => {
  const picked = await window.api.pickMedia('bgm');
  if (!picked) return;
  addCustomBgmSources(picked);
});
addCustomBgmUrlBtn?.addEventListener('click', () => {
  const val = customBgmInput.value.trim();
  if (!val) return;
  customBgmInput.value = '';
  addCustomBgmSources(val);
});
customBgmInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addCustomBgmUrlBtn?.click();
  }
});
document.getElementById('clearCustomBgmBtn')?.addEventListener('click', () => {
  customBgmInput.value = '';
  customBgmInput.title = '';
  customBgmList = [];
  renderCustomBgmPlaylist();
  saveEngineConfig();
  scheduleClip();
});

outputInput.addEventListener('input', () => {
  outputAutoGenerated = !outputInput.value.trim();
  updateButtons();
});

// One render with the given job options. Returns 'done', 'stopped' or 'failed'.
// notify: run the "When a Render Finishes" action (a queue does it once, at its end).
async function runRender(options, { notify = true } = {}) {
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

  renderEta = { start: performance.now(), smoothed: null };
  try {
    const res = await window.api.startRender(options);
    lastOutputPath = res.outputPath;
    await refreshClientStatus();
    teleFrame.textContent = String(res.frames);
    teleTime.textContent = `${res.durationSec.toFixed(1)}s`;
    encoderBadge.textContent = 'DONE';
    encoderBadge.classList.remove('live');
    statusText.textContent = `Done! Saved ${res.frames} frames (${res.durationSec.toFixed(1)}s).`;
    openFolderBtn.classList.remove('hidden');
    if (notify) onRenderDone();
    return 'done';
  } catch (err) {
    encoderBadge.textContent = 'STOPPED';
    encoderBadge.classList.remove('live');
    const stopped = err.message?.includes('stopped');
    statusText.textContent = stopped ? 'Render stopped.' : `Render failed: ${err.message}`;
    if (!stopped) showErrorToast(`Render failed: ${err.message}`);
    return stopped ? 'stopped' : 'failed';
  } finally {
    renderEta = null;
    // Drop the ETA suffix (" · finishing…" etc.) once the render has ended.
    pctText.textContent = pctText.textContent.replace(/ · .*$/, '');
    busy = false;
    updateButtons();
  }
}

renderBtn.addEventListener('click', async () => {
  if (renderQueue.some((q) => q.status === 'waiting')) {
    await runQueue();
    return;
  }
  if (!selectedReplayPath || !outputInput.value.trim()) return;
  await runRender(buildJobOptions());
});

// Render Queue: each item keeps the replay and every setting as they were when it was added (Match Name,
// Win By, rounds, sides, output file, Customize settings...), so a whole set can be prepared and then
// rendered one after another.
var renderQueue = []; // (var: updateButtons can run before this line) { options, file, title, status: 'waiting' | 'rendering' | 'done' | 'failed' | 'stopped' }
var queueRunning = false;
var queueStopRequested = false;
var queuePauseRequested = false; // finish the current item, then hold the queue
var QUEUE_STATUS = { waiting: 'Waiting', rendering: 'Rendering…', done: 'Done', failed: 'Failed', stopped: 'Stopped' };
const baseName = (p) => String(p || '').split(/[\\/]/).pop();

const queueTitle = (item) => {
  const match = item.options.engineSettings?.matchname;
  return match ? `${match} · ${item.players}` : item.players || item.file;
};
const queueBtn = (label, title, onClick, disabled = false) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icon-btn queue-btn';
  b.textContent = label;
  b.title = title;
  b.disabled = disabled;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
};

// Per-item settings: the ones that belong to one match (Match Name, Win By, sides, output file).
// Everything else (Customize, resolution...) stays as it was when the item was added.
function queueEditor(item) {
  const box = document.createElement('div');
  box.className = 'queue-editor';
  const row = (labelText, control) => {
    const f = document.createElement('label');
    f.className = 'queue-edit-row';
    const l = document.createElement('span');
    l.textContent = labelText;
    f.append(l, control);
    box.appendChild(f);
    return f;
  };
  if (item.meta.versus) {
    const name = document.createElement('input');
    name.type = 'text';
    name.maxLength = 32;
    name.placeholder = 'VERSUS';
    name.autocomplete = 'off'; // no list of earlier names
    name.value = item.options.engineSettings?.matchname || '';
    name.addEventListener('input', () => {
      item.options.engineSettings.matchname = name.value.trim().slice(0, 32);
      const strong = box.closest('.queue-item')?.querySelector('.queue-info strong');
      if (strong) strong.textContent = queueTitle(item);
    });
    row('Match Name', name);
    const wb = document.createElement('input');
    wb.type = 'number';
    wb.min = '1';
    wb.max = String(item.meta.maxWinBy);
    wb.step = '1';
    wb.value = String(item.options.winBy || 1);
    wb.disabled = item.meta.maxWinBy <= 1;
    wb.addEventListener('change', () => {
      const v = Math.max(1, Math.min(item.meta.maxWinBy, Math.round(Number(wb.value) || 1)));
      wb.value = String(v);
      item.options.winBy = v;
    });
    row('Win By', wb);
  }
  if (item.meta.sides) {
    const sw = document.createElement('input');
    sw.type = 'checkbox';
    sw.checked = Boolean(item.options.swapSides);
    sw.addEventListener('change', () => {
      item.options.swapSides = sw.checked;
    });
    row('Swap Board Sides', sw).classList.add('queue-edit-check');
  }
  const outWrap = document.createElement('div');
  outWrap.className = 'input-row';
  const out = document.createElement('input');
  out.type = 'text';
  out.value = item.options.outputPath;
  out.addEventListener('change', () => {
    if (out.value.trim()) item.options.outputPath = out.value.trim();
    renderQueueUi();
  });
  const browse = document.createElement('button');
  browse.type = 'button';
  browse.className = 'btn btn-secondary btn-sm';
  browse.textContent = 'Browse';
  browse.addEventListener('click', async () => {
    const picked = await window.api.pickOutput(item.options.outputPath || 'replay.mp4');
    if (picked) {
      item.options.outputPath = picked;
      renderQueueUi();
    }
  });
  outWrap.append(out, browse);
  row('Output', outWrap);
  const note = document.createElement('small');
  note.className = 'muted';
  note.textContent = 'Other settings are kept from when this replay was added.';
  box.appendChild(note);
  return box;
}

// Drag a queue row by its handle (pointer events: the window's own file drop handling gets in the way of
// HTML drag and drop). A line shows where the row will land.
function startQueueDrag(e, fromIdx, li) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const rows = [...queueList.children];
  let target = fromIdx;
  li.classList.add('is-dragging');
  const marker = (i) => {
    rows.forEach((r, k) => {
      r.classList.toggle('drop-before', k === i && i !== fromIdx && i !== fromIdx + 1);
      r.classList.toggle('drop-after', i === rows.length && k === rows.length - 1 && fromIdx !== rows.length - 1);
    });
  };
  const onMove = (ev) => {
    // the gap the pointer is in: before row i, or after the last row
    let i = rows.length;
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k].getBoundingClientRect();
      if (ev.clientY < r.top + r.height / 2) {
        i = k;
        break;
      }
    }
    target = i;
    marker(i);
    // keep a long list scrolling while dragging near its edges
    const lr = queueList.getBoundingClientRect();
    if (ev.clientY < lr.top + 16) queueList.scrollTop -= 8;
    else if (ev.clientY > lr.bottom - 16) queueList.scrollTop += 8;
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    const to = target > fromIdx ? target - 1 : target;
    if (to !== fromIdx) {
      const [it] = renderQueue.splice(fromIdx, 1);
      renderQueue.splice(to, 0, it);
    }
    renderQueueUi();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function renderQueueUi() {
  if (!queuePanel || !renderQueue) return;
  queuePanel.classList.toggle('hidden', renderQueue.length === 0);
  queuePanel.classList.toggle('is-locked', Boolean(queueRunning));
  clearQueueBtn.disabled = queueRunning;
  queueList.innerHTML = '';
  renderQueue.forEach((item, idx) => {
    const li = document.createElement('li');
    li.className = `queue-item is-${item.status}${item.editing ? ' is-editing' : ''}`;
    const head = document.createElement('div');
    head.className = 'queue-row';
    // the queue is locked while it renders: order, settings and removing come back once it's paused or stopped
    const editable = !queueRunning && item.status !== 'rendering';
    if (!editable) item.editing = false;
    head.title = editable ? 'Click to change this replay\'s settings' : '';
    head.addEventListener('click', () => {
      if (!editable) return;
      const open = !item.editing;
      renderQueue.forEach((q) => (q.editing = false));
      item.editing = open;
      renderQueueUi();
    });
    const info = document.createElement('div');
    info.className = 'queue-info';
    const main = document.createElement('strong');
    main.textContent = `${idx + 1}. ${queueTitle(item)}`;
    const sub = document.createElement('span');
    sub.textContent = `${item.file} → ${baseName(item.options.outputPath)}`;
    sub.title = item.options.outputPath;
    info.append(main, sub);
    const st = document.createElement('span');
    st.className = 'queue-status';
    st.textContent = QUEUE_STATUS[item.status] || item.status;
    const handle = document.createElement('span');
    handle.className = 'queue-handle';
    handle.textContent = '⠿';
    handle.title = 'Drag to change the order';
    handle.addEventListener('click', (e) => e.stopPropagation());
    if (queueRunning) {
      handle.classList.add('is-locked');
      handle.title = 'The queue is locked while it renders';
    } else {
      handle.addEventListener('pointerdown', (e) => startQueueDrag(e, idx, li));
    }
    const rm = queueBtn('✕', 'Remove from the queue', () => {
      renderQueue.splice(idx, 1);
      updateButtons();
    }, queueRunning || item.status === 'rendering');
    head.append(handle, info, st, rm);
    li.appendChild(head);
    if (item.editing && editable) li.appendChild(queueEditor(item));
    queueList.appendChild(li);
  });
}

addQueueBtn?.addEventListener('click', () => {
  if (addQueueBtn.disabled) return;
  const options = JSON.parse(JSON.stringify(buildJobOptions()));
  // two items writing the same file: number the later one
  const taken = new Set(renderQueue.filter((q) => q.status !== 'done').map((q) => q.options.outputPath.toLowerCase()));
  if (taken.has(options.outputPath.toLowerCase())) {
    const m = options.outputPath.match(/^(.*?)(\.[^.\\/]+)?$/);
    for (let n = 2; ; n++) {
      const cand = `${m[1]}_${n}${m[2] || ''}`;
      if (!taken.has(cand.toLowerCase())) {
        options.outputPath = cand;
        break;
      }
    }
  }
  const players = metaPlayers?.textContent || '';
  renderQueue.push({
    options,
    file: baseName(selectedReplayPath),
    players,
    // which per-match settings this replay has (for editing it in the queue)
    meta: {
      versus: Boolean(winByField && !winByField.classList.contains('hidden')),
      maxWinBy: Math.max(1, Number(winByInput?.max) || 1),
      sides: Boolean(sidesField && !sidesField.classList.contains('hidden')),
    },
    status: 'waiting',
  });
  updateButtons();
  statusText.textContent = `Added to the queue (${renderQueue.filter((q) => q.status === 'waiting').length} waiting).`;
});

clearQueueBtn?.addEventListener('click', () => {
  if (queueRunning) return;
  renderQueue.length = 0;
  updateButtons();
});

async function runQueue() {
  if (queueRunning || busy) return;
  queueRunning = true;
  queueStopRequested = false;
  queuePauseRequested = false;
  let doneCount = 0;
  let failCount = 0;
  for (let item = renderQueue.find((q) => q.status === 'waiting'); item && !queueStopRequested && !queuePauseRequested; item = renderQueue.find((q) => q.status === 'waiting')) {
    item.status = 'rendering';
    renderQueueUi();
    const result = await runRender(item.options, { notify: false });
    // Stop pressed: this item counts as stopped even if the engine got to the end first
    item.status = queueStopRequested && result === 'done' ? 'stopped' : result;
    if (item.status === 'done') doneCount++;
    else if (item.status === 'failed') failCount++;
    else break; // stopped: the rest of the queue waits
    renderQueueUi();
  }
  queueRunning = false;
  const paused = queuePauseRequested;
  queuePauseRequested = false;
  renderQueueUi();
  const left = renderQueue.filter((q) => q.status === 'waiting').length;
  statusText.textContent = paused && left
    ? `Queue paused: ${doneCount} done, ${left} waiting. Press Render Queue to continue.`
    : `Queue: ${doneCount} done${failCount ? `, ${failCount} failed` : ''}${left ? `, ${left} still waiting` : ''}.`;
  if (doneCount > 0) onRenderDone();
  updateButtons();
}

// "Render done" sound: TETR.IO's score update sound (showscore, as on the Round Score Screen)
const RENDER_DONE_SOUND = 'data:audio/ogg;base64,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';
// Settings > When a Render Finishes: play a sound (default), open the output folder, or nothing.
// Except for "Do nothing", the taskbar button also flashes while Trdr is in the background.
const renderDoneSelect = document.getElementById('renderDoneSelect');
if (renderDoneSelect) {
  const saved = localStorage.getItem('renderDoneAction');
  renderDoneSelect.value = ['sound', 'folder', 'none'].includes(saved) ? saved : 'sound';
  renderDoneSelect.addEventListener('change', () => localStorage.setItem('renderDoneAction', renderDoneSelect.value));
}
function onRenderDone() {
  const action = renderDoneSelect?.value || 'sound';
  if (action === 'none') return;
  if (action === 'sound') playRenderDoneSound();
  if (action === 'folder' && lastOutputPath) window.api.openFolder(lastOutputPath);
  window.api.windowAction?.('attention');
}

function playRenderDoneSound() {
  try {
    const a = new Audio(RENDER_DONE_SOUND);
    a.volume = 0.6;
    a.play().catch(() => {});
  } catch {}
}

pauseQueueBtn?.addEventListener('click', () => {
  if (!queueRunning) return;
  queuePauseRequested = !queuePauseRequested; // a second click takes the pause back
  updateButtons();
});

stopBtn.addEventListener('click', async () => {
  queueStopRequested = true;
  stopBtn.disabled = true;
  if (pauseQueueBtn) pauseQueueBtn.disabled = true;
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

// --- HUD Layout Editor (HUD Tab) ---
const HUD_STORAGE_KEY = 'trdr_hud_layout_v1';
const hudStage = document.getElementById('hudStage');
const hudBlankCanvas = document.getElementById('hudBlankCanvas');
const hudEnginePreview = document.getElementById('hudEnginePreview');
const hudEnginePlaceholder = document.getElementById('hudEnginePlaceholder');
const hudPlaceholderTitle = document.getElementById('hudPlaceholderTitle');
const hudPlaceholderSub = document.getElementById('hudPlaceholderSub');
const hudEngineBadge = document.getElementById('hudEngineBadge');
const hudDetailOverlay = document.getElementById('hudDetailOverlay');
const hudSnapGuides = document.getElementById('hudSnapGuides');
const hudInspectorLegend = document.getElementById('hudInspectorLegend');
const hudInspectorCount = document.getElementById('hudInspectorCount');
const hudBlankBtn = document.getElementById('hudBlankBtn');
const hudRefreshBtn = document.getElementById('hudRefreshBtn');
const hudOverlayToggleBtn = document.getElementById('hudOverlayToggleBtn');
const hudModeBtn = document.getElementById('hudModeBtn');
const hudResetAllBtn = document.getElementById('hudResetAllBtn');
let hudPreview2P = true;
let hudGuidesVisible = true;
let hudBlankBoard = true; // default to clean Blank Board so Layout works even with no replay loaded!
let hudDraggingDetail = false;

// Per-element board-side HUD details (counters + board-adjacent elements)
const BOARD_DETAIL_DEFS = [
  { key: 'pps', label: 'PPS / Pieces', short: 'PPS' },
  { key: 'time', label: 'Time', short: 'Time' },
  { key: 'attack', label: 'Attack / APM', short: 'Attack' },
  { key: 'vs', label: 'VS Score', short: 'VS Score' },
  { key: 'lines', label: 'Lines', short: 'Lines' },
  { key: 'score', label: 'Score', short: 'Score' },
  { key: 'finesse', label: 'Finesse', short: 'Finesse' },
  { key: 'inputs', label: 'Inputs', short: 'Inputs' },
  { key: 'level', label: 'Level', short: 'Level' },
  { key: 'hold', label: 'Hold Box', short: 'Hold' },
  { key: 'next', label: 'Next Queue', short: 'Next' },
  { key: 'username', label: 'Username', short: 'Username' },
  { key: 'tspin', label: 'T-Spin', short: 'T-Spin' },
  { key: 'clear', label: 'Clear Text', short: 'Clear' },
  { key: 'b2b', label: 'B2B Badge', short: 'B2B' },
  { key: 'combo', label: 'Combo', short: 'Combo' },
  { key: 'also', label: 'Extra Callout', short: 'Callout' },
  { key: 'garbageBar', label: 'Garbage Bar', short: 'Garbage Bar' },
  { key: 'progressBar', label: 'Progress Bar', short: 'Progress Bar' },
  { key: 'replayTag', label: 'Replay Tag', short: 'Replay Tag' },
];
const BOARD_DETAIL_MAP = Object.fromEntries(BOARD_DETAIL_DEFS.map((d) => [d.key, d]));

const hudDetailScopeBar = document.getElementById('hudDetailScopeBar');
const hudDetailTabs = document.getElementById('hudDetailTabs');
const hudDetailActiveName = document.getElementById('hudDetailActiveName');
const hudDetailVisibleCheck = document.getElementById('hudDetailVisibleCheck');
const hudDetailVisibleLabel = document.getElementById('hudDetailVisibleLabel');
const hudDetailXRange = document.getElementById('hudDetailXRange');
const hudDetailYRange = document.getElementById('hudDetailYRange');
const hudDetailScaleRange = document.getElementById('hudDetailScaleRange');
const hudDetailOpacityRange = document.getElementById('hudDetailOpacityRange');
const hudDetailXVal = document.getElementById('hudDetailXVal');
const hudDetailYVal = document.getElementById('hudDetailYVal');
const hudDetailScaleVal = document.getElementById('hudDetailScaleVal');
const hudDetailOpacityVal = document.getElementById('hudDetailOpacityVal');
const hudDetailResetBtn = document.getElementById('hudDetailResetBtn');
const hudDetailResetAllBtn = document.getElementById('hudDetailResetAllBtn');
const hudDetailControls = document.querySelector('#hudBoardDetailsCard .hud-detail-controls');

let hudSelectedDetail = null;
let hudDetailScope = 'both'; // 'both' | 'p1' | 'p2'
let hudLastSeparatePlayer = 'p1'; // remembers active player in Separate mode
const hudElementsState = {};
const hudElementsP1State = {};
const hudElementsP2State = {};
const defaultDetailEntry = () => ({ visible: true, dx: 0, dy: 0, scale: 1, opacity: 1 });
for (const d of BOARD_DETAIL_DEFS) {
  hudElementsState[d.key] = defaultDetailEntry();
  hudElementsP1State[d.key] = defaultDetailEntry();
  hudElementsP2State[d.key] = defaultDetailEntry();
}

function getDetailStore(scope = hudDetailScope) {
  if (scope === 'p1') return hudElementsP1State;
  if (scope === 'p2') return hudElementsP2State;
  return hudElementsState;
}

function syncHudScopeBar() {
  if (!hudDetailScopeBar) return;
  hudDetailScopeBar.classList.toggle('hidden', !hudPreview2P);
  if (!hudPreview2P && hudDetailScope !== 'both') {
    hudDetailScope = 'both';
  }
  const isSeparate = hudDetailScope !== 'both';
  for (const btn of hudDetailScopeBar.querySelectorAll('.hud-scope-btn')) {
    const mode = btn.dataset.mode;
    btn.classList.toggle('is-active', mode === 'separate' ? isSeparate : !isSeparate);
    if (mode === 'separate') {
      btn.textContent = isSeparate ? `Separate · ${hudDetailScope.toUpperCase()}` : 'Separate';
    }
  }
}

hudDetailScopeBar?.addEventListener('click', (e) => {
  const btn = e.target?.closest?.('.hud-scope-btn');
  if (!btn || !btn.dataset.mode) return;
  if (btn.dataset.mode === 'both') {
    hudDetailScope = 'both';
  } else {
    if (hudDetailScope === 'both') {
      hudDetailScope = hudLastSeparatePlayer;
    } else {
      hudDetailScope = hudDetailScope === 'p1' ? 'p2' : 'p1';
      hudLastSeparatePlayer = hudDetailScope;
    }
  }
  syncHudScopeBar();
  syncHudDetailEditor();
  renderHudDetailTabs();
  renderHudDetailOverlay();
});

function isDetailModified(st) {
  if (!st) return false;
  return (
    st.visible === false ||
    (Number(st.dx) || 0) !== 0 ||
    (Number(st.dy) || 0) !== 0 ||
    Math.abs((Number(st.scale) || 1) - 1) > 0.005 ||
    Math.abs((Number(st.opacity ?? 1)) - 1) > 0.005
  );
}

// Live engine snapshot state for the Layout tab
const hudSnapState = {
  timer: null,
  running: false,
  queuedAfterRun: false,
  seq: 0,
  ready: false,
  hasImage: false,
  round: 1,
  startSec: 0,
  activeElements: new Set(),
  elementBounds: {},
  inspectorBoxes: [],
  error: '',
};

function usingBlankBoard() {
  return hudBlankBoard || !selectedReplayPath || !clipState.info;
}

function syncHudSourceBtns() {
  const hasReplay = Boolean(selectedReplayPath && clipState.info);
  const blank = usingBlankBoard();
  if (hudBlankBtn) {
    hudBlankBtn.textContent = blank ? 'Blank Board (Instant)' : 'Engine Replay';
    hudBlankBtn.classList.toggle('btn-primary', blank);
    hudBlankBtn.classList.toggle('btn-secondary', !blank);
    hudBlankBtn.title = hasReplay
      ? (blank ? 'Instant empty board without starting engine (click to render loaded replay in engine)' : 'Rendered from loaded replay in engine (click for instant Blank Board)')
      : 'Instant empty board without starting TETR.IO engine (load a replay in Render tab to preview real replay)';
  }
  if (hudRefreshBtn) {
    hudRefreshBtn.classList.toggle('hidden', blank);
  }
  if (hudModeBtn) {
    hudModeBtn.classList.toggle('hidden', !blank && hasReplay);
    hudModeBtn.textContent = hudPreview2P ? 'Preview: 2P Versus' : 'Preview: 1P Solo';
  }
}

// Instant 0ms 1:1 TETR.IO-faithful Blank Board Renderer on HTML5 Canvas (1920x1080)
// Uses exact lp.generic.ns.Board geometry + locally cached TETR.IO HUN font, queue.png, grid.png & board.png (zero engine startup!).
const layoutAssets = {
  loaded: false,
  fontReady: false,
  queueImg: null,
  gridImg: null,
  boardImg: null,
  minoImg: null,
};

async function loadLayoutEngineAssets() {
  if (layoutAssets.loaded) return;
  layoutAssets.loaded = true;
  if (typeof window.api?.getLayoutAssets !== 'function') return;
  let assets = null;
  try {
    assets = await window.api.getLayoutAssets();
  } catch {
    return;
  }
  if (!assets || typeof assets !== 'object') return;
  const loadImg = (url) =>
    new Promise((resolve) => {
      if (!url) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  const jobs = [];
  if (assets.hunFont && typeof FontFace === 'function') {
    jobs.push(
      (async () => {
        try {
          const ff = new FontFace('HUN', `url(${assets.hunFont})`);
          await ff.load();
          document.fonts.add(ff);
          layoutAssets.fontReady = true;
        } catch { }
      })()
    );
  }
  jobs.push(loadImg(assets.queuePng).then((im) => { layoutAssets.queueImg = im; }));
  jobs.push(loadImg(assets.gridPng).then((im) => { layoutAssets.gridImg = im; }));
  jobs.push(loadImg(assets.boardPng).then((im) => { layoutAssets.boardImg = im; }));
  jobs.push(loadImg(assets.minoPng).then((im) => { layoutAssets.minoImg = im; }));
  await Promise.all(jobs);
  if (usingBlankBoard()) {
    renderInstantBlankBoard();
    updateHudUi();
  }
}

// Exact TETR.IO Hc.tetrio.colors.base palette + tetrio.png column indices
const BLANK_PIECE_SHAPES = {
  z: { color: '#ce5259', col: 0, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  l: { color: '#ce8152', col: 1, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] },
  o: { color: '#cec552', col: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  s: { color: '#80ce52', col: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
  i: { color: '#52ceac', col: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
  j: { color: '#6652ce', col: 5, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
  t: { color: '#c352ce', col: 6, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
};

// PixiJS NineSlicePlane equivalent: draws (sx, sy, sw, sh) from img into (dx, dy, dw, dh) with corner slices scaled by texScale
function drawNineSlice(ctx, img, sx, sy, sw, sh, slices, dx, dy, dw, dh, texScale) {
  const [sl, st, sr, sb] = slices;
  const dl = Math.min(dw * 0.49, sl * texScale);
  const dt = Math.min(dh * 0.49, st * texScale);
  const dr = Math.min(dw * 0.49, sr * texScale);
  const db = Math.min(dh * 0.49, sb * texScale);
  const smw = Math.max(0, sw - sl - sr);
  const smh = Math.max(0, sh - st - sb);
  const dmw = Math.max(0, dw - dl - dr);
  const dmh = Math.max(0, dh - dt - db);
  const blit = (ax, ay, aw, ah, bx, by, bw, bh) => {
    if (aw <= 0 || ah <= 0 || bw <= 0 || bh <= 0) return;
    ctx.drawImage(img, ax, ay, aw, ah, bx, by, bw, bh);
  };
  // Top row
  blit(sx, sy, sl, st, dx, dy, dl, dt);
  blit(sx + sl, sy, smw, st, dx + dl, dy, dmw, dt);
  blit(sx + sw - sr, sy, sr, st, dx + dw - dr, dy, dr, dt);
  // Middle row
  blit(sx, sy + st, sl, smh, dx, dy + dt, dl, dmh);
  blit(sx + sl, sy + st, smw, smh, dx + dl, dy + dt, dmw, dmh);
  blit(sx + sw - sr, sy + st, sr, smh, dx + dw - dr, dy + dt, dr, dmh);
  // Bottom row
  blit(sx, sy + sh - sb, sl, sb, dx, dy + dh - db, dl, db);
  blit(sx + sl, sy + sh - sb, smw, sb, dx + dl, dy + dh - db, dmw, db);
  blit(sx + sw - sr, sy + sh - sb, sr, sb, dx + dw - dr, dy + dh - db, dr, db);
}

function renderInstantBlankBoard() {
  if (!hudBlankCanvas) return;
  const ctx = hudBlankCanvas.getContext('2d');
  if (!ctx) return;

  const W = 1920;
  const H = 1080;
  const is2P = Boolean(hudPreview2P);
  const hud = getHudLayout(true);
  const elsShared = hud?.elements || {};
  const elsP1 = hud?.elementsP1 || {};
  const elsP2 = hud?.elementsP2 || {};
  const getEl = (bIdx, key) => {
    const perBoard = bIdx === 0 ? elsP1 : elsP2;
    const raw = Object.prototype.hasOwnProperty.call(perBoard, key)
      ? perBoard[key]
      : elsShared[key];
    return {
      visible: raw ? raw.visible !== false : true,
      dx: Number(raw?.dx) || 0,
      dy: Number(raw?.dy) || 0,
      scale: Math.max(0.4, Math.min(2.0, Number(raw?.scale) || 1)),
      opacity: raw && Number.isFinite(Number(raw.opacity)) ? Math.max(0, Math.min(1, Number(raw.opacity))) : 1,
    };
  };

  const bgOp = Math.max(0, Math.min(1, (Number(bgOpacityRange?.value) ?? 85) / 100));
  const boardOp = Math.max(0, Math.min(1, (Number(boardOpacityRange?.value) ?? 85) / 100));
  const gridOp = Math.max(0, Math.min(1, (Number(gridOpacityRange?.value) ?? 15) / 100));
  const zoom = Math.max(0.5, Math.min(1.3, (Number(boardSizeRange?.value) || 100) / 100));
  const b1Dx = Number(hud?.board?.dx) || 0;
  const b1Dy = Number(hud?.board?.dy) || 0;
  const b1Sc = Math.max(0.5, Math.min(1.5, Number(hud?.board?.scale) || 1));
  const b2Dx = is2P && !hudBoardLinked ? (Number(hud?.board2?.dx) || 0) : b1Dx;
  const b2Dy = is2P && !hudBoardLinked ? (Number(hud?.board2?.dy) || 0) : b1Dy;
  const b2Sc = is2P && !hudBoardLinked ? Math.max(0.5, Math.min(1.5, Number(hud?.board2?.scale) || 1)) : b1Sc;

  // TETR.IO uses HUN font throughout (loaded from cached hun2.ttf)
  const HUN_FONT = layoutAssets.fontReady ? 'HUN, "Segoe UI", sans-serif' : '"Segoe UI", Inter, system-ui, sans-serif';
  // Exact TETR.IO board-local constants: Mc.x = 30, well = 300x600, Fn(e) = e * (30/92)
  const FN = 30 / 92;
  const BASE_S = 1.15; // Verified 1:1 against real TETR.IO 1920x1080 output (600 * 1.15 = 690px)

  // 1. Pure black canvas background
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  const drawMino = (x, y, sz, pieceKey) => {
    const def = BLANK_PIECE_SHAPES[pieceKey];
    if (!def) return;
    if (layoutAssets.minoImg && layoutAssets.minoImg.naturalWidth > 0) {
      const mImg = layoutAssets.minoImg;
      const cellPx = Math.floor(mImg.naturalHeight / 2) || Math.floor(mImg.naturalWidth / 12);
      if (cellPx > 0) {
        ctx.drawImage(mImg, def.col * cellPx, 0, cellPx, cellPx, x, y, sz, sz);
        return;
      }
    }
    // Faithful TETR.IO simple mino block shading
    ctx.fillStyle = def.color;
    ctx.fillRect(x, y, sz, sz);
    const bevel = Math.max(2, sz * 0.14);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x, y, sz, bevel);
    ctx.fillRect(x, y, bevel, sz);
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(x, y + sz - bevel, sz, bevel);
    ctx.fillRect(x + sz - bevel, y, bevel, sz);
  };

  const drawMiniPiece = (pieceKey, cx, cy, cellSz) => {
    const def = BLANK_PIECE_SHAPES[pieceKey];
    if (!def) return;
    let minX = 99, maxX = -99, minY = 99, maxY = -99;
    for (const [px, py] of def.cells) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const pw = (maxX - minX + 1) * cellSz;
    const ph = (maxY - minY + 1) * cellSz;
    const ox = cx - pw / 2;
    const oy = cy - ph / 2;
    for (const [px, py] of def.cells) {
      drawMino(ox + (px - minX) * cellSz, oy + (py - minY) * cellSz, cellSz, pieceKey);
    }
  };

  // Draw TETR.IO-style counter value with main digits + smaller muted suffix (\f3)
  const drawCounterText = (title, main, sub, x, y, side, sc, alpha) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowOffsetY = 2 * sc;
    ctx.shadowBlur = 4 * sc;

    // Title: fontSize 20, weight 500
    ctx.font = `500 ${20 * sc}px ${HUN_FONT}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.textAlign = side === 'left' ? 'right' : 'left';
    ctx.fillText(title, x, y);
    const titleW = ctx.measureText(title).width;

    // Value: fontSize 38, weight 600 at y + 23
    const valY = y + 23 * sc;
    const mainFont = `600 ${38 * sc}px ${HUN_FONT}`;
    const subFont = `500 ${22 * sc}px ${HUN_FONT}`;
    ctx.font = mainFont;
    const mainW = ctx.measureText(main).width;
    ctx.font = subFont;
    const subW = sub ? ctx.measureText(sub).width : 0;
    const totalValW = mainW + subW;
    const valLeft = side === 'left' ? x - totalValW : x;

    ctx.textAlign = 'left';
    ctx.font = mainFont;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(main, valLeft, valY);
    if (sub) {
      ctx.font = subFont;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.fillText(sub, valLeft + mainW, valY + 13 * sc);
    }
    ctx.restore();
    return { w: Math.max(titleW, totalValW) + 8 * sc, h: 64 * sc };
  };

  const inspectorBoxes = [];
  const activeSet = new Set();
  const elementBounds = {};

  // Exact TETR.IO 1P & 2P holder centers at 1920x1080 (including export-runner boardShift)
  const boardCenters = is2P
    ? [{ cx: 592, cy: 543 }, { cx: 1324, cy: 543 }]
    : [{ cx: 960, cy: 496 }];

  const pushBox = (bIdx, key, tag, category, x, y, w, h, scaleRef) => {
    if (key !== 'board' && key !== 'board2') activeSet.add(key);
    const entry = {
      id: `b${bIdx}:${key}:${tag}`,
      boardIndex: bIdx,
      key,
      tag,
      category,
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
      cx: x + w / 2,
      cy: y + h / 2,
      dxPer1080: 1 / Math.max(0.25, scaleRef || BASE_S),
      dyPer1080: 1 / Math.max(0.25, scaleRef || BASE_S),
    };
    inspectorBoxes.push(entry);
    if (bIdx === 0 && key !== 'board' && key !== 'board2' && !elementBounds[key]) {
      elementBounds[key] = entry;
    }
  };

  boardCenters.forEach((bc, bIdx) => {
    const bDx = bIdx === 1 ? b2Dx : b1Dx;
    const bDy = bIdx === 1 ? b2Dy : b1Dy;
    const bSc = bIdx === 1 ? b2Sc : b1Sc;
    const S = BASE_S * zoom * bSc;
    const TEX_S = FN * S;
    const wellW = 300 * S;
    const wellH = 600 * S;
    const wellX = bc.cx - wellW / 2 + bDx;
    const wellY = bc.cy - wellH / 2 + bDy;

    // Exact lp.generic.ns.boardsides math: barWidth = 20, barWidthOffset = 9 * FN
    const barW = 20;
    const barOff = 9 * FN;
    const hasBar1 = is2P;
    const hasBar2 = !is2P;
    const leftSideX = wellX - (hasBar1 ? (barW + barOff) * S : 0);
    const rightSideX = wellX + (300 + (hasBar2 ? (barW + barOff) : 0)) * S;

    // A. Well background + exact TETR.IO 10x20 grid.png + exact border
    ctx.save();
    // Dark well backdrop (lp.generic.ns.background)
    if (boardOp > 0.005) {
      ctx.fillStyle = `rgba(0, 0, 0, ${boardOp.toFixed(3)})`;
      ctx.fillRect(wellX - 1 * S, wellY, wellW + 2 * S, wellH + 1 * S);
    }

    // Exact lp.generic.ns.grid (tiles 184x184 from grid.png into 60x60 board-unit blocks)
    if (gridOp > 0.005) {
      ctx.save();
      ctx.globalAlpha = gridOp;
      if (layoutAssets.gridImg && layoutAssets.gridImg.naturalWidth >= 562) {
        const gImg = layoutAssets.gridImg;
        const tileW = 60 * S;
        const tileH = 60 * S;
        for (let row = 0; row < 10; row++) {
          const sy = row === 0 ? 2 : row === 9 ? 378 : 190;
          for (let col = 0; col < 5; col++) {
            const sx = col === 0 ? 2 : col === 4 ? 378 : 190;
            ctx.drawImage(gImg, sx, sy, 184, 184, wellX + col * tileW, wellY + row * tileH, tileW, tileH);
          }
        }
      } else {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = Math.max(1, S);
        ctx.beginPath();
        for (let c = 1; c < 10; c++) {
          ctx.moveTo(wellX + c * 30 * S, wellY);
          ctx.lineTo(wellX + c * 30 * S, wellY + wellH);
        }
        for (let r = 1; r < 20; r++) {
          ctx.moveTo(wellX, wellY + r * 30 * S);
          ctx.lineTo(wellX + wellW, wellY + r * 30 * S);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Exact lp.generic.ns.border (rect(111,2,27,18), slices [9,0,9,9], offsets [9,0,9,9])
    const bOut = 9 * TEX_S;
    if (layoutAssets.boardImg && layoutAssets.boardImg.naturalWidth > 0) {
      drawNineSlice(
        ctx, layoutAssets.boardImg, 111, 2, 27, 18, [11, 0, 11, 11],
        wellX - bOut, wellY, wellW + bOut * 2, wellH + bOut, TEX_S
      );
    } else {
      ctx.strokeStyle = 'rgba(218, 224, 232, 0.92)';
      ctx.lineWidth = Math.max(2, bOut);
      ctx.beginPath();
      ctx.moveTo(wellX - bOut / 2, wellY);
      ctx.lineTo(wellX - bOut / 2, wellY + wellH + bOut / 2);
      ctx.lineTo(wellX + wellW + bOut / 2, wellY + wellH + bOut / 2);
      ctx.lineTo(wellX + wellW + bOut / 2, wellY);
      ctx.stroke();
    }
    ctx.restore();

    pushBox(bIdx, bIdx === 1 ? 'board2' : 'board', `board[${bIdx}].well`, 'board', wellX - bOut, wellY, wellW + bOut * 2, wellH + bOut, S);

    // A2. Replay Tag (exact lp.generic.ns.replaytag: queue.png rect(2, 294, 396, 77), anchor [1,0], pos (300, 15))
    const repCfg = getEl(bIdx, 'replayTag');
    activeSet.add('replayTag');
    if (repCfg.visible && repCfg.opacity > 0.01) {
      const rw = 396 * TEX_S * repCfg.scale;
      const rh = 77 * TEX_S * repCfg.scale;
      const rx = wellX + wellW - rw + repCfg.dx * S;
      const ry = wellY + 15 * S + repCfg.dy * S;
      ctx.save();
      ctx.globalAlpha = repCfg.opacity;
      if (layoutAssets.queueImg && layoutAssets.queueImg.naturalWidth >= 398) {
        ctx.drawImage(layoutAssets.queueImg, 2, 294, 396, 77, rx, ry, rw, rh);
      } else {
        ctx.fillStyle = 'rgba(220, 226, 236, 0.85)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.fillStyle = '#000';
        ctx.font = `700 ${16 * S * repCfg.scale}px ${HUN_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('REPLAY', rx + rw / 2, ry + rh / 2);
      }
      ctx.restore();
      pushBox(bIdx, 'replayTag', `board[${bIdx}].replaytag`, 'hud', rx, ry, rw, rh, S);
    }

    // B. Separate Garbage Bar (bar1 in 2P) / Progress Bar (bar2 in 1P)
    const barKey = hasBar1 ? 'garbageBar' : 'progressBar';
    const barsCfg = getEl(bIdx, barKey);
    activeSet.add(barKey);
    if (barsCfg.visible && barsCfg.opacity > 0.01) {
      const bw = barW * S * barsCfg.scale;
      const bh = wellH * barsCfg.scale;
      const bx0 = hasBar1
        ? wellX - (barW + barOff) * S
        : wellX + (300 + barOff) * S;
      const bx = bx0 + barsCfg.dx * S;
      const by = wellY + barsCfg.dy * S;
      const bPad = 9 * TEX_S * barsCfg.scale;
      ctx.save();
      ctx.globalAlpha = barsCfg.opacity;
      if (boardOp > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${(boardOp * 0.9).toFixed(3)})`;
        ctx.fillRect(bx, by, bw, bh);
      }
      const fillH = bh * (hasBar1 ? 0.16 : 0.28);
      ctx.fillStyle = hasBar1 ? '#ff2a00' : '#ffcf00';
      ctx.fillRect(bx + 2 * S, by + bh - fillH, Math.max(2, bw - 4 * S), fillH);
      if (layoutAssets.boardImg && layoutAssets.boardImg.naturalWidth > 0) {
        const srcX = hasBar1 ? 142 : 173;
        drawNineSlice(
          ctx, layoutAssets.boardImg, srcX, 2, 27, 18, [11, 0, 11, 11],
          bx - bPad, by, bw + bPad * 2, bh + bPad, TEX_S * barsCfg.scale
        );
      } else {
        ctx.strokeStyle = 'rgba(218, 224, 232, 0.88)';
        ctx.lineWidth = Math.max(1.5, bPad);
        ctx.beginPath();
        ctx.moveTo(bx - bPad / 2, by);
        ctx.lineTo(bx - bPad / 2, by + bh + bPad / 2);
        ctx.lineTo(bx + bw + bPad / 2, by + bh + bPad / 2);
        ctx.lineTo(bx + bw + bPad / 2, by);
        ctx.stroke();
      }
      ctx.restore();
      pushBox(bIdx, barKey, `board[${bIdx}].${hasBar1 ? 'garbagebar' : 'progressbar'}`, 'bars', bx - bPad, by, bw + bPad * 2, bh + bPad, S);
    }

    // C. Hold Box (exact lp.generic.ns.hold: queue.png rect(2, 148, 474, 142), slices [180,82,50,50], 156x118 board units)
    const holdCfg = getEl(bIdx, 'hold');
    activeSet.add('hold');
    if (holdCfg.visible && holdCfg.opacity > 0.01) {
      const hw = 156 * S * holdCfg.scale;
      const hh = 118 * S * holdCfg.scale;
      const hx = leftSideX - 156 * S + holdCfg.dx * S;
      const hy = wellY + holdCfg.dy * S;
      ctx.save();
      ctx.globalAlpha = holdCfg.opacity;
      if (boardOp > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${(boardOp * 0.85).toFixed(3)})`;
        ctx.fillRect(hx + 2 * S, hy + 26 * S * holdCfg.scale, hw - 4 * S, hh - 28 * S * holdCfg.scale);
      }
      if (layoutAssets.queueImg && layoutAssets.queueImg.naturalWidth >= 476) {
        drawNineSlice(
          ctx, layoutAssets.queueImg, 2, 148, 474, 142, [182, 84, 52, 52],
          hx, hy, hw, hh, TEX_S * holdCfg.scale
        );
      } else {
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(hx, hy, hw, 26 * S * holdCfg.scale);
        ctx.fillStyle = '#000';
        ctx.font = `700 ${18 * S * holdCfg.scale}px ${HUN_FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('HOLD', hx + 8 * S * holdCfg.scale, hy + 14 * S * holdCfg.scale);
        ctx.strokeStyle = '#e5e7eb';
        ctx.lineWidth = Math.max(1.5, 2.5 * S * holdCfg.scale);
        ctx.strokeRect(hx, hy, hw, hh);
      }
      ctx.restore();
      pushBox(bIdx, 'hold', `board[${bIdx}].hold`, 'pieces', hx, hy, hw, hh, S);
    }

    // D. Next Queue (exact lp.generic.ns.next: queue.png rect(2, 2, 474, 142), slices [180,82,50,50], 156x478 board units)
    const nextCfg = getEl(bIdx, 'next');
    activeSet.add('next');
    if (nextCfg.visible && nextCfg.opacity > 0.01) {
      const nw = 156 * S * nextCfg.scale;
      const nh = 478 * S * nextCfg.scale;
      const nx = rightSideX + nextCfg.dx * S;
      const ny = wellY + nextCfg.dy * S;
      ctx.save();
      ctx.globalAlpha = nextCfg.opacity;
      if (boardOp > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${(boardOp * 0.85).toFixed(3)})`;
        ctx.fillRect(nx + 2 * S, ny + 26 * S * nextCfg.scale, nw - 4 * S, nh - 28 * S * nextCfg.scale);
      }
      if (layoutAssets.queueImg && layoutAssets.queueImg.naturalWidth >= 476) {
        drawNineSlice(
          ctx, layoutAssets.queueImg, 2, 2, 474, 142, [182, 84, 52, 52],
          nx, ny, nw, nh, TEX_S * nextCfg.scale
        );
      } else {
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(nx, ny, nw, 26 * S * nextCfg.scale);
        ctx.fillStyle = '#000';
        ctx.font = `700 ${18 * S * nextCfg.scale}px ${HUN_FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('NEXT', nx + 8 * S * nextCfg.scale, ny + 14 * S * nextCfg.scale);
        ctx.strokeStyle = '#e5e7eb';
        ctx.lineWidth = Math.max(1.5, 2.5 * S * nextCfg.scale);
        ctx.strokeRect(nx, ny, nw, nh);
      }
      ctx.restore();
      pushBox(bIdx, 'next', `board[${bIdx}].next`, 'pieces', nx, ny, nw, nh, S);
    }

    // E. Separate Callouts on leftside (exact tetrio.js y coords: tspin=140, clear=170, b2b=220, combo=255)
    const calloutItems = [
      { key: 'tspin', text: 'T-SPIN', yLocal: 140, size: 30, color: '#d8b4fe', shadow: 'rgba(168,85,247,0.45)' },
      { key: 'clear', text: 'DOUBLE', yLocal: 170, size: 45, color: '#ffffff', shadow: 'rgba(0,0,0,0.85)' },
      { key: 'b2b', text: 'B 2 B   X   4', yLocal: 220, size: 22, color: '#00ffa8', shadow: 'rgba(0,255,168,0.45)' },
      { key: 'combo', text: '2 COMBO', yLocal: 255, size: 60, color: '#ffffff', shadow: 'rgba(0,0,0,0.85)' },
    ];
    for (const item of calloutItems) {
      activeSet.add(item.key);
      const cfg = getEl(bIdx, item.key);
      if (!cfg.visible || cfg.opacity <= 0.01) continue;
      const sc = S * cfg.scale;
      const ax = leftSideX - 10 * S + cfg.dx * S;
      const ay = wellY + item.yLocal * S + cfg.dy * S;
      ctx.save();
      ctx.globalAlpha = cfg.opacity;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = item.color;
      ctx.shadowColor = item.shadow;
      ctx.shadowBlur = 7 * sc;
      ctx.font = `600 ${item.size * sc}px ${HUN_FONT}`;
      const tw = ctx.measureText(item.text).width;
      ctx.fillText(item.text, ax, ay);
      ctx.restore();
      const bw = tw + 12 * sc;
      const bh = item.size * sc * 1.15;
      pushBox(bIdx, item.key, `board[${bIdx}].callout.${item.key}`, 'callouts', ax - bw + 6 * sc, ay - 2 * sc, bw, bh, S);
    }

    // F. Counters (exact lp.generic.ns.counter y positions: 545, 475, 405, 335 on leftside; 490 on rightside)
    const counterList = is2P
      ? [
          { key: 'pps', title: 'PIECES', main: bIdx === 0 ? '19' : '25', sub: bIdx === 0 ? ', 1.83/S' : ', 2.40/S', side: 'left', yLocal: 405 },
          { key: 'attack', title: 'ATTACK', main: bIdx === 0 ? '4' : '21', sub: bIdx === 0 ? ', 23.08/M' : ', 121.15/M', side: 'left', yLocal: 475 },
          { key: 'time', title: 'TIME', main: '0:10', sub: '.400', side: 'left', yLocal: 545 },
          { key: 'vs', title: 'VS SCORE', main: bIdx === 0 ? '38' : '201', sub: bIdx === 0 ? '.46' : '.92', side: 'right', yLocal: 490 },
        ]
      : [
          { key: 'inputs', title: 'INPUTS', main: '42', sub: ', 2.21/P', side: 'left', yLocal: 335 },
          { key: 'pps', title: 'PIECES', main: '19', sub: ', 2.15/S', side: 'left', yLocal: 405 },
          { key: 'lines', title: 'LINES', main: '8', sub: '/40', side: 'left', yLocal: 475 },
          { key: 'time', title: 'TIME', main: '0:08', sub: '.840', side: 'left', yLocal: 545 },
          { key: 'finesse', title: 'FINESSE', main: '100%', sub: ' 0F', side: 'right', yLocal: 490 },
        ];

    for (const c of counterList) {
      activeSet.add(c.key);
      const cfg = getEl(bIdx, c.key);
      if (!cfg.visible || cfg.opacity <= 0.01) continue;
      const sc = S * cfg.scale;
      const baseX = c.side === 'left' ? (leftSideX - 10 * S) : (rightSideX + 10 * S);
      const cxPos = baseX + cfg.dx * S;
      const cyPos = wellY + c.yLocal * S + cfg.dy * S;
      const dim = drawCounterText(c.title, c.main, c.sub, cxPos, cyPos, c.side, sc, cfg.opacity);
      const boxX = c.side === 'left' ? cxPos - dim.w + 4 * sc : cxPos - 4 * sc;
      pushBox(bIdx, c.key, `board[${bIdx}].${c.key}`, 'hud', boxX, cyPos - 2 * sc, dim.w, dim.h, S);
    }

    // G. Username nameplate (exact lp.generic.ns.username: bg y=610, h=26; text size 19 at y=615)
    const userCfg = getEl(bIdx, 'username');
    activeSet.add('username');
    if (userCfg.visible && userCfg.opacity > 0.01) {
      const sc = S * userCfg.scale;
      const uw = 300 * sc;
      const uh = 26 * sc;
      const ux = wellX + wellW / 2 - uw / 2 + userCfg.dx * S;
      const uy = wellY + 610 * S + userCfg.dy * S;
      ctx.save();
      ctx.globalAlpha = userCfg.opacity;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(ux, uy, uw, uh);
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${19 * sc}px ${HUN_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(bIdx === 0 ? 'PLAYER 1' : 'PLAYER 2', ux + uw / 2, uy + 4 * sc);
      ctx.restore();
      pushBox(bIdx, 'username', `board[${bIdx}].username`, 'hud', ux, uy, uw, uh, S);
    }
  });

  // H. Exact drawMatchScoreboard from export-runner.js (HUN font, exact TETR.IO gradients & score boxes)
  if (is2P && scoreboardCheck?.checked && !scoreboardCheck?.disabled) {
    const sbDx = Number(hud?.scoreboard?.dx) || 0;
    const sbDy = Number(hud?.scoreboard?.dy) || 0;
    const sbSc = Math.max(0.5, Math.min(1.5, Number(hud?.scoreboard?.scale) || 1));
    const k = sbSc;
    const cx = W / 2 + sbDx;
    const top = 16 + sbDy;
    const radius = 4;
    const titleH = 22 * k;
    const rowH = 40 * k;
    const plateW = 176 * k;
    const sepW = 30 * k;
    const fullW = plateW * 2 + sepW;
    const left = cx - fullW / 2;

    const rr = (x, y, w, h, r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    };

    ctx.save();
    ctx.textBaseline = 'middle';
    rr(left, top, fullW, titleH, [radius, radius, 0, 0], 'rgba(0, 0, 0, 0.6)');
    ctx.font = `400 ${16 * k}px ${HUN_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillText('TETRA LEAGUE FT5', cx, top + titleH / 2 + 1);

    const ry = top + titleH;
    // Left (blue) plate
    const gL = ctx.createLinearGradient(left + plateW, 0, left, 0);
    gL.addColorStop(0, 'rgba(0, 45, 128, 0.85)');
    gL.addColorStop(1, 'rgba(0, 90, 255, 0.35)');
    rr(left, ry, plateW, rowH, [0, 0, 0, radius], gL);
    // Left score box
    const boxW = 36 * k;
    rr(left + plateW - boxW, ry, boxW, rowH, 0, 'rgba(0, 90, 255, 0.92)');

    // Center divider
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(cx - sepW / 2, ry, sepW, rowH);

    // Right (red) plate
    const rx = cx + sepW / 2;
    const gR = ctx.createLinearGradient(rx, 0, rx + plateW, 0);
    gR.addColorStop(0, 'rgba(128, 0, 0, 0.85)');
    gR.addColorStop(1, 'rgba(255, 0, 0, 0.35)');
    rr(rx, ry, plateW, rowH, [0, 0, radius, 0], gR);
    // Right score box
    rr(rx, ry, boxW, rowH, 0, 'rgba(255, 0, 0, 0.92)');

    // Names & scores
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 ${17 * k}px ${HUN_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText('PLAYER 1', left + plateW - boxW - 10 * k, ry + rowH / 2 + 1);
    ctx.textAlign = 'left';
    ctx.fillText('PLAYER 2', rx + boxW + 10 * k, ry + rowH / 2 + 1);

    ctx.font = `900 ${32 * k}px ${HUN_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('0', left + plateW - boxW / 2, ry + rowH / 2 + 2);
    ctx.fillText('0', rx + boxW / 2, ry + rowH / 2 + 2);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = `700 ${20 * k}px ${HUN_FONT}`;
    ctx.fillText('-', cx, ry + rowH / 2);
    ctx.restore();
  }

  // I. Profile Cards Preview (TETR.IO .tetra_modal style)
  if (profileCheck?.checked) {
    const drawBlankProfile = (cfg, side, isTwo) => {
      const op = cfg && Number.isFinite(Number(cfg.opacity)) ? Math.max(0, Math.min(1, Number(cfg.opacity))) : 1;
      if (op <= 0.01) return;
      const sc = Math.max(0.5, Math.min(1.5, Number(cfg?.scale) || 1));
      const dx = Number(cfg?.dx) || 0;
      const dy = Number(cfg?.dy) || 0;
      const w = (isTwo ? 640 : 740) * sc;
      const h = (isTwo ? 240 : 280) * sc;
      const cy = H - 28 - h / 2 + dy;
      const cx = (isTwo ? (side === 0 ? 32 + w / 2 : W - 32 - w / 2) : W / 2) + dx;
      const x = cx - w / 2;
      const y = cy - h / 2;
      ctx.save();
      ctx.globalAlpha = op;
      ctx.fillStyle = 'rgba(18, 20, 28, 0.88)';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 6 * sc);
      ctx.fill();
      const av = 92 * sc;
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.roundRect(x + 22 * sc, y + 22 * sc, av, av, 5 * sc);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${32 * sc}px ${HUN_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(side === 0 ? 'PLAYER 1' : 'PLAYER 2', x + 22 * sc + av + 18 * sc, y + 26 * sc);
      ctx.restore();
    };
    drawBlankProfile(hud?.profile, 0, is2P);
    if (is2P) drawBlankProfile(hud?.profile2, 1, true);
  }

  // J. Exact drawNowPlayingToast from export-runner.js (HUN font + \u01FF music note glyph)
  if (nowPlayingCheck?.checked && !nowPlayingCheck?.disabled) {
    const npDx = Number(hud?.nowPlaying?.dx) || 0;
    const npDy = Number(hud?.nowPlaying?.dy) || 0;
    const npSc = Math.max(0.5, Math.min(1.5, Number(hud?.nowPlaying?.scale) || 1));
    const cx = W / 2 + npDx;
    const y = is2P ? (H - 72 + npDy) : (56 + npDy);
    const fontPx = 24 * npSc;
    const icon = layoutAssets.fontReady ? '\u01FF' : '♪';
    const text = 'NOW PLAYING - TETR.IO BGM';
    ctx.save();
    ctx.font = `400 ${fontPx}px ${HUN_FONT}`;
    ctx.textBaseline = is2P ? 'bottom' : 'top';
    ctx.shadowColor = '#000000';
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.shadowBlur = 4;
    const iconW = ctx.measureText(icon).width;
    const iconGap = 0.25 * fontPx;
    const textW = ctx.measureText(text).width;
    const startX = cx - (iconW + iconGap + textW) / 2;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillText(icon, startX, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, startX + iconW + iconGap, y);
    ctx.restore();
  }

  // Sync live Inspector state so bounding boxes lock 1:1 with zero lag!
  hudSnapState.hasImage = true;
  hudSnapState.ready = true;
  hudSnapState.activeElements = activeSet;
  hudSnapState.elementBounds = elementBounds;
  hudSnapState.inspectorBoxes = inspectorBoxes;
  hudBlankCanvas.classList.remove('hidden');
  hudEnginePreview?.classList.add('hidden');
  hudStage?.classList.add('has-live-engine');
  setHudPlaceholder('', '', false);
  setHudBadge(layoutAssets.fontReady ? 'TETR.IO 1:1 · 60FPS' : 'INSTANT 60FPS', 'is-live');
}

function isHudTabActive() {
  return Boolean(document.getElementById('tab-hud')?.classList.contains('active'));
}

function setHudBadge(label, cls = '') {
  if (!hudEngineBadge) return;
  hudEngineBadge.textContent = label;
  hudEngineBadge.classList.remove('is-live', 'is-busy', 'is-err');
  if (cls) hudEngineBadge.classList.add(cls);
}

function setHudPlaceholder(title, sub, visible) {
  if (!hudEnginePlaceholder) return;
  if (hudPlaceholderTitle && title !== undefined) hudPlaceholderTitle.textContent = title;
  if (hudPlaceholderSub && sub !== undefined) hudPlaceholderSub.textContent = sub;
  hudEnginePlaceholder.classList.toggle('hidden', !visible);
}

function pickHudSnapTime(info, shuffle = false) {
  if (!info) {
    hudSnapState.round = 1;
    hudSnapState.startSec = 0;
    return;
  }
  const rounds = info.singleplayer ? 1 : Math.max(1, Number(info.roundCount) || 1);
  const round = shuffle && rounds > 1 ? 1 + Math.floor(Math.random() * rounds) : 1;
  const durs = Array.isArray(info.roundDurations) ? info.roundDurations : [];
  const dur = Math.max(3, Number(durs[round - 1]) || Number(info.estimatedSeconds) || 20);
  const minT = Math.min(2.5, dur * 0.2);
  const maxT = Math.max(minT + 0.5, dur - 2.0);
  const startSec = shuffle
    ? minT + Math.random() * Math.max(0.5, maxT - minT)
    : Math.min(8, Math.max(minT, dur * 0.25));
  hudSnapState.round = round;
  hudSnapState.startSec = Number(startSec.toFixed(2));
}

function onHudReplayLoaded(info) {
  hudSnapState.seq++;
  hudSnapState.ready = false;
  hudSnapState.error = '';
  pickHudSnapTime(info, false);
  if (info) {
    hudPreview2P = !info.singleplayer;
  }
  syncHudSourceBtns();
  if (usingBlankBoard()) {
    renderInstantBlankBoard();
    renderHudDetailTabs();
    updateHudUi();
    return;
  }
  hudSnapState.hasImage = false;
  hudSnapState.activeElements = new Set();
  hudSnapState.elementBounds = {};
  hudSnapState.inspectorBoxes = [];
  hudStage?.classList.remove('has-live-engine');
  hudBlankCanvas?.classList.add('hidden');
  hudEnginePreview?.classList.add('hidden');
  hudEnginePreview?.removeAttribute('src');
  setHudBadge('IDLE');
  setHudPlaceholder(
    'Replay preview ready',
    'Switch to Layout tab or adjust controls to render directly from the engine.',
    true
  );
  renderHudDetailTabs();
  updateHudUi();
}

function resetHudSnapshotForRender() {
  clearTimeout(hudSnapState.timer);
  hudSnapState.timer = null;
  hudSnapState.running = false;
  hudSnapState.queuedAfterRun = false;
  hudSnapState.ready = false;
  hudSnapState.seq++;
}

function handleHudSnapProgress(data) {
  if (!hudSnapState.running || !isHudTabActive()) return false;
  if (data?.stage) {
    const pct = typeof data.progress === 'number' ? ` · ${Math.round(Math.max(0, Math.min(1, data.progress)) * 100)}%` : '';
    setHudBadge('LOADING', 'is-busy');
    if (!hudSnapState.hasImage) {
      setHudPlaceholder('Rendering live engine preview...', `${data.stage}${pct}`, true);
    }
  }
  return true;
}

function scheduleLayoutPreview(delayMs = 60) {
  if (usingBlankBoard()) {
    clearTimeout(hudSnapState.timer);
    hudSnapState.timer = null;
    renderInstantBlankBoard();
    renderHudDetailTabs();
    updateHudUi();
    return;
  }
  if (!isHudTabActive()) return;
  if (typeof window.api?.renderLayoutPreview !== 'function') return;
  if (hudSnapState.running) {
    hudSnapState.queuedAfterRun = true;
    return;
  }
  clearTimeout(hudSnapState.timer);
  hudSnapState.timer = setTimeout(() => {
    hudSnapState.timer = null;
    requestLayoutPreview();
  }, delayMs);
}

async function requestLayoutPreview() {
  clearTimeout(hudSnapState.timer);
  hudSnapState.timer = null;
  if (usingBlankBoard()) {
    renderInstantBlankBoard();
    renderHudDetailTabs();
    updateHudUi();
    return;
  }
  if (!isHudTabActive() || busy) return;
  if (typeof window.api?.renderLayoutPreview !== 'function') return;
  syncHudSourceBtns();
  const seq = ++hudSnapState.seq;
  hudSnapState.running = true;
  hudSnapState.queuedAfterRun = false;
  hudSnapState.error = '';
  clipEngineAlive = true;
  clearTimeout(clipIdleTimer);
  setHudBadge(hudSnapState.ready ? 'UPDATING' : 'RENDERING', 'is-busy');
  hudBlankCanvas?.classList.add('hidden');
  if (!hudSnapState.hasImage || hudEnginePreview?.classList.contains('hidden')) {
    setHudPlaceholder(
      'Rendering live engine preview...',
      `Round ${hudSnapState.round} · ${hudSnapState.startSec.toFixed(1)}s`,
      true
    );
  }
  try {
    const job = buildJobOptions();
    const res = await window.api.renderLayoutPreview({
      ...job,
      replayPath: selectedReplayPath,
      blankBoard: false,
      hudLayout: getHudLayout(true),
      clip: `${hudSnapState.round}:${hudSnapState.startSec.toFixed(2)}:0.2`,
    });
    if (seq !== hudSnapState.seq) return;
    hudSnapState.running = false;
    if (!res || res.superseded || !res.dataUrl) return;
    hudSnapState.ready = true;
    hudSnapState.hasImage = true;
    hudPreview2P = !res.singleplayer;
    syncHudSourceBtns();
    hudSnapState.activeElements = new Set(Array.isArray(res.activeElements) ? res.activeElements : []);
    hudSnapState.elementBounds = res.elementBounds && typeof res.elementBounds === 'object' ? res.elementBounds : {};
    hudSnapState.inspectorBoxes = Array.isArray(res.inspectorBoxes) ? res.inspectorBoxes : [];
    if (hudEnginePreview) {
      hudEnginePreview.src = res.dataUrl;
      hudEnginePreview.classList.remove('hidden');
    }
    hudBlankCanvas?.classList.add('hidden');
    hudStage?.classList.add('has-live-engine');
    setHudPlaceholder('', '', false);
    setHudBadge('ENGINE LIVE', 'is-live');
    renderHudDetailTabs();
    updateHudUi();
  } catch (err) {
    if (seq !== hudSnapState.seq) return;
    hudSnapState.running = false;
    const msg = err?.message || String(err);
    if (msg !== 'superseded') {
      hudSnapState.error = msg;
      setHudBadge('ERROR', 'is-err');
      setHudPlaceholder('Preview failed', msg.split('\n')[0], true);
    }
  } finally {
    if (seq === hudSnapState.seq) {
      armClipIdle();
      if (hudSnapState.queuedAfterRun && isHudTabActive() && !busy) {
        hudSnapState.queuedAfterRun = false;
        scheduleLayoutPreview(20);
      }
    }
  }
}

const hudGroups = {
  board: {
    x: document.getElementById('hudBoardXRange'),
    y: document.getElementById('hudBoardYRange'),
    s: document.getElementById('hudBoardScaleRange'),
    xv: document.getElementById('hudBoardXVal'),
    yv: document.getElementById('hudBoardYVal'),
    sv: document.getElementById('hudBoardScaleVal'),
    box: document.getElementById('hudBoxBoard'),
    meta: document.getElementById('hudBoxBoardMeta'),
    reset: document.getElementById('hudResetBoardBtn'),
    pos: (dx, dy, k) => {
      const liveB = hudSnapState.hasImage ? hudSnapState.elementBounds?.board : null;
      if (liveB && liveB.w > 0 && liveB.h > 0) return { cx: liveB.cx, cy: liveB.cy, w: liveB.w, h: liveB.h };
      const zoom = Math.max(0.5, Math.min(1.3, (Number(boardSizeRange?.value) || 100) / 100)) * (k || 1);
      const w = (hudPreview2P ? 1490 : 720) * zoom;
      const h = 800 * zoom;
      return { cx: 960 + dx, cy: 517 + dy, w, h };
    },
  },
  board2: {
    x: document.getElementById('hudBoard2XRange'),
    y: document.getElementById('hudBoard2YRange'),
    s: document.getElementById('hudBoard2ScaleRange'),
    xv: document.getElementById('hudBoard2XVal'),
    yv: document.getElementById('hudBoard2YVal'),
    sv: document.getElementById('hudBoard2ScaleVal'),
    pos: (dx, dy, k) => {
      const zoom = Math.max(0.5, Math.min(1.3, (Number(boardSizeRange?.value) || 100) / 100)) * (k || 1);
      return { cx: 1324 + dx, cy: 543 + dy, w: 345 * zoom, h: 690 * zoom };
    },
  },
  scoreboard: {
    x: document.getElementById('hudScoreboardXRange'),
    y: document.getElementById('hudScoreboardYRange'),
    s: document.getElementById('hudScoreboardScaleRange'),
    xv: document.getElementById('hudScoreboardXVal'),
    yv: document.getElementById('hudScoreboardYVal'),
    sv: document.getElementById('hudScoreboardScaleVal'),
    box: document.getElementById('hudBoxScoreboard'),
    meta: document.getElementById('hudBoxScoreboardMeta'),
    reset: document.getElementById('hudResetScoreboardBtn'),
    pos: (dx, dy, k) => {
      const w = 382 * k;
      const h = 62 * k;
      return { cx: 960 + dx, cy: 16 + dy + h / 2, w, h };
    },
  },
  profile: {
    x: document.getElementById('hudProfileXRange'),
    y: document.getElementById('hudProfileYRange'),
    s: document.getElementById('hudProfileScaleRange'),
    o: document.getElementById('hudProfileOpacityRange'),
    xv: document.getElementById('hudProfileXVal'),
    yv: document.getElementById('hudProfileYVal'),
    sv: document.getElementById('hudProfileScaleVal'),
    ov: document.getElementById('hudProfileOpacityVal'),
    box: document.getElementById('hudBoxProfile'),
    meta: document.getElementById('hudBoxProfileMeta'),
    reset: document.getElementById('hudResetProfileBtn'),
    pos: (dx, dy, k) => {
      const w = (hudPreview2P ? 640 : 740) * k;
      const h = (hudPreview2P ? 240 : 280) * k;
      const cy = 1080 - 28 - h / 2 + dy;
      return { cx: (hudPreview2P ? 32 + w / 2 : 960) + dx, cy, w, h };
    },
  },
  profile2: {
    x: document.getElementById('hudProfile2XRange'),
    y: document.getElementById('hudProfile2YRange'),
    s: document.getElementById('hudProfile2ScaleRange'),
    o: document.getElementById('hudProfile2OpacityRange'),
    xv: document.getElementById('hudProfile2XVal'),
    yv: document.getElementById('hudProfile2YVal'),
    sv: document.getElementById('hudProfile2ScaleVal'),
    ov: document.getElementById('hudProfile2OpacityVal'),
    box: document.getElementById('hudBoxProfile2'),
    meta: document.getElementById('hudBoxProfile2Meta'),
    pos: (dx, dy, k) => {
      const w = 640 * k;
      const h = 240 * k;
      const cy = 1080 - 28 - h / 2 + dy;
      return { cx: 1920 - 32 - w / 2 + dx, cy, w, h };
    },
  },
  nowPlaying: {
    x: document.getElementById('hudNowPlayingXRange'),
    y: document.getElementById('hudNowPlayingYRange'),
    s: document.getElementById('hudNowPlayingScaleRange'),
    xv: document.getElementById('hudNowPlayingXVal'),
    yv: document.getElementById('hudNowPlayingYVal'),
    sv: document.getElementById('hudNowPlayingScaleVal'),
    box: document.getElementById('hudBoxNowPlaying'),
    meta: document.getElementById('hudBoxNowPlayingMeta'),
    reset: document.getElementById('hudResetNowPlayingBtn'),
    pos: (dx, dy, k) => {
      const w = 460 * k;
      const h = 36 * k;
      const cy = hudPreview2P ? (1080 - 72 - h / 2 + dy) : (56 + h / 2 + dy);
      return { cx: 960 + dx, cy, w, h };
    },
  },
};

const hudBoardLinkBtn = document.getElementById('hudBoardLinkBtn');
const hudBoardLinkIcon = document.getElementById('hudBoardLinkIcon');
const hudBoard2Controls = document.getElementById('hudBoard2Controls');
let hudBoardLinked = true;

const hudProfileLinkBtn = document.getElementById('hudProfileLinkBtn');
const hudProfileLinkIcon = document.getElementById('hudProfileLinkIcon');
const hudProfile2Controls = document.getElementById('hudProfile2Controls');
let hudProfileLinked = false;

const CHAIN_LINKED_SVG = '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" y1="12" x2="16" y2="12"/>';
const CHAIN_BROKEN_SVG = '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 0 1 0 10h-2"/><line x1="8" y1="12" x2="10.5" y2="12"/><line x1="13.5" y1="12" x2="16" y2="12"/><line x1="11" y1="6" x2="13" y2="18"/>';

function syncBoardLinkBtn() {
  if (!hudBoardLinkBtn) return;
  if (hudBoardLinkIcon) {
    hudBoardLinkIcon.innerHTML = hudBoardLinked ? CHAIN_LINKED_SVG : CHAIN_BROKEN_SVG;
  }
  hudBoardLinkBtn.title = hudBoardLinked ? 'Move & scale P1 & P2 boards together (On)' : 'Move & scale P1 & P2 boards separately (Off)';
  hudBoardLinkBtn.classList.toggle('btn-primary', hudBoardLinked);
}

function syncProfileLinkBtn() {
  if (!hudProfileLinkBtn) return;
  if (hudProfileLinkIcon) {
    hudProfileLinkIcon.innerHTML = hudProfileLinked ? CHAIN_LINKED_SVG : CHAIN_BROKEN_SVG;
  }
  hudProfileLinkBtn.title = hudProfileLinked ? 'Move P1 & P2 together (On)' : 'Move P1 & P2 together (Off)';
  hudProfileLinkBtn.classList.toggle('btn-primary', hudProfileLinked);
}

function getHudLayout() {
  const read = (g) => {
    const opRaw = g.o ? Number(g.o.value) : 100;
    const opacity = Number.isFinite(opRaw) ? Math.max(0, Math.min(1, opRaw / 100)) : 1;
    return {
      dx: Number(g.x?.value) || 0,
      dy: Number(g.y?.value) || 0,
      scale: Math.max(0.5, Math.min(1.5, (Number(g.s?.value) || 100) / 100)),
      ...(g.o ? { opacity } : {}),
    };
  };
  const serializeStore = (store) => {
    const out = {};
    for (const d of BOARD_DETAIL_DEFS) {
      const st = store[d.key];
      if (isDetailModified(st)) {
        out[d.key] = {
          visible: st.visible !== false,
          dx: Math.round(Number(st.dx) || 0),
          dy: Math.round(Number(st.dy) || 0),
          scale: Math.max(0.4, Math.min(2.0, Number(st.scale) || 1)),
          opacity: Math.max(0, Math.min(1, Number(st.opacity ?? 1))),
        };
      }
    }
    return out;
  };
  const board1 = read(hudGroups.board);
  const board2 = hudBoardLinked ? { ...board1 } : read(hudGroups.board2);
  return {
    board: board1,
    board2,
    boardLinked: hudBoardLinked,
    scoreboard: read(hudGroups.scoreboard),
    profile: read(hudGroups.profile),
    profile2: read(hudGroups.profile2),
    nowPlaying: read(hudGroups.nowPlaying),
    profileLinked: hudProfileLinked,
    elements: serializeStore(hudElementsState),
    elementsP1: serializeStore(hudElementsP1State),
    elementsP2: serializeStore(hudElementsP2State),
  };
}

function saveHudLayout() {
  try {
    localStorage.setItem(HUD_STORAGE_KEY, JSON.stringify(getHudLayout(true)));
  } catch { }
}

function renderHudDetailTabs() {
  if (!hudDetailTabs) return;
  syncHudScopeBar();
  const store = getDetailStore();
  hudDetailTabs.innerHTML = '';
  for (const def of BOARD_DETAIL_DEFS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hud-detail-pill';
    btn.dataset.detailKey = def.key;
    const st = store[def.key] || defaultDetailEntry();
    const sharedSt = hudElementsState[def.key] || defaultDetailEntry();
    const eff = isDetailModified(st) ? st : sharedSt;
    if (def.key === hudSelectedDetail) btn.classList.add('is-selected');
    if (isDetailModified(st)) btn.classList.add('is-modified');
    if (eff.visible === false) btn.classList.add('is-hidden-el');
    if (hudSnapState.activeElements.has(def.key)) {
      const dot = document.createElement('span');
      dot.className = 'hud-detail-dot';
      dot.title = 'Active in preview';
      btn.appendChild(dot);
    }
    const labelSpan = document.createElement('span');
    labelSpan.textContent = def.label;
    btn.appendChild(labelSpan);
    btn.addEventListener('click', () => {
      hudSelectedDetail = hudSelectedDetail === def.key ? null : def.key;
      syncHudDetailEditor();
      renderHudDetailTabs();
      renderHudDetailOverlay();
    });
    hudDetailTabs.appendChild(btn);
  }
}

function syncHudDetailEditor() {
  syncHudScopeBar();
  const def = hudSelectedDetail ? BOARD_DETAIL_MAP[hudSelectedDetail] : null;
  const inputs = [hudDetailVisibleCheck, hudDetailXRange, hudDetailYRange, hudDetailScaleRange, hudDetailOpacityRange];
  if (!def) {
    if (hudDetailActiveName) {
      hudDetailActiveName.textContent = 'None';
      hudDetailActiveName.classList.add('is-empty');
    }
    if (hudDetailVisibleLabel) hudDetailVisibleLabel.textContent = 'Select an element above or click on the preview';
    if (hudDetailVisibleCheck) hudDetailVisibleCheck.checked = true;
    if (hudDetailXRange) hudDetailXRange.value = '0';
    if (hudDetailYRange) hudDetailYRange.value = '0';
    if (hudDetailScaleRange) hudDetailScaleRange.value = '100';
    if (hudDetailOpacityRange) hudDetailOpacityRange.value = '100';
    if (hudDetailXVal) hudDetailXVal.textContent = '0 px';
    if (hudDetailYVal) hudDetailYVal.textContent = '0 px';
    if (hudDetailScaleVal) hudDetailScaleVal.textContent = '100%';
    if (hudDetailOpacityVal) hudDetailOpacityVal.textContent = '100%';
    for (const inp of inputs) if (inp) inp.disabled = true;
    if (hudDetailResetBtn) hudDetailResetBtn.disabled = true;
    hudDetailControls?.classList.add('is-unselected');
    hudDetailControls?.classList.remove('is-hidden-detail');
    return;
  }
  for (const inp of inputs) if (inp) inp.disabled = false;
  if (hudDetailResetBtn) hudDetailResetBtn.disabled = false;
  hudDetailControls?.classList.remove('is-unselected');
  const store = getDetailStore();
  const own = store[def.key] || defaultDetailEntry();
  const st = (hudDetailScope !== 'both' && !isDetailModified(own))
    ? (hudElementsState[def.key] || own)
    : own;
  const scopeSuffix = hudDetailScope === 'p1' ? ' (P1)' : hudDetailScope === 'p2' ? ' (P2)' : '';
  if (hudDetailActiveName) {
    hudDetailActiveName.textContent = `${def.label}${scopeSuffix}`;
    hudDetailActiveName.classList.remove('is-empty');
  }
  if (hudDetailVisibleLabel) hudDetailVisibleLabel.textContent = `Show ${def.label}${scopeSuffix}`;
  if (hudDetailVisibleCheck) hudDetailVisibleCheck.checked = st.visible !== false;
  if (hudDetailXRange) hudDetailXRange.value = String(Math.round(Number(st.dx) || 0));
  if (hudDetailYRange) hudDetailYRange.value = String(Math.round(Number(st.dy) || 0));
  if (hudDetailScaleRange) hudDetailScaleRange.value = String(Math.round((Number(st.scale) || 1) * 100));
  if (hudDetailOpacityRange) hudDetailOpacityRange.value = String(Math.round((Number(st.opacity ?? 1)) * 100));
  if (hudDetailXVal) hudDetailXVal.textContent = `${Math.round(Number(st.dx) || 0)} px`;
  if (hudDetailYVal) hudDetailYVal.textContent = `${Math.round(Number(st.dy) || 0)} px`;
  if (hudDetailScaleVal) hudDetailScaleVal.textContent = `${Math.round((Number(st.scale) || 1) * 100)}%`;
  if (hudDetailOpacityVal) hudDetailOpacityVal.textContent = `${Math.round((Number(st.opacity ?? 1)) * 100)}%`;
  hudDetailControls?.classList.toggle('is-hidden-detail', st.visible === false);
}

function setHudInspectorPill(pillEl, label, x, y, w, h) {
  if (!pillEl) return;
  pillEl.textContent = '';
  const nameEl = document.createElement('span');
  nameEl.className = 'hud-tag-name';
  nameEl.textContent = label;
  const metaEl = document.createElement('span');
  metaEl.className = 'hud-tag-meta';
  metaEl.textContent = `${Math.round(x)}, ${Math.round(y)} · ${Math.round(w)}×${Math.round(h)}`;
  pillEl.appendChild(nameEl);
  pillEl.appendChild(metaEl);
}

function setHudStatusBar(info, fallbackCount = 0) {
  if (!hudInspectorCount) return;
  hudInspectorCount.textContent = '';
  if (info) {
    const dot = document.createElement('span');
    dot.className = `hud-status-dot hud-cat-${info.cat || 'hud'}`;
    const name = document.createElement('strong');
    name.textContent = info.label;
    const coords = document.createElement('code');
    coords.textContent = `${Math.round(info.x)}, ${Math.round(info.y)} · ${Math.round(info.w)}×${Math.round(info.h)} px`;
    hudInspectorCount.appendChild(dot);
    hudInspectorCount.appendChild(name);
    hudInspectorCount.appendChild(coords);
    return;
  }
  hudInspectorCount.textContent = `${fallbackCount} elements · Hover or drag any box`;
}

let hudLastBoxCount = 0;

function clearHudSnapGuides() {
  if (hudSnapGuides) hudSnapGuides.innerHTML = '';
}

function renderHudSnapGuides(guides) {
  if (!hudSnapGuides || !hudStage) return;
  hudSnapGuides.innerHTML = '';
  if (!guides || !guides.length) return;
  const rect = hudStage.getBoundingClientRect();
  const sx = (rect.width || 640) / 1920;
  const sy = (rect.height || 360) / 1080;
  for (const g of guides) {
    const line = document.createElement('div');
    line.className = `hud-snap-line ${g.axis === 'x' ? 'is-v' : 'is-h'}${g.isCenter ? ' is-center' : ''}`;
    if (g.axis === 'x') {
      line.style.left = `${g.pos * sx}px`;
      line.style.top = `${Math.max(0, g.start) * sy}px`;
      line.style.height = `${Math.max(2, (g.end - g.start) * sy)}px`;
    } else {
      line.style.top = `${g.pos * sy}px`;
      line.style.left = `${Math.max(0, g.start) * sx}px`;
      line.style.width = `${Math.max(2, (g.end - g.start) * sx)}px`;
    }
    hudSnapGuides.appendChild(line);
  }
}

function collectHudSnapTargets(excludeFn) {
  const targets = [];
  const boxes = Array.isArray(hudSnapState.inspectorBoxes) ? hudSnapState.inspectorBoxes : [];
  for (const b of boxes) {
    if (!b || !(b.w > 0 && b.h > 0)) continue;
    if (excludeFn && excludeFn(b)) continue;
    const isBoardWell = b.key === 'board' || b.key === 'board2';
    if (!isBoardWell) {
      const bIdx = Number(b.boardIndex) || 0;
      const perSt = bIdx === 1 ? hudElementsP2State[b.key] : hudElementsP1State[b.key];
      const effSt = isDetailModified(perSt) ? perSt : (hudElementsState[b.key] || defaultDetailEntry());
      if (effSt.visible === false) continue;
    }
    const l = b.cx - b.w / 2;
    const t = b.cy - b.h / 2;
    targets.push({ l, cx: b.cx, r: l + b.w, t, cy: b.cy, b: t + b.h });
  }
  for (const key of ['scoreboard', 'profile', 'profile2', 'nowPlaying']) {
    const g = hudGroups[key];
    if (!g?.box || g.box.classList.contains('hidden') || g.box.classList.contains('is-disabled')) continue;
    if (excludeFn && excludeFn({ key, id: `group:${key}` })) continue;
    const dx = Number(g.x?.value) || 0;
    const dy = Number(g.y?.value) || 0;
    const k = g.s ? (Number(g.s.value) || 100) / 100 : 1;
    const p = g.pos(dx, dy, k);
    targets.push({ l: p.cx - p.w / 2, cx: p.cx, r: p.cx + p.w / 2, t: p.cy - p.h / 2, cy: p.cy, b: p.cy + p.h / 2 });
  }
  return targets;
}

function computeHudSnap(dragRect, targets, threshold = 10) {
  let bestX = null;
  let bestY = null;
  const dragXPoints = [dragRect.l, dragRect.cx, dragRect.r];
  const dragYPoints = [dragRect.t, dragRect.cy, dragRect.b];

  const tryX = (val, tPos, startY, endY, isCenter = false) => {
    const diff = tPos - val;
    const abs = Math.abs(diff);
    if (abs <= threshold && (!bestX || abs < bestX.abs)) {
      bestX = { abs, adj: diff, pos: tPos, start: Math.min(dragRect.t, startY), end: Math.max(dragRect.b, endY), isCenter };
    }
  };
  const tryY = (val, tPos, startX, endX, isCenter = false) => {
    const diff = tPos - val;
    const abs = Math.abs(diff);
    if (abs <= threshold && (!bestY || abs < bestY.abs)) {
      bestY = { abs, adj: diff, pos: tPos, start: Math.min(dragRect.l, startX), end: Math.max(dragRect.r, endX), isCenter };
    }
  };

  // Stage centerlines
  for (const xVal of dragXPoints) tryX(xVal, 960, 0, 1080, true);
  for (const yVal of dragYPoints) tryY(yVal, 540, 0, 1920, true);

  // Align against every other visible element (left, center, right / top, center, bottom + edge-to-edge)
  for (const t of targets) {
    const tx = [t.l, t.cx, t.r];
    const ty = [t.t, t.cy, t.b];
    for (const dxp of dragXPoints) {
      for (const txp of tx) tryX(dxp, txp, t.t, t.b, false);
    }
    for (const dyp of dragYPoints) {
      for (const typ of ty) tryY(dyp, typ, t.l, t.r, false);
    }
  }

  const guides = [];
  if (bestX) {
    guides.push({ axis: 'x', pos: bestX.pos, start: bestX.start, end: bestX.end, isCenter: bestX.isCenter });
  }
  if (bestY) {
    guides.push({ axis: 'y', pos: bestY.pos, start: bestY.start, end: bestY.end, isCenter: bestY.isCenter });
  }
  return { adjX: bestX ? bestX.adj : 0, adjY: bestY ? bestY.adj : 0, guides };
}

function renderHudDetailOverlay() {
  if (!hudDetailOverlay || !hudStage || hudDraggingDetail) return;
  hudDetailOverlay.innerHTML = '';
  const boxes = Array.isArray(hudSnapState.inspectorBoxes) && hudSnapState.inspectorBoxes.length
    ? hudSnapState.inspectorBoxes
    : Object.entries(hudSnapState.elementBounds || {})
        .filter(([k]) => k !== 'board' && k !== 'board2')
        .map(([k, b]) => ({ ...b, key: k, tag: b.label || k, category: 'hud' }));
  let visibleCount = 0;
  if (!hudSnapState.hasImage || !boxes.length) {
    hudLastBoxCount = 0;
    setHudStatusBar(null, 0);
    return;
  }
  const rect = hudStage.getBoundingClientRect();
  const stageW = rect.width || 640;
  const stageH = rect.height || 360;
  const sx = stageW / 1920;
  const sy = stageH / 1080;
  let selectedStatus = null;

  for (const b of boxes) {
    if (!b || !(b.w > 0 && b.h > 0)) continue;
    const isBoardWell = b.key === 'board' || b.key === 'board2';
    const def = isBoardWell
      ? { key: b.key, label: b.key === 'board2' ? 'Board P2' : 'Board P1', short: 'Board' }
      : BOARD_DETAIL_MAP[b.key];
    if (!def) continue;
    const bIdx = Number(b.boardIndex) || 0;
    if (!isBoardWell) {
      const perSt = bIdx === 1 ? hudElementsP2State[b.key] : hudElementsP1State[b.key];
      const effSt = isDetailModified(perSt) ? perSt : (hudElementsState[b.key] || defaultDetailEntry());
      if (effSt.visible === false) continue;
    }
    visibleCount++;
    const cat = b.category || (isBoardWell ? 'board' : 'hud');
    const cleanLabel = isBoardWell
      ? (hudPreview2P ? (bIdx === 1 ? 'P2 · Board' : 'P1 · Board') : 'Board')
      : (hudPreview2P ? `P${bIdx + 1} · ${def.short}` : def.short);
    const bx = b.x ?? Math.round(b.cx - b.w / 2);
    const by = b.y ?? Math.round(b.cy - b.h / 2);
    const bw = Math.round(b.w);
    const bh = Math.round(b.h);

    const el = document.createElement('div');
    el.className = 'hud-detail-box';
    el.dataset.cat = cat;
    if (bx + bw > 1720) el.classList.add('tag-align-right');
    if (by < 44) el.classList.add('tag-below');
    const scopeMatches = hudDetailScope === 'both' || (hudDetailScope === 'p1' && bIdx === 0) || (hudDetailScope === 'p2' && bIdx === 1);
    const isSel = !isBoardWell && b.key === hudSelectedDetail && scopeMatches;
    if (isSel) {
      el.classList.add('is-selected');
      if (!selectedStatus) selectedStatus = { cat, label: cleanLabel, x: bx, y: by, w: bw, h: bh };
    }
    el.title = `Drag to move ${cleanLabel} (${bx}, ${by} · ${bw}×${bh})`;
    el.style.left = `${b.cx * sx}px`;
    el.style.top = `${b.cy * sy}px`;
    el.style.width = `${Math.max(18, b.w * sx)}px`;
    el.style.height = `${Math.max(14, b.h * sy)}px`;

    const tag = document.createElement('span');
    tag.className = 'hud-detail-box-tag';
    setHudInspectorPill(tag, cleanLabel, bx, by, bw, bh);
    el.appendChild(tag);

    el.addEventListener('pointerenter', () => {
      if (!hudDraggingDetail) setHudStatusBar({ cat, label: cleanLabel, x: bx, y: by, w: bw, h: bh });
    });
    el.addEventListener('pointerleave', () => {
      if (!hudDraggingDetail) setHudStatusBar(selectedStatus, hudLastBoxCount);
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !hudStage) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-selected', 'is-dragging');
      hudDraggingDetail = true;
      const startX = e.clientX;
      const startY = e.clientY;
      const initLeft = b.cx * sx;
      const initTop = b.cy * sy;
      const stRect = hudStage.getBoundingClientRect();
      const stageTo1080X = 1920 / Math.max(1, stRect.width);
      const stageTo1080Y = 1080 / Math.max(1, stRect.height);
      let moved = false;

      if (isBoardWell) {
        if (hudPreview2P && hudDetailScope !== 'both') {
          hudDetailScope = bIdx === 1 ? 'p2' : 'p1';
          hudLastSeparatePlayer = hudDetailScope;
          syncHudDetailEditor();
          renderHudDetailTabs();
        }
        const useB2 = b.key === 'board2' && hudPreview2P && !hudBoardLinked;
        const bg = useB2 ? hudGroups.board2 : hudGroups.board;
        const peer = hudBoardLinked && hudPreview2P ? (bg === hudGroups.board ? hudGroups.board2 : hudGroups.board) : null;
        const initDx = Number(bg.x?.value) || 0;
        const initDy = Number(bg.y?.value) || 0;
        const snapTargets = collectHudSnapTargets((cand) => {
          if (hudBoardLinked) return cand.boardIndex !== undefined;
          return cand.boardIndex === bIdx;
        });
        const onMove = (ev) => {
          let moveX1080 = (ev.clientX - startX) * stageTo1080X;
          let moveY1080 = (ev.clientY - startY) * stageTo1080Y;
          if (!ev.altKey) {
            const candL = bx + moveX1080;
            const candT = by + moveY1080;
            const snap = computeHudSnap(
              { l: candL, cx: candL + bw / 2, r: candL + bw, t: candT, cy: candT + bh / 2, b: candT + bh, w: bw, h: bh },
              snapTargets,
              10
            );
            moveX1080 += snap.adjX;
            moveY1080 += snap.adjY;
            renderHudSnapGuides(snap.guides);
          } else {
            clearHudSnapGuides();
          }
          const nx = Math.max(Number(bg.x.min), Math.min(Number(bg.x.max), Math.round((initDx + moveX1080) / 2) * 2));
          const ny = Math.max(Number(bg.y.min), Math.min(Number(bg.y.max), Math.round((initDy + moveY1080) / 2) * 2));
          const sxVal = String(Math.abs(nx) <= 8 ? 0 : nx);
          const syVal = String(Math.abs(ny) <= 8 ? 0 : ny);
          bg.x.value = sxVal;
          bg.y.value = syVal;
          if (peer) {
            if (peer.x) peer.x.value = sxVal;
            if (peer.y) peer.y.value = syVal;
          }
          const appliedX1080 = Number(sxVal) - initDx;
          const appliedY1080 = Number(syVal) - initDy;
          el.style.left = `${initLeft + appliedX1080 / stageTo1080X}px`;
          el.style.top = `${initTop + appliedY1080 / stageTo1080Y}px`;
          const liveX = bx + appliedX1080;
          const liveY = by + appliedY1080;
          setHudInspectorPill(tag, cleanLabel, liveX, liveY, bw, bh);
          setHudStatusBar({ cat, label: cleanLabel, x: liveX, y: liveY, w: bw, h: bh });
          moved = true;
          if (bg.xv) bg.xv.textContent = `${bg.x.value} px`;
          if (bg.yv) bg.yv.textContent = `${bg.y.value} px`;
          if (peer?.xv) peer.xv.textContent = `${peer.x.value} px`;
          if (peer?.yv) peer.yv.textContent = `${peer.y.value} px`;
          if (usingBlankBoard()) renderInstantBlankBoard();
          else if (hudSnapState.ready) scheduleLayoutPreview(45);
        };
        const onUp = () => {
          hudDraggingDetail = false;
          clearHudSnapGuides();
          el.classList.remove('is-dragging');
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', onUp);
          el.removeEventListener('pointercancel', onUp);
          if (moved) {
            saveHudLayout();
            scheduleLayoutPreview(10);
            clipState.dirtyForEngine = true;
          } else {
            renderHudDetailOverlay();
          }
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
        return;
      }

      hudSelectedDetail = b.key;
      if (hudPreview2P && hudDetailScope !== 'both') {
        hudDetailScope = bIdx === 1 ? 'p2' : 'p1';
        hudLastSeparatePlayer = hudDetailScope;
      }
      const targetStore = getDetailStore();
      if (hudDetailScope !== 'both' && !isDetailModified(targetStore[b.key])) {
        targetStore[b.key] = { ...(hudElementsState[b.key] || defaultDetailEntry()) };
      }
      syncHudDetailEditor();
      renderHudDetailTabs();
      const curSt = targetStore[b.key] || (targetStore[b.key] = defaultDetailEntry());
      const initDx = Number(curSt.dx) || 0;
      const initDy = Number(curSt.dy) || 0;
      const dxFactor = Number(b.dxPer1080) || 1;
      const dyFactor = Number(b.dyPer1080) || 1;
      const snapTargets = collectHudSnapTargets((cand) => {
        if (cand.id === b.id) return true;
        if (hudDetailScope === 'both' && cand.key === b.key) return true;
        return false;
      });

      const onMove = (ev) => {
        let moveX1080 = (ev.clientX - startX) * stageTo1080X;
        let moveY1080 = (ev.clientY - startY) * stageTo1080Y;
        if (!ev.altKey) {
          const candL = bx + moveX1080;
          const candT = by + moveY1080;
          const snap = computeHudSnap(
            { l: candL, cx: candL + bw / 2, r: candL + bw, t: candT, cy: candT + bh / 2, b: candT + bh, w: bw, h: bh },
            snapTargets,
            10
          );
          moveX1080 += snap.adjX;
          moveY1080 += snap.adjY;
          renderHudSnapGuides(snap.guides);
        } else {
          clearHudSnapGuides();
        }
        const rawDx = initDx + moveX1080 * dxFactor;
        const rawDy = initDy + moveY1080 * dyFactor;
        const minX = Number(hudDetailXRange?.min) || -1800;
        const maxX = Number(hudDetailXRange?.max) || 1800;
        const minY = Number(hudDetailYRange?.min) || -1080;
        const maxY = Number(hudDetailYRange?.max) || 1080;
        const clampedX = Math.max(minX, Math.min(maxX, Math.round(rawDx / 2) * 2));
        const clampedY = Math.max(minY, Math.min(maxY, Math.round(rawDy / 2) * 2));
        curSt.dx = Math.abs(clampedX) <= 4 ? 0 : clampedX;
        curSt.dy = Math.abs(clampedY) <= 4 ? 0 : clampedY;
        const appliedX1080 = (curSt.dx - initDx) / Math.max(0.01, dxFactor);
        const appliedY1080 = (curSt.dy - initDy) / Math.max(0.01, dyFactor);
        el.style.left = `${initLeft + appliedX1080 / stageTo1080X}px`;
        el.style.top = `${initTop + appliedY1080 / stageTo1080Y}px`;
        const liveX = bx + appliedX1080;
        const liveY = by + appliedY1080;
        setHudInspectorPill(tag, cleanLabel, liveX, liveY, bw, bh);
        setHudStatusBar({ cat, label: cleanLabel, x: liveX, y: liveY, w: bw, h: bh });
        moved = true;
        syncHudDetailEditor();
        if (usingBlankBoard()) renderInstantBlankBoard();
        else if (hudSnapState.ready) scheduleLayoutPreview(45);
      };
      const onUp = () => {
        hudDraggingDetail = false;
        clearHudSnapGuides();
        el.classList.remove('is-dragging');
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        if (moved) {
          saveHudLayout();
          renderHudDetailTabs();
          scheduleLayoutPreview(10);
          clipState.dirtyForEngine = true;
        } else {
          renderHudDetailOverlay();
        }
      };
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
    });
    hudDetailOverlay.appendChild(el);
  }
  const extraOverlays = [hudGroups.scoreboard?.box, hudGroups.profile?.box, hudGroups.profile2?.box, hudGroups.nowPlaying?.box]
    .filter((bx) => bx && !bx.classList.contains('hidden') && !bx.classList.contains('is-disabled')).length;
  hudLastBoxCount = visibleCount + extraOverlays;
  setHudStatusBar(selectedStatus, hudLastBoxCount);
}

function updateHudUi() {
  const rect = hudStage?.getBoundingClientRect();
  const stageW = rect?.width || 640;
  const stageH = rect?.height || 360;
  const sx = stageW / 1920;
  const sy = stageH / 1080;
  if (hudBoard2Controls) {
    const collapsed = !hudPreview2P || hudBoardLinked;
    hudBoard2Controls.classList.toggle('is-collapsed', collapsed);
    hudBoard2Controls.setAttribute('aria-hidden', collapsed ? 'true' : 'false');
  }
  hudProfile2Controls?.classList.toggle('hidden', !hudPreview2P);
  syncHudScopeBar();
  for (const [key, g] of Object.entries(hudGroups)) {
    const dx = Number(g.x?.value) || 0;
    const dy = Number(g.y?.value) || 0;
    const sc = g.s ? (Number(g.s.value) || 100) : 100;
    const opRaw = g.o ? Number(g.o.value) : 100;
    const op = Number.isFinite(opRaw) ? Math.max(0, Math.min(100, opRaw)) : 100;
    if (g.xv) g.xv.textContent = `${dx} px`;
    if (g.yv) g.yv.textContent = `${dy} px`;
    if (g.sv) g.sv.textContent = `${sc}%`;
    if (g.ov) g.ov.textContent = `${op}%`;
    const k = sc / 100;
    const p = g.pos(dx, dy, k);
    if (g.meta) {
      const px = Math.round(p.cx - p.w / 2);
      const py = Math.round(p.cy - p.h / 2);
      const pw = Math.round(p.w);
      const ph = Math.round(p.h);
      if (key === 'scoreboard') setHudInspectorPill(g.meta, 'Scoreboard', px, py, pw, ph);
      else if (key === 'profile') setHudInspectorPill(g.meta, hudPreview2P ? 'P1 · Profile' : 'Profile', px, py, pw, ph);
      else if (key === 'profile2') setHudInspectorPill(g.meta, 'P2 · Profile', px, py, pw, ph);
      else if (key === 'nowPlaying') setHudInspectorPill(g.meta, 'Now Playing', px, py, pw, ph);
      else g.meta.textContent = g.s ? `${dx}, ${dy} · ${sc}%` : `${dx}, ${dy}`;
    }
    if (g.box) {
      if (key === 'profile2') g.box.classList.toggle('hidden', !hudPreview2P);
      if (key === 'scoreboard') g.box.classList.toggle('hidden', !hudPreview2P);
      g.box.style.left = `${p.cx * sx}px`;
      g.box.style.top = `${p.cy * sy}px`;
      g.box.style.width = `${Math.max(40, p.w * sx)}px`;
      g.box.style.height = `${Math.max(20, p.h * sy)}px`;
      g.box.style.opacity = g.o && profileCheck?.checked ? String(Math.max(0.12, op / 100)) : '';
    }
  }
  syncHudSourceBtns();
  syncHudDisabledStates();
  renderHudDetailOverlay();
}

function syncHudDisabledStates() {
  const sbOff = !scoreboardCheck?.checked || Boolean(scoreboardCheck?.disabled);
  const profOff = !profileCheck?.checked;
  const npOff = !nowPlayingCheck?.checked || Boolean(nowPlayingCheck?.disabled);
  hudGroups.scoreboard?.box?.classList.toggle('is-disabled', sbOff);
  document.getElementById('hudScoreboardCard')?.classList.toggle('is-hud-disabled', sbOff);
  hudGroups.profile?.box?.classList.toggle('is-disabled', profOff);
  hudGroups.profile2?.box?.classList.toggle('is-disabled', profOff);
  document.getElementById('hudProfileCard')?.classList.toggle('is-hud-disabled', profOff);
  hudGroups.nowPlaying?.box?.classList.toggle('is-disabled', npOff);
  document.getElementById('hudNowPlayingCard')?.classList.toggle('is-hud-disabled', npOff);
}

for (const el of [scoreboardCheck, profileCheck, nowPlayingCheck]) {
  el?.addEventListener('change', () => {
    syncHudDisabledStates();
    if (el === nowPlayingCheck) renderCustomBgmPlaylist();
    if (isHudTabActive()) scheduleLayoutPreview(60);
  });
}

function loadHudLayout() {
  const loadStore = (rawObj, targetStore) => {
    if (!rawObj || typeof rawObj !== 'object') return;
    const readEntry = (item) => ({
      visible: item.visible !== false,
      dx: Number.isFinite(Number(item.dx)) ? Math.round(Number(item.dx)) : 0,
      dy: Number.isFinite(Number(item.dy)) ? Math.round(Number(item.dy)) : 0,
      scale: Number.isFinite(Number(item.scale)) ? Math.max(0.4, Math.min(2.0, Number(item.scale))) : 1,
      opacity: Number.isFinite(Number(item.opacity)) ? Math.max(0, Math.min(1, Number(item.opacity))) : 1,
    });
    if (rawObj.actionText && typeof rawObj.actionText === 'object') {
      for (const k of ['tspin', 'clear', 'combo', 'also']) {
        if (!rawObj[k]) targetStore[k] = readEntry(rawObj.actionText);
      }
    }
    if (rawObj.bars && typeof rawObj.bars === 'object') {
      for (const k of ['garbageBar', 'progressBar']) {
        if (!rawObj[k]) targetStore[k] = readEntry(rawObj.bars);
      }
    }
    for (const def of BOARD_DETAIL_DEFS) {
      const item = rawObj[def.key];
      if (!item || typeof item !== 'object') continue;
      targetStore[def.key] = readEntry(item);
    }
  };
  try {
    const raw = localStorage.getItem(HUD_STORAGE_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (typeof d?.boardLinked === 'boolean') hudBoardLinked = d.boardLinked;
      if (typeof d?.profileLinked === 'boolean') hudProfileLinked = d.profileLinked;
      for (const [key, g] of Object.entries(hudGroups)) {
        const item = d?.[key] || (key === 'board2' ? d?.board : null);
        if (!item) continue;
        if (g.x && Number.isFinite(Number(item.dx))) g.x.value = String(Math.round(Number(item.dx)));
        if (g.y && Number.isFinite(Number(item.dy))) g.y.value = String(Math.round(Number(item.dy)));
        if (g.s && Number.isFinite(Number(item.scale))) g.s.value = String(Math.round(Number(item.scale) * 100));
        if (g.o && Number.isFinite(Number(item.opacity))) g.o.value = String(Math.max(0, Math.min(100, Math.round(Number(item.opacity) * 100))));
      }
      loadStore(d?.elements, hudElementsState);
      loadStore(d?.elementsP1, hudElementsP1State);
      loadStore(d?.elementsP2, hudElementsP2State);
    }
  } catch { }
  syncBoardLinkBtn();
  syncProfileLinkBtn();
  if (usingBlankBoard()) renderInstantBlankBoard();
  renderHudDetailTabs();
  syncHudDetailEditor();
  updateHudUi();
  loadLayoutEngineAssets();
}
loadHudLayout();

function applyHudDetailInputs(commit = false) {
  if (!hudSelectedDetail || !BOARD_DETAIL_MAP[hudSelectedDetail]) return;
  const store = getDetailStore();
  const st = store[hudSelectedDetail] || (store[hudSelectedDetail] = defaultDetailEntry());
  st.visible = hudDetailVisibleCheck ? Boolean(hudDetailVisibleCheck.checked) : true;
  st.dx = Math.round(Number(hudDetailXRange?.value) || 0);
  st.dy = Math.round(Number(hudDetailYRange?.value) || 0);
  st.scale = Math.max(0.4, Math.min(2.0, (Number(hudDetailScaleRange?.value) || 100) / 100));
  st.opacity = Math.max(0, Math.min(1, (Number(hudDetailOpacityRange?.value) || 100) / 100));
  syncHudDetailEditor();
  if (commit) {
    saveHudLayout();
    renderHudDetailTabs();
    clipState.dirtyForEngine = true;
    scheduleLayoutPreview(15);
  } else {
    if (usingBlankBoard()) renderInstantBlankBoard();
    updateHudUi();
    if (!usingBlankBoard() && hudSnapState.ready) scheduleLayoutPreview(50);
  }
}

hudDetailVisibleCheck?.addEventListener('change', () => applyHudDetailInputs(true));
for (const el of [hudDetailXRange, hudDetailYRange, hudDetailScaleRange, hudDetailOpacityRange]) {
  el?.addEventListener('input', () => applyHudDetailInputs(false));
  el?.addEventListener('change', () => applyHudDetailInputs(true));
}

hudDetailResetBtn?.addEventListener('click', () => {
  if (!hudSelectedDetail || !BOARD_DETAIL_MAP[hudSelectedDetail]) return;
  const store = getDetailStore();
  store[hudSelectedDetail] = defaultDetailEntry();
  syncHudDetailEditor();
  renderHudDetailTabs();
  saveHudLayout();
  clipState.dirtyForEngine = true;
  scheduleLayoutPreview(15);
});

hudStage?.addEventListener('pointerdown', (e) => {
  if (e.target?.closest?.('.hud-detail-box, .hud-box')) return;
  if (hudSelectedDetail !== null) {
    hudSelectedDetail = null;
    syncHudDetailEditor();
    renderHudDetailTabs();
    renderHudDetailOverlay();
  }
});

hudDetailResetAllBtn?.addEventListener('click', () => {
  if (hudDetailScope === 'both') {
    for (const def of BOARD_DETAIL_DEFS) {
      hudElementsState[def.key] = defaultDetailEntry();
      hudElementsP1State[def.key] = defaultDetailEntry();
      hudElementsP2State[def.key] = defaultDetailEntry();
    }
  } else {
    const store = getDetailStore();
    for (const def of BOARD_DETAIL_DEFS) store[def.key] = defaultDetailEntry();
  }
  syncHudDetailEditor();
  renderHudDetailTabs();
  saveHudLayout();
  clipState.dirtyForEngine = true;
  scheduleLayoutPreview(15);
});

function resetHudGroup(key) {
  const g = hudGroups[key];
  if (!g) return;
  if (g.x) g.x.value = '0';
  if (g.y) g.y.value = '0';
  if (g.s) g.s.value = '100';
  if (g.o) g.o.value = '100';
}

for (const [key, g] of Object.entries(hudGroups)) {
  for (const el of [g.x, g.y, g.s, g.o]) {
    el?.addEventListener('input', () => {
      if (key === 'board' && hudBoardLinked) {
        if (hudGroups.board2.x && g.x) hudGroups.board2.x.value = g.x.value;
        if (hudGroups.board2.y && g.y) hudGroups.board2.y.value = g.y.value;
        if (hudGroups.board2.s && g.s) hudGroups.board2.s.value = g.s.value;
      }
      if (usingBlankBoard()) renderInstantBlankBoard();
      updateHudUi();
      if (!usingBlankBoard() && hudSnapState.ready) scheduleLayoutPreview(50);
    });
    el?.addEventListener('change', () => {
      if (key === 'board' && hudBoardLinked) {
        if (hudGroups.board2.x && g.x) hudGroups.board2.x.value = g.x.value;
        if (hudGroups.board2.y && g.y) hudGroups.board2.y.value = g.y.value;
        if (hudGroups.board2.s && g.s) hudGroups.board2.s.value = g.s.value;
      }
      updateHudUi();
      saveHudLayout();
      if (isHudTabActive()) {
        clipState.dirtyForEngine = true;
        scheduleLayoutPreview(15);
      } else {
        scheduleClip();
      }
    });
  }
  g.reset?.addEventListener('click', () => {
    resetHudGroup(key);
    if (key === 'board') resetHudGroup('board2');
    if (key === 'profile') resetHudGroup('profile2');
    if (usingBlankBoard()) renderInstantBlankBoard();
    updateHudUi();
    saveHudLayout();
    if (isHudTabActive()) {
      clipState.dirtyForEngine = true;
      scheduleLayoutPreview(15);
    } else {
      scheduleClip();
    }
  });
  if (g.box) {
    const boxCat = key === 'scoreboard' ? 'hud' : key === 'board' ? 'board' : 'overlays';
    g.box.addEventListener('pointerenter', () => {
      if (hudDraggingDetail) return;
      const dx = Number(g.x?.value) || 0;
      const dy = Number(g.y?.value) || 0;
      const k = g.s ? (Number(g.s.value) || 100) / 100 : 1;
      const p = g.pos(dx, dy, k);
      const lbl = key === 'scoreboard' ? 'Scoreboard'
        : key === 'profile' ? (hudPreview2P ? 'P1 · Profile' : 'Profile')
        : key === 'profile2' ? 'P2 · Profile'
        : key === 'nowPlaying' ? 'Now Playing' : 'Board';
      setHudStatusBar({ cat: boxCat, label: lbl, x: p.cx - p.w / 2, y: p.cy - p.h / 2, w: p.w, h: p.h });
    });
    g.box.addEventListener('pointerleave', () => {
      if (!hudDraggingDetail) renderHudDetailOverlay();
    });
    g.box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !hudStage) return;
      e.preventDefault();
      g.box.setPointerCapture(e.pointerId);
      const isProfilePair = hudProfileLinked && hudPreview2P && (key === 'profile' || key === 'profile2');
      const peer = isProfilePair ? hudGroups[key === 'profile' ? 'profile2' : 'profile'] : null;
      g.box.classList.add('is-dragging');
      peer?.box?.classList.add('is-dragging');
      const startX = e.clientX;
      const startY = e.clientY;
      const initDx = Number(g.x?.value) || 0;
      const initDy = Number(g.y?.value) || 0;
      const peerInitDx = peer ? (Number(peer.x?.value) || 0) : 0;
      const peerInitDy = peer ? (Number(peer.y?.value) || 0) : 0;
      const rect = hudStage.getBoundingClientRect();
      const scaleX = 1920 / Math.max(1, rect.width);
      const scaleY = 1080 / Math.max(1, rect.height);
      const kScale = g.s ? (Number(g.s.value) || 100) / 100 : 1;
      const initPos = g.pos(initDx, initDy, kScale);
      const snapTargets = collectHudSnapTargets((cand) => {
        if (cand.id === `group:${key}`) return true;
        if (peer && cand.id === `group:${key === 'profile' ? 'profile2' : 'profile'}`) return true;
        return false;
      });
      let moved = false;

      const onMove = (ev) => {
        let deltaX = (ev.clientX - startX) * scaleX;
        let deltaY = (ev.clientY - startY) * scaleY;
        if (!ev.altKey) {
          const candCx = initPos.cx + deltaX;
          const candCy = initPos.cy + deltaY;
          const snap = computeHudSnap(
            {
              l: candCx - initPos.w / 2,
              cx: candCx,
              r: candCx + initPos.w / 2,
              t: candCy - initPos.h / 2,
              cy: candCy,
              b: candCy + initPos.h / 2,
              w: initPos.w,
              h: initPos.h,
            },
            snapTargets,
            10
          );
          deltaX += snap.adjX;
          deltaY += snap.adjY;
          renderHudSnapGuides(snap.guides);
        } else {
          clearHudSnapGuides();
        }
        const clamp = (el, v) => Math.max(Number(el.min), Math.min(Number(el.max), v));
        const nx = clamp(g.x, Math.round((initDx + deltaX) / 2) * 2);
        const ny = clamp(g.y, Math.round((initDy + deltaY) / 2) * 2);
        const snappedX = Math.abs(nx) <= 8 ? 0 : nx;
        const snappedY = Math.abs(ny) <= 8 ? 0 : ny;
        if (g.x) g.x.value = String(snappedX);
        if (g.y) g.y.value = String(snappedY);
        if (peer) {
          const appliedDx = snappedX - initDx;
          const appliedDy = snappedY - initDy;
          if (peer.x) peer.x.value = String(clamp(peer.x, peerInitDx + appliedDx));
          if (peer.y) peer.y.value = String(clamp(peer.y, peerInitDy + appliedDy));
        }
        moved = true;
        if (usingBlankBoard()) renderInstantBlankBoard();
        updateHudUi();
        if (!usingBlankBoard() && hudSnapState.ready) scheduleLayoutPreview(50);
      };
      const onUp = () => {
        clearHudSnapGuides();
        g.box.classList.remove('is-dragging');
        peer?.box?.classList.remove('is-dragging');
        g.box.removeEventListener('pointermove', onMove);
        g.box.removeEventListener('pointerup', onUp);
        g.box.removeEventListener('pointercancel', onUp);
        if (moved) {
          saveHudLayout();
          if (isHudTabActive()) {
            clipState.dirtyForEngine = true;
            scheduleLayoutPreview(15);
          } else {
            scheduleClip();
          }
        }
      };
      g.box.addEventListener('pointermove', onMove);
      g.box.addEventListener('pointerup', onUp);
      g.box.addEventListener('pointercancel', onUp);
    });
  }
}

hudBoardLinkBtn?.addEventListener('click', () => {
  hudBoardLinked = !hudBoardLinked;
  if (hudBoardLinked) {
    if (hudGroups.board2.x && hudGroups.board.x) hudGroups.board2.x.value = hudGroups.board.x.value;
    if (hudGroups.board2.y && hudGroups.board.y) hudGroups.board2.y.value = hudGroups.board.y.value;
    if (hudGroups.board2.s && hudGroups.board.s) hudGroups.board2.s.value = hudGroups.board.s.value;
  }
  syncBoardLinkBtn();
  if (usingBlankBoard()) renderInstantBlankBoard();
  updateHudUi();
  saveHudLayout();
  if (!usingBlankBoard() && hudSnapState.ready) scheduleLayoutPreview(15);
});

hudProfileLinkBtn?.addEventListener('click', () => {
  hudProfileLinked = !hudProfileLinked;
  syncProfileLinkBtn();
  saveHudLayout();
});

hudBlankBtn?.addEventListener('click', () => {
  if (!selectedReplayPath || !clipState.info) {
    hudBlankBoard = true;
    syncHudSourceBtns();
    renderInstantBlankBoard();
    renderHudDetailTabs();
    updateHudUi();
    return;
  }
  hudBlankBoard = !hudBlankBoard;
  hudSnapState.ready = false;
  if (!hudBlankBoard) {
    hudSnapState.hasImage = false;
    hudEnginePreview?.classList.add('hidden');
  }
  syncHudSourceBtns();
  scheduleLayoutPreview(10);
});

hudRefreshBtn?.addEventListener('click', () => {
  if (!clipState.info || busy || usingBlankBoard()) return;
  pickHudSnapTime(clipState.info, true);
  hudSnapState.ready = false;
  scheduleLayoutPreview(10);
});

hudOverlayToggleBtn?.addEventListener('click', () => {
  hudGuidesVisible = !hudGuidesVisible;
  hudStage?.classList.toggle('guides-hidden', !hudGuidesVisible);
  hudInspectorLegend?.classList.toggle('is-hidden', !hudGuidesVisible);
  hudOverlayToggleBtn.textContent = hudGuidesVisible ? 'Inspector: On' : 'Inspector: Off';
});

hudModeBtn?.addEventListener('click', () => {
  hudPreview2P = !hudPreview2P;
  syncHudSourceBtns();
  if (usingBlankBoard()) {
    renderInstantBlankBoard();
    renderHudDetailTabs();
  }
  updateHudUi();
});

hudResetAllBtn?.addEventListener('click', () => {
  for (const key of Object.keys(hudGroups)) resetHudGroup(key);
  for (const def of BOARD_DETAIL_DEFS) {
    hudElementsState[def.key] = defaultDetailEntry();
    hudElementsP1State[def.key] = defaultDetailEntry();
    hudElementsP2State[def.key] = defaultDetailEntry();
  }
  syncHudDetailEditor();
  renderHudDetailTabs();
  if (usingBlankBoard()) renderInstantBlankBoard();
  updateHudUi();
  saveHudLayout();
  if (isHudTabActive()) {
    clipState.dirtyForEngine = true;
    scheduleLayoutPreview(15);
  } else {
    scheduleClip();
  }
});

for (const el of [boardSizeRange, bgOpacityRange, boardOpacityRange, gridOpacityRange]) {
  el?.addEventListener('input', () => {
    if (usingBlankBoard()) renderInstantBlankBoard();
    updateHudUi();
    if (isHudTabActive() && !usingBlankBoard() && hudSnapState.ready) scheduleLayoutPreview(60);
  });
}

if (hudStage && typeof ResizeObserver === 'function') {
  new ResizeObserver(updateHudUi).observe(hudStage);
}
