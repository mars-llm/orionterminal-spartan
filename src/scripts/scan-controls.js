    // =============================================================================
    // Event Handlers
    // =============================================================================

    function sleep(ms) {
      return new Promise(function(resolve) {
        setTimeout(resolve, ms);
      });
    }

    async function fetchScreenerWithRetry(filters, onCoverage) {
      var scanFilters = sanitizeFilterState(filters || currentFilters);
      // A batch is not replayed automatically: the retry action starts a new bounded scan.
      return fetchScreener(Date.now() + BINANCE_SCAN_TIMEOUT_MS, scanFilters, onCoverage);
    }

    // A partial scan can be displayed, but cannot prove a setup was absent.
    let completeScanBaseline = null;
    function compareScanSymbols(symbols, filters, coverage) {
      const source = coverage && coverage.source;
      if (completeScanBaseline && (completeScanBaseline.source !== source ||
          !filtersEqual(completeScanBaseline.filters, filters))) completeScanBaseline = null;
      if (coverage && coverage.limited) return [];
      const previous = completeScanBaseline;
      completeScanBaseline = { source, filters, symbols: new Set(symbols) };
      return previous ? symbols.filter(symbol => !previous.symbols.has(symbol)) : [];
    }

    async function handleScan() {
      if (isLoading) return;
      if (!document.getElementById('includeSymbols').reportValidity()) return;

      const btn = document.getElementById('scanBtn');
      const resultsContainer = document.getElementById('resultsContainer');
      const scanFilters = sanitizeFilterState(currentFilters);
      const rescanButton = document.getElementById('rescanFiltersBtn');
      const returnFocusToScan = document.activeElement === rescanButton;
      isLoading = true;
      updateScanFilterNotice();
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      if (resultsContainer) resultsContainer.setAttribute('aria-busy', 'true');
      clearScanError();
      updateScreenerStatus('Scanning market', 'Live request in progress');
      abortExtrasPrefetch();
      abortHoverExtrasPrefetch();

      // Update button to loading state
      const btnSpan = btn.querySelector('span');
      const originalText = btnSpan.textContent;
      btnSpan.textContent = 'Scanning...';

      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      btn.insertBefore(spinner, btn.firstChild);
      btn.querySelector('svg').style.display = 'none';

      try {
        var coverage = null;
        var nextPicks = await fetchScreenerWithRetry(scanFilters, function(value) { coverage = value; });
        const symbols = nextPicks.map(pick => pick.symbol);
        lastSuccessfulScanSnapshot = {
          filters: scanFilters,
          createdAt: new Date().toISOString(),
          coverage: coverage,
          newSymbols: compareScanSymbols(symbols, scanFilters, coverage),
        };
        picks = nextPicks;
        renderPicks();
        // Funding/open-interest extras are loaded on chart interaction, not after each scan.
        var limited = !!(coverage && coverage.limited);
        var scopeSuffix = limited ? (coverage.preview ? ' in preview' : ' in partial data') : '';
        const isBinance = coverage && coverage.source === 'binance';
        const noun = isBinance ? 'market' : 'setup';
        const countLabel = picks.length + ' ' + noun + (picks.length === 1 ? '' : 's');
        updateScreenerStatus(
          (picks.length ? countLabel : 'No ' + noun + 's') + ' found' + scopeSuffix,
          limited ? 'Limited source coverage · see notice below' : (isBinance
            ? 'Binance · ' + coverage.availableCount + ' checked · shortlist: ' + coverage.selection
            : 'Scan complete · adjust filters to refine')
        );
        showToast(limited ? countLabel + scopeSuffix : 'Found ' + countLabel);
      } catch (err) {
        console.error('Scan failed:', err);
        var userMessage = showScanError(err);
        showToast(userMessage, 'error');
      } finally {
        isLoading = false;
        btn.disabled = false;
        btn.setAttribute('aria-busy', 'false');
        if (resultsContainer) resultsContainer.setAttribute('aria-busy', 'false');
        btnSpan.textContent = originalText;
        btn.querySelector('.spinner')?.remove();
        btn.querySelector('svg').style.display = '';
        updateScanFilterNotice();
        if (returnFocusToScan && rescanButton.style.display === 'none') {
          btn.focus({ preventScroll: true });
        }
      }
    }

    function toggleFilters() {
      const panel = document.getElementById('filtersPanel');
      const btn = document.getElementById('filtersBtn');
      const isVisible = panel.style.display !== 'none';

      panel.style.display = isVisible ? 'none' : 'block';
      if (isVisible) {
        btn.classList.remove('active');
      } else {
        btn.classList.add('active');
      }
      btn.setAttribute('aria-expanded', isVisible ? 'false' : 'true');
    }

    function toggleHelp() {
      const panel = document.getElementById('helpPanel');
      const btn = document.getElementById('helpBtn');
      if (!panel) return;
      const isVisible = panel.classList.contains('visible');
      if (isVisible) {
        hideManagedDialog(panel);
      } else {
        showManagedDialog(panel, '#closeHelpBtn', btn);
      }
      if (btn) {
        btn.classList.toggle('active', !isVisible);
        btn.setAttribute('aria-expanded', isVisible ? 'false' : 'true');
      }
    }

    function selectProfile(profileId) {
      const profile = getAllProfiles().find(function(p) {
        return p.id === profileId;
      });
      if (!profile) return;

      activeProfileId = profileId;
      currentFilters = JSON.parse(JSON.stringify(profile.filters));
      updateFilterInputs();
      updateEmptyStateHint();
      renderProfiles();
      updateScanFilterNotice();
    }

    function normalizeExcludeSymbols(value) {
      var list = Array.isArray(value)
        ? value
        : String(value || '').split(',');
      var seen = {};
      return list
        .map(function(item) { return String(item || '').trim().toUpperCase(); })
        .filter(function(item) {
          if (!/^[A-Z0-9]{1,20}$/.test(item)) return false;
          if (seen[item]) return false;
          seen[item] = true;
          return true;
        })
        .slice(0, 50);
    }

    function normalizeIncludedSymbols(value) {
      var list = Array.isArray(value) ? value : String(value || '').split(',');
      return normalizeExcludeSymbols(list.map(function(item) {
        var symbol = normalizeMarketSymbol('', item);
        return symbol ? symbol.split('/')[0] : item;
      }));
    }

    function sanitizeFilterState(raw) {
      var source = raw && typeof raw === 'object' ? raw : {};
      var minVolumeRaw = parseInt(source.minVolume, 10);
      var minVolume = Number.isFinite(minVolumeRaw)
        ? clamp(minVolumeRaw, 0, Number.MAX_SAFE_INTEGER)
        : DEFAULT_FILTERS.minVolume;

      var maxVolumeRaw = parseInt(source.maxVolume, 10);
      var maxVolume = Number.isFinite(maxVolumeRaw) && maxVolumeRaw > 0
        ? clamp(maxVolumeRaw, 1, Number.MAX_SAFE_INTEGER)
        : null;
      if (maxVolume !== null && maxVolume < minVolume) {
        maxVolume = minVolume;
      }

      var minVolatilityRaw = parseFloat(source.minVolatility15m);
      var minVolatility15m = Number.isFinite(minVolatilityRaw)
        ? clamp(minVolatilityRaw, 0, 10000)
        : DEFAULT_FILTERS.minVolatility15m;

      var minTicksRaw = parseInt(source.minTicks5m, 10);
      var minTicks5m = Number.isFinite(minTicksRaw)
        ? clamp(minTicksRaw, 0, 1000000000)
        : DEFAULT_FILTERS.minTicks5m;

      var maxResultsRaw = parseInt(source.maxResults, 10);
      var maxResults = Number.isFinite(maxResultsRaw) && maxResultsRaw > 0
        ? clamp(maxResultsRaw, 1, 100)
        : DEFAULT_FILTERS.maxResults;

      var excludeSymbols = normalizeExcludeSymbols(source.excludeSymbols);

      var result = {
        minVolume: minVolume,
        maxVolume: maxVolume,
        minVolatility15m: minVolatility15m,
        minTicks5m: minTicks5m,
        maxResults: maxResults,
        excludeSymbols: excludeSymbols,
      };
      var includeSymbols = normalizeIncludedSymbols(source.includeSymbols).slice(0, BINANCE_SCAN_MARKET_LIMIT);
      if (includeSymbols.length) result.includeSymbols = includeSymbols;
      if (source.marketSort === 'activity' || source.marketSort === 'mixed') result.marketSort = source.marketSort;
      return result;
    }

    function filtersEqual(a, b) {
      if (!a || !b) return false;
      return (
        a.minVolume === b.minVolume &&
        a.maxVolume === b.maxVolume &&
        a.minVolatility15m === b.minVolatility15m &&
        a.minTicks5m === b.minTicks5m &&
        a.maxResults === b.maxResults &&
        (a.marketSort || 'volume') === (b.marketSort || 'volume') &&
        JSON.stringify((a.includeSymbols || []).slice().sort()) === JSON.stringify((b.includeSymbols || []).slice().sort()) &&
        JSON.stringify((a.excludeSymbols || []).slice().sort()) === JSON.stringify((b.excludeSymbols || []).slice().sort())
      );
    }

    function findMatchingProfileId(filters) {
      var matching = getAllProfiles().find(function(profile) {
        return filtersEqual(profile.filters, filters);
      });
      return matching ? matching.id : null;
    }

    function updateFilters() {
      currentFilters = sanitizeFilterState({
        minVolume: document.getElementById('minVolume').value,
        maxVolume: document.getElementById('maxVolume').value,
        minVolatility15m: document.getElementById('minVolatility').value,
        minTicks5m: document.getElementById('minTicks').value,
        maxResults: document.getElementById('maxResults').value,
        excludeSymbols: document.getElementById('excludeSymbols').value,
        includeSymbols: document.getElementById('includeSymbols').value,
        marketSort: document.getElementById('marketSort').value,
      });
      var includeInput = document.getElementById('includeSymbols');
      var tokens = includeInput.value.split(',').filter(function(token) { return token.trim(); });
      includeInput.setCustomValidity(tokens.some(function(token) { return !normalizeIncludedSymbols([token]).length; })
        ? 'Use comma-separated base assets or USDT pairs.'
        : normalizeIncludedSymbols(tokens).length > BINANCE_SCAN_MARKET_LIMIT ? 'Choose at most 20 symbols.' : '');
      document.getElementById('minVolume').value = currentFilters.minVolume;
      document.getElementById('maxVolume').value = currentFilters.maxVolume || '';
      activeProfileId = findMatchingProfileId(currentFilters);
      updateEmptyStateHint();
      renderProfiles();
      updateScanFilterNotice();
    }

    function resetFilters() {
      selectProfile('default');
    }

    function incrementEventCount(eventName) {
      if (!eventName) return 0;
      try {
        var raw = localStorage.getItem(EVENT_COUNTS_STORAGE_KEY);
        var counts = raw ? JSON.parse(raw) : {};
        if (!counts || typeof counts !== 'object') counts = {};
        var next = (Number.isFinite(counts[eventName]) ? counts[eventName] : 0) + 1;
        counts[eventName] = next;
        localStorage.setItem(EVENT_COUNTS_STORAGE_KEY, JSON.stringify(counts));
        return next;
      } catch (e) {
        return 0;
      }
    }

    function trackEvent(eventName, payload) {
      var count = incrementEventCount(eventName);
      console.log('[orion-metric]', {
        event: eventName,
        count: count,
        timestamp: Date.now(),
        payload: payload || {},
      });
      return count;
    }
