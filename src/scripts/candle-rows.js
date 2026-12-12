    const CANDLE_COLUMNS = {
      binance:  { open: 1, high: 2, low: 3, close: 4, volume: 5, milliseconds: true },
      coinbase: { open: 3, high: 2, low: 1, close: 4, volume: 5 },
      kraken:   { open: 1, high: 2, low: 3, close: 4, volume: 6 },
    };

    function normalizeCandleRows(rows, columns, limit) {
      if (!Array.isArray(rows)) return [];
      function numberAt(row, index) {
        const value = row[index];
        return typeof value === 'string' || typeof value === 'number' ? parseFloat(value) : NaN;
      }
      const candles = [];
      for (const row of rows) {
        if (!Array.isArray(row) || row.length <= columns.volume) continue;
        const stamp = row[0];
        if (typeof stamp !== 'number' && typeof stamp !== 'string') continue;
        candles.push({
          time: columns.milliseconds ? Math.floor(Number(stamp) / 1000) : Number(stamp),
          open: numberAt(row, columns.open), high: numberAt(row, columns.high),
          low: numberAt(row, columns.low), close: numberAt(row, columns.close),
          volume: numberAt(row, columns.volume),
        });
      }
      const sorted = sanitizeCandles(candles);
      return limit > 0 && sorted.length > limit ? sorted.slice(-limit) : sorted;
    }

    function normalizeBinanceCandles(rows) {
      return normalizeCandleRows(rows, CANDLE_COLUMNS.binance);
    }

    function normalizeCoinbaseCandles(rows, limit) {
      return normalizeCandleRows(rows, CANDLE_COLUMNS.coinbase, limit);
    }

    function normalizeKrakenCandles(result, limit) {
      if (!result || typeof result !== 'object') return [];
      const pair = Object.keys(result).find(key => key !== 'last');
      return normalizeCandleRows(result[pair], CANDLE_COLUMNS.kraken, limit);
    }

    function sanitizeCandles(candles) {
      var byTime = {};
      (Array.isArray(candles) ? candles : []).forEach(function(candle) {
        var time = Number(candle && candle.time);
        var open = Number(candle && candle.open);
        var high = Number(candle && candle.high);
        var low = Number(candle && candle.low);
        var close = Number(candle && candle.close);
        var volume = Number(candle && candle.volume);
        var isFiniteCandle = [time, open, high, low, close, volume].every(Number.isFinite);
        if (!isFiniteCandle || time <= 0 || open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0) return;
        if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) return;
        byTime[String(time)] = {
          time: time,
          open: open,
          high: high,
          low: low,
          close: close,
          volume: volume,
        };
      });
      return Object.keys(byTime).map(function(key) {
        return byTime[key];
      }).sort(function(a, b) {
        return a.time - b.time;
      });
    }
