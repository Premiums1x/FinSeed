'use strict';
// Canvas chart for the design sample. Pure renderer: it draws exactly the
// slice of bars it is given and never looks past `to`, so the page decides
// what is revealed. Pointer events are reported back to the caller and change
// nothing but the crosshair.
(function (root) {
  var COLORS = {
    up: '#BA3746',
    down: '#08734E',
    flat: '#8A9A98',
    grid: '#E7EEEC',
    axis: '#7C8F8D',
    ink: '#172C2B',
    ink2: '#526766',
    ink3: '#7C8F8D',
    line: '#DCE5E2',
    brand: '#075F59',
    evidence: '#3858A6',
    ma5: '#B8791A',
    ma20: '#5B6CA8',
    band: 'rgba(7,95,89,0.045)',
    anchor: 'rgba(56,88,166,0.08)'
  };
  var FONT = '"Segoe UI","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  var activeContext = null;

  function create(canvas, options) {
    var g = canvas.getContext('2d');
    var last = null;

    function measure() {
      var w = canvas.clientWidth;
      var h = canvas.clientHeight;
      if (!w || !h) return null;
      var ratio = Math.min(root.devicePixelRatio || 1, 3);
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      return { w: w, h: h };
    }

    function geometry(state, size) {
      var padL = 6;
      var padR = state.axisWidth || 62;
      var padT = 10;
      var padB = 22;
      var volH = Math.round((size.h - padT - padB) * 0.24);
      var priceTop = padT;
      var priceBottom = size.h - padB - volH - 10;
      var volTop = priceBottom + 10;
      var volBottom = size.h - padB;
      var plotW = size.w - padL - padR;
      var count = state.to - state.from + 1;
      var dx = plotW / count;
      return {
        padL: padL, padR: padR, padT: padT, padB: padB,
        priceTop: priceTop, priceBottom: priceBottom,
        volTop: volTop, volBottom: volBottom,
        plotW: plotW, dx: dx, right: size.w - padR, bottom: volBottom,
        x: function (i) { return padL + (i - state.from + 0.5) * dx; }
      };
    }

    function draw(state) {
      last = state;
      var size = measure();
      if (!size) return;
      var rows = state.rows;
      var geo = geometry(state, size);
      var w = size.w;
      var h = size.h;
      g.clearRect(0, 0, w, h);
      activeContext = g;
      g.textBaseline = 'middle';
      g.lineJoin = 'round';

      var bars = [];
      var peak = -Infinity;
      var trough = Infinity;
      var maxVolume = 1;
      for (var i = state.from; i <= state.to; i++) {
        var bar = rows[i][1];
        bars.push({ i: i, o: bar[0], hi: bar[1], lo: bar[2], c: bar[3], v: bar[4] });
        if (bar[1] > peak) peak = bar[1];
        if (bar[2] < trough) trough = bar[2];
        if (bar[4] > maxVolume) maxVolume = bar[4];
      }

      var maSeries = [];
      if (state.ma) {
        if (state.ma[5]) maSeries.push({ n: 5, color: COLORS.ma5 });
        if (state.ma[20]) maSeries.push({ n: 20, color: COLORS.ma20 });
      }
      for (var s = 0; s < maSeries.length; s++) {
        maSeries[s].values = [];
        for (var j = state.from; j <= state.to; j++) {
          var value = movingAverage(rows, j, maSeries[s].n);
          maSeries[s].values.push(value);
          if (value !== null) {
            if (value > peak) peak = value;
            if (value < trough) trough = value;
          }
        }
      }
      if (state.costMills && state.costMills > trough && state.costMills < peak) {
        // keep the cost line inside the frame only when it is already in range
      } else if (state.costMills) {
        peak = Math.max(peak, state.costMills);
        trough = Math.min(trough, state.costMills);
      }
      if (state.prevCloseMills) {
        peak = Math.max(peak, state.prevCloseMills);
        trough = Math.min(trough, state.prevCloseMills);
      }
      var span = Math.max(peak - trough, 1);
      var pad = Math.max(span * 0.12, 200);
      var max = peak + pad;
      var min = trough - pad;
      var y = function (v) {
        return geo.priceTop + (max - v) / (max - min) * (geo.priceBottom - geo.priceTop);
      };

      // pre-session band: bars before the practice started are context only
      if (state.sessionStartIndex != null && state.sessionStartIndex > state.from) {
        var bandRight = Math.min(geo.x(state.sessionStartIndex - 1) + geo.dx / 2, geo.right);
        g.fillStyle = COLORS.band;
        g.fillRect(geo.padL, geo.priceTop, bandRight - geo.padL, geo.bottom - geo.priceTop);
        g.font = '11px ' + FONT;
        g.fillStyle = COLORS.ink3;
        g.textAlign = 'left';
        if (bandRight - geo.padL > 120) {
          g.fillText('开局前 · 仅供观察', geo.padL + 6, geo.priceTop + 8);
        }
      }

      // evidence anchor
      if (state.anchor != null && state.anchor >= state.from && state.anchor <= state.to) {
        var ax = geo.x(state.anchor);
        g.fillStyle = COLORS.anchor;
        g.fillRect(ax - geo.dx / 2, geo.priceTop, geo.dx, geo.bottom - geo.priceTop);
      }

      // horizontal grid and price axis on rounded levels
      g.font = '11px ' + FONT;
      var step = niceStep(max - min);
      for (var level = Math.ceil(min / step) * step; level <= max; level += step) {
        var cy = y(level);
        if (cy < geo.priceTop + 6 || cy > geo.priceBottom - 4) continue;
        strokeLine(0, cy, geo.right, cy, COLORS.grid, 1, [3, 3]);
        g.fillStyle = COLORS.axis;
        g.textAlign = 'right';
        g.fillText((level / 1000).toFixed(2), w - 4, cy);
      }

      // volume frame
      strokeLine(0, geo.bottom, geo.right, geo.bottom, COLORS.line, 1, []);
      strokeLine(0, geo.priceBottom + 5, geo.right, geo.priceBottom + 5, COLORS.grid, 1, []);

      // day boundaries
      for (var d = state.from + 1; d <= state.to; d++) {
        if (rows[d][0].slice(0, 10) !== rows[d - 1][0].slice(0, 10)) {
          var bx = geo.x(d) - geo.dx / 2;
          strokeLine(bx, geo.priceTop, bx, geo.bottom, '#C7D6D3', 1, [4, 4]);
          g.font = '600 11px ' + FONT;
          var label = rows[d][0].slice(5, 10).replace('-', '/');
          var tw = g.measureText(label).width;
          g.fillStyle = '#FFFFFF';
          g.fillRect(bx + 4, geo.priceTop, tw + 8, 16);
          g.fillStyle = COLORS.ink2;
          g.textAlign = 'left';
          g.fillText(label, bx + 8, geo.priceTop + 8);
        }
      }

      // previous close reference
      if (state.prevCloseMills) {
        var py = y(state.prevCloseMills);
        strokeLine(0, py, geo.right, py, '#B9C8C5', 1, [2, 3]);
        var text = '昨收 ' + (state.prevCloseMills / 1000).toFixed(2);
        g.font = '11px ' + FONT;
        var pw = g.measureText(text).width;
        g.fillStyle = '#FFFFFF';
        g.fillRect(geo.padL + 4, py - 8, pw + 8, 16);
        g.fillStyle = COLORS.ink3;
        g.textAlign = 'left';
        g.fillText(text, geo.padL + 8, py);
      }

      // candles and volume
      var bodyW = Math.max(1, Math.min(22, geo.dx * 0.68));
      for (var c = 0; c < bars.length; c++) {
        var b = bars[c];
        var cx = geo.x(b.i);
        var color = b.c > b.o ? COLORS.up : b.c < b.o ? COLORS.down : COLORS.flat;
        strokeLine(cx, y(b.hi), cx, y(b.lo), color, 1.2, []);
        var top = Math.min(y(b.o), y(b.c));
        var height = Math.max(1.4, Math.abs(y(b.o) - y(b.c)));
        g.fillStyle = color;
        g.fillRect(cx - bodyW / 2, top, bodyW, height);
        var vh = b.v / maxVolume * (geo.volBottom - geo.volTop - 16);
        g.globalAlpha = 0.5;
        g.fillRect(cx - bodyW / 2, geo.volBottom - vh, bodyW, vh);
        g.globalAlpha = 1;
      }

      // volume caption
      g.font = '11px ' + FONT;
      g.fillStyle = COLORS.ink3;
      g.textAlign = 'left';
      g.fillText('成交量（万股）', geo.padL + 4, geo.volTop + 6);
      g.textAlign = 'right';
      g.fillText((maxVolume / 10000).toFixed(2), w - 4, geo.volTop + 6);

      // moving averages
      for (var m = 0; m < maSeries.length; m++) {
        var series = maSeries[m];
        g.beginPath();
        g.strokeStyle = series.color;
        g.lineWidth = 1.4;
        var started = false;
        for (var q = 0; q < series.values.length; q++) {
          if (series.values[q] === null) continue;
          var mx = geo.x(state.from + q);
          var my = y(series.values[q]);
          if (!started) { g.moveTo(mx, my); started = true; } else { g.lineTo(mx, my); }
        }
        g.stroke();
      }

      // cost line
      if (state.costMills) {
        var costY = y(state.costMills);
        strokeLine(0, costY, geo.right, costY, '#5B6CA8', 1, [4, 4]);
        var costText = '成本 ' + (state.costMills / 1000).toFixed(3);
        g.font = '11px ' + FONT;
        var cw = g.measureText(costText).width;
        g.fillStyle = '#EEF1FA';
        g.fillRect(geo.right - cw - 12, costY - 8, cw + 8, 16);
        g.fillStyle = '#44548C';
        g.textAlign = 'right';
        g.fillText(costText, geo.right - 8, costY);
      }

      // last revealed price
      var lastBar = bars[bars.length - 1];
      var lastY = y(lastBar.c);
      var lastColor = state.prevCloseMills
        ? (lastBar.c > state.prevCloseMills ? COLORS.up : lastBar.c < state.prevCloseMills ? COLORS.down : COLORS.flat)
        : (lastBar.c >= lastBar.o ? COLORS.up : COLORS.down);
      strokeLine(0, lastY, geo.right, lastY, lastColor, 1, [3, 3]);
      tag(g, geo.right + 2, lastY, geo.padR - 6, 18, lastColor, (lastBar.c / 1000).toFixed(2), '#FFFFFF');

      // fills
      if (state.markers) {
        for (var t = 0; t < state.markers.length; t++) {
          var mark = state.markers[t];
          if (mark.index < state.from || mark.index > state.to) continue;
          var mbar = rows[mark.index][1];
          var buy = mark.side === 'buy';
          var color2 = buy ? COLORS.up : COLORS.down;
          var anchorY = buy ? y(mbar[2]) + 16 : y(mbar[1]) - 16;
          var mxx = geo.x(mark.index);
          var markY = Math.min(Math.max(anchorY, geo.priceTop + 12), geo.priceBottom - 12);
          strokeLine(mxx, buy ? y(mbar[2]) : y(mbar[1]), mxx, markY, color2, 1.2, []);
          g.beginPath();
          g.fillStyle = color2;
          g.arc(mxx, markY, 9, 0, Math.PI * 2);
          g.fill();
          g.font = '600 11px ' + FONT;
          g.fillStyle = '#FFFFFF';
          g.textAlign = 'center';
          g.fillText(buy ? '买' : '卖', mxx, markY + 0.5);
          if (state.markerPrices) {
            var priceText = (mark.price / 1000).toFixed(3);
            g.font = '11px ' + FONT;
            var lw = g.measureText(priceText).width + 10;
            var left = Math.min(Math.max(mxx + 12, geo.padL + 2), geo.right - lw - 2);
            g.fillStyle = 'rgba(255,255,255,0.92)';
            g.fillRect(left, markY - 8, lw, 16);
            g.fillStyle = color2;
            g.textAlign = 'left';
            g.fillText(priceText, left + 5, markY);
          }
        }
      }

      // time axis
      g.font = '11px ' + FONT;
      var ticks = Math.max(3, Math.min(7, Math.floor(geo.plotW / 110)));
      var seen = {};
      for (var tick = 0; tick < ticks; tick++) {
        var idx = state.from + Math.round((state.to - state.from) * tick / (ticks - 1));
        var stamp = rows[idx][0];
        var day = stamp.slice(0, 10);
        var first = !seen[day];
        seen[day] = true;
        var labelText = first ? stamp.slice(5, 10).replace('-', '/') + ' ' + stamp.slice(11) : stamp.slice(11);
        g.fillStyle = COLORS.axis;
        g.textAlign = tick === 0 ? 'left' : tick === ticks - 1 ? 'right' : 'center';
        var tx = tick === 0 ? geo.padL + 2 : tick === ticks - 1 ? geo.right - 2 : geo.x(idx);
        g.fillText(labelText, tx, geo.bottom + 12);
      }

      // crosshair
      if (state.hover && state.hover.index != null && state.hover.index >= state.from && state.hover.index <= state.to) {
        var hx = geo.x(state.hover.index);
        strokeLine(hx, geo.priceTop, hx, geo.bottom, '#6B8292', 1, [3, 3]);
        if (state.hover.y != null && state.hover.y >= geo.priceTop && state.hover.y <= geo.priceBottom) {
          strokeLine(0, state.hover.y, geo.right, state.hover.y, '#6B8292', 1, [3, 3]);
          var hoverPrice = max - (state.hover.y - geo.priceTop) / (geo.priceBottom - geo.priceTop) * (max - min);
          tag(g, geo.right + 2, state.hover.y, geo.padR - 6, 18, COLORS.ink, (hoverPrice / 1000).toFixed(2), '#FFFFFF');
        }
        var timeText = rows[state.hover.index][0].slice(5);
        g.font = '11px ' + FONT;
        var timeW = g.measureText(timeText).width + 12;
        var timeX = Math.min(Math.max(hx - timeW / 2, 0), w - timeW);
        g.fillStyle = COLORS.ink;
        roundRect(g, timeX, geo.bottom + 2, timeW, 18, 4);
        g.fill();
        g.fillStyle = '#FFFFFF';
        g.textAlign = 'center';
        g.fillText(timeText, timeX + timeW / 2, geo.bottom + 11);
      }
    }

    function hit(point) {
      if (!last || !point) return null;
      var size = { w: canvas.clientWidth, h: canvas.clientHeight };
      var geo = geometry(last, size);
      if (point.x < geo.padL || point.x > geo.right) return null;
      var index = last.from + Math.floor((point.x - geo.padL) / geo.dx);
      if (index < last.from) index = last.from;
      if (index > last.to) index = last.to;
      return index;
    }

    function local(event) {
      var box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    }

    canvas.addEventListener('pointermove', function (event) {
      var point = local(event);
      options.onHover(hit(point), point);
    });
    canvas.addEventListener('pointerdown', function (event) {
      var point = local(event);
      options.onHover(hit(point), point);
    });
    canvas.addEventListener('pointerleave', function () {
      options.onHover(null, null);
    });

    return { draw: draw, hit: hit };
  }

  // Smallest round step that keeps the grid at six lines or fewer.
  function niceStep(span) {
    var pow = Math.pow(10, Math.floor(Math.log10(span / 6)));
    var options = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < options.length; i++) {
      var step = Math.round(options[i] * pow);
      if (step >= 1 && span / step <= 6) return step;
    }
    return Math.max(1, Math.round(span / 6));
  }

  function movingAverage(rows, index, period) {
    if (index < period - 1) return null;
    var sum = 0;
    for (var i = index - period + 1; i <= index; i++) sum += rows[i][1][3];
    return sum / period;
  }

  function strokeLine(x1, y1, x2, y2, color, width, dash) {
    var g = activeContext;
    g.beginPath();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.setLineDash(dash || []);
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
    g.setLineDash([]);
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function tag(g, x, centerY, w, h, background, text, color) {
    g.fillStyle = background;
    roundRect(g, x, centerY - h / 2, w, h, 4);
    g.fill();
    g.font = '600 11px ' + FONT;
    g.fillStyle = color;
    g.textAlign = 'center';
    g.fillText(text, x + w / 2, centerY + 0.5);
  }

  root.FinSeedChart = { create: create, movingAverage: movingAverage };
})(window);
