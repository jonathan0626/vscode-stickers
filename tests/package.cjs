'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const spec = require('../extension/package.json');
const packaged = read('packaging/pack-files.txt').trim().split(/\r?\n/);
const all = new Set(packaged);

test('VSIX allowlist covers every runtime module, theme and webview asset', () => {
  assert.equal(all.size, packaged.length);
  assert.ok(all.has('extension/SkyOverlay.exe'));
  for (const file of all) {
    if (!file.startsWith('extension/') || file.endsWith('.exe')) continue;
    assert.ok(fs.statSync(path.join(root, file)).isFile(), file);
    assert.doesNotMatch(file, /custom-cache|node_modules|\.tmp$|\.skytheme$/i);
  }
  for (const dir of ['lib', 'webview', 'native', 'media', 'themes']) {
    for (const name of fs.readdirSync(path.join(root, 'extension', dir), { withFileTypes: true })) {
      if (!name.isFile()) continue;
      const key = `extension/${dir}/${name.name}`;
      if (/\.(js|cs|json|html|css)$/.test(key)) assert.ok(all.has(key), 'Missing runtime asset ' + key);
    }
  }
  const resources = [
    spec.main,
    spec.icon,
    ...spec.contributes.themes.map((t) => t.path),
    ...spec.contributes.iconThemes.map((t) => t.path),
  ];
  for (const file of resources) assert.ok(all.has(path.posix.join('extension', file)), file);
});
test('updates keep the public extension identity, shortcuts and settings scope', () => {
  assert.equal(spec.publisher + '.' + spec.name, 'sky-tools.sky-stickers');
  const { commands, keybindings, configuration } = spec.contributes;
  assert.equal(new Set(commands.map((c) => c.command)).size, commands.length);
  for (const binding of keybindings) assert.ok(commands.some((c) => c.command === binding.command));
  for (const item of Object.values(configuration.properties)) assert.equal(item.scope, 'application');
  assert.ok(read('packaging/extension.vsixmanifest').includes('Value="' + spec.engines.vscode + '"'));
});
