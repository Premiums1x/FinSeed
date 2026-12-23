/* FinSeed v2 · core.js
 * 纯逻辑层：会话状态、投资计划、下单预览、复盘统计与「换个数量」试算。
 * 浏览器中挂在 window.FinSeedCore；Node 中可直接 require（verify.cjs 做离线核对）。
 * 金额一律是「千分之一元」整数，与 replay/engine.js 一致；对外显示时格式化成元。
 * 行情只来自 data.js（真实历史 5 分钟线），本文件不产生任何价格。
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FinSeedCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var PRINCIPAL = 100000000; // 100,000 元
  var MINUS = '−';
  var START_SLOT = 17; // 每个交易日的第 18 根 = 11:00

  var REASONS = [
    { id: 'dip', label: '回调到心理价位' },
    { id: 'trend', label: '趋势在往上' },
    { id: 'value', label: '看好长期价值' },
    { id: 'news', label: '有消息面刺激' },
    { id: 'try', label: '想先试试手' },
    { id: 'vague', label: '说不清，只是想买' }
  ];
  var HORIZONS = [
    { id: 'day', label: '今天收盘前' },
    { id: 'short', label: '两三天' },
    { id: 'long', label: '一周以上' },
    { id: 'unknown', label: '还没想好' }
  ];
  var TARGETS = [
    { id: 'none', label: '不设目标', value: null },
    { id: 't3', label: '+3%', value: 3 },
    { id: 't5', label: '+5%', value: 5 },
    { id: 't10', label: '+10%', value: 10 },
    { id: 't20', label: '+20%', value: 20 }
  ];
  var STAGES = [
    { id: 'observe', label: '观察' },
    { id: 'plan', label: '计划' },
    { id: 'build', label: '建仓' },
    { id: 'hold', label: '持有' },
    { id: 'closed', label: '清仓' },
    { id: 'review', label: '复盘' }
  ];

  function labelOf(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label;
    return id;
  }
  function has(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return true;
    return false;
  }

  // ---------------------------------------------------------------- 格式化
  function group(s) {
    var out = '';
    var n = s.length;
    while (n > 3) {
      out = ',' + s.slice(n - 3) + out;
      n -= 3;
    }
    return s.slice(0, n) + out;
  }
  function money(mills, digits) {
    var d = typeof digits === 'number' ? digits : 2;
    var v = Math.abs(Math.round(mills));
    var div = Math.pow(10, 3 - d);
    var scaled = Math.round(v / div);
    var unit = Math.pow(10, d);
    var ip = Math.floor(scaled / unit);
    var fp = scaled - ip * unit;
    var s = group(String(ip));
    if (d > 0) {
      var f = String(fp);
      while (f.length < d) f = '0' + f;
      s += '.' + f;
    }
    return (mills < 0 ? MINUS : '') + s;
  }
  function yuan(value, digits) {
    return money(value * 1000, digits); // 输入是「元」，内部统一按千分之一元格式化
  }
  function signedMoney(mills, digits) {
    return (mills > 0 ? '+' : '') + money(mills, digits);
  }
  function pct(ratio, digits) {
    var d = typeof digits === 'number' ? digits : 2;
    var v = ratio * 100;
    var s = Math.abs(v).toFixed(d);
    var sign = '';
    if (Number(s) !== 0) sign = v > 0 ? '+' : MINUS;
    return sign + s + '%';
  }
  function lots(shares) {
    return group(String(Math.round(shares / 100)));
  }
  function clock(stamp) { return stamp.slice(11, 16); }
  function shortDate(stamp) { return stamp.slice(5, 10); }
  function stampLabel(stamp) { return stamp.slice(5); }

  // ---------------------------------------------------------------- 数据索引
  var cache = null;
  function prepare(data) {
    if (cache && cache.data === data) return cache;
    var bars = data.bars;
    var days = data.days;
    var dayOf = new Array(bars.length);
    for (var d = 0; d < days.length; d++) {
      for (var k = 0; k < days[d].count; k++) dayOf[days[d].first + k] = d;
    }
    cache = { data: data, dayOf: dayOf };
    return cache;
  }

  function startIndex(data, dayIndex, slot) {
    var days = data.days;
    if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days.length) throw Error('交易日不可用');
    var day = days[dayIndex];
    var s = typeof slot === 'number' ? slot : START_SLOT;
    var idx = day.first + Math.max(0, Math.min(s, day.count - 2));
    return Math.min(idx, data.bars.length - 2);
  }

  function dayOptions(data) {
    return data.days.map(function (day, k) {
      var idx = startIndex(data, k, START_SLOT);
      return { index: k, date: day.date, start: idx, remaining: data.bars.length - 1 - idx };
    });
  }

  // ---------------------------------------------------------------- 会话
  function createSession(data, startIdx) {
    var bars = data.bars;
    var days = data.days;
    var dayOf = prepare(data).dayOf;
    var rows = new Array(bars.length);
    for (var n = 0; n < bars.length; n++) {
      var src = bars[n];
      var bar = [src[1], src[2], src[3], src[4], src[5]];
      rows[n] = [src[0], bar, bar]; // 引擎需要两个标的槽位；第二槽位是同一根真实 K 线，从不显示、从不撮合
    }
    var replay = root.createReplay(rows, startIdx, PRINCIPAL);
    var acc = replay.account;
    var plan = null;
    var planDraft = false;
    var reviewSeen = false;

    function guard(i) {
      if (!Number.isInteger(i) || i < 0 || i > acc.i) throw Error('该时点的行情尚未揭示');
      return i;
    }
    function barAt(i) {
      guard(i);
      var b = bars[i];
      return { i: i, time: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5] };
    }
    function refClose(i) {
      var d = dayOf[i];
      if (d === 0) return bars[0][1];
      var prev = days[d - 1];
      return bars[prev.first + prev.count - 1][4];
    }
    function change(i) {
      guard(i);
      var c = bars[i][4];
      var r = refClose(i);
      return { ref: r, refIsOpen: dayOf[i] === 0, diff: c - r, pct: (c - r) / r };
    }
    function dayStats(i) {
      guard(i);
      var d = dayOf[i];
      var s = days[d].first;
      var hi = -Infinity;
      var lo = Infinity;
      var vol = 0;
      for (var k = s; k <= i; k++) {
        if (bars[k][2] > hi) hi = bars[k][2];
        if (bars[k][3] < lo) lo = bars[k][3];
        vol += bars[k][5];
      }
      return {
        date: days[d].date, dayIndex: d, open: bars[s][1], high: hi, low: lo, volume: vol,
        ref: refClose(i), refIsOpen: d === 0, bars: i - s + 1
      };
    }
    function position() {
      var p = acc.pos[0];
      var close = bars[acc.i][4];
      var value = p.qty * close;
      var open = value - p.cost;
      var t = replay.totals();
      return {
        qty: p.qty, cost: p.cost, avg: p.qty ? Math.round(p.cost / p.qty) : 0,
        value: value, open: open, openPct: p.cost ? open / p.cost : 0,
        weight: t.total ? value / t.total : 0, close: close
      };
    }
    function totals() {
      var t = replay.totals();
      return {
        principal: PRINCIPAL, cash: acc.cash, value: t.value, total: t.total,
        open: t.open, realized: acc.realized, pnl: t.pnl, pnlPct: t.pnl / PRINCIPAL
      };
    }
    function maxBuy() {
      return Math.floor(acc.cash / bars[acc.i][4]);
    }
    function plannedAmount() {
      return plan ? Math.floor(PRINCIPAL * plan.pct / 100) : 0;
    }
    function plannedQtyNow() {
      return plan ? Math.floor(plannedAmount() / bars[acc.i][4]) : 0;
    }

    function stageDetail() {
      if (reviewSeen) return 'review';
      if (planDraft) return 'plan';
      var tr = acc.trades;
      if (acc.pos[0].qty > 0) return 'hold';
      if (tr.length && tr[tr.length - 1].side === 'sell') return 'closed';
      if (plan) return 'build';
      return 'observe';
    }

    function savePlan(input) {
      if (plan && plan.frozen) return { ok: false, message: '已经下单，计划不能再改' };
      if (acc.trades.length) return { ok: false, message: '这一局已经交易过，不能再改计划' };
      var pctIn = Number(input && input.pct);
      if (!Number.isInteger(pctIn) || pctIn < 5 || pctIn > 100) return { ok: false, message: '投入比例请选 5% 到 100%' };
      var reasons = Array.isArray(input.reasons) ? input.reasons.filter(function (id, k, arr) {
        return has(REASONS, id) && arr.indexOf(id) === k;
      }) : [];
      if (!reasons.length) return { ok: false, message: '至少选一个买入理由' };
      if (reasons.length > 3) return { ok: false, message: '理由最多选三个，说清最主要的就好' };
      if (!has(HORIZONS, input.horizon)) return { ok: false, message: '选一个打算持有的时间' };
      var budget = Number(input.budget);
      if (!Number.isInteger(budget) || budget < 0 || budget > 10000) return { ok: false, message: '风险预算请填 0 到 10,000 元' };
      var target = input.target === null || input.target === undefined ? null : Number(input.target);
      if (target !== null && (!Number.isFinite(target) || target <= 0 || target > 100)) return { ok: false, message: '目标涨幅请填 1% 到 100%' };
      var note = String(input.note || '').trim();
      if (note.length > 80) return { ok: false, message: '补充说明请控制在 80 字以内' };
      plan = {
        pct: pctIn, reasons: reasons, note: note, horizon: input.horizon,
        budget: budget, target: target, savedIndex: acc.i, savedTime: bars[acc.i][0], frozen: false
      };
      planDraft = false;
      return { ok: true, plan: plan };
    }

    function planView() {
      if (!plan) return null;
      return {
        pct: plan.pct, amount: plannedAmount(), reasonIds: plan.reasons.slice(),
        reasons: plan.reasons.map(function (id) { return labelOf(REASONS, id); }),
        note: plan.note, horizon: plan.horizon, horizonLabel: labelOf(HORIZONS, plan.horizon),
        budget: plan.budget, target: plan.target,
        targetLabel: plan.target ? '+' + plan.target + '%' : '不设目标',
        savedTime: plan.savedTime, frozen: plan.frozen
      };
    }

    function previewBuy(qty) {
      var q = Number(qty);
      if (!Number.isSafeInteger(q) || q < 1) return { ok: false, message: '请输入 1 以上的整数股数' };
      if (acc.i >= bars.length - 1) return { ok: false, message: '行情已到最后一根，不能再下单' };
      var close = bars[acc.i][4];
      var cap = maxBuy();
      if (q > cap) return { ok: false, message: '当前可用资金最多买 ' + cap + ' 股' };
      var est = q * close;
      var total = replay.totals().total;
      return {
        ok: true, qty: q, est: est, cashAfter: acc.cash - est, weight: est / total,
        plannedQty: plannedQtyNow(), cap: cap
      };
    }
    function buy(qty) {
      if (!plan) return { ok: false, message: '先写下投资计划，再下单' };
      if (acc.trades.length) return { ok: false, message: '这一局只做一次买入' };
      var pv = previewBuy(qty);
      if (!pv.ok) return pv;
      try {
        var t = replay.order(0, 'buy', pv.qty);
        plan.frozen = true;
        return { ok: true, trade: t };
      } catch (e) {
        return { ok: false, gap: true, message: e.message, index: acc.i };
      }
    }

    function previewSell() {
      var q = acc.pos[0].qty;
      if (!q) return { ok: false, message: '当前没有持仓' };
      if (acc.i >= bars.length - 1) return { ok: false, message: '行情已到最后一根，不能再下单' };
      var close = bars[acc.i][4];
      return {
        ok: true, qty: q, est: q * close, estProfit: q * close - acc.pos[0].cost,
        cashAfter: acc.cash + q * close
      };
    }
    function sell() {
      var pv = previewSell();
      if (!pv.ok) return pv;
      try {
        var t = replay.order(0, 'sell', pv.qty);
        return { ok: true, trade: t };
      } catch (e) {
        return { ok: false, message: e.message };
      }
    }

    function advance(count) {
      var before = acc.i;
      var n = typeof count === 'number' ? Math.floor(count) : 1;
      if (n > 0) replay.advance(n);
      return acc.i - before;
    }
    function nextDay() {
      var d = dayOf[acc.i];
      var before = acc.i;
      if (d + 1 < days.length) replay.advance(days[d + 1].first - acc.i);
      else replay.advance(bars.length - 1 - acc.i);
      return acc.i - before;
    }

    // ------------------------------------------------------------ 复盘
    function holdLabel(fromStamp, toStamp) {
      if (fromStamp.slice(0, 10) === toStamp.slice(0, 10)) {
        var a = Number(fromStamp.slice(11, 13)) * 60 + Number(fromStamp.slice(14, 16));
        var b = Number(toStamp.slice(11, 13)) * 60 + Number(toStamp.slice(14, 16));
        return clock(fromStamp) + ' → ' + clock(toStamp) + '（' + (b - a) + ' 分钟）';
      }
      return stampLabel(fromStamp) + ' → ' + stampLabel(toStamp);
    }

    function review() {
      var tr = acc.trades;
      var buyT = tr[0];
      var sellT = tr[tr.length - 1];
      if (!buyT || buyT.side !== 'buy' || !sellT || sellT.side !== 'sell' || acc.pos[0].qty !== 0) return null;
      var qty = buyT.qty;
      var bp = buyT.price;
      var sp = sellT.price;
      var from = buyT.i;
      var to = sellT.i;
      var series = [];
      var deltas = [];
      var deepest = null;
      var peak = null;
      for (var i = from; i <= to; i++) {
        var last = i === to;
        var delta = last ? sp - bp : bars[i][4] - bp;
        var pnl = qty * delta;
        deltas.push(delta);
        series.push({ i: i, time: bars[i][0], close: bars[i][4], delta: delta, pnl: pnl, final: last });
        if (!last) {
          if (!deepest || pnl < deepest.pnl) deepest = { i: i, time: bars[i][0], close: bars[i][4], pnl: pnl, delta: delta };
          if (!peak || pnl > peak.pnl) peak = { i: i, time: bars[i][0], close: bars[i][4], pnl: pnl, delta: delta };
        }
      }
      if (!deepest) deepest = { i: from, time: bars[from][0], close: bars[from][4], pnl: qty * (bars[from][4] - bp), delta: bars[from][4] - bp };
      if (!peak) peak = deepest;

      var after = { bars: 0, high: null, low: null, last: null, highPct: null, lowPct: null, lastPct: null };
      for (var j = to + 1; j <= acc.i; j++) {
        if (after.bars === 0) {
          after.high = bars[j][2];
          after.low = bars[j][3];
        } else {
          if (bars[j][2] > after.high) after.high = bars[j][2];
          if (bars[j][3] < after.low) after.low = bars[j][3];
        }
        after.bars++;
        after.last = bars[j][4];
      }
      if (after.bars) {
        after.highPct = (after.high - sp) / sp;
        after.lowPct = (after.low - sp) / sp;
        after.lastPct = (after.last - sp) / sp;
      }

      var realized = sellT.profit;
      var pc = null;
      if (plan) {
        var plannedAmt = Math.floor(PRINCIPAL * plan.pct / 100);
        var totalAtBuyClose = buyT.cash + qty * bars[buyT.i][4];
        pc = {
          plannedAmount: plannedAmt, plannedQty: Math.floor(plannedAmt / bp),
          actualAmount: buyT.amount, actualQty: qty,
          plannedPct: plan.pct / 100, actualPct: buyT.amount / PRINCIPAL,
          weightAtBuyClose: buyT.amount / totalAtBuyClose,
          qtyRatio: Math.floor(plannedAmt / bp) ? qty / Math.floor(plannedAmt / bp) : null
        };
      }

      var rv = {
        buy: buyT, sell: sellT, from: from, to: to, qty: qty, buyPrice: bp, sellPrice: sp,
        invested: buyT.amount, proceeds: sellT.amount, realized: realized,
        retPrincipal: realized / PRINCIPAL, retInvested: (sp - bp) / bp,
        holdBars: to - from, daysSpan: dayOf[to] - dayOf[from] + 1,
        holdLabel: holdLabel(bars[from][0], bars[to][0]),
        deepest: deepest, peak: peak, after: after,
        plan: planView(), planCompare: pc,
        series: series, deltas: deltas,
        maxTrialQty: Math.floor((buyT.cash + buyT.amount) / bp),
        observations: []
      };
      rv.observations = observations(rv);
      return rv;
    }

    function observations(rv) {
      var out = [];
      var pc = rv.planCompare;
      var pv = rv.plan;
      var deepestLoss = rv.deepest.pnl < 0 ? -rv.deepest.pnl : 0;
      var peakGain = rv.peak.pnl > 0 ? rv.peak.pnl : 0;

      if (pc) {
        var dq = rv.qty - pc.plannedQty;
        if (dq === 0) {
          out.push({
            id: 'qty', tone: 'good', title: '下单数量和计划一致',
            text: '计划用 ' + pv.pct + '% 本金，按买入价折算约 ' + pc.plannedQty + ' 股，你实际下单 ' + rv.qty + ' 股。',
            chip: '计划 ' + pc.plannedQty + ' 股 = 实际'
          });
        } else {
          out.push({
            id: 'qty', tone: 'note', title: dq > 0 ? '买的比计划多' : '买的比计划少',
            text: '计划 ' + pc.plannedQty + ' 股（' + pv.pct + '% 本金），实际 ' + rv.qty + ' 股，' +
              (dq > 0 ? '多 ' : '少 ') + Math.abs(dq) + ' 股' +
              (pc.qtyRatio ? '，是计划的 ' + pc.qtyRatio.toFixed(2) + ' 倍。' : '。'),
            chip: '计划 ' + pc.plannedQty + ' 股 → 实际 ' + rv.qty + ' 股'
          });
        }
      }
      var budgetMills = pv && pv.budget > 0 ? pv.budget * 1000 : 0;
      if (pv && pv.budget > 0) {
        if (deepestLoss === 0) {
          out.push({
            id: 'budget', tone: 'good', title: '风险预算没有被动用',
            text: '持有期间按收盘价没有出现浮亏，你设的 ' + yuan(pv.budget, 0) + ' 元风险预算一分没用。',
            chip: '预算 ' + yuan(pv.budget, 0) + ' 元'
          });
        } else if (deepestLoss > budgetMills) {
          out.push({
            id: 'budget', tone: 'warn', title: '浮亏超过了你自己设的预算',
            text: '最深收盘浮亏 ' + money(deepestLoss) + ' 元，超过风险预算 ' + yuan(pv.budget, 0) + ' 元，超出 ' + money(deepestLoss - budgetMills) + ' 元。',
            chip: '最深 ' + money(deepestLoss) + ' / 预算 ' + yuan(pv.budget, 0)
          });
        } else {
          out.push({
            id: 'budget', tone: 'good', title: '浮亏在风险预算之内',
            text: '最深收盘浮亏 ' + money(deepestLoss) + ' 元，用掉了风险预算的 ' + (deepestLoss / budgetMills * 100).toFixed(1) + '%。',
            chip: '最深 ' + money(deepestLoss) + ' / 预算 ' + yuan(pv.budget, 0)
          });
        }
      }
      if (pv && pv.target) {
        var peakPct = (rv.peak.close - rv.buyPrice) / rv.buyPrice;
        if (peakPct >= pv.target / 100) {
          out.push({
            id: 'target', tone: 'good', title: '价格到过你的目标',
            text: '持有期间收盘价最高到 ' + money(rv.peak.close) + '（较买入价 ' + pct(peakPct) + '），达到了你设的 +' + pv.target + '% 目标；你在 ' + money(rv.sellPrice) + ' 清仓。',
            chip: '最高 ' + pct(peakPct) + ' / 目标 +' + pv.target + '%'
          });
        } else {
          out.push({
            id: 'target', tone: 'note', title: '价格没有到你的目标',
            text: '持有期间收盘价最高 ' + money(rv.peak.close) + '（较买入价 ' + pct(peakPct) + '），离 +' + pv.target + '% 的目标还差 ' + (pv.target - peakPct * 100).toFixed(2) + ' 个百分点。',
            chip: '最高 ' + pct(peakPct) + ' / 目标 +' + pv.target + '%'
          });
        }
      }
      if (pv) {
        if (pv.horizon === 'day' && rv.daysSpan > 1) {
          out.push({
            id: 'horizon', tone: 'warn', title: '持有时间比计划长',
            text: '你计划「' + pv.horizonLabel + '」，实际持有跨了 ' + rv.daysSpan + ' 个交易日。',
            chip: '计划当天 → 实际 ' + rv.daysSpan + ' 天'
          });
        } else if (pv.horizon === 'short' && rv.daysSpan > 3) {
          out.push({
            id: 'horizon', tone: 'warn', title: '持有时间比计划长',
            text: '你计划「' + pv.horizonLabel + '」，实际持有跨了 ' + rv.daysSpan + ' 个交易日。',
            chip: '计划两三天 → 实际 ' + rv.daysSpan + ' 天'
          });
        } else if (pv.horizon === 'long' && rv.holdBars < 48) {
          out.push({
            id: 'horizon', tone: 'note', title: '持有时间比计划短',
            text: '你计划「' + pv.horizonLabel + '」，实际只持有 ' + rv.holdBars + ' 根 5 分钟线就清仓了。',
            chip: '计划一周以上 → 实际 ' + rv.holdBars + ' 根'
          });
        } else {
          out.push({
            id: 'horizon', tone: 'good', title: '持有时间和计划对得上',
            text: '计划「' + pv.horizonLabel + '」，实际持有 ' + rv.holdBars + ' 根 5 分钟线' + (rv.daysSpan > 1 ? '，跨 ' + rv.daysSpan + ' 个交易日。' : '，当天结束。'),
            chip: '持有 ' + rv.holdBars + ' 根'
          });
        }
      }
      if (rv.after.bars === 0) {
        out.push({
          id: 'after', tone: 'note', title: '卖出之后还没看',
          text: '清仓后你还没有推进行情，所以这里看不到卖出之后的价格。回到交易台继续推进，这一栏会跟着更新。',
          chip: '清仓后 0 根'
        });
      } else if (rv.after.high <= rv.sellPrice) {
        out.push({
          id: 'after', tone: 'good', title: '卖出后没有更高的价格',
          text: '清仓后的 ' + rv.after.bars + ' 根里，最高 ' + money(rv.after.high) + '（较卖出价 ' + pct(rv.after.highPct) + '），没有超过你的卖出价 ' + money(rv.sellPrice) + '。',
          chip: '清仓后最高 ' + pct(rv.after.highPct)
        });
      } else if (rv.after.low >= rv.sellPrice) {
        out.push({
          id: 'after', tone: 'note', title: '卖出后价格更高了',
          text: '清仓后的 ' + rv.after.bars + ' 根里，最低 ' + money(rv.after.low) + '（较卖出价 ' + pct(rv.after.lowPct) + '），一直高于你的卖出价 ' + money(rv.sellPrice) + '。',
          chip: '清仓后最低 ' + pct(rv.after.lowPct)
        });
      } else {
        out.push({
          id: 'after', tone: 'note', title: '卖出后价格两头都走过',
          text: '清仓后的 ' + rv.after.bars + ' 根里，最高 ' + money(rv.after.high) + '（' + pct(rv.after.highPct) + '），最低 ' + money(rv.after.low) + '（' + pct(rv.after.lowPct) + '），都相对你的卖出价 ' + money(rv.sellPrice) + '。',
          chip: '清仓后 ' + pct(rv.after.lowPct) + ' ~ ' + pct(rv.after.highPct)
        });
      }
      out.push({
        id: 'rate', tone: 'note', title: '两个收益率，不是一回事',
        text: '对投入的 ' + money(rv.invested) + ' 元来说，这笔交易是 ' + pct(rv.retInvested) + '；对 100,000 元本金来说，是 ' + pct(rv.retPrincipal) + '。差距来自你只动用了本金的一部分。',
        chip: '对投入 ' + pct(rv.retInvested) + ' / 对本金 ' + pct(rv.retPrincipal)
      });
      if (peakGain > 0 && rv.realized < peakGain) {
        out.push({
          id: 'giveback', tone: 'note', title: '曾经浮盈的部分没有全部带走',
          text: '持有期间最高收盘浮盈 ' + money(peakGain) + ' 元，最后实现 ' + signedMoney(rv.realized) + ' 元，差 ' + money(peakGain - rv.realized) + ' 元。',
          chip: '最高浮盈 ' + money(peakGain) + ' → 实现 ' + signedMoney(rv.realized)
        });
      }
      return out;
    }

    function whatIf(qty) {
      var rv = review();
      if (!rv) return null;
      var q = Math.max(1, Math.floor(Number(qty) || 1));
      var series = rv.deltas.map(function (d) { return q * d; });
      var deepest = q * rv.deepest.delta;
      var peak = q * rv.peak.delta;
      var budget = rv.plan && rv.plan.budget > 0 ? rv.plan.budget : null;
      return {
        qty: q, invested: q * rv.buyPrice, proceeds: q * rv.sellPrice,
        realized: q * (rv.sellPrice - rv.buyPrice),
        retPrincipal: q * (rv.sellPrice - rv.buyPrice) / PRINCIPAL,
        retInvested: (rv.sellPrice - rv.buyPrice) / rv.buyPrice,
        deepest: deepest, deepestPct: deepest / PRINCIPAL,
        peak: peak, series: series,
        budget: budget, // 元
        breach: budget === null ? null : -deepest > budget * 1000
      };
    }

    return {
      data: data,
      start: startIdx,
      get index() { return acc.i; },
      get lastIndex() { return bars.length - 1; },
      get atEnd() { return acc.i >= bars.length - 1; },
      revealed: function () { return acc.i + 1; },
      bar: barAt,
      change: change,
      dayStats: dayStats,
      position: position,
      totals: totals,
      trades: function () { return acc.trades.slice(); },
      plan: planView,
      stage: stageDetail,
      openPlanForm: function () {
        if (acc.trades.length) return false;
        planDraft = true;
        return true;
      },
      closePlanForm: function () { planDraft = false; },
      isPlanDraft: function () { return planDraft; },
      savePlan: savePlan,
      plannedAmount: plannedAmount,
      plannedQtyNow: plannedQtyNow,
      maxBuy: maxBuy,
      previewBuy: previewBuy,
      buy: buy,
      previewSell: previewSell,
      sell: sell,
      advance: advance,
      nextDay: nextDay,
      equity: function () { return replay.equity(); },
      review: review,
      whatIf: whatIf,
      openReview: function () { if (review()) reviewSeen = true; return reviewSeen; },
      closeReview: function () { reviewSeen = false; }
    };
  }

  return {
    PRINCIPAL: PRINCIPAL,
    START_SLOT: START_SLOT,
    REASONS: REASONS,
    HORIZONS: HORIZONS,
    TARGETS: TARGETS,
    STAGES: STAGES,
    labelOf: labelOf,
    money: money,
    yuan: yuan,
    signedMoney: signedMoney,
    pct: pct,
    lots: lots,
    clock: clock,
    shortDate: shortDate,
    stampLabel: stampLabel,
    prepare: prepare,
    startIndex: startIndex,
    dayOptions: dayOptions,
    createSession: createSession
  };
});
