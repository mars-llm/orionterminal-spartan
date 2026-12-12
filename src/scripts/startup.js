    // =============================================================================
    // Initialize
    // =============================================================================

    document.addEventListener('DOMContentLoaded', function() {
      var fontStylesheet = document.getElementById('appFontStylesheet');
      if (fontStylesheet) {
        // Register before requesting CSS, including a warm-cache or failed response.
        fontStylesheet.addEventListener('load', function() { fontStylesheet.media = 'all'; }, { once: true });
        fontStylesheet.href = fontStylesheet.dataset.href;
      }

      // Load saved settings
      loadSettings();
      loadCustomProfiles();
      updateChartPreviewSize();

      var storedTheme = getStoredTheme();
      applyTheme(storedTheme || getPreferredTheme(), false);
      loadChartStyleOverrides();
      renderBuildMeta({ source: 'fallback' });
      loadAppBuildMeta();

      renderProfiles();
      updateFilterInputs();
      updateEmptyStateHint();

      // Attach event listeners
      document.getElementById('scanBtn').addEventListener('click', handleScan);
      document.getElementById('retryScanBtn').addEventListener('click', handleScan);
      document.getElementById('rescanFiltersBtn').addEventListener('click', handleScan);
      document.getElementById('filtersBtn').addEventListener('click', toggleFilters);
      document.getElementById('closeFiltersBtn').addEventListener('click', toggleFilters);
      document.getElementById('helpBtn').addEventListener('click', toggleHelp);
      document.getElementById('closeHelpBtn').addEventListener('click', toggleHelp);
      var helpScanBtn = document.getElementById('helpActionScan');
      if (helpScanBtn) {
        helpScanBtn.addEventListener('click', function() {
          toggleHelp();
          handleScan();
        });
      }
      var helpFiltersBtn = document.getElementById('helpActionFilters');
      if (helpFiltersBtn) {
        helpFiltersBtn.addEventListener('click', function() {
          toggleHelp();
          var panel = document.getElementById('filtersPanel');
          if (!panel || panel.style.display === 'none') {
            toggleFilters();
          }
        });
      }
      var helpSettingsBtn = document.getElementById('helpActionSettings');
      if (helpSettingsBtn) {
        helpSettingsBtn.addEventListener('click', function() {
          toggleHelp();
          openSettingsModal();
        });
      }
      var helpPanel = document.getElementById('helpPanel');
      if (helpPanel) {
        helpPanel.addEventListener('click', function(e) {
          if (e.target === helpPanel) toggleHelp();
        });
      }
      document.getElementById('copyAllBtn').addEventListener('click', copyWatchlist);
      var shareSocialCardBtn = document.getElementById('shareSocialCardBtn');
      if (shareSocialCardBtn) {
        shareSocialCardBtn.addEventListener('click', handleShareSocialCard);
      }
      document.getElementById('downloadFooterBtn').addEventListener('click', downloadStandaloneHtml);
      document.getElementById('aboutBtn').addEventListener('click', openAboutModal);
      document.getElementById('socialCardClose').addEventListener('click', closeSocialCardModal);
      document.getElementById('socialCardModal').addEventListener('click', function(e) {
        if (e.target === this) closeSocialCardModal();
      });
      ['socialCardShareXBtn', 'socialCardShareFacebookBtn'].forEach(function(id) {
        var button = document.getElementById(id);
        if (!button) return;
        button.addEventListener('click', function(e) {
          if (this.getAttribute('aria-disabled') === 'true' || !socialCardState.url) {
            e.preventDefault();
          }
        });
      });
      document.getElementById('socialCardCopyBtn').addEventListener('click', async function() {
        if (!socialCardState.url) return;
        var ok = await copyTextToClipboard(socialCardState.url);
        showToast(ok ? 'Card link copied' : 'Failed to copy', ok ? 'success' : 'error');
      });
      var themeToggleBtn = document.getElementById('themeToggleBtn');
      if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', function() {
          var currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
          applyTheme(currentTheme === 'light' ? 'dark' : 'light', true);
        });
      }
      document.getElementById('resetBtn').addEventListener('click', resetFilters);
      document.getElementById('savePresetBtn').addEventListener('click', function() {
        var name = prompt('Preset name (max 20 chars):');
        if (name !== null) {
          createCustomProfile(name);
        }
      });

      // Filter input listeners
      ['minVolume', 'maxVolume', 'minVolatility', 'minTicks', 'maxResults', 'excludeSymbols', 'marketSort', 'includeSymbols'].forEach(function(id) {
        document.getElementById(id).addEventListener('change', updateFilters);
      });

      // Settings modal listeners
      document.getElementById('settingsBtn').addEventListener('click', openSettingsModal);
      document.getElementById('settingsModalClose').addEventListener('click', closeSettingsModal);
      document.getElementById('settingsModal').addEventListener('click', function(e) {
        if (e.target === this) closeSettingsModal();
      });
      document.getElementById('aboutModalClose').addEventListener('click', closeAboutModal);
      document.getElementById('aboutModal').addEventListener('click', function(e) {
        if (e.target === this) closeAboutModal();
      });
      document.querySelectorAll('.settings-tab').forEach(function(tab) {
        tab.addEventListener('click', function() {
          var tabId = this.getAttribute('data-tab');
          setActiveSettingsTab(tabId, true, false);
        });
      });
      var settingsTabList = document.getElementById('settingsTabList');
      if (settingsTabList) {
        settingsTabList.addEventListener('keydown', handleSettingsTabListKeydown);
      }

      if (!storedTheme && window.matchMedia) {
        var themeMedia = window.matchMedia('(prefers-color-scheme: light)');
        var themeListener = function(e) {
          applyTheme(e.matches ? 'light' : 'dark', false);
        };
        if (themeMedia.addEventListener) {
          themeMedia.addEventListener('change', themeListener);
        } else if (themeMedia.addListener) {
          themeMedia.addListener(themeListener);
        }
      }

      // Settings control listeners
      document.getElementById('settingChartEnabled').addEventListener('change', function() {
        handleSettingChange('settingChartEnabled', this.checked);
      });
      document.getElementById('settingChartTimeframe').addEventListener('change', function() {
        handleSettingChange('settingChartTimeframe', this.value);
      });
      document.getElementById('settingChartSize').addEventListener('change', function() {
        handleSettingChange('settingChartSize', this.value);
      });
      document.getElementById('settingHoverDelay').addEventListener('change', function() {
        handleSettingChange('settingHoverDelay', this.value);
      });
      document.getElementById('settingSR15m').addEventListener('change', function() {
        handleSettingChange('settingSR15m', this.checked);
      });
      document.getElementById('settingSR1h').addEventListener('change', function() {
        handleSettingChange('settingSR1h', this.checked);
      });
      document.getElementById('settingSR4h').addEventListener('change', function() {
        handleSettingChange('settingSR4h', this.checked);
      });
      document.getElementById('settingSR1d').addEventListener('change', function() {
        handleSettingChange('settingSR1d', this.checked);
      });
      var preferredProxySelect = document.getElementById('settingPreferredProxy');
      if (preferredProxySelect) {
        preferredProxySelect.addEventListener('change', function() {
          preferredProxyDraft = this.value;
        });
      }
      var addCorsProxyBtn = document.getElementById('addCorsProxyBtn');
      if (addCorsProxyBtn) {
        addCorsProxyBtn.addEventListener('click', addCorsProxyDraftRow);
      }
      var testAllCorsProxyBtn = document.getElementById('testAllCorsProxyBtn');
      if (testAllCorsProxyBtn) {
        testAllCorsProxyBtn.addEventListener('click', testAllCorsProxies);
      }
      var saveCorsProxyBtn = document.getElementById('saveCorsProxyBtn');
      if (saveCorsProxyBtn) {
        saveCorsProxyBtn.addEventListener('click', saveCorsProxyDraft);
      }
      var resetCorsProxyBtn = document.getElementById('resetCorsProxyBtn');
      if (resetCorsProxyBtn) {
        resetCorsProxyBtn.addEventListener('click', function() {
          abortAllCorsProxyDraftTests();
          resetCorsProxiesToDefault();
          syncCorsProxySettingsUi();
          showToast('Proxy list reset');
        });
      }

      CHART_STYLE_CONTROLS.forEach(function(control) {
        var input = document.getElementById(control.id);
        if (!input) return;
        input.addEventListener('change', function() {
          handleChartStyleInput(control.id, this.value);
        });
      });

      var resetChartStyleBtn = document.getElementById('resetChartStyleBtn');
      if (resetChartStyleBtn) {
        resetChartStyleBtn.addEventListener('click', function() {
          chartStyleOverrides = {};
          applyChartStyleOverrides(true);
          syncChartStyleInputs();
        });
      }

      var preview = document.getElementById('chartPreview');
      window.addEventListener('resize', scheduleChartPreviewLayoutSync, { passive: true });
      if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleChartPreviewLayoutSync, { passive: true });
      if (typeof ResizeObserver === 'function') {
        var chartBodyObserver = new ResizeObserver(scheduleChartPreviewLayoutSync);
        chartBodyObserver.observe(document.getElementById('chartPreviewBody'));
      }
      preview.addEventListener('mouseenter', function() {
        isPreviewHovered = true;
      });
      preview.addEventListener('mouseleave', function() {
        isPreviewHovered = false;
        if (!isChartMaximized) hideChartPreview();
      });
      preview.addEventListener('click', function(e) {
        if (!e.target.closest('.chart-preview-header')) return;
        if (e.target.closest('#chartPreviewMaximize')) return;
        if (e.target.closest('#chartPreviewClose')) return;
        if (e.target.closest('#chartPreviewTimeframeSelect')) return;
        if (e.target.closest('#chartPreviewLinks')) return;
        if (e.target.closest('#chartPreviewCandidateWrap')) return;
        toggleChartMaximize();
      });
      document.getElementById('chartPreviewMaximize').addEventListener('click', function(e) {
        e.stopPropagation();
        toggleChartMaximize();
      });
      document.getElementById('chartPreviewTimeframeSelect').addEventListener('change', function(e) {
        handleSettingChange('settingChartTimeframe', this.value);
      });
      document.getElementById('chartPreviewTimeframeSelect').addEventListener('click', function(e) {
        e.stopPropagation();
      });
      document.getElementById('chartPreviewClose').addEventListener('click', function(e) {
        e.stopPropagation();
        closeChartPreview();
      });

      // Candidate tooltip open/close (supports touch)
      document.addEventListener('click', function(e) {
        if (e.target.closest('.candidate-badge-wrap')) return;
        closeAllCandidateTooltips();
      });
      var chartCandidateWrap = document.getElementById('chartPreviewCandidateWrap');
      var chartCandidateBadge = document.getElementById('chartPreviewCandidateBadge');
      if (chartCandidateWrap && chartCandidateBadge) {
        chartCandidateWrap.addEventListener('click', function(e) {
          e.stopPropagation();
        });
        chartCandidateBadge.addEventListener('click', function(e) {
          e.preventDefault();
          toggleCandidateTooltip(chartCandidateWrap);
        });
        chartCandidateBadge.addEventListener('keydown', function(e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleCandidateTooltip(chartCandidateWrap);
          }
        });
      }

      var isScreenshotMode = window.location.search.indexOf('screenshot=1') !== -1;
      openSocialCardFromQuery();

      // Screenshot helper (query param only, no effect on normal usage).
      if (isScreenshotMode) {
        chartSettings.enabled = true;
        chartSettings.timeframe = '1m';
        chartSettings.showSR15m = true;
        chartSettings.showSR1h = true;
        updateChartPreviewSize();

        handleScan().then(function() {
          setTimeout(function() {
            var firstCard = document.querySelector('.pick-card');
            if (firstCard && picks[0]) {
              showChartPreview(picks[0].symbol, firstCard);
            }
          }, 750);
        });
      }

      // Keyboard shortcut to close modal
      document.addEventListener('keydown', function(e) {
        if (e.key === 'Tab' && trapManagedDialogFocus(e)) return;
        if (e.key === 'Escape') {
          closeAllCandidateTooltips();
          closeSettingsModal();
          closeAboutModal();
          if (document.getElementById('helpPanel')?.classList.contains('visible')) {
            toggleHelp();
          }
          closeSocialCardModal();
          closeChartPreview();
        }
      });

      if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
        var hadServiceWorkerController = !!navigator.serviceWorker.controller;
        var serviceWorkerRefreshing = false;

        navigator.serviceWorker.addEventListener('controllerchange', function() {
          if (!hadServiceWorkerController || serviceWorkerRefreshing) return;
          serviceWorkerRefreshing = true;
          window.location.reload();
        });

        navigator.serviceWorker.register('service-worker.js').then(function(registration) {
          return registration.update().catch(function(err) {
            console.warn('Service worker update check failed:', err);
          });
        }).catch(function(err) {
          console.warn('Service worker registration failed:', err);
        });
      }

      // PWA Install prompt
      var deferredPrompt = null;
      var installBtn = document.getElementById('installPwaBtn');

      window.addEventListener('beforeinstallprompt', function(e) {
        e.preventDefault();
        deferredPrompt = e;
        installBtn.style.display = 'inline-flex';
      });

      installBtn.addEventListener('click', function() {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function(choiceResult) {
          if (choiceResult.outcome === 'accepted') {
            showToast('App installed!');
          }
          deferredPrompt = null;
          installBtn.style.display = 'none';
        });
      });

      window.addEventListener('appinstalled', function() {
        installBtn.style.display = 'none';
        deferredPrompt = null;
      });

      updateShareActionButtons();
    });
