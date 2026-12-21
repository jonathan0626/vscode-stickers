'use strict';
const { msg, language } = require('./i18n');
const fs = require('node:fs/promises'),
  path = require('node:path');
const { createHash } = require('node:crypto');
const { inspect, requireFolderIcon, exts, MAX } = require('./image-info');
function createLibrary(root, store) {
  const dir = path.join(store, 'stickers'),
    media = path.join(root, 'media');
  const examples = require('./samples.json');
  const collator = new Intl.Collator(language(), { numeric: true });
  let items = new Map(),
    bad = [];
  const cache = new Map();
  const init = () => fs.mkdir(dir, { recursive: true });
  const reserved = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(\.|$)/i;
  const filename = (s) =>
    typeof s === 'string' &&
    s &&
    !reserved.test(s) &&
    !/[\u202a-\u202e\u2066-\u2069]/i.test(s) &&
    s === path.basename(s) &&
    !/[\\/:*?"<>|\x00-\x1f]/.test(s) &&
    exts.includes(path.extname(s).slice(1).toLowerCase());
  async function read(f, sample) {
    const st = await fs.lstat(f);
    if (!st.isFile() || st.isSymbolicLink()) throw Error(msg('regularOnly'));
    if (st.size > MAX) throw Error(msg('tooLarge'));
    const stamp = [st.mtimeMs, st.ctimeMs, st.size].join('-'),
      old = cache.get(f);
    if (old?.stamp === stamp) return old;
    // Only packaged files use the build-verified index. Imports are always inspected.
    if (!old && sample && sample.bytes === st.size) {
      const meta = { stamp, ...sample };
      cache.set(f, meta);
      return meta;
    }
    const bytes = await fs.readFile(f);
    const meta = {
      stamp,
      ...inspect(bytes, path.basename(f)),
      rev: createHash('sha256').update(bytes).digest('hex').slice(0, 20),
    };
    cache.set(f, meta);
    return meta;
  }
  async function scan(selected) {
    await init();
    const entries = new Map(),
      skips = [];
    async function load(file, user) {
      const f = path.join(user ? dir : media, file);
      try {
        // Read bundled metadata directly during activation. Full scans still
        // recheck files on disk and imports are inspected on every change.
        const { rev, w, h, motion, count } =
          selected && !user ? examples[file] : await read(f, user ? null : examples[file]);
        const id = (user ? 'user/' : 'sample/') + file;
        const key = (user ? '1.' : '0.') + Buffer.from(file).toString('base64url') + '.' + rev;
        return {
          id,
          file,
          path: f,
          name: user ? path.parse(file).name : msg(path.parse(file).name),
          user,
          w,
          h,
          motion,
          count,
          key,
          rev,
        };
      } catch (e) {
        return { error: msg('fileError', file, e.code ? msg('unreadable') : e.message) };
      }
    }
    // The overlay needs at most three user files. A full scan is reserved for
    // the gallery, manual refresh, and theme operations.
    let files;
    if (selected) {
      files = [
        ...new Set(
          selected
            .filter((id) => typeof id === 'string' && id.startsWith('user/'))
            .map((id) => id.slice(5))
            .filter(filename)
        ),
      ];
    } else {
      const contents = await fs.readdir(dir, { withFileTypes: true });
      files = contents.filter((d) => d.isFile() && filename(d.name)).map((d) => d.name);
    }
    const samples = Object.keys(examples);
    const names = samples.concat(files.sort(collator.compare));
    // Keep ordering stable and bound concurrent reads to four 8 MiB files.
    for (let i = 0; i < names.length; i += 4) {
      const batch = await Promise.all(
        names.slice(i, i + 4).map((file, j) => load(file, i + j >= samples.length))
      );
      for (const item of batch) {
        if (item.error) skips.push(item.error);
        else entries.set(item.id, item);
      }
    }
    items = entries;
    bad = skips;
    if (!selected) {
      const used = new Set(Array.from(items.values(), (i) => i.path));
      for (const f of cache.keys()) if (!used.has(f)) cache.delete(f);
    }
    return items;
  }
  async function copy(sources, { folderIcon = false } = {}) {
    await init();
    const added = [],
      skips = [];
    for (const src of sources) {
      let name = path.basename(src);
      try {
        if (!filename(name)) throw Error(msg('invalidName'));
        if (path.dirname(src).toLowerCase() === dir.toLowerCase()) {
          const meta = await read(src);
          if (folderIcon) requireFolderIcon(name, meta);
          added.push('user/' + name);
          continue;
        }
        const stat = await fs.lstat(src);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX) throw Error(msg('regularImage'));
        // Write exactly what was inspected. The source can change while a
        // collision is being resolved, particularly on a shared drive.
        const bytes = await fs.readFile(src);
        const meta = inspect(bytes, name);
        if (folderIcon) requireFolderIcon(name, meta);
        const { name: stem, ext } = path.parse(name);
        for (let n = 1; ; n++) {
          const dest = path.join(dir, name);
          try {
            const handle = await fs.open(dest, 'wx');
            try {
              await handle.writeFile(bytes);
            } catch (err) {
              await handle.close().catch(() => {});
              await fs.unlink(dest).catch(() => {});
              throw err;
            }
            await handle.close();
            break;
          } catch (e) {
            if (e.code !== 'EEXIST' || n >= 999) throw e;
            name = stem + ' (' + (n + 1) + ')' + ext;
          }
        }
        added.push('user/' + name);
      } catch (e) {
        skips.push(msg('fileError', name, e.code ? msg('copyFailed') : e.message));
      }
    }
    return { added, skips };
  }
  return {
    dir,
    init,
    scan,
    copy,
    get items() {
      return items;
    },
    get bad() {
      return bad;
    },
  };
}
module.exports = { createLibrary, inspect, exts };
