function createShare({ $, send, entries, settings, model, icon, info, live }) {
  const q = (id) => $(id),
    buttons = [...q('packMode').children],
    checks = [...q('packOptions').querySelectorAll('[data-part-key]')];
  let action = 'save',
    waiting = false,
    incoming = null,
    nonce = null,
    previewMode,
    undo = !!model.canUndo;
  let selected = { save: { palette: true, folders: true, stickers: true }, read: {} };
  let snapshot;
  const local = () => {
    const { source, folderData } = live(),
      s = settings(),
      scope = q('packScope').value;
    const sources = entries().filter(
      (t) =>
        t.id === s.corner ||
        t.id === s.center ||
        t.id === s.left ||
        scope === 'all' ||
        (scope === 'mine' && t.user)
    );
    const rows = s.icons === 'custom' && !folderData.paused ? folderData.rows : [],
      base = rows.find((r) => !r.name);
    snapshot = {
      positions: [s.left, s.center, s.corner],
      images: sources.map(({ id, rev }) => [id, rev]),
    };
    // Match collectStickers' naming order without dropping any source from the revision check.
    const corner = sources.find((t) => t.id === s.corner),
      center = sources.find((t) => t.id === s.center),
      left = sources.find((t) => t.id === s.left);
    const files = new Map();
    for (const item of [corner, center, left, ...sources]) {
      if (item && !files.has(item.rev)) files.set(item.rev, item);
    }
    const list = [...files.values()];
    const preview = ['src', 'assets', 'docs'].map((name, i) => {
      const r = rows.filter((x) => x.name)[i] || base;
      const id = 'sample/whale.png';
      const imported = s.icons === 'custom' && folderData.preview?.[i];
      return {
        name: r?.name || name,
        src: r
          ? i === 0
            ? r.openSrc
            : r.closedSrc
          : s.icons === 'other'
            ? null
            : imported || entries().find((t) => t.id === id)?.src,
      };
    });
    return {
      title: q('packName').value.trim() || msg('untitled'),
      palette: { ...source, mode: s.theme },
      folders: { active: s.icons, rows: folderData.rows.map((r) => r.name), preview },
      stickers: {
        ...s,
        left,
        corner,
        center,
        names: list.map((t) => t.name),
        motion: list.filter((t) => t.motion).length,
      },
    };
  };
  const note = (s, error = false) => info('shareNote', s, error);
  const chosen = () => selected[action];
  function draw() {
    const save = action === 'save',
      peek = !save && !incoming,
      d = save || peek ? local() : incoming;
    const on = (k) => !!d[k] && (peek || !!chosen()[k]);
    const mode =
      previewMode ||
      ((on('palette') ? d.palette.mode : settings().theme) === 'light' ? 'light' : 'dark');
    const palette = on('palette') ? d.palette : live().source,
      swatch = palette[mode];
    const f = d.folders,
      s = d.stickers,
      amount = s?.names.length || 0;
    const card = q('themeCover');
    for (const name of ['editor', 'text', 'sidebar', 'title', 'activity', 'status', 'accent'])
      card.style.setProperty('--' + name, swatch[name]);
    const fromOther = d.palette?.mode === 'other';
    q('coverMode').textContent = msg('previewMode', msg(mode));
    const both = !!(on('stickers') && s.leftShown && s.left);
    const docked = both;
    card.classList.toggle('docked', docked);
    const side = q('sidebarPic');
    if (docked) {
      if (side.getAttribute('src') !== s.left.src) side.src = s.left.src;
      side.alt = s.left.name;
      side.title = s.left.name;
      side.style.opacity = s.leftOpacity / 100;
      side.style.width = Math.min(94, Math.max(38, s.leftSize / 2)) + '%';
    } else side.removeAttribute('src');
    for (const [position, el] of [
      ['center', 'coverCenter'],
      ['left', 'coverLeft'],
      ['corner', 'coverCorner'],
    ]) {
      const item = on('stickers') && s?.[position],
        show =
          !!item &&
          !(position === 'left' && docked) &&
          (position === 'center' || (position === 'left' ? s.leftShown : s.shown));
      const im = q(el);
      im.hidden = !show;
      if (show) {
        if (im.getAttribute('src') !== item.src) im.src = item.src;
        im.alt = item.name;
        im.title = item.name;
        im.style.opacity =
          position === 'corner' ? s.opacity / 100 : position === 'left' ? s.leftOpacity / 100 : 1;
        const px = position === 'left' ? s.leftSize : position === 'corner' ? s.size : s.centerSize;
        im.style.width =
          (position === 'center'
            ? Math.min(both ? 45 : 58, px / 4.35)
            : Math.min(both ? 32 : 44, Math.max(16, px / 5.6))) + '%';
      } else im.removeAttribute('src');
    }
    q('coverEmblem').toggleAttribute(
      'hidden',
      !!(on('stickers') && (s?.center || (s?.shown && s?.corner)))
    );
    const example = q('sampleFolders');
    example.replaceChildren();
    for (const [i, n] of (on('folders') && f.preview?.length
      ? f.preview
      : [{ name: 'src' }, { name: 'assets' }, { name: 'docs' }]
    ).entries()) {
      const row = document.createElement('span'),
        word = document.createElement('span');
      row.append(i === 0 ? '⌄' : '›');
      if (n.src) {
        const img = new Image();
        img.alt = '';
        img.src = n.src;
        row.append(img);
      }
      word.textContent = n.name;
      row.title = n.name;
      row.append(word);
      example.append(row);
    }
    q('packTitle').textContent = peek ? msg('current') : d.title;
    q('packInfo').textContent = save
      ? msg('exportPreview')
      : peek
        ? msg('noFile')
        : (d.source === model.variant ? msg('sameEdition') : msg('otherEdition')) +
          ' · ' +
          (d.bytes < 1048576
            ? Math.ceil(d.bytes / 1024) + ' KiB'
            : (d.bytes / 1048576).toFixed(2) + ' MiB');
    const sw = q('swatches');
    sw.replaceChildren();
    sw.hidden = !on('palette');
    for (const k of ['light', 'dark']) {
      const b = document.createElement('button');
      b.textContent = k === 'light' ? msg('light') : msg('dark');
      b.setAttribute('aria-pressed', String(k === mode));
      b.title = msg('preview', b.textContent);
      const bar = document.createElement('span');
      for (const key of [
        'editor',
        'sidebar',
        'title',
        'activity',
        'status',
        'accent',
        'keyword',
        'string',
        'func',
        'number',
        'type',
        'text',
      ]) {
        const color = palette[k][key],
          el = document.createElement('i');
        el.style.background = color;
        el.title = color;
        bar.append(el);
      }
      b.append(bar);
      b.onclick = () => {
        previewMode = k;
        draw();
      };
      sw.append(b);
    }
    const stats = q('coverStats');
    stats.replaceChildren();
    for (const [label, value] of [
      [msg('rules'), on('folders') ? f.rows.length : 0],
      [msg('stillCount'), on('stickers') ? amount - s.motion : 0],
      [msg('animatedCount'), on('stickers') ? s.motion : 0],
    ]) {
      const row = document.createElement('div'),
        number = document.createElement('b'),
        title = document.createElement('small');
      number.textContent = value;
      title.textContent = label;
      row.append(number, title);
      stats.append(row);
    }
    const list = q('fileList');
    list.replaceChildren();
    function print(title, arr) {
      if (!arr?.length) return;
      const b = document.createElement('b');
      b.textContent = title;
      list.append(b, document.createTextNode(arr.join(msg('separator'))));
    }
    if (on('folders'))
      print(
        msg('folderRules'),
        f.rows.map((t) => t || msg('allFolders'))
      );
    if (on('stickers')) print(msg('stickers'), s.names);
    q('seeFiles').hidden = !list.childElementCount;
    for (const b of buttons) {
      b.setAttribute('aria-pressed', String(b.dataset.transfer === action));
      b.disabled = waiting;
    }
    q('packOptions').hidden = peek;
    q('exportForm').hidden = !save;
    q('inputPicker').hidden = save;
    q('importTip').textContent = peek ? msg('chooseFile') : msg('verified');
    q('chooseParts').textContent = save ? msg('whatExport') : msg('whatApply');
    for (const c of checks) {
      const key = c.dataset.partKey;
      c.disabled = waiting || !d[key];
      c.checked = !!(chosen()[key] && d[key]);
    }
    q('scopeWrap').hidden = !save || !chosen().stickers;
    q('palHint').textContent = d.palette
      ? msg(
          'bothModes',
          fromOther ? msg('keepMode') : d.palette.mode === 'light' ? msg('useLight') : msg('useDark')
        )
      : msg('missingColors');
    q('dirHint').textContent = f
      ? msg(
          'includedRules',
          f.rows.length,
          f.active === 'other'
            ? msg('preserveIcons')
            : f.active === 'custom'
              ? msg('openClosed')
              : msg('builtInFolders')
        )
      : msg('missingIcons');
    q('stickHint').textContent = s
      ? msg(
          'includedStickers',
          amount,
          s.left ? (s.leftShown ? s.leftSize + ' px' : msg('hidden')) : msg('unchanged'),
          s.center ? s.centerSize + ' px' : msg('off'),
          s.shown ? s.size + ' px' : msg('hidden')
        )
      : msg('missingStickers');
    const title = q('packName').value.trim(),
      invalid = !title || /[\\/:*?"<>|\x00-\x1f\u202A-\u202E\u2066-\u2069]/.test(title);
    q('packName').setAttribute('aria-invalid', String(invalid));
    q('packName').disabled =
      q('packScope').disabled =
      q('openPack').disabled =
      q('undoPack').disabled =
        waiting;
    q('packPrivacy').textContent = save
      ? invalid
        ? msg('nameRequired')
        : (live().dirty ? msg('pendingChanges') : msg('savedOnly')) + msg('privacy')
      : peek
        ? msg('previewImport')
        : msg('overwrite');
    const submit = q('doPack');
    submit.hidden = peek;
    submit.disabled = waiting || !checks.some((c) => c.checked) || (save && invalid);
    submit.replaceChildren(
      icon(save ? 'outPack' : 'inPack'),
      document.createTextNode(
        waiting ? msg('working') : save ? msg('exportTheme') : msg('confirmImport')
      )
    );
    q('undoPack').hidden = !undo;
  }
  function run(op, extra = {}) {
    if (waiting) return;
    waiting = true;
    note('');
    draw();
    send('transfer', { op, ...extra });
  }
  function switchTo(next) {
    if (waiting) return;
    action = next;
    previewMode = null;
    note('');
    draw();
  }
  for (const b of buttons) b.onclick = () => switchTo(b.dataset.transfer);
  for (const c of checks)
    c.onchange = () => {
      chosen()[c.dataset.partKey] = c.checked;
      note('');
      draw();
    };
  q('packScope').onchange = () => {
    note('');
    draw();
  };
  q('packName').oninput = () => {
    note('');
    draw();
  };
  q('openPack').onclick = () => run('read');
  q('doPack').onclick = () =>
    run(action === 'save' ? 'save' : 'apply', {
      title: q('packName').value,
      scope: q('packScope').value,
      parts: chosen(),
      snapshot: action === 'save' && chosen().stickers ? snapshot : undefined,
      nonce,
    });
  q('undoPack').onclick = () => run('undo');
  function receive(m) {
    waiting = false;
    if (m.incoming) {
      incoming = m.incoming;
      nonce = m.nonce;
      previewMode = null;
      selected.read = {
        palette: !!incoming.palette,
        folders: !!incoming.folders,
        stickers: !!incoming.stickers,
      };
    }
    if (m.applied || m.discard) {
      incoming = null;
      nonce = null;
      previewMode = null;
      selected.read = {};
    }
    undo = m.canUndo;
    draw();
    note(m.note || '', !!m.error);
  }
  function suspend() {
    for (const id of ['sidebarPic', 'coverCenter', 'coverLeft', 'coverCorner'])
      q(id).removeAttribute('src');
  }
  return { draw, receive, switchTo, suspend };
}
