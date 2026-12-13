const { test, expect } = require('./coverage.fixture');

test.skip(!!process.env.E2E_BASE_URL, 'Deterministic Binance breakout fixture');

test('market activity and closed-candle triggers are separate, without extra Binance requests', async ({ page }) => {
  const baseAssets = ['UP', 'DOWN', 'WICK', 'THIN', 'GAP'];
  const step = 300000;
  const cutoff = Date.UTC(2025, 0, 1);
  const requests = [];
  await page.route('https://fapi.binance.com/fapi/v1/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    requests.push(pathname.split('/').pop());
    if (pathname.endsWith('/time')) return route.fulfill({ json: { serverTime: cutoff + 1000 } });
    if (pathname.endsWith('/exchangeInfo')) return route.fulfill({ json: { symbols: baseAssets.map(baseAsset => ({
      baseAsset, symbol: baseAsset + 'USDT', quoteAsset: 'USDT', marginAsset: 'USDT',
      status: 'TRADING', contractType: 'PERPETUAL',
    })) } });
    if (pathname.endsWith('/ticker/24hr')) return route.fulfill({ json: baseAssets.map(base => ({
      symbol: base + 'USDT', lastPrice: '100', quoteVolume: '2000000', priceChangePercent: '1', count: 100000,
    })) });
    expect(pathname).toBe('/fapi/v1/klines');
    expect(Object.fromEntries(searchParams)).toMatchObject({ interval: '5m', limit: '48', endTime: String(cutoff - 1) });
    const base = searchParams.get('symbol').replace(/USDT$/, '');
    const json = Array.from({ length: 48 }, (_, index) => {
      const t = cutoff - (48 - index) * step;
      return [t, '100', '104', '96', '100', '5', t + step - 1, '100', 600];
    });
    const bar = json.at(-1);
    bar[7] = base === 'THIN' ? '149' : '150';
    if (base === 'DOWN') { bar[3] = '94'; bar[4] = '95'; }
    else { bar[2] = '106'; bar[4] = base === 'WICK' ? '104' : '105'; }
    if (base === 'GAP') json.splice(-13, 1);
    return route.fulfill({ json });
  });
  await page.goto('./');
  const scan = page.locator('#scanBtn');
  await scan.click();
  await expect(page.locator('#heroStatusTitle')).toHaveText('5 markets found');
  await expect(page.locator('#resultsCount')).toHaveText('5 active markets · 2 triggers');
  const triggers = [];
  for (const body of [
    { base: 'UP', text: 'Trigger detected: 5m breakout up · 1.50× volume' },
    { base: 'DOWN', text: 'Trigger detected: 5m breakout down · 1.50× volume' },
    { base: 'WICK', text: 'No trigger detected' },
    { base: 'THIN', text: 'No trigger detected' },
    { base: 'GAP', text: 'Trigger unavailable' },
  ]) {
    const row = page.locator('.pick-card').filter({ has: page.getByText(body.base + '/USDT', { exact: true }) });
    await expect(row.locator('.market-signal')).toContainText('Active market');
    const status = row.locator('.trigger-state');
    await expect(status).toHaveText(body.text);
    triggers.push(status);
  }
  const counts = ['24hr', 'exchangeInfo', 'time', ...baseAssets.map(() => 'klines')].sort();
  expect([...requests].sort()).toEqual(counts);
  await scan.click();
  await expect(scan).toBeEnabled();
  await expect(page.locator('#resultsCount')).toHaveText('5 active markets · 2 triggers');
  expect([...requests].sort()).toEqual(counts);

  await page.setViewportSize({ width: 375, height: 812 });
  for (const status of triggers) {
    await expect(status).toBeVisible();
    expect(await status.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
