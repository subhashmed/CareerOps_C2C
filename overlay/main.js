const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
require('dotenv').config();

const { askCoach, resetThread } = require('./src/agent/client');
const { loadConfig, saveConfig } = require('./src/config/store');

let mainWindow = null;
let whisperProcess = null;
let clickThrough = false;

// --- Transcript cleanup state (Sprint 1) ------------------------------------
// whisper.cpp's `stream` example redraws its sliding window in place using
// carriage returns/ANSI cursor codes and interleaves log/metadata lines with
// the actual transcript. We strip control codes, drop obvious metadata lines,
// and dedupe consecutive repeats so the overlay shows a clean, growing log
// instead of raw terminal noise.
const ANSI_REGEX = /[][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
const METADATA_LINE = /^\[|^###|^\(|^whisper_|^main:|^system_info|^ggml_metal|^init:/i;
let transcriptLines = [];

function cleanWhisperChunk(raw) {
  return raw
    .replace(ANSI_REGEX, '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

function handleWhisperChunk(raw) {
  const lines = cleanWhisperChunk(raw);
  const newLines = [];
  for (const line of lines) {
    if (METADATA_LINE.test(line)) continue;
    const last = transcriptLines[transcriptLines.length - 1];
    if (line !== last) {
      transcriptLines.push(line);
      newLines.push(line);
    }
  }
  if (newLines.length === 0) return;

  // Cap history so a long session doesn't grow the overlay unbounded.
  if (transcriptLines.length > 200) transcriptLines = transcriptLines.slice(-200);

  mainWindow?.webContents.send('stt-transcript', {
    full: transcriptLines.join(' '),
    delta: newLines.join(' '),
  });
}

const TOGGLE_HOTKEY = process.env.OVERLAY_HOTKEY || 'CommandOrControl+Shift+Space';
const CLICK_THROUGH_HOTKEY = process.env.CLICK_THROUGH_HOTKEY || 'CommandOrControl+Shift+X';

function createWindow() {
  const config = loadConfig();
  const bounds = config.bounds || { width: 440, height: 620, x: 40, y: 40 };

  mainWindow = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    hasShadow: false,
    skipTaskbar: true,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (typeof config.opacity === 'number') {
    mainWindow.setOpacity(config.opacity);
  }

  // Best-effort: exclude this window from screen-share/recording capture.
  // Supported on macOS 10.15+ and recent Windows builds; harmless no-op elsewhere.
  // Verify per-platform against a real Zoom/Meet share (see ROADMAP.md Sprint 4).
  try {
    mainWindow.setContentProtection(true);
  } catch (err) {
    console.warn('setContentProtection unsupported on this platform:', err.message);
  }

  mainWindow.on('moved', scheduleBoundsSave);
  mainWindow.on('resized', scheduleBoundsSave);

  mainWindow.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
}

function registerHotkeys() {
  globalShortcut.register(TOGGLE_HOTKEY, () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else mainWindow.show();
  });

  globalShortcut.register(CLICK_THROUGH_HOTKEY, () => {
    if (!mainWindow) return;
    clickThrough = !clickThrough;
    mainWindow.setIgnoreMouseEvents(clickThrough, { forward: true });
    mainWindow.webContents.send('click-through-changed', clickThrough);
  });
}

app.whenReady().then(() => {
  createWindow();
  registerHotkeys();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopWhisperStream();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// --- Local config store IPC (Sprint 3 personalization, Sprint 4 settings) --
ipcMain.handle('config:get', () => loadConfig());
ipcMain.handle('config:set', (_event, partial) => saveConfig(partial));

// --- Window opacity + bounds persistence (Sprint 4) -------------------------
ipcMain.handle('window:setOpacity', (_event, value) => {
  const clamped = Math.min(1, Math.max(0.2, Number(value) || 1));
  mainWindow?.setOpacity(clamped);
  saveConfig({ opacity: clamped });
  return { ok: true, opacity: clamped };
});

let boundsSaveTimer = null;
function scheduleBoundsSave() {
  if (!mainWindow) return;
  clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    saveConfig({ bounds: mainWindow.getBounds() });
  }, 400);
}

// --- Whisper.cpp streaming STT (Sprint 1) ----------------------------------

function startWhisperStream() {
  if (whisperProcess) return { ok: true, alreadyRunning: true };

  // Settings UI values (config.json) take priority over .env so day-to-day
  // use doesn't require editing overlay/.env (Sprint 4).
  const config = loadConfig();
  const bin = config.whisperBin || process.env.WHISPER_STREAM_BIN;
  const model = config.whisperModel || process.env.WHISPER_MODEL_PATH;

  if (!bin || !model) {
    const msg =
      'Set the whisper.cpp binary + model path in Settings (or WHISPER_STREAM_BIN / ' +
      'WHISPER_MODEL_PATH in overlay/.env — see overlay/README.md).';
    mainWindow?.webContents.send('stt-error', msg);
    return { ok: false, error: msg };
  }

  // whisper.cpp's `stream` example does its own mic capture (via SDL2) and
  // prints a rolling transcript to stdout. --step/--length trade latency for
  // accuracy; tune per ROADMAP.md's <2s latency budget.
  transcriptLines = [];
  whisperProcess = spawn(bin, [
    '-m', model,
    '-t', process.env.WHISPER_THREADS || '4',
    '--step', process.env.WHISPER_STEP_MS || '3000',
    '--length', process.env.WHISPER_LENGTH_MS || '8000',
  ]);

  whisperProcess.stdout.on('data', (chunk) => handleWhisperChunk(chunk.toString()));

  whisperProcess.stderr.on('data', (chunk) => {
    console.error('[whisper]', chunk.toString());
  });

  whisperProcess.on('error', (err) => {
    mainWindow?.webContents.send('stt-error', `Failed to start whisper stream: ${err.message}`);
    whisperProcess = null;
  });

  whisperProcess.on('exit', (code) => {
    console.log('whisper stream exited with code', code);
    whisperProcess = null;
    mainWindow?.webContents.send('stt-stopped');
  });

  return { ok: true };
}

function stopWhisperStream() {
  if (whisperProcess) {
    whisperProcess.kill();
    whisperProcess = null;
  }
  return { ok: true };
}

ipcMain.handle('stt:start', () => startWhisperStream());
ipcMain.handle('stt:stop', () => stopWhisperStream());

// --- Deep agent coaching calls (Sprint 2) -----------------------------------

ipcMain.handle('agent:ask', async (_event, payload) => {
  // Backward compatible: accept either a plain transcript string or
  // { transcript, context } where context is resume/job-description text
  // prepended to the first message of a new thread (see client.js).
  const { transcript, context } =
    typeof payload === 'string' ? { transcript: payload, context: '' } : payload;
  try {
    await askCoach(
      transcript,
      (token) => {
        mainWindow?.webContents.send('agent-token', token);
      },
      context
    );
    mainWindow?.webContents.send('agent-done');
    return { ok: true };
  } catch (err) {
    mainWindow?.webContents.send('agent-error', err.message);
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('agent:reset', () => {
  resetThread();
  return { ok: true };
});
