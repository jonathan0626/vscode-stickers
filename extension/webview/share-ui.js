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
    const list = entries().filter(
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
      images: list.map(({ id, rev }) => [id, rev]),
    };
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
      title: q('packName').value.trim() || '未命名主題',
      palette: { ...source, mode: s.theme },
      folders: { active: s.icons, rows: folderData.rows.map((r) => r.name), preview },
      stickers: {
        ...s,
        left: entries().find((t) => t.id === s.left),
        corner: entries().find((t) => t.id === s.corner),
        center: entries().find((t) => t.id === s.center),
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
    q('coverMode').textContent = (mode === 'light' ? '晴空' : '夜空') + ' 預覽';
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
    q('packTitle').textContent = peek ? '目前的主題' : d.title;
    q('packInfo').textContent = save
      ? '匯出預覽'
      : peek
        ? '尚未選檔'
        : (d.source === model.variant ? '同版本' : '跨版本') +
          ' · ' +
          (d.bytes < 1048576
            ? Math.ceil(d.bytes / 1024) + ' KiB'
            : (d.bytes / 1048576).toFixed(2) + ' MiB');
    const sw = q('swatches');
    sw.replaceChildren();
    sw.hidden = !on('palette');
    for (const k of ['light', 'dark']) {
      const b = document.createElement('button');
      b.textContent = k === 'light' ? '晴空' : '夜空';
      b.setAttribute('aria-pressed', String(k === mode));
      b.title = '預覽' + b.textContent;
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
      ['自訂規則', on('folders') ? f.rows.length : 0],
      ['靜態貼圖', on('stickers') ? amount - s.motion : 0],
      ['動態貼圖', on('stickers') ? s.motion : 0],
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
      list.append(b, document.createTextNode(arr.join('、')));
    }
    if (on('folders'))
      print(
        '資料夾規則',
        f.rows.map((t) => t || '所有資料夾')
      );
    if (on('stickers')) print('貼圖', s.names);
    q('seeFiles').hidden = !list.childElementCount;
    for (const b of buttons) {
      b.setAttribute('aria-pressed', String(b.dataset.transfer === action));
      b.disabled = waiting;
    }
    q('packOptions').hidden = peek;
    q('exportForm').hidden = !save;
    q('inputPicker').hidden = save;
    q('importTip').textContent = peek
      ? '選檔後可預覽內容，再勾選要匯入的項目。'
      : '已驗證主題檔。可改選檔案，或勾選下方想套用的內容。';
    q('chooseParts').textContent = save ? '選擇匯出內容' : '選擇要套用的內容';
    for (const c of checks) {
      const key = c.dataset.partKey;
      c.disabled = waiting || !d[key];
      c.checked = !!(chosen()[key] && d[key]);
    }
    q('scopeWrap').hidden = !save || !chosen().stickers;
    q('palHint').textContent = d.palette
      ? '晴空與夜空各 15 色 · ' +
        (fromOther ? '依接收端深淺模式' : d.palette.mode === 'light' ? '套用晴空' : '套用夜空')
      : '未包含配色';
    q('dirHint').textContent = f
      ? f.rows.length +
        ' 條規則 · ' +
        (f.active === 'other'
          ? '保留原圖示模式'
          : f.active === 'custom'
            ? '包含收合與展開圖示'
            : '包含內建資料夾組')
      : '未包含資料夾圖示';
    q('stickHint').textContent = s
      ? amount +
        ' 張 · ' +
        'Explorer ' +
        (s.left ? (s.leftShown ? s.leftSize + ' px' : '隱藏') : '保留原圖') +
        ' · 中央 ' +
        (s.center ? s.centerSize + ' px' : '關閉') +
        ' · 右 ' +
        (s.shown ? s.size + ' px' : '隱藏')
      : '未包含貼圖';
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
        ? '請輸入主題名稱，避開檔名特殊符號。'
        : (live().dirty ? '有尚未套用的配色。請先到調色盤按套用。' : '只匯出已儲存的設定。') +
          ' 請確認貼圖、圖片資訊和規則名稱適合分享。'
      : peek
        ? '檔案只在本機讀取。按「確認匯入」前，設定與圖庫都會保持原樣。'
        : '勾選的配色和規則會取代現有設定。圖庫會合併，同名圖片會另存。建議先匯出自己的主題備份。';
    const submit = q('doPack');
    submit.hidden = peek;
    submit.disabled = waiting || !checks.some((c) => c.checked) || (save && invalid);
    submit.replaceChildren(
      icon(save ? 'outPack' : 'inPack'),
      document.createTextNode(waiting ? '處理中…' : save ? '匯出主題檔' : '確認匯入')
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
