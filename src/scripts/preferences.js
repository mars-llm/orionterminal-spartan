    const DEFAULT_FILTERS = {
      marketSort: 'mixed',
      minVolume: 500000,
      maxVolume: null,
      minVolatility15m: 0.1,
      minTicks5m: 200,
      maxResults: 10,
      excludeSymbols: ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'DOGE'],
    };

    const BUILTIN_PROFILES = [
      {
        id: 'default',
        name: 'Default',
        filters: DEFAULT_FILTERS,
        isBuiltin: true,
      },
      {
        id: 'high-volume',
        name: 'High Volume Majors',
        filters: {
          minVolume: 50000000,
          maxVolume: null,
          minVolatility15m: 0.05,
          minTicks5m: 100,
          maxResults: 15,
          excludeSymbols: [],
        },
        isBuiltin: true,
      },
      {
        id: 'low-cap',
        name: 'Lower Volume',
        filters: {
          minVolume: 100000,
          maxVolume: 10000000,
          minVolatility15m: 0.2,
          minTicks5m: 50,
          maxResults: 20,
          excludeSymbols: ['BTC', 'ETH', 'BNB', 'SOL', 'XRP'],
        },
        isBuiltin: true,
      },
      {
        id: 'scalping',
        name: 'Scalping',
        filters: {
          minVolume: 1000000,
          maxVolume: null,
          minVolatility15m: 0.15,
          minTicks5m: 500,
          maxResults: 10,
          excludeSymbols: ['BTC', 'ETH'],
          marketSort: 'activity',
        },
        isBuiltin: true,
      },
    ];

    let currentFilters = JSON.parse(JSON.stringify(DEFAULT_FILTERS));
    let activeProfileId = 'default';
    let picks = [];
    let lastSuccessfulScanSnapshot = null;
    let isLoading = false;
    // Stores BTC 24h % change for BTC-relative comparisons (BTC Δ).
    let latestBtcChange24h = null;
    // Top-candidate highlights computed from current scan results.
    let candidateHighlights = { bySymbol: {}, topSymbols: [], total: 0 };
    let customProfiles = [];
    const MAX_CUSTOM_PROFILES = 3;

    function sanitizeCustomProfiles(value) {
      if (!Array.isArray(value)) return [];
      var seen = {};
      return value.map(function(profile) {
        if (!profile || typeof profile !== 'object') return null;
        var id = profile.id ? String(profile.id).trim().slice(0, 80) : '';
        var name = profile.name ? String(profile.name).trim().slice(0, 20) : '';
        if (!/^custom-[A-Za-z0-9-]+$/.test(id) || !name || seen[id]) return null;
        if (BUILTIN_PROFILES.some(function(item) { return item.id === id; })) return null;
        seen[id] = true;
        return {
          id: id,
          name: name,
          filters: sanitizeFilterState(profile.filters),
          isBuiltin: false,
        };
      }).filter(function(profile) {
        return !!profile;
      }).slice(0, MAX_CUSTOM_PROFILES);
    }

    // Load custom profiles from localStorage
    function loadCustomProfiles() {
      try {
        var saved = localStorage.getItem('orion-screener-custom-profiles');
        if (saved) {
          customProfiles = sanitizeCustomProfiles(JSON.parse(saved));
        }
      } catch (e) {
        console.warn('Failed to load custom profiles:', e);
        customProfiles = [];
      }
    }

    // Save custom profiles to localStorage
    function saveCustomProfiles() {
      try {
        customProfiles = sanitizeCustomProfiles(customProfiles);
        localStorage.setItem('orion-screener-custom-profiles', JSON.stringify(customProfiles));
      } catch (e) {
        console.warn('Failed to save custom profiles:', e);
      }
    }

    // Get all profiles (builtin + custom)
    function getAllProfiles() {
      return BUILTIN_PROFILES.concat(customProfiles);
    }

    // Create a new custom profile from current filters
    function createCustomProfile(name) {
      if (customProfiles.length >= MAX_CUSTOM_PROFILES) {
        showToast('Max ' + MAX_CUSTOM_PROFILES + ' custom presets');
        return false;
      }
      if (!name || !name.trim()) {
        showToast('Name required');
        return false;
      }
      var id = 'custom-' + Date.now();
      var profile = {
        id: id,
        name: name.trim().substring(0, 20),
        filters: JSON.parse(JSON.stringify(currentFilters)),
        isBuiltin: false,
      };
      customProfiles.push(profile);
      saveCustomProfiles();
      activeProfileId = id;
      renderProfiles();
      showToast('Preset saved');
      return true;
    }

    // Delete a custom profile
    function deleteCustomProfile(id) {
      customProfiles = customProfiles.filter(function(p) { return p.id !== id; });
      saveCustomProfiles();
      if (activeProfileId === id) {
        activeProfileId = 'default';
        currentFilters = JSON.parse(JSON.stringify(DEFAULT_FILTERS));
        updateFilterInputs();
        updateEmptyStateHint();
      }
      renderProfiles();
      updateScanFilterNotice();
      showToast('Preset deleted');
    }

    // Chart preview settings
    const CHART_SIZES = {
      small: { width: 280, height: 180 },
      medium: { width: 320, height: 220 },
      large: { width: 400, height: 280 },
    };

    // Binance interval mapping
    const BINANCE_INTERVALS = {
      '1m': { interval: '1m', limit: 100 },
      '5m': { interval: '5m', limit: 100 },
      '15m': { interval: '15m', limit: 100 },
      '1h': { interval: '1h', limit: 100 },
      '4h': { interval: '4h', limit: 100 },
      '1d': { interval: '1d', limit: 100 },
    };

    const DEFAULT_CHART_SETTINGS = {
      enabled: true,
      timeframe: '1m',
      size: 'medium',
      hoverDelay: 300,
      showSR15m: false,
      showSR1h: false,
      showSR4h: false,
      showSR1d: false,
    };
    let chartSettings = { ...DEFAULT_CHART_SETTINGS };

    function sanitizeChartSettings(value) {
      var source = value && typeof value === 'object' ? value : {};
      var hoverDelay = parseInt(source.hoverDelay, 10);
      var allowedHoverDelays = [0, 150, 300, 500];
      return {
        enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_CHART_SETTINGS.enabled,
        timeframe: Object.prototype.hasOwnProperty.call(BINANCE_INTERVALS, source.timeframe)
          ? source.timeframe
          : DEFAULT_CHART_SETTINGS.timeframe,
        size: Object.prototype.hasOwnProperty.call(CHART_SIZES, source.size)
          ? source.size
          : DEFAULT_CHART_SETTINGS.size,
        hoverDelay: allowedHoverDelays.includes(hoverDelay)
          ? hoverDelay
          : DEFAULT_CHART_SETTINGS.hoverDelay,
        showSR15m: typeof source.showSR15m === 'boolean' ? source.showSR15m : DEFAULT_CHART_SETTINGS.showSR15m,
        showSR1h: typeof source.showSR1h === 'boolean' ? source.showSR1h : DEFAULT_CHART_SETTINGS.showSR1h,
        showSR4h: typeof source.showSR4h === 'boolean' ? source.showSR4h : DEFAULT_CHART_SETTINGS.showSR4h,
        showSR1d: typeof source.showSR1d === 'boolean' ? source.showSR1d : DEFAULT_CHART_SETTINGS.showSR1d,
      };
    }

    const VOLUSD_SETTINGS = {
      maLength: 20,
      hideSmall: false,
      smallPer: 0.5,
      showExtreme: true,
      extremeRate: 3.7,
      reverseRed: false,
      showMaRed: false,
    };

    const CHART_STYLE_CONTROLS = [
      { id: 'settingCandleUp', vars: ['--candle-up'] },
      { id: 'settingCandleDown', vars: ['--candle-down'] },
      { id: 'settingVolUsdBars', vars: ['--volusd-bar-up', '--volusd-bar-down'] },
      { id: 'settingVolUsdMa', vars: ['--volusd-ma-up', '--volusd-ma-down'] },
      { id: 'settingVolUsdExtreme', vars: ['--volusd-extreme'] },
      { id: 'settingSr15mColor', vars: ['--sr-15m-color'] },
      { id: 'settingSr1hColor', vars: ['--sr-1h-color'] },
      { id: 'settingSr4hColor', vars: ['--sr-4h-color'] },
      { id: 'settingSr1dColor', vars: ['--sr-1d-color'] },
    ];
    let chartStyleOverrides = {};

    // Chart instance management
    let chartInstance = null;
    let chartCandleSeries = null;
    let chartSRLines = [];
    let chartVolumeSeries = null;
    let chartVolMaSeries = null;
    let chartVolExtremeSeries = null;
