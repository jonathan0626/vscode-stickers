const strict = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs'),
  Module = require('node:module');
const root = path.resolve(__dirname, '..', 'extension');
const output = path.resolve(root, '../.build');
fs.mkdirSync(output, { recursive: true });
const files = fs.mkdtempSync(path.join(output, 'layout-'));
const store = new Map(),
  cmds = {},
  choices = {},
  globalSettings = {},
  handlers = [];
const flag = { focused: true };
const sent = [];
const streams = require('node:stream');
const events = require('node:events');
const fake = {
  spawn: (file, args, opt) => {
    const p = new events.EventEmitter();
    p.stdout = new streams.PassThrough();
    p.stdin = new streams.PassThrough();
    p.stdin.on('data', (bytes) => sent.push(bytes.toString().trim().split(' ')));
    return p;
  },
};
let view,
  webview,
  event,
  port,
  message,
  opened,
  pending = [];
const original = Module._load;
const stub = {
  Uri: { file: (x) => ({ fsPath: x, scheme: 'file' }), joinPath: (...a) => path.join(...a) },
  ViewColumn: { Active: 1 },
  ConfigurationTarget: { Global: 1 },
  ColorThemeKind: { Dark: 2 },
  env: {
    openExternal: async (u) => {
      opened = u.fsPath;
      return true;
    },
  },
  window: {
    state: flag,
    activeColorTheme: { kind: 2 },
    showOpenDialog: async () => pending.map(stub.Uri.file),
    showInformationMessage: async () => {},
    showWarningMessage: async (t) => console.log('notice', t),
    tabGroups: { all: [], onDidChangeTabGroups() {}, onDidChangeTabs() {} },
    onDidChangeWindowState() {},
    onDidChangeActiveColorTheme() {},
    createWebviewPanel: () => {
      webview = {
        cspSource: 'http://127.0.0.1:' + port,
        asWebviewUri: (uri) => 'http://127.0.0.1:' + port + '/view/' + encodeURIComponent(uri.fsPath),
        onDidReceiveMessage: (cb) => (event = cb),
        postMessage: async (v) => message?.(v),
      };
      view = {
        active: true,
        visible: true,
        webview,
        onDidChangeViewState() {},
        onDidDispose() {},
        dispose() {},
        reveal() {},
      };
      return view;
    },
  },
  commands: {
    registerCommand: (k, fn) => {
      cmds[k.split('.')[1]] = fn;
    },
    executeCommand: async () => {},
  },
  workspace: {
    onDidChangeConfiguration: (fn) => handlers.push(fn),
    onDidChangeWorkspaceFolders() {},
    getConfiguration: (section) => {
      const m = section === 'workbench' ? globalSettings : choices;
      return {
        get: (k, d) => m[k] ?? d,
        inspect: (k) => ({ globalValue: m[k] }),
        update: async (k, v) => {
          m[k] = v;
          for (const h of handlers) h({ affectsConfiguration: () => true });
        },
      };
    },
  },
};
Module._load = (id, ...others) =>
  id === 'vscode' ? stub : id === 'node:child_process' ? fake : original(id, ...others);
const { activate } = require(path.join(root, 'extension.js'));
const ctx = {
  extensionPath: root,
  extensionUri: root,
  globalStorageUri: { fsPath: files },
  subscriptions: [],
  globalState: { get: (k) => store.get(k), update: async (k, v) => store.set(k, v) },
};
(async () => {
  port = 0;
  globalSettings.colorTheme = 'Sky Stickers · 夜空';
  globalSettings.iconTheme = 'Loved-icons';
  globalSettings.colorCustomizations = {
    '[My Theme]': { 'editor.background': '#778899' },
    '[Sky Stickers · 夜空]': { 'editor.background': '#123457', 'editorWarning.foreground': '#AABBCC' },
  };
  await activate(ctx);
  strict.equal(globalSettings.colorTheme, 'Sky Stickers · 夜空');
  strict.equal(globalSettings.iconTheme, 'Loved-icons');

  function last() {
    return sent.at(-1);
  }
  const left = last()[13],
    center = last()[2],
    right = last()[1];
  strict.equal(last().length, 19);
  strict.equal(last()[0], 'show');
  const filename = (k) => Buffer.from(k.split('.')[1], 'base64url').toString();
  strict.equal(left, center);
  strict.equal(filename(left), 'whale.png');
  strict.equal(filename(right), 'penguin.gif');
  strict.deepEqual(last().slice(14), ['128', '255', '1', '0', 'explorer']);
  strict.equal(cmds.moveToEditor, undefined);
  strict.equal(cmds.toggleDrag, undefined);
  strict.equal(cmds.manageStickers, undefined);
  const prior = last().slice();
  await cmds.toggleOverlay();
  strict.equal(last()[0], 'quit');
  await cmds.toggleOverlay();
  strict.deepEqual(last(), prior);
  Object.assign(choices, {
    leftPlacement: 'editor',
    dragEnabled: true,
    extraStickers: [
      {
        uid: 'abcabcabcabcabca',
        id: 'sample/whale.png',
        size: 180,
        opacity: 100,
        shown: true,
        position: [1243, 6789],
      },
    ],
    windowLeftPosition: [751, 7254],
    windowCornerPosition: [5379, 7215],
    cornerPosition: [732, 1843],
    explorerPosition: [100, 800],
  });
  for (const h of handlers) h({ affectsConfiguration: () => true });
  strict.deepEqual(last(), prior);
  await cmds.moveToExplorer();
  strict.equal(last()[18], 'explorer');
  await cmds.toggleLeft();
  strict.equal(last()[13], 'off');
  await cmds.moveToExplorer();
  strict.equal(last()[13], left);
  const ping = async () => {
    for (const f of handlers) f({ affectsConfiguration: () => true });
  };
  stub.window.tabGroups.all = [{ tabs: [{}] }];
  await ping();
  strict.equal(last()[2], 'off');
  strict.deepEqual(last().slice(13), [left, '128', '255', '1', '1', 'explorer']);
  const toggle = cmds.toggle;
  await toggle();
  strict.equal(last()[1], 'off');
  strict.equal(last()[13], left);
  await cmds.toggleLeft();
  strict.equal(last()[0], 'quit');
  await cmds.toggleLeft();
  strict.equal(last()[13], left);
  await toggle();
  strict.equal(last()[1], right);
  stub.window.tabGroups.all = [];
  await ping();
  strict.equal(last()[2], center);
  await cmds.chooseLeft();
  strict.equal(last()[0], 'hide');
  view.visible = false;
  const replacement = 'sample/penguin.gif',
    changed = right;
  await event({ action: 'apply', target: 'left', id: replacement });
  strict.equal(last()[13], changed);
  strict.equal(last()[1], right);
  strict.equal(last()[2], center);
  await event({ action: 'tune', key: 'leftPlacement', value: 'editor' });
  strict.equal(last()[18], 'explorer');
  await event({ action: 'tune', key: 'leftPlacement', value: 'invalid' });
  strict.equal(last()[18], 'explorer');
  await event({ action: 'tune', key: 'leftPlacement', value: 'explorer' });
  strict.equal(last()[18], 'explorer');
  await event({ action: 'tune', key: 'leftOpacity', value: 50 });
  strict.equal(last()[15], '127');
  await event({ action: 'tune', key: 'leftSize', value: 999 });
  strict.equal(last()[14], '320');
  await event({ action: 'tune', key: 'leftDimOnHover', value: false });
  strict.equal(last()[16], '0');
  await event({ action: 'apply', target: 'left', id: 'off' });
  strict.equal(last()[13], 'off');
  strict.equal(last()[2], center);
  strict.equal(last()[1], right);
  strict.equal(choices.leftSticker, replacement);
  await cmds.toggleLeft();
  strict.equal(last()[13], changed);
  strict.deepEqual(last().slice(14), ['320', '127', '0', '0', 'explorer']);
  console.log(
    'PASS. Fixed anchors, legacy positions ignored, defaults, left alone, right alone, both hidden, menu, tuning and persistence.'
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    ctx.subscriptions.forEach((d) => d?.dispose?.());
    if (path.dirname(files) === output) fs.rmSync(files, { recursive: true, maxRetries: 3 });
  });
