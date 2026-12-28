const fs = require('node:fs');
const path = require('node:path');
const { ipcRenderer } = require('electron');

// Inject deterministic clock and WebAudio hook before TETR.IO's scripts execute
window.__offlineMode = true;

const clockSource = fs.readFileSync(path.join(__dirname, 'injected', 'clock.js'), 'utf8');
const audioHookSource = fs.readFileSync(path.join(__dirname, 'injected', 'audio-hook.js'), 'utf8');

// Run in page context immediately via webFrame or script injection on document_start
const { webFrame } = require('electron');
webFrame.executeJavaScript(clockSource);
webFrame.executeJavaScript(audioHookSource);

// Keep the internal IPC bridge off named window globals (uses a Symbol key)
const BRIDGE_KEY = Symbol.for('trdr.ipc.bridge');
Object.defineProperty(window, BRIDGE_KEY, {
  enumerable: false,
  configurable: true,
  writable: true,
  value: {
  sendProgress: (data) => ipcRenderer.send('render:progress', data),
  sendVideoChunk: (uint8Array) => ipcRenderer.invoke('render:video-chunk', uint8Array),
  sendRawFrame: (uint8Array) => ipcRenderer.invoke('render:raw-frame', uint8Array),
  sendAudioChunk: (float32Interleaved) =>
    ipcRenderer.invoke('render:audio-chunk', Buffer.from(float32Interleaved.buffer, float32Interleaved.byteOffset, float32Interleaved.byteLength)),
  capturePage: (payload) => ipcRenderer.invoke('render:capture-page', payload),
  beginRound: (info) => ipcRenderer.invoke('render:begin-round', info),
  finishRound: (info) => ipcRenderer.invoke('render:finish-round', info),
  notifyEncoderMode: (mode) => ipcRenderer.send('render:encoder-mode', mode),
  // Custom BGM: the page can't read local files itself
  readFile: async (p) => {
    const b = await fs.promises.readFile(p);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  },
  },
});

