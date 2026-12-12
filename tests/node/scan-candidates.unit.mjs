import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../../src/scripts/screener.js', import.meta.url), 'utf8');
const { activeBinanceMarkets, filterBinanceScanCandidates } =
  vm.runInNewContext(source + '\n;({ activeBinanceMarkets, filterBinanceScanCandidates })');
const market = baseAsset => ({ baseAsset, symbol: baseAsset + 'USDT', status: 'TRADING',
  contractType: 'PERPETUAL', marginAsset: 'USDT', quoteAsset: 'USDT' });
const filters = { excludeSymbols: ['BTC'], includeSymbols: ['AAA', 'BBB', 'CCC', 'BTC'], minVolume: 100, maxVolume: 200, minTicks5m: 5 };
const ticker = quoteVolume => ({ lastPrice: '1', priceChangePercent: '0', quoteVolume, count: '5' });

test('the universe ignores inactive or inconsistent entries before deduplication', () => {
  const a = market('AAA');
  const markets = activeBinanceMarkets([null, { ...a, status: 'PENDING' }, a, { ...a }, { ...market('BBB'), symbol: 'AAAUSDT' }]);
  assert.equal(markets.length, 1);
  assert.equal(markets[0], a);
});

test('only requested markets with missing tickers count as missing; volume limits are inclusive', () => {
  const markets = ['BTC', 'OUT', 'AAA', 'BBB', 'CCC'].map(market);
  const bySymbol = new Map([['AAAUSDT', ticker(100)], ['BBBUSDT', ticker(200)]]);
  const { candidates, missing } = filterBinanceScanCandidates(markets, bySymbol, filters);
  assert.deepEqual(Array.from(candidates, x => x.baseAsset), ['AAA', 'BBB']);
  assert.equal(missing, 1);
});

test('an entirely missing ticker set fails; a valid set filtered down to zero is a valid scan', () => {
  const markets = [market('AAA')];
  assert.throws(() => filterBinanceScanCandidates(markets, new Map(), filters), /incomplete market data/);
  const result = filterBinanceScanCandidates(markets, new Map([['AAAUSDT', ticker(99)]]), filters);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.missing, 0);
});
