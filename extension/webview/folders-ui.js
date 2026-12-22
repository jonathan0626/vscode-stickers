// Keep the rule editor independent of the gallery's applied sticker.
function createFolderEditor({ $, send, settings, entries, folderData, row, info }) {
  function artImage(id) {
    return entries().find((x) => x.id === id)?.src;
  }
  const whale = 'sample/whale.png';
  let kind = 'all',
    slot = 'closed',
    family = 'stock',
    base =
      folderData.rows.length || folderData.back
        ? folderData.base
        : settings().icons === 'all'
          ? 'all'
          : 'folders';
  let picked = { closed: whale, open: whale },
    active = null,
    pending = false;
  const folderName = () => (kind === 'all' ? '' : $('ruleName').value.trim());
  const match = (name) => folderData.rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
  const asset = (k) => (picked[k] ? artImage(picked[k]) : active?.[k + 'Src']);
  function refreshSlots() {
    row($('scopePick'), 'scope', kind);
    row($('basePick'), 'base', base);
    row($('sourcePick'), 'source', family);
    row(document.querySelector('.slotBox'), 'slot', slot);
    $('ruleLabel').hidden = kind === 'all';
    $('scopeTip').textContent = kind === 'all' ? msg('allHint') : msg('namedHint');
    $('slotTitle').textContent = $('same').checked
      ? msg('chooseIcon')
      : slot === 'closed'
        ? msg('closedIcon')
        : msg('openIcon');
    for (const k of ['closed', 'open']) {
      const img = asset($('same').checked ? 'closed' : k) || artImage(whale);
      for (const image of [$(k + 'Art'), $(k === 'closed' ? 'smallClosed' : 'smallOpen')]) {
        if (img) image.src = img;
        else image.removeAttribute('src');
      }
    }
    for (const t of $('realSize').querySelectorAll('span')) t.textContent = folderName() || 'project';
    const invalid =
      kind === 'name' &&
      (!folderName() ||
        /[\\/:*?"<>|\x00-\x1f]/.test(folderName()) ||
        ['.', '..'].includes(folderName()));
    $('saveRule').disabled = invalid || pending;
    $('saveRule').textContent = pending
      ? msg('saving')
      : match(folderName())
        ? msg('updateIcons')
        : msg('applyIcons');
    $('uploadIcon').disabled = pending;
    for (const b of $('folderChoices').children)
      b.setAttribute('aria-pressed', String(b.dataset.pic === picked[slot]));
  }
  function buildList() {
    $('folderChoices').replaceChildren();
    const q = $('searchIcon').value.toLowerCase().trim();
    const imgs = entries().filter(
      (x) =>
        !x.motion &&
        x.user === (family === 'mine') &&
        (!x.user || /\.(png|jpe?g)$/i.test(x.id)) &&
        x.name.toLowerCase().includes(q)
    );

    for (const x of imgs) {
      const b = document.createElement('button');
      b.dataset.pic = x.id;
      b.title = x.name;
      b.setAttribute('aria-label', x.name);
      const im = new Image();
      im.alt = '';
      im.loading = 'lazy';
      im.src = x.src;
      const title = document.createElement('span');
      title.textContent = x.name;
      b.append(im, title);
      b.onclick = () => {
        picked[slot] = x.id;
        refreshSlots();
        info('folderStatus', msg('previewIcons'));
      };
      $('folderChoices').append(b);
    }
    $('folderEmpty').hidden = !!imgs.length;
    refreshSlots();
  }
  function setScope(v, r) {
    active = r || null;
    kind = v;
    slot = 'closed';
    family = 'stock';
    $('ruleName').value = r?.name || '';
    $('searchIcon').value = '';
    picked = r ? { closed: null, open: null } : { closed: whale, open: whale };
    $('same').checked = r ? r.closed === r.open : true;
    info('folderStatus', '');
    buildList();
  }
  function dispatch(op, extra = {}) {
    if (pending) return;
    pending = true;
    refreshSlots();
    send('folderArt', { op, ...extra });
  }
  function savedList() {
    $('ruleCount').textContent = msg('ruleCount', folderData.rows.length);
    $('disableArt').hidden = settings().icons !== 'custom';
    document.querySelector('#icons [data-value="custom"]').hidden =
      !folderData.rows.length && !folderData.back;
    $('ruleList').replaceChildren();
    for (const r of folderData.rows) {
      const row = document.createElement('div');
      row.className = 'savedRule';
      const btn = document.createElement('button');
      btn.className = 'editRule';
      const c = new Image(),
        o = new Image();
      c.src = r.closedSrc;
      o.src = r.openSrc;
      c.alt = '';
      o.alt = '';
      const name = document.createElement('span');
      name.textContent = r.name || msg('allFolders');
      btn.append(c, o, name);
      btn.title = msg('editRule', name.textContent);
      btn.onclick = () => setScope(r.name ? 'name' : 'all', r);
      const del = document.createElement('button');
      del.className = 'plain';
      del.textContent = msg('removeRule');
      del.setAttribute('aria-label', msg('removeNamed', name.textContent));
      del.onclick = () => dispatch('remove', { name: r.name });
      row.append(btn, del);
      $('ruleList').append(row);
    }
    if (folderData.back) {
      const tip = document.createElement('p');
      tip.className = 'tip';
      tip.textContent = folderData.paused ? msg('importedBase') : msg('useBase');
      $('ruleList').append(tip);
    } else if (!folderData.rows.length) $('ruleList').textContent = msg('noRules');
  }
  for (const b of $('scopePick').children)
    b.onclick = () => {
      const all = b.dataset.scope === 'all';
      if (kind !== b.dataset.scope) setScope(b.dataset.scope, all ? match('') : null);
      if (!all) $('ruleName').focus();
    };
  $('addRule').onclick = () => {
    setScope('name');
    $('ruleName').focus();
  };
  $('ruleName').oninput = () => {
    const r = match(folderName());
    if (active && active.name.toLowerCase() !== folderName().toLowerCase()) {
      active = null;
      picked = { closed: picked.closed || whale, open: picked.open || whale };
    }
    info('folderStatus', r && folderName() ? msg('existingRule') : '');
    refreshSlots();
  };
  for (const b of $('basePick').children)
    b.onclick = () => {
      base = b.dataset.base;
      refreshSlots();
    };
  for (const b of document.querySelectorAll('[data-slot]'))
    b.onclick = () => {
      slot = b.dataset.slot;
      if (slot === 'open') $('same').checked = false;
      refreshSlots();
    };
  $('same').onchange = () => {
    slot = $('same').checked ? 'closed' : 'open';
    refreshSlots();
  };
  for (const b of $('sourcePick').children)
    b.onclick = () => {
      family = b.dataset.source;
      $('searchIcon').value = '';
      buildList();
    };
  $('searchIcon').oninput = buildList;
  $('saveRule').onclick = () =>
    dispatch('set', { name: folderName(), ...picked, same: $('same').checked, base });
  $('disableArt').onclick = () => send('icons', { value: folderData.base });
  $('chooseLocal').onclick = $('uploadIcon').onclick = () => {
    send('pickIcon', { slot });
  };
  function receive(m, visible) {
    if ((m.action === 'open' || m.reviewChanged) && m.folders) folderData = m.folders;
    if (m.action === 'transferResult' && m.applied?.includes('folders')) {
      folderData = m.folders;
      base = folderData.base;
      setScope('all', match(''));
      savedList();
    }
    if (m.action === 'iconPicked' && m.id) {
      slot = m.slot;
      picked[slot] = m.id;
      family = 'mine';
      $('searchIcon').value = '';
      buildList();
      info('folderStatus', msg('addedIcon'));
    }
    if (m.action === 'artSaved') {
      pending = false;
      folderData = m.folders;
      const r = match(folderName());
      if (r) setScope(r.name ? 'name' : 'all', r);
      else setScope('all', match(''));
      savedList();
      info('folderStatus', m.note);
    }

    if (m.action === 'catalog' && visible) buildList();
    if (visible && (m.action === 'settings' || (m.action === 'done' && m.forAction === 'icons')))
      savedList();
    if (m.action === 'error' && ['folderArt', 'pickIcon', 'icons'].includes(m.forAction)) {
      pending = false;
      refreshSlots();
      info('folderStatus', m.note, true);
    }
  }
  savedList();
  setScope('all', match(''));
  return {
    receive,
    get data() {
      return folderData;
    },
    show() {
      if (!folderData.rows.length && !folderData.back)
        base = settings().icons === 'all' ? 'all' : 'folders';
      savedList();
      buildList();
    },
  };
}
