'use strict';
const { msg } = require('./i18n');

const { id: customIcons } = require('./folder-art');

const ns = 'skyStickers';
const themes = { light: 'Sky Stickers · 晴空', dark: 'Sky Stickers · 夜空' };
const icons = { folders: 'sky-stickers-folders', all: 'sky-stickers-all', custom: customIcons };
const stickers = {
  corner: ['cornerSticker', 'sample/penguin.gif'],
  center: ['emptyEditorSticker', 'sample/whale.png'],
  left: ['leftSticker', 'sample/whale.png'],
};
const stickerKeys = Object.values(stickers).map(([key]) => key);
const sliders = {
  cornerSize: [170, 72, 320],
  emptyEditorSize: [218, 100, 256],
  leftSize: [128, 72, 320],
  cornerOpacity: [100, 10, 100],
  leftOpacity: [100, 10, 100],
};
const available = process.platform === 'win32' && ['x64', 'arm64'].includes(process.arch);

function modeOf(options, value) {
  return Object.keys(options).find((mode) => options[mode] === value) || 'other';
}

function bounded(key, value) {
  const [fallback, min, max] = sliders[key];
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

function createSettings(api, ctx, lib, art) {
  const config = () => api.workspace.getConfiguration(ns);
  const workbench = () => api.workspace.getConfiguration('workbench');
  const global = api.ConfigurationTarget.Global;

  // Application settings must not be supplied by a workspace.
  function read(key, fallback, source = config()) {
    const entry = source.inspect(key);
    const value = entry?.globalValue ?? entry?.defaultValue;
    return typeof value === typeof fallback ? value : fallback;
  }

  function selectedFiles() {
    const source = config();
    return stickerKeys.map((key) => read(key, 'off', source));
  }

  function choices(work = workbench()) {
    const source = config();
    const toggle = (key) => read(key, true, source);
    const slider = (key) => bounded(key, read(key, sliders[key][0], source));
    const pick = ([key, fallback]) => {
      const id = read(key, fallback, source);
      if (id === 'off' || lib.items.has(id)) return id;
      return lib.items.has(fallback) ? fallback : 'off';
    };
    const active = work.get('colorTheme');
    return {
      corner: pick(stickers.corner),
      center: pick(stickers.center),
      left: pick(stickers.left),
      leftShown: toggle('showLeft'),
      placement: 'explorer',
      leftSize: slider('leftSize'),
      leftOpacity: slider('leftOpacity'),
      leftDim: toggle('leftDimOnHover'),
      shown: toggle('showCorner'),
      size: slider('cornerSize'),
      opacity: slider('cornerOpacity'),
      centerSize: slider('emptyEditorSize'),
      dim: toggle('dimOnHover'),
      theme: modeOf(themes, active),
      icons: modeOf(icons, work.get('iconTheme')),
      available,
      conflict: typeof active === 'string' && active.startsWith('Hachiware · '),
    };
  }

  async function set(key, value) {
    const source = config();
    if (source.inspect(key)?.globalValue !== value) await source.update(key, value, global);
  }

  async function tune(key, value) {
    if (['dimOnHover', 'leftDimOnHover'].includes(key) && typeof value === 'boolean') {
      await set(key, value);
    } else if (typeof key === 'string' && Object.hasOwn(sliders, key) && Number.isInteger(value)) {
      await set(key, bounded(key, value));
    } else {
      throw new Error(msg('invalidSetting'));
    }
  }

  async function apply(target, id) {
    if (typeof target !== 'string' || !Object.hasOwn(stickers, target) || typeof id !== 'string') {
      throw new Error(msg('invalidPosition'));
    }
    if (id !== 'off' && !lib.items.has(id)) throw new Error(msg('movedImage'));
    // Side overlays remember their last image while hidden. The center uses "off" directly.
    const [key] = stickers[target];
    if (target === 'center' || id !== 'off') await set(key, id);
    if (target !== 'center') await set(target === 'left' ? 'showLeft' : 'showCorner', id !== 'off');

    if (id === 'off') return msg('hidden');
    if (target === 'left') return msg('appliedLeft');
    if (target === 'center' && modeOf(themes, workbench().get('colorTheme')) === 'other') {
      return msg('needsTheme');
    }
    return msg('applied');
  }

  // Back up exactly the scope we write. A workspace may override the effective theme.
  async function change(key, options, mode) {
    const work = workbench();
    const current = work.inspect(key)?.globalValue;
    const owned = modeOf(options, current) !== 'other';
    const backup = 'previous.' + key;
    if (mode === 'restore') {
      if (!owned) return;
      const old = ctx.globalState.get(backup);
      await work.update(key, old?.defined ? old.value : undefined, global);
      await ctx.globalState.update(backup, undefined);
      return;
    }
    if (typeof mode !== 'string' || !Object.hasOwn(options, mode)) throw new Error(msg('invalidTheme'));
    if (current === options[mode]) return;
    if (!owned) await ctx.globalState.update(backup, { defined: current !== undefined, value: current });
    await work.update(key, options[mode], global);
  }

  const theme = (mode) => change('colorTheme', themes, mode);
  async function iconTheme(mode) {
    if (mode === 'custom') await art.restore();
    await change('iconTheme', icons, mode);
    if (mode === 'custom') await art.signal();
  }

  function switchTheme() {
    const active = modeOf(themes, workbench().get('colorTheme'));
    if (active !== 'other') return theme(active === 'dark' ? 'light' : 'dark');
    return theme(api.window.activeColorTheme.kind === api.ColorThemeKind.Dark ? 'dark' : 'light');
  }

  return { choices, selectedFiles, read, set, apply, tune, theme, iconTheme, switchTheme };
}

module.exports = { ns, stickerKeys, createSettings };
