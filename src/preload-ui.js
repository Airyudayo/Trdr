const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getClientStatus: () => ipcRenderer.invoke('app:client-status'),
  setupClient: (replayPath) => ipcRenderer.invoke('app:setup-client', replayPath),
  pickReplay: () => ipcRenderer.invoke('dialog:pick-replay'),
  pickOutput: (defaultPath) => ipcRenderer.invoke('dialog:pick-output', defaultPath),
  pickOutputDir: (current) => ipcRenderer.invoke('dialog:pick-output-dir', current),
  pickMedia: (kind) => ipcRenderer.invoke('dialog:pick-media', kind),
  pickAppearance: () => ipcRenderer.invoke('dialog:pick-appearance'),
  pickTpAsset: (kind) => ipcRenderer.invoke('dialog:pick-tp-asset', kind),
  inspectReplay: (filePath) => ipcRenderer.invoke('app:inspect-replay', filePath),
  fetchReplayById: (replayId) => ipcRenderer.invoke('app:fetch-replay-by-id', replayId),
  searchPlayerReplays: (username) => ipcRenderer.invoke('app:search-player-replays', username),
  getPlayerMini: (userId) => ipcRenderer.invoke('app:get-player-mini', userId),
  startRender: (options) => ipcRenderer.invoke('app:start-render', options),
  stopRender: () => ipcRenderer.invoke('app:stop-render'),
  renderClip: (options) => ipcRenderer.invoke('app:render-clip', options),
  renderLayoutPreview: (options) => ipcRenderer.invoke('app:render-layout-preview', options),
  getLayoutAssets: () => ipcRenderer.invoke('app:get-layout-assets'),
  stopClip: () => ipcRenderer.invoke('app:stop-clip'),
  openFolder: (filePath) => ipcRenderer.invoke('app:open-folder', filePath),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  checkUpdate: () => ipcRenderer.invoke('app:check-update'),
  checkEngineUpdate: () => ipcRenderer.invoke('app:check-engine-update'),
  listEngineBackups: () => ipcRenderer.invoke('app:list-engine-backups'),
  rollbackEngine: (name) => ipcRenderer.invoke('app:rollback-engine', name),
  getAudioDuration: (source) => ipcRenderer.invoke('app:get-audio-duration', source),
  clearMusicCache: () => ipcRenderer.invoke('app:clear-music-cache'),
  setClearMusicOnExit: (enabled) => ipcRenderer.invoke('app:set-clear-music-on-exit', enabled),
  onProgress: (cb) => {
    const listener = (_ev, data) => cb(data);
    ipcRenderer.on('app:progress', listener);
    return () => ipcRenderer.removeListener('app:progress', listener);
  },
});
