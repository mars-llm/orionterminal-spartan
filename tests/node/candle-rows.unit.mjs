import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../../src/scripts/candle-rows.js', import.meta.url), 'utf8');
const { normalizeBinanceCandles, normalizeCoinbaseCandles, normalizeKrakenCandles } =
  vm.runInNewContext(source + '\n;({ normalizeBinanceCandles, normalizeCoinbaseCandles, normalizeKrakenCandles })');

const bar = (time, volume) => ({ time, open: 2, high: 4, low: 1, close: 3, volume });

test('one malformed Binance row does not discard good rows; convert milliseconds to whole seconds', () => {
  const rows = [null, [], {}, ['1700000000999', '2', '4', '1', '3', '5'], [1000, 2, 1, 4, 3, 5]];
  assert.deepEqual(structuredClone(normalizeBinanceCandles(rows)), [bar(1700000000, 5)]);
});

test('Coinbase sorts before limiting and keeps the last valid duplicate', () => {
  const row = (time, volume) => [time, '1', '4', '2', '3', volume];
  const rows = [row(3, 1), row(2.5, 2), null, row(1, 3), row(2.5, 4), row(2.5, -1), row('', 9)];
  assert.deepEqual(structuredClone(normalizeCoinbaseCandles(rows, 2)), [bar(2.5, 4), bar(3, 1)]);
});

test('Kraken skips the pagination key, malformed rows and VWAP; volume may be zero', () => {
  const rows = [null, [1, 2, 4, 1, 3, '999'], [2, 2, 4, 1, 3, '999', '0']];
  assert.deepEqual(structuredClone(normalizeKrakenCandles({ last: '20', PAIR: rows }, 1)), [bar(2, 0)]);
});
