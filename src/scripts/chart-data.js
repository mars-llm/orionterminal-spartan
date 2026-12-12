    async function fetchCandlesFromSource(sourceId, cleanSymbol, baseAsset, timeframe, limit, signal) {
      throwIfRequestAborted(signal);
      var source = CHART_SOURCES[sourceId];
      if (!source) throw new Error('Unknown source');

      if (sourceId === 'binance-futures') {
        var url = getBinanceFuturesUrl(cleanSymbol, timeframe, limit);
        var futuresData = await fetchJsonOrThrow(url, signal);
        return normalizeBinanceCandles(futuresData.data);
      }

      if (sourceId === 'binance-futures-proxy') {
        var proxyUrl = getBinanceFuturesUrl(cleanSymbol, timeframe, limit);
        var proxyData = await fetchJsonWithProxies(proxyUrl, signal, { forceEncode: true });
        return normalizeBinanceCandles(proxyData.data);
      }

      if (sourceId === 'binance-spot') {
        var spotUrl = 'https://data-api.binance.vision/api/v3/klines?symbol=' + cleanSymbol +
          '&interval=' + timeframe + '&limit=' + limit;
        var spotData = await fetchJsonOrThrow(spotUrl, signal);
        return normalizeBinanceCandles(spotData.data);
      }

      if (sourceId === 'coinbase') {
        var granularity = COINBASE_GRANULARITY[timeframe];
        if (!granularity) {
          throw new Error('Coinbase timeframe unsupported');
        }
        var product = baseAsset + '-USD';
        var coinbaseUrl = 'https://api.exchange.coinbase.com/products/' + product +
          '/candles?granularity=' + granularity;
        var coinbaseData = await fetchJsonOrThrow(coinbaseUrl, signal);
        return normalizeCoinbaseCandles(coinbaseData.data, limit);
      }

      if (sourceId === 'kraken') {
        var krakenInterval = KRAKEN_INTERVALS[timeframe];
        if (!krakenInterval) {
          throw new Error('Kraken timeframe unsupported');
        }
        var krakenBase = KRAKEN_BASE_MAP[baseAsset] || baseAsset;
        var krakenUrl = 'https://api.kraken.com/0/public/OHLC?pair=' + krakenBase +
          'USD&interval=' + krakenInterval;
        var krakenData = await fetchJsonWithProxies(krakenUrl, signal, { forceEncode: true });
        if (krakenData.data && Array.isArray(krakenData.data.error) && krakenData.data.error.length > 0) {
          var errMsg = krakenData.data.error.join(', ');
          var apiErr = new Error('Kraken ' + errMsg);
          apiErr.status = krakenData.response ? krakenData.response.status : 400;
          throw apiErr;
        }
        return normalizeKrakenCandles(krakenData.data.result, limit);
      }

      throw new Error('Unsupported source');
    }

    async function fetchChartCandlesFromFallbacks(symbol, timeframe, limit, signal) {
      throwIfRequestAborted(signal);
      var cleanSymbol = getCleanSymbol(symbol);
      var baseAsset = getBaseAsset(symbol);
      var lastErr = null;
      var regionRestricted = isRegionRestricted();

      function cachedSource(sourceId) {
        var cacheKey = getChartCacheKey(sourceId, cleanSymbol, timeframe, limit);
        var cached = getCachedEntry(cacheKey);
        if (cached && cached.data && cached.data.length > 0) {
          var cachedSourceId = sourceId;
          if (cached.meta && cached.meta.source) {
            cachedSourceId = cached.meta.source;
          }
          if (sourceId === 'binance-futures-proxy') {
            cachedSourceId = 'binance-futures-proxy';
          }
          return { candles: cached.data, source: CHART_SOURCES[cachedSourceId] || CHART_SOURCES[sourceId],
            cached: true, fetchedAt: cached.timestamp, requestedAt: cached.meta && cached.meta.requestedAt };
        }
        return null;
      }

      // Reuse fresh data before any source attempts or network-budget checks.
      var cacheSources = ['binance-futures', 'binance-futures-proxy'].concat(SPOT_FALLBACK_CHAIN);
      for (var cacheIndex = 0; cacheIndex < cacheSources.length; cacheIndex += 1) {
        var existing = cachedSource(cacheSources[cacheIndex]);
        if (existing) return existing;
      }

      async function trySource(sourceId) {
        throwIfRequestAborted(signal);
        var existing = cachedSource(sourceId);
        if (existing) return existing;
        var cacheKey = getChartCacheKey(sourceId, cleanSymbol, timeframe, limit);
        var requestedAt = Date.now();
        var candles = await fetchCandlesFromSource(sourceId, cleanSymbol, baseAsset, timeframe, limit, signal);
        throwIfRequestAborted(signal);
        if (!candles || candles.length === 0) {
          throw new Error('No data');
        }
        setCachedData(cacheKey, candles, { source: sourceId, requestedAt: requestedAt });
        return { candles: candles, source: CHART_SOURCES[sourceId], cached: false,
          fetchedAt: dataCache.get(cacheKey).timestamp, requestedAt: requestedAt };
      }

      if (!regionRestricted) {
        try {
          return await trySource('binance-futures');
        } catch (err) {
          throwIfRequestAborted(signal, err);
          if (err && err.name === 'MarketDataError') throw err;
          lastErr = err;
          if (err && (err.status === 451 || err.status === 403)) {
            markRegionRestricted();
            regionRestricted = true;
          }
        }
      }

      try {
        return await trySource('binance-futures-proxy');
      } catch (err) {
        throwIfRequestAborted(signal, err);
        if (err && err.name === 'MarketDataError') throw err;
        lastErr = err;
      }

      for (var i = 0; i < SPOT_FALLBACK_CHAIN.length; i += 1) {
        var sourceId = SPOT_FALLBACK_CHAIN[i];
        try {
          return await trySource(sourceId);
        } catch (err) {
          throwIfRequestAborted(signal, err);
          if (err && err.name === 'MarketDataError') throw err;
          lastErr = err;
        }
      }

      if (regionRestricted) {
        throw new Error('Chart not available in your region');
      }
      throw lastErr || new Error('Chart data not available');
    }

    async function fetchChartCandles(symbol, timeframe, limit, signal) {
      return shareMarketRequest('chart:' + getCleanSymbol(symbol) + ':' + timeframe + ':' + limit, signal, function(sharedSignal) {
        return fetchChartCandlesWithinBudget(symbol, timeframe, limit, sharedSignal);
      });
    }

    async function fetchChartCandlesWithinBudget(symbol, timeframe, limit, signal) {
      throwIfRequestAborted(signal);
      var controller = new AbortController();
      var didTimeout = false;
      var timeoutId = setTimeout(function() {
        didTimeout = true;
        controller.abort();
      }, CHART_FETCH_TIMEOUT_MS);
      var abortHandler = null;

      if (signal) {
        if (signal.aborted) controller.abort();
        abortHandler = function() { controller.abort(); };
        signal.addEventListener('abort', abortHandler);
      }

      try {
        return await fetchChartCandlesFromFallbacks(
          symbol,
          timeframe,
          limit,
          controller.signal
        );
      } catch (err) {
        if (signal && signal.aborted) {
          throwIfRequestAborted(signal, err);
        }
        if (didTimeout && err && err.name === 'AbortError') {
          var timeoutErr = new Error('Chart request timed out');
          timeoutErr.name = 'TimeoutError';
          throw timeoutErr;
        }
        throw err;
      } finally {
        clearTimeout(timeoutId);
        if (signal && abortHandler) {
          signal.removeEventListener('abort', abortHandler);
        }
      }
    }

    // =============================================================================
    // Support & Resistance Detection
    // =============================================================================

    const SR_INTERVAL_SECONDS = { '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };

    function previousSRCandleTime(interval, asOfMs) {
      var seconds = SR_INTERVAL_SECONDS[interval];
      if (!Number.isFinite(seconds) || !Number.isFinite(asOfMs)) return null;
      return (Math.floor(asOfMs / (seconds * 1000)) - 1) * seconds;
    }

    function detectSRLevels(candles, previousTime) {
      // Providers may include or omit the open candle, and may skip empty buckets.
      if (!Array.isArray(candles)) return [];
      var candle = candles.find(function(bar) { return bar.time === previousTime; });
      if (!candle) return [];
      return [
        { price: candle.high, type: 'resistance', strength: 1, touches: 1 },
        { price: candle.low, type: 'support', strength: 1, touches: 1 },
      ];
    }

    /**
     * Fetch S/R levels for a specific timeframe
     */
    async function fetchSRLevels(symbol, interval, signal, source, sameIntervalChart) {
      throwIfRequestAborted(signal);
      var previousTime = previousSRCandleTime(interval, Date.now());
      if (!source || !source.id || previousTime === null) return [];
      // A chart requested before rollover may contain a still-partial copy of the newly closed bar.
      if (sameIntervalChart && previousSRCandleTime(interval, sameIntervalChart.requestedAt) === previousTime) {
        return detectSRLevels(sameIntervalChart.candles, previousTime);
      }
      var key = 'sr:' + getCleanSymbol(symbol) + ':' + interval + ':' + source.id;
      return shareMarketRequest(key + ':' + previousTime, signal, function(sharedSignal) {
        return fetchSRLevelsUnshared(symbol, interval, sharedSignal, source, key, previousTime);
      });
    }

    async function fetchSRLevelsUnshared(symbol, interval, signal, source, cacheKey, previousTime) {
      var cached = getCachedEntry(cacheKey);
      if (cached && cached.meta && cached.meta.previousTime === previousTime) return cached.data;

      try {
        var cleanSymbol = getCleanSymbol(symbol);
        var baseAsset = getBaseAsset(symbol);
        var candles = await fetchCandlesFromSource(source.id, cleanSymbol, baseAsset, interval, 3, signal);
        throwIfRequestAborted(signal);
        if (previousTime !== previousSRCandleTime(interval, Date.now())) return [];
        var levels = detectSRLevels(candles, previousTime);
        setCachedData(cacheKey, levels, { previousTime: previousTime });
        return levels;
      } catch (err) {
        throwIfRequestAborted(signal, err);
        console.warn('Failed to fetch S/R levels:', err);
        return [];
      }
    }

    // =============================================================================
    // Futures Extra Metrics (Funding + Open Interest)
    // =============================================================================

    const FUTURES_EXTRAS_CACHE_PREFIX = 'binance-futures-extras-';

    function getFuturesExtrasCacheKey(cleanSymbol) {
      return FUTURES_EXTRAS_CACHE_PREFIX + cleanSymbol;
    }

    function parseFiniteNumber(value) {
      var num = typeof value === 'number' ? value : parseFloat(value);
      return Number.isFinite(num) ? num : null;
    }

    function getBinanceFuturesPremiumIndexUrl(cleanSymbol) {
      return 'https://fapi.binance.com/fapi/v1/premiumIndex?symbol=' + cleanSymbol;
    }

    function getBinanceFuturesOpenInterestUrl(cleanSymbol) {
      return 'https://fapi.binance.com/fapi/v1/openInterest?symbol=' + cleanSymbol;
    }

    async function fetchBinanceFuturesExtras(cleanSymbol, signal) {
      throwIfRequestAborted(signal);
      var premiumUrl = getBinanceFuturesPremiumIndexUrl(cleanSymbol);
      var openInterestUrl = getBinanceFuturesOpenInterestUrl(cleanSymbol);
      var lastErr = null;
      var regionRestricted = isRegionRestricted();

      async function fetchPair(fetcher, viaId) {
        var results = await Promise.all([
          fetcher(premiumUrl, signal),
          fetcher(openInterestUrl, signal),
        ]);
        return {
          via: viaId,
          premium: results[0] && results[0].data ? results[0].data : null,
          openInterest: results[1] && results[1].data ? results[1].data : null,
        };
      }

      if (!regionRestricted) {
        try {
          return await fetchPair(fetchJsonOrThrow, 'binance-futures');
        } catch (err) {
          throwIfRequestAborted(signal, err);
          if (err && err.name === 'MarketDataError') throw err;
          lastErr = err;
          if (err && (err.status === 451 || err.status === 403)) {
            markRegionRestricted();
            regionRestricted = true;
          }
        }
      }

      try {
        return await fetchPair(function(url, sig) {
          return fetchJsonWithProxies(url, sig, { forceEncode: true });
        }, 'binance-futures-proxy');
      } catch (err) {
        throwIfRequestAborted(signal, err);
        if (err && err.name === 'MarketDataError') throw err;
        lastErr = err;
      }

      throw lastErr || new Error('Extras unavailable');
    }

    async function getFuturesExtras(symbol, signal) {
      throwIfRequestAborted(signal);
      if (!symbol) return null;
      return shareMarketRequest('extras:' + getCleanSymbol(symbol), signal, function(sharedSignal) {
        return getFuturesExtrasUnshared(symbol, sharedSignal);
      });
    }

    async function getFuturesExtrasUnshared(symbol, signal) {
      throwIfRequestAborted(signal);
      if (!symbol) return null;
      var cleanSymbol = getCleanSymbol(symbol);
      var cacheKey = getFuturesExtrasCacheKey(cleanSymbol);
      var cached = getCachedEntry(cacheKey);
      if (cached && cached.data) return cached.data;

      var fetched = await fetchBinanceFuturesExtras(cleanSymbol, signal);
      throwIfRequestAborted(signal);
      var premium = fetched && fetched.premium ? fetched.premium : null;
      var openInterest = fetched && fetched.openInterest ? fetched.openInterest : null;
      if (!premium || !openInterest) {
        throw new Error('Extras missing');
      }

      var markPrice = parseFiniteNumber(premium.markPrice);
      var indexPrice = parseFiniteNumber(premium.indexPrice);
      var fundingRate = parseFiniteNumber(premium.lastFundingRate);
      var nextFundingTime = parseFiniteNumber(premium.nextFundingTime);
      var oiBase = parseFiniteNumber(openInterest.openInterest);

      var basisPercent = null;
      if (markPrice !== null && indexPrice !== null && indexPrice > 0) {
        basisPercent = ((markPrice - indexPrice) / indexPrice) * 100;
      }

      var oiUsd = null;
      if (oiBase !== null && markPrice !== null) {
        oiUsd = oiBase * markPrice;
      }

      var extras = {
        fundingRate: fundingRate,
        nextFundingTime: nextFundingTime,
        markPrice: markPrice,
        indexPrice: indexPrice,
        basisPercent: basisPercent,
        openInterestBase: oiBase,
        openInterestUsd: oiUsd,
        source: fetched && fetched.via ? fetched.via : 'unknown',
        fetchedAt: Date.now(),
      };

      setCachedData(cacheKey, extras, { source: extras.source });
      return extras;
    }

    var extrasPrefetchAbortController = null;
    var hoverExtrasAbortController = null;

    function abortExtrasPrefetch() {
      if (extrasPrefetchAbortController) {
        extrasPrefetchAbortController.abort();
        extrasPrefetchAbortController = null;
      }
    }

    function abortHoverExtrasPrefetch() {
      if (hoverExtrasAbortController) {
        hoverExtrasAbortController.abort();
        hoverExtrasAbortController = null;
      }
    }

    function prefetchHoverExtras(symbol) {
      if (!symbol) return;
      if (!chartSettings || !chartSettings.enabled) return;

      var cleanSymbol = getCleanSymbol(symbol);
      var cached = getCachedEntry(getFuturesExtrasCacheKey(cleanSymbol));
      if (cached && cached.data) return;

      abortHoverExtrasPrefetch();
      hoverExtrasAbortController = new AbortController();
      var signal = hoverExtrasAbortController.signal;
      getFuturesExtras(symbol, signal).catch(function() {
        // Best-effort; ignore failures.
      });
    }

    function prefetchTopCandidateExtras() {
      abortExtrasPrefetch();
      if (!chartSettings || !chartSettings.enabled) return;
      if (!candidateHighlights || !Array.isArray(candidateHighlights.topSymbols)) return;
      var symbols = candidateHighlights.topSymbols.slice(0, 3);
      if (!symbols.length) return;

      extrasPrefetchAbortController = new AbortController();
      var signal = extrasPrefetchAbortController.signal;

      symbols.forEach(function(symbol) {
        getFuturesExtras(symbol, signal).catch(function() {
          // Prefetch is best-effort; ignore failures.
        });
      });
    }
