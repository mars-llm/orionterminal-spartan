    // Load settings from localStorage
    function loadSettings() {
      try {
        var saved = localStorage.getItem('orion-screener-settings');
        if (saved) {
          chartSettings = sanitizeChartSettings(JSON.parse(saved));
        }
      } catch (e) {
        console.warn('Failed to load settings:', e);
      }
    }

    // Save settings to localStorage
    function saveSettings() {
      try {
        chartSettings = sanitizeChartSettings(chartSettings);
        localStorage.setItem('orion-screener-settings', JSON.stringify(chartSettings));
      } catch (e) {
        console.warn('Failed to save settings:', e);
      }
    }

    function getStoredTheme() {
      try {
        var stored = localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === 'light' || stored === 'dark') return stored;
      } catch (e) {
        // Ignore storage errors
      }
      return null;
    }

    function getPreferredTheme() {
      var stored = getStoredTheme();
      if (stored) return stored;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light';
      }
      return 'dark';
    }

    function applyTheme(theme, persist) {
      var resolved = theme === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', resolved);

      var toggle = document.getElementById('themeToggleBtn');
      if (toggle) {
        toggle.setAttribute('aria-pressed', resolved === 'light' ? 'true' : 'false');
      }

      var metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', resolved === 'light' ? '#f8fafc' : '#0f172a');
      }

      if (persist) {
        try {
          localStorage.setItem(THEME_STORAGE_KEY, resolved);
        } catch (e) {
          // Ignore storage errors
        }
      }

      refreshOpenChartPreviewAppearance();
    }

    function parseHexColor(value) {
      if (!value) return null;
      var cleaned = String(value).trim().toLowerCase();
      if (cleaned[0] === '#') {
        if (cleaned.length === 4) {
          cleaned = '#' + cleaned[1] + cleaned[1] + cleaned[2] + cleaned[2] + cleaned[3] + cleaned[3];
        }
        return /^#[0-9a-f]{6}$/.test(cleaned) ? cleaned : null;
      }
      var match = cleaned.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
      if (match) {
        var channels = [match[1], match[2], match[3]].map(function(channel) {
          return parseInt(channel, 10);
        });
        if (channels.some(function(channel) { return channel < 0 || channel > 255; })) return null;
        var r = channels[0].toString(16).padStart(2, '0');
        var g = channels[1].toString(16).padStart(2, '0');
        var b = channels[2].toString(16).padStart(2, '0');
        return '#' + r + g + b;
      }
      return null;
    }

    function normalizeHexColor(value) {
      return parseHexColor(value) || '#000000';
    }

    function sanitizeChartStyleOverrides(value) {
      var source = value && typeof value === 'object' ? value : {};
      var next = {};
      CHART_STYLE_CONTROLS.forEach(function(control) {
        control.vars.forEach(function(varName) {
          var color = parseHexColor(source[varName]);
          if (color) next[varName] = color;
        });
      });
      return next;
    }

    function applyChartStyleOverrides(persist) {
      CHART_STYLE_CONTROLS.forEach(function(control) {
        control.vars.forEach(function(varName) {
          var value = chartStyleOverrides[varName];
          if (value) {
            document.documentElement.style.setProperty(varName, value);
          } else {
            document.documentElement.style.removeProperty(varName);
          }
        });
      });

      if (persist) {
        try {
          localStorage.setItem(CHART_STYLE_STORAGE_KEY, JSON.stringify(chartStyleOverrides));
        } catch (e) {
          // Ignore storage errors
        }
      }

      refreshOpenChartPreviewAppearance();
    }

    function loadChartStyleOverrides() {
      try {
        var saved = localStorage.getItem(CHART_STYLE_STORAGE_KEY);
        if (saved) {
          chartStyleOverrides = sanitizeChartStyleOverrides(JSON.parse(saved));
        }
      } catch (e) {
        chartStyleOverrides = {};
      }
      applyChartStyleOverrides(false);
    }

    function syncChartStyleInputs() {
      CHART_STYLE_CONTROLS.forEach(function(control) {
        var input = document.getElementById(control.id);
        if (!input) return;
        var varName = control.vars[0];
        var value = chartStyleOverrides[varName] || getCssVar(varName, '#000000');
        input.value = normalizeHexColor(value);
      });
    }

    function handleChartStyleInput(controlId, value) {
      var config = CHART_STYLE_CONTROLS.find(function(item) {
        return item.id === controlId;
      });
      if (!config) return;
      var colorValue = normalizeHexColor(value);
      config.vars.forEach(function(varName) {
        chartStyleOverrides[varName] = colorValue;
      });
      applyChartStyleOverrides(true);
    }
