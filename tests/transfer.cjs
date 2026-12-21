'use strict';

// Exercise the real v1 codec, library, palette and icon writer under a temporary
// extension path. Only the VS Code configuration store and file pickers are fake.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
require('../extension/lib/i18n').setLanguage('zh-tw');
const { createTransfer } = require('../extension/lib/transfer');
const { collect, decode, encode, leaf, parts, token, write } = require('../extension/lib/theme-pack');
const { createLibrary } = require('../extension/lib/library');
const { createPalette, defaults } = require('../extension/lib/palette');
const { createFolders } = require('../extension/lib/folder-art');

const root = path.resolve(__dirname, '../extension');
const output = path.resolve(root, '../.build');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const key = token(png);
const base = { version: 1, title: '測試主題', source: 'sky' };
const palette = { mode: 'light', ...defaults };
const stickers = {
  corner: key,
  center: null,
  size: 160,
  centerSize: 190,
  shown: true,
  opacity: 82,
  dim: false,
  list: [{ key, name: 'pixel' }],
};
const folders = { active: 'custom', base: 'folders', rows: [{ name: 'src', open: key, closed: key }] };
const all = { palette: true, folders: true, stickers: true };

function bundle(sections) {
  const data = new Map();
  if (sections.stickers || sections.folders) data.set(key, png);
  return Buffer.concat(encode({ ...base, ...sections }, data));
}

async function fixture(t) {
  await fs.mkdir(output, { recursive: true });
  const dir = await fs.mkdtemp(path.join(output, 'theme-'));
  t.after(async () => {
    assert.equal(path.dirname(dir), output);
    await fs.rm(dir, { recursive: true, maxRetries: 3 });
  });
  await fs.mkdir(path.join(dir, 'themes'));
  const file = path.join(dir, 'sample.skytheme');
  const config = new Map([
    ['workbench.colorTheme', 'Custom theme'],
    ['workbench.iconTheme', 'Custom icons'],
    ['workbench.colorCustomizations', { '[Existing]': { 'editor.foreground': '#444444' } }],
    ['skyStickers.cornerSize', 100],
    ['skyStickers.leftSticker', 'user/mine.png'],
  ]);
  const state = new Map();
  function update(map, key, value) {
    if (value === undefined) map.delete(key);
    else map.set(key, JSON.parse(JSON.stringify(value)));
  }
  const ctx = {
    extensionPath: dir,
    globalStorageUri: { fsPath: dir },
    globalState: { get: (k) => state.get(k), update: async (k, v) => update(state, k, v) },
  };
  const uri = (fsPath) => ({ scheme: 'file', fsPath });
  const api = {
    Uri: { file: uri },
    ConfigurationTarget: { Global: 1 },
    ColorThemeKind: { Dark: 2 },
    window: {
      showOpenDialog: async () => [uri(file)],
      showSaveDialog: async () => uri(file),
      activeColorTheme: { kind: 2 },
    },
    workspace: {
      getConfiguration: (section) => ({
        inspect: (key) => ({ globalValue: config.get(section + '.' + key) }),
        update: async (key, value, target) => {
          assert.equal(target, 1);
          update(config, section + '.' + key, value);
        },
      }),
    },
  };
  const lib = createLibrary(root, dir);
  await lib.init();
  const env = {
    ns: 'skyStickers',
    source: 'sky',
    api,
    ctx,
    lib,
    art: createFolders(ctx, lib),
    palette: createPalette(api, ctx),
    set: (k, v) => api.workspace.getConfiguration('skyStickers').update(k, v, 1),
    theme: async (value) => {
      await ctx.globalState.update('previous.colorTheme', {
        defined: true,
        value: config.get('workbench.colorTheme'),
      });
      await api.workspace.getConfiguration('workbench').update('colorTheme', value, 1);
    },
    iconTheme: async (value) =>
      api.workspace.getConfiguration('workbench').update('iconTheme', value, 1),
    choices: () => ({
      icons: config.get('workbench.iconTheme') === 'custom' ? 'custom' : 'other',
      theme: 'other',
    }),
  };
  const transfer = createTransfer(env);
  const preview = async (sections) => {
    await fs.writeFile(file, bundle(sections));
    return transfer.run({ op: 'read' });
  };
  const apply = (nonce, selection = all) => transfer.run({ op: 'apply', nonce, parts: selection });
  const undo = () => transfer.run({ op: 'undo' });
  return { env, lib, file, config, state, transfer, preview, apply, undo };
}

test('v1 round trip deduplicates shared assets and migrates legacy placement', () => {
  const sections = {
    folders,
    palette,
    stickers: {
      ...stickers,
      left: key,
      leftDim: false,
      leftShown: true,
      leftSize: 90,
      leftOpacity: 90,
      placement: 'editor',
    },
  };
  const encoded = bundle(sections);
  const decoded = decode(encoded);
  assert.equal(decoded.meta.stickers.placement, 'explorer');
  assert.equal(decoded.meta.stickers.left, key);
  assert.equal(decoded.data.size, 1);
  assert.deepEqual(decoded.data.get(key), png);
  assert.deepEqual(Buffer.concat(encode(decoded.meta, decoded.data)), encoded);
});

test('v1 codec rejects truncation, invalid metadata, wrong hashes and unreferenced assets', () => {
  const encoded = bundle({ stickers });
  assert.throws(() => decode(encoded.subarray(0, -1)));
  const changed = Buffer.from(encoded);
  changed[changed.length - 33] ^= 1;
  assert.throws(() => decode(changed), /損毀/);
  // A valid outer checksum cannot legitimize a mismatched image hash.
  function resign(bytes) {
    createHash('sha256')
      .update(bytes.subarray(0, -32))
      .digest()
      .copy(bytes, bytes.length - 32);
    return bytes;
  }
  assert.throws(() => decode(resign(changed)));
  const broken = Buffer.from(encoded);
  broken[broken.indexOf(base.title)] = 0xff;
  assert.throws(() => decode(resign(broken)), /無法讀取主題資料/);
  assert.throws(() => encode({ ...base, palette }, new Map([[key, png]])), /未使用/);
  assert.throws(() => encode({ ...base, stickers }, new Map([['other.png', png]])), /圖片不完整/);
  assert.throws(
    () => bundle({ stickers: { ...stickers, list: [...stickers.list, ...stickers.list] } }),
    /清單/
  );
  assert.throws(() => bundle({ stickers: { ...stickers, corner: null } }), /缺少/);
  assert.throws(() => bundle({ folders: { ...folders, paused: 'false' } }));
});

test('selection flags and Windows filenames are constrained before use', () => {
  for (const choice of [
    undefined,
    null,
    'stickers',
    {},
    [],
    { stickers: 'yes' },
    { palette: true, other: true },
  ])
    assert.throws(() => parts(choice));
  assert.deepEqual(parts({ stickers: false, folders: true }), ['folders']);
  assert.equal(leaf('CON.txt'), '_CON.txt');
  assert.equal(leaf('...'), '貼圖');
  assert.doesNotMatch(leaf('..\\..\\file/<bad>?*'), /[\\/:*?"<>|]/);
});

test('preview is read-only, cancellation and a new preview retire earlier tokens', async (t) => {
  const { env, transfer, preview, apply, config, lib } = await fixture(t);
  const before = structuredClone(config);
  const first = await preview({ stickers });
  assert.equal(first.incoming.stickers.corner.name, 'pixel');
  assert.deepEqual(await fs.readdir(lib.dir), []);
  const next = await preview({ palette });
  await assert.rejects(apply(first.nonce, { stickers: true }), /過期/);
  await assert.rejects(apply(next.nonce, { folders: true }), /主題檔內/);
  await assert.rejects(apply(next.nonce, {}), /至少/);
  env.api.window.showOpenDialog = async () => [];
  assert.equal((await transfer.run({ op: 'read' })).discard, true);
  await assert.rejects(apply(next.nonce, { palette: true }), /過期/);
  assert.deepEqual(config, before);
  assert.equal(transfer.canUndo(), false);
});

test('a disposed picker cannot repopulate a preview in a different panel', async (t) => {
  const { env, file, transfer } = await fixture(t);
  let resolve;
  env.api.window.showOpenDialog = () =>
    new Promise((done) => {
      resolve = done;
    });
  const pending = transfer.run({ op: 'read' });
  await assert.rejects(transfer.run({ op: 'read' }), /稍候/);
  transfer.dispose();
  resolve([env.api.Uri.file(file)]);
  await assert.rejects(pending, /過期/);
});

test('palette-only imports, undo and exports do not depend on the gallery', async (t) => {
  const { lib, config, state, preview, apply, undo, transfer, file } = await fixture(t);
  lib.scan = async () => assert.fail('Unexpected gallery scan');
  const before = structuredClone(config);
  const { nonce } = await preview({ palette, folders, stickers });
  assert.deepEqual((await apply(nonce, { palette: true })).applied, ['palette']);
  assert.equal(config.get('workbench.colorTheme'), 'light');
  assert.equal(config.get('workbench.iconTheme'), 'Custom icons');
  assert.equal(config.get('skyStickers.cornerSize'), 100);
  transfer.dispose();
  assert.equal(transfer.canUndo(), true);
  await undo();
  assert.deepEqual(config, before);
  assert.equal(state.size, 0);
  await transfer.run({ op: 'save', parts: { palette: true }, title: '僅配色' });
  const result = decode(await fs.readFile(file));
  assert.equal(result.meta.title, '僅配色');
  assert.equal(result.data.size, 0);
});

test('new sticker collisions preserve originals and old packs leave Explorer edits outside undo', async (t) => {
  const { lib, config, preview, apply, undo, transfer } = await fixture(t);
  const original = path.join(lib.dir, 'pixel.png');
  const added = path.join(lib.dir, 'pixel (2).png');
  await fs.writeFile(original, 'unrelated original');
  const { nonce } = await preview({ stickers });
  await apply(nonce, { stickers: true });
  assert.equal(config.get('skyStickers.cornerSticker'), 'user/pixel (2).png');
  assert.equal(config.get('skyStickers.emptyEditorSticker'), 'off');
  await assert.rejects(apply(nonce, { stickers: true }), /過期/);
  config.set('skyStickers.leftSticker', 'user/custom.png');
  await undo();
  assert.equal(config.get('skyStickers.leftSticker'), 'user/custom.png');
  assert.equal(config.get('skyStickers.cornerSize'), 100);
  assert.equal(config.has('skyStickers.cornerSticker'), false);
  assert.equal(transfer.canUndo(), false);
  assert.equal(await fs.readFile(original, 'utf8'), 'unrelated original');
  assert.deepEqual(await fs.readFile(added), png);
  await apply((await preview({ stickers })).nonce, { stickers: true });
  assert.deepEqual((await fs.readdir(lib.dir)).sort(), ['pixel (2).png', 'pixel.png']);
});

test('undo detects edits to imported settings before touching any of them', async (t) => {
  const { config, preview, apply, undo } = await fixture(t);
  await apply((await preview({ stickers })).nonce, { stickers: true });
  config.set('skyStickers.cornerSize', 213);
  const expected = structuredClone(config);
  await assert.rejects(undo(), /保留新調整/);
  assert.deepEqual(config, expected);
});

test('a failed undo rolls back changes already made and can be retried', async (t) => {
  const { env, config, preview, apply, undo, transfer } = await fixture(t);
  await apply((await preview({ stickers })).nonce, { stickers: true });
  const expected = structuredClone(config);
  const get = env.api.workspace.getConfiguration;
  env.api.workspace.getConfiguration = (section) => {
    const current = get(section);
    return {
      ...current,
      update: async (k, ...args) => {
        if (k === 'cornerSize') throw Error('Locked');
        await current.update(k, ...args);
      },
    };
  };
  await assert.rejects(undo(), /Locked/);
  assert.deepEqual(config, expected);
  assert.equal(transfer.canUndo(), true);
  env.api.workspace.getConfiguration = get;
  await undo();
  assert.equal(config.get('skyStickers.cornerSize'), 100);
});

test('failure in the final stage rolls back settings, folder rules and newly written images', async (t) => {
  const { env, lib, config, state, preview, apply, transfer } = await fixture(t);
  const before = structuredClone(config);
  const { nonce } = await preview({ palette, folders, stickers });
  env.theme = async () => {
    throw Error('Theme unavailable');
  };
  await assert.rejects(apply(nonce), /Theme unavailable/);
  assert.deepEqual(config, before);
  assert.deepEqual(env.art.state(), { base: 'folders', rows: [] });
  assert.deepEqual(
    [...state.keys()].filter((k) => k !== 'skyStickers.folderArt.v1'),
    []
  );
  assert.deepEqual(await fs.readdir(lib.dir), []);
  assert.deepEqual(await fs.readdir(env.art.directory), []);
  assert.equal(transfer.canUndo(), false);
});

test('rollback keeps files edited during the import and previously created icons', async (t) => {
  const { env, lib, config, preview, apply } = await fixture(t);
  const added = path.join(lib.dir, 'pixel.png');
  await fs.mkdir(env.art.directory);
  await fs.writeFile(path.join(env.art.directory, key), png);
  const { nonce } = await preview({ palette, folders, stickers });
  env.theme = async () => {
    await fs.writeFile(added, 'manual replacement');
    throw Error('Failed');
  };
  await assert.rejects(apply(nonce), /Failed/);
  assert.equal(await fs.readFile(added, 'utf8'), 'manual replacement');
  assert.deepEqual(await fs.readFile(path.join(env.art.directory, key)), png);
  assert.equal(config.get('workbench.iconTheme'), 'Custom icons');
});

test('successful import and undo restore customizations while keeping the sticker available', async (t) => {
  const { env, lib, config, preview, apply, undo } = await fixture(t);
  const before = structuredClone(config);
  const { nonce } = await preview({ palette, folders, stickers });
  await apply(nonce);
  assert.equal(config.get('workbench.colorTheme'), 'light');
  assert.equal(config.get('workbench.iconTheme'), 'custom');
  assert.equal(config.get('skyStickers.cornerSticker'), 'user/pixel.png');
  await undo();
  assert.deepEqual(config, before);
  assert.deepEqual(env.art.state().rows, []);
  assert.deepEqual(await fs.readFile(path.join(lib.dir, 'pixel.png')), png);
});

test('closing a panel during import rolls back settings and newly created images', async (t) => {
  const { env, lib, config, preview, apply, transfer } = await fixture(t);
  const before = structuredClone(config);
  const { nonce } = await preview({ stickers });
  const set = env.set;
  env.set = async (k, v) => {
    await set(k, v);
    transfer.dispose();
  };
  await assert.rejects(apply(nonce, { stickers: true }), /過期/);
  assert.deepEqual(config, before);
  assert.deepEqual(await fs.readdir(lib.dir), []);
  assert.equal(transfer.canUndo(), false);
});

test('rollback preserves concurrent edits and assets when settings cannot safely be restored', async (t) => {
  const { env, lib, config, preview, apply } = await fixture(t);
  const { nonce } = await preview({ stickers, palette });
  env.theme = async () => {
    config.set('skyStickers.cornerSticker', 'user/later.png');
    throw Error('Unexpected change');
  };
  await assert.rejects(apply(nonce, { stickers: true, palette: true }), /無法復原/);
  assert.equal(config.get('skyStickers.cornerSticker'), 'user/later.png');
  assert.equal(config.get('skyStickers.cornerSize'), 100);
  assert.deepEqual(await fs.readFile(path.join(lib.dir, 'pixel.png')), png);
});

test('inactive icon rules preserve the local theme; undo still restores the rules', async (t) => {
  const { env, config, preview, apply, undo } = await fixture(t);
  const { nonce } = await preview({ folders: { ...folders, active: 'other' } });
  await apply(nonce, { folders: true });
  assert.deepEqual(env.art.state().rows, folders.rows);
  assert.equal(config.get('workbench.iconTheme'), 'Custom icons');
  await undo();
  assert.deepEqual(env.art.state().rows, []);
});

test('export matches the reviewed placements, catalog revisions and bytes on disk', async (t) => {
  const { env, lib, file, transfer } = await fixture(t);
  const userFile = path.join(lib.dir, 'pixel.png');
  await fs.writeFile(userFile, png);
  await lib.scan();
  env.choices = () => ({
    ...stickers,
    corner: 'user/pixel.png',
    center: 'off',
    left: 'off',
    theme: 'light',
  });
  const snapshot = {
    positions: ['off', 'off', 'user/pixel.png'],
    images: [['user/pixel.png', lib.items.get('user/pixel.png').rev]],
  };
  const message = { op: 'save', parts: { stickers: true }, title: 'Test', scope: 'active', snapshot };
  await transfer.run(message);
  const prior = await fs.readFile(file);
  await fs.writeFile(
    userFile,
    await fs.readFile(path.resolve(__dirname, '../extension/media/whale.png'))
  );
  await assert.rejects(transfer.run(message), /圖片已變更/);
  await lib.scan();
  await assert.rejects(transfer.run(message), /圖庫或位置已變更/);
  assert.deepEqual(await fs.readFile(file), prior);
});

test('export keeps every placement but counts identical stickers once under the active name', async (t) => {
  const { env, lib } = await fixture(t);
  await fs.copyFile(path.join(root, 'media/penguin.gif'), path.join(lib.dir, 'Dance.gif'));
  await fs.copyFile(path.join(root, 'media/whale.png'), path.join(lib.dir, 'Copy.png'));
  await lib.scan();
  env.choices = () => ({
    ...stickers,
    corner: 'user/Dance.gif',
    center: 'sample/whale.png',
    left: 'sample/penguin.gif',
    leftShown: true,
    leftSize: 128,
    leftOpacity: 100,
    leftDim: true,
  });
  for (const scope of ['active', 'mine', 'all']) {
    const pack = await collect(env, { parts: { stickers: true }, scope, title: 'Copies' });
    const { meta, data } = decode(Buffer.concat(pack.buffers));
    const { list, left, center, corner } = meta.stickers;
    assert.equal(data.size, 2);
    assert.deepEqual(list, [
      { key: corner, name: 'Dance' },
      { key: center, name: lib.items.get('sample/whale.png').name },
    ]);
    assert.equal(left, corner);
  }
});

test('export scopes are bounded and an aborted write preserves the previous theme file', async (t) => {
  const { env, lib, file, transfer } = await fixture(t);
  await fs.writeFile(path.join(lib.dir, 'pixel.png'), png);
  await lib.scan();
  env.choices = () => ({
    ...stickers,
    corner: 'sample/whale.png',
    center: 'off',
    left: 'off',
    theme: 'light',
  });
  for (const [scope, count] of [
    ['active', 1],
    ['mine', 2],
    ['all', 3],
  ]) {
    const pack = await collect(env, { parts: { stickers: true }, scope, title: 'Export' });
    assert.equal(decode(Buffer.concat(pack.buffers)).data.size, count);
  }
  const previous = bundle({ palette });
  await fs.writeFile(file, previous);
  env.api.window.showSaveDialog = async () => undefined;
  assert.match(
    (await transfer.run({ op: 'save', parts: { palette: true }, title: 'Cancelled' })).note,
    /取消/
  );
  await assert.rejects(write(file, [Buffer.from('incomplete'), null]));
  assert.deepEqual(await fs.readFile(file), previous);
  assert.ok(!(await fs.readdir(path.dirname(file))).some((name) => name.endsWith('.tmp')));
});
