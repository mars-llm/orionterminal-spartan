const { test, expect } = require('./coverage.fixture');

test.skip(!!process.env.E2E_BASE_URL, 'Synthetic local scanner regressions');

const bases = ['ALPHA', 'BRAVO', 'CHARLIE'];
const step = 300000;
const cutoff = Date.UTC(2025, 0, 1);

async function setup(page, dailyBases) {
  const state = { dailyBases, daily: 0, clock: 0, info: 0, candles: [] };
  await page.route('https://fapi.binance.com/fapi/v1/**', async route => {
    const url = new URL(route.request().url());
    switch (url.pathname.split('/').pop()) {
      case 'exchangeInfo':
        state.info++;
        return route.fulfill({ json: { symbols: bases.map(baseAsset => ({
          baseAsset, symbol: baseAsset + 'USDT', quoteAsset: 'USDT', marginAsset: 'USDT',
          status: 'TRADING', contractType: 'PERPETUAL',
        })) } });
      case '24hr':
        state.daily++;
        return route.fulfill({ json: state.dailyBases.map(base => ({
          symbol: base + 'USDT', lastPrice: '100', quoteVolume: '2000000', priceChangePercent: '1', count: 100000,
        })) });
      case 'time':
        state.clock++;
        return route.fulfill({ json: { serverTime: cutoff + 1000 } });
      case 'klines': {
        const symbol = url.searchParams.get('symbol');
        const i = bases.indexOf(symbol.replace(/USDT$/, ''));
        state.candles.push(symbol);
        const rows = Array.from({ length: 48 }, (_, j) => {
          const time = cutoff - (48 - j) * step;
          return [time, 100, 101 + i, 100, 100, 20, time + step - 1, 2000, 612 - 6 * i];
        });
        return route.fulfill({ json: rows });
      }
      default:
        throw new Error('Unexpected request in scanner regression');
    }
  });
  await page.goto('./');
  await page.locator('#filtersBtn').click();
  return state;
}

test('result ranking is independent of arrival order and retains the most active pick at a one-result limit', async ({ page }) => {
  await setup(page, bases);
  const permutations = await page.evaluate(() => {
    // The old pairwise tolerances produced a cycle among these three picks.
    const rows = [0, 1, 2].map(i => ({
      symbol: ['ALPHA', 'BRAVO', 'CHARLIE'][i], ticks5m: 612 - i * 6, volatility15m: 1 + i, volume24h: 2000000,
    }));
    const sort = picks => sortPicks(picks).map(pick => pick.symbol);
    const cycle = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const ties = [
      { symbol: 'Y', ticks5m: 500, volatility15m: 1, volume24h: 100 },
      { symbol: 'A', ticks5m: 500, volatility15m: 1, volume24h: 100 },
      { symbol: 'V', ticks5m: 500, volatility15m: 1, volume24h: 101 },
      { symbol: 'M', ticks5m: 500, volatility15m: 1.001, volume24h: 99 },
    ];
    return { cycle: cycle.map(order => sort(order.map(i => rows[i]))), ties: [sort(ties), sort(ties.reverse())] };
  });
  for (const order of permutations.cycle) expect(order).toEqual(bases);
  for (const order of permutations.ties) expect(order).toEqual(['M', 'V', 'A', 'Y']);

  await page.locator('#maxResults').fill('1');
  await page.locator('#scanBtn').click();
  await expect(page.locator('#resultsList .symbol')).toHaveText(['ALPHA/USDT']);
});

for (const partial of [false, true]) {
  test(`an explicit retry refreshes the daily summary after a filter change exposes ${partial ? 'some' : 'all'} requested tickers missing`, async ({ page }) => {
    const state = await setup(page, ['ALPHA']);
    const scan = page.locator('#scanBtn');
    const symbols = page.locator('#resultsList .symbol');
    const only = page.locator('#includeSymbols');
    const counts = () => [state.daily, state.clock, state.info, state.candles.length];
    await only.fill('ALPHA');
    await scan.click();
    await expect(symbols).toHaveText(['ALPHA/USDT']);
    expect(counts()).toEqual([1, 1, 1, 1]);

    state.dailyBases = ['ALPHA', 'BRAVO'];
    await only.fill(partial ? 'ALPHA, BRAVO' : 'BRAVO');
    await scan.click();
    await expect(scan).toBeEnabled();
    if (partial) {
      await expect(page.locator('#coverageNotice')).toContainText('1 market tickers unavailable');
    } else {
      await expect(page.locator('#error')).toContainText('incomplete market data');
    }
    expect(counts()).toEqual([1, 1, 1, 1]); // No automatic refresh.

    await (partial ? scan : page.locator('#retryScanBtn')).click();
    await expect(symbols).toHaveText(partial ? ['ALPHA/USDT', 'BRAVO/USDT'] : ['BRAVO/USDT']);
    await expect(page.locator('#error')).toBeHidden();
    await expect(page.locator('#coverageNotice')).not.toContainText('unavailable');
    expect(counts()).toEqual([2, 2, 1, 2]);
    expect(state.candles).toEqual(['ALPHAUSDT', 'BRAVOUSDT']);
    expect(await page.evaluate(() => binanceScanRequestTimes.length)).toBe(7);
    await scan.click();
    await expect(scan).toBeEnabled();
    expect(counts()).toEqual([2, 2, 1, 2]); // The recovered summary is reusable.
  });
}
