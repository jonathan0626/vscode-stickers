'use strict';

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
    if (skips.length) warn('已略過 ' + skips.length + ' 個檔案。' + skips.slice(0, 3).join('、'));
    if (!added.length) return;
    await refresh({ select: added[0] });
    if (!current()) return;
    if (!gallery.visible) gallery.open();
    gallery.send('imported', {
      pick: added[0],
      note: '已匯入 ' + added.length + ' 張，選好位置後即可套用',
    });
  }

  async function pickIcon(slot, current) {
    if (!['closed', 'open'].includes(slot)) throw new Error('無效的圖示位置。');
    const files = await catalog.choose(true);
    if (!current()) return;
    if (!files.length) return gallery.send('iconPicked', { slot });
    const { added } = await lib.copy(files);
    if (!added.length) throw new Error('無法匯入圖片，請確認格式與檔案大小。');
    await refresh();
    const image = lib.items.get(added[0]);
    if (!image || image.motion || !/\.(png|jpe?g)$/i.test(image.file)) {
      throw new Error('資料夾圖示請用靜態 PNG 或 JPG，動圖可以在貼圖圖庫使用。');
    }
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
        note: error.code
          ? '無法存取主題或設定，請確認檔案位置與寫入權限。'
          : error.message || '主題操作失敗。',
      };
    }
    if (!current()) return transfer.dispose();
    // Sticker imports already scan the library. Other imports need no image list.
    if (result.applied) Object.assign(result, gallery.appearance());
    if (result.applied?.includes('stickers')) Object.assign(result, gallery.images());
    gallery.send('transferResult', { ...result, canUndo: transfer.canUndo() });
  }

  async function savePalette({ mode, colors, op }, current) {
    if (!['light', 'dark'].includes(mode) || !['apply', 'reset'].includes(op)) {
      throw new Error('無效的配色選項。');
    }
    await palette.save(mode, colors, op === 'reset');
    if (op === 'apply') await settings.theme(mode);
    const name = mode === 'dark' ? '夜空' : '晴空';
    const note = op === 'reset' ? '已還原這個模式的配色。' : '已套用到' + name + '。';
    if (current()) gallery.send('paletteSaved', { mode, palette: palette.summary(), note });
  }

  async function saveFolderArt(message, current) {
    const result = await art.update(message);
    const custom = result.rows.length || result.back;
    await settings.iconTheme(custom ? 'custom' : result.base);
    if (!current()) return;
    let note = '已還原內建資料夾圖示。';
    if (result.rows.length) note = '已套用至檔案總管。';
    else if (result.back) note = '已套用匯入的資料夾底圖。';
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
          note = '已重新整理';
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
      note = error.code
        ? '設定或圖片無法寫入，請確認檔案權限。'
        : error.message || '操作失敗，請檢查檔案及使用者設定。';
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
