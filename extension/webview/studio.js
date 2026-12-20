// This is the sole coordinator for the three editors. The gallery updates the
// shared settings and catalog first, then forwards each host message here.
function openStudio({ $, send, icon, startModel, entries, settings, show }) {
  let page;
  const pages = ['gallery', 'folders', 'palette', 'share'];
  function row(node, key, value) {
    for (const b of node.children) b.setAttribute('aria-pressed', String(b.dataset[key] === value));
  }
  function info(name, text, error = false) {
    const el = $(name);
    el.textContent = text;
    el.classList.toggle('caution', error);
  }
  const common = { $, send, settings, entries, row, info };
  const palette = createPaletteEditor({ ...common, source: startModel.palette });
  const folders = createFolderEditor({ ...common, folderData: startModel.folders });
  const transfer = createShare({
    ...common,
    model: startModel,
    icon,
    live: () => ({
      source: palette.source,
      folderData: folders.data,
      dirty: palette.dirty,
    }),
  });

  function previewArt() {
    const whale = entries().find((item) => item.id === 'sample/whale.png');
    const art = entries().find((item) => item.id === settings().corner) || whale;
    const mock = $('mockDirs');
    mock.replaceChildren();
    for (const name of ['src', 'assets', 'docs', 'tests']) {
      const rule =
        folders.data.rows.find((item) => item.name.toLowerCase() === name) ||
        folders.data.rows.find((item) => !item.name);
      const src = settings().icons === 'custom' && rule ? rule.closedSrc : whale?.src;
      const r = document.createElement('div');
      if (src && settings().icons !== 'other') {
        const img = new Image();
        img.src = src;
        img.alt = '';
        r.append(img);
      }
      r.append(name);
      mock.append(r);
    }
    const pet = $('previewPet');
    pet.hidden = !art || !settings().shown;
    if (!pet.hidden) pet.src = art.src;
    else pet.removeAttribute('src');
  }
  function changePage(next) {
    if (!pages.includes(next)) return;
    page = next;
    for (const name of pages) $(name + 'Page').hidden = name !== page;
    row($('pages'), 'page', page);
    document.querySelector('header .actions').hidden = page !== 'gallery';
    if (page === 'share') transfer.draw();
    else transfer.suspend();
    if (page === 'folders') folders.show();
    if (page === 'palette') {
      palette.show();
      previewArt();
    } else $('previewPet').removeAttribute('src');
    show(next);
    window.scrollTo(0, 0);
  }
  for (const b of $('pages').children) b.onclick = () => changePage(b.dataset.page);
  if (startModel.page === 'share') transfer.switchTo(startModel.shareMode || 'save');
  changePage(startModel.page || 'gallery');

  return function receive(m) {
    palette.receive(m);
    folders.receive(m, page === 'folders');
    if (m.action === 'transferResult') transfer.receive(m);
    if (
      page === 'share' &&
      ['catalog', 'settings', 'artSaved', 'paletteSaved', 'done', 'error'].includes(m.action)
    )
      transfer.draw();
    if (
      page === 'palette' &&
      ['settings', 'done', 'catalog', 'artSaved', 'transferResult'].includes(m.action)
    )
      previewArt();
    if (m.action === 'open') {
      if (m.page === 'share') transfer.switchTo(m.shareMode || 'save');
      changePage(m.page || 'gallery');
    }
    if (m.action === 'imported') changePage('gallery');
    if (m.action === 'error' && m.forAction === 'transfer') transfer.receive({ ...m, error: true });
    if (page !== 'share' && m.action === 'transferResult') transfer.suspend();
  };
}
