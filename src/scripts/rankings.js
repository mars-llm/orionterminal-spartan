    // =============================================================================
    // Candidate Highlights (Top Picks)
    // =============================================================================

    const CANDIDATE_BADGE_ICON_PATH = 'M12 2L15.09 8.26L22 9.27L17 14.14L18.18 22L12 18.77L5.82 22L7 14.14L2 9.27L8.91 8.26L12 2Z';

    function clamp(value, min, max) {
      if (!Number.isFinite(value)) return min;
      if (value < min) return min;
      if (value > max) return max;
      return value;
    }

    function percentile(sortedValues, p) {
      if (!sortedValues || sortedValues.length === 0) return null;
      var idx = Math.floor((sortedValues.length - 1) * p);
      idx = Math.max(0, Math.min(sortedValues.length - 1, idx));
      return sortedValues[idx];
    }

    function buildWinsorScale(values) {
      var finite = (values || [])
        .filter(function(v) { return Number.isFinite(v); })
        .sort(function(a, b) { return a - b; });
      if (finite.length === 0) return { low: 0, high: 1 };

      var low = percentile(finite, 0.05);
      var high = percentile(finite, 0.95);
      if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) {
        low = finite[0];
        high = finite[finite.length - 1];
      }
      if (high <= low) {
        // Avoid divide-by-zero normalization.
        high = low + 1;
      }
      return { low: low, high: high };
    }

    function normalizeWithScale(value, scale) {
      if (!scale) return 0;
      if (!Number.isFinite(value)) return 0;
      var denom = scale.high - scale.low;
      if (denom <= 0) return 0.5;
      var v = clamp(value, scale.low, scale.high);
      return (v - scale.low) / denom;
    }

    function buildRankMap(picks, getValue) {
      var entries = (picks || []).map(function(pick) {
        var value = getValue(pick);
        return {
          symbol: pick.symbol,
          value: Number.isFinite(value) ? value : -Infinity,
        };
      });
      entries.sort(function(a, b) { return b.value - a.value; });
      var rankMap = {};
      entries.forEach(function(entry, idx) {
        if (!rankMap[entry.symbol]) {
          rankMap[entry.symbol] = idx + 1;
        }
      });
      return rankMap;
    }

    function evaluateCandidateHighlights(nextPicks) {
      var highlights = { bySymbol: {}, topSymbols: [], total: 0 };
      if (!Array.isArray(nextPicks) || nextPicks.length === 0) return highlights;

      var hasBtc = Number.isFinite(latestBtcChange24h);
      highlights.total = nextPicks.length;

      var liquidityValues = nextPicks.map(function(pick) {
        return Math.log10(Math.max(1, pick.volume24h || 0));
      });
      var activityValues = nextPicks.map(function(pick) {
        return Math.log10(Math.max(1, pick.ticks5m || 0));
      });
      var volatilityValues = nextPicks.map(function(pick) {
        return pick.volatility15m;
      });
      var btcRelAbsValues = hasBtc
        ? nextPicks.map(function(pick) { return Math.abs((pick.priceChange24h || 0) - latestBtcChange24h); })
        : [];

      var scales = {
        liquidity: buildWinsorScale(liquidityValues),
        activity: buildWinsorScale(activityValues),
        volatility: buildWinsorScale(volatilityValues),
        btcRel: hasBtc ? buildWinsorScale(btcRelAbsValues) : null,
      };

      // Scoring is a weighted blend of the metrics traders care about most:
      // liquidity (VolUSD), tape activity (5m trades), and short-term volatility.
      // BTC-relative move is included when BTC data is available.
      var weights = { liquidity: 0.32, activity: 0.32, volatility: 0.26, btcRel: 0.10 };
      var totalWeight = weights.liquidity + weights.activity + weights.volatility + (hasBtc ? weights.btcRel : 0);

      var liquidityRank = buildRankMap(nextPicks, function(pick) { return pick.volume24h; });
      var activityRank = buildRankMap(nextPicks, function(pick) { return pick.ticks5m; });
      var volatilityRank = buildRankMap(nextPicks, function(pick) { return pick.volatility15m; });
      var btcRelRank = hasBtc
        ? buildRankMap(nextPicks, function(pick) { return Math.abs((pick.priceChange24h || 0) - latestBtcChange24h); })
        : {};

      nextPicks.forEach(function(pick) {
        var liquidityRaw = Math.log10(Math.max(1, pick.volume24h || 0));
        var activityRaw = Math.log10(Math.max(1, pick.ticks5m || 0));
        var volatilityRaw = pick.volatility15m;
        var btcRelAbs = hasBtc ? Math.abs((pick.priceChange24h || 0) - latestBtcChange24h) : null;

        var liquidityN = normalizeWithScale(liquidityRaw, scales.liquidity);
        var activityN = normalizeWithScale(activityRaw, scales.activity);
        var volatilityN = normalizeWithScale(volatilityRaw, scales.volatility);
        var btcRelN = hasBtc ? normalizeWithScale(btcRelAbs, scales.btcRel) : 0;

        var score01 = (
          liquidityN * weights.liquidity +
          activityN * weights.activity +
          volatilityN * weights.volatility +
          (hasBtc ? btcRelN * weights.btcRel : 0)
        ) / totalWeight;

        var relativeChange = hasBtc ? ((pick.priceChange24h || 0) - latestBtcChange24h) : null;

        highlights.bySymbol[pick.symbol] = {
          score: Math.round(score01 * 100),
          liquidity: { value: pick.volume24h, rank: liquidityRank[pick.symbol] || null },
          activity: { value: pick.ticks5m, rank: activityRank[pick.symbol] || null },
          volatility: { value: pick.volatility15m, rank: volatilityRank[pick.symbol] || null },
          btcRelative: hasBtc
            ? { value: relativeChange, abs: btcRelAbs, rank: btcRelRank[pick.symbol] || null }
            : null,
          topRank: null,
        };
      });

      // Pick top 3 by score (deterministic tie-breakers).
      var sorted = nextPicks.slice().sort(function(a, b) {
        var aInfo = highlights.bySymbol[a.symbol];
        var bInfo = highlights.bySymbol[b.symbol];
        var scoreDiff = (bInfo ? bInfo.score : 0) - (aInfo ? aInfo.score : 0);
        if (scoreDiff !== 0) return scoreDiff;

        var ticksDiff = (b.ticks5m || 0) - (a.ticks5m || 0);
        if (ticksDiff !== 0) return ticksDiff;

        var volDiff = (b.volatility15m || 0) - (a.volatility15m || 0);
        if (volDiff !== 0) return volDiff;

        return (b.volume24h || 0) - (a.volume24h || 0);
      });

      sorted.slice(0, 3).forEach(function(pick, idx) {
        var info = pick && highlights.bySymbol[pick.symbol];
        if (!info) return;
        info.topRank = idx + 1;
        highlights.topSymbols.push(pick.symbol);
      });

      return highlights;
    }

    function pinTopCandidates(nextPicks, highlights) {
      if (!Array.isArray(nextPicks) || nextPicks.length === 0) return [];
      if (!highlights || !Array.isArray(highlights.topSymbols) || highlights.topSymbols.length === 0) {
        return nextPicks.slice();
      }

      var topLookup = {};
      highlights.topSymbols.forEach(function(symbol) {
        topLookup[symbol] = true;
      });

      var bySymbol = {};
      nextPicks.forEach(function(pick) {
        bySymbol[pick.symbol] = pick;
      });

      var ordered = [];
      highlights.topSymbols.forEach(function(symbol) {
        var pick = bySymbol[symbol];
        if (pick) ordered.push(pick);
      });

      nextPicks.forEach(function(pick) {
        if (!topLookup[pick.symbol]) ordered.push(pick);
      });

      return ordered;
    }

    function setCandidateTooltipOpen(wrap, open) {
      if (!wrap) return;
      var isOpen = !!open;
      wrap.classList.toggle('open', isOpen);
      var badge = wrap.querySelector('.candidate-badge');
      if (badge) badge.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }

    function closeAllCandidateTooltips(exceptWrap) {
      document.querySelectorAll('.candidate-badge-wrap.open').forEach(function(wrap) {
        if (exceptWrap && wrap === exceptWrap) return;
        setCandidateTooltipOpen(wrap, false);
      });
    }

    function toggleCandidateTooltip(wrap) {
      if (!wrap) return;
      var willOpen = !wrap.classList.contains('open');
      closeAllCandidateTooltips(willOpen ? wrap : null);
      setCandidateTooltipOpen(wrap, willOpen);
    }

    function formatRank(rank, total) {
      if (!rank || !total) return '';
      return '#' + rank + '/' + total;
    }

    function buildCandidateTooltipText(symbol, highlight, total) {
      var lines = [];
      lines.push('Top Candidate #' + highlight.topRank + ' — ' + symbol);
      lines.push('Score: ' + highlight.score + '/100');
      lines.push('Liquidity (24h VolUSD): ' + formatVolume(highlight.liquidity.value) + ' ' + formatRank(highlight.liquidity.rank, total));
      lines.push('Activity (5m Trades): ' + (Number.isFinite(highlight.activity.value) ? highlight.activity.value.toLocaleString() : '—') + ' ' + formatRank(highlight.activity.rank, total));
      lines.push('Volatility (15m): ' + formatPercent(highlight.volatility.value, 2) + ' ' + formatRank(highlight.volatility.rank, total));
      if (highlight.btcRelative) {
        lines.push('BTC Δ (24h): ' + formatChange(highlight.btcRelative.value) + ' ' + formatRank(highlight.btcRelative.rank, total));
      }
      lines.push('Weighted: Liquidity, Activity, Volatility' + (highlight.btcRelative ? ', BTC Δ' : ''));
      return lines.join('\n');
    }

    function populateCandidateTooltip(tooltipEl, symbol, highlight, total) {
      tooltipEl.textContent = '';

      var title = document.createElement('div');
      title.className = 'candidate-tooltip-title';
      title.textContent = 'Top Candidate #' + highlight.topRank;
      tooltipEl.appendChild(title);

      var subtitle = document.createElement('div');
      subtitle.className = 'candidate-tooltip-subtitle';
      subtitle.textContent = symbol + ' · Score ' + highlight.score + '/100';
      tooltipEl.appendChild(subtitle);

      var grid = document.createElement('div');
      grid.className = 'candidate-tooltip-grid';

      function addRow(label, value, rank) {
        var row = document.createElement('div');
        row.className = 'candidate-tooltip-row';
        var labelSpan = document.createElement('span');
        labelSpan.className = 'candidate-tooltip-label';
        labelSpan.textContent = label;
        var valueSpan = document.createElement('span');
        valueSpan.className = 'candidate-tooltip-value';
        valueSpan.textContent = value;
        row.appendChild(labelSpan);
        row.appendChild(valueSpan);
        if (rank) {
          var rankSpan = document.createElement('span');
          rankSpan.className = 'candidate-tooltip-rank';
          rankSpan.textContent = rank;
          row.appendChild(rankSpan);
        }
        grid.appendChild(row);
      }

      addRow('Liquidity', formatVolume(highlight.liquidity.value), formatRank(highlight.liquidity.rank, total));
      addRow('Activity', Number.isFinite(highlight.activity.value) ? highlight.activity.value.toLocaleString() + ' / 5m' : '—', formatRank(highlight.activity.rank, total));
      addRow('Volatility', formatPercent(highlight.volatility.value, 2), formatRank(highlight.volatility.rank, total));
      if (highlight.btcRelative) {
        addRow('BTC Δ', formatChange(highlight.btcRelative.value), formatRank(highlight.btcRelative.rank, total));
      }

      tooltipEl.appendChild(grid);

      var footer = document.createElement('div');
      footer.className = 'candidate-tooltip-footnote';
      footer.textContent = 'Weighted: Liquidity · Activity · Volatility' + (highlight.btcRelative ? ' · BTC Δ' : '');
      tooltipEl.appendChild(footer);
    }

    function setCandidateBadgeContent(badgeEl, symbol, highlight, total, tooltipEl) {
      badgeEl.className = 'candidate-badge rank-' + highlight.topRank;
      badgeEl.textContent = '';
      var icon = createSvgIcon([CANDIDATE_BADGE_ICON_PATH], '16', '16');
      icon.setAttribute('aria-hidden', 'true');
      icon.classList.add('candidate-badge-icon');
      badgeEl.appendChild(icon);
      var text = document.createElement('span');
      text.textContent = 'Top ' + highlight.topRank;
      badgeEl.appendChild(text);
      var hint = createSvgIcon(['M6 9l6 6 6-6'], '12', '12');
      hint.setAttribute('aria-hidden', 'true');
      hint.classList.add('candidate-badge-hint');
      badgeEl.appendChild(hint);

      var tooltipText = buildCandidateTooltipText(symbol, highlight, total);
      badgeEl.setAttribute('aria-label', tooltipText.replace(/\n/g, '. '));

      if (tooltipEl) {
        populateCandidateTooltip(tooltipEl, symbol, highlight, total);
      }
    }

    function fallbackCopyText(text) {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();

      var copied = false;
      try {
        copied = document.execCommand('copy');
      } catch (e) {
        copied = false;
      }

      document.body.removeChild(textarea);
      return copied;
    }

    async function copyTextToClipboard(text) {
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch (e) {
          // Fall back to execCommand for file:// usage.
        }
      }
      return fallbackCopyText(text);
    }
