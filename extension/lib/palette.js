'use strict';
const { msg } = require('./i18n');
const base = { light: require('../themes/blue.json'), dark: require('../themes/night.json') };
const fields = {
  editor: 'editor.background',
  sidebar: 'sideBar.background',
  title: 'titleBar.activeBackground',
  activity: 'activityBar.background',
  status: 'statusBar.background',
  text: 'editor.foreground',
  accent: 'focusBorder',
  terminal: 'terminal.background',
  selection: 'editor.selectionBackground',
};
const code = { comment: 1, keyword: 2, string: 4, func: 5, number: 7, type: 6 };
const hex = (x) => typeof x === 'string' && /^#[\da-f]{6}$/i.test(x);
const modeName = (mode) => '[' + base[mode].name + ']';
const validMode = (m) => m === 'dark' || m === 'light';
const defaults = {};
for (const mode of ['light', 'dark']) {
  const t = base[mode],
    v = (defaults[mode] = {});
  for (const [k, id] of Object.entries(fields)) v[k] = t.colors[id].slice(0, 7).toUpperCase();
  for (const [k, index] of Object.entries(code))
    v[k] = t.tokenColors[index].settings.foreground.toUpperCase();
}
const keys = Object.keys(defaults.dark);
function clean(v) {
  const x = {};
  for (const k of keys) {
    if (!hex(v?.[k])) throw Error(msg('hex'));
    x[k] = v[k].toUpperCase();
  }
  return x;
}
function luminance(c) {
  return c
    .slice(1)
    .match(/../g)
    .reduce((t, p, i) => {
      const n = parseInt(p, 16) / 255;
      return t + (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
    }, 0);
}
const ratio = (a, b) =>
  (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
function ink(c, fg) {
  return ratio(c, fg) > 4.45 ? fg : luminance(c) > 0.18 ? '#101B27' : '#F7FBFF';
}
function mix(a, b, t) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round((1 - t) * parseInt(a.slice(i, i + 2), 16) + t * parseInt(b.slice(i, i + 2), 16))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
      .toUpperCase()
  );
}
function changes(mode, v, force = false) {
  const ref = defaults[mode],
    wc = {},
    tc = {},
    sc = {};
  const changed = (...parts) => force || parts.some((k) => ref[k] !== v[k]);
  function paint(c, ids) {
    for (const id of ids.split(' ')) wc[id] = c;
  }
  if (changed('editor')) {
    paint(
      v.editor,
      'editor.background editorGutter.background editorGroup.emptyBackground tab.activeBackground breadcrumb.background editorStickyScroll.background editorOverviewRuler.background peekViewEditor.background minimap.background'
    );
  }
  if (changed('sidebar')) {
    paint(
      v.sidebar,
      'sideBar.background editorGroupHeader.tabsBackground tab.inactiveBackground sideBarStickyScroll.background editorGroupHeader.noTabsBackground peekViewResult.background'
    );
  }
  if (changed('title')) paint(v.title, 'titleBar.activeBackground titleBar.inactiveBackground');
  if (changed('activity')) paint(v.activity, 'activityBar.background activityBarTop.background');
  if (changed('status'))
    paint(
      v.status,
      'statusBar.background statusBar.noFolderBackground statusBar.debuggingBackground statusBarItem.remoteBackground'
    );
  if (changed('terminal')) paint(v.terminal, 'terminal.background panel.background');
  if (changed('text'))
    paint(v.text, 'editor.foreground foreground tab.activeForeground editorBracketMatch.border');
  if (changed('editor', 'text', 'sidebar')) {
    const pane = ink(v.sidebar, v.text),
      editor = ink(v.editor, v.text);
    paint(
      pane,
      'sideBar.foreground sideBarTitle.foreground sideBarSectionHeader.foreground tab.inactiveForeground'
    );
    paint(editor, 'breadcrumb.foreground');
    paint(mix(v.editor, editor, 0.67), 'editorLineNumber.foreground editorCodeLens.foreground');
    paint(mix(v.editor, editor, 0.22), 'editorIndentGuide.background1 editorWhitespace.foreground');
    paint(mix(v.editor, editor, 0.52), 'editorIndentGuide.activeBackground1');
    paint(
      mix(v.editor, editor, 0.14),
      'editorGroup.border sideBar.border panel.border tab.border activityBar.border editorGroupHeader.tabsBorder titleBar.border'
    );
  }
  if (changed('sidebar', 'accent', 'text', 'editor')) {
    const panel = ink(v.sidebar, v.text),
      selected = mix(v.sidebar, v.accent, 0.25);
    paint(
      mix(v.sidebar, panel, 0.06),
      'sideBarSectionHeader.background list.hoverBackground tab.hoverBackground'
    );
    paint(
      selected,
      'list.activeSelectionBackground list.focusBackground list.inactiveSelectionBackground'
    );
    paint(
      ink(selected, panel),
      'list.activeSelectionForeground list.focusForeground list.inactiveSelectionForeground'
    );
    paint(panel, 'list.hoverForeground');
  }
  if (changed('title', 'text'))
    paint(ink(v.title, v.text), 'titleBar.activeForeground titleBar.inactiveForeground');
  if (changed('activity', 'text')) {
    const fg = ink(v.activity, v.text);
    paint(fg, 'activityBar.foreground');
    paint(mix(v.activity, fg, 0.75), 'activityBar.inactiveForeground');
  }
  if (changed('status', 'text')) {
    const fg = ink(v.status, v.text);
    paint(
      fg,
      'statusBar.foreground statusBar.noFolderForeground statusBar.debuggingForeground statusBarItem.remoteForeground'
    );
    paint(mix(v.status, fg, 0.16), 'statusBarItem.hoverBackground statusBarItem.prominentBackground');
  }
  if (changed('terminal', 'text'))
    paint(ink(v.terminal, v.text), 'terminal.foreground panelTitle.activeForeground');
  if (changed('accent')) {
    paint(
      v.accent,
      'focusBorder activityBar.activeBorder tab.activeBorderTop panelTitle.activeBorder editorCursor.foreground terminalCursor.foreground progressBar.background editorLineNumber.activeForeground activityBarBadge.background button.background badge.background textLink.foreground editorInfo.foreground list.highlightForeground activityBarTop.activeBorder'
    );
    const fg = ink(v.accent, '#FFFFFF');
    paint(fg, 'badge.foreground button.foreground activityBarBadge.foreground');
    paint(mix(v.accent, fg, 0.12), 'button.hoverBackground');
  }
  if (changed('editor', 'accent'))
    paint(mix(v.editor, v.accent, 0.088), 'editor.lineHighlightBackground');
  if (changed('selection')) {
    paint(
      v.selection + '54',
      'editor.selectionBackground terminal.selectionBackground selection.background'
    );
    paint(
      v.selection + '2A',
      'editor.inactiveSelectionBackground editor.selectionHighlightBackground editor.wordHighlightBackground'
    );
  }
  const syntax = {
    keyword: ['keywords', 'keyword'],
    comment: ['comments', 'comment'],
    func: ['functions', 'function', 'method'],
    string: ['strings', 'string', 'regexp'],
    number: ['numbers', 'number', 'enumMember'],
    type: ['types', 'type', 'class', 'interface', 'namespace', 'typeParameter', 'parameter', 'operator'],
    text: ['variables', 'variable', 'property', 'variable.readonly'],
  };
  for (const [k, [textmate, ...semantic]] of Object.entries(syntax))
    if (changed(k)) {
      tc[textmate] = v[k];
      for (const token of semantic) sc[token] = v[k];
    }
  return [wc, tc, sc];
}
const names = [
  ['workbench', 'colorCustomizations'],
  ['editor', 'tokenColorCustomizations'],
  ['editor', 'semanticTokenColorCustomizations'],
];
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
function current(api, i) {
  const [section, k] = names[i];
  return api.workspace.getConfiguration(section).inspect(k)?.globalValue;
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function existing(api, mode) {
  const t = modeName(mode),
    read = (i) => obj(current(api, i)?.[t]);
  const v = { ...defaults[mode] },
    wc = read(0),
    tc = read(1),
    sc = obj(read(2).rules);
  for (const [k, id] of Object.entries(fields)) {
    const col = wc[id]?.slice?.(0, 7);
    if (hex(col)) v[k] = col.toUpperCase();
  }
  for (const [k, id] of Object.entries({
    comment: 'comments',
    keyword: 'keywords',
    string: 'strings',
    func: 'functions',
    number: 'numbers',
    type: 'types',
  })) {
    const val = tc[id] || sc[k === 'func' ? 'function' : k];
    const col = val?.foreground || val;
    if (hex(col)) v[k] = col.toUpperCase();
  }
  return v;
}
function createPalette(api, ctx) {
  const store = (m) => 'palette.1.' + m;
  const summary = () => ({
    defaults,
    light: existing(api, 'light'),
    dark: existing(api, 'dark'),
    edited: { light: !!ctx.globalState.get(store('light')), dark: !!ctx.globalState.get(store('dark')) },
  });
  async function save(mode, values, reset = false, force = false) {
    if (!validMode(mode)) throw Error(msg('invalidMode'));
    const v = reset ? defaults[mode] : clean(values),
      target = modeName(mode);
    const old = ctx.globalState.get(store(mode)),
      records = old?.records || [],
      notes = [];
    force = force || !!old?.imported;
    const patch = reset ? [{}, {}, {}] : changes(mode, v, force);
    const rollback = [];
    try {
      for (const [i, [section, key]] of names.entries()) {
        const original = current(api, i),
          top = { ...obj(original) },
          sub = { ...obj(top[target]) };
        const values = i === 2 ? { ...obj(sub.rules) } : sub,
          previous = records[i] || {},
          next = {};
        const edited = new Set([...Object.keys(previous), ...Object.keys(patch[i])]);
        for (const name of edited) {
          const before = previous[name],
            matches = before && eq(values[name], before.written);
          if (Object.hasOwn(patch[i], name)) {
            const desired = patch[i][name];
            const written =
              i === 2 && typeof values[name] === 'object'
                ? { ...obj(values[name]), foreground: desired }
                : desired;
            next[name] = { original: matches ? before.original : values[name], written };
            values[name] = written;
          } else if (matches) {
            if (before.original === undefined) delete values[name];
            else values[name] = before.original;
          }
        }
        notes.push(next);
        if (!edited.size) continue;
        if (i === 2) {
          if (Object.keys(values).length) sub.rules = values;
          else delete sub.rules;
        }
        if (Object.keys(sub).length) top[target] = sub;
        else delete top[target];
        const value = Object.keys(top).length ? top : undefined;
        if (eq(value, original)) continue;
        if (!eq(current(api, i), original)) throw Error(msg('settingsChanged'));
        await api.workspace.getConfiguration(section).update(key, value, api.ConfigurationTarget.Global);
        rollback.push({ i, original, value });
      }
      const live = notes.some((n) => Object.keys(n).length);
      await ctx.globalState.update(store(mode), live ? { records: notes, imported: force } : undefined);
    } catch (err) {
      for (const { i, original, value } of rollback.reverse()) {
        if (eq(current(api, i), value))
          await api.workspace
            .getConfiguration(names[i][0])
            .update(names[i][1], original, api.ConfigurationTarget.Global);
      }
      throw err;
    }
  }
  return { summary, save };
}
module.exports = { createPalette, defaults, changes, clean, ratio };
