    // =============================================================================
    // Configuration & State
    // =============================================================================

    // CORS proxies for environments where direct API requests are blocked (ex: file://, GitHub Pages).
    // Users can review/customize this list in Settings → Network.
    const CORS_PROXIES_STORAGE_KEY = 'orion-screener-cors-proxies-v1';
    const LEGACY_DEFAULT_CORS_PROXIES = [
      { url: 'https://api.codetabs.com/v1/proxy?quest=', encode: false },
      { url: 'https://api.allorigins.win/raw?url=', encode: true },
      { url: 'https://corsproxy.io/?', encode: true },
    ];
    const DEFAULT_CORS_PROXIES = [
      { url: 'https://r.jina.ai/http://', encode: false },
      { url: 'https://r.jina.ai/http://r.jina.ai/http://', encode: false },
    ].concat(LEGACY_DEFAULT_CORS_PROXIES);
    const LOOPBACK_PROXY_HOSTS = new Set(['localhost', '127.0.0.1']);
    let CORS_PROXIES = DEFAULT_CORS_PROXIES.map(function(proxy) {
      return { url: proxy.url, encode: proxy.encode };
    });

    function inspectCorsProxyUrl(value) {
      var url = String(value || '').trim();
      if (!url) {
        return { valid: false, url: '', message: 'Proxy URL is required.' };
      }

      var parsed;
      try {
        parsed = new URL(url);
      } catch (e) {
        return { valid: false, url: url, message: 'Proxy URL must be a valid http:// or https:// URL.' };
      }

      if (parsed.username || parsed.password) {
        return { valid: false, url: url, message: 'Proxy URL must not contain credentials.' };
      }
      if (parsed.hash) {
        return { valid: false, url: url, message: 'Proxy URL must not contain a fragment (#).' };
      }
      if (parsed.protocol === 'https:') {
        return { valid: true, url: url, message: '' };
      }
      if (parsed.protocol === 'http:' && LOOPBACK_PROXY_HOSTS.has(parsed.hostname.toLowerCase())) {
        return { valid: true, url: url, message: '' };
      }
      return {
        valid: false,
        url: url,
        message: 'Proxy URL must use HTTPS. HTTP is allowed only for local development.',
      };
    }

    function normalizeCorsProxyEntry(entry) {
      if (!entry || typeof entry !== 'object') return null;
      if (!entry.url) return null;
      var inspected = inspectCorsProxyUrl(entry.url);
      if (!inspected.valid) return null;
      return { url: inspected.url, encode: !!entry.encode };
    }

    function sanitizeCorsProxyList(list) {
      var next = [];
      var seen = {};
      (Array.isArray(list) ? list : []).forEach(function(entry) {
        var normalized = normalizeCorsProxyEntry(entry);
        if (!normalized) return;
        var key = normalized.url + '|' + (normalized.encode ? '1' : '0');
        if (seen[key]) return;
        seen[key] = true;
        next.push(normalized);
      });
      return next.slice(0, 10);
    }

    function getCorsProxyEntryKey(proxy) {
      var normalized = normalizeCorsProxyEntry(proxy);
      return normalized ? normalized.url + '|' + (normalized.encode ? '1' : '0') : '';
    }

    function corsProxyListsMatch(a, b) {
      var left = sanitizeCorsProxyList(a);
      var right = sanitizeCorsProxyList(b);
      if (left.length !== right.length) return false;
      for (var i = 0; i < left.length; i += 1) {
        if (getCorsProxyEntryKey(left[i]) !== getCorsProxyEntryKey(right[i])) return false;
      }
      return true;
    }

    function applyCorsProxies(nextList, persist) {
      var sanitized = sanitizeCorsProxyList(nextList);
      if (!sanitized.length) {
        sanitized = DEFAULT_CORS_PROXIES.map(function(proxy) {
          return { url: proxy.url, encode: proxy.encode };
        });
      }
      CORS_PROXIES = sanitized;
      pruneStoredProxyHealthState();
      if (persist) {
        try {
          localStorage.setItem(CORS_PROXIES_STORAGE_KEY, JSON.stringify(CORS_PROXIES));
        } catch (e) {
          // Ignore storage errors
        }
      }
    }

    function loadCorsProxies() {
      try {
        var raw = localStorage.getItem(CORS_PROXIES_STORAGE_KEY);
        if (!raw) return;
        var parsed = JSON.parse(raw);
        if (corsProxyListsMatch(parsed, LEGACY_DEFAULT_CORS_PROXIES)) {
          applyCorsProxies(DEFAULT_CORS_PROXIES, true);
          return;
        }
        applyCorsProxies(parsed, false);
      } catch (e) {
        // Ignore parse errors and fall back to defaults.
      }
    }

    function resetCorsProxiesToDefault() {
      try {
        localStorage.removeItem(CORS_PROXIES_STORAGE_KEY);
      } catch (e) {
        // Ignore storage errors
      }
      applyCorsProxies(DEFAULT_CORS_PROXIES, false);
    }

    loadCorsProxies();
    const ORION_API = 'https://screener.orionterminal.com/api/screener';
    const BINANCE_SCAN_API = 'https://fapi.binance.com/fapi/v1/';
    const BINANCE_SCAN_TIMEOUT_MS = 90000;
    const BINANCE_SCAN_CONCURRENCY = 2;
    const BINANCE_SCAN_MARKET_LIMIT = 20;
    const BINANCE_REQUEST_LIMIT = 60;
    const BINANCE_SCAN_REQUEST_LIMIT = 30;
    const BINANCE_CHART_HEADROOM = 20;
    const BINANCE_REQUEST_WINDOW_MS = 60000;
    const BINANCE_BUDGET_KEY = 'orion-binance-request-budget-v1';
    const BINANCE_CANDLE_MS = 5 * 60 * 1000;
    var binanceUniverseCache = null;
    var binanceSummaryCache = null;
    var binanceScanBlockedUntil = 0;
    var binanceBlockReason = '';
    var binanceRequestTimes = [];
    var binanceScanRequestTimes = [];
    var binanceBudgetStorageAvailable = true;
    const binanceScanCandleCache = new Map();
    const FETCH_TIMEOUT_MS = 12000;
    const CHART_FETCH_TIMEOUT_MS = 15000;
    const SCAN_PROXY_FETCH_TIMEOUT_MS = 4500;
    const THEME_STORAGE_KEY = 'orion-screener-theme';
    const CHART_STYLE_STORAGE_KEY = 'orion-screener-chart-style';
    const DIRECT_API_STATUS_KEY = 'orion-screener-direct-api-status';
    const PROXY_STATUS_KEY = 'orion-screener-proxy-index';
    const PROXY_HEALTH_STORAGE_KEY = 'orion-screener-proxy-health-v1';
    const DIRECT_API_BLOCK_TTL = 12 * 60 * 60 * 1000;
    const PROXY_FAILURE_COOLDOWN_BASE_MS = 15000;
    const PROXY_FAILURE_COOLDOWN_MAX_MS = 5 * 60 * 1000;
    const CARD_PARAM_KEY = 'card';
    const CARD_VIEW_PARAM_KEY = 'view';
    const CARD_VIEW_MODE = 'social-card';
    const CARD_PAYLOAD_VERSION = 2;
    const CARD_PAYLOAD_LEGACY_VERSION = 1;
    const CARD_MAX_PARAM_LENGTH = 9000;
    const CARD_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
    const CARD_SHARE_X_TEXT_MAX = 220;
    const MAX_JSON_RESPONSE_LENGTH = 5 * 1024 * 1024;
    const MAX_SCREENER_RECORDS = 20000;
    const EVENT_COUNTS_STORAGE_KEY = 'orion-screener-event-counts-v1';
    const APP_BUILD_META_URL = 'build-meta.json';
    const LIGHTWEIGHT_CHARTS_SRC = 'https://unpkg.com/lightweight-charts@4.1.0/dist/lightweight-charts.standalone.production.js';
    const LIGHTWEIGHT_CHARTS_INTEGRITY = 'sha384-rcCMiCptH4kTlEbg0euOTUKWe72TESbrjElatnG+9BfbmUIV268UK/Pro5biJdGm';
    window.__ORION_SOCIAL_CARD_READY__ = false;
    window.__ORION_BUILD_INFO__ = null;
    let chartLibraryPromise = null;

    function getSafeFetchOptions(options) {
      return Object.assign({}, options || {}, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    }

    function ensureChartLibraryLoaded() {
      if (window.LightweightCharts) {
        return Promise.resolve(window.LightweightCharts);
      }
      if (chartLibraryPromise) {
        return chartLibraryPromise;
      }

      chartLibraryPromise = new Promise(function(resolve, reject) {
        var script = document.querySelector('script[data-lightweight-charts="true"]');
        var needsAppend = !script;
        if (!script) {
          script = document.createElement('script');
          script.src = LIGHTWEIGHT_CHARTS_SRC;
          script.integrity = LIGHTWEIGHT_CHARTS_INTEGRITY;
          script.crossOrigin = 'anonymous';
          script.referrerPolicy = 'no-referrer';
          script.async = true;
          script.dataset.lightweightCharts = 'true';
        }

        var timeoutId = null;

        function cleanup() {
          clearTimeout(timeoutId);
          script.removeEventListener('load', handleLoad);
          script.removeEventListener('error', handleError);
        }

        function fail(message) {
          cleanup();
          script.remove();
          chartLibraryPromise = null;
          reject(new Error(message));
        }

        function handleLoad() {
          if (window.LightweightCharts) {
            cleanup();
            resolve(window.LightweightCharts);
            return;
          }
          fail('Chart library unavailable');
        }

        function handleError() {
          fail('Chart library failed to load');
        }

        if (window.LightweightCharts) {
          cleanup();
          resolve(window.LightweightCharts);
          return;
        }

        script.addEventListener('load', handleLoad);
        script.addEventListener('error', handleError);
        timeoutId = window.setTimeout(function() {
          fail('Chart library timed out');
        }, 12000);
        if (needsAppend) document.head.appendChild(script);
      });

      return chartLibraryPromise;
    }

    function isGithubPages() {
      return window.location.hostname.endsWith('github.io');
    }

    function getAppRuntimeChannel() {
      if (window.location.protocol === 'file:') return 'file';
      if (isGithubPages()) return 'github-pages';
      if (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') {
        return 'local';
      }
      return 'custom';
    }

    function getFallbackBuildDate() {
      var parsed = Date.parse(document.lastModified || '');
      if (!Number.isFinite(parsed)) return '';
      return new Date(parsed).toISOString().slice(0, 10);
    }

    function getAppBuildInfo(buildMeta) {
      var raw = buildMeta && typeof buildMeta === 'object' ? buildMeta : {};
      var commit = raw.commit ? String(raw.commit).trim() : '';
      var date = raw.date ? String(raw.date).trim() : '';
      var cardPayloadVersion = parseInt(raw.cardPayloadVersion, 10);
      var serviceWorkerCache = raw.serviceWorkerCache ? String(raw.serviceWorkerCache).trim() : '';
      var buildSource = raw.source ? String(raw.source).trim() : 'fallback';

      if (!commit) {
        commit = window.location.protocol === 'file:' ? 'local-file' : 'unknown';
      }
      if (!date) {
        date = getFallbackBuildDate();
      }
      if (!Number.isFinite(cardPayloadVersion) || cardPayloadVersion <= 0) {
        cardPayloadVersion = CARD_PAYLOAD_VERSION;
      }
      if (!serviceWorkerCache) {
        serviceWorkerCache = 'unavailable';
      }

      return {
        commit: commit,
        date: date,
        cardPayloadVersion: cardPayloadVersion,
        serviceWorkerCache: serviceWorkerCache,
        runtimeChannel: getAppRuntimeChannel(),
        source: buildSource,
      };
    }

    function getAppBuildStamp(buildInfo) {
      var info = buildInfo || getAppBuildInfo();
      return info.commit + ' · card v' + info.cardPayloadVersion + ' · sw ' + info.serviceWorkerCache;
    }

    function renderBuildMeta(buildMeta) {
      var info = getAppBuildInfo(buildMeta);
      var buildStamp = getAppBuildStamp(info);
      window.__ORION_BUILD_INFO__ = info;

      document.documentElement.setAttribute('data-app-build', info.commit);
      document.documentElement.setAttribute('data-build-date', info.date);
      document.documentElement.setAttribute('data-card-payload-version', String(info.cardPayloadVersion));
      document.documentElement.setAttribute('data-service-worker-cache', info.serviceWorkerCache);
      document.documentElement.setAttribute('data-runtime-channel', info.runtimeChannel);
      document.documentElement.setAttribute('data-build-source', info.source);

      var buildMetaEl = document.getElementById('appBuildMeta');
      if (!buildMetaEl) return;
      buildMetaEl.textContent = 'Build ' + buildStamp + ' · ' + info.runtimeChannel + (info.date ? ' · ' + info.date : '');
      buildMetaEl.title = info.date
        ? 'Commit ' + info.commit + ' deployed on ' + info.date + ' (' + info.runtimeChannel + ')'
        : 'Build ' + buildStamp + ' (' + info.runtimeChannel + ')';
    }

    async function loadAppBuildMeta() {
      if (window.location.protocol === 'file:') {
        renderBuildMeta({ source: 'fallback' });
        return window.__ORION_BUILD_INFO__;
      }

      try {
        var response = await fetch(APP_BUILD_META_URL, getSafeFetchOptions({ cache: 'no-store' }));
        if (!response.ok) {
          throw new Error('HTTP ' + response.status);
        }
        var payload = await response.json();
        payload.source = APP_BUILD_META_URL;
        renderBuildMeta(payload);
      } catch (e) {
        console.warn('Build metadata load failed:', e);
        renderBuildMeta({ source: 'fallback' });
      }

      return window.__ORION_BUILD_INFO__;
    }

    function isDirectApiBlocked() {
      if (window.location.protocol === 'file:') return true;
      if (isGithubPages()) return true;
      try {
        var raw = localStorage.getItem(DIRECT_API_STATUS_KEY);
        if (!raw) return false;
        var parsed = JSON.parse(raw);
        if (!parsed || !parsed.blocked || !parsed.timestamp) return false;
        if (Date.now() - parsed.timestamp > DIRECT_API_BLOCK_TTL) return false;
        return true;
      } catch (e) {
        return false;
      }
    }

    function markDirectApiBlocked() {
      try {
        localStorage.setItem(
          DIRECT_API_STATUS_KEY,
          JSON.stringify({ blocked: true, timestamp: Date.now() })
        );
      } catch (e) {
        // Ignore storage errors
      }
    }

    function clearDirectApiBlocked() {
      try {
        localStorage.removeItem(DIRECT_API_STATUS_KEY);
      } catch (e) {
        // Ignore storage errors
      }
    }

    function getPreferredProxyIndex() {
      try {
        var stored = localStorage.getItem(PROXY_STATUS_KEY);
        if (stored === null || stored === undefined || stored === '') return 0;
        var parsed = parseInt(stored, 10);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed < CORS_PROXIES.length) {
          return parsed;
        }
      } catch (e) {
        // Ignore storage errors
      }
      return 0;
    }

    function setPreferredProxyIndex(index) {
      try {
        localStorage.setItem(PROXY_STATUS_KEY, String(index));
      } catch (e) {
        // Ignore storage errors
      }
    }

    function getProxyHealthKey(proxy) {
      var normalized = normalizeCorsProxyEntry(proxy);
      if (!normalized) return '';
      return normalized.url + '|' + (normalized.encode ? '1' : '0');
    }

    function sanitizeProxyHealthEntry(entry) {
      var source = entry && typeof entry === 'object' ? entry : {};
      var failureStreak = parseInt(source.failureStreak, 10);
      var cooldownUntil = parseInt(source.cooldownUntil, 10);
      var lastSuccessAt = parseInt(source.lastSuccessAt, 10);
      var lastFailureAt = parseInt(source.lastFailureAt, 10);
      var lastLatencyMs = parseInt(source.lastLatencyMs, 10);
      return {
        failureStreak: Number.isFinite(failureStreak) ? Math.max(0, failureStreak) : 0,
        cooldownUntil: Number.isFinite(cooldownUntil) ? Math.max(0, cooldownUntil) : 0,
        lastSuccessAt: Number.isFinite(lastSuccessAt) ? Math.max(0, lastSuccessAt) : 0,
        lastFailureAt: Number.isFinite(lastFailureAt) ? Math.max(0, lastFailureAt) : 0,
        lastLatencyMs: Number.isFinite(lastLatencyMs) ? Math.max(0, lastLatencyMs) : 0,
      };
    }

    function pruneProxyHealthState(state) {
      var allowedKeys = {};
      CORS_PROXIES.forEach(function(proxy) {
        var key = getProxyHealthKey(proxy);
        if (key) allowedKeys[key] = true;
      });

      var next = {};
      Object.keys(state && typeof state === 'object' ? state : {}).forEach(function(key) {
        if (!allowedKeys[key]) return;
        next[key] = sanitizeProxyHealthEntry(state[key]);
      });
      return next;
    }

    function readProxyHealthState() {
      try {
        var raw = sessionStorage.getItem(PROXY_HEALTH_STORAGE_KEY);
        var parsed = raw ? JSON.parse(raw) : {};
        return pruneProxyHealthState(parsed);
      } catch (e) {
        return {};
      }
    }

    function writeProxyHealthState(state) {
      var next = pruneProxyHealthState(state);
      try {
        if (!Object.keys(next).length) {
          sessionStorage.removeItem(PROXY_HEALTH_STORAGE_KEY);
          return;
        }
        sessionStorage.setItem(PROXY_HEALTH_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        // Ignore storage errors
      }
    }

    function pruneStoredProxyHealthState() {
      writeProxyHealthState(readProxyHealthState());
    }

    function getProxyHealth(index) {
      if (!Number.isFinite(index) || index < 0 || index >= CORS_PROXIES.length) {
        return sanitizeProxyHealthEntry(null);
      }
      var key = getProxyHealthKey(CORS_PROXIES[index]);
      if (!key) return sanitizeProxyHealthEntry(null);
      var state = readProxyHealthState();
      return sanitizeProxyHealthEntry(state[key]);
    }

    function recordProxyHealthSuccess(index, latencyMs) {
      if (!Number.isFinite(index) || index < 0 || index >= CORS_PROXIES.length) return;
      var key = getProxyHealthKey(CORS_PROXIES[index]);
      if (!key) return;
      var state = readProxyHealthState();
      var now = Date.now();
      state[key] = {
        failureStreak: 0,
        cooldownUntil: 0,
        lastSuccessAt: now,
        lastFailureAt: 0,
        lastLatencyMs: Number.isFinite(latencyMs) ? Math.max(0, Math.round(latencyMs)) : 0,
      };
      writeProxyHealthState(state);
    }

    function recordProxyHealthFailure(index) {
      if (!Number.isFinite(index) || index < 0 || index >= CORS_PROXIES.length) return;
      var key = getProxyHealthKey(CORS_PROXIES[index]);
      if (!key) return;

      var state = readProxyHealthState();
      var prev = sanitizeProxyHealthEntry(state[key]);
      var now = Date.now();
      var nextFailureStreak = Math.min(prev.failureStreak + 1, 8);
      var cooldown = Math.min(
        PROXY_FAILURE_COOLDOWN_BASE_MS * Math.pow(2, Math.max(0, nextFailureStreak - 1)),
        PROXY_FAILURE_COOLDOWN_MAX_MS
      );

      state[key] = {
        failureStreak: nextFailureStreak,
        cooldownUntil: now + cooldown,
        lastSuccessAt: prev.lastSuccessAt,
        lastFailureAt: now,
        lastLatencyMs: prev.lastLatencyMs,
      };
      writeProxyHealthState(state);
    }

    function getRankedProxyIndexes(startIndex) {
      var base = [];
      if (!CORS_PROXIES.length) return base;

      var normalizedStart = Number.isFinite(startIndex) && startIndex >= 0
        ? startIndex % CORS_PROXIES.length
        : 0;

      for (var offset = 0; offset < CORS_PROXIES.length; offset += 1) {
        base.push((normalizedStart + offset) % CORS_PROXIES.length);
      }

      var basePosition = {};
      base.forEach(function(index, order) {
        basePosition[index] = order;
      });

      var now = Date.now();
      return base.slice().sort(function(a, b) {
        var aHealth = getProxyHealth(a);
        var bHealth = getProxyHealth(b);
        var aCoolingDown = aHealth.cooldownUntil > now ? 1 : 0;
        var bCoolingDown = bHealth.cooldownUntil > now ? 1 : 0;
        if (aCoolingDown !== bCoolingDown) return aCoolingDown - bCoolingDown;
        if (aHealth.failureStreak !== bHealth.failureStreak) {
          return aHealth.failureStreak - bHealth.failureStreak;
        }
        if (aHealth.lastSuccessAt !== bHealth.lastSuccessAt) {
          return bHealth.lastSuccessAt - aHealth.lastSuccessAt;
        }
        if (aHealth.lastLatencyMs !== bHealth.lastLatencyMs) {
          if (!aHealth.lastLatencyMs) return 1;
          if (!bHealth.lastLatencyMs) return -1;
          return aHealth.lastLatencyMs - bHealth.lastLatencyMs;
        }
        return basePosition[a] - basePosition[b];
      });
    }

    // Try direct first (works if served from localhost), then fall back to proxies
    function getApiUrl(proxyIndex) {
      if (proxyIndex === -1) return ORION_API;
      if (proxyIndex >= CORS_PROXIES.length) return null;
      var proxy = CORS_PROXIES[proxyIndex];
      return proxy.url + (proxy.encode ? encodeURIComponent(ORION_API) : ORION_API);
    }
