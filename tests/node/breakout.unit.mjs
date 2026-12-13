import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const step = 300000;
const cutoff = Date.UTC(2025, 0, 1);
const source = await readFile(new URL('../../src/scripts/screener.js', import.meta.url), 'utf8');
const parse = vm.runInNewContext(source + '\nparseBinanceScanPick', { BINANCE_CANDLE_MS: step });
const rows = () => Array.from({ length: 48 }, (_, index) => {
  const t = cutoff - (48 - index) * step;
  return [t, '100', '104', '96', '100', '1000', t + step - 1, '100', 600];
});
const pick = candles => parse({ baseAsset: 'TEST' },
  { lastPrice: '106', quoteVolume: '2000000', priceChangePercent: '5' }, candles, cutoff);
const trigger = candles => structuredClone(pick(candles).breakout);

test('close breakouts detect both directions and include the exact volume threshold', () => {
  const up = rows();
  up.at(-1)[2] = '106';
  up.at(-1)[4] = '105';
  up.at(-1)[7] = '150';
  assert.deepEqual(trigger(up), { status: 'detected', direction: 'up', volumeMultiple: 1.5 });
  const down = rows();
  down.at(-1)[3] = '94';
  down.at(-1)[4] = '95';
  down.at(-1)[7] = '200';
  assert.deepEqual(trigger(down), { status: 'detected', direction: 'down', volumeMultiple: 2 });
});

test('a wick, boundary touch, low volume or an unfinished candle cannot trigger', () => {
  const data = rows();
  data.at(-1)[2] = '108';
  data.at(-1)[7] = '200';
  assert.equal(trigger(data).status, 'none');
  data.at(-1)[4] = '104';
  assert.equal(trigger(data).status, 'none');
  data.at(-1)[4] = '105';
  data.at(-1)[7] = '149.99';
  data.push([cutoff, '105', '120', '103', '110', '20000', cutoff + step - 1, '10000', 600]);
  assert.equal(trigger(data).status, 'none');
});

test('median and price range use exactly the preceding 20, independent of order and older outliers', () => {
  const data = rows();
  data.at(-22)[2] = '200';
  data.at(-22)[7] = '2000';
  data.slice(-11, -1).forEach(bar => { bar[7] = '200'; });
  data.at(-1)[2] = '106';
  data.at(-1)[4] = '105';
  data.at(-1)[7] = '225'; // 1.5 × median(10 × 100, 10 × 200).
  assert.deepEqual(trigger(data.reverse()), { status: 'detected', direction: 'up', volumeMultiple: 1.5 });
});

test('gaps or unusable quote volume leave ranking metrics intact and the trigger unavailable', () => {
  const gap = rows();
  gap.splice(-12, 1);
  for (const data of [gap, ...[undefined, null, '', '  ', '30oops', -1].map(value => {
    const invalid = rows();
    invalid.at(-1)[7] = value;
    return invalid;
  }), rows().map(bar => { bar[7] = '0'; return bar; })]) {
    assert.equal(pick(data).ticks5m, 600);
    assert.equal(pick(data).volatility15m, (104 / 96 - 1) * 100);
    assert.equal(trigger(data).status, 'unavailable');
  }
});
