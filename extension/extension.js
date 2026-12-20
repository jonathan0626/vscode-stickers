'use strict';

const api = require('vscode');
const { msg, setLanguage } = require('./lib/i18n');
setLanguage(api.env.language);
const { createLibrary } = require('./lib/library');
const { createFolders } = require('./lib/folder-art');
const { createSettings, ns, stickerKeys } = require('./lib/host-settings');
const { createCatalog } = require('./lib/catalog');
const { createGallery } = require('./lib/gallery');
const { createActions } = require('./lib/gallery-actions');
const { createOverlay, overlayLine } = require('./lib/overlay');

const watched = [
  ns,
  'workbench.colorTheme',
  'workbench.iconTheme',
  'workbench.colorCustomizations',
  'workbench.tips.enabled',
  'window.zoomLevel',
];
const info = (text, ...actions) =>
  api.window.showInformationMessage('vscode-stickers · ' + text, ...actions);
const warn = (text) => {
  void api.window.showWarningMessage('vscode-stickers · ' + text);
};

async function activate(ctx) {
  const lib = createLibrary(ctx.extensionPath, ctx.globalStorageUri.fsPath);
  const art = createFolders(ctx, lib);
  const settings = createSettings(api, ctx, lib, art);
  const catalog = createCatalog(api, lib, settings, warn);
  const source = 'sky';
  const { theme, iconTheme, set, choices, read } = settings;
  // Loading a palette or a theme archive is independent of drawing stickers.
  // Open only the modules needed by the current action.
  let colors, sharing;
  const getColors = () => (colors ??= require('./lib/palette').createPalette(api, ctx));
  const palette = {
    summary: () => getColors().summary(),
    save: (...args) => getColors().save(...args),
  };
  const transfer = {
    canUndo: () => sharing?.canUndo() ?? false,
    dispose: () => sharing?.dispose(),
    run(message) {
      sharing ??= require('./lib/transfer').createTransfer({
        api,
        ctx,
        lib,
        art,
        theme,
        iconTheme,
        set,
        palette,
        source,
        ns,
        choices,
      });
      return sharing.run(message);
    },
  };
  const overlay = createOverlay(ctx.extensionPath, lib.dir, warn);

  await catalog.scan(true);
  try {
    await art.restore();
  } catch {
    warn(msg('iconsUnavailable'));
  }

  let disposed = false;
  let busy = false;
  let dirty = false;
  let tabTimer;
  let tail = Promise.resolve();
  const env = { api, ctx, lib, art, palette, settings, catalog, transfer, source, warn };
  const gallery = createGallery(env, {
    onVisibility: updateOverlay,
    onMessage: (message, current) => enqueue(() => actions.receive(message, current)),
  });
  const actions = createActions(env, gallery);

  function updateOverlay() {
    if (disposed) return;
    if (!read('overlayEnabled', true)) {
      overlay.resume();
      overlay.send('quit');
      return;
    }
    if (busy) {
      if (gallery.visible || !api.window.state.focused) overlay.send('hide');
      return;
    }
    overlay.send(overlayLine(api, lib, settings, gallery.visible));
  }

  // Serialize writes, imports and scans. Configuration events from a multi-key
  // update are published only after the operation (including rollback) finishes.
  function enqueue(task) {
    tail = tail
      .then(async () => {
        if (disposed) return;
        busy = true;
        try {
          return await task();
        } finally {
          busy = false;
          if (!disposed && dirty) {
            dirty = false;
            gallery.send('settings');
          }
          updateOverlay();
        }
      })
      .catch((error) => {
        if (!disposed) warn(msg('failed', error.message));
      });
    return tail;
  }

  function onConfiguration(event) {
    if (!watched.some((key) => event.affectsConfiguration(key))) return;
    if (busy) {
      dirty = true;
      return;
    }
    if (
      stickerKeys.some((key) => event.affectsConfiguration(ns + '.' + key)) &&
      settings.selectedFiles().some((id) => id.startsWith('user/') && !lib.items.has(id))
    ) {
      dirty = true;
      void enqueue(() => actions.refresh({ background: true }));
      return;
    }
    updateOverlay();
    gallery.send('settings');
  }

  function onTabs() {
    updateOverlay();
    clearTimeout(tabTimer);
    tabTimer = setTimeout(updateOverlay, 180);
  }

  const commands = {
    gallery: () => actions.open(),
    palette: () => actions.open('corner', 'palette'),
    folders: () => actions.open('corner', 'folders'),
    exportTheme: () => actions.open('corner', 'share', 'save'),
    importTheme: () => actions.open('corner', 'share', 'read'),
    chooseLeft: () => actions.open('left'),
    center: () => actions.open('center'),
    import: () => actions.importFiles(() => !disposed),
    folder: catalog.openFolder,
    settings: actions.preferences,
    switchTheme: settings.switchTheme,
    toggle: () => set('showCorner', !read('showCorner', true)),
    toggleLeft: () => set('showLeft', !read('showLeft', true)),
    async toggleOverlay() {
      const enabled = overlay.isPaused() || !read('overlayEnabled', true);
      overlay.resume();
      await set('overlayEnabled', enabled);
      void info(enabled ? msg('resumed') : msg('paused'));
    },
    async moveToExplorer() {
      if (!read('showLeft', true)) await set('showLeft', true);
      await api.commands.executeCommand('workbench.view.explorer');
    },
    async refresh() {
      await actions.refresh();
      void info(msg('refreshed', lib.items.size));
    },
    async restore() {
      await iconTheme('restore');
      await theme('restore');
      await set('showCorner', false);
      await set('showLeft', false);
      void info(msg('restored'));
    },
  };

  for (const [id, run] of Object.entries(commands)) {
    ctx.subscriptions.push(api.commands.registerCommand(ns + '.' + id, () => enqueue(run)));
  }
  ctx.subscriptions.push(
    api.window.tabGroups.onDidChangeTabs(onTabs),
    api.window.tabGroups.onDidChangeTabGroups(onTabs),
    api.window.onDidChangeWindowState(updateOverlay),
    api.window.onDidChangeActiveColorTheme(updateOverlay),
    api.workspace.onDidChangeWorkspaceFolders(updateOverlay),
    api.workspace.onDidChangeConfiguration(onConfiguration),
    catalog.watch(() => enqueue(() => actions.refresh({ background: true }))),
    {
      dispose() {
        disposed = true;
        clearTimeout(tabTimer);
        gallery.dispose();
        transfer.dispose();
        overlay.dispose();
      },
    }
  );

  updateOverlay();
  if (!ctx.globalState.get('welcomed')) {
    await ctx.globalState.update('welcomed', true);
    void info(msg('welcome'), msg('openGallery')).then((choice) => {
      if (choice) void enqueue(commands.gallery);
    });
  }
  return { getState: overlay.getState };
}

exports.activate = activate;
