'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { createSettings, ns } = require('../extension/lib/host-settings');
const { createOverlay, overlayLine } = require('../extension/lib/overlay');
const { createCatalog } = require('../extension/lib/catalog');
const { createGallery } = require('../extension/lib/gallery');
const { createActions } = require('../extension/lib/gallery-actions');
const { createTransfer } = require('../extension/lib/transfer');
const { renderWebview } = require('../extension/lib/webview');

const root = path.resolve(__dirname, '../extension');
const light = 'Sky Stickers · 晴空';
const dark = 'Sky Stickers · 夜空';

function fixture() {
  const workbench = { colorTheme: 'Original' };
  const values = { workbench, window: {}, [ns]: {} };
  const overrides = {};
  const writes = [];
  const storage = new Map();
  const api = {
    ConfigurationTarget: { Global: 1 },
    window: { tabGroups: { all: [] }, state: { focused: true } },
    workspace: {
      getConfiguration(section) {
        const data = values[section];
        return {
          get: (key, fallback) => overrides[key] ?? data[key] ?? fallback,
          inspect: (key) => ({ globalValue: data[key] }),
          async update(key, value, target) {
            assert.equal(target, api.ConfigurationTarget.Global);
            writes.push([section, key, value]);
            data[key] = value;
          },
        };
      },
    },
  };
  const ctx = {
    extensionPath: root,
    globalState: {
      get: (key) => storage.get(key),
      update: async (key, value) => storage.set(key, value),
    },
  };
  const lib = {
    items: new Map([
      ['sample/whale.png', { key: 'whale' }],
      ['sample/penguin.gif', { key: 'penguin' }],
    ]),
    bad: [],
  };
  const settings = createSettings(api, ctx, lib, {});
  return { api, ctx, settings, workbench, overrides, writes, values, storage, lib };
}

test('restore tracks the global theme under workspace overrides and preserves later changes', async () => {
  const { settings, workbench, overrides, writes } = fixture();
  overrides.colorTheme = dark;
  await settings.theme('light');
  assert.equal(workbench.colorTheme, light);
  assert.equal(settings.choices().theme, 'dark');
  await settings.theme('light');
  assert.equal(writes.length, 1);
  await settings.theme('dark');
  overrides.colorTheme = 'Workspace theme';
  await settings.theme('restore');
  assert.equal(workbench.colorTheme, 'Original');
  await settings.theme('light');
  workbench.colorTheme = 'Manual change';
  await settings.theme('restore');
  assert.equal(workbench.colorTheme, 'Manual change');
  await settings.iconTheme('folders');
  await settings.iconTheme('restore');
  assert.equal(workbench.iconTheme, undefined);
});

test('application settings reject unsupported controls and use bounded values', async () => {
  const { settings, overrides, values, writes } = fixture();
  overrides.leftSize = 250;
  values[ns].cornerSticker = 'user/missing.png';
  values[ns].cornerOpacity = Infinity;
  values[ns].emptyEditorSize = 335;
  assert.equal(settings.choices().corner, 'sample/penguin.gif');
  assert.equal(settings.choices().leftSize, 128);
  assert.equal(settings.choices().opacity, 100);
  assert.equal(settings.choices().centerSize, 256);
  await assert.rejects(settings.apply('unknown', 'off'));
  await assert.rejects(settings.apply('left', 'user/missing.png'));
  await assert.rejects(settings.tune('constructor', 1));
  await assert.rejects(settings.tune('leftSize', '170'));
  await assert.rejects(settings.tune('dimOnHover', 1));
  assert.deepEqual(writes, []);
  await settings.tune('leftSize', -12);
  await settings.tune('leftSize', 72);
  assert.deepEqual(writes, [[ns, 'leftSize', 72]]);
});

test('the 19-field protocol handles zoom, focus, workbench colors and visibility', () => {
  const { api, lib, settings, workbench, values } = fixture();
  workbench.colorTheme = dark;
  workbench.colorCustomizations = { ['[' + dark + ']']: { 'editorGroup.emptyBackground': '#223344' } };
  values.window.zoomLevel = 30;
  const available = { choices: () => ({ ...settings.choices(), available: true }) };
  const line = (visible = false) => overlayLine(api, lib, available, visible);
  const show = line().split(' ');
  assert.equal(show.length, 19);
  assert.deepEqual(show.slice(0, 7), ['show', 'penguin', 'whale', '170', '218', '255', '4.000']);
  assert.deepEqual(show.slice(8), [
    '4',
    '223344',
    '0',
    '0',
    '0',
    'whale',
    '128',
    '255',
    '1',
    '0',
    'explorer',
  ]);
  assert.equal(line(true), 'hide');
  api.window.state.focused = false;
  assert.equal(line(), 'hide');
  api.window.state.focused = true;
  api.window.tabGroups.all = [{ tabs: [{}] }];
  assert.equal(line().split(' ')[2], 'off');
  workbench.colorTheme = 'Hachiware · Existing';
  assert.equal(line(), 'quit');
});

function fakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.messages = [];
  child.stdin.on('data', (data) => child.messages.push(data.toString()));
  return child;
}

test('overlay ignores stale process exits and never launches while hidden or disposed', () => {
  const children = [],
    warnings = [];
  const overlay = createOverlay(
    root,
    'stickers',
    (text) => warnings.push(text),
    () => {
      const child = fakeChild();
      children.push(child);
      return child;
    }
  );
  overlay.send('hide');
  assert.equal(children.length, 0);
  overlay.send('show A');
  overlay.send('show A');
  const first = children[0];
  first.stdout.write('invalid-image\ninvalid-image\n');
  assert.equal(warnings.length, 1);
  overlay.send('quit');
  overlay.send('show A');
  const second = children[1];
  first.emit('exit');
  second.stdout.write('visible\n');
  assert.equal(overlay.getState(), 'visible');
  assert.deepEqual(first.messages, ['show A\n', 'quit\n']);
  second.stdin.emit('error', new Error('closed pipe'));
  assert.equal(overlay.getState(), 'failed');
  assert.equal(warnings.length, 2);
  overlay.send('show A');
  assert.equal(children.length, 2);
  overlay.resume();
  overlay.send('show A');
  overlay.dispose();
  overlay.send('show A');
  assert.equal(children.length, 3);
  assert.deepEqual(children[2].messages, ['show A\n', 'quit\n']);
});

test('brief focus changes reuse the helper and 15 seconds hidden releases it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const children = [];
  const overlay = createOverlay(root, 'stickers', assert.fail, () => {
    const child = fakeChild();
    children.push(child);
    return child;
  });
  overlay.send('show A');
  overlay.send('hide');
  t.mock.timers.tick(14000);
  overlay.send('show A');
  t.mock.timers.tick(2000);
  assert.deepEqual(children[0].messages, ['show A\n', 'hide\n', 'show A\n']);
  overlay.send('hide');
  t.mock.timers.tick(15000);
  assert.equal(children[0].messages.at(-1), 'quit\n');
  overlay.send('show A');
  assert.equal(children.length, 2);
  overlay.dispose();
});

test('a timed out layout probe cannot relaunch until the user retries', () => {
  const children = [];
  const warnings = [];
  const overlay = createOverlay(
    root,
    'stickers',
    (text) => warnings.push(text),
    () => {
      const child = fakeChild();
      children.push(child);
      return child;
    }
  );
  overlay.send('show A');
  children[0].stdout.write('layout-timeout\n');
  children[0].emit('exit');
  overlay.send('hide');
  overlay.send('show B');
  assert.equal(overlay.isPaused(), true);
  assert.equal(overlay.getState(), 'layout-timeout');
  assert.equal(children.length, 1);
  assert.deepEqual(children[0].messages, ['show A\n', 'quit\n']);
  assert.equal(warnings.length, 1);
  overlay.resume();
  overlay.send('show B');
  assert.equal(children.length, 2);
  overlay.dispose();
});

test('missing overlay pipes and delayed spawn errors are reported once', () => {
  const warnings = [];
  const unavailable = new EventEmitter();
  const overlay = createOverlay(
    root,
    'stickers',
    (text) => warnings.push(text),
    () => unavailable
  );
  overlay.send('show A');
  unavailable.emit('error', new Error('missing executable'));
  assert.equal(overlay.getState(), 'failed');
  assert.equal(warnings.length, 1);
  overlay.dispose();
});

test('rendering isolates each nonce and safely embeds names in the JSON model', () => {
  const model = { name: '</script><b>測試</b>@@JS@@' };
  const render = () => renderWebview(root, 'mock-resource:', model);
  const page = render();
  const nonce = (text) => text.match(/script-src 'nonce-([a-f0-9]+)'/)[1];
  assert.notEqual(nonce(page), nonce(render()));
  assert.ok(!page.includes(model.name));
  assert.deepEqual(JSON.parse(page.match(/id="model">([^<]+)<\/script>/)[1]), model);
  assert.match(page, /default-src 'none'/);
});

test('catalog updates only for changed image revisions or skipped files', async () => {
  const { api, lib, settings } = fixture();
  let selected;
  lib.scan = async (ids) => {
    selected = ids;
  };
  const catalog = createCatalog(api, lib, settings);
  assert.equal(await catalog.scan(true), true);
  assert.deepEqual(selected, settings.selectedFiles());
  assert.equal(await catalog.scan(), false);
  assert.equal(selected, undefined);
  lib.items = new Map(lib.items).set('sample/whale.png', { rev: 'new' });
  assert.equal(await catalog.scan(), true);
  lib.bad = ['bad.png'];
  assert.equal(await catalog.scan(), true);
  assert.equal(await catalog.scan(), false);
});

test('a closed panel cannot send stale actions or receive callbacks from a file picker', async () => {
  const env = fixture();
  const { api, lib } = env;
  api.Uri = { file: (name) => name, joinPath: (...parts) => parts.join('/') };
  api.ViewColumn = { Active: 1 };
  const messages = [];
  let panel, actions;
  api.window.createWebviewPanel = () => {
    const view = {
      active: true,
      visible: true,
      webview: {
        cspSource: 'mock-resource:',
        onDidReceiveMessage: (callback) => {
          view.send = callback;
        },
        postMessage: async (message) => {
          messages.push(message);
        },
      },
      onDidChangeViewState() {},
      onDidDispose(callback) {
        view.dispose = callback;
      },
    };
    return (panel = view);
  };
  const files = Promise.withResolvers();
  let copies = 0;
  lib.copy = () => {
    copies++;
  };
  env.catalog = { entries: () => [], choose: () => files.promise };
  env.art = { viewState: () => ({}) };
  env.palette = { summary: () => ({}) };
  env.transfer = { canUndo: () => false, dispose() {} };
  const gallery = createGallery(env, {
    onVisibility() {},
    onMessage: (message, current) => actions.receive(message, current),
  });
  actions = createActions(env, gallery);
  gallery.open();
  const previous = panel;
  const importResult = panel.send({ action: 'import' });
  panel.dispose();
  gallery.open();
  files.resolve(['late.png']);
  await importResult;
  await previous.send({ action: 'apply', target: 'corner', id: 'off' });
  assert.equal(copies, 0);
  assert.deepEqual(env.writes, []);
  gallery.send('imported', { pick: 'user/new.png' });
  assert.deepEqual(messages, []);
  panel.active = false;
  await panel.send({ action: 'ready' });
  await panel.send({ action: 'apply', target: 'corner', id: 'off' });
  assert.deepEqual(env.writes, []);
  panel.active = true;
  gallery.send('settings');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].pick, 'user/new.png');
  await panel.send({ action: 'apply', target: 'corner', id: 'off' });
  assert.equal(messages.at(-1).action, 'done');
  assert.equal(messages.at(-1).forAction, 'apply');
  gallery.dispose();
  gallery.open();
  assert.equal(gallery.exists, false);
});

test('palette-only transfers preserve the gallery, sticker transfers send the new catalog', async () => {
  const results = [];
  const env = fixture();
  env.transfer = { run: async (m) => ({ applied: m.parts }), canUndo: () => true };
  const gallery = {
    send: (action, response) => results.push({ action, ...response }),
    appearance: () => ({ palette: {}, folders: {} }),
    images: () => ({ entries: ['new'] }),
  };
  const actions = createActions(env, gallery);
  for (const part of ['palette', 'stickers']) {
    await actions.receive({ action: 'transfer', parts: [part] }, () => true);
  }
  assert.equal(results[0].action, 'transferResult');
  assert.equal(results[0].entries, undefined);
  assert.deepEqual(results[1].entries, ['new']);
});

test('stale exports refresh the selected preview without reporting an import', async () => {
  const env = fixture();
  const folders = { base: 'folders', rows: [] };
  const results = [];
  env.transfer = createTransfer({ choices: env.settings.choices, art: { state: () => folders } });
  const actions = createActions(env, {
    send: (action, response) => results.push({ action, ...response }),
    appearance: (parts) => {
      assert.deepEqual(parts, ['folders']);
      return { folders };
    },
    images: () => assert.fail('Unexpected catalog refresh'),
  });
  await actions.receive(
    { action: 'transfer', op: 'save', parts: { folders: true }, snapshot: {} },
    () => true
  );
  const [response] = results;
  assert.equal(response.action, 'transferResult');
  assert.equal(response.error, true);
  assert.equal(response.applied, undefined);
  assert.deepEqual(response.reviewChanged, ['folders']);
  assert.equal(response.folders, folders);
});
