'use strict';
const { msg } = require('./i18n');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const { inspect } = require('./library');
const id = 'sky-stickers-custom';
const templates = { all: require('../themes/all.json'), folders: require('../themes/folders.json') };
const keyName = 'skyStickers.folderArt.v1';
const validName = (n) =>
  typeof n === 'string' &&
  n.length <= 100 &&
  n.trim() === n &&
  n.length > 0 &&
  !/[\\/:*?"<>|\x00-\x1f]/.test(n) &&
  n !== '.' &&
  n !== '..';
const normal = (n) => n.trim().toLowerCase();
const digest = (b) => createHash('sha256').update(b).digest('hex');
const tokenOK = (t) => typeof t === 'string' && /^[a-f0-9]{64}\.(png|jpg)$/.test(t);
function safe(r) {
  if (!r || !['all', 'folders'].includes(r.base) || !Array.isArray(r.rows) || r.rows.length > 100)
    throw Error(msg('tooManyRules'));
  const seen = new Set();
  return {
    base: r.base,
    ...(r.back ? { back: checkBack(r.back) } : {}),
    ...(r.paused ? { paused: true } : {}),
    rows: r.rows.map(({ name, closed, open }) => {
      if (name !== '' && !validName(name)) throw Error(msg('singleName'));
      const key = normal(name);
      if (seen.has(key)) throw Error(msg('duplicateRule'));
      seen.add(key);
      if (!tokenOK(closed) || !tokenOK(open)) throw Error(msg('missingIcon'));
      return { name, closed, open };
    }),
  };
}
function checkBack(b) {
  const seen = new Set();
  if (
    !b ||
    !Array.isArray(b.names) ||
    b.names.length > 300 ||
    ![b.root, b.expanded, b.closed, b.open].every(tokenOK)
  )
    throw Error(msg('invalidBase'));
  const names = b.names.map(({ name, closed, open }) => {
    if (!validName(name) || seen.has(normal(name)) || ![closed, open].every(tokenOK))
      throw Error(msg('invalidBaseEntry'));
    seen.add(normal(name));
    return { name, closed, open };
  });
  return { closed: b.closed, open: b.open, root: b.root, expanded: b.expanded, names };
}
function allTokens(f) {
  const set = new Set();
  for (const r of [...f.rows, ...(f.back ? [f.back, ...f.back.names] : [])]) {
    set.add(r.closed);
    set.add(r.open);
  }
  if (f.back) {
    set.add(f.back.root);
    set.add(f.back.expanded);
  }
  return set;
}
async function stock(themeDir, base) {
  const template = templates[base],
    list = new Map(),
    data = new Map();
  // Only use the templates shipped in this extension, never paths from a package.
  for (const key of new Set([
    template.folder,
    template.folderExpanded,
    template.rootFolder,
    template.rootFolderExpanded,
    ...Object.values(template.folderNames || {}),
    ...Object.values(template.folderNamesExpanded || {}),
  ])) {
    const picture = path.resolve(themeDir, template.iconDefinitions[key].iconPath);
    const bytes = await fs.readFile(picture),
      token = digest(bytes) + '.png';
    list.set(key, token);
    data.set(token, bytes);
  }
  const back = checkBack({
    closed: list.get(template.folder),
    open: list.get(template.folderExpanded),
    root: list.get(template.rootFolder),
    expanded: list.get(template.rootFolderExpanded),
    names: Object.keys(template.folderNames || {}).map((name) => ({
      name,
      closed: list.get(template.folderNames[name]),
      open: list.get(template.folderNamesExpanded[name]),
    })),
  });
  return { back, data };
}

function generate(r, resolve) {
  const t = JSON.parse(JSON.stringify(templates[r.base]));
  const def = (token) => {
    const name = 'user_' + token.split('.')[0];
    t.iconDefinitions[name] = { iconPath: resolve(token) };
    return name;
  };
  if (r.back) {
    const b = r.back;
    t.folder = def(b.closed);
    t.folderExpanded = def(b.open);
    t.rootFolder = def(b.root);
    t.rootFolderExpanded = def(b.expanded);
    t.folderNames = Object.create(null);
    t.folderNamesExpanded = Object.create(null);
    for (const x of b.names) {
      t.folderNames[normal(x.name)] = def(x.closed);
      t.folderNamesExpanded[normal(x.name)] = def(x.open);
    }
  }
  if (r.paused) return t;
  const all = r.rows.find((row) => !row.name);
  if (all) {
    t.folder = t.rootFolder = def(all.closed);
    t.folderExpanded = t.rootFolderExpanded = def(all.open);
    t.folderNames = {};
    t.folderNamesExpanded = {};
  }
  t.rootFolderNames = {};
  t.rootFolderNamesExpanded = {};
  for (const map of ['folderNames', 'folderNamesExpanded', 'rootFolderNames', 'rootFolderNamesExpanded'])
    t[map] = Object.assign(Object.create(null), t[map]);
  for (const row of r.rows)
    if (row.name) {
      const k = normal(row.name);
      t.folderNames[k] = t.rootFolderNames[k] = def(row.closed);
      t.folderNamesExpanded[k] = t.rootFolderNamesExpanded[k] = def(row.open);
    }
  return t;
}
function createFolders(ctx, lib) {
  const directory = path.join(ctx.globalStorageUri.fsPath, 'folder-icons');
  const themeDir = path.join(ctx.extensionPath, 'themes');
  const file = path.join(themeDir, 'custom-icon-theme.json');
  const state = () => safe(ctx.globalState.get(keyName) || { base: 'folders', rows: [] });
  function viewState(view) {
    const r = state();
    const uri = (t) => view.asWebviewUri(require('vscode').Uri.file(path.join(directory, t))).toString();
    const preview = r.back
      ? ['src', 'assets', 'docs'].map((name, i) => {
          const item = r.back.names.find((x) => normal(x.name) === name) || r.back;
          return uri(i === 0 ? item.open : item.closed);
        })
      : null;
    return {
      ...r,
      preview,
      rows: r.rows.map((x) => ({ ...x, closedSrc: uri(x.closed), openSrc: uri(x.open) })),
    };
  }
  async function readPicture(item) {
    const stat = await fs.lstat(item.path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8388608) throw Error(msg('imageRead'));
    const b = await fs.readFile(item.path);
    const meta = inspect(b, item.file);
    if (meta.motion || !/\.(png|jpe?g)$/i.test(item.file)) throw Error(msg('stillImage'));
    const token = digest(b) + (/\.png$/i.test(item.file) ? '.png' : '.jpg');
    await fs.mkdir(directory, { recursive: true });
    try {
      await fs.writeFile(path.join(directory, token), b, { flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    return token;
  }
  async function writeTheme(value) {
    const urls = new Map();
    for (const t of allTokens(value)) {
      if (!tokenOK(t)) throw Error(msg('invalidIconName'));
      const source = path.join(directory, t);
      const st = await fs.lstat(source);
      if (!st.isFile() || st.isSymbolicLink() || st.size > 8388608) throw Error(msg('missingLocalIcon'));
      const bytes = await fs.readFile(source);
      if (digest(bytes) !== t.split('.')[0]) throw Error(msg('changedIcon'));
      const cache = path.join(themeDir, 'custom-cache');
      await fs.mkdir(cache, { recursive: true });
      try {
        await fs.writeFile(path.join(cache, t), bytes, { flag: 'wx' });
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      urls.set(t, './custom-cache/' + t);
    }
    const json = JSON.stringify(
      generate(value, (t) => urls.get(t)),
      null,
      2
    );
    let prior = '';
    try {
      prior = await fs.readFile(file, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (prior === json) return;
    const tmp = file + '.' + randomBytes(6).toString('hex') + '.tmp';
    await fs.writeFile(tmp, json, { flag: 'wx' });
    try {
      await fs.rename(tmp, file);
    } catch (err) {
      await fs.unlink(tmp).catch(() => {});
      throw err;
    }
  }
  async function update(m) {
    const r = state();
    if (m.op === 'clear') r.rows = [];
    else {
      if (typeof m.name !== 'string' || (m.name !== '' && !validName(m.name)))
        throw Error(msg('noPath'));
      const ix = r.rows.findIndex((x) => normal(x.name) === normal(m.name));
      if (m.op === 'remove') {
        if (ix < 0) throw Error(msg('missingRule'));
        r.rows.splice(ix, 1);
      } else if (m.op === 'set') {
        if (!['folders', 'all'].includes(m.base)) throw Error(msg('chooseBase'));
        r.base = m.base;
        const old = r.rows[ix];
        async function choose(source, key) {
          if (!source && old) return old[key];
          if (typeof source !== 'string' || !lib.items.has(source)) throw Error(msg('chooseStill'));
          return readPicture(lib.items.get(source));
        }
        const closed = await choose(m.closed, 'closed');
        const open = m.same ? closed : await choose(m.open, 'open');
        const row = { name: m.name, closed, open };
        if (ix >= 0) r.rows[ix] = row;
        else r.rows.push(row);
      } else throw Error(msg('unsupported'));
    }
    delete r.paused;
    return replace(r);
  }
  async function replace(r) {
    const next = safe(r);
    const prior = state();
    await writeTheme(next);
    try {
      await ctx.globalState.update(keyName, next);
    } catch (e) {
      await writeTheme(prior);
      throw e;
    }
    return next;
  }
  async function restore() {
    const info = state();
    if (info.rows.length || info.back) await writeTheme(info);
  }
  async function signal() {
    const now = new Date();
    await fs.utimes(file, now, now);
  }
  return {
    directory,
    restore,
    update,
    viewState,
    state,
    signal,
    replace,
    stock: (base) => stock(themeDir, base),
  };
}
module.exports = { createFolders, generate, validName, safe, id, allTokens };
