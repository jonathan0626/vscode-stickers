// One draft per theme. External settings updates preserve unsaved changes.
function createPaletteEditor({ $, send, settings, source, row, info }) {
  let mode = settings().theme === 'light' ? 'light' : 'dark';
  const drafts = { dark: { ...source.dark }, light: { ...source.light } };
  const slots = {
    interface: [
      'editor',
      'sidebar',
      'title',
      'activity',
      'status',
      'terminal',
      'text',
      'accent',
      'selection',
    ],
    syntax: ['comment', 'keyword', 'string', 'func', 'number', 'type'],
  };
  const labels = {
    editor: msg('editor'),
    sidebar: msg('sideBar'),
    title: msg('titleBar'),
    activity: msg('activityBar'),
    status: msg('statusBar'),
    text: msg('text'),
    accent: msg('accent'),
    terminal: msg('terminal'),
    selection: msg('selection'),
    comment: msg('comment'),
    keyword: msg('keyword'),
    string: msg('string'),
    func: msg('function'),
    number: msg('number'),
    type: msg('type'),
  };
  const palettes = {
    dark: [
      [msg('dark'), source.defaults.dark],
      [
        msg('lavender'),
        {
          editor: '#221F38',
          sidebar: '#2D2949',
          title: '#363058',
          activity: '#42356A',
          status: '#59418A',
          text: '#F3EBFF',
          accent: '#CEABFF',
          terminal: '#1D1B31',
          selection: '#C790FF',
          comment: '#B0A4CA',
          keyword: '#FFADE1',
          string: '#96E2CA',
          func: '#AFCEFF',
          number: '#FFCF89',
          type: '#D2AAFF',
        },
      ],
      [
        msg('ocean'),
        {
          editor: '#09252D',
          sidebar: '#10333F',
          title: '#143E4C',
          activity: '#194859',
          status: '#15605E',
          text: '#E3F9F7',
          accent: '#5AE1D5',
          terminal: '#081F26',
          selection: '#4CE3D4',
          comment: '#8BB8C3',
          keyword: '#FFB3AD',
          string: '#A0EAB7',
          func: '#83D8FD',
          number: '#FFCF7B',
          type: '#D7C3FF',
        },
      ],
      [
        msg('mocha'),
        {
          editor: '#291F23',
          sidebar: '#35282C',
          title: '#433238',
          activity: '#4E3839',
          status: '#6A4140',
          text: '#FFF1E4',
          accent: '#FFBA86',
          terminal: '#211A1D',
          selection: '#F5A06F',
          comment: '#C5A9A2',
          keyword: '#FF9CB5',
          string: '#BCDDA0',
          func: '#FFD3A5',
          number: '#F7BB89',
          type: '#C4B2FD',
        },
      ],
    ],
    light: [
      [msg('light'), source.defaults.light],
      [
        msg('blossom'),
        {
          editor: '#FFFBFD',
          sidebar: '#FCEEF5',
          title: '#FADCEB',
          activity: '#F5CADD',
          status: '#F4C3D5',
          text: '#502D46',
          accent: '#AF356F',
          terminal: '#FFF5F9',
          selection: '#E67BAB',
          comment: '#8C5970',
          keyword: '#A02867',
          string: '#106958',
          func: '#5A479B',
          number: '#985113',
          type: '#914884',
        },
      ],
      [
        msg('mint'),
        {
          editor: '#F9FFFC',
          sidebar: '#E3F8F0',
          title: '#D0F2E6',
          activity: '#B5E6D8',
          status: '#BCE6D8',
          text: '#143F3B',
          accent: '#07746B',
          terminal: '#F2FBF7',
          selection: '#4FBFA4',
          comment: '#4B7167',
          keyword: '#984465',
          string: '#086553',
          func: '#1A5E92',
          number: '#905217',
          type: '#5C4D94',
        },
      ],
      [
        msg('milkTea'),
        {
          editor: '#FFFCF4',
          sidebar: '#F8F0DF',
          title: '#F5E6C7',
          activity: '#E7D1AB',
          status: '#EAD7B8',
          text: '#493B31',
          accent: '#985124',
          terminal: '#FFFBF0',
          selection: '#DBA75D',
          comment: '#796752',
          keyword: '#993F4C',
          string: '#3B6835',
          func: '#125F87',
          number: '#8E4715',
          type: '#705385',
        },
      ],
    ],
  };
  let submission;
  let part = 'editor',
    group = 'interface',
    hue = 210,
    saturation = 0,
    value = 0,
    busy = false;
  const col = () => drafts[mode];
  const rgb = (x) =>
    x
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16));
  const hex = (...a) =>
    '#' +
    a
      .map((n) => Math.round(n).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  const lum = (x) =>
    rgb(x).reduce((t, p, i) => {
      const n = p / 255;
      return t + (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
    }, 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  function toHSV(c) {
    const [r, g, b] = rgb(c).map((x) => x / 255);
    value = Math.max(r, g, b);
    const d = value - Math.min(r, g, b);
    saturation = value ? d / value : 0;
    if (d)
      hue =
        ((((value === r ? (g - b) / d : value === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60) % 360) +
          360) %
        360;
  }
  function fromHSV(h, s, v) {
    const f = (n) => {
      const k = (n + h / 60) % 6;
      return v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
    };
    return hex(f(5), f(3), f(1));
  }
  const dirty = () => Object.keys(col()).some((k) => col()[k] !== source[mode][k]);
  function presets() {
    $('presets').replaceChildren();
    for (const [name, v] of palettes[mode]) {
      const b = document.createElement('button');
      b.className = 'scheme';
      b.dataset.scheme = name;
      const dots = document.createElement('span');
      for (const k of ['editor', 'sidebar', 'accent', 'keyword', 'string']) {
        const i = document.createElement('i');
        i.style.backgroundColor = v[k];
        dots.append(i);
      }
      b.append(dots, name);
      b.onclick = () => {
        drafts[mode] = { ...v };
        paint(true);
      };
      $('presets').append(b);
    }
  }
  function paint(sync = false) {
    const v = col(),
      x = v[part];
    if (sync) toHSV(x);
    $('currentPart').textContent = labels[part];
    $('colorWell').value = x;
    $('hex').value = x;
    $('hex').setAttribute('aria-invalid', 'false');
    $('sv').style.setProperty('--hue', fromHSV(hue, 1, 1));
    $('cursorDot').style.left = saturation * 100 + '%';
    $('cursorDot').style.top = 100 - 100 * value + '%';
    $('hue').value = Math.round(hue);
    const box = $('editorMock');
    for (const k in v) box.style.setProperty('--c-' + k, v[k]);
    for (const k of ['title', 'sidebar', 'status', 'terminal', 'activity'])
      box.style.setProperty(
        '--ink-' + k,
        ratio(v[k], v.text) > 4.45 ? v.text : lum(v[k]) > 0.18 ? '#101B27' : '#F7FBFF'
      );
    box.style.setProperty('--sel', v.selection + '54');
    const contrast = ratio(v.text, v.editor);
    info(
      'contrast',
      msg('contrast', contrast.toFixed(1)) + (contrast < 4.5 ? msg('low') : ''),
      contrast < 4.5
    );
    $('colorBar').replaceChildren();
    for (const k of [
      'editor',
      'sidebar',
      'activity',
      'status',
      'accent',
      'keyword',
      'type',
      'string',
      'number',
      'text',
    ]) {
      const b = document.createElement('button');
      b.style.backgroundColor = v[k];
      b.title = labels[k] + ' ' + v[k];
      b.setAttribute('aria-label', b.title);
      b.onclick = () => {
        part = k;
        group = slots.syntax.includes(k) ? 'syntax' : 'interface';
        fields();
        paint(true);
      };
      $('colorBar').append(b);
    }
    [...$('presets').children].forEach((b, i) =>
      b.setAttribute(
        'aria-pressed',
        String(Object.keys(v).every((k) => palettes[mode][i][1][k] === v[k]))
      )
    );
    for (const btn of $('colorFields').children) {
      const k = btn.dataset.part;
      btn.querySelector('i').style.backgroundColor = v[k];
      btn.querySelector('small').textContent = v[k];
      btn.setAttribute('aria-pressed', String(k === part));
    }
    $('paletteApply').disabled = busy;
    $('paletteApply').textContent = busy ? msg('saving') : msg('applyPalette', msg(mode));
    $('paletteReset').disabled = busy;
    $('discard').disabled = busy || !dirty();
    info(
      'paletteStatus',
      dirty() ? msg('previewPalette') : source.edited[mode] ? msg('savedPalette') : msg('paletteHint')
    );
  }
  function fields() {
    row($('colorGroup'), 'group', group);
    $('colorFields').replaceChildren();
    for (const k of slots[group]) {
      const b = document.createElement('button');
      b.dataset.part = k;
      const t = document.createElement('span');
      t.textContent = labels[k];
      t.append(document.createElement('small'));
      b.append(document.createElement('i'), t);
      b.onclick = () => {
        part = k;
        paint(true);
      };
      $('colorFields').append(b);
    }
  }
  function paletteMode(m) {
    mode = m;
    row($('modes'), 'mode', mode);
    presets();
    fields();
    paint(true);
  }
  for (const b of $('modes').children)
    b.onclick = () => {
      if (!busy) paletteMode(b.dataset.mode);
    };
  for (const b of $('colorGroup').children)
    b.onclick = () => {
      group = b.dataset.group;
      part = slots[group][0];
      fields();
      paint(true);
    };
  function changeHex(input) {
    const s = input.trim().replace(/^#/, '').toUpperCase();
    if (!/^[\dA-F]{6}$/.test(s)) {
      $('hex').setAttribute('aria-invalid', 'true');
      $('paletteApply').disabled = true;
      info('paletteStatus', msg('invalidHex'), true);
      return;
    }
    col()[part] = '#' + s;
    paint(true);
  }
  $('hex').oninput = (e) => changeHex(e.target.value);
  $('hex').onfocus = (e) => e.target.select();
  $('hex').onkeydown = (e) => {
    if (e.key === 'Escape') paint(true);
  };
  $('colorWell').oninput = (e) => changeHex(e.target.value);
  $('hue').oninput = (e) => {
    hue = Number(e.target.value);
    col()[part] = fromHSV(hue, saturation, value);
    paint();
  };
  const clamp = (n) => Math.max(0, Math.min(1, n));
  function sv(e) {
    const r = $('sv').getBoundingClientRect();
    saturation = clamp((e.clientX - r.left) / r.width);
    value = 1 - clamp((e.clientY - r.top) / r.height);
    col()[part] = fromHSV(hue, saturation, value);
    paint();
  }
  $('sv').onpointerdown = (e) => {
    if (e.button === 0) {
      $('sv').setPointerCapture(e.pointerId);
      sv(e);
    }
  };
  $('sv').onpointermove = (e) => {
    if ($('sv').hasPointerCapture(e.pointerId)) sv(e);
  };
  $('sv').onkeydown = (e) => {
    const dx = { ArrowRight: 1, ArrowLeft: -1 }[e.key] || 0,
      dy = { ArrowUp: 1, ArrowDown: -1 }[e.key] || 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const delta = e.shiftKey ? 0.1 : 0.01;
    saturation = clamp(saturation + dx * delta);
    value = clamp(value + dy * delta);
    col()[part] = fromHSV(hue, saturation, value);
    paint();
  };
  $('discard').onclick = () => {
    drafts[mode] = { ...source[mode] };
    paint(true);
  };
  function savePalette(op) {
    if (busy) return;
    busy = true;
    submission = { ...col() };
    paint();
    send('palette', { op, mode, colors: submission });
  }
  $('paletteReset').onclick = () => savePalette('reset');
  $('paletteApply').onclick = () => savePalette('apply');
  function receive(m) {
    if ((m.action === 'open' || m.reviewChanged) && m.palette) {
      for (const k of ['dark', 'light']) {
        if (Object.keys(drafts[k]).every((n) => drafts[k][n] === source[k][n]))
          drafts[k] = { ...m.palette[k] };
      }
      source = m.palette;
    }
    if (m.action === 'transferResult' && m.applied?.includes('palette')) {
      source = m.palette;
      for (const k of ['dark', 'light']) drafts[k] = { ...source[k] };
      mode = settings().theme === 'light' ? 'light' : 'dark';
      paletteMode(mode);
    }
    if (m.action === 'paletteSaved') {
      source = m.palette;
      // A delayed save must not erase edits made after the user pressed Apply.
      if (submission && Object.keys(submission).every((k) => submission[k] === drafts[m.mode][k]))
        drafts[m.mode] = { ...source[m.mode] };
      busy = false;
      paint(true);
      if (!dirty()) info('paletteStatus', m.note);
    }
    if (m.action === 'error' && m.forAction === 'palette') {
      busy = false;
      paint(true);
      info('paletteStatus', m.note, true);
    }
  }
  return {
    receive,
    get source() {
      return source;
    },
    get dirty() {
      return ['light', 'dark'].some((k) =>
        Object.keys(drafts[k]).some((n) => drafts[k][n] !== source[k][n])
      );
    },
    show() {
      const actual = settings().theme;
      if (!dirty() && actual !== 'other' && !busy) mode = actual;
      paletteMode(mode);
    },
  };
}
