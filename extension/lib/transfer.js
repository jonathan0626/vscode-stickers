'use strict';
const { msg } = require('./i18n');

const fs = require('node:fs/promises');
const path = require('node:path');
const { homedir } = require('node:os');
const { randomBytes } = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');
const { load, write, collect, parts, token, leaf, ok, regular } = require('./theme-pack');
const { allTokens } = require('./folder-art');

const filters = { 'Sky Theme': ['skytheme'] };
const expired = msg('expired');
const conflict = msg('conflict');
const rollbackFailed = msg('rollback');

// Send only display data and images for the previewed positions, never a local path.
function overview({ meta, data, bytes, images }) {
  const { title, source, palette, folders: f, stickers: s } = meta;
  const files = s?.list || [];
  const urls = new Map();
  function show(key) {
    if (!key) return null;
    if (!urls.has(key)) {
      const type = key.endsWith('.jpg') ? 'jpeg' : key.split('.').pop();
      urls.set(key, 'data:image/' + type + ';base64,' + data.get(key).toString('base64'));
    }
    return { name: files.find((v) => v.key === key)?.name || '', src: urls.get(key) };
  }
  const rows = f?.active === 'custom' && !f.paused ? f.rows : [];
  const base = rows.find((r) => !r.name),
    named = rows.filter((r) => r.name);
  const preview = ['src', 'assets', 'docs'].map((name, i) => {
    const r = named[i] || base || f?.back?.names.find((t) => t.name === name) || f?.back;
    return { name: r?.name || name, src: r ? show(i === 0 ? r.open : r.closed)?.src : null };
  });
  return {
    title,
    source,
    bytes,
    palette,
    folders: f ? { active: f.active, base: f.base, rows: f.rows.map((r) => r.name), preview } : null,
    stickers: s
      ? {
          size: s.size,
          centerSize: s.centerSize,
          opacity: s.opacity,
          dim: s.dim,
          shown: s.shown,
          names: files.map((v) => v.name),
          motion: files.filter((v) => images.get(v.key).motion).length,
          placement: s.placement,
          left: show(s.left),
          leftShown: s.leftShown,
          leftSize: s.leftSize,
          leftOpacity: s.leftOpacity,
          leftDim: s.leftDim,
          corner: show(s.corner),
          center: show(s.center),
        }
      : null,
  };
}

async function checkDirectory(dir) {
  const st = await fs.lstat(dir);
  ok(st.isDirectory() && !st.isSymbolicLink(), msg('localFolder'));
}

// Never replace a previous file. A collision is reusable only for identical bytes.
async function put(dir, name, bytes, key, created) {
  const file = path.join(dir, name);
  let handle;
  try {
    handle = await fs.open(file, 'wx', 0o600);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const st = await fs.lstat(file);
    return (
      st.isFile() &&
      !st.isSymbolicLink() &&
      st.size === bytes.length &&
      token(await regular(file)) === key
    );
  }
  try {
    const { dev, ino } = await handle.stat();
    const entry = { file, key, dev, ino, complete: false };
    created.push(entry);
    await handle.writeFile(bytes);
    entry.complete = true;
  } finally {
    await handle.close();
  }
  return true;
}

async function removeCreated(created) {
  let failed = false;
  for (const { file, key, dev, ino, complete } of created) {
    try {
      const st = await fs.lstat(file);
      if (!st.isFile() || st.isSymbolicLink() || st.dev !== dev || st.ino !== ino) continue;
      if (complete && token(await regular(file)) !== key) continue;
      await fs.unlink(file);
    } catch (error) {
      if (error.code !== 'ENOENT') failed = true;
    }
  }
  ok(!failed, msg('cleanupFailed'));
}

async function addStickers(lib, s, data, created, check) {
  const available = new Map();
  if (!s.list.length) return available;
  await lib.scan();
  await checkDirectory(lib.dir);
  const byRev = new Map();
  for (const item of lib.items.values()) if (!byRev.has(item.rev)) byRev.set(item.rev, item);
  for (const { key, name } of s.list) {
    check();
    const match = byRev.get(key.slice(0, 20));
    if (match && token(await regular(match.path)) === key) {
      available.set(key, match.id);
      continue;
    }
    const base = leaf(name),
      suffix = path.extname(key);
    for (let i = 1; i <= 999; i++) {
      const filename = base + (i === 1 ? '' : ' (' + i + ')') + suffix;
      if (await put(lib.dir, filename, data.get(key), key, created)) {
        available.set(key, 'user/' + filename);
        break;
      }
    }
    ok(available.has(key), msg('nameConflict'));
  }
  if (created.length) await lib.scan();
  for (const [key, id] of available)
    ok(lib.items.get(id)?.rev === key.slice(0, 20), msg('addedMissing'));
  return available;
}

// Record only keys the import actually changed. A v1 pack without an Explorer
// slot must not capture edits the user makes later to their Explorer sticker.
function createJournal({ api, ctx, art, choices }, check) {
  const changes = [];
  const config = (section, key) => ({
    read: () => api.workspace.getConfiguration(section).inspect(key)?.globalValue,
    write: (value) =>
      api.workspace.getConfiguration(section).update(key, value, api.ConfigurationTarget.Global),
  });
  const state = (key) => ({
    read: () => ctx.globalState.get(key),
    write: (value) => ctx.globalState.update(key, value),
  });
  const icons = { read: art.state, write: art.replace };

  // VS Code settings and Memento values are JSON. Copy before allowing writes.
  const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  async function track(settings, apply) {
    check();
    const before = settings.map((s) => copy(s.read()));
    try {
      await apply();
    } finally {
      for (const [i, s] of settings.entries()) {
        const after = copy(s.read());
        if (!equal(before[i], after)) changes.push({ setting: s, before: before[i], after });
      }
    }
  }

  // Restore in reverse order. Recheck at each write so a concurrent edit is
  // preserved. A failed user-initiated undo is itself reversible.
  async function restore({ undo = false } = {}) {
    const unchanged = (change) => equal(copy(change.setting.read()), change.after);
    if (undo) ok(changes.every(unchanged), conflict);
    const applied = [];
    const signal = async () => {
      if (applied.some((c) => c.setting === icons) && choices().icons === 'custom') await art.signal();
    };
    let failure;
    for (const change of changes.slice().reverse()) {
      try {
        ok(unchanged(change), conflict);
        try {
          await change.setting.write(change.before);
          applied.push(change);
        } catch (error) {
          // Some stores persist the new value before reporting a write failure.
          if (equal(copy(change.setting.read()), change.before)) applied.push(change);
          throw error;
        }
      } catch (error) {
        failure = error;
        if (undo) break;
      }
    }
    if (!failure) {
      try {
        await signal();
      } catch (error) {
        failure = error;
      }
    }
    if (!failure) return;
    if (!undo) throw Error(rollbackFailed);
    let incomplete = false;
    for (const { setting, before, after } of applied.reverse()) {
      try {
        ok(equal(copy(setting.read()), before), conflict);
        await setting.write(after);
      } catch {
        incomplete = true;
      }
    }
    try {
      await signal();
    } catch {
      incomplete = true;
    }
    ok(!incomplete, rollbackFailed);
    throw failure;
  }

  return {
    track,
    config,
    restore,
    folderSettings: [icons, config('workbench', 'iconTheme'), state('previous.iconTheme')],
    paletteSettings: [
      config('workbench', 'colorTheme'),
      config('workbench', 'colorCustomizations'),
      config('editor', 'tokenColorCustomizations'),
      config('editor', 'semanticTokenColorCustomizations'),
      state('previous.colorTheme'),
      state('palette.1.light'),
      state('palette.1.dark'),
    ],
  };
}

async function applyPictures({ lib, set, source, ns }, s, ids, journal) {
  const update = (key, value) => journal.track([journal.config(ns, key)], () => set(key, value));
  async function choose(name, ref) {
    if (!ref) {
      if (name === 'emptyEditor') await update('emptyEditorSticker', 'off');
      return;
    }
    const item = lib.items.get(ids.get(ref));
    ok(item, msg('missingImage'));
    if (source === 'fan' && item.user) {
      await update(name + 'File', item.file);
      await update(name + 'Sticker', 'custom');
    } else await update(name + 'Sticker', item.id);
  }
  await choose('corner', s.corner);
  await choose('emptyEditor', s.center);
  if (s.left) {
    await choose('left', s.left);
    await update('leftSize', s.leftSize);
    await update('leftOpacity', s.leftOpacity);
    await update('leftDimOnHover', s.leftDim);
    await update('showLeft', s.leftShown);
  }
  await update('cornerSize', s.size);
  await update('cornerOpacity', s.opacity);
  await update('emptyEditorSize', s.centerSize);
  await update('dimOnHover', s.dim);
  await update('showCorner', s.shown);
}

async function applyFolders({ art, iconTheme, choices }, f, data, created, journal) {
  const mode = f.active;
  const foreign = f.back && !equal((await art.stock(f.base)).back, f.back);
  const pack = { base: f.base, rows: f.rows };
  if (foreign) {
    pack.back = f.back;
    if (f.paused || ['all', 'folders'].includes(mode)) pack.paused = true;
  }
  await fs.mkdir(art.directory, { recursive: true });
  await checkDirectory(art.directory);
  for (const key of allTokens(pack)) {
    ok(await put(art.directory, key, data.get(key), key, created), msg('iconMismatch'));
  }
  await journal.track(journal.folderSettings, async () => {
    await art.replace(pack);
    if (mode === 'other') {
      // Unrecognized source themes cannot be applied here. Preserve the local choice.
      if (choices().icons === 'custom') await art.signal();
      return;
    }
    const next = mode === 'custom' && (!f.rows.length || f.paused) ? f.base : mode;
    await iconTheme(foreign ? 'custom' : next);
  });
}

async function applyPalette({ api, theme, palette }, p, journal) {
  await journal.track(journal.paletteSettings, async () => {
    await palette.save('light', p.light, false, true);
    await palette.save('dark', p.dark, false, true);
    const fallback = api.window.activeColorTheme.kind === api.ColorThemeKind.Dark ? 'dark' : 'light';
    await theme(p.mode === 'other' ? fallback : p.mode);
  });
}

async function commit(env, { meta, data }, selection, check) {
  const journal = createJournal(env, check);
  const created = [];
  try {
    if (selection.includes('stickers')) {
      const ids = await addStickers(env.lib, meta.stickers, data, created, check);
      check();
      await applyPictures(env, meta.stickers, ids, journal);
    }
    if (selection.includes('folders')) {
      check();
      await applyFolders(env, meta.folders, data, created, journal);
    }
    if (selection.includes('palette')) {
      check();
      await applyPalette(env, meta.palette, journal);
    }
    check();
    return { selection, restore: journal.restore };
  } catch (error) {
    // If restoration itself fails, keep the assets. Remaining settings may reference them.
    await journal.restore();
    if (created.length) {
      try {
        await removeCreated(created);
      } finally {
        if (selection.includes('stickers')) await env.lib.scan();
      }
    }
    throw error;
  }
}

async function save(env, message, check) {
  const { api, lib } = env;
  if (parts(message.parts).includes('stickers')) {
    // Do not implicitly refresh and export new images that the user never saw.
    // collectStickers also checks the actual bytes against each revision.
    const { left, center, corner } = env.choices();
    const positions = [left, center, corner];
    const images = [...lib.items.values()]
      .filter(
        (item) =>
          positions.includes(item.id) ||
          message.scope === 'all' ||
          (message.scope === 'mine' && item.user)
      )
      .map(({ id, rev }) => [id, rev]);
    ok(equal(message.snapshot, { positions, images }), msg('checkExport'));
  }
  const bundle = await collect(env, message);
  check();
  const file = await api.window.showSaveDialog({
    title: msg('exportTheme'),
    saveLabel: msg('saveTheme'),
    filters,
    defaultUri: api.Uri.file(path.join(homedir(), 'Documents', leaf(bundle.meta.title) + '.skytheme')),
  });
  if (!file) return { note: msg('exportCanceled') };
  check();
  ok(file.scheme === 'file', msg('localDestination'));
  await write(file.fsPath, bundle.buffers);
  const size =
    bundle.bytes < 1048576
      ? Math.ceil(bundle.bytes / 1024) + ' KiB'
      : (bundle.bytes / 1048576).toFixed(2) + ' MiB';
  return { note: msg('exported', path.basename(file.fsPath), size), saved: true };
}

function createTransfer(env) {
  let pending,
    undo,
    busy = false,
    session = 0;

  // A panel may close while a native file picker is still open. Invalidate its
  // pending preview, but retain the last successful undo until extension reload.
  function dispose() {
    session++;
    pending = undefined;
  }

  async function read(check) {
    pending = undefined;
    const files = await env.api.window.showOpenDialog({
      title: msg('importTheme'),
      openLabel: msg('previewTheme'),
      filters,
      canSelectFiles: true,
      canSelectMany: false,
      canSelectFolders: false,
    });
    if (!files?.length) return { discard: true, note: msg('canceled') };
    check();
    ok(files.length === 1 && files[0]?.scheme === 'file', msg('singleFile'));
    const bundle = await load(files[0].fsPath);
    check();
    const nonce = randomBytes(12).toString('hex');
    const incoming = overview(bundle);
    pending = { meta: bundle.meta, data: bundle.data, nonce };
    return { incoming, nonce, note: msg('reviewing') };
  }

  async function run(message) {
    ok(message && typeof message.op === 'string', msg('unknown'));
    if (message.op === 'close') {
      dispose();
      return { dismiss: true };
    }
    ok(!busy, msg('busy'));
    busy = true;
    const current = session;
    const check = () => ok(current === session, expired);
    try {
      switch (message.op) {
        case 'read':
          return await read(check);
        case 'save':
          return await save(env, message, check);
        case 'apply': {
          ok(pending && pending.nonce === message.nonce, expired);
          const selection = parts(message.parts);
          ok(
            selection.every((key) => pending.meta[key]),
            msg('chooseIncluded')
          );
          const { title } = pending.meta;
          undo = await commit(env, pending, selection, check);
          pending = undefined;
          return { note: msg('appliedTheme', title), applied: selection };
        }
        case 'undo': {
          ok(undo, msg('nothingToUndo'));
          await undo.restore({ undo: true });
          const applied = undo.selection;
          undo = undefined;
          pending = undefined;
          return { note: msg('undone'), applied };
        }
        default:
          throw Error(msg('unknown'));
      }
    } finally {
      busy = false;
    }
  }
  return { run, canUndo: () => !!undo, dispose };
}

module.exports = { createTransfer };
