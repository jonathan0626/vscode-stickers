'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { createLibrary, inspect } = require('../extension/lib/library');
const { createActions } = require('../extension/lib/gallery-actions');
const { language, msg, setLanguage } = require('../extension/lib/i18n');

const root = path.resolve(__dirname, '../extension');
const media = (file) => fs.readFile(path.join(root, 'media', file));
const animation = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACGFjVEwAAAAEAAAAAHzNZtAAAAAaZmNUTAAAAAAA' +
    'AAABAAAAAQAAAAAAAAAAAAEACgAAWn8w0AAAAA1JREFUeJxj+M/A8B8ABQAB/4mZPR0AAAAaZmNUTAAAAAEAAAAB' +
    'AAAAAQAAAAAAAAAAAAIACgIAtJrCVgAAABFmZEFUAAAAAnicY2D4z/AfAAQBAf9i5+mcAAAAGmZjVEwAAAADAAAA' +
    'AQAAAAEAAAAAAAAAAAADAAoBAThGW1oAAAAPZmRBVAAAAAR4nGNgAAIAAAUAARPCw0AAAAAaZmNUTAAAAAUAAAAB' +
    'AAAAAQAAAAAAAAAAAAQACgABfrfEcQAAAA9mZEFUAAAABnicY2AAAgAABQAB//ld3wAAAABJRU5ErkJggg==',
  'base64'
);

test('APNG frame bounds, count, sequence and blend match the native fixture', () => {
  assert.deepEqual(inspect(animation, 'test.apng'), { w: 1, h: 1, count: 4, motion: true });
  for (const [tag, offset, value] of [
    ['acTL', 0, 241],
    ['fcTL', 0, 2],
    ['fcTL', 4, 2],
    ['fcTL', 12, 1],
    ['fdAT', 0, 9],
    ['fcTL', 22, 4],
  ]) {
    const bad = Buffer.from(animation);
    bad.writeUInt32BE(value, bad.indexOf(tag) + 4 + offset);
    assert.throws(() => inspect(bad, 'test.png'));
  }
});
test('truncated containers and mismatched extensions are rejected before copy', async () => {
  for (const file of ['whale.png', 'penguin.gif']) {
    const bytes = await media(file);
    assert.throws(() => inspect(bytes, 'sample.jpg'));
    for (const size of [8, 14, 45, bytes.length - 1])
      assert.throws(() => inspect(bytes.subarray(0, size), file));
  }
});
test('JPEG dimensions require a complete frame header, scan and end marker', () => {
  // Minimal metadata only. Pixel decoding is tested separately by the native runner.
  const bytes = Buffer.from('ffd8ffc0000b080002000301011100ffda0008010100003f0047ffd9', 'hex');
  assert.equal(inspect(bytes, 'x.JPEG').w, 3);
  assert.throws(() => inspect(bytes.subarray(0, 15), 'x.jpg'));
  assert.throws(() => inspect(bytes.subarray(0, -1), 'x.jpg'));
});
test('duplicate imports preserve bytes, reject unsupported files and reuse entries in place', async (t) => {
  const out = path.join(root, '../.build');
  await fs.mkdir(out, { recursive: true });
  const storage = await fs.mkdtemp(path.join(out, 'copy-'));
  t.after(() => fs.rm(storage, { recursive: true, force: true }));
  const lib = createLibrary(root, storage);
  const original = path.join(root, 'media/whale.png');
  const copy = await lib.copy([original, original, path.join(root, 'NOTICE.txt')]);
  assert.deepEqual(copy.added, ['user/whale.png', 'user/whale (2).png']);
  assert.equal(copy.skips.length, 1);
  const second = path.join(lib.dir, 'whale (2).png');
  assert.deepEqual(await fs.readFile(second), await media('whale.png'));
  assert.deepEqual((await lib.copy([second])).added, ['user/whale (2).png']);
  assert.equal((await fs.readdir(lib.dir)).length, 2);
});

test('a rejected folder icon never enters the gallery or triggers a catalog scan', async (t) => {
  const originalLanguage = language();
  t.after(() => setLanguage(originalLanguage));
  setLanguage('en');
  const out = path.join(root, '../.build');
  await fs.mkdir(out, { recursive: true });
  const storage = await fs.mkdtemp(path.join(out, 'icons-'));
  t.after(() => fs.rm(storage, { recursive: true, force: true }));
  const lib = createLibrary(root, storage);
  await lib.init();
  // The file chooser accepts .png, including APNG files with this extension.
  const animated = path.join(storage, 'animated.png');
  await fs.writeFile(animated, animation);
  const messages = [];
  let chosen = animated;
  let scans = 0;
  const catalog = {
    choose: async () => [chosen],
    async scan() {
      scans++;
      await lib.scan();
      return true;
    },
  };
  const gallery = {
    exists: true,
    images: () => ({ entries: [...lib.items.keys()] }),
    send: (action, fields) => messages.push({ action, ...fields }),
  };
  const actions = createActions({ lib, catalog }, gallery);
  const pick = () => actions.receive({ action: 'pickIcon', slot: 'open' }, () => true);

  await pick();
  assert.deepEqual(await fs.readdir(lib.dir), []);
  assert.equal(scans, 0);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].forAction, 'pickIcon');
  assert.equal(messages[0].action, 'error');
  assert.equal(messages[0].note, msg('fileError', 'animated.png', msg('staticOnly')));

  // Normal sticker import still accepts the same bytes. Rejection in place
  // must leave that existing sticker untouched.
  assert.deepEqual((await lib.copy([animated])).added, ['user/animated.png']);
  chosen = path.join(lib.dir, 'animated.png');
  setLanguage('zh-TW');
  await pick();
  assert.equal(messages.at(-1).action, 'error');
  assert.equal(messages.at(-1).note, msg('fileError', 'animated.png', msg('staticOnly')));
  assert.equal(scans, 0);
  assert.deepEqual(await fs.readFile(chosen), animation);

  chosen = path.join(root, 'media/whale.png');
  await pick();
  assert.equal(scans, 1);
  assert.equal(messages.at(-2).action, 'catalog');
  assert.deepEqual(messages.at(-1), { action: 'iconPicked', slot: 'open', id: 'user/whale.png' });
  assert.equal(lib.items.get('user/animated.png').motion, true);
});

test('the icon picker rechecks an image replaced during the catalog refresh', async () => {
  const id = 'user/changed.png';
  const lib = {
    copy: async () => ({ added: [id], skips: [] }),
    items: new Map(),
  };
  const catalog = {
    choose: async () => ['changed.png'],
    async scan() {
      lib.items.set(id, { id, file: 'changed.png', motion: true });
      return true;
    },
  };
  const results = [];
  const actions = createActions({ lib, catalog }, { send: (action) => results.push(action) });
  await actions.receive({ action: 'pickIcon', slot: 'closed' }, () => true);
  assert.deepEqual(results, ['error']);
});
