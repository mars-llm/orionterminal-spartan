    function buildSocialCardUrl(payload, options) {
      var opts = options || {};
      var encodedPayload = encodeCardPayload(payload);
      var includeView = opts.includeView !== false;
      try {
        var url = new URL(window.location.href);
        url.search = '';
        url.hash = '';
        url.searchParams.set(CARD_PARAM_KEY, encodedPayload);
        if (includeView) {
          url.searchParams.set(CARD_VIEW_PARAM_KEY, CARD_VIEW_MODE);
        }
        return url.toString();
      } catch (e) {
        var base = window.location.href.split('#')[0].split('?')[0];
        var parts = [CARD_PARAM_KEY + '=' + encodeURIComponent(encodedPayload)];
        if (includeView) {
          parts.push(CARD_VIEW_PARAM_KEY + '=' + encodeURIComponent(CARD_VIEW_MODE));
        }
        return base + '?' + parts.join('&');
      }
    }

    function buildTopCardEntriesFromCurrentPicks() {
      if (!Array.isArray(picks) || picks.length === 0) return [];
      var symbolOrder = (candidateHighlights && Array.isArray(candidateHighlights.topSymbols) && candidateHighlights.topSymbols.length)
        ? candidateHighlights.topSymbols.slice(0, 3)
        : picks.slice(0, 3).map(function(pick) { return pick.symbol; });

      return symbolOrder.map(function(symbol) {
        var pick = picks.find(function(item) { return item.symbol === symbol; });
        if (!pick) return null;
        var highlight = candidateHighlights && candidateHighlights.bySymbol
          ? candidateHighlights.bySymbol[symbol]
          : null;
        var btcDelta = Number.isFinite(latestBtcChange24h)
          ? pick.priceChange24h - latestBtcChange24h
          : null;
        return normalizeCardTopEntry({
          symbol: pick.symbol,
          score: highlight && Number.isFinite(highlight.score) ? highlight.score : null,
          volume24h: pick.volume24h,
          ticks5m: pick.ticks5m,
          volatility15m: pick.volatility15m,
          btcDelta24h: btcDelta,
        });
      }).filter(function(entry) { return !!entry; }).slice(0, 3);
    }

    function buildSocialCardPayloadFromState() {
      var topEntries = buildTopCardEntriesFromCurrentPicks();
      var resultSnapshot = topEntries.length > 0 && lastSuccessfulScanSnapshot
        ? lastSuccessfulScanSnapshot
        : null;
      var payload = {
        v: CARD_PAYLOAD_VERSION,
        type: 'filters',
        createdAt: resultSnapshot ? resultSnapshot.createdAt : new Date().toISOString(),
        theme: getCurrentThemeMode(),
        filters: sanitizeFilterState(resultSnapshot ? resultSnapshot.filters : currentFilters),
        title: getDefaultCardTitle('filters'),
        note: getDefaultCardNote('filters'),
      };

      if (topEntries.length > 0) {
        payload.type = 'setup';
        payload.title = getDefaultCardTitle('setup');
        payload.note = getDefaultCardNote('setup');
        if (resultSnapshot && resultSnapshot.coverage && resultSnapshot.coverage.limited) {
          payload.note = (resultSnapshot.coverage.preview ? 'Limited Orion preview. ' : 'Partial source data. ') + payload.note;
        }
        if (resultSnapshot && resultSnapshot.coverage && resultSnapshot.coverage.source === 'binance') {
          payload.note = 'Binance shortlist: ' + resultSnapshot.coverage.selectedCount + ' markets. ' + payload.note;
        }
        payload.setupSummary = {
          count: picks.length,
          top: topEntries,
        };
      }

      return sanitizeCardPayload(payload, { allowVersionFallback: true });
    }

    function setSocialCardReady(ready) {
      var isReady = !!ready;
      window.__ORION_SOCIAL_CARD_READY__ = isReady;
      var root = document.getElementById('socialCardRoot');
      if (root) {
        root.setAttribute('data-ready', isReady ? 'true' : 'false');
      }
    }

    function renderSocialCardFilterChips(container, filters) {
      if (!container || !filters) return;
      var entries = [
        { label: 'Min VolUSD', value: formatVolume(filters.minVolume || 0) },
        { label: 'Max VolUSD', value: filters.maxVolume ? formatVolume(filters.maxVolume) : 'No limit' },
        { label: 'Min Vol15m', value: formatPercent(filters.minVolatility15m || 0, 2) },
        { label: 'Min Ticks5m', value: String(filters.minTicks5m || 0) },
        { label: 'Max Results', value: String(filters.maxResults || 0) },
      ];
      entries.forEach(function(entry) {
        var chip = document.createElement('span');
        chip.className = 'social-card-chip';
        chip.textContent = entry.label + ': ' + entry.value;
        container.appendChild(chip);
      });
      if (filters.excludeSymbols && filters.excludeSymbols.length) {
        var chip = document.createElement('span');
        chip.className = 'social-card-chip';
        chip.textContent = 'Exclude: ' + filters.excludeSymbols.slice(0, 6).join(', ');
        container.appendChild(chip);
      }
      if (filters.includeSymbols || filters.marketSort) {
        var scopeChip = document.createElement('span');
        scopeChip.className = 'social-card-chip';
        scopeChip.textContent = filters.includeSymbols ? 'Only: ' + filters.includeSymbols.join(', ')
          : (filters.marketSort === 'mixed' ? 'Shortlist: mixed signals' : 'Shortlist: top 20 by 24h trades');
        container.appendChild(scopeChip);
      }
    }

    function getCardFreshness(payload) {
      if (!payload || !payload.createdAt) return null;
      var createdAtMs = Date.parse(payload.createdAt);
      if (!Number.isFinite(createdAtMs)) return null;
      var ageMs = Math.max(0, Date.now() - createdAtMs);
      return {
        state: ageMs <= 24 * 60 * 60 * 1000 ? 'fresh' : 'aging',
      };
    }

    function summarizeCardBtcBias(entries) {
      var deltas = (Array.isArray(entries) ? entries : [])
        .map(function(entry) { return entry && entry.btcDelta24h; })
        .filter(function(value) { return Number.isFinite(value); });
      if (!deltas.length) return '';

      var sum = deltas.reduce(function(total, value) {
        return total + value;
      }, 0);
      var avg = sum / deltas.length;
      if (!Number.isFinite(avg)) return '';
      var tone = Math.abs(avg) < 0.4 ? 'Mixed' : (avg > 0 ? 'Bullish' : 'Bearish');
      return 'BTC Δ bias: ' + tone + ' ' + formatChange(avg);
    }

    function appendSocialCardContextChip(container, text, extraClass) {
      if (!container || !text) return;
      var chip = document.createElement('span');
      chip.className = 'social-card-chip' + (extraClass ? ' ' + extraClass : '');
      chip.textContent = text;
      container.appendChild(chip);
    }

    function renderSocialCardContext(container, payload) {
      if (!container || !payload) return;

      var freshness = getCardFreshness(payload);
      if (freshness) {
        appendSocialCardContextChip(
          container,
          freshness.state === 'fresh' ? 'Fresh' : 'Aging',
          'social-card-chip-status ' + freshness.state
        );
      }

      if (payload.type !== 'setup' || !payload.setupSummary) return;
      if (Number.isFinite(payload.setupSummary.count)) {
        appendSocialCardContextChip(
          container,
          'Setups at capture: ' + payload.setupSummary.count,
          'social-card-chip-neutral'
        );
      }

      var top = Array.isArray(payload.setupSummary.top) ? payload.setupSummary.top : [];
      if (top.length && Number.isFinite(top[0].score)) {
        appendSocialCardContextChip(
          container,
          'Top score: ' + top[0].score + '/100',
          'social-card-chip-neutral'
        );
      }

      var btcBias = summarizeCardBtcBias(top);
      if (btcBias) {
        appendSocialCardContextChip(container, btcBias, 'social-card-chip-neutral');
      }
    }

    function renderSocialCard(payload, errorMessage) {
      var root = document.getElementById('socialCardRoot');
      if (!root) return;
      root.textContent = '';
      setSocialCardReady(false);

      if (errorMessage) {
        root.removeAttribute('data-card-theme');
        var err = document.createElement('div');
        err.className = 'social-card-error';
        err.textContent = errorMessage;
        root.appendChild(err);
        setSocialCardReady(true);
        return;
      }

      root.setAttribute('data-card-theme', payload.theme === 'light' ? 'light' : 'dark');

      var surface = document.createElement('article');
      surface.className = 'social-card-surface';

      var head = document.createElement('div');
      head.className = 'social-card-head';

      var titleWrap = document.createElement('div');
      var title = document.createElement('div');
      title.className = 'social-card-title';
      title.textContent = payload.title || (payload.type === 'setup' ? 'Top setup snapshot' : 'Filter setup snapshot');
      titleWrap.appendChild(title);

      if (payload.note) {
        var note = document.createElement('div');
        note.className = 'social-card-note';
        note.textContent = payload.note;
        titleWrap.appendChild(note);
      }

      var meta = document.createElement('div');
      meta.className = 'social-card-meta';
      var timestamp = new Date(payload.createdAt);
      meta.textContent = 'Captured: ' + (isNaN(timestamp.getTime()) ? payload.createdAt : timestamp.toLocaleString());

      head.appendChild(titleWrap);
      head.appendChild(meta);
      surface.appendChild(head);

      var contextChips = document.createElement('div');
      contextChips.className = 'social-card-context';
      renderSocialCardContext(contextChips, payload);
      if (contextChips.childNodes.length) {
        surface.appendChild(contextChips);
      }

      var filterChips = document.createElement('div');
      filterChips.className = 'social-card-filters';
      renderSocialCardFilterChips(filterChips, payload.filters);
      surface.appendChild(filterChips);

      if (payload.type === 'setup' && payload.setupSummary && Array.isArray(payload.setupSummary.top) && payload.setupSummary.top.length) {
        var list = document.createElement('div');
        list.className = 'social-card-list';
        payload.setupSummary.top.forEach(function(entry, idx) {
          var item = document.createElement('div');
          item.className = 'social-card-entry';

          var entryHead = document.createElement('div');
          entryHead.className = 'social-card-entry-head';

          var left = document.createElement('div');
          var rank = document.createElement('div');
          rank.className = 'social-card-rank';
          rank.textContent = 'Top ' + (idx + 1);
          var symbol = document.createElement('div');
          symbol.className = 'social-card-symbol';
          symbol.textContent = entry.symbol;
          left.appendChild(rank);
          left.appendChild(symbol);

          entryHead.appendChild(left);
          if (Number.isFinite(entry.score)) {
            var score = document.createElement('span');
            score.className = 'social-card-score';
            score.textContent = entry.score + '/100';
            entryHead.appendChild(score);
          }
          item.appendChild(entryHead);

          var metrics = document.createElement('div');
          metrics.className = 'social-card-metrics';
          if (Number.isFinite(entry.volume24h)) {
            var vol = document.createElement('span');
            vol.className = 'social-card-metric';
            vol.textContent = 'VolUSD ' + formatVolume(entry.volume24h);
            metrics.appendChild(vol);
          }
          if (Number.isFinite(entry.ticks5m)) {
            var ticks = document.createElement('span');
            ticks.className = 'social-card-metric';
            ticks.textContent = '5m ' + entry.ticks5m.toLocaleString();
            metrics.appendChild(ticks);
          }
          if (Number.isFinite(entry.volatility15m)) {
            var vol15 = document.createElement('span');
            vol15.className = 'social-card-metric';
            vol15.textContent = 'Vol15m ' + formatPercent(entry.volatility15m, 2);
            metrics.appendChild(vol15);
          }
          if (Number.isFinite(entry.btcDelta24h)) {
            var btc = document.createElement('span');
            btc.className = 'social-card-metric';
            btc.textContent = 'BTC Δ ' + formatChange(entry.btcDelta24h);
            metrics.appendChild(btc);
          }

          item.appendChild(metrics);
          list.appendChild(item);
        });
        surface.appendChild(list);
      }

      var footer = document.createElement('div');
      footer.className = 'social-card-footer';
      if (payload.type === 'setup' && payload.setupSummary && Number.isFinite(payload.setupSummary.count)) {
        footer.textContent = payload.setupSummary.count + ' setups matched at capture time · Not financial advice.';
      } else {
        footer.textContent = 'Filter-focused card · Run a fresh scan for live setups.';
      }
      surface.appendChild(footer);

      root.appendChild(surface);
      setSocialCardReady(true);
    }

    function openSocialCardModal(payload, cardUrl, options) {
      var opts = options || {};
      socialCardState.payload = payload || null;
      socialCardState.url = cardUrl || '';
      socialCardState.onlyMode = !!opts.onlyMode;

      var modal = document.getElementById('socialCardModal');
      var shareXBtn = document.getElementById('socialCardShareXBtn');
      var shareFacebookBtn = document.getElementById('socialCardShareFacebookBtn');
      var copyBtn = document.getElementById('socialCardCopyBtn');

      if (shareXBtn) {
        if (socialCardState.url) {
          shareXBtn.href = buildSocialCardXShareUrl(socialCardState.url, socialCardState.payload);
          shareXBtn.removeAttribute('aria-disabled');
        } else {
          shareXBtn.href = '#';
          shareXBtn.setAttribute('aria-disabled', 'true');
        }
      }

      if (shareFacebookBtn) {
        if (socialCardState.url) {
          shareFacebookBtn.href = buildSocialCardFacebookShareUrl(socialCardState.url, socialCardState.payload);
          shareFacebookBtn.removeAttribute('aria-disabled');
        } else {
          shareFacebookBtn.href = '#';
          shareFacebookBtn.setAttribute('aria-disabled', 'true');
        }
      }

      if (copyBtn) {
        copyBtn.disabled = !socialCardState.url;
      }

      renderSocialCard(payload, opts.errorMessage || '');
      showManagedDialog(modal, opts.onlyMode ? '.modal' : '#socialCardClose', opts.returnFocus);
    }

    function closeSocialCardModal() {
      if (socialCardState.onlyMode) return;
      var modal = document.getElementById('socialCardModal');
      hideManagedDialog(modal);
    }

    function truncateShareText(text, maxLength) {
      var value = String(text || '').trim();
      if (!value) return '';
      var limit = Number.isFinite(maxLength) ? Math.max(24, Math.round(maxLength)) : 280;
      if (value.length <= limit) return value;
      return value.slice(0, limit - 1).trim().replace(/[.,;:!?\\-–—\\s]+$/, '') + '…';
    }

    function buildSocialCardFilterSummary(payload) {
      var filters = sanitizeFilterState(payload && payload.filters ? payload.filters : {});
      var parts = [
        'Vol ≥ $' + formatVolume(filters.minVolume || 0),
        '5m ticks ≥ ' + (filters.minTicks5m || 0),
        'Vol15m ≥ ' + formatPercent(filters.minVolatility15m || 0, 2),
      ];
      if (filters.maxResults) {
        parts.push('Top ' + filters.maxResults);
      }
      if (filters.maxVolume) {
        parts.push('Cap ≤ $' + formatVolume(filters.maxVolume));
      }
      if (filters.excludeSymbols && filters.excludeSymbols.length) {
        parts.push(filters.excludeSymbols.length + ' majors excluded');
      }
      return parts.join(' • ');
    }

    function buildSocialCardTopSummary(payload) {
      var top = payload && payload.setupSummary && Array.isArray(payload.setupSummary.top)
        ? payload.setupSummary.top
        : [];
      return top.slice(0, 3).map(function(entry) {
        var symbol = normalizeCompactCardSymbol(entry && entry.symbol);
        if (!symbol) return '';
        if (Number.isFinite(entry && entry.score)) {
          return symbol + ' ' + Math.round(entry.score) + '/100';
        }
        return symbol;
      }).filter(function(item) { return !!item; }).join(' · ');
    }

    function buildSocialCardXShareText(payload) {
      var safe = sanitizeCardPayload(payload, { allowVersionFallback: true });
      var filterSummary = buildSocialCardFilterSummary(safe);
      if (safe.type === 'setup') {
        var topSummary = buildSocialCardTopSummary(safe);
        var setupText = '🚨 Futures setups heating up: ' + (topSummary || 'Top movers spotted') + '. ' + filterSummary + '. Full card ↓';
        return truncateShareText(setupText, CARD_SHARE_X_TEXT_MAX);
      }
      var filterText = '🎯 Futures filter setup to track: ' + filterSummary + '. Run it live ↓';
      return truncateShareText(filterText, CARD_SHARE_X_TEXT_MAX);
    }

    function buildSocialCardFacebookCaption(payload) {
      var safe = sanitizeCardPayload(payload, { allowVersionFallback: true });
      var filterSummary = buildSocialCardFilterSummary(safe);
      if (safe.type === 'setup') {
        var topSummary = buildSocialCardTopSummary(safe);
        var setupCaption = 'Top futures setups snapshot: ' + (topSummary || 'High-activity movers') + '. ' + filterSummary + '.';
        return truncateShareText(setupCaption, 260);
      }
      var filterCaption = 'Futures filter snapshot: ' + filterSummary + '.';
      return truncateShareText(filterCaption, 260);
    }

    function buildSocialCardXShareUrl(cardUrl, payload) {
      if (!cardUrl) return '#';
      var text = buildSocialCardXShareText(payload);
      return 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(cardUrl);
    }

    function buildSocialCardFacebookShareUrl(cardUrl, payload) {
      if (!cardUrl) return '#';
      var caption = buildSocialCardFacebookCaption(payload);
      return 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(cardUrl) + '&quote=' + encodeURIComponent(caption);
    }

    function openSocialCardFromQuery() {
      var cardValue = '';
      var view = '';
      try {
        var params = new URLSearchParams(window.location.search);
        cardValue = params.get(CARD_PARAM_KEY) || '';
        view = (params.get(CARD_VIEW_PARAM_KEY) || '').trim().toLowerCase();
      } catch (e) {
        cardValue = '';
        view = '';
      }

      var isCardOnly = view === CARD_VIEW_MODE;
      if (!cardValue && !isCardOnly) return false;

      if (isCardOnly) {
        document.body.classList.add('social-card-only');
        socialCardState.onlyMode = true;
      }

      if (!cardValue) {
        openSocialCardModal(null, '', {
          onlyMode: isCardOnly,
          errorMessage: formatCardErrorMessage('missing'),
        });
        return true;
      }

      var decoded = decodeCardPayload(cardValue);
      if (!decoded.ok) {
        openSocialCardModal(null, '', {
          onlyMode: isCardOnly,
          errorMessage: formatCardErrorMessage(decoded.error, decoded.details),
        });
        return true;
      }

      var payload = decoded.payload;
      var cardUrl = buildSocialCardUrl(payload, { includeView: true });
      openSocialCardModal(payload, cardUrl, { onlyMode: isCardOnly });
      return true;
    }

    async function copySymbol(symbol) {
      var clean = symbol.replace('/', '');
      try {
        var success = await copyTextToClipboard(clean);
        if (success) {
          showToast(clean + ' copied');
        } else {
          showToast('Failed to copy', 'error');
        }
      } catch (e) {
        showToast('Failed to copy', 'error');
      }
    }

    async function copyWatchlist() {
      if (picks.length === 0) return;

      var watchlist = picks.map(function(p) {
        var clean = p.symbol.replace('/', '');
        return 'BINANCE:' + clean + '.P';
      }).join(',');

      try {
        var success = await copyTextToClipboard(watchlist);
        if (success) {
          showToast('Watchlist copied to clipboard');
        } else {
          showToast('Failed to copy', 'error');
        }
      } catch (e) {
        showToast('Failed to copy', 'error');
      }
    }

    function handleShareSocialCard() {
      var payload = buildSocialCardPayloadFromState();
      var cardUrl = buildSocialCardUrl(payload, { includeView: true });
      openSocialCardModal(payload, cardUrl, {
        onlyMode: false,
        returnFocus: document.getElementById('shareSocialCardBtn'),
      });
      trackEvent('share_social_card_clicked', {
        type: payload.type,
        picks: picks.length,
        maxResults: payload.filters.maxResults,
      });
    }

    async function downloadStandaloneHtml() {
      if (window.location.protocol === 'file:') {
        showToast('To share this app, copy the original HTML file from your device.', 'error');
        return;
      }

      try {
        var source = new URL('./index.html', window.location.href);
        if (source.protocol !== 'https:' && !(source.protocol === 'http:' && LOOPBACK_PROXY_HOSTS.has(source.hostname))) {
          throw new Error('Unsupported source');
        }
        source.username = '';
        source.password = '';
        // Request the unpersonalized app shell. Its service-worker cache can also serve it offline.
        var response = await fetch(source.href, getSafeFetchOptions({
          mode: 'same-origin', redirect: 'error', headers: { Accept: 'text/html' },
        }));
        var directory = new URL('./', source).href;
        if (!response.ok || response.redirected || (response.url !== source.href && response.url !== directory) ||
            !/^text\/html(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '')) {
          throw new Error('Original HTML unavailable');
        }
        var html = await response.text();
        if (!html.startsWith('<!DOCTYPE html>') || !html.includes('<meta name="application-name" content="Spartan Orion Screener">') ||
            !/<button\b[^>]*\bid="scanBtn"/.test(html) || !/<\/html>\s*$/i.test(html)) {
          throw new Error('Not the original app');
        }

        var blob = new Blob([html], { type: 'text/html' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'spartan-orion-screener.html';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);
        showToast('Download started');
      } catch (e) {
        showToast('Original HTML unavailable. Retry from the hosted app or copy the original file.', 'error');
      }
    }
