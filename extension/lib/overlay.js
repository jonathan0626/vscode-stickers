'use strict';
const { msg } = require('./i18n');

const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

function background(work, theme) {
  const active = work.get('colorTheme');
  const colors = work.get('colorCustomizations') || {};
  const key = 'editorGroup.emptyBackground';
  const value = colors['[' + active + ']']?.[key] || colors[key];
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value.slice(1);
  return theme === 'light' ? 'F5FBFF' : '102235';
}

// Mirrors Companion.Input in native/Overlay.cs. Keep the two reserved fields at 11 and 12.
function overlayLine(api, lib, settings, galleryVisible) {
  const work = api.workspace.getConfiguration('workbench');
  const c = settings.choices(work);
  if (!c.available || c.conflict) return 'quit';

  const hasTabs = api.window.tabGroups.all.some((group) => group.tabs.length > 0);
  const key = (id) => lib.items.get(id)?.key || 'off';
  const corner = c.shown ? key(c.corner) : 'off';
  const left = c.leftShown ? key(c.left) : 'off';
  const center = hasTabs || c.theme === 'other' ? 'off' : key(c.center);
  if (corner === 'off' && center === 'off' && left === 'off') return 'quit';
  if (!api.window.state.focused || galleryVisible) return 'hide';

  const level = api.workspace.getConfiguration('window').get('zoomLevel', 0);
  const zoom = Math.max(0.5, Math.min(4, 1.2 ** (Number(level) || 0)));
  const pid = Number(process.env.VSCODE_PID);
  const tips = work.get('tips.enabled', true) ? (api.workspace.workspaceFolders?.length ? 3 : 4) : 0;
  return [
    'show',
    corner,
    center,
    c.size,
    c.centerSize,
    Math.round(c.opacity * 2.55),
    zoom.toFixed(3),
    Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff ? pid : 0,
    tips,
    background(work, c.theme),
    Number(hasTabs && c.dim),
    0,
    0,
    left,
    c.leftSize,
    Math.round(c.leftOpacity * 2.55),
    Number(c.leftDim),
    Number(hasTabs),
    'explorer',
  ].join(' ');
}

function createOverlay(root, dir, warn, start = spawn) {
  let child;
  let state = 'idle';
  let previous;
  let closed = false;
  let paused = false;
  let idleTimer;
  const warned = new Set();

  function warnOnce(message) {
    if (!warned.has(message)) {
      warned.add(message);
      warn(message);
    }
  }

  function lost(process) {
    // A previous process can exit after its replacement has already started.
    if (child !== process) return;
    child = previous = undefined;
    state = 'failed';
    warnOnce(msg('launchFailed'));
  }

  function launch() {
    try {
      child = start(path.join(root, 'SkyOverlay.exe'), [dir], {
        cwd: root,
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'ignore'],
      });
    } catch {
      lost(undefined);
      return;
    }
    const current = child;
    state = 'starting';
    let lines;
    const finish = () => {
      lines?.close();
      lost(current);
    };
    // Spawn errors may arrive before either pipe becomes available.
    current.once('error', finish);
    current.once('exit', finish);
    current.stdin?.on('error', finish);
    if (!current.stdin || !current.stdout) return finish();
    lines = createInterface({ input: current.stdout });
    lines.on('error', finish);
    lines.on('line', (line) => {
      if (child !== current) return;
      if (line === 'layout-timeout') {
        paused = true;
        stop();
        state = 'layout-timeout';
        warnOnce(msg('layoutTimeout'));
        return;
      }
      state = line;
      if (line === 'invalid-image') warnOnce(msg('decodeFailed'));
    });
  }

  function stop() {
    clearTimeout(idleTimer);
    const current = child;
    child = previous = undefined;
    state = 'hidden';
    if (!current) return;
    // Only reap the exact helper we started. Never wait on the extension host.
    if (current.pid && current.kill) {
      const expiry = setTimeout(() => {
        if (current.exitCode === null && current.signalCode === null) current.kill();
      }, 1800);
      expiry.unref();
      current.once('exit', () => clearTimeout(expiry));
    }
    if (current.stdin?.writable) current.stdin.end('quit\n');
  }

  function send(line) {
    if (closed || paused || line === previous) return;
    if (line === 'quit') return stop();
    if (!child && line !== 'hide') launch();
    if (!child?.stdin.writable) return;
    clearTimeout(idleTimer);
    previous = line;
    child.stdin.write(line + '\n');
    if (line === 'hide') {
      // Retain frames for quick app switches. Release the entire process
      // after a longer absence, including the accessibility client and GDI.
      idleTimer = setTimeout(() => {
        if (previous === 'hide') stop();
      }, 15000);
      idleTimer.unref?.();
    }
  }

  return {
    send,
    resume() {
      paused = false;
    },
    isPaused: () => paused,
    getState: () => state,
    dispose() {
      closed = true;
      stop();
    },
  };
}

module.exports = { createOverlay, overlayLine };
