const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('./coverage.fixture');

test.skip(!!process.env.E2E_BASE_URL, 'Exercises the locally built file without contacting a deployment.');

async function addLocalPreset(page) {
  const marker = 'Private preset test';
  expect(await page.evaluate(name => createCustomProfile(name), marker)).toBe(true);
  await expect(page.locator('#profiles')).toContainText(marker);
  return marker;
}

async function expectNoExport(page, message) {
  const downloads = [];
  page.on('download', item => downloads.push(item));
  await page.evaluate(() => {
    window.exportLinksClicked = 0;
    document.addEventListener('click', event => {
      if (event.target.closest('a[download]')) window.exportLinksClicked++;
    }, true);
  });
  await page.locator('#downloadFooterBtn').click();
  await expect(page.locator('#toast.error')).toContainText(message);
  expect(await page.evaluate(() => window.exportLinksClicked)).toBe(0);
  expect(downloads).toEqual([]);
}

test('downloaded HTML opens on its own with working controls and no source tree', async ({ page }, testInfo) => {
  await page.goto('./?note=fixture#fragment');
  const marker = await addLocalPreset(page);
  const pending = page.waitForEvent('download');
  await page.locator('#downloadFooterBtn').click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('spartan-orion-screener.html');
  const file = testInfo.outputPath('standalone.html');
  await download.saveAs(file);
  const bytes = await readFile(file);
  expect(bytes.includes(marker)).toBe(false);
  expect(bytes.equals(await readFile(path.join(__dirname, '../index.html')))).toBe(true);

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
  await page.keyboard.press('Escape');
  await addLocalPreset(page);
  await expectNoExport(page, 'copy the original HTML file');
  expect(errors).toEqual([]);
});

for (const failure of ['network failure', 'wrong content type', 'unrelated HTML', 'redirect']) {
  test('no standalone download on ' + failure, async ({ page }) => {
    await page.goto('./?note=fixture#fragment');
    await addLocalPreset(page);
    const body = failure === 'wrong content type'
      ? await readFile(path.join(__dirname, '../index.html'))
      : '<!DOCTYPE html><html><meta name="application-name" content="Spartan Orion Screener"><title>Unavailable</title></html>';
    const requests = [];
    await page.route('**/index.html*', route => {
      requests.push(new URL(route.request().url()));
      if (failure === 'network failure') return route.abort();
      if (failure === 'redirect') return route.fulfill({ status: 302, headers: { Location: './' } });
      return route.fulfill({
        contentType: failure === 'wrong content type' ? 'text/plain' : 'text/html',
        body,
      });
    });
    await expectNoExport(page, 'Retry from the hosted app');
    expect(requests.map(url => [url.search, url.hash])).toEqual([['', '']]);
  });
}
