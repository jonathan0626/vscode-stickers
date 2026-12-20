'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const styles = ['gallery.css', 'studio.css', 'share.css'];
const scripts = [
  'preview.js',
  'palette-ui.js',
  'folders-ui.js',
  'share-ui.js',
  'studio.js',
  'gallery-ui.js',
];
const assets = new Map();

// Load the bundled assets lazily. Every panel still gets a fresh nonce and model.
function readAssets(root) {
  if (!assets.has(root)) {
    const read = (name) => fs.readFileSync(path.join(root, 'webview', name), 'utf8');
    assets.set(root, {
      template: read('gallery.html'),
      STYLE: styles.map(read).join('\n'),
      JS: scripts.map(read).join('\n;\n'),
    });
  }
  return assets.get(root);
}

function renderWebview(root, cspSource, model) {
  const { template, STYLE, JS } = readAssets(root);
  const parts = {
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
