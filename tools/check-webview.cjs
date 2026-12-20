'use strict';

const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { preview } = require('./preview.cjs');
const output = path.resolve(__dirname, '../.build');
const screenshots = process.argv.includes('--screenshots');

async function verify(browser, width, light) {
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
    const dest = path.join(output, `${width}-${name}.png`);
    await page.screenshot({ path: dest, fullPage: true, animations: 'disabled' });
    assert.deepEqual(overflow, [], `${name} ${width} elements outside viewport: ${overflow.join(',')}`);
    if (screenshots && width === 1180 && (!light || name === 'gallery')) {
      const suffix = light ? '-light' : '';
      fs.copyFileSync(dest, path.resolve(__dirname, '../docs/' + name + suffix + '.png'));
    }
  }

  await page.setContent(preview({ light, demo: false }));
  await page.waitForSelector('#large img, #large canvas');
  await pressed('[data-pos="corner"]');
  await capture('gallery');
  await click('#focusMode');
  await pressed('#focusMode');
  await click('#focusMode');
  await click('[data-filter="mine"]');
  assert.equal(await page.locator('.tile[data-id]:visible').count(), 0);
  assert.equal(await page.locator('#apply').isEnabled(), false);
  assert.equal(await page.locator('#large').evaluate((el) => el.childElementCount), 0);
  await click('#reset');
  await page.locator('#query').fill('鯨魚');
  assert.equal(await page.locator('.tile[data-id]:visible').count(), 1);
  await click('#apply');
  await page.waitForFunction(() => document.getElementById('apply').textContent.includes('已選'));
  await click('[data-pos="center"]');
  await pressed('[data-pos="center"]');
  await click('#hide');
  await page.waitForSelector('#hide', { state: 'hidden' });
  await click('#apply');
  await page.waitForFunction(() => document.getElementById('apply').textContent.includes('已選'));
  await click('[data-pos="corner"]');
  await click('[data-filter="motion"]');
  await click('#apply');
  await page.waitForFunction(() => document.getElementById('apply').textContent.includes('已選'));
  await click('[data-pos="left"]');
  await pressed('[data-pos="left"]');
  await tab('palette');
  await click('[data-scheme="' + (light ? '薄荷' : '薰衣草') + '"]');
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
  await click('[data-part-key="stickers"]');
  assert.ok(await page.locator('#coverCenter').isHidden());
  await click('[data-transfer="read"]');
  assert.ok(await page.locator('#doPack').isHidden());
  await tab('gallery');
  assert.deepEqual(issues, []);
  await page.close();
  console.log('PASS Webview at ' + width + 'px (' + (light ? 'light' : 'dark') + ')');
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
      await verify(browser, width, light);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
