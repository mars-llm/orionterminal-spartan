    // =============================================================================
    // Chart Preview (Lightweight Charts)
    // =============================================================================

    const IDLE_CHART_HOVER = { phase: 'idle' };
    let chartHoverState = IDLE_CHART_HOVER;
    var chartTimeframeTimeout = null;
    var chartPreviewAbortController = null;
    var chartPreviewRequestId = 0;
    var chartPreviewLayoutSyncRaf = null;
    var currentPreviewSymbol = null;
    var currentPreviewSettings = null;
    var currentPreviewLoadedAt = 0;
    var currentPreviewCard = null;
    var currentPreviewSource = null;
    var isChartMaximized = false;
    var isPreviewHovered = false;

    function cancelPendingChartHover() {
      if (chartHoverState.phase !== 'pending') return;
      clearTimeout(chartHoverState.timer);
      chartHoverState = IDLE_CHART_HOVER;
    }

    function cancelChartTimeframeRefresh() {
      clearTimeout(chartTimeframeTimeout);
      chartTimeframeTimeout = null;
    }

    function scheduleChartTimeframeRefresh() {
      cancelChartTimeframeRefresh();
      var preview = document.getElementById('chartPreview');
      if (!currentPreviewSymbol || !currentPreviewCard || !preview.classList.contains('visible')) return;
      if (chartPreviewAbortController) chartPreviewAbortController.abort();
      chartPreviewRequestId += 1;
      currentPreviewSettings = null;
      currentPreviewLoadedAt = 0;
      currentPreviewSource = null;
      updateChartPreviewBadge(null);
      document.getElementById('chartPreviewTimeframe').textContent = chartSettings.timeframe;
      document.getElementById('chartPreviewTimeframeSelect').value = chartSettings.timeframe;
      document.getElementById('chartContainer').style.display = 'none';
      document.getElementById('chartPreviewLegend').style.display = 'none';
      var loading = document.getElementById('chartPreviewLoading');
      loading.textContent = 'Loading chart...';
      loading.classList.remove('hidden');
      var symbol = currentPreviewSymbol, card = currentPreviewCard;
      chartTimeframeTimeout = setTimeout(function() {
        chartTimeframeTimeout = null;
        showChartPreview(symbol, card);
      }, 150);
    }

    function scheduleChartPreviewLayoutSync() {
      if (chartPreviewLayoutSyncRaf) return;
      if (!currentPreviewCard) return;
      var preview = document.getElementById('chartPreview');
      if (!preview || !preview.classList.contains('visible')) return;

      chartPreviewLayoutSyncRaf = requestAnimationFrame(function() {
        chartPreviewLayoutSyncRaf = null;
        if (!currentPreviewCard || !preview.classList.contains('visible')) return;
        applyPreviewLayout(getPreviewLayout(currentPreviewCard));
      });
    }

    function getCssVar(name, fallback) {
      var value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return value || fallback;
    }

    function getChartThemeColors() {
      return {
        background: getCssVar('--chart-bg', '#131722'),
        text: getCssVar('--chart-text', '#64748b'),
        grid: getCssVar('--chart-grid', 'rgba(71, 85, 105, 0.2)'),
        border: getCssVar('--chart-border', 'rgba(71, 85, 105, 0.5)'),
      };
    }

    function getVolUsdColors() {
      return {
        barUp: getCssVar('--volusd-bar-up', '#0f172a'),
        barDown: getCssVar('--volusd-bar-down', '#0f172a'),
        ma: getCssVar('--volusd-ma-up', getCssVar('--volusd-ma-down', '#ef4444')),
        extreme: getCssVar('--volusd-extreme', '#ef4444'),
      };
    }

    function getSrColors() {
      return {
        sr15m: getCssVar('--sr-15m-color', '#f59e0b'),
        sr1h: getCssVar('--sr-1h-color', '#22d3ee'),
        sr4h: getCssVar('--sr-4h-color', '#60a5fa'),
        sr1d: getCssVar('--sr-1d-color', '#fb7185'),
      };
    }

    function refreshOpenChartPreviewAppearance() {
      if (!chartInstance) return;

      var chartTheme = getChartThemeColors();
      var volUsdColors = getVolUsdColors();
      var candleUp = getCssVar('--candle-up', '#22c55e');
      var candleDown = getCssVar('--candle-down', '#ef4444');

      chartInstance.applyOptions({
        layout: {
          background: { type: 'solid', color: chartTheme.background },
          textColor: chartTheme.text,
        },
        grid: {
          vertLines: { color: chartTheme.grid },
          horzLines: { color: chartTheme.grid },
        },
        rightPriceScale: {
          borderColor: chartTheme.border,
        },
        timeScale: {
          borderColor: chartTheme.border,
        },
      });

      if (chartCandleSeries) {
        chartCandleSeries.applyOptions({
          upColor: candleUp,
          downColor: candleDown,
          borderUpColor: candleUp,
          borderDownColor: candleDown,
          wickUpColor: candleUp,
          wickDownColor: candleDown,
        });
      }

      if (chartVolumeSeries) {
        chartVolumeSeries.applyOptions({
          color: volUsdColors.barUp,
        });
      }
      if (chartVolMaSeries) {
        chartVolMaSeries.applyOptions({
          color: volUsdColors.ma,
        });
      }
      if (chartVolExtremeSeries) {
        chartVolExtremeSeries.applyOptions({
          color: volUsdColors.extreme,
        });
      }
    }

    function updateChartPreviewBadge(source) {
      var badge = document.getElementById('chartPreviewBadge');
      if (!badge) return;
      if (source && source.isSpot) {
        badge.textContent = 'Spot data';
        badge.title = 'Futures unavailable; showing spot data via ' + source.label;
        badge.classList.add('visible');
      } else {
        badge.textContent = '';
        badge.title = '';
        badge.classList.remove('visible');
      }
    }

    function updateChartPreviewCandidateBadge(symbol) {
      var wrap = document.getElementById('chartPreviewCandidateWrap');
      var badge = document.getElementById('chartPreviewCandidateBadge');
      var tooltip = document.getElementById('chartPreviewCandidateTooltip');
      if (!wrap || !badge || !tooltip) return;

      var highlight = (candidateHighlights && candidateHighlights.bySymbol)
        ? candidateHighlights.bySymbol[symbol]
        : null;

      if (!highlight || !highlight.topRank) {
        wrap.classList.remove('visible');
        setCandidateTooltipOpen(wrap, false);
        badge.textContent = '';
        tooltip.textContent = '';
        return;
      }

      wrap.classList.add('visible');
      setCandidateTooltipOpen(wrap, false);
      var total = candidateHighlights.total || (Array.isArray(picks) ? picks.length : 0);
      setCandidateBadgeContent(badge, symbol, highlight, total, tooltip);
    }

    function formatFundingRate(fundingRate) {
      if (!Number.isFinite(fundingRate)) return '—';
      var pct = fundingRate * 100;
      var abs = Math.abs(pct);
      var decimals = abs < 0.01 ? 4 : (abs < 0.1 ? 3 : 2);
      var sign = pct >= 0 ? '+' : '';
      return sign + pct.toFixed(decimals) + '%';
    }

    function createChartStatChip(label, valueText, valueClass) {
      var chip = document.createElement('div');
      chip.className = 'chart-stat';

      var labelSpan = document.createElement('span');
      labelSpan.className = 'chart-stat-label';
      labelSpan.textContent = label;

      var valueSpan = document.createElement('span');
      valueSpan.className = 'chart-stat-value' + (valueClass ? ' ' + valueClass : '');
      valueSpan.textContent = valueText;

      chip.appendChild(labelSpan);
      chip.appendChild(valueSpan);
      return chip;
    }

    function clearChartPreviewStats() {
      var stats = document.getElementById('chartPreviewStats');
      if (!stats) return;
      stats.textContent = '';
      stats.classList.remove('visible');
    }

    function renderChartPreviewStats(symbol, highlight, pick, extras, extrasState) {
      var stats = document.getElementById('chartPreviewStats');
      if (!stats) return;

      if (!symbol) {
        clearChartPreviewStats();
        return;
      }

      stats.textContent = '';

      if (highlight && Number.isFinite(highlight.score)) {
        stats.appendChild(createChartStatChip('Score', highlight.score + '/100'));
      }

      if (pick && Number.isFinite(pick.priceChange1h)) {
        var change1hClass = pick.priceChange1h >= 0 ? 'positive' : 'negative';
        stats.appendChild(createChartStatChip('1h', formatChange(pick.priceChange1h), change1hClass));
      }

      if (pick && Number.isFinite(pick.priceChange4h)) {
        var change4hClass = pick.priceChange4h >= 0 ? 'positive' : 'negative';
        stats.appendChild(createChartStatChip('4h', formatChange(pick.priceChange4h), change4hClass));
      }

      if (!extras && extrasState === 'deferred') {
        stats.classList.toggle('visible', stats.childNodes.length > 0);
        scheduleChartPreviewLayoutSync();
        return;
      }

      var fundingValue = '—';
      var fundingClass = '';
      if (extras && Number.isFinite(extras.fundingRate)) {
        fundingValue = formatFundingRate(extras.fundingRate);
        fundingClass = extras.fundingRate >= 0 ? 'positive' : 'negative';
      } else if (extrasState === 'loading') {
        fundingValue = 'Loading…';
      } else if (extrasState === 'error') {
        fundingValue = 'Unavailable';
      } else if (extrasState === 'paused') {
        fundingValue = 'Deferred';
      }
      stats.appendChild(createChartStatChip('Funding', fundingValue, fundingClass));

      var oiValue = '—';
      if (extras && Number.isFinite(extras.openInterestUsd)) {
        oiValue = '$' + formatVolume(extras.openInterestUsd);
      } else if (extrasState === 'loading') {
        oiValue = 'Loading…';
      } else if (extrasState === 'error') {
        oiValue = 'Unavailable';
      } else if (extrasState === 'paused') {
        oiValue = 'Deferred';
      }
      stats.appendChild(createChartStatChip('OI', oiValue));

      stats.classList.add('visible');
      scheduleChartPreviewLayoutSync();
    }

    function updateChartPreviewStats(symbol, requestId, signal, allowFetch) {
      if (!symbol) {
        clearChartPreviewStats();
        return;
      }

      var pick = Array.isArray(picks) ? picks.find(function(p) { return p.symbol === symbol; }) : null;
      var highlight = candidateHighlights && candidateHighlights.bySymbol ? candidateHighlights.bySymbol[symbol] : null;
      var cleanSymbol = getCleanSymbol(symbol);
      var cacheKey = getFuturesExtrasCacheKey(cleanSymbol);
      var cached = getCachedEntry(cacheKey);
      var cachedExtras = cached && cached.data ? cached.data : null;

      if (cachedExtras) {
        renderChartPreviewStats(symbol, highlight, pick, cachedExtras, 'ready');
        return;
      }

      if (!allowFetch) {
        renderChartPreviewStats(symbol, highlight, pick, null, 'deferred');
        return;
      }

      renderChartPreviewStats(symbol, highlight, pick, null, 'loading');

      getFuturesExtras(symbol, signal).then(function(extras) {
        if (requestId !== chartPreviewRequestId) return;
        if (!extras) {
          renderChartPreviewStats(symbol, highlight, pick, null, 'error');
          return;
        }
        renderChartPreviewStats(symbol, highlight, pick, extras, 'ready');
      }).catch(function(err) {
        if (requestId !== chartPreviewRequestId) return;
        if (err && err.name === 'AbortError') return;
        renderChartPreviewStats(symbol, highlight, pick, null, err && err.isLocalBudget ? 'paused' : 'error');
      });
    }

    function buildVolUsdSeries(candles) {
      var bars = [];
      var ma = [];
      var extreme = [];
      var colors = getVolUsdColors();
      var len = VOLUSD_SETTINGS.maLength;
      var alpha = 2 / (len + 1);
      var sum = 0;
      var prevMa = null;

      for (var i = 0; i < candles.length; i += 1) {
        var candle = candles[i];
        var vol = candle.volume * candle.close;

        sum += vol;
        if (i >= len) {
          var oldCandle = candles[i - len];
          sum -= oldCandle.volume * oldCandle.close;
        }

        var sma = i >= len - 1 ? sum / len : null;
        var maValue = null;
        if (sma !== null && !Number.isNaN(sma)) {
          if (prevMa === null) {
            maValue = sma;
          } else {
            maValue = alpha * vol + (1 - alpha) * prevMa;
          }
        }

        var isUp = candle.close >= candle.open;
        var volToDisplay = vol;
        if (VOLUSD_SETTINGS.reverseRed && !isUp) {
          volToDisplay = -vol;
        }

        if (VOLUSD_SETTINGS.hideSmall) {
          if (maValue === null || volToDisplay < maValue * VOLUSD_SETTINGS.smallPer) {
            volToDisplay = 0;
          }
        }

        bars.push({
          time: candle.time,
          value: volToDisplay,
          color: isUp ? colors.barUp : colors.barDown,
        });

        if (maValue === null) {
          ma.push({ time: candle.time });
          if (VOLUSD_SETTINGS.showExtreme) {
            extreme.push({ time: candle.time });
          }
        } else {
          ma.push({ time: candle.time, value: maValue });

          if (VOLUSD_SETTINGS.showExtreme) {
            extreme.push({ time: candle.time, value: maValue * VOLUSD_SETTINGS.extremeRate });
          }
        }

        if (maValue !== null) {
          prevMa = maValue;
        }
      }

      return {
        bars: bars,
        ma: ma,
        extreme: VOLUSD_SETTINGS.showExtreme ? extreme : [],
      };
    }

    function getChartPriceFormat(candles) {
      var precision = 2;
      (Array.isArray(candles) ? candles : []).forEach(function(candle) {
        ['open', 'high', 'low', 'close'].forEach(function(key) {
          var price = candle && candle[key];
          if (!Number.isFinite(price) || price <= 0) return;
          // Infer display resolution from loaded OHLC data, not an exchange tick-size request.
          // Fifteen significant digits exclude binary arithmetic noise in normalized numbers.
          var parts = Number(price.toPrecision(15)).toString().split('e');
          var decimals = (parts[0].split('.')[1] || '').length - Number(parts[1] || 0);
          precision = Math.max(precision, decimals, 3 - Math.floor(Math.log10(price)));
        });
      });
      var minMove = Number('1e-' + Math.min(precision, 308));
      // The library's built-in fixed-point formatter loses accuracy at high precision.
      return { type: 'custom', minMove: minMove, formatter: function(price) {
        if (!Number.isFinite(price)) return '—';
        // Keep extreme subdecimal labels readable instead of rounding them to zero.
        return precision > 16 ? Number(price.toPrecision(15)).toString() : price.toFixed(precision);
      } };
    }

    function createChart(container, width, height, candles) {
      var chartTheme = getChartThemeColors();
      var volUsdColors = getVolUsdColors();
      var candleUp = getCssVar('--candle-up', '#22c55e');
      var candleDown = getCssVar('--candle-down', '#ef4444');
      // Destroy existing chart
      if (chartInstance) {
        chartInstance.remove();
        chartInstance = null;
        chartCandleSeries = null;
        chartSRLines = [];
        chartVolumeSeries = null;
        chartVolMaSeries = null;
        chartVolExtremeSeries = null;
      }

      chartInstance = LightweightCharts.createChart(container, {
        width: width,
        height: height,
        layout: {
          background: { type: 'solid', color: chartTheme.background },
          textColor: chartTheme.text,
        },
        grid: {
          vertLines: { color: chartTheme.grid },
          horzLines: { color: chartTheme.grid },
        },
        crosshair: {
          mode: LightweightCharts.CrosshairMode.Normal,
        },
        rightPriceScale: {
          borderColor: chartTheme.border,
          scaleMargins: { top: 0.1, bottom: 0.1 },
        },
        timeScale: {
          borderColor: chartTheme.border,
          timeVisible: true,
          secondsVisible: false,
        },
        handleScroll: false,
        handleScale: false,
      });

      chartCandleSeries = chartInstance.addCandlestickSeries({
        priceFormat: getChartPriceFormat(candles),
        upColor: candleUp,
        downColor: candleDown,
        borderUpColor: candleUp,
        borderDownColor: candleDown,
        wickUpColor: candleUp,
        wickDownColor: candleDown,
      });

      if (isChartMaximized) {
        chartVolumeSeries = chartInstance.addHistogramSeries({
          color: volUsdColors.barUp,
          priceFormat: { type: 'volume' },
          priceScaleId: 'vol',
          title: 'VolUSD',
          priceLineVisible: false,
          lastValueVisible: true,
        });

        chartVolMaSeries = chartInstance.addLineSeries({
          color: volUsdColors.ma,
          lineWidth: 2,
          priceScaleId: 'vol',
          priceFormat: { type: 'volume' },
          title: 'VolUSD MA',
          priceLineVisible: false,
          lastValueVisible: true,
        });

        chartVolExtremeSeries = chartInstance.addLineSeries({
          color: volUsdColors.extreme,
          lineWidth: 1,
          priceScaleId: 'vol',
          lineStyle: LightweightCharts.LineStyle.Dashed,
          priceFormat: { type: 'volume' },
          title: 'VolUSD Extreme',
          priceLineVisible: false,
          lastValueVisible: true,
        });

        chartInstance.priceScale('vol').applyOptions({
          scaleMargins: { top: 0.78, bottom: 0 },
          borderVisible: false,
          visible: true,
        });

        chartCandleSeries.priceScale().applyOptions({
          scaleMargins: { top: 0.08, bottom: 0.3 },
        });
      } else {
        chartCandleSeries.priceScale().applyOptions({
          scaleMargins: { top: 0.1, bottom: 0.1 },
        });
      }

      return chartInstance;
    }

    function addSRLinesToChart(levels, color, label, showLabels) {
      if (!chartInstance || !levels || levels.length === 0) return;

      levels.forEach(function(level) {
        var suffix = level.type === 'support' ? 'S' : 'R';
        var labelText = label === '15m' ? '15min' : label;
        var line = chartCandleSeries.createPriceLine({
          price: level.price,
          color: color,
          lineWidth: 1,
          lineStyle: LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: showLabels,
          title: showLabels ? (labelText + ' ' + suffix) : '',
        });
        chartSRLines.push(line);
      });
    }

    function clearSRLines() {
      chartSRLines.forEach(function(line) {
        try {
          chartCandleSeries.removePriceLine(line);
        } catch (e) {
          // Line may already be removed
        }
      });
      chartSRLines = [];
    }

    async function showChartPreview(symbol, cardElement) {
      if (!chartSettings.enabled) return;
      cancelChartTimeframeRefresh();
      cancelPendingChartHover();

      chartPreviewRequestId += 1;
      var requestId = chartPreviewRequestId;
      if (chartPreviewAbortController) {
        chartPreviewAbortController.abort();
      }
      chartPreviewAbortController = new AbortController();
      var signal = chartPreviewAbortController.signal;

      var preview = document.getElementById('chartPreview');
      var symbolSpan = document.getElementById('chartPreviewSymbol');
      var timeframeSpan = document.getElementById('chartPreviewTimeframe');
      var timeframeSelect = document.getElementById('chartPreviewTimeframeSelect');
      var container = document.getElementById('chartContainer');
      var loading = document.getElementById('chartPreviewLoading');
      var legend = document.getElementById('chartPreviewLegend');
      var legend15m = document.getElementById('legend15m');
      var legend1h = document.getElementById('legend1h');
      var legend4h = document.getElementById('legend4h');
      var legend1d = document.getElementById('legend1d');
      var tvLink = document.getElementById('chartPreviewTvLink');
      var binanceLink = document.getElementById('chartPreviewBinanceLink');
      var bitunixLink = document.getElementById('chartPreviewBitunixLink');
      var srColors = getSrColors();

      // Get current size
      currentPreviewCard = cardElement;

      var resolvedTimeframe = BINANCE_INTERVALS[chartSettings.timeframe]
        ? chartSettings.timeframe
        : '15m';

      var srConfigs = [
        { enabled: chartSettings.showSR15m, interval: '15m', color: srColors.sr15m, legendItem: legend15m },
        { enabled: chartSettings.showSR1h, interval: '1h', color: srColors.sr1h, legendItem: legend1h },
        { enabled: chartSettings.showSR4h, interval: '4h', color: srColors.sr4h, legendItem: legend4h },
        { enabled: chartSettings.showSR1d, interval: '1d', color: srColors.sr1d, legendItem: legend1d },
      ].filter(function(config) { return config.enabled; });
      var asOfMs = Date.now();
      // Build settings key for cache comparison
      var settingsKey = JSON.stringify({
        symbol: symbol,
        timeframe: resolvedTimeframe,
        size: chartSettings.size,
        sr: srConfigs.map(function(config) {
          return [config.interval, previousSRCandleTime(config.interval, asOfMs)];
        }),
        maximized: isChartMaximized,
      });

      symbolSpan.textContent = symbol;
      updateChartPreviewCandidateBadge(symbol);
      updateChartPreviewStats(symbol, requestId, signal);
      timeframeSpan.textContent = resolvedTimeframe;
      timeframeSelect.value = resolvedTimeframe;
      if (tvLink) tvLink.href = getTradingViewLink(symbol);
      if (binanceLink) binanceLink.href = getBinanceFuturesLink(symbol);
      if (bitunixLink) bitunixLink.href = getBitunixFuturesLink(symbol);

      var layout = getPreviewLayout(cardElement);
      applyPreviewLayout(layout);
      preview.classList.add('visible');
      document.body.classList.add('chart-preview-visible');
      closeAllCandidateTooltips();

      // Check if we need to reload the chart
      if (currentPreviewSettings === settingsKey && chartInstance && currentPreviewSource &&
          Date.now() - currentPreviewLoadedAt < CACHE_TTL) {
        // Reuse only a completed chart with data still inside its original cache TTL.
        currentPreviewSymbol = symbol;
        loading.classList.add('hidden');
        container.style.display = 'block';
        updateChartPreviewBadge(currentPreviewSource);
        updateChartPreviewStats(symbol, requestId, signal, isChartMaximized);
        return;
      }

      currentPreviewSymbol = symbol;
      currentPreviewSettings = null;
      currentPreviewLoadedAt = 0;

      // Show loading state
      loading.textContent = 'Loading chart...';
      loading.classList.remove('hidden');
      container.style.display = 'none';
      legend.style.display = 'none';
      currentPreviewSource = null;
      updateChartPreviewBadge(null);

      try {
        await ensureChartLibraryLoaded();
        throwIfRequestAborted(signal);

        // Fetch candle data
        var intervalConfig = BINANCE_INTERVALS[resolvedTimeframe] || BINANCE_INTERVALS['15m'];
        var chartResult = await fetchChartCandles(symbol, resolvedTimeframe, intervalConfig.limit, signal);
        if (requestId !== chartPreviewRequestId) return;
        var candles = chartResult.candles;
        var source = chartResult.source;
        currentPreviewSource = source;
        updateChartPreviewBadge(source);

        if (candles.length === 0) {
          throw new Error('No data available');
        }

        // Create/recreate chart
        container.style.display = 'block';

        var containerRect = container.getBoundingClientRect();
        var chartWidth = Math.max(200, Math.round(containerRect.width || layout.width));
        var chartHeight = Math.max(1, Math.round(containerRect.height || (layout.height - 44)));
        createChart(container, chartWidth, chartHeight, candles);
        chartCandleSeries.setData(candles);
        chartInstance.timeScale().fitContent();
        scheduleChartPreviewLayoutSync();

        if (isChartMaximized && chartVolumeSeries) {
          var volSeries = buildVolUsdSeries(candles);
          chartVolumeSeries.setData(volSeries.bars);
          if (chartVolMaSeries) chartVolMaSeries.setData(volSeries.ma);
          if (chartVolExtremeSeries) chartVolExtremeSeries.setData(volSeries.extreme);
        }

        loading.classList.add('hidden');
        updateChartPreviewStats(symbol, requestId, signal, isChartMaximized);
        legend.style.display = 'none';
        [legend15m, legend1h, legend4h, legend1d].forEach(function(item) {
          item.style.display = 'none';
        });

        await Promise.all(srConfigs.map(function(config) {
          var chart = config.interval === resolvedTimeframe ? chartResult : null;
          return fetchSRLevels(symbol, config.interval, signal, source, chart).then(function(levels) {
            if (requestId !== chartPreviewRequestId) return;
            addSRLinesToChart(levels, config.color, config.interval, isChartMaximized);
            config.legendItem.style.display = levels.length > 0 ? 'flex' : 'none';
            legend.style.display =
              legend15m.style.display === 'flex' ||
              legend1h.style.display === 'flex' ||
              legend4h.style.display === 'flex' ||
              legend1d.style.display === 'flex'
                ? 'flex'
                : 'none';
          }).catch(function(err) {
            if (requestId !== chartPreviewRequestId) return;
            if (err && err.name === 'AbortError') return;
            config.legendItem.style.display = 'none';
            legend.style.display =
              legend15m.style.display === 'flex' ||
              legend1h.style.display === 'flex' ||
              legend4h.style.display === 'flex' ||
              legend1d.style.display === 'flex'
                ? 'flex'
                : 'none';
          });
        }));
        if (requestId !== chartPreviewRequestId) return;
        throwIfRequestAborted(signal);
        currentPreviewSettings = settingsKey;
        currentPreviewLoadedAt = Number.isFinite(chartResult.fetchedAt) ? chartResult.fetchedAt : Date.now();

      } catch (err) {
        if (requestId !== chartPreviewRequestId) return;
        currentPreviewSettings = null;
        currentPreviewLoadedAt = 0;
        currentPreviewSource = null;
        if (err && err.name === 'AbortError') return;
        var errMsg = err && err.message ? err.message : 'Unknown error';
        console.error('Chart error for ' + symbol + ':', errMsg, err);
        updateChartPreviewBadge(null);
        if (errMsg.indexOf('region') >= 0) {
          loading.textContent = 'Chart not available in your region.';
        } else if (errMsg.indexOf('data not available') >= 0) {
          loading.textContent = 'Chart data not available.';
        } else {
          loading.textContent = 'Chart failed: ' + errMsg;
        }
        loading.classList.remove('hidden');
        container.style.display = 'none';
      }
    }

    function hideChartPreview() {
      if (isChartMaximized) return;
      cancelChartTimeframeRefresh();
      var preview = document.getElementById('chartPreview');
      preview.classList.remove('visible');
      document.body.classList.remove('chart-preview-visible');

      if (chartPreviewAbortController) {
        chartPreviewAbortController.abort();
        chartPreviewAbortController = null;
      }
      chartPreviewRequestId += 1;

      // Reset loading text for next time
      var loading = document.getElementById('chartPreviewLoading');
      loading.textContent = 'Loading chart...';
      updateChartPreviewBadge(null);
      clearChartPreviewStats();
    }

    function closeChartPreview() {
      cancelChartTimeframeRefresh();
      cancelPendingChartHover();
      isChartMaximized = false;
      isPreviewHovered = false;
      var preview = document.getElementById('chartPreview');
      preview.classList.remove('visible');
      document.body.classList.remove('chart-preview-visible');

      if (chartPreviewAbortController) {
        chartPreviewAbortController.abort();
        chartPreviewAbortController = null;
      }
      chartPreviewRequestId += 1;

      var loading = document.getElementById('chartPreviewLoading');
      loading.textContent = 'Loading chart...';
      updateChartPreviewBadge(null);
      clearChartPreviewStats();
    }

    function handleCardMouseEnter(symbol, cardElement) {
      if (!chartSettings.enabled || isChartMaximized) return;

      cancelPendingChartHover();
      const pending = { phase: 'pending', symbol, card: cardElement, timer: null };
      chartHoverState = pending;
      pending.timer = setTimeout(function() {
        if (chartHoverState !== pending) return;
        chartHoverState = IDLE_CHART_HOVER;
        if (document.getElementById('resultsList').contains(pending.card)) {
          showChartPreview(pending.symbol, pending.card);
        }
      }, chartSettings.hoverDelay);
    }

    function handleCardMouseLeave() {
      cancelPendingChartHover();
      if (isChartMaximized) return;
      var requestId = chartPreviewRequestId;
      setTimeout(function() {
        if (!isPreviewHovered && requestId === chartPreviewRequestId) hideChartPreview();
      }, 120);
    }

    function toggleChartMaximize() {
      if (!currentPreviewCard) return;
      isChartMaximized = !isChartMaximized;
      showChartPreview(currentPreviewSymbol, currentPreviewCard);
    }
