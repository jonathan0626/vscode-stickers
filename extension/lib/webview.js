'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { language, localeOf } = require('./i18n');

const styles = ['gallery.css', 'studio.css', 'share.css'];
const scripts = [
  'preview.js',
  'palette-ui.js',
  'folders-ui.js',
  'export-review.js',
  'share-ui.js',
  'studio.js',
  'gallery-ui.js',
];
const assets = new Map();

// Load the bundled assets lazily. Every panel still gets a fresh nonce and model.
function readAssets(root, locale) {
  const key = path.join(root, locale);
  if (!assets.has(key)) {
    const read = (name) => fs.readFileSync(path.join(root, 'webview', name), 'utf8');
    const labels = require('../l10n/html.' + locale + '.json');
    const messages = require('../l10n/webview.' + locale + '.json');
    const template = read('gallery.html').replace(/@@label\.(\w+)@@/g, (_, id) => {
      if (!Object.hasOwn(labels, id)) throw new Error('Missing label ' + id);
      return labels[id].replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
    });
    assets.set(key, {
      template,
      MESSAGES: JSON.stringify(messages).replace(/</g, '\\u003c'),
      STYLE: styles.map(read).join('\n'),
      JS: scripts.map(read).join('\n;\n'),
    });
  }
  return assets.get(key);
}

function renderWebview(root, cspSource, model, locale = language()) {
  const selected = localeOf(locale);
  const { template, STYLE, JS, MESSAGES } = readAssets(root, selected);
  const parts = {
    LANG: selected === 'zh' ? 'zh-Hant' : 'en',
    MESSAGES,
    CSP: cspSource,
    NONCE: randomBytes(18).toString('hex'),
    STYLE,
    JS,
    // Names from local files can contain markup. Keep JSON inside the model tag.
    OPTIONS: JSON.stringify(model).replace(/</g, '\\u003c'),
  };
  return template.replace(/@@([A-Z]+)@@/g, (_, name) => {
    if (!Object.hasOwn(parts, name)) throw new Error('Unknown webview token: ' + name);
    return parts[name];
  });
}

module.exports = { renderWebview };
