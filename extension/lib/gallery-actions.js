'use strict';
const { msg } = require('./i18n');
const { requireFolderIcon } = require('./image-info');

function createActions({ api, lib, settings, palette, art, catalog, transfer, warn }, gallery) {
  async function refresh({ select, background = false } = {}) {
    const changed = await catalog.scan(background && !gallery.exists);
    if ((changed || select) && gallery.exists) {
      gallery.send('catalog', { ...gallery.images(), pick: select });
    }
  }

  async function open(...args) {
    await refresh();
    gallery.open(...args);
  }

  async function importFiles(current = () => true) {
    const files = await catalog.choose();
    if (!files.length || !current()) return;
    const { added, skips } = await lib.copy(files);
    if (skips.length) warn(msg('skipped', skips.length, skips.slice(0, 3).join(msg('separator'))));
    if (!added.length) return;
    await refresh({ select: added[0] });
    if (!current()) return;
    if (!gallery.visible) gallery.open();
    gallery.send('imported', {
      pick: added[0],
      note: msg('imported', added.length),
    });
  }

  async function pickIcon(slot, current) {
    if (!['closed', 'open'].includes(slot)) throw new Error(msg('invalidSlot'));
    const files = await catalog.choose(true);
    if (!current()) return;
    if (!files.length) return gallery.send('iconPicked', { slot });
    const { added, skips } = await lib.copy(files, { folderIcon: true });
    if (!added.length) throw new Error(skips[0] || msg('importFailed'));
    await refresh();
    const image = lib.items.get(added[0]);
    if (!image) throw new Error(msg('missingIcon'));
    // A local image can change between the file picker and the catalog refresh.
    requireFolderIcon(image.file, image);
    if (current()) gallery.send('iconPicked', { slot, id: image.id });
  }

  async function transferTheme(message, current) {
    let result;
    try {
      result = await transfer.run(message);
    } catch (error) {
      result = {
        error: true,
        discard: message.op === 'read',
        note: error.code ? msg('themeAccess') : error.message || msg('themeFailed'),
      };
      if (error.reviewChanged) result.reviewChanged = error.reviewChanged;
    }
    if (!current()) return transfer.dispose();
    // Refresh a stale preview without treating it as an import or resetting drafts.
    const refreshed = result.applied || result.reviewChanged;
    if (refreshed) Object.assign(result, gallery.appearance(refreshed));
    if (refreshed?.includes('stickers')) Object.assign(result, gallery.images());
    gallery.send('transferResult', { ...result, canUndo: transfer.canUndo() });
  }

  async function savePalette({ mode, colors, op }, current) {
    if (!['light', 'dark'].includes(mode) || !['apply', 'reset'].includes(op)) {
      throw new Error(msg('invalidPalette'));
    }
    await palette.save(mode, colors, op === 'reset');
    if (op === 'apply') await settings.theme(mode);
    const name = mode === 'dark' ? msg('dark') : msg('light');
    const note = op === 'reset' ? msg('paletteReset') : msg('paletteApplied', name);
    if (current()) gallery.send('paletteSaved', { mode, palette: palette.summary(), note });
  }

  async function saveFolderArt(message, current) {
    const result = await art.update(message);
    const custom = result.rows.length || result.back;
    await settings.iconTheme(custom ? 'custom' : result.base);
    if (!current()) return;
    let note = msg('iconsReset');
    if (result.rows.length) note = msg('appliedExplorer');
    else if (result.back) note = msg('importedBase');
    gallery.send('artSaved', { folders: gallery.appearance().folders, note });
  }

  const preferences = () =>
    api.commands.executeCommand('workbench.action.openSettings', '@ext:sky-tools.sky-stickers');

  async function receive(message, current) {
    if (!current()) return;
    const { action } = message;
    let note = '';
    try {
      switch (action) {
        case 'ready':
          return gallery.ready();
        case 'transfer':
          return await transferTheme(message, current);
        case 'palette':
          return await savePalette(message, current);
        case 'pickIcon':
          return await pickIcon(message.slot, current);
        case 'folderArt':
          return await saveFolderArt(message, current);
        case 'apply':
          note = await settings.apply(message.target, message.id);
          break;
        case 'import':
          await importFiles(current);
          break;
        case 'folder':
          await catalog.openFolder();
          break;
        case 'refresh':
          await refresh();
          note = msg('refreshedShort');
          break;
        case 'theme':
          await settings.theme(message.value);
          break;
        case 'icons':
          await settings.iconTheme(message.value);
          break;
        case 'settings':
          await preferences();
          break;
        case 'tune':
          await settings.tune(message.key, message.value);
          break;
        default:
          return;
      }
      if (current()) gallery.send('done', { forAction: action, note });
    } catch (error) {
      if (!current()) return;
      note = error.code ? msg('writeFailed') : error.message || msg('checkSettings');
      if (action === 'transfer') {
        gallery.send('transferResult', { error: true, canUndo: transfer.canUndo(), note });
      } else {
        gallery.send('error', { forAction: action, note });
      }
    }
  }

  return { open, refresh, importFiles, receive, preferences };
}

module.exports = { createActions };
