    function parseJsonResponseText(text) {
      var rawInput = String(text || '');
      if (rawInput.length > MAX_JSON_RESPONSE_LENGTH) {
        throw new Error('JSON response exceeds the safe size limit');
      }
      var raw = rawInput.trim();
      if (!raw) throw new Error('Empty JSON response');

      try {
        return JSON.parse(raw);
      } catch (e) {
        var marker = 'Markdown Content:';
        var markerIndex = raw.indexOf(marker);
        if (markerIndex < 0) {
          throw new Error('Invalid JSON response');
        }

        var markdownContent = raw.slice(markerIndex + marker.length).trim();
        if (markdownContent.indexOf('```') === 0) {
          markdownContent = markdownContent
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
        }
        return JSON.parse(markdownContent);
      }
    }

    function normalizeParsedJsonPayload(data) {
      if (data && typeof data === 'object' && typeof data.contents === 'string') {
        return parseJsonResponseText(data.contents);
      }
      if (data && typeof data === 'object' && data.data && Array.isArray(data.data.tickers)) {
        var unwrapped = Object.assign(Object.create(null), data.data);
        ['access', 'symbolCount', 'matchedCount', 'previewLimit'].forEach(function(key) {
          if (unwrapped[key] === undefined && data[key] !== undefined) unwrapped[key] = data[key];
        });
        return unwrapped;
      }
      if (data && typeof data === 'object' && data.data && typeof data.data.content === 'string') {
        return parseJsonResponseText(data.data.content);
      }
      return data;
    }

    async function readBoundedJsonResponseText(response) {
      if (!response.body || typeof response.body.getReader !== 'function' || typeof TextDecoder !== 'function') {
        return response.text();
      }

      var reader = response.body.getReader();
      var decoder = new TextDecoder();
      var chunks = [];
      var bytesRead = 0;
      try {
        while (true) {
          var chunk = await reader.read();
          if (chunk.done) break;
          bytesRead += chunk.value.byteLength;
          if (bytesRead > MAX_JSON_RESPONSE_LENGTH) {
            throw new Error('JSON response exceeds the safe size limit');
          }
          chunks.push(decoder.decode(chunk.value, { stream: true }));
        }
        chunks.push(decoder.decode());
        return chunks.join('');
      } catch (error) {
        // Cancellation must not delay the error if a source never finishes closing.
        reader.cancel().catch(function() {});
        throw error;
      } finally {
        reader.releaseLock();
      }
    }

    async function parseJsonResponseBody(response) {
      if (response && response.headers && typeof response.headers.get === 'function') {
        var contentLength = parseInt(response.headers.get('content-length'), 10);
        if (Number.isFinite(contentLength) && contentLength > MAX_JSON_RESPONSE_LENGTH) {
          if (response.body && typeof response.body.cancel === 'function') {
            response.body.cancel().catch(function() {});
          }
          throw new Error('JSON response exceeds the safe size limit');
        }
      }
      if (response && typeof response.text === 'function') {
        return normalizeParsedJsonPayload(parseJsonResponseText(await readBoundedJsonResponseText(response)));
      }
      if (response && typeof response.json === 'function') {
        return normalizeParsedJsonPayload(await response.json());
      }
      throw new Error('Invalid JSON response');
    }

    function throwIfRequestAborted(signal, error) {
      if (error && error.name === 'AbortError') throw error;
      if (signal && signal.aborted) {
        var abortError = new Error('Request aborted');
        abortError.name = 'AbortError';
        throw abortError;
      }
    }

    function isBinanceRequest(url) {
      // Encoded proxy targets retain their hostname, so they share the same budget.
      return /(?:fapi\.binance\.com|data-api\.binance\.vision)/i.test(String(url));
    }

    function getBinanceRequestKind(url) {
      var target = String(url);
      try { target = decodeURIComponent(target); } catch (error) { /* Keep the original target. */ }
      if (/\/(?:ticker\/24hr|exchangeInfo|time)(?:[?&#]|$)/i.test(target) ||
          (/\/klines\?/i.test(target) && /[?&]endTime=\d+/i.test(target))) return 'scan';
      if (/\/(?:premiumIndex|openInterest)(?:[?&#]|$)/i.test(target) ||
          (/\/klines\?/i.test(target) && /[?&]limit=3(?:&|$)/i.test(target))) return 'optional';
      return 'chart';
    }

    function readBinanceBudget() {
      var now = Date.now();
      try {
        if (!binanceBudgetStorageAvailable) throw new Error('Storage unavailable');
        var saved = JSON.parse(localStorage.getItem(BINANCE_BUDGET_KEY) || 'null');
        if (saved && Array.isArray(saved.times)) {
          binanceRequestTimes = saved.times.filter(function(time) {
            return Number.isFinite(time) && time > now - BINANCE_REQUEST_WINDOW_MS && time <= now;
          }).slice(-BINANCE_REQUEST_LIMIT);
          // Older clients stored a single counter; conservatively charge it to scans too.
          binanceScanRequestTimes = (Array.isArray(saved.scanTimes) ? saved.scanTimes : saved.times).filter(function(time) {
            return Number.isFinite(time) && time > now - BINANCE_REQUEST_WINDOW_MS && time <= now;
          }).slice(-BINANCE_SCAN_REQUEST_LIMIT);
          if (Number.isFinite(saved.blockedUntil) && saved.blockedUntil > binanceScanBlockedUntil) {
            binanceScanBlockedUntil = saved.blockedUntil;
            binanceBlockReason = saved.reason === 'region' ? 'region' : 'rate';
          }
        }
      } catch (error) { binanceBudgetStorageAvailable = false; }
      binanceRequestTimes = binanceRequestTimes.filter(function(time) { return time > now - BINANCE_REQUEST_WINDOW_MS; });
      binanceScanRequestTimes = binanceScanRequestTimes.filter(function(time) { return time > now - BINANCE_REQUEST_WINDOW_MS; });
    }

    function saveBinanceBudget() {
      try {
        if (!binanceBudgetStorageAvailable) return;
        localStorage.setItem(BINANCE_BUDGET_KEY, JSON.stringify({
          times: binanceRequestTimes, scanTimes: binanceScanRequestTimes,
          blockedUntil: binanceScanBlockedUntil, reason: binanceBlockReason,
        }));
      } catch (error) { binanceBudgetStorageAvailable = false; }
    }

    function assertBinanceBudget(required, kind) {
      readBinanceBudget();
      var now = Date.now();
      if (now < binanceScanBlockedUntil) {
        throw createBinanceScanError(binanceBlockReason === 'region'
          ? 'Binance market data is blocked in this region or network.'
          : 'Binance request limit reached. Wait before retrying.');
      }
      function availableAt(times, limit) {
        var excess = times.length + required - limit;
        return excess > 0 ? times[Math.min(excess, times.length) - 1] + BINANCE_REQUEST_WINDOW_MS : 0;
      }
      var sharedLimit = kind === 'optional' ? BINANCE_REQUEST_LIMIT - BINANCE_CHART_HEADROOM : BINANCE_REQUEST_LIMIT;
      var retryAt = Math.max(availableAt(binanceRequestTimes, sharedLimit),
        kind === 'scan' ? availableAt(binanceScanRequestTimes, BINANCE_SCAN_REQUEST_LIMIT) : 0);
      if (retryAt > now) {
        var seconds = Math.max(1, Math.ceil((retryAt - now) / 1000));
        var error = createBinanceScanError('Local Binance request budget reached. Retry in ' + seconds + 's before loading new market data.');
        error.isLocalBudget = true;
        throw error;
      }
    }

    async function reserveBinanceRequest(signal, kind) {
      var reserve = function() {
        throwIfRequestAborted(signal);
        assertBinanceBudget(1, kind);
        binanceRequestTimes.push(Date.now());
        if (kind === 'scan') binanceScanRequestTimes.push(Date.now());
        saveBinanceBudget();
      };
      // Web Locks make the persistent reservation atomic across same-origin tabs.
      if (navigator.locks && typeof navigator.locks.request === 'function') {
        await navigator.locks.request('orion-binance-request-budget', reserve);
      } else {
        reserve();
      }
    }

    function blockBinanceRequests(error) {
      if (![418, 429, 403, 451].includes(error.status)) return;
      readBinanceBudget();
      binanceBlockReason = [403, 451].includes(error.status) ? 'region' : 'rate';
      var fallback = error.status === 418 ? 10 * 60 * 1000 : 120000;
      binanceScanBlockedUntil = Math.max(binanceScanBlockedUntil, Date.now() +
        Math.max(fallback, Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : fallback));
      saveBinanceBudget();
      assertBinanceBudget(0);
    }

    async function fetchJsonOrThrow(url, signal, timeoutMs, options) {
      throwIfRequestAborted(signal);
      var controller = new AbortController();
      var didTimeout = false;
      var timeoutId = setTimeout(function() {
        didTimeout = true;
        controller.abort();
      }, timeoutMs || FETCH_TIMEOUT_MS);
      var abortHandler = null;
      if (signal) {
        if (signal.aborted) controller.abort();
        abortHandler = function() { controller.abort(); };
        signal.addEventListener('abort', abortHandler);
      }

      try {
        if (isBinanceRequest(url)) await reserveBinanceRequest(controller.signal, getBinanceRequestKind(url));
        var response = await fetch(url, getSafeFetchOptions(
          Object.assign({}, options || {}, { signal: controller.signal })
        ));
        if (!response.ok) {
          var err = new Error('HTTP ' + response.status);
          err.status = response.status;
          if (response.headers && typeof response.headers.get === 'function') {
            var retryAfter = response.headers.get('retry-after');
            if (retryAfter && /^\d+$/.test(retryAfter)) err.retryAfterMs = Number(retryAfter) * 1000;
            else if (retryAfter && Number.isFinite(Date.parse(retryAfter))) err.retryAfterMs = Math.max(0, Date.parse(retryAfter) - Date.now());
          }
          if (isBinanceRequest(url)) blockBinanceRequests(err);
          throw err;
        }
        var data = await parseJsonResponseBody(response);
        throwIfRequestAborted(signal);
        return { response: response, data: data };
      } catch (err) {
        throwIfRequestAborted(signal);
        if (didTimeout && err && err.name === 'AbortError') {
          var timeoutErr = new Error('Request timed out');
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

    async function fetchJsonWithProxies(url, signal, options) {
      throwIfRequestAborted(signal);
      var lastErr = null;
      var forceEncode = options && options.forceEncode;
      var preferredIndex = getPreferredChartProxyIndex();
      var order = [];
      if (preferredIndex >= 0 && preferredIndex < CORS_PROXIES.length) {
        order.push(preferredIndex);
      }
      for (var i = 0; i < CORS_PROXIES.length; i += 1) {
        if (i !== preferredIndex) order.push(i);
      }

      for (var j = 0; j < order.length; j += 1) {
        var index = order[j];
        var proxy = CORS_PROXIES[index];
        var attempts = [];
        if (forceEncode) {
          attempts.push(proxy.url + encodeURIComponent(url));
          if (!proxy.encode) {
            attempts.push(proxy.url + url);
          }
        } else {
          attempts.push(proxy.url + (proxy.encode ? encodeURIComponent(url) : url));
        }

        for (var k = 0; k < attempts.length; k += 1) {
          try {
            var result = await fetchJsonOrThrow(attempts[k], signal);
            setPreferredChartProxyIndex(index);
            return result;
          } catch (err) {
            throwIfRequestAborted(signal, err);
            if (err && err.name === 'MarketDataError') throw err;
            lastErr = err;
          }
        }
      }
      throw lastErr || new Error('Proxy fetch failed');
    }
