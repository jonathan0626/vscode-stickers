'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { localeOf, msg, setLanguage } = require('../extension/lib/i18n');
const { renderWebview } = require('../extension/lib/webview');
const manifest = require('../extension/package.json');
const root = path.resolve(__dirname, '../extension');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const json = (name) => JSON.parse(read(name));

function checkPair(english, chinese) {
  assert.deepEqual(Object.keys(chinese).sort(), Object.keys(english).sort());
  for (const [key, text] of Object.entries(english)) {
    assert.ok(text.trim() && chinese[key].trim(), key);
    assert.doesNotMatch(text, /\p{Script=Han}/u);
    const tokens = (s) => (s.match(/\{\d+\}|command:skyStickers\.\w+/g) || []).sort();
    assert.deepEqual(tokens(text), tokens(chinese[key]), key);
  }
}

test('localized labels keep the same setting keys, theme IDs, shortcuts and commands', () => {
  const english = json('package.nls.json');
  checkPair(english, json('package.nls.zh.json'));
  const tokens = Array.from(JSON.stringify(manifest).matchAll(/%([\w.]+)%/g), (m) => m[1]);
  assert.deepEqual(tokens.sort(), Object.keys(english).sort());
  for (const theme of manifest.contributes.themes) {
    assert.equal(theme.id, json(theme.path).name);
    for (const binding of manifest.contributes.keybindings) assert.ok(binding.when.includes(theme.id));
  }
  for (const name of ['host', 'html', 'webview']) {
    checkPair(json('l10n/' + name + '.en.json'), json('l10n/' + name + '.zh.json'));
  }
});

test('display language changes labels without rewriting imported names or HTML', () => {
  const name = '夜空 {0} $& </script> @@label.palette@@';
  assert.equal(localeOf('zh-Hant'), 'zh');
  assert.equal(localeOf('ZH-CN'), 'zh');
  assert.equal(localeOf('de'), 'en');
  for (const lang of ['en', 'zh-tw', 'en-GB']) {
    setLanguage(lang);
    const zh = lang === 'zh-tw';
    const page = renderWebview(root, 'sample:', { name });
    assert.ok(page.includes(zh ? 'lang="zh-Hant"' : 'lang="en"'));
    assert.ok(page.includes(zh ? '主題分享' : 'Folder Icons'));
    assert.equal(msg('openGallery'), zh ? '開啟貼圖圖庫' : 'Open Sticker Gallery');
    assert.ok(msg('appliedTheme', name).includes(name));
    assert.deepEqual(JSON.parse(page.match(/id="model">([^<]+)<\/script>/)[1]), { name });
    const empty = renderWebview(root, 'sample:', {});
    assert.doesNotMatch(empty, /@@[\w.]+@@/);
    if (!zh) assert.doesNotMatch(empty, /\p{Script=Han}/u);
  }
});

test('host and webview message keys are defined and all parameterized calls supply values', () => {
  for (const folder of ['lib', 'webview']) {
    const domain = folder === 'lib' ? 'host' : 'webview';
    const messages = json('l10n/' + domain + '.en.json');
    const files = fs.readdirSync(path.join(root, folder)).filter((file) => file.endsWith('.js'));
    const sources = files.map((file) => read(folder + '/' + file));
    if (folder === 'lib') sources.push(read('extension.js'));
    for (const source of sources) {
      for (const [, key, end] of source.matchAll(/\bmsg\(\s*'(\w+)'\s*([,)])/g)) {
        assert.ok(Object.hasOwn(messages, key), key);
        if (end === ')') assert.doesNotMatch(messages[key], /\{\d+\}/, key);
      }
    }
  }
});
