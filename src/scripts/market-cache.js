    // =============================================================================
    // Data Cache (TTL-based)
    // =============================================================================

    const dataCache = new Map();
    const CACHE_TTL = 60000; // 1 minute cache for kline data

    function getCachedEntry(key) {
      var cached = dataCache.get(key);
      if (!cached) return null;
      if (Date.now() - cached.timestamp > CACHE_TTL) {
        dataCache.delete(key);
        return null;
      }
      return cached;
    }

    function getCachedData(key) {
      var cached = getCachedEntry(key);
      return cached ? cached.data : null;
    }

    function setCachedData(key, data, meta) {
      dataCache.set(key, { data: data, meta: meta || null, timestamp: Date.now() });
    }

    const pendingMarketRequests = new Map();

    function shareMarketRequest(key, signal, load) {
      throwIfRequestAborted(signal);
      var entry = pendingMarketRequests.get(key);
      if (!entry || entry.controller.signal.aborted) {
        entry = { controller: new AbortController(), users: 0, settled: false, abortTimer: null };
        pendingMarketRequests.set(key, entry);
        entry.promise = Promise.resolve().then(function() {
          if (!entry.users) entry.controller.abort();
          throwIfRequestAborted(entry.controller.signal);
          return load(entry.controller.signal);
        }).finally(function() {
          entry.settled = true;
          clearTimeout(entry.abortTimer);
          if (pendingMarketRequests.get(key) === entry) pendingMarketRequests.delete(key);
        });
      }
      clearTimeout(entry.abortTimer);
      entry.users += 1;
      return new Promise(function(resolve, reject) {
        var finished = false;
        function finish(callback, value) {
          if (finished) return;
          finished = true;
          if (signal) signal.removeEventListener('abort', abort);
          entry.users -= 1;
          if (!entry.users && !entry.settled) {
            // A preview resize/reopen can attach in this turn without restarting its request.
            entry.abortTimer = setTimeout(function() {
              if (!entry.users && !entry.settled) entry.controller.abort();
            }, 0);
          }
          callback(value);
        }
        function abort() {
          var error = new Error('Request aborted');
          error.name = 'AbortError';
          finish(reject, error);
        }
        if (signal) signal.addEventListener('abort', abort, { once: true });
        entry.promise.then(function(value) { finish(resolve, value); }, function(error) { finish(reject, error); });
      });
    }

    // =============================================================================
    // Chart Data Fetcher (Futures-first with Spot fallback)
    // =============================================================================

    const CHART_REGION_KEY = 'orion-region-restricted';
    const CHART_PROXY_STATUS_KEY = 'orion-chart-proxy-index';
    const COINBASE_GRANULARITY = {
      '1m': 60,
      '5m': 300,
      '15m': 900,
      '1h': 3600,
      '1d': 86400,
    };
    const KRAKEN_INTERVALS = {
      '1m': 1,
      '5m': 5,
      '15m': 15,
      '1h': 60,
      '4h': 240,
      '1d': 1440,
    };
    const KRAKEN_BASE_MAP = {
      BTC: 'XBT',
      DOGE: 'XDG',
    };
    const CHART_SOURCES = {
      'binance-futures': { id: 'binance-futures', label: 'Binance Futures', isSpot: false },
      'binance-futures-proxy': { id: 'binance-futures-proxy', label: 'Binance Futures', isSpot: false },
      'binance-spot': { id: 'binance-spot', label: 'Binance Spot', isSpot: true },
      'coinbase': { id: 'coinbase', label: 'Coinbase', isSpot: true },
      'kraken': { id: 'kraken', label: 'Kraken', isSpot: true },
    };
    const SPOT_FALLBACK_CHAIN = ['binance-spot', 'coinbase', 'kraken'];

    function getCleanSymbol(symbol) {
      return symbol.replace('/', '').toUpperCase();
    }

    function getBaseAsset(symbol) {
      var clean = getCleanSymbol(symbol);
      if (clean.endsWith('USDT')) {
        return clean.slice(0, -4);
      }
      if (symbol.indexOf('/') >= 0) {
        return symbol.split('/')[0].toUpperCase();
      }
      return clean;
    }

    function isRegionRestricted() {
      try {
        var raw = sessionStorage.getItem(CHART_REGION_KEY);
        if (!raw) return false;
        var parsed = JSON.parse(raw);
        return !!(parsed && parsed.restricted);
      } catch (e) {
        return false;
      }
    }

    function markRegionRestricted() {
      try {
        sessionStorage.setItem(CHART_REGION_KEY, JSON.stringify({
          restricted: true,
          timestamp: Date.now(),
        }));
      } catch (e) {
        // Ignore storage errors
      }
    }

    function getPreferredChartProxyIndex() {
      try {
        var stored = sessionStorage.getItem(CHART_PROXY_STATUS_KEY);
        if (stored === null || stored === undefined) return -1;
        var index = parseInt(stored, 10);
        if (Number.isFinite(index)) return index;
      } catch (e) {
        // Ignore storage errors
      }
      return -1;
    }

    function setPreferredChartProxyIndex(index) {
      try {
        sessionStorage.setItem(CHART_PROXY_STATUS_KEY, String(index));
      } catch (e) {
        // Ignore storage errors
      }
    }

    function getChartCacheKey(sourceId, cleanSymbol, timeframe, limit) {
      var cacheSource = sourceId === 'binance-futures-proxy' ? 'binance-futures' : sourceId;
      return cacheSource + '-' + cleanSymbol + '-' + timeframe + '-' + limit;
    }

    function getBinanceFuturesUrl(cleanSymbol, timeframe, limit) {
      return 'https://fapi.binance.com/fapi/v1/klines?symbol=' + cleanSymbol +
        '&interval=' + timeframe + '&limit=' + limit;
    }
