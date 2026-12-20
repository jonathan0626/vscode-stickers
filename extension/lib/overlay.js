'use strict';
const { msg } = require('./i18n');

const path = require('node:path');
const { createProcess } = require('./overlay-process');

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

function createOverlay(root, dir, warn, start) {
  return createProcess(path.join(root, 'SkyOverlay.exe'), dir, (key) => warn(msg(key)), start);
}

module.exports = { createOverlay, overlayLine };
