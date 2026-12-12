    // =============================================================================
    // Settings Modal
    // =============================================================================

    const SETTINGS_TAB_KEY = 'orion-screener-settings-tab';
    let currentSettingsTab = 'chart';
    let corsProxyDraft = null;
    let preferredProxyDraft = 'auto';
    let isTestingAllCorsProxies = false;
    let corsProxyTestRunId = 0;
    let corsProxyDraftSeed = 0;
    var socialCardState = {
      payload: null,
      url: '',
      onlyMode: false,
    };

    function createCorsProxyDraftEntry(proxy) {
      corsProxyDraftSeed += 1;
      return {
        url: proxy && proxy.url ? String(proxy.url) : '',
        encode: !!(proxy && proxy.encode),
        _id: 'proxy-' + corsProxyDraftSeed,
        _touched: false,
        _validation: null,
        _test: null,
        _testAbort: null,
      };
    }

    function copyCorsProxyList(list) {
      return (Array.isArray(list) ? list : []).map(function(proxy) {
        return createCorsProxyDraftEntry(proxy);
      });
    }

    function getCorsProxyLabel(proxy) {
      if (!proxy || !proxy.url) return 'Unknown';
      try {
        return new URL(proxy.url).hostname;
      } catch (e) {
        var raw = String(proxy.url);
        var lower = raw.toLowerCase();
        if (lower.startsWith('https://')) raw = raw.slice(8);
        if (lower.startsWith('http://')) raw = raw.slice(7);
        return raw.slice(0, 38);
      }
    }

    function validateCorsProxyDraftEntry(proxy, options) {
      var opts = options || {};
      var force = !!opts.force;
      var url = proxy && proxy.url ? String(proxy.url).trim() : '';
      var inspected = inspectCorsProxyUrl(url);
      return {
        valid: inspected.valid,
        show: !inspected.valid && (force || !!url || !!(proxy && proxy._touched)),
        message: inspected.message,
      };
    }

    function refreshCorsProxyValidation(proxy, options) {
      proxy._validation = validateCorsProxyDraftEntry(proxy, options);
      return proxy._validation;
    }

    function getCorsProxyDraftValidationSummary(force) {
      var summary = { hasInvalid: false, firstMessage: '' };
      (corsProxyDraft || []).forEach(function(proxy) {
        var validation = refreshCorsProxyValidation(proxy, { force: !!force });
        if (!validation.valid) {
          summary.hasInvalid = true;
          if (!summary.firstMessage) summary.firstMessage = validation.message;
        }
      });
      return summary;
    }

    function abortCorsProxyTest(proxy) {
      if (proxy && proxy._testAbort) {
        proxy._testAbort.abort();
        proxy._testAbort = null;
        proxy._test = null;
      }
    }

    function abortAllCorsProxyDraftTests() {
      corsProxyTestRunId += 1;
      (corsProxyDraft || []).forEach(function(proxy) {
        abortCorsProxyTest(proxy);
      });
      isTestingAllCorsProxies = false;
    }

    function getStoredPreferredProxyDraft() {
      try {
        var stored = localStorage.getItem(PROXY_STATUS_KEY);
        if (stored === null || stored === undefined || stored === '') return 'auto';
        var parsed = parseInt(stored, 10);
        if (Number.isFinite(parsed)) return String(parsed);
      } catch (e) {
        // Ignore storage errors
      }
      return 'auto';
    }

    function updateCorsProxyStatusFootnote() {
      var statusEl = document.getElementById('corsProxyStatus');
      if (!statusEl) return;

      var directBlocked = isDirectApiBlocked();
      var summary = getCorsProxyDraftValidationSummary(false);
      var statusParts = [];
      statusParts.push('Market scans use Binance directly, independently of these chart/legacy proxy settings.');
      statusParts.push(directBlocked
        ? 'Direct Orion API access is blocked here; legacy diagnostics use proxy fallback.'
        : 'Legacy Orion diagnostics try direct access before proxy fallback.'
      );

      var isCustom = false;
      try {
        isCustom = localStorage.getItem(CORS_PROXIES_STORAGE_KEY) !== null;
      } catch (e) {
        isCustom = false;
      }
      statusParts.push('Active list: ' + (isCustom ? 'custom' : 'default') + ' (' + CORS_PROXIES.length + ').');
      statusParts.push('Runtime health memory deprioritizes failing proxies for this tab.');
      statusParts.push(summary.hasInvalid
        ? 'Resolve highlighted URL errors before saving.'
        : 'Run Test or Test All before Save.'
      );
      statusEl.textContent = statusParts.join(' ');
    }

    function renderPreferredProxySelect() {
      var select = document.getElementById('settingPreferredProxy');
      if (!select) return;

      select.textContent = '';
      var autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = 'Auto (recommended)';
      select.appendChild(autoOpt);

      var list = corsProxyDraft ? corsProxyDraft : CORS_PROXIES;
      list.forEach(function(proxy, idx) {
        var option = document.createElement('option');
        option.value = String(idx);
        option.textContent = (idx + 1) + '. ' + getCorsProxyLabel(proxy);
        select.appendChild(option);
      });

      var nextValue = preferredProxyDraft || 'auto';
      var maxIndex = list.length - 1;
      if (nextValue !== 'auto') {
        var parsed = parseInt(nextValue, 10);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > maxIndex) {
          nextValue = 'auto';
        }
      }
      select.value = nextValue;
    }

    function getOrionApiTickerCount(data) {
      if (!data) return null;
      if (Array.isArray(data.tickers)) return data.tickers.length;
      if (data.data && Array.isArray(data.data.tickers)) return data.data.tickers.length;
      if (Array.isArray(data)) return data.length;
      return null;
    }

    function updateCorsProxyActionButtons() {
      var addBtn = document.getElementById('addCorsProxyBtn');
      var testAllBtn = document.getElementById('testAllCorsProxyBtn');
      var resetBtn = document.getElementById('resetCorsProxyBtn');
      var saveBtn = document.getElementById('saveCorsProxyBtn');
      var hasRows = Array.isArray(corsProxyDraft) && corsProxyDraft.length > 0;
      var summary = getCorsProxyDraftValidationSummary(false);

      if (addBtn) addBtn.disabled = isTestingAllCorsProxies;
      if (resetBtn) resetBtn.disabled = isTestingAllCorsProxies;
      if (testAllBtn) {
        testAllBtn.disabled = isTestingAllCorsProxies || !hasRows;
        testAllBtn.textContent = isTestingAllCorsProxies ? 'Testing All...' : 'Test All';
      }
      if (saveBtn) {
        saveBtn.disabled = isTestingAllCorsProxies || !hasRows || summary.hasInvalid;
        saveBtn.title = summary.hasInvalid ? 'Fix invalid proxy URLs before saving.' : 'Save network settings';
      }
    }

    function applyProxyValidationToDom(proxy, inputEl, messageEl) {
      var validation = proxy && proxy._validation ? proxy._validation : { valid: true, show: false, message: '' };
      if (inputEl) {
        inputEl.setAttribute('aria-invalid', (!validation.valid && validation.show) ? 'true' : 'false');
      }
      if (messageEl) {
        messageEl.textContent = validation.show ? validation.message : '';
      }
    }

    function updateCorsProxyTestRow(proxy) {
      var status = document.getElementById('proxy-status-' + proxy._id);
      if (!status) return;
      var item = status.closest('.proxy-item');
      var button = item.querySelector('.proxy-test-btn');
      var state = proxy._test ? proxy._test.state : '';
      var message = proxy._test ? proxy._test.message : 'Nicht getestet';
      var label = status.lastElementChild;
      if (label.textContent !== message) label.textContent = message;
      status.className = state ? 'proxy-test-status ' + state : 'proxy-test-status';
      item.classList.toggle('test-success', state === 'success');
      item.classList.toggle('test-error', state === 'error');
      button.textContent = state === 'testing' ? 'Testing...' : 'Test';
      button.disabled = isTestingAllCorsProxies || state === 'testing';
    }

    function updateCorsProxyBatchControls() {
      (corsProxyDraft || []).forEach(updateCorsProxyTestRow);
      updateCorsProxyActionButtons();
    }

    function invalidateCorsProxyTest(proxy) {
      proxy._test = null;
      if (isTestingAllCorsProxies) {
        // The remaining batch was requested for the previous configuration.
        abortAllCorsProxyDraftTests();
        updateCorsProxyBatchControls();
      } else {
        abortCorsProxyTest(proxy);
        updateCorsProxyTestRow(proxy);
      }
    }

    async function testCorsProxy(proxy, options) {
      var opts = options || {};
      if (!proxy) return false;
      abortCorsProxyTest(proxy);

      var validation = refreshCorsProxyValidation(proxy, { force: true });
      if (!validation.valid) {
        proxy._test = { state: 'error', message: 'Failed · ' + validation.message };
        if (!opts.skipRender) renderCorsProxySettingsUi();
        return false;
      }

      var testController = new AbortController();
      proxy._testAbort = testController;
      var signal = testController.signal;
      var normalized = normalizeCorsProxyEntry(proxy);
      if (!normalized) {
        proxy._test = { state: 'error', message: 'Failed · Invalid proxy URL' };
        proxy._testAbort = null;
        if (!opts.skipRender) renderCorsProxySettingsUi();
        return false;
      }

      var requestUrl = normalized.url + (normalized.encode ? encodeURIComponent(ORION_API) : ORION_API);
      proxy._test = { state: 'testing', message: 'Testing...' };
      if (!opts.skipRender) updateCorsProxyTestRow(proxy);

      var startedAt = Date.now();
      try {
        var result = await fetchJsonOrThrow(requestUrl, signal);
        if (proxy._testAbort !== testController || signal.aborted) return false;
        var tickerCount = getOrionApiTickerCount(result && result.data ? result.data : null);
        if (!Number.isFinite(tickerCount)) {
          throw new Error('Unexpected response (missing tickers array).');
        }
        var latency = Math.max(0, Date.now() - startedAt);
        proxy._test = {
          state: 'success',
          message: 'Passed · ' + tickerCount + ' tickers · ' + latency + 'ms',
        };
        return true;
      } catch (err) {
        if (proxy._testAbort !== testController) return false;
        if (err && err.name === 'AbortError') {
          proxy._test = null;
          return false;
        }
        var msg = err && err.message ? err.message : 'Unknown error';
        proxy._test = { state: 'error', message: 'Failed · ' + msg };
        return false;
      } finally {
        if (proxy._testAbort === testController) {
          proxy._testAbort = null;
          if (!opts.skipRender) updateCorsProxyTestRow(proxy);
        }
      }
    }

    async function testAllCorsProxies() {
      if (isTestingAllCorsProxies) return;
      if (!corsProxyDraft || corsProxyDraft.length === 0) {
        showToast('Add at least one proxy first', 'error');
        return;
      }

      var runId = ++corsProxyTestRunId;
      isTestingAllCorsProxies = true;
      updateCorsProxyBatchControls();
      var snapshot = corsProxyDraft.slice();
      var passed = 0;
      var tested = 0;

      try {
        for (var i = 0; i < snapshot.length; i += 1) {
          if (runId !== corsProxyTestRunId) return;
          var proxy = snapshot[i];
          if (!corsProxyDraft.includes(proxy)) continue;
          tested += 1;
          var ok = await testCorsProxy(proxy, { skipRender: false });
          if (runId !== corsProxyTestRunId) return;
          if (ok) passed += 1;
          if (i < snapshot.length - 1) {
            await sleep(120);
          }
        }
      } finally {
        if (runId === corsProxyTestRunId) {
          isTestingAllCorsProxies = false;
          updateCorsProxyBatchControls();
        }
      }

      if (tested === 0) {
        showToast('No proxies to test', 'error');
        return;
      }
      if (passed === tested) {
        showToast(passed + '/' + tested + ' proxies passed');
      } else {
        showToast(passed + '/' + tested + ' proxies passed. Review failures.', 'error');
      }
    }

    function renderCorsProxyList() {
      var container = document.getElementById('corsProxyList');
      if (!container) return;
      container.textContent = '';

      if (!corsProxyDraft) corsProxyDraft = copyCorsProxyList(CORS_PROXIES);
      if (!corsProxyDraft.length) {
        var empty = document.createElement('div');
        empty.className = 'settings-footnote';
        empty.textContent = 'No proxies configured. Reset defaults to restore.';
        container.appendChild(empty);
        return;
      }

      corsProxyDraft.forEach(function(proxy, idx) {
        var item = document.createElement('div');
        item.className = 'proxy-item';

        var top = document.createElement('div');
        top.className = 'proxy-item-top';

        var title = document.createElement('div');
        title.className = 'proxy-item-title';
        title.textContent = 'Proxy ' + (idx + 1) + ' · ' + getCorsProxyLabel(proxy);

        var actions = document.createElement('div');
        actions.className = 'proxy-item-actions';

        var testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'btn-secondary btn-small proxy-test-btn';
        testBtn.addEventListener('click', function() {
          testCorsProxy(proxy);
        });
        actions.appendChild(testBtn);

        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-secondary btn-small';
        removeBtn.textContent = 'Remove';
        removeBtn.addEventListener('click', function() {
          abortCorsProxyTest(proxy);
          corsProxyDraft.splice(idx, 1);
          if (preferredProxyDraft !== 'auto') {
            var preferredIndex = parseInt(preferredProxyDraft, 10);
            if (Number.isFinite(preferredIndex)) {
              if (preferredIndex === idx) preferredProxyDraft = 'auto';
              if (preferredIndex > idx) preferredProxyDraft = String(preferredIndex - 1);
            }
          }
          renderCorsProxySettingsUi();
        });
        actions.appendChild(removeBtn);

        top.appendChild(title);
        top.appendChild(actions);

        var fields = document.createElement('div');
        fields.className = 'proxy-item-fields';
        var inputId = 'proxy-url-' + proxy._id;
        var validationId = 'proxy-url-validation-' + proxy._id;
        var encodeId = 'proxy-encode-' + proxy._id;
        var statusId = 'proxy-status-' + proxy._id;

        var urlField = document.createElement('div');
        urlField.className = 'proxy-field';
        var urlLabel = document.createElement('label');
        urlLabel.className = 'proxy-field-label';
        urlLabel.setAttribute('for', inputId);
        urlLabel.textContent = 'Proxy URL';
        urlField.appendChild(urlLabel);
        var input = document.createElement('input');
        input.type = 'text';
        input.id = inputId;
        input.className = 'proxy-url-input';
        input.placeholder = 'https://example.com/proxy?url=';
        input.value = proxy.url || '';
        input.setAttribute('aria-describedby', validationId);
        var validationMessage = document.createElement('div');
        validationMessage.id = validationId;
        validationMessage.className = 'proxy-validation';
        validationMessage.setAttribute('role', 'status');
        validationMessage.setAttribute('aria-live', 'polite');
        input.addEventListener('input', function() {
          proxy.url = this.value;
          invalidateCorsProxyTest(proxy);
          if (String(this.value || '').trim().length > 0) proxy._touched = true;
          refreshCorsProxyValidation(proxy, { force: false });
          applyProxyValidationToDom(proxy, input, validationMessage);
          title.textContent = 'Proxy ' + (idx + 1) + ' · ' + getCorsProxyLabel(proxy);
          renderPreferredProxySelect();
          updateCorsProxyActionButtons();
          updateCorsProxyStatusFootnote();
        });
        input.addEventListener('blur', function() {
          proxy._touched = true;
          refreshCorsProxyValidation(proxy, { force: false });
          applyProxyValidationToDom(proxy, input, validationMessage);
          title.textContent = 'Proxy ' + (idx + 1) + ' · ' + getCorsProxyLabel(proxy);
          renderPreferredProxySelect();
          updateCorsProxyActionButtons();
          updateCorsProxyStatusFootnote();
        });
        urlField.appendChild(input);
        urlField.appendChild(validationMessage);
        fields.appendChild(urlField);

        var encodeField = document.createElement('div');
        encodeField.className = 'proxy-field';
        var encodeFieldLabel = document.createElement('label');
        encodeFieldLabel.className = 'proxy-field-label';
        encodeFieldLabel.setAttribute('for', encodeId);
        encodeFieldLabel.textContent = 'Encode URL';
        encodeField.appendChild(encodeFieldLabel);
        var encodeInline = document.createElement('div');
        encodeInline.className = 'proxy-field-inline';
        var encodeLabel = document.createElement('label');
        encodeLabel.className = 'proxy-toggle';
        var encodeInput = document.createElement('input');
        encodeInput.type = 'checkbox';
        encodeInput.id = encodeId;
        encodeInput.checked = !!proxy.encode;
        encodeInput.addEventListener('change', function() {
          proxy.encode = this.checked;
          invalidateCorsProxyTest(proxy);
          renderPreferredProxySelect();
          updateCorsProxyActionButtons();
        });
        var encodeText = document.createElement('span');
        encodeText.textContent = 'Encode target URL';
        encodeLabel.appendChild(encodeInput);
        encodeLabel.appendChild(encodeText);
        encodeInline.appendChild(encodeLabel);
        encodeField.appendChild(encodeInline);
        fields.appendChild(encodeField);

        var statusField = document.createElement('div');
        statusField.className = 'proxy-field';
        var statusLabel = document.createElement('div');
        statusLabel.className = 'proxy-field-label';
        statusLabel.textContent = 'Test Status';
        statusField.appendChild(statusLabel);
        var status = document.createElement('div');
        status.id = statusId;
        status.className = 'proxy-test-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        var dot = document.createElement('span');
        dot.className = 'proxy-test-dot';
        status.appendChild(dot);
        status.appendChild(document.createElement('span'));
        statusField.appendChild(status);
        fields.appendChild(statusField);

        refreshCorsProxyValidation(proxy, { force: false });
        applyProxyValidationToDom(proxy, input, validationMessage);

        item.appendChild(top);
        item.appendChild(fields);
        container.appendChild(item);
        updateCorsProxyTestRow(proxy);
      });
    }

    function renderCorsProxySettingsUi() {
      renderPreferredProxySelect();
      renderCorsProxyList();
      updateCorsProxyActionButtons();
      updateCorsProxyStatusFootnote();
    }

    function syncCorsProxySettingsUi() {
      abortAllCorsProxyDraftTests();
      corsProxyDraft = copyCorsProxyList(CORS_PROXIES);
      preferredProxyDraft = getStoredPreferredProxyDraft();
      renderCorsProxySettingsUi();
    }

    function addCorsProxyDraftRow() {
      if (!corsProxyDraft) corsProxyDraft = copyCorsProxyList(CORS_PROXIES);
      corsProxyDraft.push(createCorsProxyDraftEntry({ url: '', encode: true }));
      renderCorsProxySettingsUi();
      setTimeout(function() {
        var container = document.getElementById('corsProxyList');
        if (!container) return;
        var inputs = container.querySelectorAll('input.proxy-url-input');
        if (inputs.length) inputs[inputs.length - 1].focus();
      }, 0);
    }

    function saveCorsProxyDraft() {
      if (isTestingAllCorsProxies) return;

      var summary = getCorsProxyDraftValidationSummary(true);
      if (summary.hasInvalid) {
        renderCorsProxySettingsUi();
        showToast(summary.firstMessage || 'Fix invalid proxy URLs before saving.', 'error');
        return;
      }

      var preferredEntry = null;
      var nextPreferred = preferredProxyDraft || 'auto';
      if (nextPreferred !== 'auto') {
        var preferredIdx = parseInt(nextPreferred, 10);
        if (Number.isFinite(preferredIdx) && corsProxyDraft && corsProxyDraft[preferredIdx]) {
          preferredEntry = normalizeCorsProxyEntry(corsProxyDraft[preferredIdx]);
        }
      }

      applyCorsProxies(corsProxyDraft, true);
      pruneStoredProxyHealthState();

      var list = CORS_PROXIES;
      if (nextPreferred === 'auto') {
        try {
          localStorage.removeItem(PROXY_STATUS_KEY);
        } catch (e) {
          // Ignore storage errors
        }
      } else {
        var mappedIndex = -1;
        if (preferredEntry) {
          mappedIndex = list.findIndex(function(proxy) {
            return proxy.url === preferredEntry.url && !!proxy.encode === !!preferredEntry.encode;
          });
        }
        if (mappedIndex >= 0 && mappedIndex < list.length) {
          setPreferredProxyIndex(mappedIndex);
        } else {
          try {
            localStorage.removeItem(PROXY_STATUS_KEY);
          } catch (e) {
            // Ignore storage errors
          }
        }
      }

      corsProxyDraft = copyCorsProxyList(CORS_PROXIES);
      preferredProxyDraft = getStoredPreferredProxyDraft();
      renderCorsProxySettingsUi();
      showToast('Network settings saved');
    }

    function getStoredSettingsTab() {
      try {
        var stored = localStorage.getItem(SETTINGS_TAB_KEY);
        if (stored) return stored;
      } catch (e) {
        // Ignore storage errors
      }
      return currentSettingsTab;
    }

    function setActiveSettingsTab(tabId, persist, focusTab) {
      var tabs = document.querySelectorAll('.settings-tab');
      var panels = document.querySelectorAll('.settings-panel');
      if (!tabs.length || !panels.length) return;

      var nextTab = tabId || 'chart';
      var hasTab = Array.from(tabs).some(function(tab) {
        return tab.getAttribute('data-tab') === nextTab;
      });
      if (!hasTab) nextTab = 'chart';
      currentSettingsTab = nextTab;

      tabs.forEach(function(tab) {
        var isActive = tab.getAttribute('data-tab') === nextTab;
        tab.classList.toggle('active', isActive);
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tab.setAttribute('tabindex', isActive ? '0' : '-1');
        if (isActive && focusTab) tab.focus();
      });

      panels.forEach(function(panel) {
        var isActive = panel.getAttribute('data-panel') === nextTab;
        panel.classList.toggle('active', isActive);
        panel.hidden = !isActive;
      });

      if (persist) {
        try {
          localStorage.setItem(SETTINGS_TAB_KEY, nextTab);
        } catch (e) {
          // Ignore storage errors
        }
      }
    }

    function activateSettingsTabByOffset(currentTab, offset) {
      var tabs = Array.from(document.querySelectorAll('.settings-tab'));
      if (!tabs.length) return;
      var currentIndex = tabs.indexOf(currentTab);
      if (currentIndex < 0) return;
      var nextIndex = (currentIndex + offset + tabs.length) % tabs.length;
      var nextTab = tabs[nextIndex];
      if (!nextTab) return;
      setActiveSettingsTab(nextTab.getAttribute('data-tab'), true, true);
    }

    function handleSettingsTabListKeydown(e) {
      if (!e || !e.target || !e.target.classList || !e.target.classList.contains('settings-tab')) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        activateSettingsTabByOffset(e.target, 1);
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        activateSettingsTabByOffset(e.target, -1);
        return;
      }

      if (e.key === 'Home' || e.key === 'End') {
        var tabs = Array.from(document.querySelectorAll('.settings-tab'));
        if (!tabs.length) return;
        e.preventDefault();
        var nextTab = e.key === 'Home' ? tabs[0] : tabs[tabs.length - 1];
        setActiveSettingsTab(nextTab.getAttribute('data-tab'), true, true);
      }
    }

    function openSettingsModal() {
      var modal = document.getElementById('settingsModal');

      // Sync UI with current settings
      document.getElementById('settingChartEnabled').checked = chartSettings.enabled;
      document.getElementById('settingChartTimeframe').value = chartSettings.timeframe;
      document.getElementById('settingChartSize').value = chartSettings.size;
      document.getElementById('settingHoverDelay').value = String(chartSettings.hoverDelay);
      document.getElementById('settingSR15m').checked = chartSettings.showSR15m;
      document.getElementById('settingSR1h').checked = chartSettings.showSR1h;
      document.getElementById('settingSR4h').checked = chartSettings.showSR4h;
      document.getElementById('settingSR1d').checked = chartSettings.showSR1d;
      setActiveSettingsTab(getStoredSettingsTab(), false, true);
      syncChartStyleInputs();
      syncCorsProxySettingsUi();
      showManagedDialog(modal, '.settings-tab.active', document.getElementById('settingsBtn'));
    }

    function closeSettingsModal() {
      var modal = document.getElementById('settingsModal');
      hideManagedDialog(modal);
      abortAllCorsProxyDraftTests();
    }

    function openAboutModal() {
      var modal = document.getElementById('aboutModal');
      showManagedDialog(modal, '#aboutModalClose', document.getElementById('aboutBtn'));
    }

    function closeAboutModal() {
      var modal = document.getElementById('aboutModal');
      hideManagedDialog(modal);
    }

    function handleSettingChange(settingId, value) {
      switch (settingId) {
        case 'settingChartEnabled':
          chartSettings.enabled = value;
          if (!value) closeChartPreview();
          break;
        case 'settingChartTimeframe':
          if (!BINANCE_INTERVALS[value] || chartSettings.timeframe === value) return;
          chartSettings.timeframe = value;
          scheduleChartTimeframeRefresh();
          break;
        case 'settingChartSize':
          chartSettings.size = value;
          updateChartPreviewSize();
          scheduleChartPreviewLayoutSync();
          break;
        case 'settingHoverDelay':
          chartSettings.hoverDelay = parseInt(value, 10);
          break;
        case 'settingSR15m':
          chartSettings.showSR15m = value;
          break;
        case 'settingSR1h':
          chartSettings.showSR1h = value;
          break;
        case 'settingSR4h':
          chartSettings.showSR4h = value;
          break;
        case 'settingSR1d':
          chartSettings.showSR1d = value;
          break;
      }
      saveSettings();
    }

    function updateChartPreviewSize() {
      var preview = document.getElementById('chartPreview');
      var size = CHART_SIZES[chartSettings.size] || CHART_SIZES.medium;
      preview.style.width = size.width + 'px';
      preview.style.height = size.height + 'px';
    }

    function getPreviewLayout(cardElement) {
      var margin = 16;

      // Mobile: full-width bottom sheet (CSS handles positioning)
      if (isMobileDevice()) {
        var mobileHeight = isChartMaximized ? Math.floor(window.innerHeight * 0.7) : 300;
        return {
          width: window.innerWidth,
          height: mobileHeight,
          left: 0,
          top: window.innerHeight - mobileHeight,
        };
      }

      // Desktop maximized
      if (isChartMaximized) {
        var maxWidth = Math.min(window.innerWidth - margin * 2, 960);
        var maxHeight = Math.min(window.innerHeight - margin * 2, 640);
        return {
          width: maxWidth,
          height: maxHeight,
          left: Math.max(margin, (window.innerWidth - maxWidth) / 2),
          top: Math.max(margin, (window.innerHeight - maxHeight) / 2),
        };
      }

      // Desktop normal
      var size = CHART_SIZES[chartSettings.size] || CHART_SIZES.medium;
      var rect = cardElement.getBoundingClientRect();
      var left;

      if (rect.right + margin + size.width < window.innerWidth - margin) {
        left = rect.right + margin;
      } else if (rect.left - margin - size.width > margin) {
        left = rect.left - size.width - margin;
      } else {
        left = Math.max(margin, (window.innerWidth - size.width) / 2);
      }

      var top = rect.top;
      if (top + size.height > window.innerHeight - margin) {
        top = window.innerHeight - size.height - margin;
      }
      if (top < margin) {
        top = margin;
      }

      return {
        width: size.width,
        height: size.height,
        left: left,
        top: top,
      };
    }

    function applyPreviewLayout(layout) {
      var preview = document.getElementById('chartPreview');
      var container = document.getElementById('chartContainer');
      var body = document.getElementById('chartPreviewBody');

      // Narrow-screen CSS can override this; touch landscapes still need a layout.
      preview.style.width = layout.width + 'px';
      preview.style.height = layout.height + 'px';
      preview.style.left = layout.left + 'px';
      preview.style.top = layout.top + 'px';

      preview.classList.toggle('maximized', isChartMaximized);
      var maximizeButton = document.getElementById('chartPreviewMaximize');
      if (maximizeButton) {
        maximizeButton.setAttribute('aria-expanded', isChartMaximized ? 'true' : 'false');
        maximizeButton.setAttribute('aria-label', isChartMaximized ? 'Collapse chart preview' : 'Expand for full data view');
      }

      container.style.width = '100%';
      var bodyRect = body ? body.getBoundingClientRect() : null;
      var chartWidth = bodyRect ? Math.round(bodyRect.width) : layout.width;
      var chartHeight = bodyRect ? Math.round(bodyRect.height) : layout.height;
      chartWidth = Math.max(200, chartWidth);
      chartHeight = Math.max(1, chartHeight);
      container.style.height = chartHeight + 'px';

      if (chartInstance) {
        chartInstance.resize(chartWidth, chartHeight);
      }
    }
