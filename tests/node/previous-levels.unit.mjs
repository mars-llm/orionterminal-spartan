import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const scripts = await Promise.all(['market-cache', 'chart-data'].map(name =>
  readFile(new URL('../../src/scripts/' + name + '.js', import.meta.url), 'utf8')));
const midnight = Date.parse('2024-03-01T00:00:00Z');
const hour = 3600;
const source = { id: 'binance-futures' };
const bar = (time, high) => ({ time, high, low: high - 1 });
const rowsToPrices = levels => Array.from(levels, level => [level.type, level.price]);
const prices = high => [['resistance', high], ['support', high - 1]];

function harness(start = midnight) {
  const clock = { now: start };
  const app = vm.createContext({ Date: { now: () => clock.now }, AbortController, setTimeout, clearTimeout,
    throwIfRequestAborted: signal => signal?.throwIfAborted() });
  vm.runInContext(scripts.join('\n'), app);
  return { app, clock };
}

for (const [interval, lastOpen] of [
  ['15m', '2024-02-29T23:45:00Z'], ['1h', '2024-02-29T23:00:00Z'],
  ['4h', '2024-02-29T20:00:00Z'], ['1d', '2024-02-29T00:00:00Z'],
]) {
  test(interval + ' levels select the exact prior UTC bucket with or without a live candle', async () => {
    const { app } = harness();
    const target = Date.parse(lastOpen) / 1000;
    const current = midnight / 1000;
    const stale = bar(target - (current - target), 10);
    const exact = bar(target, 20);
    const live = bar(current, 30);
    let requests = 0;
    app.fetchCandlesFromSource = () => { requests++; return []; };
    async function levels(candles) {
      return rowsToPrices(await app.fetchSRLevels('AAA/USDT', interval, null, source,
        { requestedAt: midnight, candles }));
    }
    for (const rows of [[exact], [stale, exact], [stale, exact, live]]) {
      assert.deepEqual(await levels(rows), prices(20));
    }
    for (const rows of [[], [stale], [live], [stale, bar(target + 1, 25), live]]) {
      assert.deepEqual(await levels(rows), []);
    }
    assert.equal(requests, 0);
  });
}

test('a same-source chart cache entry sampled before close is not proof of the finalized high/low', async () => {
  const { app, clock } = harness(midnight - 1);
  const target = midnight / 1000 - hour;
  const calls = [];
  app.fetchCandlesFromSource = async (id, symbol, base, interval, limit) => {
    calls.push([id, interval, limit]);
    if (limit === 100) {
      clock.now = midnight + 1; // The chart response arrives after the rollover.
      return [bar(target - hour, 10), bar(target, 20)];
    }
    return [bar(target - hour, 10), bar(target, 29)];
  };
  const fresh = await app.fetchChartCandlesFromFallbacks('AAA/USDT', '1h', 100);
  const cached = await app.fetchChartCandlesFromFallbacks('AAA/USDT', '1h', 100);
  assert.equal(fresh.cached, false);
  assert.equal(cached.cached, true);
  for (const chart of [fresh, cached]) {
    const levels = await app.fetchSRLevels('AAA/USDT', '1h', null, chart.source, chart);
    assert.deepEqual(rowsToPrices(levels), prices(29));
  }
  assert.deepEqual(calls, [[source.id, '1h', 100], [source.id, '1h', 3]]);
});

test('a pre-rollover level cache entry cannot survive the rollover even within its ordinary TTL', async () => {
  const { app, clock } = harness(midnight - 1);
  const target = midnight / 1000 - hour;
  let calls = 0;
  app.fetchCandlesFromSource = () => {
    calls++;
    return [bar(target - hour, 10), bar(target, 20)];
  };
  const load = async () => rowsToPrices(await app.fetchSRLevels('AAA/USDT', '1h', null, source));
  assert.deepEqual(await load(), prices(10));
  assert.deepEqual(await load(), prices(10));
  clock.now = midnight;
  assert.deepEqual(await load(), prices(20));
  assert.deepEqual(await load(), prices(20));
  assert.equal(calls, 2);
});

test('a pre-rollover response does not satisfy or overwrite a post-rollover request', async () => {
  const { app, clock } = harness(midnight - 1);
  const target = midnight / 1000 - hour;
  let started, complete;
  const pending = new Promise(resolve => { started = resolve; });
  let calls = 0;
  app.fetchCandlesFromSource = () => {
    if (++calls === 1) {
      started();
      return new Promise(resolve => { complete = resolve; });
    }
    return [bar(target, 29)];
  };
  const load = async () => rowsToPrices(await app.fetchSRLevels('AAA/USDT', '1h', null, source));
  const first = load();
  await pending;
  clock.now = midnight;
  assert.deepEqual(await load(), prices(29));
  complete([bar(target - hour, 10), bar(target, 20)]);
  assert.deepEqual(await first, []);
  assert.deepEqual(await load(), prices(29));
  assert.equal(calls, 2);
});
