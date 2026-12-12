    // =============================================================================
    // UI Helpers
    // =============================================================================

    function isMobileDevice() {
      return window.matchMedia('(max-width: 640px)').matches ||
             window.matchMedia('(pointer: coarse)').matches ||
             'ontouchstart' in window ||
             navigator.maxTouchPoints > 0;
    }

    function isTouchDevice() {
      return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    }

    function formatVolume(volume) {
      if (volume >= 1e9) return (volume / 1e9).toFixed(2) + 'B';
      if (volume >= 1e6) return (volume / 1e6).toFixed(2) + 'M';
      if (volume >= 1e3) return (volume / 1e3).toFixed(1) + 'K';
      return volume.toFixed(0);
    }

    function formatPrice(price) {
      if (price < 1) return price.toPrecision(4);
      return price.toLocaleString(undefined, { maximumFractionDigits: 2 });
    }

    function formatPercent(value, decimals) {
      const places = typeof decimals === 'number' ? decimals : 2;
      if (!Number.isFinite(value)) return '0%';
      return value.toFixed(places) + '%';
    }

    function formatChange(change) {
      const sign = change >= 0 ? '+' : '';
      return sign + change.toFixed(2) + '%';
    }

    function getTradingViewLink(symbol) {
      const cleanSymbol = symbol.replace('/', '');
      return 'https://www.tradingview.com/chart/?symbol=BINANCE:' + cleanSymbol + '.P';
    }

    function getBinanceFuturesLink(symbol) {
      const cleanSymbol = symbol.replace('/', '');
      return 'https://www.binance.com/en/futures/' + cleanSymbol;
    }

    function getBitunixFuturesLink(symbol) {
      const cleanSymbol = symbol.replace('/', '');
      return 'https://www.bitunix.com/contract-trade/' + cleanSymbol;
    }

    function showToast(message, type) {
      type = type || 'success';
      const toast = document.getElementById('toast');
      toast.textContent = message;
      toast.className = 'toast ' + type + ' show';
      setTimeout(function() {
        toast.classList.remove('show');
      }, 2500);
    }

    function updateScreenerStatus(title, detail) {
      var titleElement = document.getElementById('heroStatusTitle');
      var detailElement = document.getElementById('heroStatusDetail');
      if (titleElement) titleElement.textContent = title;
      if (detailElement) detailElement.textContent = detail;
    }

    function clearScanError() {
      var errorBox = document.getElementById('error');
      var errorText = document.getElementById('errorText');
      if (errorText) errorText.textContent = '';
      if (errorBox) errorBox.style.display = 'none';
    }

    function getScanErrorMessage(error) {
      if (error && error.name === 'MarketDataError') return error.message;
      if (error && error.name === 'TimeoutError') return error.message;
      return 'Market data is unavailable right now. Check your connection and retry.';
    }

    function showScanError(error) {
      var message = getScanErrorMessage(error);
      var errorBox = document.getElementById('error');
      var errorText = document.getElementById('errorText');
      if (errorText) errorText.textContent = message;
      if (errorBox) errorBox.style.display = 'flex';
      updateScreenerStatus('Scan unavailable', 'Retry or check network settings');
      return message;
    }

    var dialogFocusState = {
      element: null,
      returnTo: null,
    };

    const DIALOG_FOCUSABLE_SELECTOR = [
      'a[href]:not([aria-disabled="true"])',
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');

    function getDialogFocusableElements(dialog) {
      if (!dialog) return [];
      return Array.from(dialog.querySelectorAll(DIALOG_FOCUSABLE_SELECTOR)).filter(function(element) {
        return !element.hidden && element.getClientRects().length > 0;
      });
    }

    function showManagedDialog(dialog, preferredFocus, returnFocus) {
      if (!dialog) return;
      var returnTo = returnFocus instanceof HTMLElement
        ? returnFocus
        : (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      dialog.classList.add('visible');
      dialog.setAttribute('aria-hidden', 'false');
      document.body.classList.add('dialog-open');
      dialogFocusState.element = dialog;
      dialogFocusState.returnTo = returnTo;

      var target = typeof preferredFocus === 'string'
        ? dialog.querySelector(preferredFocus)
        : preferredFocus;
      if (!target) target = getDialogFocusableElements(dialog)[0];
      if (!target) {
        target = dialog.querySelector('.modal, .help-panel-inner') || dialog;
      }
      if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      var focusTarget = function() {
        if (dialogFocusState.element === dialog && target && typeof target.focus === 'function') {
          target.focus({ preventScroll: true });
        }
      };
      focusTarget();
      setTimeout(focusTarget, 0);
    }

    function hideManagedDialog(dialog) {
      if (!dialog) return;
      dialog.classList.remove('visible');
      dialog.setAttribute('aria-hidden', 'true');
      if (dialogFocusState.element !== dialog) return;

      var returnTo = dialogFocusState.returnTo;
      dialogFocusState.element = null;
      dialogFocusState.returnTo = null;
      document.body.classList.remove('dialog-open');
      if (returnTo && returnTo.isConnected && typeof returnTo.focus === 'function') {
        setTimeout(function() {
          returnTo.focus({ preventScroll: true });
        }, 0);
      }
    }

    function trapManagedDialogFocus(event) {
      var dialog = dialogFocusState.element;
      if (!dialog || event.key !== 'Tab') return false;
      var focusable = getDialogFocusableElements(dialog);
      if (!focusable.length) {
        event.preventDefault();
        return true;
      }

      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return true;
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
        return true;
      }
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
        return true;
      }
      return false;
    }

    function createSvgIcon(paths, width, height) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('width', width || '16');
      svg.setAttribute('height', height || '16');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');

      paths.forEach(function(d) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        svg.appendChild(path);
      });

      return svg;
    }
