    function encodeBase64UrlUtf8(value) {
      var utf8 = encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, function(match, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      });
      return btoa(utf8)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    }

    function decodeBase64UrlUtf8(value) {
      if (!value || typeof value !== 'string') return null;
      try {
        var base64 = value.replace(/-/g, '+').replace(/_/g, '/');
        while (base64.length % 4 !== 0) {
          base64 += '=';
        }
        var binary = atob(base64);
        var encoded = '';
        for (var i = 0; i < binary.length; i += 1) {
          encoded += '%' + binary.charCodeAt(i).toString(16).padStart(2, '0');
        }
        return decodeURIComponent(encoded);
      } catch (e) {
        return null;
      }
    }

    function isSocialCardViewRequested() {
      try {
        var view = new URLSearchParams(window.location.search).get(CARD_VIEW_PARAM_KEY) || '';
        return String(view).trim().toLowerCase() === CARD_VIEW_MODE;
      } catch (e) {
        return false;
      }
    }

    function getCurrentThemeMode() {
      return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    }

    function compactCardNumber(value, decimals) {
      if (!Number.isFinite(value)) return null;
      var places = typeof decimals === 'number' ? decimals : 2;
      return Number(value.toFixed(places));
    }

    function normalizeCardTopEntry(entry) {
      if (!entry || typeof entry !== 'object') return null;
      var symbol = entry.symbol ? String(entry.symbol).trim().toUpperCase() : '';
      if (!symbol) return null;
      var next = {
        symbol: symbol,
        score: Number.isFinite(entry.score) ? clamp(Math.round(entry.score), 0, 100) : null,
        volume24h: compactCardNumber(Number(entry.volume24h), 2),
        ticks5m: Number.isFinite(entry.ticks5m) ? Math.max(0, Math.round(entry.ticks5m)) : null,
        volatility15m: compactCardNumber(Number(entry.volatility15m), 2),
        btcDelta24h: Number.isFinite(entry.btcDelta24h) ? compactCardNumber(Number(entry.btcDelta24h), 2) : null,
      };
      return next;
    }

    function getDefaultCardTitle(type) {
      return type === 'setup' ? 'Top setup snapshot' : 'Filter setup snapshot';
    }

    function getDefaultCardNote(type) {
      return type === 'setup'
        ? 'Top-ranked results from the latest scan'
        : 'Shared from Spartan Orion Screener';
    }

    function getCardCreatedAtMs(payload) {
      if (!payload || !payload.createdAt) return NaN;
      return Date.parse(payload.createdAt);
    }

    function encodeCompactPercent(value) {
      return Number.isFinite(value) ? Math.round(value * 100) : 0;
    }

    function decodeCompactPercent(value) {
      if (!Number.isFinite(value)) return 0;
      return Number((value / 100).toFixed(2));
    }

    function normalizeCompactCardSymbol(symbol) {
      if (!symbol) return '';
      var normalized = String(symbol).trim().toUpperCase();
      if (!normalized) return '';
      if (normalized.endsWith('/USDT')) {
        return normalized.slice(0, -5);
      }
      return normalized;
    }

    function expandCompactCardSymbol(symbol) {
      if (!symbol) return '';
      var normalized = String(symbol).trim().toUpperCase();
      if (!normalized) return '';
      if (normalized.indexOf('/') >= 0) return normalized;
      return normalized + '/USDT';
    }

    function packCardFiltersV2(filters) {
      var safe = sanitizeFilterState(filters);
      var packed = [
        Math.max(0, Math.round(safe.minVolume || 0)),
        safe.maxVolume ? Math.max(0, Math.round(safe.maxVolume)) : 0,
        encodeCompactPercent(safe.minVolatility15m || 0),
        Math.max(0, Math.round(safe.minTicks5m || 0)),
        Math.max(1, Math.round(safe.maxResults || DEFAULT_FILTERS.maxResults)),
        normalizeExcludeSymbols(safe.excludeSymbols).slice(0, 12),
      ];
      if (safe.includeSymbols || safe.marketSort) {
        packed.push(safe.marketSort === 'mixed' ? 2 : (safe.marketSort === 'activity' ? 1 : 0), safe.includeSymbols || []);
      }
      return packed;
    }

    function unpackCardFiltersV2(compactFilters) {
      var list = Array.isArray(compactFilters) ? compactFilters : [];
      var minVolume = parseInt(list[0], 10);
      var maxVolume = parseInt(list[1], 10);
      var minVolatility = parseInt(list[2], 10);
      var minTicks = parseInt(list[3], 10);
      var maxResults = parseInt(list[4], 10);
      var excludeSymbols = Array.isArray(list[5]) ? list[5] : [];
      return sanitizeFilterState({
        minVolume: Number.isFinite(minVolume) ? minVolume : DEFAULT_FILTERS.minVolume,
        maxVolume: Number.isFinite(maxVolume) && maxVolume > 0 ? maxVolume : null,
        minVolatility15m: decodeCompactPercent(minVolatility),
        minTicks5m: Number.isFinite(minTicks) ? minTicks : DEFAULT_FILTERS.minTicks5m,
        maxResults: Number.isFinite(maxResults) && maxResults > 0 ? maxResults : DEFAULT_FILTERS.maxResults,
        excludeSymbols: normalizeExcludeSymbols(excludeSymbols),
        marketSort: list[6] === 2 ? 'mixed' : (list[6] === 1 ? 'activity' : 'volume'),
        includeSymbols: Array.isArray(list[7]) ? list[7] : [],
      });
    }

    function packCardTopEntryV2(entry) {
      var normalized = normalizeCardTopEntry(entry);
      if (!normalized) return null;
      return [
        normalizeCompactCardSymbol(normalized.symbol),
        Number.isFinite(normalized.score) ? normalized.score : null,
        Number.isFinite(normalized.volume24h) ? Math.max(0, Math.round(normalized.volume24h)) : 0,
        Number.isFinite(normalized.ticks5m) ? Math.max(0, Math.round(normalized.ticks5m)) : 0,
        encodeCompactPercent(normalized.volatility15m),
        normalized.btcDelta24h === null ? null : encodeCompactPercent(normalized.btcDelta24h),
      ];
    }

    function unpackCardTopEntryV2(compactEntry) {
      if (!Array.isArray(compactEntry) || compactEntry.length === 0) return null;
      var symbol = expandCompactCardSymbol(compactEntry[0]);
      if (!symbol) return null;

      var score = Number(compactEntry[1]);
      var volume24h = Number(compactEntry[2]);
      var ticks5m = Number(compactEntry[3]);
      var volatility15m = decodeCompactPercent(Number(compactEntry[4]));
      var btcRaw = compactEntry[5];

      return normalizeCardTopEntry({
        symbol: symbol,
        score: Number.isFinite(score) ? score : null,
        volume24h: Number.isFinite(volume24h) ? volume24h : null,
        ticks5m: Number.isFinite(ticks5m) ? ticks5m : null,
        volatility15m: volatility15m,
        btcDelta24h: btcRaw === null || btcRaw === undefined ? null : decodeCompactPercent(Number(btcRaw)),
      });
    }

    function sanitizeCardPayload(raw, options) {
      var source = raw && typeof raw === 'object' ? raw : {};
      var type = source.type === 'setup' ? 'setup' : 'filters';
      var createdAt = '';
      if (source.createdAt) {
        var parsedDate = new Date(source.createdAt);
        if (!isNaN(parsedDate.getTime())) {
          createdAt = parsedDate.toISOString();
        }
      }
      if (!createdAt) createdAt = new Date().toISOString();

      var theme = source.theme === 'light' ? 'light' : 'dark';
      var title = source.title ? String(source.title).trim().slice(0, 90) : '';
      var note = source.note ? String(source.note).trim().slice(0, 220) : '';
      var filters = sanitizeFilterState(source.filters);

      var payload = {
        v: CARD_PAYLOAD_VERSION,
        type: type,
        createdAt: createdAt,
        theme: theme,
        filters: filters,
      };
      if (title) payload.title = title;
      if (note) payload.note = note;

      if (type === 'setup') {
        var setupSummary = source.setupSummary && typeof source.setupSummary === 'object'
          ? source.setupSummary
          : {};
        var count = parseInt(setupSummary.count, 10);
        if (!Number.isFinite(count) || count < 0) count = Array.isArray(picks) ? picks.length : 0;
        var top = (Array.isArray(setupSummary.top) ? setupSummary.top : [])
          .map(normalizeCardTopEntry)
          .filter(function(item) { return !!item; })
          .slice(0, 3);
        if (!top.length) {
          payload.type = 'filters';
        } else {
          payload.setupSummary = { count: count, top: top };
        }
      }

      return payload;
    }

    function packCardPayloadV2(payload) {
      var safe = sanitizeCardPayload(payload, { allowVersionFallback: true });
      if (!safe) return null;

      var createdAtMs = getCardCreatedAtMs(safe);
      if (!Number.isFinite(createdAtMs)) return null;

      var packed = {
        v: CARD_PAYLOAD_VERSION,
        t: safe.type === 'setup' ? 's' : 'f',
        c: Math.floor(createdAtMs / 1000),
        m: safe.theme === 'light' ? 1 : 0,
        f: packCardFiltersV2(safe.filters),
      };

      var defaultTitle = getDefaultCardTitle(safe.type);
      var defaultNote = getDefaultCardNote(safe.type);
      var title = safe.title ? safe.title : '';
      var note = safe.note ? safe.note : '';
      if ((title && title !== defaultTitle) || (note && note !== defaultNote)) {
        packed.i = [title || '', note || ''];
      }

      if (safe.type === 'setup' && safe.setupSummary && Array.isArray(safe.setupSummary.top)) {
        var count = Number.isFinite(safe.setupSummary.count)
          ? Math.max(0, Math.round(safe.setupSummary.count))
          : safe.setupSummary.top.length;
        var compactTop = safe.setupSummary.top
          .map(packCardTopEntryV2)
          .filter(function(entry) { return !!entry; })
          .slice(0, 3);
        if (compactTop.length) {
          packed.h = [count].concat(compactTop);
        } else {
          packed.t = 'f';
        }
      }

      return packed;
    }

    function unpackCardPayloadV2(packed) {
      if (!packed || typeof packed !== 'object') return null;
      var type = packed.t === 's' ? 'setup' : 'filters';
      var createdAtSeconds = parseInt(packed.c, 10);
      if (!Number.isFinite(createdAtSeconds)) return null;

      var payload = {
        v: CARD_PAYLOAD_VERSION,
        type: type,
        createdAt: new Date(createdAtSeconds * 1000).toISOString(),
        theme: packed.m === 1 ? 'light' : 'dark',
        filters: unpackCardFiltersV2(packed.f),
      };

      if (Array.isArray(packed.i)) {
        var title = packed.i[0] ? String(packed.i[0]).trim().slice(0, 90) : '';
        var note = packed.i[1] ? String(packed.i[1]).trim().slice(0, 220) : '';
        if (title) payload.title = title;
        if (note) payload.note = note;
      }

      if (type === 'setup') {
        var rows = Array.isArray(packed.h) ? packed.h.slice() : [];
        var count = parseInt(rows.shift(), 10);
        var top = rows
          .map(unpackCardTopEntryV2)
          .filter(function(entry) { return !!entry; })
          .slice(0, 3);
        if (top.length) {
          payload.setupSummary = {
            count: Number.isFinite(count) && count >= 0 ? count : top.length,
            top: top,
          };
        } else {
          payload.type = 'filters';
        }
      }

      return payload;
    }

    function encodeCardPayload(payload) {
      var packed = packCardPayloadV2(payload);
      if (!packed) return '';
      return encodeBase64UrlUtf8(JSON.stringify(packed));
    }

    function decodeCardPayload(value, options) {
      var opts = options || {};
      var nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
      if (!value || typeof value !== 'string') {
        return { ok: false, error: 'missing' };
      }
      if (value.length > CARD_MAX_PARAM_LENGTH) {
        return { ok: false, error: 'too-large' };
      }

      var decoded = decodeBase64UrlUtf8(value);
      if (!decoded) return { ok: false, error: 'invalid' };

      try {
        var parsed = JSON.parse(decoded);
        var version = parseInt(parsed && parsed.v, 10);
        var expandedPayload = null;
        var createdAtMs = NaN;

        if (version === CARD_PAYLOAD_VERSION) {
          expandedPayload = unpackCardPayloadV2(parsed);
          if (!expandedPayload) return { ok: false, error: 'invalid' };
          createdAtMs = getCardCreatedAtMs(expandedPayload);
        } else if (version === CARD_PAYLOAD_LEGACY_VERSION) {
          expandedPayload = sanitizeCardPayload(parsed, { allowVersionFallback: false });
          createdAtMs = Date.parse(parsed.createdAt);
        } else {
          return { ok: false, error: 'unsupported-version' };
        }

        if (!Number.isFinite(createdAtMs)) {
          return { ok: false, error: 'invalid' };
        }

        var expiresAtMs = createdAtMs + CARD_MAX_AGE_MS;
        if (nowMs - createdAtMs > CARD_MAX_AGE_MS) {
          return {
            ok: false,
            error: 'expired',
            details: {
              createdAtMs: createdAtMs,
              expiresAtMs: expiresAtMs,
            },
          };
        }

        var payload = sanitizeCardPayload(expandedPayload, { allowVersionFallback: false });
        if (!payload) return { ok: false, error: 'invalid' };

        return {
          ok: true,
          payload: payload,
          details: {
            createdAtMs: createdAtMs,
            expiresAtMs: expiresAtMs,
            version: version,
          },
        };
      } catch (e) {
        return { ok: false, error: 'invalid' };
      }
    }

    function formatCardDateTime(timestampMs) {
      if (!Number.isFinite(timestampMs)) return '';
      var date = new Date(timestampMs);
      if (isNaN(date.getTime())) return '';
      return date.toLocaleString();
    }

    function formatCardErrorMessage(errorCode, details) {
      if (errorCode === 'too-large') {
        return 'This social card payload is too large to open. Create a smaller card and try again.';
      }
      if (errorCode === 'unsupported-version') {
        return 'This social card version is not supported by the current app.';
      }
      if (errorCode === 'expired') {
        var expiryText = formatCardDateTime(details && details.expiresAtMs);
        if (expiryText) {
          return 'This card expired on ' + expiryText + '. Generate a fresh card link.';
        }
        return 'This card has expired. Generate a fresh card link.';
      }
      if (errorCode === 'missing') {
        return 'No social card payload was provided in the link.';
      }
      return 'Unable to load social card payload. Please regenerate a fresh card link.';
    }
