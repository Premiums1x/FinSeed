/* FinSeed v2 · app.js —— 界面层
 * 只负责把 core.js 的状态画出来、把用户动作转成 core 的调用。
 * 这里不做任何金额计算：所有数字都来自 core，行情只来自 data.js。
 */
(function () {
  'use strict';
  var Core = window.FinSeedCore;
  var Chart = window.FinSeedChart;
  var D = window.FINSEED_DATA;

  function $(id) { return document.getElementById(id); }

  var els = {
    app: $('app'), track: $('track'), desk: $('desk'), review: $('review'), foot: $('foot'),
    qTime: $('q-time'), qPrice: $('q-price'), qChg: $('q-chg'),
    strip: $('strip'), chartHead: $('chart-head'), tip: $('tip'), btnLive: $('btn-live'),
    controls: $('controls'), ctlNote: $('ctl-note'), btnPlay: $('btn-play'), playNote: $('play-note'), speed: $('speed'),
    ledger: $('ledger'), decision: $('decision'), record: $('record'),
    mbar: $('mbar'), mbarCta: $('mbar-cta'),
    toast: $('toast'),
    btnRules: $('btn-rules'), btnTheme: $('btn-theme'), btnRestart: $('btn-restart'),
    dlgRules: $('dlg-rules'), dlgRestart: $('dlg-restart'),
    restartDay: $('restart-day'), restartHint: $('restart-hint'), restartGo: $('restart-go')
  };

  var session = null;
  var kline = null;
  var eqChart = null;
  var rvKline = null;
  var rvLines = null;
  var ui = {
    speed: 6,
    playing: false,
    timer: null,
    form: null,
    buyQty: null,
    decisionSig: '',
    rv: null,
    trialQty: null,
    scrubIdx: null,
    toastTimer: null
  };

  // ------------------------------------------------------------------ 小工具
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dirClass(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
  function setRangeFill(el, v, min, max) {
    if (!el) return;
    el.style.setProperty('--p', ((v - min) / (max - min) * 100).toFixed(2) + '%');
  }
  function toast(msg, bad) {
    els.toast.textContent = msg;
    els.toast.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(function () {
      els.toast.className = 'toast' + (bad ? ' bad' : '');
    }, 4600);
  }
  function focusDecision() {
    els.decision.scrollIntoView({ block: 'nearest' });
    els.decision.focus({ preventScroll: true });
  }
  function sessionSource() {
    return {
      length: session.revealed(),
      bar: function (i) { return session.bar(i); },
      change: function (i) { return session.change(i); }
    };
  }
  function chartCount() { return window.innerWidth < 700 ? 36 : 60; }

  // ------------------------------------------------------------------ 主题
  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem('finseed-v2-theme'); } catch (e) { /* file:// 下可能不可用 */ }
    var prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    applyTheme(saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light'));
  }
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    els.btnTheme.textContent = theme === 'dark' ? '浅色' : '深色';
    els.btnTheme.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    try { localStorage.setItem('finseed-v2-theme', theme); } catch (e) { /* 忽略 */ }
    if (kline) kline.redraw();
    if (eqChart) eqChart.redraw();
    if (rvKline) rvKline.redraw();
    if (rvLines) rvLines.redraw();
  }

  // ------------------------------------------------------------------ 会话
  function startSession(dayIndex) {
    stopPlay();
    session = Core.createSession(D, Core.startIndex(D, dayIndex, Core.START_SLOT));
    ui.form = { pct: 30, reasons: [], note: '', horizon: '', budget: 1500, target: null };
    ui.buyQty = null;
    ui.decisionSig = '';
    ui.rv = null;
    ui.trialQty = null;
    ui.scrubIdx = null;
    rvKline = null;
    rvLines = null;
    kline.setSource(sessionSource(), { count: chartCount() });
    kline.toLatest();
    els.btnLive.hidden = true;
    render();
  }

  function stopPlay() {
    if (ui.timer) clearInterval(ui.timer);
    ui.timer = null;
    ui.playing = false;
  }
  function startPlay() {
    if (session.atEnd || ui.playing) return;
    ui.playing = true;
    var ms = Math.max(60, Math.round(1000 / ui.speed));
    ui.timer = setInterval(function () {
      if (session.atEnd) {
        stopPlay();
        render();
        return;
      }
      session.advance(1);
      render();
    }, ms);
    renderControls();
  }

  function step(kind) {
    if (session.atEnd) {
      toast('行情已经走到最后一根了');
      return;
    }
    var moved = kind === 'day' ? session.nextDay() : session.advance(Number(kind));
    if (moved > 0) render();
  }

  // ------------------------------------------------------------------ 渲染
  function render() {
    var st = session.stage();
    els.app.setAttribute('data-stage', st);
    renderQuote();
    renderTrack();
    if (st === 'review') {
      els.desk.hidden = true;
      els.mbar.hidden = true;
      els.review.hidden = false;
      renderReview();
      return;
    }
    els.desk.hidden = false;
    els.review.hidden = true;
    els.mbar.hidden = false;
    rvKline = null;
    rvLines = null;
    renderStrip();
    renderChartHead();
    renderChart();
    renderEquity();
    renderControls();
    renderLedger();
    renderDecision();
    renderRecord();
    renderMbar();
  }

  function renderQuote() {
    var bar = session.bar(session.index);
    var chg = session.change(session.index);
    els.qTime.textContent = bar.time;
    els.qPrice.textContent = Core.money(bar.close);
    els.qPrice.className = 'quote-price ' + dirClass(chg.diff);
    els.qChg.textContent = Core.signedMoney(chg.diff) + '  ' + Core.pct(chg.pct);
    els.qChg.className = 'quote-chg ' + dirClass(chg.diff);
  }

  function buildTrack() {
    var html = '';
    Core.STAGES.forEach(function (s, k) {
      html += '<li data-stage="' + s.id + '"><span class="dot"></span><span class="label"><span class="num">0' +
        (k + 1) + '</span>' + s.label + '</span></li>';
    });
    els.track.innerHTML = html;
  }
  function renderTrack() {
    var order = Core.STAGES.map(function (s) { return s.id; });
    var cur = order.indexOf(session.stage());
    Array.prototype.forEach.call(els.track.children, function (li, k) {
      li.className = k < cur ? 'done' : (k === cur ? 'now' : '');
      li.setAttribute('aria-current', k === cur ? 'step' : 'false');
    });
  }

  function renderStrip() {
    var t = session.totals();
    var p = session.position();
    var traded = session.trades().length > 0;
    var cells = [
      ['总资产', Core.money(t.total), Core.pct(t.pnlPct) + ' 累计', dirClass(t.pnl)],
      ['可用现金', Core.money(t.cash), p.qty ? '仓位 ' + (p.weight * 100).toFixed(1) + '%' : '空仓', ''],
      ['持仓市值', Core.money(t.value), p.qty ? p.qty + ' 股' : '未持仓', ''],
      ['浮动盈亏', p.qty ? Core.signedMoney(t.open) : '—', p.qty ? Core.pct(p.openPct) : '买入后出现', p.qty ? dirClass(t.open) : ''],
      ['已实现盈亏', Core.signedMoney(t.realized), traded ? '已落袋' : '还没有成交', dirClass(t.realized)],
      ['累计盈亏', Core.signedMoney(t.pnl), '本金 ' + Core.money(t.principal, 0), dirClass(t.pnl)]
    ];
    els.strip.innerHTML = cells.map(function (c) {
      return '<div class="cell"><span class="k">' + c[0] + '</span><b class="' + c[3] + '">' + c[1] +
        '</b><span class="s">' + c[2] + '</span></div>';
    }).join('');
  }

  function renderChartHead() {
    var i = session.index;
    var bar = session.bar(i);
    var chg = session.change(i);
    var ds = session.dayStats(i);
    var meta = [
      (ds.refIsOpen ? '首日开盘 ' : '昨收 ') + '<b>' + Core.money(ds.ref) + '</b>',
      '今开 <b>' + Core.money(ds.open) + '</b>',
      '最高 <b>' + Core.money(ds.high) + '</b>',
      '最低 <b>' + Core.money(ds.low) + '</b>',
      '成交 <b>' + Core.lots(ds.volume) + ' 手</b>'
    ];
    els.chartHead.innerHTML =
      '<div><div class="ch-price"><span class="ch-last ' + dirClass(chg.diff) + '">' + Core.money(bar.close) +
      '</span><span class="ch-chg ' + dirClass(chg.diff) + '">' + Core.signedMoney(chg.diff) + '（' + Core.pct(chg.pct) + '）</span></div>' +
      '<p class="ch-meta">' + meta.join(' · ') + '</p></div>' +
      '<div class="ch-legend"><span><i></i>空心 = 上涨</span><span><i class="solid"></i>实心 = 下跌</span><span>5 分钟线</span></div>';
  }

  function renderChart() {
    kline.setSource(sessionSource());
    var p = session.position();
    var pv = session.plan();
    var chg = session.change(session.index);
    var lines = [{
      price: chg.ref,
      label: (chg.refIsOpen ? '首日开盘 ' : '昨收 ') + Core.money(chg.ref),
      tone: 'ink',
      dash: [1, 3]
    }];
    if (p.qty) {
      lines.push({ price: p.avg, label: '成本 ' + Core.money(p.avg), tone: 'indigo', dash: [5, 3] });
      if (pv && pv.budget > 0) {
        var stop = p.avg - Math.round(pv.budget * 1000 / p.qty);
        lines.push({ price: stop, label: '预算线 ' + Core.money(stop), tone: 'amber', dash: [5, 3] });
      }
      if (pv && pv.target) {
        var goal = Math.round(p.avg * (1 + pv.target / 100));
        lines.push({ price: goal, label: '目标 +' + pv.target + '%', tone: 'amber', dash: [5, 3] });
      }
    }
    kline.setLines(lines);
    kline.setMarkers(session.trades().map(function (t) {
      return {
        i: t.i, side: t.side, price: t.price,
        label: (t.side === 'buy' ? '买 ' : '卖 ') + t.qty + ' @' + Core.money(t.price)
      };
    }));
  }

  function renderEquity() {
    var eq = session.equity();
    var t = session.totals();
    if (eqChart) {
      eqChart.setModel({
        series: [{ name: '累计盈亏', color: 'indigo', points: eq, width: 2 }],
        hlines: [],
        labels: [session.bar(session.start).time.slice(5), session.bar(session.index).time.slice(5)]
      });
    }
    var now = $('eq-now');
    if (now) {
      now.innerHTML = '从 ' + session.bar(session.start).time.slice(5) + ' 到现在 <b class="' + dirClass(t.pnl) + '">' +
        Core.signedMoney(t.pnl) + ' 元</b>';
    }
  }

  function renderControls() {
    var end = session.atEnd;
    if (end) stopPlay();
    Array.prototype.forEach.call(els.controls.querySelectorAll('[data-step]'), function (b) { b.disabled = end; });
    els.btnPlay.disabled = end;
    els.btnPlay.setAttribute('aria-pressed', ui.playing ? 'true' : 'false');
    els.playNote.textContent = ui.playing ? '播放中' : (end ? '已到末根' : '关');
    Array.prototype.forEach.call(els.speed.children, function (b) {
      b.setAttribute('aria-pressed', Number(b.getAttribute('data-speed')) === ui.speed ? 'true' : 'false');
    });
    var remain = session.lastIndex - session.index;
    var ds = session.dayStats(session.index);
    els.ctlNote.textContent = end
      ? '行情已经走到最后一根，这一局不能再下单了。'
      : '还剩 ' + remain + ' 根 · 第 ' + (ds.dayIndex + 1) + ' / ' + D.days.length + ' 个交易日';
  }

  function renderLedger() {
    var p = session.position();
    var trades = session.trades();
    var posHtml;
    if (p.qty) {
      posHtml = '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>标的</th><th>数量</th><th>成本价</th><th>现价</th>' +
        '<th>市值</th><th>浮动盈亏</th><th>占比</th></tr></thead><tbody><tr><td>600519 贵州茅台</td><td>' + p.qty + ' 股</td><td>' +
        Core.money(p.avg) + '</td><td>' + Core.money(p.close) + '</td><td>' + Core.money(p.value) + '</td><td class="' +
        dirClass(p.open) + '">' + Core.signedMoney(p.open) + '（' + Core.pct(p.openPct) + '）</td><td>' +
        (p.weight * 100).toFixed(1) + '%</td></tr></tbody></table></div>';
    } else {
      posHtml = '<p class="empty">' + (trades.length ? '已经清仓，账户里只剩现金。' : '现在没有持仓。买入之后，这里会显示成本价、现价和浮动盈亏。') + '</p>';
    }
    var trHtml;
    if (trades.length) {
      trHtml = '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>时间</th><th>方向</th><th>价格</th><th>数量</th>' +
        '<th>金额</th><th>实现盈亏</th><th>成交后现金</th></tr></thead><tbody>' +
        trades.map(function (t) {
          return '<tr><td>' + session.bar(t.i).time.slice(5) + '</td><td><span class="tag ' + t.side + '">' +
            (t.side === 'buy' ? '买入' : '清仓') + '</span></td><td>' + Core.money(t.price) + '</td><td>' + t.qty +
            ' 股</td><td>' + Core.money(t.amount) + '</td><td class="' + (t.profit === null ? '' : dirClass(t.profit)) + '">' +
            (t.profit === null ? '—' : Core.signedMoney(t.profit)) + '</td><td>' + Core.money(t.cash) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    } else {
      trHtml = '<p class="empty">还没有成交。写下计划、下单之后，每一笔都会记在这里。</p>';
    }
    els.ledger.innerHTML = '<div class="ledger-grid"><section><h3 class="panel-title">持仓</h3>' + posHtml +
      '</section><section><h3 class="panel-title">成交记录</h3>' + trHtml + '</section></div>';
  }

  // ------------------------------------------------------------------ 决策卡
  function decisionSig() {
    var st = session.stage();
    var pv = session.plan();
    var parts = [st, pv ? pv.savedTime + ':' + pv.pct : '-', session.position().qty, session.atEnd ? 'end' : ''];
    if (st !== 'plan') parts.push(session.index);
    return parts.join('|');
  }

  function renderDecision() {
    var st = session.stage();
    var active = document.activeElement;
    var focusId = active && els.decision.contains(active) && active.id ? active.id : null;
    var sig = decisionSig();
    if (sig !== ui.decisionSig) {
      ui.decisionSig = sig;
      els.decision.innerHTML = decisionHtml();
    }
    if (st === 'plan') refreshPlanOutputs();
    if (st === 'build') refreshBuy();
    if (focusId) {
      var again = $(focusId);
      if (again) {
        try { again.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
      }
    }
  }

  function decisionHtml() {
    var st = session.stage();
    if (st === 'observe') return observeHtml();
    if (st === 'plan') return planFormHtml();
    if (st === 'build') return buildHtml();
    if (st === 'hold') return holdHtml();
    if (st === 'closed') return closedHtml();
    return '';
  }

  function headHtml(num, title, sub) {
    return '<header class="dc-head"><span class="dc-num">' + num + '</span><div><h2 class="dc-title">' + title +
      '</h2><p class="dc-sub">' + sub + '</p></div></header>';
  }

  function observeHtml() {
    var i = session.index;
    var bar = session.bar(i);
    var chg = session.change(i);
    var ds = session.dayStats(i);
    var amp = (ds.high - ds.low) / ds.ref;
    return headHtml('01', '先看，再决定', '现在还没有计划。你可以先推进行情，多看几根再写。') +
      '<ul class="facts">' +
      '<li><span>已揭示</span><b>' + session.revealed() + ' 根</b><em>' + Core.shortDate(session.bar(0).time) + ' 09:35 起</em></li>' +
      '<li><span>最新价</span><b class="' + dirClass(chg.diff) + '">' + Core.money(bar.close) + '</b><em>较' +
      (chg.refIsOpen ? '首日开盘 ' : '昨收 ') + Core.pct(chg.pct) + '</em></li>' +
      '<li><span>当日振幅</span><b>' + (amp * 100).toFixed(2) + '%</b><em>最高 ' + Core.money(ds.high) + ' / 最低 ' + Core.money(ds.low) + '</em></li>' +
      '</ul>' +
      '<ol class="howto">' +
      '<li><i>1</i><b>观察</b><span>推进行情，看价格怎么走</span></li>' +
      '<li><i>2</i><b>计划</b><span>写下投多少、为什么买、能亏多少</span></li>' +
      '<li><i>3</i><b>交易</b><span>买一次，拿着，到满意时清仓</span></li>' +
      '<li><i>4</i><b>复盘</b><span>回看成交位置，换个数量再试一次</span></li>' +
      '</ol>' +
      '<div class="dc-actions"><button type="button" class="btn primary wide" data-act="open-plan">写下投资计划</button></div>';
  }

  function chipHtml(id, label, pressed, attr, value) {
    return '<button type="button" class="chip" id="' + id + '" data-' + attr + '="' + value + '" aria-pressed="' +
      (pressed ? 'true' : 'false') + '">' + label + '</button>';
  }

  function planFormHtml() {
    var f = ui.form;
    var reasons = Core.REASONS.map(function (r) {
      return chipHtml('f-r-' + r.id, r.label, f.reasons.indexOf(r.id) >= 0, 'reason', r.id);
    }).join('');
    var horizons = Core.HORIZONS.map(function (h) {
      return chipHtml('f-h-' + h.id, h.label, f.horizon === h.id, 'horizon', h.id);
    }).join('');
    var targets = Core.TARGETS.map(function (t) {
      return chipHtml('f-t-' + t.id, t.label, f.target === t.value, 'target', t.id);
    }).join('');
    return headHtml('02', '写下这一局的计划', '下单之后计划会被锁住，复盘时原样摆在你面前。') +
      '<form class="form" id="plan-form" novalidate>' +
      '<div class="field"><label for="f-pct">打算投入多少本金</label><output id="f-pct-out"></output>' +
      '<input type="range" id="f-pct" min="5" max="100" step="5" value="' + f.pct + '">' +
      '<div class="scale"><span>5%</span><span>50%</span><span>100%</span></div></div>' +
      '<fieldset class="field"><legend>为什么现在买<small>最多选三个</small></legend><div class="chips">' + reasons + '</div>' +
      '<p class="hint" id="f-vague"' + (f.reasons.indexOf('vague') >= 0 ? '' : ' hidden') +
      '>说不清也可以。复盘时它会原样留在这里，帮你回头看当时的自己。</p></fieldset>' +
      '<div class="field"><label for="f-note">补充一句（选填）</label>' +
      '<input type="text" id="f-note" maxlength="80" value="' + esc(f.note) + '" placeholder="例如：跌了两天，想试试能不能反弹"></div>' +
      '<fieldset class="field"><legend>打算持有多久</legend><div class="chips">' + horizons + '</div></fieldset>' +
      '<div class="field"><label for="f-budget">最多能接受亏多少</label><output id="f-budget-out"></output>' +
      '<input type="range" id="f-budget" min="0" max="10000" step="100" value="' + f.budget + '">' +
      '<div class="scale"><span>不设</span><span>5,000</span><span>10,000</span></div></div>' +
      '<fieldset class="field"><legend>想赚多少</legend><div class="chips">' + targets + '</div></fieldset>' +
      '<p class="form-msg" id="f-msg" role="alert"></p>' +
      '<div class="dc-actions"><button type="submit" class="btn primary wide">保存计划</button>' +
      '<button type="button" class="btn ghost wide" data-act="cancel-plan">先不写，再看看</button></div></form>';
  }

  function refreshPlanOutputs() {
    var f = ui.form;
    var close = session.bar(session.index).close;
    var amount = Math.floor(Core.PRINCIPAL * f.pct / 100);
    var qty = Math.floor(amount / close);
    setRangeFill($('f-pct'), f.pct, 5, 100);
    var pctOut = $('f-pct-out');
    if (pctOut) pctOut.textContent = f.pct + '% · 约 ' + Core.money(amount, 0) + ' 元 · 按现价可买 ' + qty + ' 股';
    setRangeFill($('f-budget'), f.budget, 0, 10000);
    var budgetOut = $('f-budget-out');
    if (budgetOut) {
      budgetOut.textContent = f.budget === 0
        ? '不设风险预算'
        : Core.yuan(f.budget, 0) + ' 元 · 相当于投入的 ' + (f.budget * 1000 / amount * 100).toFixed(1) + '%';
    }
  }

  function planCardHtml(pv, editable) {
    var rows = [
      ['投入', pv.pct + '% · ' + Core.money(pv.amount, 0) + ' 元'],
      ['理由', pv.reasons.join('、')],
      ['持有', pv.horizonLabel],
      ['风险预算', pv.budget ? Core.yuan(pv.budget, 0) + ' 元' : '不设'],
      ['目标', pv.targetLabel]
    ];
    return '<div class="plan-card">' + rows.map(function (r) {
      return '<div class="plan-row"><span>' + r[0] + '</span><b>' + esc(r[1]) + '</b></div>';
    }).join('') +
      (pv.note ? '<p class="plan-note">“' + esc(pv.note) + '”</p>' : '') +
      (editable ? '<button type="button" class="link" data-act="edit-plan">改一下计划</button>' : '') + '</div>';
  }

  function buildHtml() {
    var pv = session.plan();
    var cap = session.maxBuy();
    var planned = session.plannedQtyNow();
    if (ui.buyQty === null) ui.buyQty = Math.max(1, Math.min(cap, planned || 1));
    if (ui.buyQty > cap) ui.buyQty = cap;
    var close = session.bar(session.index).close;
    var q25 = Math.max(1, Math.floor(Core.PRINCIPAL * 0.25 / close));
    var q50 = Math.max(1, Math.floor(Core.PRINCIPAL * 0.5 / close));
    return headHtml('03', '按计划建仓', '下单后行情前进一根，按那一根的开盘价成交。') +
      planCardHtml(pv, true) +
      '<div class="field"><label for="buy-qty">买多少股</label>' +
      '<div class="stepper"><button type="button" id="qty-dec" data-act="qty-dec" aria-label="减少一股">−</button>' +
      '<input type="number" id="buy-qty" min="1" step="1" inputmode="numeric" value="' + ui.buyQty + '">' +
      '<button type="button" id="qty-inc" data-act="qty-inc" aria-label="增加一股">+</button></div>' +
      '<div class="chips">' +
      chipHtml('f-q-plan', '按计划 ' + planned, false, 'q', planned) +
      chipHtml('f-q-25', '25% 仓 ' + q25, false, 'q', q25) +
      chipHtml('f-q-50', '50% 仓 ' + q50, false, 'q', q50) +
      chipHtml('f-q-100', '满仓 ' + cap, false, 'q', cap) +
      '</div></div>' +
      '<dl class="preview" id="buy-preview"></dl>' +
      '<p class="form-msg" id="buy-msg" role="alert"></p>' +
      '<div class="dc-actions"><button type="button" class="btn primary wide" id="btn-buy" data-act="buy">买入</button></div>' +
      '<p class="fine">成交价以推进后的下一根开盘价为准，现在还看不到。若跳空上涨导致资金不足，委托会被拒绝，时间照样前进一根。</p>';
  }

  function refreshBuy() {
    var q = Number(ui.buyQty);
    var pv = session.previewBuy(q);
    var rows;
    if (pv.ok) {
      var d = q - pv.plannedQty;
      rows = [
        ['按现价估算', Core.money(pv.est) + ' 元'],
        ['买后可用现金', Core.money(pv.cashAfter) + ' 元'],
        ['占买入时总资产', (pv.weight * 100).toFixed(1) + '%'],
        ['与计划相比', d === 0 ? '一致（计划 ' + pv.plannedQty + ' 股）' : (d > 0 ? '多 ' + d + ' 股' : '少 ' + (-d) + ' 股') + '（计划 ' + pv.plannedQty + ' 股）']
      ];
    } else {
      rows = [['按现价估算', '—'], ['买后可用现金', '—'], ['占买入时总资产', '—'], ['与计划相比', '—']];
    }
    var el = $('buy-preview');
    if (el) {
      el.innerHTML = rows.map(function (r) {
        return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>';
      }).join('');
    }
    var btn = $('btn-buy');
    if (btn) {
      btn.disabled = !pv.ok || session.atEnd;
      btn.textContent = pv.ok ? '买入 ' + q + ' 股' : '买入';
    }
    var msg = $('buy-msg');
    if (msg) msg.textContent = pv.ok ? '' : pv.message;
  }

  function holdHtml() {
    var p = session.position();
    var pv = session.plan();
    var cls = dirClass(p.open);
    var html = headHtml('04', '拿着，看它怎么走', '计划就在下面，行情在左边。到你觉得可以的时候清仓。') +
      '<div class="pnl-big"><span class="pnl-num ' + cls + '">' + Core.signedMoney(p.open) + '</span>' +
      '<span class="pnl-pct ' + cls + '">' + Core.pct(p.openPct) + '</span><span class="pnl-cap">浮动盈亏</span></div>' +
      '<dl class="kv"><div><dt>持仓</dt><dd>' + p.qty + ' 股</dd></div><div><dt>成本价</dt><dd>' + Core.money(p.avg) +
      '</dd></div><div><dt>现价</dt><dd>' + Core.money(p.close) + '</dd></div><div><dt>市值</dt><dd>' + Core.money(p.value) + '</dd></div></dl>';
    if (pv && pv.budget > 0) {
      var budgetMills = pv.budget * 1000;
      var used = p.open < 0 ? -p.open : 0;
      var over = used > budgetMills;
      var ratio = Math.min(1, used / budgetMills);
      html += '<div class="meter' + (over ? ' over' : '') + '"><div class="meter-top"><span>风险预算 ' +
        Core.yuan(pv.budget, 0) + ' 元</span><b>' + (over ? '超出 ' + Core.money(used - budgetMills) : '已用 ' + (used / budgetMills * 100).toFixed(0) + '%') +
        '</b></div><div class="meter-bar"><i style="width:' + (ratio > 0 ? 'max(3px, ' + (ratio * 100).toFixed(1) + '%)' : '0') + '"></i></div>' +
        '<p class="meter-note">' + (p.open < 0 ? '当前浮亏 ' + Core.money(used) + ' 元' : '当前没有浮亏，预算没有被动用') + '</p></div>';
    }
    if (pv && pv.target) {
      var goal = pv.target / 100;
      var prog = Math.max(0, Math.min(1, p.openPct / goal));
      html += '<div class="meter"><div class="meter-top"><span>目标 +' + pv.target + '%</span><b>' + Core.pct(p.openPct) +
        '</b></div><div class="meter-bar"><i style="width:' + (prog > 0 ? 'max(3px, ' + (prog * 100).toFixed(1) + '%)' : '0') + '"></i></div><p class="meter-note">' +
        (p.openPct >= goal ? '已经到目标了' : '还差 ' + (pv.target - p.openPct * 100).toFixed(2) + ' 个百分点') + '</p></div>';
    }
    if (pv) {
      html += '<div class="plan-mini">计划：' + esc(pv.horizonLabel) + ' · ' + esc(pv.targetLabel) +
        '<div class="chips">' + pv.reasons.map(function (r) { return '<span class="chip">' + esc(r) + '</span>'; }).join('') + '</div>' +
        (pv.note ? '<p class="plan-note">“' + esc(pv.note) + '”</p>' : '') + '</div>';
    }
    var sv = session.previewSell();
    html += '<div class="close-box">';
    if (sv.ok) {
      html += '<p class="close-est">按现价清仓约 <b>' + Core.money(sv.est) + '</b> 元，实现盈亏 <b class="' +
        dirClass(sv.estProfit) + '">' + Core.signedMoney(sv.estProfit) + '</b> 元。</p>' +
        '<button type="button" class="btn primary wide" data-act="sell">清仓 ' + sv.qty + ' 股</button>' +
        '<p class="fine">成交价以推进后的下一根开盘价为准；跳空下跌会卖得更低。</p>';
    } else {
      html += '<p class="notice">' + esc(sv.message) + '。这一局没有清仓，所以不能生成复盘。</p>';
    }
    return html + '</div>';
  }

  function closedHtml() {
    var rv = session.review();
    var trades = session.trades();
    var buy = trades[0];
    var sell = trades[trades.length - 1];
    var cls = dirClass(rv.realized);
    var html = headHtml('05', '这一局结束了', '结果已经落定。可以看复盘，也可以继续推进，看看卖出之后发生了什么。') +
      '<div class="pnl-big"><span class="pnl-num ' + cls + '">' + Core.signedMoney(rv.realized) + '</span>' +
      '<span class="pnl-pct ' + cls + '">' + Core.pct(rv.retPrincipal) + '</span><span class="pnl-cap">已实现盈亏</span></div>' +
      '<dl class="kv"><div><dt>买入</dt><dd>' + Core.clock(session.bar(buy.i).time) + ' @ ' + Core.money(buy.price) +
      '</dd></div><div><dt>清仓</dt><dd>' + Core.clock(session.bar(sell.i).time) + ' @ ' + Core.money(sell.price) +
      '</dd></div><div><dt>数量</dt><dd>' + rv.qty + ' 股</dd></div><div><dt>持有</dt><dd>' + rv.holdBars + ' 根</dd></div></dl>';
    if (rv.after.bars) {
      html += '<p class="fine">清仓后已揭示 ' + rv.after.bars + ' 根：最高 ' + Core.money(rv.after.high) + '（' +
        Core.pct(rv.after.highPct) + '），最低 ' + Core.money(rv.after.low) + '（' + Core.pct(rv.after.lowPct) + '）。</p>';
    } else {
      html += '<p class="fine">清仓后还没有推进行情。继续推进，这里会告诉你卖出之后价格怎么走。</p>';
    }
    return html + '<div class="dc-actions"><button type="button" class="btn primary wide" data-act="open-review">查看投资复盘</button></div>';
  }

  function renderRecord() {
    var pv = session.plan();
    var items = [];
    if (pv) {
      items.push({
        time: pv.savedTime, title: '写下计划',
        text: '投入 ' + pv.pct + '% · ' + pv.reasons.join('、') + ' · 预算 ' + (pv.budget ? Core.yuan(pv.budget, 0) + ' 元' : '不设')
      });
    }
    session.trades().forEach(function (t) {
      items.push({
        time: session.bar(t.i).time,
        title: (t.side === 'buy' ? '买入 ' : '清仓 ') + t.qty + ' 股',
        text: Core.money(t.price) + ' × ' + t.qty + ' = ' + Core.money(t.amount) + ' 元' +
          (t.profit === null ? '' : ' · 实现 ' + Core.signedMoney(t.profit) + ' 元')
      });
    });
    var html = '<h3 class="panel-title">本局记录</h3>';
    if (!items.length) {
      html += '<p class="empty">这一局还没有记录。从写下计划开始，每一步都会按时间记在这里。</p>';
    } else {
      html += '<ol class="timeline">' + items.map(function (it) {
        return '<li><time>' + it.time.slice(5) + '</time><div><b>' + esc(it.title) + '</b><p>' + esc(it.text) + '</p></div></li>';
      }).join('') + '</ol>';
    }
    els.record.innerHTML = html;
  }

  function renderMbar() {
    var st = session.stage();
    var label = { observe: '写下计划', plan: '去写计划', build: '去下单', hold: '去看持仓', closed: '看复盘' }[st] || '下一步';
    els.mbarCta.textContent = label;
    Array.prototype.forEach.call(els.mbar.querySelectorAll('[data-step]'), function (b) { b.disabled = session.atEnd; });
  }

  function renderFoot() {
    els.foot.innerHTML = '行情：600519 贵州茅台 5 分钟线，' + D.days[0].date + ' 至 ' + D.days[D.days.length - 1].date +
      '，共 ' + D.bars.length.toLocaleString('en-US') + ' 根，来源 ' + esc(D.source) +
      '。只有推进到的时点才会显示价格。模拟资金 100,000 元，仅用于练习，不构成任何投资建议。';
  }

  // ------------------------------------------------------------------ 复盘
  function renderReview() {
    var rv = session.review();
    if (!rv) {
      session.closeReview();
      render();
      return;
    }
    ui.rv = rv;
    var pc = rv.planCompare;
    if (ui.trialQty === null) ui.trialQty = pc && pc.plannedQty >= 1 ? pc.plannedQty : rv.qty;
    ui.trialQty = Math.max(1, Math.min(rv.maxTrialQty, ui.trialQty));
    ui.scrubIdx = rv.from;
    els.review.innerHTML = reviewHtml(rv);

    var need = rv.to - rv.from + 1;
    var count = Math.min(session.revealed(), Math.max(60, need + 40));
    rvKline = Chart.createKline($('rv-kline'), $('rv-tip'));
    rvKline.setExtra(tipExtra);
    rvKline.setSource(sessionSource(), { count: count });
    rvKline.setLines([
      { price: rv.buyPrice, label: '买入 ' + Core.money(rv.buyPrice), tone: 'indigo', dash: [5, 3] },
      { price: rv.sellPrice, label: '清仓 ' + Core.money(rv.sellPrice), tone: 'amber', dash: [5, 3] }
    ]);
    rvKline.setMarkers([
      { i: rv.buy.i, side: 'buy', price: rv.buyPrice, label: '买 ' + rv.qty + ' @' + Core.money(rv.buyPrice) },
      { i: rv.sell.i, side: 'sell', price: rv.sellPrice, label: '卖 ' + rv.qty + ' @' + Core.money(rv.sellPrice) }
    ]);
    rvKline.focusOn(Math.round((rv.from + rv.to) / 2));
    rvKline.setCursor(ui.scrubIdx);

    rvLines = Chart.createLines($('rv-lines'));
    rvLines.onHover(function (idx) {
      var out = $('wi-hover');
      if (!out) return;
      if (idx === null) {
        out.textContent = '';
        return;
      }
      var s = ui.rv.series[idx];
      out.textContent = s.time.slice(5) + ' · 实际 ' + Core.signedMoney(ui.rv.qty * s.delta) + ' 元 · 试算 ' +
        Core.signedMoney(ui.trialQty * s.delta) + ' 元';
    });
    updateReadout();
    updateWhatIf();
  }

  function reviewHtml(rv) {
    var buyTime = session.bar(rv.buy.i).time;
    var sellTime = session.bar(rv.sell.i).time;
    var sameDay = buyTime.slice(0, 10) === sellTime.slice(0, 10);
    var pc = rv.planCompare;
    var pv = rv.plan;
    var title = '你在 ' + Core.clock(buyTime) + ' 以 ' + Core.money(rv.buyPrice) + ' 买入 ' + rv.qty + ' 股，' +
      (sameDay ? '' : Core.shortDate(sellTime) + ' ') + Core.clock(sellTime) + ' 以 ' + Core.money(rv.sellPrice) + ' 清仓。';
    var lede = '这一局的结果是 <b class="' + dirClass(rv.realized) + '">' + Core.signedMoney(rv.realized) +
      ' 元</b>，相当于本金的 <b>' + Core.pct(rv.retPrincipal) + '</b>。下面按时间顺序回看这一局，再把数量换掉算一遍。';
    var metrics = [
      ['已实现盈亏', Core.signedMoney(rv.realized), Core.pct(rv.retPrincipal) + ' 对本金', dirClass(rv.realized)],
      ['对投入的收益率', Core.pct(rv.retInvested), '投入 ' + Core.money(rv.invested), dirClass(rv.realized)],
      ['投入金额', Core.money(rv.invested), pc ? '占本金 ' + (pc.actualPct * 100).toFixed(2) + '%' : '', ''],
      ['持有时长', rv.holdBars + ' 根', rv.holdLabel, ''],
      ['最深收盘浮盈亏', Core.signedMoney(rv.deepest.pnl), rv.deepest.time.slice(5) + ' 收于 ' + Core.money(rv.deepest.close), dirClass(rv.deepest.pnl)],
      ['最高收盘浮盈亏', Core.signedMoney(rv.peak.pnl), rv.peak.time.slice(5) + ' 收于 ' + Core.money(rv.peak.close), dirClass(rv.peak.pnl)],
      ['计划仓位 → 实际仓位', pc ? (pc.plannedPct * 100).toFixed(0) + '% → ' + (pc.actualPct * 100).toFixed(2) + '%' : '—', '占本金', ''],
      ['计划数量 → 实际数量', pc ? pc.plannedQty + ' → ' + pc.actualQty + ' 股' : '—', pc ? '按买入价折算' : '', '']
    ];
    var metricsHtml = metrics.map(function (m) {
      return '<div class="m"><span class="k">' + m[0] + '</span><b class="' + m[3] + '">' + m[1] + '</b><span class="s">' + m[2] + '</span></div>';
    }).join('');

    var obs = rv.observations.map(function (o) {
      return '<li class="' + o.tone + '"><div><h3>' + esc(o.title) + '</h3><p>' + esc(o.text) + '</p>' +
        '<span class="chip">' + esc(o.chip) + '</span></div></li>';
    }).join('');

    var planRows;
    if (pv && pc) {
      planRows = [
        ['投入比例', pv.pct + '% 本金', (pc.actualPct * 100).toFixed(2) + '% 本金'],
        ['买入数量', pc.plannedQty + ' 股', pc.actualQty + ' 股'],
        ['持有时间', pv.horizonLabel, rv.holdBars + ' 根 · ' + rv.holdLabel],
        ['风险预算', pv.budget ? Core.yuan(pv.budget, 0) + ' 元' : '不设', '最深浮盈亏 ' + Core.signedMoney(rv.deepest.pnl) + ' 元'],
        ['目标', pv.targetLabel, '最高 ' + Core.pct((rv.peak.close - rv.buyPrice) / rv.buyPrice)],
        ['买入理由', pv.reasons.join('、') + (pv.note ? '（' + pv.note + '）' : ''), '下单时写下的就是这些']
      ].map(function (r) {
        return '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td></tr>';
      }).join('');
    } else {
      planRows = '<tr><td colspan="3">这一局没有记录计划。</td></tr>';
    }

    var scrubBtns = '<button type="button" class="chip" data-scrub="' + rv.from + '">买入点</button>' +
      '<button type="button" class="chip" data-scrub="' + rv.deepest.i + '">最低点</button>' +
      '<button type="button" class="chip" data-scrub="' + rv.peak.i + '">最高点</button>' +
      '<button type="button" class="chip" data-scrub="' + rv.to + '">清仓点</button>';

    var wiChips = '';
    if (pc && pc.plannedQty >= 1) {
      wiChips += '<button type="button" class="chip" data-wi="' + pc.plannedQty + '">按计划 ' + pc.plannedQty + ' 股</button>';
    }
    wiChips += '<button type="button" class="chip" data-wi="' + rv.qty + '">实际 ' + rv.qty + ' 股</button>' +
      '<button type="button" class="chip" data-wi="' + rv.maxTrialQty + '">满仓 ' + rv.maxTrialQty + ' 股</button>';

    return '<div class="rv">' +
      '<div class="rv-top"><button type="button" class="btn ghost sm" data-act="close-review">← 回到交易台</button>' +
      '<span class="rv-kicker">投资复盘 · 600519 贵州茅台 · 5 分钟线</span></div>' +
      '<header class="rv-hero"><h1 class="rv-title">' + esc(title) + '</h1><p class="rv-lede">' + lede + '</p></header>' +
      '<div class="rv-metrics">' + metricsHtml + '</div>' +
      '<section class="rv-block"><h2>成交位置</h2>' +
      '<p class="rv-note">图上是这一局前后的真实 5 分钟线。拖动下面的滑杆，把时间拨回持有期间的任意一根，看看当时的浮盈亏。</p>' +
      '<div class="rv-chart"><canvas id="rv-kline" class="canvas" role="img" aria-label="这一局的 K 线与成交位置"></canvas>' +
      '<div class="tip" id="rv-tip" hidden></div></div>' +
      '<div class="scrub"><input type="range" id="rv-scrub" min="' + rv.from + '" max="' + rv.to + '" step="1" value="' +
      ui.scrubIdx + '" aria-label="把时间拨回持有期间的某一根">' +
      '<div class="scrub-btns">' + scrubBtns + '</div></div>' +
      '<dl class="rv-readout" id="rv-readout"></dl></section>' +
      '<section class="rv-block"><h2>从这一局的数据里能看到</h2>' +
      '<p class="rv-note">下面每一条都由你的成交、计划和真实行情算出来，没有额外的评语。</p>' +
      '<ul class="obs">' + obs + '</ul></section>' +
      '<section class="rv-block"><h2>换个数量试试</h2>' +
      '<p class="rv-note">买入价 ' + Core.money(rv.buyPrice) + ' 和卖出价 ' + Core.money(rv.sellPrice) +
      ' 都不变，只改数量。盈亏会跟着数量一起放大或缩小，形状不会变——变的只是你押进去的钱，和你为它紧张的程度。</p>' +
      '<div class="wi-controls"><label for="wi-qty">买入数量</label>' +
      '<input type="range" id="wi-qty" min="1" max="' + rv.maxTrialQty + '" step="1" value="' + ui.trialQty + '">' +
      '<output id="wi-out">' + ui.trialQty + ' 股</output>' +
      '<div class="chips wi-chips">' + wiChips + '</div></div>' +
      '<div class="rv-chart small"><canvas id="rv-lines" class="canvas" role="img" aria-label="不同买入数量下的盈亏曲线"></canvas></div>' +
      '<div class="rv-legend"><span><i></i>实际 ' + rv.qty + ' 股</span><span><i class="trial"></i>试算 <span id="wi-legend-q">' +
      ui.trialQty + '</span> 股</span>' + (pv && pv.budget > 0 ? '<span><i class="budget"></i>风险预算</span>' : '') +
      '<span class="rv-hover" id="wi-hover"></span></div>' +
      '<div class="tbl-wrap"><table class="tbl wi-table" id="wi-table"></table></div>' +
      '<p class="rv-fine">试算只改变数量，不改变行情，也不改变进出场时点；它不会改动你的账户。</p></section>' +
      '<section class="rv-block"><h2>你的计划</h2>' +
      '<p class="rv-note">下单前写下的计划，原样摆在这里。</p>' +
      '<div class="tbl-wrap"><table class="tbl plan-table"><thead><tr><th>项目</th><th>计划</th><th>实际</th></tr></thead><tbody>' +
      planRows + '</tbody></table></div></section>' +
      '<footer class="rv-foot"><button type="button" class="btn ghost" data-act="close-review">回到交易台</button>' +
      '<button type="button" class="btn primary" data-act="restart">换一局再练</button></footer></div>';
  }

  function updateReadout() {
    var rv = ui.rv;
    var idx = ui.scrubIdx;
    var bar = session.bar(idx);
    var isFinal = idx === rv.to;
    var price = isFinal ? rv.sellPrice : bar.close;
    var rel = (price - rv.buyPrice) / rv.buyPrice;
    var pnl = isFinal ? rv.realized : rv.qty * (bar.close - rv.buyPrice);
    var cells = [
      ['时点', bar.time.slice(5) + (isFinal ? '（清仓）' : '')],
      [isFinal ? '清仓成交价' : '收盘价', Core.money(price)],
      ['较买入价', Core.pct(rel)],
      [isFinal ? '实现盈亏' : '当时浮盈亏', Core.signedMoney(pnl)],
      ['距买入', (idx - rv.from) + ' 根']
    ];
    var el = $('rv-readout');
    if (el) {
      el.innerHTML = cells.map(function (c) {
        return '<div><dt>' + c[0] + '</dt><dd>' + c[1] + '</dd></div>';
      }).join('');
    }
    var input = $('rv-scrub');
    if (input && Number(input.value) !== idx) input.value = String(idx);
    setRangeFill(input, idx, rv.from, rv.to);
  }

  function updateWhatIf() {
    var rv = ui.rv;
    var q = ui.trialQty;
    var w = session.whatIf(q);
    var pc = rv.planCompare;
    var out = $('wi-out');
    if (out) out.textContent = q + ' 股';
    var legend = $('wi-legend-q');
    if (legend) legend.textContent = String(q);
    setRangeFill($('wi-qty'), q, 1, rv.maxTrialQty);

    var rows = [];
    if (pc && pc.plannedQty >= 1) rows.push(['计划', session.whatIf(pc.plannedQty), pc.plannedQty, '']);
    rows.push(['实际', session.whatIf(rv.qty), rv.qty, '']);
    rows.push(['试算', w, q, 'is-trial']);
    var html = '<thead><tr><th>方案</th><th>数量</th><th>投入</th><th>实现盈亏</th><th>对本金</th><th>最深浮盈亏</th><th>风险预算</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var x = r[1];
      var budgetCell = x.budget === null ? '不设' : (x.breach ? '超出 ' + Core.money(-x.deepest - x.budget * 1000) : '未超出');
      html += '<tr class="' + r[3] + '"><td>' + r[0] + '</td><td>' + r[2] + ' 股</td><td>' + Core.money(x.invested) +
        '</td><td class="' + dirClass(x.realized) + '">' + Core.signedMoney(x.realized) + '</td><td class="' +
        dirClass(x.realized) + '">' + Core.pct(x.retPrincipal) + '</td><td class="' + dirClass(x.deepest) + '">' +
        Core.signedMoney(x.deepest) + '</td><td>' + budgetCell + '</td></tr>';
    });
    html += '</tbody>';
    var tbl = $('wi-table');
    if (tbl) tbl.innerHTML = html;

    if (rvLines) {
      rvLines.setModel({
        series: [
          { name: '实际', color: 'indigo', points: session.whatIf(rv.qty).series },
          { name: '试算', color: 'amber', dash: [5, 4], points: w.series }
        ],
        hlines: rv.plan && rv.plan.budget > 0
          ? [{ y: -rv.plan.budget * 1000, label: '风险预算 ' + Core.yuan(rv.plan.budget, 0) + ' 元' }]
          : [],
        labels: rv.series.map(function (s) { return s.time.slice(5); })
      });
    }
  }

  function tipExtra(bar) {
    var tr = session.trades();
    if (!tr.length) return '';
    var buy = tr[0];
    if (bar.i < buy.i) return '';
    var last = tr[tr.length - 1];
    if (last.side === 'sell' && bar.i >= last.i) {
      return '<div class="r"><span>已实现</span><b class="' + dirClass(last.profit) + '">' + Core.signedMoney(last.profit) + '</b></div>';
    }
    var pnl = buy.qty * (bar.close - buy.price);
    return '<div class="r"><span>按 ' + buy.qty + ' 股的浮盈亏</span><b class="' + dirClass(pnl) + '">' + Core.signedMoney(pnl) + '</b></div>';
  }

  // ------------------------------------------------------------------ 动作
  function doAct(name) {
    if (name === 'open-plan') {
      if (session.openPlanForm()) {
        ui.decisionSig = '';
        render();
        focusDecision();
      }
      return;
    }
    if (name === 'cancel-plan') {
      session.closePlanForm();
      ui.decisionSig = '';
      render();
      return;
    }
    if (name === 'edit-plan') {
      var pv = session.plan();
      ui.form = {
        pct: pv.pct, reasons: pv.reasonIds.slice(), note: pv.note,
        horizon: pv.horizon, budget: pv.budget, target: pv.target
      };
      if (session.openPlanForm()) {
        ui.decisionSig = '';
        render();
        focusDecision();
      }
      return;
    }
    if (name === 'qty-dec' || name === 'qty-inc') {
      var cap = session.maxBuy();
      var next = (Number(ui.buyQty) || 0) + (name === 'qty-inc' ? 1 : -1);
      ui.buyQty = Math.max(1, Math.min(cap, next));
      var input = $('buy-qty');
      if (input) input.value = String(ui.buyQty);
      refreshBuy();
      return;
    }
    if (name === 'buy') {
      var r = session.buy(ui.buyQty);
      if (!r.ok) {
        if (r.gap) {
          toast('下一根开盘价跳涨，资金不足，委托未成交（时间已前进一根）', true);
        } else {
          toast(r.message, true);
        }
        render();
        return;
      }
      stopPlay();
      ui.buyQty = null;
      toast('买入成交：' + session.bar(r.trade.i).time.slice(5) + ' · ' + Core.money(r.trade.price) + ' × ' + r.trade.qty + ' 股');
      render();
      return;
    }
    if (name === 'sell') {
      var s = session.sell();
      if (!s.ok) {
        toast(s.message, true);
        render();
        return;
      }
      stopPlay();
      toast('清仓成交：' + session.bar(s.trade.i).time.slice(5) + ' · ' + Core.money(s.trade.price) + ' × ' + s.trade.qty +
        ' 股 · 实现 ' + Core.signedMoney(s.trade.profit) + ' 元');
      render();
      return;
    }
    if (name === 'open-review') {
      stopPlay();
      if (session.openReview()) {
        render();
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      return;
    }
    if (name === 'close-review') {
      session.closeReview();
      render();
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (name === 'restart') {
      openRestart();
    }
  }

  function toggleReason(id) {
    var f = ui.form;
    var at = f.reasons.indexOf(id);
    if (at >= 0) {
      f.reasons.splice(at, 1);
    } else {
      if (f.reasons.length >= 3) {
        var msg = $('f-msg');
        if (msg) msg.textContent = '理由最多选三个，说清最主要的就好';
        return;
      }
      f.reasons.push(id);
    }
    ui.decisionSig = '';
    renderDecision();
  }

  function openRestart() {
    var opts = Core.dayOptions(D);
    var cur = 0;
    for (var i = 0; i < opts.length; i++) {
      if (opts[i].start === session.start) cur = i;
    }
    els.restartDay.value = String(cur);
    updateRestartHint();
    if (typeof els.dlgRestart.showModal === 'function') els.dlgRestart.showModal();
    else els.dlgRestart.setAttribute('open', 'open');
  }
  function updateRestartHint() {
    var opt = Core.dayOptions(D)[Number(els.restartDay.value)];
    if (!opt) return;
    els.restartHint.textContent = '从 ' + opt.date + ' 11:00 开始，这一局还可以推进 ' + opt.remaining + ' 根 5 分钟线。';
  }

  function buildRestartOptions() {
    els.restartDay.innerHTML = Core.dayOptions(D).map(function (o) {
      return '<option value="' + o.index + '">' + o.date + ' 11:00 起（还剩 ' + o.remaining + ' 根）</option>';
    }).join('');
    els.restartDay.value = '1';
    updateRestartHint();
  }

  // ------------------------------------------------------------------ 事件
  function bind() {
    document.addEventListener('click', function (e) {
      var stepBtn = e.target.closest('[data-step]');
      if (stepBtn && !stepBtn.disabled) {
        step(stepBtn.getAttribute('data-step'));
        return;
      }
      var reviewBtn = e.target.closest('#review [data-act], #review [data-scrub], #review [data-wi]');
      if (reviewBtn) {
        if (reviewBtn.hasAttribute('data-scrub')) {
          ui.scrubIdx = Number(reviewBtn.getAttribute('data-scrub'));
          if (rvKline) rvKline.setCursor(ui.scrubIdx);
          updateReadout();
          return;
        }
        if (reviewBtn.hasAttribute('data-wi')) {
          ui.trialQty = Math.max(1, Math.min(ui.rv.maxTrialQty, Number(reviewBtn.getAttribute('data-wi'))));
          var wi = $('wi-qty');
          if (wi) wi.value = String(ui.trialQty);
          updateWhatIf();
          return;
        }
        doAct(reviewBtn.getAttribute('data-act'));
      }
    });

    els.decision.addEventListener('click', function (e) {
      var btn = e.target.closest('button');
      if (!btn) return;
      if (btn.hasAttribute('data-act')) {
        doAct(btn.getAttribute('data-act'));
        return;
      }
      if (btn.hasAttribute('data-reason')) {
        toggleReason(btn.getAttribute('data-reason'));
        return;
      }
      if (btn.hasAttribute('data-horizon')) {
        ui.form.horizon = btn.getAttribute('data-horizon');
        ui.decisionSig = '';
        renderDecision();
        return;
      }
      if (btn.hasAttribute('data-target')) {
        var id = btn.getAttribute('data-target');
        for (var i = 0; i < Core.TARGETS.length; i++) {
          if (Core.TARGETS[i].id === id) ui.form.target = Core.TARGETS[i].value;
        }
        ui.decisionSig = '';
        renderDecision();
        return;
      }
      if (btn.hasAttribute('data-q')) {
        ui.buyQty = Math.max(1, Number(btn.getAttribute('data-q')));
        var input = $('buy-qty');
        if (input) input.value = String(ui.buyQty);
        refreshBuy();
      }
    });

    els.decision.addEventListener('input', function (e) {
      var id = e.target.id;
      if (id === 'f-pct') {
        ui.form.pct = Number(e.target.value);
        refreshPlanOutputs();
      } else if (id === 'f-budget') {
        ui.form.budget = Number(e.target.value);
        refreshPlanOutputs();
      } else if (id === 'f-note') {
        ui.form.note = e.target.value;
      } else if (id === 'buy-qty') {
        ui.buyQty = Math.floor(Number(e.target.value) || 0);
        refreshBuy();
      }
    });

    els.decision.addEventListener('submit', function (e) {
      if (e.target.id !== 'plan-form') return;
      e.preventDefault();
      var r = session.savePlan(ui.form);
      if (!r.ok) {
        var msg = $('f-msg');
        if (msg) msg.textContent = r.message;
        return;
      }
      ui.decisionSig = '';
      ui.buyQty = null;
      toast('计划已记录：投入 ' + ui.form.pct + '% 本金');
      render();
    });

    els.review.addEventListener('input', function (e) {
      if (e.target.id === 'rv-scrub') {
        ui.scrubIdx = Number(e.target.value);
        if (rvKline) rvKline.setCursor(ui.scrubIdx);
        updateReadout();
      } else if (e.target.id === 'wi-qty') {
        ui.trialQty = Number(e.target.value);
        updateWhatIf();
      }
    });

    els.btnPlay.addEventListener('click', function () {
      if (ui.playing) stopPlay();
      else startPlay();
      renderControls();
    });
    els.speed.addEventListener('click', function (e) {
      var b = e.target.closest('[data-speed]');
      if (!b) return;
      ui.speed = Number(b.getAttribute('data-speed'));
      if (ui.playing) {
        stopPlay();
        startPlay();
      }
      renderControls();
    });
    els.btnLive.addEventListener('click', function () {
      kline.toLatest();
      els.btnLive.hidden = true;
    });
    els.btnRules.addEventListener('click', function () {
      if (typeof els.dlgRules.showModal === 'function') els.dlgRules.showModal();
      else els.dlgRules.setAttribute('open', 'open');
    });
    els.btnTheme.addEventListener('click', function () {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
    els.btnRestart.addEventListener('click', openRestart);
    els.restartDay.addEventListener('change', updateRestartHint);
    els.restartGo.addEventListener('click', function () {
      var day = Number(els.restartDay.value);
      els.dlgRestart.close();
      startSession(day);
      toast('已换到 ' + D.days[day].date + ' 11:00，账户重置为 100,000 元');
    });
    els.mbarCta.addEventListener('click', function () {
      if (session.stage() === 'closed') {
        doAct('open-review');
        return;
      }
      els.decision.scrollIntoView({ behavior: 'smooth', block: 'start' });
      els.decision.focus({ preventScroll: true });
    });

    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (session.stage() === 'review') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(e.shiftKey ? 12 : 1);
      }
    });

    window.addEventListener('resize', function () {
      if (kline) {
        kline.setCount(chartCount());
      }
      if (eqChart) eqChart.redraw();
      if (rvKline) rvKline.redraw();
      if (rvLines) rvLines.redraw();
    });
  }

  // ------------------------------------------------------------------ 启动
  function boot() {
    initTheme();
    buildTrack();
    buildRestartOptions();
    kline = Chart.createKline($('kline'), els.tip);
    kline.setExtra(tipExtra);
    eqChart = Chart.createLines($('equity'));
    kline.onPan(function (following) { els.btnLive.hidden = following; });
    bind();
    renderFoot();
    startSession(1);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
