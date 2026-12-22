'use strict';

// Reuse the shipped template, styles, scripts and two attributed sample files.
// Only the extension host is simulated. No access to a user's VS Code profile.
const fs = require('node:fs');
const path = require('node:path');
const { renderWebview } = require('../extension/lib/webview');
const { localeOf } = require('../extension/lib/i18n');
const { defaults } = require('../extension/lib/palette');
const catalog = require('../extension/lib/samples.json');
const root = path.resolve(__dirname, '../extension');

// This function is serialized into the offline document.
function mockHost() {
  const zh = document.documentElement.lang === 'zh-Hant';
  const applied = zh ? '已套用至預覽。' : 'Applied to preview.';
  const state = JSON.parse(document.getElementById('model').textContent);
  const { settings, palette, folders, entries } = state;
  const notify = (action, data = {}) => window.postMessage({ action, settings, ...data }, '*');
  const tune = {
    leftSize: 'leftSize',
    leftOpacity: 'leftOpacity',
    leftDimOnHover: 'leftDim',
    cornerSize: 'size',
    cornerOpacity: 'opacity',
    dimOnHover: 'dim',
    emptyEditorSize: 'centerSize',
  };

  function theme(value) {
    settings.theme = value === 'restore' ? 'other' : value;
    document.body.className = value === 'light' ? 'vscode-light' : 'vscode-dark';
  }

  function postMessage(m) {
    const localOnly = zh
      ? '此功能需要安裝擴充套件。離線預覽不會讀寫檔案或 VS Code 設定。'
      : 'Install the extension to use this feature. The preview leaves files and settings unchanged.';
    switch (m.action) {
      case 'apply':
        if (m.target === 'corner') settings.shown = m.id !== 'off';
        if (m.target === 'left') settings.leftShown = m.id !== 'off';
        if (m.target === 'center' || m.id !== 'off') settings[m.target] = m.id;
        return notify('done', { forAction: 'apply', note: applied });
      case 'tune':
        settings[tune[m.key]] = m.value;
        break;
      case 'theme':
        theme(m.value);
        break;
      case 'icons':
        settings.icons = m.value === 'restore' ? 'other' : m.value;
        break;
      case 'palette':
        palette[m.mode] = m.op === 'reset' ? palette.defaults[m.mode] : m.colors;
        palette.edited[m.mode] = m.op !== 'reset';
        theme(m.mode);
        return notify('paletteSaved', { mode: m.mode, palette, note: applied });
      case 'folderArt': {
        const same = (r) => r.name.toLowerCase() === m.name.toLowerCase();
        const old = folders.rows.find(same);
        folders.rows = folders.rows.filter((r) => !same(r));
        if (m.op === 'set') {
          const src = (id) => entries.find((e) => e.id === id)?.src;
          const closed = m.closed || old?.closed;
          const open = m.same ? closed : m.open || old?.open;
          folders.base = m.base;
          folders.rows.push({ name: m.name, closed, open, closedSrc: src(closed), openSrc: src(open) });
        }
        settings.icons = folders.rows.length ? 'custom' : folders.base;
        return notify('artSaved', { folders, note: applied });
      }
      case 'refresh':
        return notify('catalog', { entries, bad: [] });
      case 'ready':
        return;
      case 'transfer':
        return notify('transferResult', { note: localOnly, canUndo: false });
      default:
        return notify('error', { forAction: m.action, note: localOnly });
    }
    notify('settings');
  }
  const api = { postMessage };
  window.acquireVsCodeApi = () => api;
}

function preview({ light = false, demo = true, language = 'en' } = {}) {
  const locale = localeOf(language);
  const labels = require('../extension/l10n/host.' + locale + '.json');
  const entries = Object.entries(catalog).map(([filename, meta]) => {
    const bytes = fs.readFileSync(path.join(root, 'media', filename));
    const type = path.extname(filename).slice(1);
    return {
      ...meta,
      name: labels[path.parse(filename).name],
      id: 'sample/' + filename,
      user: false,
      src: `data:image/${type};base64,${bytes.toString('base64')}`,
    };
  });
  const model = {
    entries,
    initial: 'corner',
    page: 'gallery',
    variant: 'sky',
    bad: [],
    canUndo: false,
    settings: {
      corner: 'sample/penguin.gif',
      center: 'sample/whale.png',
      left: 'sample/whale.png',
      leftShown: true,
      leftSize: 128,
      leftOpacity: 100,
      leftDim: true,
      shown: true,
      size: 170,
      centerSize: 218,
      opacity: 100,
      dim: true,
      theme: light ? 'light' : 'dark',
      icons: 'folders',
      available: true,
      conflict: false,
    },
    palette: { defaults, ...defaults, edited: { dark: false, light: false } },
    folders: { rows: [], base: 'folders' },
  };
  const html = renderWebview(root, 'data:', model, locale);
  const nonce = html.match(/<style nonce="([^"]+)"/)[1];
  const script = `<script nonce="${nonce}">( ${mockHost.toString()} )();</script>`;
  const zh = locale === 'zh';
  const hint = zh
    ? '離線預覽 · 變更只在本頁有效。檔案操作需安裝 Windows 版擴充套件。'
    : 'Offline preview. Changes stay on this page. Install the Windows extension to work with files.';
  const banner = demo ? '<p class="foot">' + hint + '</p>' : '';
  const credits = zh ? '範例圖片與授權' : 'Sample images and licenses';
  const notice = demo
    ? '<details class="foot"><summary>' +
      credits +
      '</summary><pre>' +
      ['NOTICE.txt', 'Apache-2.0.txt']
        .map((file) => fs.readFileSync(path.join(root, file), 'utf8'))
        .join('\n')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;') +
      '</pre></details>'
    : '';
  return html
    .replace('<body>', `<body class="vscode-${light ? 'light' : 'dark'}">`)
    .replace('<main>', '<main>' + banner)
    .replace('</main>', notice + '</main>')
    .replace(`<script nonce="${nonce}">`, (tag) => script + tag);
}

if (require.main === module) {
  const file = path.resolve(__dirname, '../.build/stickers.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, preview({ language: process.argv.includes('--zh') ? 'zh' : 'en' }));
  console.log(file);
}
module.exports = { preview };
