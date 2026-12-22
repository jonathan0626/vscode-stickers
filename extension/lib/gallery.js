'use strict';

const { ns } = require('./host-settings');
const { renderWebview } = require('./webview');

function createGallery(
  { api, ctx, lib, art, palette, settings, catalog, transfer, source },
  { onVisibility, onMessage }
) {
  let panel;
  let lastSettings;
  let closed = false;
  let pending;

  function send(action, extra = {}) {
    if (!panel) return;
    // An import can open a new panel and select an image before its script runs.
    // Retain only the latest snapshot for each command until the initial handshake.
    if (pending) {
      pending.delete(action);
      pending.set(action, extra);
      return;
    }
    const current = settings.choices();
    const signature = JSON.stringify(current);
    if (action === 'settings' && signature === lastSettings) return;
    lastSettings = signature;
    // The panel may close before VS Code accepts a pending message.
    void panel.webview.postMessage({ action, settings: current, ...extra }).then(undefined, () => {});
  }

  function ready() {
    const queued = pending;
    pending = undefined;
    if (queued) {
      for (const [action, extra] of queued) send(action, extra);
    }
    send('settings');
  }

  function appearance(sections = ['palette', 'folders']) {
    const data = {};
    if (sections.includes('palette')) data.palette = palette.summary();
    if (sections.includes('folders')) data.folders = art.viewState(panel.webview);
    return data;
  }

  function images() {
    return { entries: catalog.entries(panel.webview), bad: lib.bad.slice(0, 4) };
  }

  function open(target = 'corner', page = 'gallery', shareMode = 'save') {
    if (closed) return;
    if (panel) {
      panel.reveal(api.ViewColumn.Active);
      send('open', { target, page, shareMode, ...appearance() });
      return;
    }
    const current = api.window.createWebviewPanel(
      ns + '.gallery',
      'vscode-stickers',
      api.ViewColumn.Active,
      {
        enableScripts: true,
        enableCommandUris: false,
        retainContextWhenHidden: true,
        localResourceRoots: [
          api.Uri.joinPath(ctx.extensionUri, 'media'),
          api.Uri.file(lib.dir),
          api.Uri.file(art.directory),
        ],
      }
    );
    panel = current;
    pending = new Map();
    current.onDidDispose(() => {
      if (current !== panel) return;
      panel = undefined;
      pending = undefined;
      lastSettings = undefined;
      transfer.dispose();
      onVisibility();
    });
    current.onDidChangeViewState(() => {
      if (panel !== current) return;
      onVisibility();
      if (current.visible) send('settings');
    });
    current.webview.onDidReceiveMessage((message) => {
      if (!message || typeof message.action !== 'string' || panel !== current) return;
      if (!current.active && message.action !== 'ready') return;
      // The session check also applies after awaiting file pickers or settings updates.
      return onMessage(message, () => panel === current);
    });
    try {
      current.iconPath = api.Uri.joinPath(ctx.extensionUri, 'media', 'whale.png');
      current.webview.html = renderWebview(ctx.extensionPath, current.webview.cspSource, {
        initial: target,
        settings: settings.choices(),
        page,
        shareMode,
        variant: source,
        canUndo: transfer.canUndo(),
        ...images(),
        ...appearance(),
      });
    } catch (error) {
      current.dispose();
      throw error;
    }
    onVisibility();
  }

  return {
    open,
    send,
    ready,
    appearance,
    images,
    get visible() {
      return !!panel?.visible;
    },
    get exists() {
      return !!panel;
    },
    dispose() {
      closed = true;
      panel?.dispose();
      panel = undefined;
    },
  };
}

module.exports = { createGallery };
