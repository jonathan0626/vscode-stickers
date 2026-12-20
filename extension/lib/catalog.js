'use strict';
const { msg } = require('./i18n');

const fs = require('node:fs');
const { exts } = require('./library');

function createCatalog(api, lib, settings, warn) {
  // Track the last published snapshot. Theme imports also scan the library internally.
  let published = new Map();
  let skipped = [];

  async function scan(selectedOnly = false) {
    await lib.scan(selectedOnly ? settings.selectedFiles() : undefined);
    const changed =
      published.size !== lib.items.size ||
      skipped.length !== lib.bad.length ||
      lib.bad.some((name, index) => skipped[index] !== name) ||
      [...lib.items].some(([id, item]) => published.get(id)?.rev !== item.rev);
    remember();
    return changed;
  }

  function remember() {
    published = lib.items;
    skipped = lib.bad;
  }

  function entries(view) {
    remember();
    return [...lib.items.values()].map((item) => {
      const { id, name, user, motion, w, h, count, rev } = item;
      const uri = view.asWebviewUri(api.Uri.file(item.path));
      return { id, name, user, motion, w, h, count, rev, src: uri.toString() + '?v=' + rev };
    });
  }

  async function choose(icon = false) {
    const files = await api.window.showOpenDialog({
      title: icon ? msg('chooseIcon') : msg('importLocal'),
      openLabel: icon ? msg('addPreview') : msg('importStickers'),
      defaultUri: api.Uri.file(lib.dir),
      canSelectMany: !icon,
      canSelectFiles: true,
      canSelectFolders: false,
      filters: icon ? { [msg('iconFilter')]: ['png', 'jpg', 'jpeg'] } : { [msg('imageFilter')]: exts },
    });
    if (!files?.length) return [];
    const local = files.filter((file) => file.scheme === 'file');
    if (!local.length) throw new Error(msg('localImages'));
    return local.map((file) => file.fsPath);
  }

  async function openFolder() {
    await lib.init();
    if (!(await api.env.openExternal(api.Uri.file(lib.dir)))) warn(msg('folderFailed', lib.dir));
  }

  function watch(onChange) {
    let timer, watcher;
    function dispose() {
      clearTimeout(timer);
      watcher?.close();
      watcher = undefined;
    }
    try {
      watcher = fs.watch(lib.dir, { persistent: false }, () => {
        clearTimeout(timer);
        timer = setTimeout(onChange, 450);
      });
      watcher.on('error', dispose);
    } catch {
      // Some file systems cannot be watched. Manual refresh always remains available.
    }
    return { dispose };
  }

  return { scan, entries, choose, openFolder, watch };
}

module.exports = { createCatalog };
