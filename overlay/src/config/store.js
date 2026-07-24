/**
 * Shared local config store — a small JSON file in the OS user-data dir.
 * Used by both the main process (window bounds, opacity, whisper paths) and
 * the agent client (backend URL override) so settings survive restarts
 * without editing overlay/.env by hand (Sprint 3 & 4).
 *
 * Also usable from plain `node` scripts outside the Electron runtime (e.g.
 * scripts/verify-agent.js): requiring 'electron' there returns a path
 * string, not the API object, so we fall back to a dotfile in the user's
 * home directory instead of calling app.getPath().
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

// require('electron') returns the real API object inside the Electron
// runtime, a path string when run under plain `node` with the binary
// installed, or throws if the binary hasn't been downloaded yet — handle
// all three so this module works from scripts/verify-agent.js too.
let app;
try {
  const electron = require('electron');
  app = electron && typeof electron === 'object' ? electron.app : undefined;
} catch {
  app = undefined;
}

function getUserDataDir() {
  if (app && typeof app.getPath === 'function') {
    return app.getPath('userData');
  }
  return path.join(os.homedir(), '.parakeet-overlay');
}

function getConfigPath() {
  return path.join(getUserDataDir(), 'config.json');
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(getConfigPath(), 'utf8'));
  } catch {
    return {};
  }
}

function saveConfig(partial) {
  const next = { ...loadConfig(), ...partial };
  fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(next, null, 2));
  return next;
}

module.exports = { loadConfig, saveConfig, getConfigPath };
