const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('./coverage.fixture');

test('downloaded HTML opens on its own with working controls and no source tree', async ({ page }, testInfo) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Exercises the locally built file without contacting a deployment.');
  await page.goto('./');
  const pending = page.waitForEvent('download');
  await page.locator('#downloadFooterBtn').click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('spartan-orion-screener.html');
  const file = testInfo.outputPath('standalone.html');
  await download.saveAs(file);
  expect((await readFile(file)).equals(await readFile(path.join(__dirname, '../index.html')))).toBe(true);

  const url = pathToFileURL(file).href;
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  // Only the exported file may load; optional fonts and sibling assets stay unavailable.
  await page.route('**/*', route => route.request().url() === url ? route.continue() : route.abort());
  await page.goto(url);
  await expect(page.locator('#scanBtn')).toBeEnabled();
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#settingsModal')).toBeVisible();
  await expect(page.locator('.proxy-item-top').first()).toHaveCSS('display', 'flex');
  expect(errors).toEqual([]);
});
