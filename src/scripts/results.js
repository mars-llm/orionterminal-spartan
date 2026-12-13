    // =============================================================================
    // Rendering
    // =============================================================================

    function renderProfiles() {
      const container = document.getElementById('profiles');
      container.textContent = '';

      getAllProfiles().forEach(function(profile) {
        const wrapper = document.createElement('div');
        wrapper.className = 'profile-wrapper';

        const btn = document.createElement('button');
        btn.className = 'profile-btn' + (profile.id === activeProfileId ? ' active' : '');
        btn.textContent = profile.name;

        if (profile.isBuiltin) {
          const badge = document.createElement('span');
          badge.className = 'preset-badge';
          badge.textContent = 'PRESET';
          btn.appendChild(badge);
        } else {
          const badge = document.createElement('span');
          badge.className = 'preset-badge custom-badge';
          badge.textContent = 'CUSTOM';
          btn.appendChild(badge);
        }

        btn.addEventListener('click', function() {
          selectProfile(profile.id);
        });

        wrapper.appendChild(btn);

        // Add delete button for custom profiles
        if (!profile.isBuiltin) {
          const delBtn = document.createElement('button');
          delBtn.className = 'profile-delete-btn';
          delBtn.textContent = '\u00D7';
          delBtn.title = 'Delete preset';
          delBtn.setAttribute('aria-label', 'Delete preset ' + profile.name);
          delBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            if (confirm('Delete "' + profile.name + '"?')) {
              deleteCustomProfile(profile.id);
            }
          });
          wrapper.appendChild(delBtn);
        }

        container.appendChild(wrapper);
      });

      // Update save button state
      var saveBtn = document.getElementById('savePresetBtn');
      if (saveBtn) {
        saveBtn.disabled = customProfiles.length >= MAX_CUSTOM_PROFILES;
      }
    }

    function updateShareActionButtons() {
      var shareCardBtn = document.getElementById('shareSocialCardBtn');
      if (shareCardBtn) {
        // Becomes available once results are rendered (including empty scans),
        // so users can still share a filter card when no setups pass.
        shareCardBtn.style.display = 'inline-flex';
      }
    }

    function updateScanFilterNotice() {
      var button = document.getElementById('rescanFiltersBtn');
      if (!button) return;
      var changed = !!lastSuccessfulScanSnapshot &&
        !filtersEqual(currentFilters, lastSuccessfulScanSnapshot.filters);
      button.style.display = changed ? 'inline-flex' : 'none';
      button.disabled = isLoading;
      button.setAttribute('aria-busy', isLoading ? 'true' : 'false');
    }

    function updateScanCoverageNotice() {
      var notice = document.getElementById('coverageNotice');
      var coverage = lastSuccessfulScanSnapshot && lastSuccessfulScanSnapshot.coverage;
      notice.hidden = !coverage || (!coverage.limited && !coverage.focused);
      if (notice.hidden) return;
      if (coverage.source === 'binance') {
        document.getElementById('coverageNoticeTitle').textContent = coverage.limited
          ? 'Incomplete Binance scan' : 'Focused Binance scan';
        document.getElementById('coverageNoticeDetail').textContent =
          coverage.receivedCount + ' of ' + coverage.expectedCount + ' eligible markets loaded (' +
          coverage.universeCount + ' active USDT perpetuals). ' +
          (coverage.focused ? 'Selected up to 20 of ' + coverage.candidateCount + ' matching markets by ' + coverage.selection +
            '. This is not a full-market scan. ' : '') +
          (coverage.limited ? 'Some market data could not be loaded. Retry to check missing markets. ' : '') +
          (coverage.missingTickerCount ? coverage.missingTickerCount + ' market tickers unavailable. ' : '') +
          (coverage.selectionMode === 'mixed'
            ? 'Mix: 8 volume, 6 activity, 6 movement slots; volume fills gaps. ' +
              'Movement uses price vs 24h VWAP, not a measured 5m trend. ' : '') +
          '5m activity and 15m range filters apply after market selection.';
        return;
      }
      document.getElementById('coverageNoticeTitle').textContent = coverage.preview
        ? 'Limited market coverage · Orion preview'
        : 'Limited market coverage · Partial source data';
      var counts = coverage.receivedCount +
        (coverage.expectedCount !== null ? ' of ' + coverage.expectedCount : '');
      document.getElementById('coverageNoticeDetail').textContent =
        'Source records received: ' + counts + '. USDT pairs available: ' + coverage.availableCount +
        '. These results do not cover the full market. ' +
        'Changing filters cannot recover records the source did not provide.';
    }

    function renderMarketSignal(breakout) {
      const row = document.createElement('div');
      row.className = 'metrics market-signal';
      const labels = document.createElement('span');
      labels.append('Active market · ');
      const signal = document.createElement(breakout.status === 'detected' ? 'strong' : 'span');
      signal.className = 'trigger-state';
      if (breakout.status === 'detected') {
        signal.textContent = 'Trigger detected: 5m breakout ' + breakout.direction + ' · ' +
          breakout.volumeMultiple.toFixed(2) + '× volume';
        signal.title = 'Closed outside the previous 20 candles with at least 1.5× their median USDT volume';
      } else {
        signal.textContent = breakout.status === 'unavailable' ? 'Trigger unavailable' : 'No trigger detected';
      }
      labels.appendChild(signal);
      row.appendChild(labels);
      return row;
    }

    function renderPicks() {
      const resultsContainer = document.getElementById('resultsContainer');
      const emptyState = document.getElementById('emptyState');
      const resultsList = document.getElementById('resultsList');
      const resultsCount = document.getElementById('resultsCount');
      const lastUpdated = document.getElementById('lastUpdated');
      const copyAllBtn = document.getElementById('copyAllBtn');
      updateScanFilterNotice();
      updateScanCoverageNotice();
      var coverage = lastSuccessfulScanSnapshot && lastSuccessfulScanSnapshot.coverage;
      var limited = !!(coverage && coverage.limited);
      var isBinance = coverage && coverage.source === 'binance';
      cancelPendingChartHover();
      resultsList.textContent = '';

      if (picks.length === 0) {
        candidateHighlights = { bySymbol: {}, topSymbols: [], total: 0 };
        resultsCount.textContent = '';
        lastUpdated.textContent = '';
        closeChartPreview();
        updateChartPreviewCandidateBadge('');
        resultsContainer.style.display = 'none';
        emptyState.style.display = 'block';
        document.getElementById('emptyMessage').textContent = 'No ' + (isBinance ? 'markets' : 'setups') +
          (limited ? ' match within the available source data' : ' match these filters');
        copyAllBtn.style.display = 'none';
        updateShareActionButtons();
        return;
      }

      emptyState.style.display = 'none';
      resultsContainer.style.display = 'block';
      copyAllBtn.style.display = 'inline-flex';
      updateShareActionButtons();

      if (isBinance) {
        const triggers = picks.filter(pick => pick.breakout?.status === 'detected').length;
        resultsCount.textContent = picks.length + (picks.length === 1 ? ' active market' : ' active markets') +
          ' · ' + triggers + (triggers === 1 ? ' trigger' : ' triggers') + (limited ? ' · partial data' : '');
      } else {
        resultsCount.textContent = limited
          ? picks.length + (picks.length === 1 ? ' setup' : ' setups') + (coverage.preview ? ' · preview' : ' · partial data')
          : picks.length + ' active setups';
      }
      lastUpdated.textContent = new Date(
        lastSuccessfulScanSnapshot ? lastSuccessfulScanSnapshot.createdAt : Date.now()
      ).toLocaleTimeString();

      candidateHighlights = evaluateCandidateHighlights(picks);
      picks = pinTopCandidates(picks, candidateHighlights);
      var preview = document.getElementById('chartPreview');
      var previewVisible = !!(preview && preview.classList.contains('visible'));
      updateChartPreviewCandidateBadge(previewVisible ? (currentPreviewSymbol || '') : '');
      if (previewVisible) {
        updateChartPreviewStats(
          currentPreviewSymbol || '',
          chartPreviewRequestId,
          chartPreviewAbortController ? chartPreviewAbortController.signal : null
        );
      } else {
        clearChartPreviewStats();
      }

      var newSymbols = new Set(lastSuccessfulScanSnapshot ? lastSuccessfulScanSnapshot.newSymbols : []);
      picks.forEach(function(pick, index) {
        var highlight = candidateHighlights.bySymbol[pick.symbol];

        const card = document.createElement('div');
        card.className = 'pick-card';
        if (highlight && highlight.topRank) {
          card.classList.add('candidate', 'candidate-rank-' + highlight.topRank);
        }

        // Left side
        const leftDiv = document.createElement('div');
        leftDiv.className = 'pick-left';

        const rankSpan = document.createElement('span');
        rankSpan.className = 'rank';
        rankSpan.textContent = index + 1;

        const symbolInfo = document.createElement('div');
        symbolInfo.className = 'symbol-info';

        const symbolRow = document.createElement('div');
        symbolRow.className = 'symbol-row';

        const symbolSpan = document.createElement('span');
        symbolSpan.className = 'symbol';
        symbolSpan.textContent = pick.symbol;

        const exchangeSpan = document.createElement('span');
        exchangeSpan.className = 'exchange';
        exchangeSpan.textContent = pick.exchange.replace('usdm', '');

        symbolRow.appendChild(symbolSpan);
        symbolRow.appendChild(exchangeSpan);

        if (newSymbols.has(pick.symbol)) {
          var newBadge = document.createElement('span');
          newBadge.className = 'new-setup-badge';
          newBadge.title = 'Not in the previous complete scan with these filters';
          newBadge.textContent = 'New';
          var newContext = document.createElement('span');
          newContext.className = 'new-setup-context';
          newContext.textContent = ' since last complete scan';
          newBadge.appendChild(newContext);
          symbolRow.appendChild(newBadge);
        }

        if (highlight && highlight.topRank) {
          var badgeWrap = document.createElement('span');
          badgeWrap.className = 'candidate-badge-wrap';

          var badge = document.createElement('button');
          badge.className = 'candidate-badge';
          badge.type = 'button';
          badge.setAttribute('aria-expanded', 'false');

          var tooltip = document.createElement('div');
          tooltip.className = 'candidate-tooltip';
          tooltip.setAttribute('role', 'tooltip');

          setCandidateBadgeContent(badge, pick.symbol, highlight, candidateHighlights.total, tooltip);
          badgeWrap.addEventListener('click', function(e) {
            // Keep tap targets from triggering chart/card actions.
            e.stopPropagation();
          });
          badge.addEventListener('click', function(e) {
            e.preventDefault();
            toggleCandidateTooltip(badgeWrap);
          });
          badge.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleCandidateTooltip(badgeWrap);
            }
          });
          badgeWrap.appendChild(badge);
          badgeWrap.appendChild(tooltip);
          symbolRow.appendChild(badgeWrap);
        }

        const metricsDiv = document.createElement('div');
        metricsDiv.className = 'metrics';
        metricsDiv.textContent = 'VolUSD: ' + formatVolume(pick.volume24h) + ' | 5m: ' + pick.ticks5m + ' | Vol15m: ' + formatPercent(pick.volatility15m, 2);
        metricsDiv.title = 'Volume in USD, 5m trades, and 15m volatility';
        metricsDiv.setAttribute('aria-label', 'Volume in USD ' + formatVolume(pick.volume24h) + ', 5 minute trades ' + pick.ticks5m + ', 15 minute volatility ' + formatPercent(pick.volatility15m, 2));

        symbolInfo.appendChild(symbolRow);
        symbolInfo.appendChild(metricsDiv);
        if (pick.breakout) symbolInfo.appendChild(renderMarketSignal(pick.breakout));

        leftDiv.appendChild(rankSpan);
        leftDiv.appendChild(symbolInfo);

        // Right side
        const rightDiv = document.createElement('div');
        rightDiv.className = 'pick-right';

        const priceInfo = document.createElement('div');
        priceInfo.className = 'price-info';

        const priceDiv = document.createElement('div');
        priceDiv.className = 'price';
        priceDiv.textContent = '$' + formatPrice(pick.price);
        priceDiv.title = 'Last price (USD)';
        priceDiv.setAttribute('aria-label', 'Last price ' + formatPrice(pick.price) + ' USD');

        const changeDiv = document.createElement('div');
        const isPositive = pick.priceChange24h >= 0;
        changeDiv.className = 'change ' + (isPositive ? 'positive' : 'negative');
        changeDiv.textContent = (isPositive ? '↑ ' : '↓ ') + formatChange(pick.priceChange24h);
        changeDiv.title = '24h price change';
        changeDiv.setAttribute('aria-label', '24 hour change ' + formatChange(pick.priceChange24h));

        const changeRelativeDiv = document.createElement('div');
        const hasBtc = Number.isFinite(latestBtcChange24h);
        const relativeChange = hasBtc ? pick.priceChange24h - latestBtcChange24h : null;
        const relativePositive = relativeChange !== null ? relativeChange >= 0 : true;
        const relativeNeutral = relativeChange !== null && Math.abs(relativeChange) < 0.01;
        const relativeClass = hasBtc
          ? (relativeNeutral ? 'neutral' : (relativePositive ? 'positive' : 'negative'))
          : 'disabled';
        changeRelativeDiv.className = 'change-relative ' + relativeClass;
        changeRelativeDiv.title = '24h performance vs BTC';
        const relativeIcon = createSvgIcon([
          'M4 8h8',
          'M12 8l-3-3',
          'M12 8l-3 3',
          'M20 16h-8',
          'M12 16l3-3',
          'M12 16l3 3'
        ]);
        relativeIcon.classList.add('change-relative-icon');
        const relativeLabel = document.createElement('span');
        relativeLabel.textContent = 'BTC Δ';
        const relativeValue = document.createElement('span');
        relativeValue.textContent = hasBtc ? formatChange(relativeChange) : '—';
        const relativeAria = hasBtc
          ? 'Relative performance vs Bitcoin ' + formatChange(relativeChange)
          : 'Relative performance vs Bitcoin unavailable';
        changeRelativeDiv.setAttribute('aria-label', relativeAria);

        priceInfo.appendChild(priceDiv);
        priceInfo.appendChild(changeDiv);
        changeRelativeDiv.appendChild(relativeIcon);
        changeRelativeDiv.appendChild(relativeLabel);
        changeRelativeDiv.appendChild(relativeValue);
        priceInfo.appendChild(changeRelativeDiv);

        // Actions
        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'actions';

        const copyBtn = document.createElement('button');
        copyBtn.className = 'action-btn';
        copyBtn.title = 'Copy symbol';
        copyBtn.setAttribute('aria-label', 'Copy ' + pick.symbol.replace('/', ''));
        const copyIcon = createSvgIcon([
          'M8 8h8v8H8z',
          'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'
        ]);
        copyBtn.appendChild(copyIcon);
        copyBtn.addEventListener('click', function() {
          copySymbol(pick.symbol);
        });

        const tvLink = document.createElement('a');
        tvLink.className = 'action-btn tv';
        tvLink.href = getTradingViewLink(pick.symbol);
        tvLink.target = '_blank';
        tvLink.rel = 'noopener noreferrer';
        tvLink.title = 'Open in TradingView';
        tvLink.setAttribute('aria-label', 'Open ' + pick.symbol + ' in TradingView');
        const tvIcon = createSvgIcon([
          'M18 20V10',
          'M12 20V4',
          'M6 20v-6'
        ]);
        tvLink.appendChild(tvIcon);

        // Chart button (visible on mobile)
        const chartBtn = document.createElement('button');
        chartBtn.className = 'action-btn chart mobile-chart-btn';
        chartBtn.title = 'Show chart';
        chartBtn.setAttribute('aria-label', 'Show chart for ' + pick.symbol);
        const chartIcon = createSvgIcon([
          'M3 3v18h18',
          'M18 9l-5 5-4-4-3 3'
        ]);
        chartBtn.appendChild(chartIcon);

        actionsDiv.appendChild(chartBtn);
        actionsDiv.appendChild(copyBtn);
        actionsDiv.appendChild(tvLink);

        rightDiv.appendChild(priceInfo);
        rightDiv.appendChild(actionsDiv);

        card.appendChild(leftDiv);
        card.appendChild(rightDiv);

        // Chart preview handlers
        (function(sym, cardEl, chartBtnEl) {
          var touchStartX = 0;
          var touchStartY = 0;
          var didScroll = false;

          // Track touch to detect scrolling vs tapping
          cardEl.addEventListener('touchstart', function(e) {
            if (e.touches.length !== 1) { didScroll = true; return; }
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            didScroll = false;
          }, { passive: true });

          cardEl.addEventListener('touchmove', function(e) {
            if (e.touches.length !== 1) { didScroll = true; return; }
            var moveX = Math.abs(e.touches[0].clientX - touchStartX);
            var moveY = Math.abs(e.touches[0].clientY - touchStartY);
            if (moveX > 10 || moveY > 10) {
              didScroll = true;
            }
          }, { passive: true });

          cardEl.addEventListener('touchcancel', function() { didScroll = true; }, { passive: true });

          // Desktop: hover to show
          cardEl.addEventListener('mouseenter', function() {
            if (!isTouchDevice()) {
              handleCardMouseEnter(sym, cardEl);
            }
          });
          cardEl.addEventListener('mouseleave', function() {
            if (!isTouchDevice()) {
              handleCardMouseLeave();
            }
          });

          // Chart button click
          chartBtnEl.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            if (didScroll) return;
            if (chartSettings.enabled) {
              showChartPreview(sym, cardEl);
            }
          });

          // Mobile: tap card to show chart
          cardEl.addEventListener('click', function(e) {
            if (!isTouchDevice() || !chartSettings.enabled) return;
            if (didScroll) return; // Ignore if user was scrolling
            // Don't trigger if tapping buttons or links
            if (e.target.closest('.action-btn') || e.target.closest('a')) {
              return;
            }
            showChartPreview(sym, cardEl);
          });
        })(pick.symbol, card, chartBtn);

        resultsList.appendChild(card);
      });
    }

    function updateFilterInputs() {
      document.getElementById('minVolume').value = currentFilters.minVolume;
      document.getElementById('maxVolume').value = currentFilters.maxVolume || '';
      document.getElementById('minVolatility').value = currentFilters.minVolatility15m;
      document.getElementById('minTicks').value = currentFilters.minTicks5m;
      document.getElementById('maxResults').value = currentFilters.maxResults;
      document.getElementById('excludeSymbols').value = (currentFilters.excludeSymbols || []).join(', ');
      document.getElementById('includeSymbols').value = (currentFilters.includeSymbols || []).join(', ');
      document.getElementById('includeSymbols').setCustomValidity('');
      document.getElementById('marketSort').value = currentFilters.marketSort || 'volume';
    }

    function updateEmptyStateHint() {
      const hint = document.getElementById('emptyHint');
      if (hint) {
        hint.textContent = 'Vol > ' + formatVolume(currentFilters.minVolume) + ', 15m > ' + formatPercent(currentFilters.minVolatility15m, 2) + ', 5m Ticks > ' + currentFilters.minTicks5m;
      }
    }
