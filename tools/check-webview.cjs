'use strict';

const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { preview } = require('./preview.cjs');
const output = path.resolve(__dirname, '../.build');
const screenshots = process.argv.includes('--screenshots');

async function checkDuplicateStickers(page) {
  await page.evaluate(async () => {
    const next = new Promise((resolve) =>
      window.addEventListener('message', (e) => resolve(e.data), { once: true })
    );
    window.acquireVsCodeApi().postMessage({ action: 'refresh' });
    const catalog = await next;
    const gif = catalog.entries.find((entry) => entry.motion);
    const png = catalog.entries.find((entry) => !entry.motion);
    const copy = { ...gif, id: 'user/Dance.gif', name: 'Dance', user: true };
    catalog.entries.push(copy, { ...png, id: 'user/Copy.png', name: 'Copy', user: true });
    Object.assign(catalog.settings, { corner: copy.id, center: png.id, left: gif.id, leftShown: true });
    window.dispatchEvent(new MessageEvent('message', { data: catalog }));
  });
  for (const scope of ['active', 'mine', 'all']) {
    await page.locator('#packScope').selectOption(scope);
    const [, still, animated] = await page.locator('#coverStats b').allTextContents();
    assert.deepEqual([still, animated], ['1', '1'], scope);
    const names = await page.locator('#fileList').evaluate((list) => list.lastChild.textContent);
    assert.ok(names.startsWith('Dance'), names);
    assert.ok(!names.includes('Copy'), names);
    assert.equal(await page.locator('#coverCorner').getAttribute('alt'), 'Dance');
    assert.ok(await page.locator('#sidebarPic').isVisible());
  }
}

async function checkExportRetry(page, zh) {
  const note = require('../extension/l10n/host.' + (zh ? 'zh' : 'en') + '.json').checkExport;
  await page.evaluate(() => {
    const api = window.acquireVsCodeApi();
    const post = api.postMessage;
    api.postMessage = (message) => {
      if (message.action !== 'transfer') return post(message);
      const retry = !!window.lastExport;
      window.lastExport = structuredClone(message);
      if (retry) post(message);
    };
  });
  const click = (selector) => page.locator(selector).click();
  await click('[data-page="palette"]');
  await page.locator('#hex').fill('#ABCDEF');
  await click('[data-page="share"]');
  await click('#doPack');
  const first = await page.evaluate(() => window.lastExport.snapshot);
  assert.deepEqual(Object.keys(first).sort(), ['folders', 'palette']);
  assert.equal(first.folders.rows[0].name, 'src');
  assert.ok(!JSON.stringify(first).includes('data:image'));
  assert.ok(!Object.values(first.palette.light).includes('#ABCDEF'));
  assert.ok(await page.locator('#doPack').isDisabled());
  await page.evaluate(async (note) => {
    const next = new Promise((resolve) =>
      window.addEventListener('message', (e) => resolve(e.data), { once: true })
    );
    window.acquireVsCodeApi().postMessage({ action: 'refresh' });
    const { settings, entries } = await next;
    const { folders, palette } = window.lastExport.snapshot;
    const src = entries.find((t) => !t.motion).src;
    const row = { ...folders.rows[0], name: 'backups', openSrc: src, closedSrc: src };
    const data = {
      action: 'transferResult',
      settings,
      note,
      error: true,
      reviewChanged: ['folders', 'palette'],
      folders: { ...folders, rows: [row] },
      palette: {
        ...palette,
        defaults: palette,
        edited: {},
        light: { ...palette.light, editor: '#AABBCC' },
      },
    };
    window.dispatchEvent(new MessageEvent('message', { data }));
  }, note);
  assert.equal(await page.locator('#shareNote').textContent(), note);
  assert.match(await page.locator('#fileList').textContent(), /backups/);
  assert.equal(await page.locator('#packName').inputValue(), 'Ocean Studio');
  assert.ok(await page.locator('#doPack').isEnabled());
  await click('#doPack');
  const retry = await page.evaluate(() => window.lastExport.snapshot);
  assert.equal(retry.folders.rows[0].name, 'backups');
  assert.equal(retry.palette.light.editor, '#AABBCC');
  assert.equal(retry.stickers, undefined);
  await page.waitForSelector('#doPack:enabled');
  await click('[data-page="palette"]');
  assert.equal(await page.locator('#hex').inputValue(), '#ABCDEF');
  await click('[data-page="share"]');
}

async function verify(browser, width, light, language) {
  const zh = language === 'zh-tw';
  const viewport = { width, height: 880 };
  const page = await browser.newPage({ viewport, deviceScaleFactor: width === 1180 ? 1.5 : 1 });
  page.setDefaultTimeout(4000);
  const issues = [];
  page.on('pageerror', (error) => {
    console.error(error);
    issues.push(error.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') issues.push(msg.text().slice(0, 200));
  });
  await page.route('**/*', (r) => {
    issues.push(r.request().url().slice(0, 80));
    return r.abort();
  });
  const click = (selector) => page.locator(selector).click();
  const pressed = async (selector) =>
    assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'true');
  const tab = (name) => click('[data-page="' + name + '"]');
  async function capture(name) {
    await page.evaluate(() =>
      Promise.all(
        [...document.images]
          .filter((i) => i.getAttribute('src') && i.offsetWidth)
          .map((img) => {
            img.loading = 'eager';
            return img.decode();
          })
      )
    );
    const overflow = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      return [...document.querySelectorAll('button, input, main, section, aside, nav, .surface')]
        .filter((el) => el.getBoundingClientRect().right > width + 1)
        .map((el) => el.id || el.className || el.tagName);
    });
    const dest = path.join(output, `${language}-${width}-${name}.png`);
    await page.screenshot({ path: dest, fullPage: true, animations: 'disabled' });
    assert.deepEqual(overflow, [], `${name} ${width} elements outside viewport: ${overflow.join(',')}`);
    if (screenshots && !zh && width === 1180 && (!light || name === 'gallery')) {
      const suffix = light ? '-light' : '';
      fs.copyFileSync(dest, path.resolve(__dirname, '../docs/' + name + suffix + '.png'));
    }
  }

  // Provide a secure origin for WebCodecs without connecting to a server.
  const url = 'https://gallery.test/';
  await page.route(url, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(url);
  const checkDecoder = width === 1180 && !light && !zh;
  if (checkDecoder) {
    assert.ok(await page.evaluate(() => !!window.ImageDecoder));
    await page.evaluate(() => {
      const read = window.fetch.bind(window);
      const close = ImageDecoder.prototype.close;
      window.previewStats = { reads: 0, releases: 0 };
      window.fetch = (...args) => {
        window.previewStats.reads++;
        return read(...args);
      };
      ImageDecoder.prototype.close = function () {
        window.previewStats.releases++;
        return close.call(this);
      };
    });
  }
  await page.setContent(preview({ light, demo: false, language }));
  assert.equal(await page.locator('html').getAttribute('lang'), zh ? 'zh-Hant' : 'en');
  const applied = () =>
    page.waitForFunction(
      (label) => document.getElementById('apply').textContent.includes(label),
      zh ? '已選' : 'Set for'
    );
  await page.waitForSelector('#large img, #large canvas');
  await pressed('[data-pos="corner"]');
  await capture('gallery');
  if (checkDecoder) {
    await page.waitForSelector('#large canvas');
    await page.evaluate(() => (window.firstCanvas = document.querySelector('#large canvas')));
    await tab('palette');
    await page.waitForFunction(() => window.previewStats.releases === 1, null, { timeout: 9000 });
    await tab('gallery');
    await page.waitForFunction(() => {
      const canvas = document.querySelector('#large canvas');
      return canvas && canvas !== window.firstCanvas;
    });
    assert.deepEqual(await page.evaluate(() => window.previewStats), { reads: 1, releases: 1 });
  }
  await click('#focusMode');
  await pressed('#focusMode');
  await click('#focusMode');
  await click('[data-filter="mine"]');
  assert.equal(await page.locator('.tile[data-id]:visible').count(), 0);
  assert.equal(await page.locator('#apply').isEnabled(), false);
  assert.equal(await page.locator('#large').evaluate((el) => el.childElementCount), 0);
  await click('#reset');
  await page.locator('#query').fill(zh ? '鯨魚' : 'Whale');
  assert.equal(await page.locator('.tile[data-id]:visible').count(), 1);
  await click('#apply');
  await applied();
  await click('[data-pos="center"]');
  await pressed('[data-pos="center"]');
  await click('#hide');
  await page.waitForSelector('#hide', { state: 'hidden' });
  await click('#apply');
  await applied();
  await click('[data-pos="corner"]');
  await click('[data-filter="motion"]');
  await click('#apply');
  await applied();
  await click('[data-pos="left"]');
  await pressed('[data-pos="left"]');
  await tab('palette');
  const preset = zh ? (light ? '薄荷' : '薰衣草') : light ? 'Mint' : 'Lavender';
  await click('[data-scheme="' + preset + '"]');
  await capture('palette');
  await page.locator('#hex').fill('bad');
  assert.equal(await page.locator('#paletteApply').isDisabled(), true);
  await page.locator('#hex').fill(light ? '#F2FCF5' : '#221F38');
  await click('#paletteApply');
  await page.waitForSelector('#paletteApply:enabled');
  await tab('folders');
  await click('#addRule');
  await page.locator('#ruleName').fill('src/docs');
  assert.equal(await page.locator('#saveRule').isDisabled(), true);
  await page.locator('#ruleName').fill('src');
  await click('#saveRule');
  await page.waitForSelector('.savedRule');
  await capture('folders');
  await tab('share');
  await page.locator('#packName').fill('Ocean Studio');
  await page.locator('#packName').blur();
  await capture('preview');
  if (width === 1180 && !light) await checkDuplicateStickers(page);
  await click('[data-part-key="stickers"]');
  assert.ok(await page.locator('#coverCenter').isHidden());
  if (width === 1180 && light) await checkExportRetry(page, zh);
  await click('[data-transfer="read"]');
  assert.ok(await page.locator('#doPack').isHidden());
  await tab('gallery');
  assert.deepEqual(issues, []);
  await page.close();
  console.log('PASS ' + language + ' webview at ' + width + 'px (' + (light ? 'light' : 'dark') + ')');
}

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, light] of [
      [1180, true],
      [1180, false],
      [760, true],
      [460, false],
      [320, true],
    ])
      for (const language of ['en', 'zh-tw']) await verify(browser, width, light, language);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
