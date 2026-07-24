const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  // STT (whisper.cpp)
  startSTT: () => ipcRenderer.invoke('stt:start'),
  stopSTT: () => ipcRenderer.invoke('stt:stop'),
  onTranscript: (cb) => ipcRenderer.on('stt-transcript', (_e, payload) => cb(payload)),
  onSTTError: (cb) => ipcRenderer.on('stt-error', (_e, msg) => cb(msg)),
  onSTTStopped: (cb) => ipcRenderer.on('stt-stopped', () => cb()),

  // Coaching agent
  askCoach: (transcript, context) => ipcRenderer.invoke('agent:ask', { transcript, context }),
  resetCoach: () => ipcRenderer.invoke('agent:reset'),
  onCoachToken: (cb) => ipcRenderer.on('agent-token', (_e, token) => cb(token)),
  onCoachDone: (cb) => ipcRenderer.on('agent-done', () => cb()),
  onCoachError: (cb) => ipcRenderer.on('agent-error', (_e, msg) => cb(msg)),

  // Local config (resume/job description, settings) — Sprint 3 & 4
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (partial) => ipcRenderer.invoke('config:set', partial),

  // Window chrome
  onClickThroughChanged: (cb) => ipcRenderer.on('click-through-changed', (_e, v) => cb(v)),
  setOpacity: (value) => ipcRenderer.invoke('window:setOpacity', value),
});
