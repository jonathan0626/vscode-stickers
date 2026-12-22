'use strict';
const { msg } = require('./i18n');

// v1: SKYTHEME | u32LE metadata size | UTF-8 JSON | concatenated images | SHA-256.
// Only content IDs link the sections to images. No library path is serialized.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const { inspect } = require('./library');
const { safe, allTokens } = require('./folder-art');
const { clean } = require('./palette');
const { exportSources } = require('../webview/export-review');

const SIGNATURE = Buffer.from('SKYTHEME');
const HEADER = SIGNATURE.length + 4;
const FOOTER = 32;
const MAX = 128 * 1024 * 1024;
const MAX_META = 1024 * 1024;
const MAX_IMG = 8 * 1024 * 1024;
const MAX_IMAGES = 768;
const MAX_STICKERS = 512;
const SECTIONS = ['palette', 'folders', 'stickers'];
const INVALID = /[\x00-\x1f\x7f\\/:*?"<>|\u202A-\u202E\u2066-\u2069]/;
const TOO_LARGE = msg('oversizedTheme');
const BAD_IMAGE = msg('imageMissing');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ext = (bytes) => (bytes[0] === 255 ? 'jpg' : bytes[0] === 71 ? 'gif' : 'png');
const token = (bytes) => digest(bytes) + '.' + ext(bytes);
const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const bool = (x) => typeof x === 'boolean';
const size = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const titleOK = (x) =>
  typeof x === 'string' && size(x.length, 1, 56) && x.trim() === x && !INVALID.test(x);

function ok(value, message = msg('invalidFile')) {
  if (!value) throw Error(message);
}

function leaf(name) {
  const normalized = typeof name === 'string' ? name.normalize('NFC') : '';
  const result =
    normalized
      .replace(new RegExp(INVALID, 'g'), '_')
      .trim()
      .slice(0, 90)
      .replace(/[\uD800-\uDBFF]$/, '')
      .replace(/^[. ]+|[. ]+$/g, '') || msg('sticker');
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(\..*|$)/i.test(result) ? '_' + result : result;
}

function checked(bytes) {
  ok(Buffer.isBuffer(bytes) && size(bytes.length, 1, MAX_IMG), msg('imageLimit'));
  return inspect(bytes, 'image.' + ext(bytes));
}

// Read exactly the size we approved, even if another process grows or replaces the file.
async function regular(file, max = MAX_IMG) {
  const st = await fs.lstat(file);
  const message = max === MAX ? msg('localTheme') : BAD_IMAGE;
  ok(st.isFile() && !st.isSymbolicLink() && size(st.size, 1, max), message);
  const handle = await fs.open(file, 'r');
  const changed = msg('fileChanged');
  try {
    const data = Buffer.allocUnsafe(st.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
      ok(bytesRead > 0, changed);
      offset += bytesRead;
    }
    const final = await handle.stat();
    ok(
      ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every((k) => st[k] === final[k]),
      changed
    );
    return data;
  } finally {
    await handle.close();
  }
}

function parts(selection) {
  ok(
    obj(selection) && Object.keys(selection).every((k) => SECTIONS.includes(k) && bool(selection[k])),
    msg('invalidParts')
  );
  const selected = SECTIONS.filter((k) => Object.hasOwn(selection, k) && selection[k]);
  ok(selected.length, msg('choosePart'));
  return selected;
}

function validateStickers(s, images, needed) {
  ok(
    obj(s) &&
      size(s.size, 72, 320) &&
      size(s.centerSize, 100, 256) &&
      size(s.opacity, 10, 100) &&
      bool(s.shown) &&
      bool(s.dim)
  );
  ok(Array.isArray(s.list) && s.list.length <= MAX_STICKERS, msg('stickerLimit'));
  const used = new Set();
  const list = s.list.map((item) => {
    ok(
      obj(item) &&
        typeof item.name === 'string' &&
        item.name.length <= 100 &&
        images.has(item.key) &&
        !used.has(item.key),
      msg('invalidList')
    );
    used.add(item.key);
    needed.add(item.key);
    return { name: leaf(item.name), key: item.key };
  });
  ok(
    (s.corner === null || used.has(s.corner)) &&
      (s.center === null || used.has(s.center)) &&
      (!s.shown || s.corner !== null),
    msg('missingSelected')
  );
  const result = {
    corner: s.corner,
    center: s.center,
    shown: s.shown,
    dim: s.dim,
    size: s.size,
    centerSize: s.centerSize,
    opacity: s.opacity,
    list,
  };
  // Early v1 files omit Explorer settings. Their absence means leave the local slot alone.
  if (s.left !== undefined) {
    ok(
      used.has(s.left) &&
        bool(s.leftShown) &&
        bool(s.leftDim) &&
        size(s.leftSize, 72, 320) &&
        size(s.leftOpacity, 10, 100),
      msg('invalidExplorer')
    );
    ok([undefined, 'editor', 'explorer'].includes(s.placement), msg('invalidLeft'));
    Object.assign(result, {
      placement: 'explorer',
      left: s.left,
      leftShown: s.leftShown,
      leftSize: s.leftSize,
      leftOpacity: s.leftOpacity,
      leftDim: s.leftDim,
    });
  }
  return result;
}

function validate(m, images) {
  ok(obj(m) && m.version === 1, msg('unsupportedTheme'));
  ok(titleOK(m.title) && ['sky', 'fan'].includes(m.source));
  const needed = new Set();
  const result = { title: m.title, source: m.source, version: 1 };
  if (m.palette !== undefined) {
    const p = m.palette;
    ok(obj(p) && ['light', 'dark', 'other'].includes(p.mode));
    result.palette = { mode: p.mode, light: clean(p.light), dark: clean(p.dark) };
  }
  if (m.folders !== undefined) {
    const f = m.folders;
    ok(obj(f) && ['other', 'folders', 'all', 'custom'].includes(f.active));
    ok(f.paused === undefined || bool(f.paused));
    const value = safe(f);
    ok(f.active !== 'custom' || value.rows.length || value.back);
    for (const key of allTokens(value)) {
      ok(images.has(key) && /\.(png|jpg)$/.test(key) && !images.get(key).motion, msg('missingStatic'));
      needed.add(key);
    }
    result.folders = { ...value, active: f.active };
  }
  if (m.stickers !== undefined) result.stickers = validateStickers(m.stickers, images, needed);
  ok(result.palette || result.folders || result.stickers);
  ok(needed.size === images.size, msg('unusedFiles'));
  return result;
}

// Encoding and decoding enforce the same image IDs and limits. Inspect shared icons only once.
function verifyImages(data) {
  ok(data instanceof Map && data.size <= MAX_IMAGES, TOO_LARGE);
  const images = new Map();
  let total = HEADER + FOOTER;
  for (const [key, bytes] of data) {
    images.set(key, checked(bytes));
    total += bytes.length;
    ok(total <= MAX, TOO_LARGE);
    ok(key === token(bytes), msg('incompleteImage'));
  }
  return images;
}

function encode(meta, data) {
  const m = validate(meta, verifyImages(data));
  m.images = Array.from(data, ([key, b]) => ({ key, length: b.length }));
  const json = Buffer.from(JSON.stringify(m));
  ok(json.length <= MAX_META);
  const len = Buffer.alloc(4);
  len.writeUInt32LE(json.length);
  const buffers = [Buffer.from(SIGNATURE), len, json, ...data.values()];
  ok(buffers.reduce((n, b) => n + b.length, FOOTER) <= MAX, TOO_LARGE);
  const sha = createHash('sha256');
  for (const b of buffers) sha.update(b);
  buffers.push(sha.digest());
  return buffers;
}

function decode(buf) {
  ok(
    Buffer.isBuffer(buf) &&
      size(buf.length, HEADER + FOOTER + 2, MAX) &&
      buf.subarray(0, SIGNATURE.length).equals(SIGNATURE),
    msg('chooseTheme')
  );
  const length = buf.readUInt32LE(SIGNATURE.length),
    end = buf.length - FOOTER;
  ok(
    length <= MAX_META &&
      length + HEADER <= end &&
      digest(buf.subarray(0, end)) === buf.subarray(end).toString('hex'),
    msg('damagedTheme')
  );
  let m;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(HEADER, HEADER + length));
    m = JSON.parse(json);
  } catch {
    throw Error(msg('readTheme'));
  }
  ok(obj(m) && Array.isArray(m.images) && m.images.length <= MAX_IMAGES);
  const data = new Map();
  let pos = HEADER + length;
  for (const row of m.images) {
    ok(obj(row) && size(row.length, 1, MAX_IMG) && pos + row.length <= end && !data.has(row.key));
    data.set(row.key, buf.subarray(pos, pos + row.length));
    pos += row.length;
  }
  ok(pos === end);
  const images = verifyImages(data);
  return { meta: validate(m, images), data, bytes: buf.length, images };
}

async function collectFolders(art, state, active, add) {
  const builtin = ['all', 'folders'].includes(active);
  const current = { base: builtin ? active : state.base, rows: state.rows, active };
  if (state.paused && active === 'custom') current.paused = true;
  const stock = builtin || (!state.back && active === 'custom') ? await art.stock(current.base) : null;
  const back = stock?.back || state.back;
  if (back) current.back = back;
  for (const key of allTokens(current)) {
    const bytes = stock?.data.get(key) || (await regular(path.join(art.directory, key)));
    ok(add(bytes) === key, msg('changedRule'));
  }
  return current;
}

async function collectStickers(sources, c, add) {
  const items = new Map(sources.map((item) => [item.id, item]));
  const active = new Set([c.corner, c.center]);
  if (c.left && c.left !== 'off') active.add(c.left);
  for (const id of items.keys()) active.add(id);
  const keys = new Map(),
    names = new Map();
  for (const id of active) {
    if (id === 'off') continue;
    const item = items.get(id);
    ok(item, msg('movedSticker'));
    const key = add(await regular(item.path));
    ok(key.startsWith(item.rev), msg('changedImage'));
    keys.set(id, key);
    if (!names.has(key)) names.set(key, leaf(item.name));
    ok(names.size <= MAX_STICKERS, msg('reduceStickers'));
  }
  const result = {
    corner: keys.get(c.corner) || null,
    center: keys.get(c.center) || null,
    shown: c.shown && c.corner !== 'off',
    dim: c.dim,
    size: c.size,
    centerSize: c.centerSize,
    opacity: c.opacity,
    list: Array.from(names, ([key, name]) => ({ key, name })),
  };
  if (keys.has(c.left))
    Object.assign(result, {
      placement: 'explorer',
      left: keys.get(c.left),
      leftShown: c.leftShown,
      leftSize: c.leftSize,
      leftOpacity: c.leftOpacity,
      leftDim: c.leftDim,
    });
  return result;
}

// Capture the selected inputs together, before any image reads can yield to
// another settings update or catalog scan.
function exportState({ lib, art, choices, palette }, { parts: selection, scope }) {
  const selected = parts(selection);
  const state = { settings: choices(), scope };
  if (selected.includes('palette')) state.palette = palette.summary();
  if (selected.includes('folders')) state.folders = art.state();
  if (selected.includes('stickers')) {
    ok(['active', 'mine', 'all'].includes(scope));
    state.sources = exportSources([...lib.items.values()], state.settings, scope);
  }
  return state;
}

async function collect(env, options, state = exportState(env, options)) {
  const { settings: c, palette, folders, sources } = state;
  const title = typeof options.title === 'string' ? options.title.trim() : '';
  ok(titleOK(title), msg('invalidTitle'));
  const meta = { version: 1, title, source: env.source },
    data = new Map();
  let total = 0;
  function add(bytes) {
    const key = token(bytes);
    if (!data.has(key)) {
      total += bytes.length;
      ok(total < MAX && data.size < MAX_IMAGES, TOO_LARGE);
      data.set(key, bytes);
    }
    return key;
  }
  if (palette) {
    const { light, dark } = palette;
    meta.palette = { light, dark, mode: c.theme };
  }
  if (folders) meta.folders = await collectFolders(env.art, folders, c.icons, add);
  if (sources) meta.stickers = await collectStickers(sources, c, add);
  const buffers = encode(meta, data);
  return { buffers, meta, bytes: buffers.reduce((n, b) => n + b.length, 0) };
}

async function write(file, buffers) {
  ok(path.extname(file).toLowerCase() === '.skytheme', msg('extension'));
  const tmp = path.join(path.dirname(file), '.sky-' + randomBytes(10).toString('hex') + '.tmp');
  const handle = await fs.open(tmp, 'wx', 0o600);
  try {
    try {
      for (const b of buffers) await handle.writeFile(b);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.unlink(tmp).catch(() => {});
    throw e;
  }
}

async function load(file) {
  ok(path.extname(file).toLowerCase() === '.skytheme', msg('openTheme'));
  return decode(await regular(file, MAX));
}

module.exports = {
  load,
  write,
  collect,
  exportState,
  parts,
  token,
  leaf,
  ok,
  checked,
  encode,
  decode,
  regular,
};
