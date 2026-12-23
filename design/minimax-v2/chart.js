/* FinSeed v2 · chart.js
 * 两个画布渲染器：
 *   createKline —— 5 分钟 K 线 + 成交量 + 参考线 + 买卖标记 + 十字光标 + 横向拖动
 *   createLines —— 复盘里的盈亏对比曲线
 * 颜色全部从 CSS 变量读，切换主题后重绘即可。只画已经揭示的行情，源数据由 core 的守卫把关。
 */
(function (root) {
  'use strict';
  var Core = root.FinSeedCore;
  var FONT = '"PingFang SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif';

  function readVars() {
    var cs = getComputedStyle(document.documentElement);
    function v(name) { return cs.getPropertyValue(name).trim(); }
    return {
      up: v('--up'), down: v('--down'), ink: v('--ink'), ink2: v('--ink-2'), ink3: v('--ink-3'),
      grid: v('--rule-2'), axis: v('--rule'), paper: v('--paper-2'), indigo: v('--indigo'),
      amber: v('--amber'), band: v('--band')
    };
  }

  function fit(canvas) {
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    if (!w || !h) return null;
    var pw = Math.round(w * dpr);
    var ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }

  // 选一个步长，让落在 [lo, hi] 里的刻度数量最接近 target（宁可多几个，也不要只剩两档）
  function niceStep(lo, hi, target) {
    var span = hi - lo;
    if (!(span > 0)) return 1;
    var raw = span / Math.max(1, target);
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var rungs = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10, 15, 20];
    var best = null;
    for (var i = 0; i < rungs.length; i++) {
      var step = rungs[i] * mag;
      var count = Math.floor(hi / step) - Math.ceil(lo / step) + 1;
      if (count < 2) continue;
      var score = Math.abs(count - target);
      if (!best || score < best.score) best = { step: step, score: score };
    }
    return best ? best.step : mag * 10;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  // ------------------------------------------------------------------ K 线
  function createKline(canvas, tip) {
    var src = null;
    var count = 60;
    var from = 0;
    var follow = true;
    var markers = [];
    var lines = [];
    var hover = null;
    var cursor = null;
    var extra = null;
    var onPan = null;
    var drag = null;
    var PAD = { l: 10, r: 58, t: 12, b: 22 };

    function total() { return src ? src.length : 0; }
    function clampFrom(v) {
      var max = Math.max(0, total() - count);
      return Math.max(0, Math.min(max, Math.round(v)));
    }
    function end() { return Math.min(total() - 1, from + count - 1); }
    function geom(w, h) {
      var l = PAD.l;
      var r = w - PAD.r;
      var t = PAD.t;
      var b = h - PAD.b;
      var volH = Math.round((b - t) * 0.2);
      return { l: l, r: r, t: t, b: b, priceB: b - volH - 10, volT: b - volH, slot: (r - l) / count };
    }
    function priceRange() {
      var lo = Infinity;
      var hi = -Infinity;
      var e = end();
      for (var i = from; i <= e; i++) {
        var bar = src.bar(i);
        if (bar.low < lo) lo = bar.low;
        if (bar.high > hi) hi = bar.high;
      }
      if (!isFinite(lo)) { lo = 0; hi = 1; }
      var span = hi - lo || Math.abs(hi) * 0.01 || 1;
      lines.forEach(function (ln) {
        if (ln.price === null || ln.price === undefined) return;
        if (ln.price > hi && ln.price - hi <= span * 0.4) hi = ln.price;
        if (ln.price < lo && lo - ln.price <= span * 0.4) lo = ln.price;
      });
      var pad = (hi - lo) * 0.06 || 1;
      return { lo: lo - pad, hi: hi + pad };
    }

    function hideTip() {
      if (tip) tip.hidden = true;
    }

    function showTip(i) {
      if (!tip) return;
      var bar = src.bar(i);
      var html = '<div class="t">' + bar.time + '</div>' +
        row('开', Core.money(bar.open)) + row('高', Core.money(bar.high)) +
        row('低', Core.money(bar.low)) + row('收', Core.money(bar.close)) +
        row('量', Core.lots(bar.volume) + ' 手');
      if (src.change) {
        var chg = src.change(i);
        html += '<div class="r"><span>较' + (chg.refIsOpen ? '首日开盘' : '昨收') + '</span><b class="' +
          (chg.diff > 0 ? 'up' : chg.diff < 0 ? 'down' : 'flat') + '">' + Core.pct(chg.pct) + '</b></div>';
      }
      if (extra) {
        var more = extra(bar);
        if (more) html += '<div class="x">' + more + '</div>';
      }
      tip.innerHTML = html;
      tip.hidden = false;
      var w = canvas.clientWidth;
      var g = geom(w, canvas.clientHeight);
      var px = g.l + (i - from + 0.5) * g.slot;
      var tw = tip.offsetWidth;
      var left = px + 14;
      if (left + tw > w - 8) left = px - 14 - tw;
      if (left < 8) left = 8;
      tip.style.left = Math.round(left) + 'px';
      tip.style.top = '12px';
    }
    function row(k, v) {
      return '<div class="r"><span>' + k + '</span><b>' + v + '</b></div>';
    }

    function draw() {
      var f = fit(canvas);
      if (!f || !src || !total()) return;
      var ctx = f.ctx;
      var w = f.w;
      var h = f.h;
      var col = readVars();
      var g = geom(w, h);
      var rng = priceRange();
      var e = end();
      var vmax = 1;
      var i;
      for (i = from; i <= e; i++) vmax = Math.max(vmax, src.bar(i).volume);

      function yP(p) { return g.priceB - (p - rng.lo) / (rng.hi - rng.lo) * (g.priceB - g.t); }
      function yV(vol) { return g.b - vol / vmax * (g.b - g.volT); }
      function x(k) { return g.l + (k - from + 0.5) * g.slot; }

      // 价格刻度与横向网格
      ctx.font = '11px ' + FONT;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      var step = niceStep(rng.lo, rng.hi, 4);
      for (var k = Math.ceil(rng.lo / step); k * step <= rng.hi; k++) {
        var p = k * step;
        var yy = Math.round(yP(p)) + 0.5;
        if (yy < g.t - 1 || yy > g.priceB + 1) continue;
        ctx.strokeStyle = col.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(g.l, yy);
        ctx.lineTo(g.r, yy);
        ctx.stroke();
        ctx.fillStyle = col.ink3;
        ctx.fillText(Core.money(p), w - 6, yy);
      }

      // 成交量与价格区之间的分隔线
      ctx.strokeStyle = col.axis;
      ctx.beginPath();
      ctx.moveTo(g.l, Math.round(g.priceB + 5) + 0.5);
      ctx.lineTo(g.r, Math.round(g.priceB + 5) + 0.5);
      ctx.stroke();

      // 交易日分隔与日期
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      var lastLabel = -Infinity;
      for (i = from; i <= e; i++) {
        var t = src.bar(i).time;
        var prev = i > 0 ? src.bar(i - 1).time : null;
        if (prev === null || t.slice(0, 10) !== prev.slice(0, 10)) {
          var bx = Math.round(x(i) - g.slot / 2) + 0.5;
          ctx.strokeStyle = col.axis;
          ctx.beginPath();
          ctx.moveTo(bx, g.t);
          ctx.lineTo(bx, g.b);
          ctx.stroke();
          if (bx - lastLabel > 58 && bx + 44 < g.r) {
            ctx.fillStyle = col.ink3;
            ctx.fillText(t.slice(5, 10), bx + 4, h - 6);
            lastLabel = bx;
          }
        }
      }
      if (e === total() - 1) {
        ctx.textAlign = 'right';
        ctx.fillStyle = col.ink3;
        ctx.fillText(src.bar(e).time.slice(11), w - 6, h - 6);
      }

      var cw = Math.max(1, Math.min(16, Math.floor(g.slot * 0.7)));

      // 成交量
      for (i = from; i <= e; i++) {
        var vb = src.bar(i);
        var vup = vb.close >= vb.open;
        ctx.fillStyle = vup ? col.up : col.down;
        ctx.globalAlpha = 0.42;
        var vy = yV(vb.volume);
        ctx.fillRect(Math.round(x(i) - cw / 2), vy, cw, g.b - vy);
        ctx.globalAlpha = 1;
      }

      // 蜡烛：阳线空心、阴线实心
      for (i = from; i <= e; i++) {
        var c = src.bar(i);
        var up = c.close >= c.open;
        var color = up ? col.up : col.down;
        var cx = Math.round(x(i)) + 0.5;
        var yO = yP(c.open);
        var yC = yP(c.close);
        var yH = yP(c.high);
        var yL = yP(c.low);
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, yH);
        ctx.lineTo(cx, yL);
        ctx.stroke();
        var top = Math.min(yO, yC);
        var hgt = Math.max(1, Math.abs(yC - yO));
        var left = Math.round(x(i) - cw / 2);
        if (up && cw > 2) {
          ctx.fillStyle = col.paper;
          ctx.fillRect(left, top, cw, hgt);
          ctx.strokeRect(left + 0.5, top + 0.5, cw - 1, Math.max(1, hgt - 1));
        } else {
          ctx.fillRect(left, top, cw, hgt);
        }
      }

      // 参考线
      var usedY = [];
      lines.forEach(function (ln) {
        if (ln.price === null || ln.price === undefined) return;
        if (ln.price < rng.lo || ln.price > rng.hi) return;
        var ly = Math.round(yP(ln.price)) + 0.5;
        var tone = ln.tone === 'amber' ? col.amber : (ln.tone === 'indigo' ? col.indigo : col.ink3);
        ctx.strokeStyle = tone;
        ctx.lineWidth = 1;
        ctx.setLineDash(ln.dash || [4, 3]);
        ctx.beginPath();
        ctx.moveTo(g.l, ly);
        ctx.lineTo(g.r, ly);
        ctx.stroke();
        ctx.setLineDash([]);
        if (!ln.label) return;
        ctx.font = '11px ' + FONT;
        var tw = ctx.measureText(ln.label).width + 12;
        var labelY = ly;
        usedY.forEach(function (u) { if (Math.abs(u - labelY) < 16) labelY = u + 17; });
        usedY.push(labelY);
        ctx.fillStyle = col.paper;
        roundRect(ctx, g.l + 4, labelY - 8, tw, 16, 4);
        ctx.fill();
        ctx.strokeStyle = tone;
        ctx.stroke();
        ctx.fillStyle = tone;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(ln.label, g.l + 10, labelY);
      });

      // 买卖标记
      markers.forEach(function (m) {
        if (m.i < from || m.i > e) return;
        var bar = src.bar(m.i);
        var isBuy = m.side === 'buy';
        var mx = x(m.i);
        var my = isBuy ? Math.min(g.priceB - 8, yP(bar.low) + 12) : Math.max(g.t + 8, yP(bar.high) - 12);
        var tone2 = isBuy ? col.up : col.down;
        ctx.fillStyle = tone2;
        ctx.beginPath();
        if (isBuy) {
          ctx.moveTo(mx, my - 6);
          ctx.lineTo(mx - 6, my + 4);
          ctx.lineTo(mx + 6, my + 4);
        } else {
          ctx.moveTo(mx, my + 6);
          ctx.lineTo(mx - 6, my - 4);
          ctx.lineTo(mx + 6, my - 4);
        }
        ctx.closePath();
        ctx.fill();
        if (!m.label) return;
        ctx.font = '600 11px ' + FONT;
        var tw2 = ctx.measureText(m.label).width + 12;
        var lx = mx + 10;
        if (lx + tw2 > g.r - 2) lx = mx - 10 - tw2;
        var ly2 = my - 8;
        ctx.fillStyle = col.paper;
        roundRect(ctx, lx, ly2, tw2, 16, 4);
        ctx.fill();
        ctx.strokeStyle = tone2;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = tone2;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.label, lx + 6, ly2 + 8);
      });

      // 复盘游标
      if (cursor !== null && cursor >= from && cursor <= e) {
        var cxp = x(cursor);
        ctx.fillStyle = col.band;
        ctx.fillRect(cxp - g.slot / 2, g.t, g.slot, g.b - g.t);
        ctx.strokeStyle = col.indigo;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(cxp) + 0.5, g.t);
        ctx.lineTo(Math.round(cxp) + 0.5, g.b);
        ctx.stroke();
        var cb = src.bar(cursor);
        ctx.fillStyle = col.indigo;
        ctx.beginPath();
        ctx.arc(cxp, yP(cb.close), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 十字光标
      if (hover !== null && hover >= from && hover <= e && !drag) {
        var hx = Math.round(x(hover)) + 0.5;
        var hb = src.bar(hover);
        var hy = Math.round(yP(hb.close)) + 0.5;
        ctx.strokeStyle = col.ink3;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hx, g.t);
        ctx.lineTo(hx, g.b);
        ctx.moveTo(g.l, hy);
        ctx.lineTo(g.r, hy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = col.ink;
        roundRect(ctx, w - PAD.r + 3, hy - 9, PAD.r - 7, 18, 4);
        ctx.fill();
        ctx.fillStyle = col.paper;
        ctx.font = '11px ' + FONT;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(Core.money(hb.close), w - 8, hy);
      }
    }

    function indexAt(clientX) {
      var g = geom(canvas.clientWidth, canvas.clientHeight);
      var idx = Math.floor((clientX - canvas.getBoundingClientRect().left - g.l) / g.slot) + from;
      if (idx < from) idx = from;
      if (idx > end()) idx = end();
      return idx;
    }

    canvas.addEventListener('pointerdown', function (e) {
      if (!src) return;
      drag = { x: e.clientX, from: from, moved: false };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件没有可捕获的指针 */ }
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!src || !total()) return;
      if (drag) {
        var dx = e.clientX - drag.x;
        if (Math.abs(dx) > 3) drag.moved = true;
        if (drag.moved) {
          var g = geom(canvas.clientWidth, canvas.clientHeight);
          var nf = clampFrom(drag.from - Math.round(dx / g.slot));
          if (nf !== from) {
            from = nf;
            follow = from >= Math.max(0, total() - count);
            hover = null;
            hideTip();
            draw();
            if (onPan) onPan(follow);
          }
          return;
        }
      }
      var idx = indexAt(e.clientX);
      if (idx !== hover) {
        hover = idx;
        draw();
      }
      showTip(hover);
    });
    function endDrag() { drag = null; }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', function () {
      if (drag) return;
      hover = null;
      hideTip();
      draw();
    });
    canvas.addEventListener('wheel', function (e) {
      if (!src || !total()) return;
      var dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
      if (!dx) return;
      e.preventDefault();
      var nf = clampFrom(from + Math.sign(dx) * Math.max(1, Math.round(Math.abs(dx) / 40)));
      if (nf !== from) {
        from = nf;
        follow = from >= Math.max(0, total() - count);
        hover = null;
        hideTip();
        draw();
        if (onPan) onPan(follow);
      }
    }, { passive: false });

    return {
      setSource: function (s, opts) {
        src = s;
        if (opts && opts.count) count = opts.count;
        from = follow ? clampFrom(total() - count) : clampFrom(from);
        if (hover !== null && hover > end()) hover = null;
        draw();
      },
      setCount: function (c) {
        count = c;
        from = follow ? clampFrom(total() - count) : clampFrom(from);
        draw();
      },
      setMarkers: function (m) { markers = m || []; draw(); },
      setLines: function (l) { lines = l || []; draw(); },
      setCursor: function (i) { cursor = i; draw(); },
      setExtra: function (fn) { extra = fn; },
      onPan: function (fn) { onPan = fn; },
      isFollowing: function () { return follow; },
      toLatest: function () {
        follow = true;
        from = clampFrom(total() - count);
        draw();
        if (onPan) onPan(true);
      },
      focusOn: function (i) {
        from = clampFrom(i - Math.floor(count / 2));
        follow = false;
        draw();
        if (onPan) onPan(false);
      },
      redraw: draw,
      hideTip: hideTip
    };
  }

  // ------------------------------------------------------------------ 曲线
  function createLines(canvas) {
    var model = null;
    var hover = null;
    var onHover = null;

    function draw() {
      var f = fit(canvas);
      if (!f || !model) return;
      var ctx = f.ctx;
      var w = f.w;
      var h = f.h;
      var col = readVars();
      var pad = { l: 10, r: 64, t: 14, b: 22 };
      var l = pad.l;
      var r = w - pad.r;
      var t = pad.t;
      var b = h - pad.b;
      var n = 0;
      var lo = 0;
      var hi = 0;
      model.series.forEach(function (s) {
        n = Math.max(n, s.points.length);
        s.points.forEach(function (v) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        });
      });
      (model.hlines || []).forEach(function (hl) {
        if (hl.y < lo) lo = hl.y;
        if (hl.y > hi) hi = hl.y;
      });
      if (hi === lo) hi = lo + 1;
      var span = hi - lo;
      lo -= span * 0.1;
      hi += span * 0.1;

      function x(i) { return n > 1 ? l + (r - l) * i / (n - 1) : (l + r) / 2; }
      function y(v) { return b - (v - lo) / (hi - lo) * (b - t); }

      ctx.font = '11px ' + FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      var step = niceStep(lo, hi, 4);
      for (var k = Math.ceil(lo / step); k * step <= hi; k++) {
        var v = k * step;
        var yy = Math.round(y(v)) + 0.5;
        ctx.strokeStyle = v === 0 ? col.ink3 : col.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(l, yy);
        ctx.lineTo(r, yy);
        ctx.stroke();
        ctx.fillStyle = col.ink3;
        ctx.fillText(Core.signedMoney(v, 0), w - 6, yy);
      }

      (model.hlines || []).forEach(function (hl) {
        var hy = Math.round(y(hl.y)) + 0.5;
        ctx.strokeStyle = col.ink3;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(l, hy);
        ctx.lineTo(r, hy);
        ctx.stroke();
        ctx.setLineDash([]);
        if (hl.label) {
          ctx.fillStyle = col.ink3;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(hl.label, l + 4, hy - 9);
        }
      });

      model.series.forEach(function (s) {
        if (!s.points.length) return;
        ctx.strokeStyle = s.color === 'amber' ? col.amber : col.indigo;
        ctx.lineWidth = s.width || 2;
        ctx.setLineDash(s.dash || []);
        ctx.beginPath();
        s.points.forEach(function (v, i) {
          if (i === 0) ctx.moveTo(x(i), y(v));
          else ctx.lineTo(x(i), y(v));
        });
        ctx.stroke();
        ctx.setLineDash([]);
      });

      if (model.labels && model.labels.length) {
        ctx.fillStyle = col.ink3;
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.fillText(model.labels[0], l, h - 6);
        if (model.labels.length > 1) {
          ctx.textAlign = 'right';
          ctx.fillText(model.labels[model.labels.length - 1], r, h - 6);
        }
      }

      if (hover !== null && hover >= 0 && hover < n) {
        var hx = Math.round(x(hover)) + 0.5;
        ctx.strokeStyle = col.ink3;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hx, t);
        ctx.lineTo(hx, b);
        ctx.stroke();
        ctx.setLineDash([]);
        model.series.forEach(function (s) {
          var v = s.points[hover];
          if (v === undefined) return;
          ctx.fillStyle = s.color === 'amber' ? col.amber : col.indigo;
          ctx.beginPath();
          ctx.arc(hx, y(v), 3, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    canvas.addEventListener('pointermove', function (e) {
      if (!model) return;
      var rect = canvas.getBoundingClientRect();
      var n = 0;
      model.series.forEach(function (s) { n = Math.max(n, s.points.length); });
      if (n < 2) return;
      var pad = { l: 10, r: 64 };
      var ratio = (e.clientX - rect.left - pad.l) / Math.max(1, rect.width - pad.l - pad.r);
      var idx = Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1))));
      if (idx !== hover) {
        hover = idx;
        draw();
        if (onHover) onHover(idx);
      }
    });
    canvas.addEventListener('pointerleave', function () {
      if (hover !== null) {
        hover = null;
        draw();
        if (onHover) onHover(null);
      }
    });

    return {
      setModel: function (m) { model = m; hover = null; draw(); },
      onHover: function (fn) { onHover = fn; },
      redraw: draw
    };
  }

  root.FinSeedChart = { createKline: createKline, createLines: createLines };
})(typeof globalThis !== 'undefined' ? globalThis : this);
