'use strict';
// FinSeed 历史练习样稿 · 主逻辑
// 账户与撮合完全交给 replay/engine.js 的原引擎；本文件只负责界面、
// 校验和复盘展示。行情只渲染 rows[start..current]，不读取未揭示的 K 线。
(function () {
  var sample = window.FINSEED_SAMPLE;
  var rows = sample.rows;
  var review = window.FinSeedReview;
  var START = rows.findIndex(function (row) { return row[0] === sample.startAt; });
  var LAST = rows.length - 1;
  var DAY_START = 48;
  var DAY_BARS = 48;
  var PREV_CLOSE = rows[DAY_START - 1][1][3];
  var PRINCIPAL = sample.principalMills;
  var UNIT = sample.unit;

  var $ = function (id) { return document.getElementById(id); };
  function text(id, value) { $(id).textContent = value; }
  function html(id, value) { $(id).innerHTML = value; }
  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function setInput(el, value) { if (el.value !== value) el.value = value; }

  // ------------------------------------------------------------ 数字格式
  function nfmt(value, digits) {
    return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  function money(mills) {
    var abs = Math.abs(mills);
    return nfmt(abs / 1000, abs % 10 === 0 ? 2 : 3);
  }
  function signedMoney(mills) {
    return (mills > 0 ? '+' : mills < 0 ? '\u2212' : '') + money(mills);
  }
  function price(mills) { return nfmt(mills / 1000, 3); }
  function price2(mills) { return nfmt(mills / 1000, 2); }
  function signedPrice(mills) {
    return (mills > 0 ? '+' : mills < 0 ? '\u2212' : '') + price2(Math.abs(mills));
  }
  function percent(value) {
    return (value > 0 ? '+' : value < 0 ? '\u2212' : '') + Math.abs(value).toFixed(2) + '%';
  }
  function points(value) {
    return (value > 0 ? '+' : value < 0 ? '\u2212' : '') + Math.abs(value).toFixed(2);
  }
  function tint(value) { return value > 0 ? 'up' : value < 0 ? 'dn' : ''; }

  // ------------------------------------------------------------ 状态
  var engine = null;
  var acct = null;
  var view = 'practice';
  var side = 'buy';
  var plan = { percent: null, reason: '' };
  var planOpen = false;
  var ledgerTab = 'position';
  var windowMode = 'all';
  var maOn = { 5: true, 20: true };
  var hover = { index: null, y: null };
  var rvHover = { index: null, y: null };
  var receipt = null;
  var evidence = null;
  var trialQty = null;

  function newSession() {
    engine = createReplay(rows, START, PRINCIPAL);
    acct = engine.account;
    side = 'buy';
    plan = { percent: null, reason: '' };
    planOpen = false;
    receipt = null;
    evidence = null;
    trialQty = null;
    hover = { index: null, y: null };
    rvHover = { index: null, y: null };
    ledgerTab = 'position';
    setInput($('planPercent'), '');
    setInput($('planReason'), '');
    setInput($('qty'), '10');
    setInput($('rvQty'), '');
    view = 'practice';
    closeSheet();
    render();
  }

  // ------------------------------------------------------------ 派生量
  function quote(index) { return rows[index == null ? acct.i : index][1][3]; }
  function position() { return acct.pos[0]; }
  function totals() { return engine.totals(); }
  function ended() { return acct.i >= LAST; }
  function buyFill() {
    for (var i = 0; i < acct.trades.length; i++) if (acct.trades[i].side === 'buy') return acct.trades[i];
    return null;
  }
  function sellFill() {
    for (var j = 0; j < acct.trades.length; j++) if (acct.trades[j].side === 'sell') return acct.trades[j];
    return null;
  }
  function hasFill() { return acct.trades.length > 0; }
  function cleared() { return !!buyFill() && !!sellFill() && position().qty === 0; }
  function maxBuy() { return Math.floor(acct.cash / quote()); }
  function parseQty(value) {
    var raw = String(value).trim();
    return /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
  }
  function hm(index) { return rows[index][0].slice(11); }
  function canBuy() { return !ended() && !hasFill(); }
  function canSell() { return !ended() && position().qty > 0; }

  // ------------------------------------------------------------ 顶栏与视图
  function syncView() {
    var app = $('app');
    app.dataset.view = view;
    $('practiceView').hidden = view !== 'practice';
    $('reviewView').hidden = view !== 'review';
    $('mobileBar').hidden = view !== 'practice';
    var switcher = $('viewSwitch');
    switcher.hidden = !cleared();
    Array.prototype.forEach.call(switcher.querySelectorAll('button'), function (button) {
      button.classList.toggle('on', button.dataset.view === view);
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    });
    text('viewTitle', view === 'practice' ? '历史练习' : '本次复盘');
  }

  function renderHeader() {
    text('clockTime', rows[acct.i][0]);
    var tag = $('clockTag');
    tag.textContent = ended() ? '已结束' : '已揭示';
    tag.classList.toggle('ended', ended());
  }

  // ------------------------------------------------------------ 报价与图表
  function renderInstrument() {
    var last = quote();
    var delta = last - PREV_CLOSE;
    text('price', price2(last));
    $('price').className = 'price ' + tint(delta);
    text('change', signedPrice(delta) + '  ' + percent(delta / PREV_CLOSE * 100));
    $('change').className = 'change ' + tint(delta);
    text('prevClose', price2(PREV_CLOSE));
    text('revealedAt', hm(acct.i));
    text('instBars', '已揭示 ' + (acct.i + 1) + ' 根');
  }

  function chartWindow() {
    var to = acct.i;
    return { from: windowMode === 'all' ? 0 : Math.max(0, to - 31), to: to };
  }

  function renderChart() {
    var win = chartWindow();
    chart.draw({
      rows: rows,
      from: win.from,
      to: win.to,
      prevCloseMills: PREV_CLOSE,
      sessionStartIndex: START,
      markers: acct.trades.map(function (trade) {
        return { index: trade.i, side: trade.side, price: trade.price };
      }),
      markerPrices: true,
      costMills: position().qty ? position().cost / position().qty : null,
      ma: maOn,
      hover: hover,
      anchor: null
    });
  }

  function readoutHtml(index, hoverActive) {
    var bar = rows[index][1];
    var out = ['<span class="ro-time">' + rows[index][0] + '</span>'];
    out.push('开 <b>' + price(bar[0]) + '</b>');
    out.push('高 <b>' + price(bar[1]) + '</b>');
    out.push('低 <b>' + price(bar[2]) + '</b>');
    out.push('收 <b>' + price(bar[3]) + '</b>');
    out.push('量 <b>' + nfmt(bar[4] / 10000, 2) + '</b> 万股');
    if (maOn[5]) {
      var m5 = window.FinSeedChart.movingAverage(rows, index, 5);
      out.push('<span class="ro-ma"><i style="background:#B8791A"></i>MA5 <b>' + (m5 === null ? '—' : price2(m5)) + '</b></span>');
    }
    if (maOn[20]) {
      var m20 = window.FinSeedChart.movingAverage(rows, index, 20);
      out.push('<span class="ro-ma"><i style="background:#5B6CA8"></i>MA20 <b>' + (m20 === null ? '—' : price2(m20)) + '</b></span>');
    }
    if (hoverActive) out.push('<span class="ro-tag">历史查看 · 只读</span>');
    return out.join('');
  }

  function renderReadout() {
    var index = hover.index == null ? acct.i : hover.index;
    html('readout', readoutHtml(index, hover.index != null));
  }

  function renderControls() {
    var nextIndex = acct.i + 1;
    var step = $('btnStep');
    step.disabled = ended();
    text('stepTime', ended() ? hm(LAST) : hm(nextIndex));
    step.title = ended() ? '已到当日最后一根' : '推进到 ' + hm(nextIndex) + '，揭示下一根 K 线';
    text('runState', ended() ? '已结束' : '已暂停');
    $('runState').parentNode.classList.toggle('ended', ended());
    var detail;
    if (!ended()) detail = '停在 ' + hm(acct.i);
    else if (position().qty) detail = '已到 15:00 · 未平仓按收盘价估值';
    else detail = '已到 15:00 最后一根';
    text('runDetail', detail);

    var buyIndex = buyFill() ? buyFill().i : -1;
    var sellIndex = sellFill() ? sellFill().i : -1;
    var cells = [];
    for (var i = DAY_START; i <= LAST; i++) {
      var cls = [];
      if (i < acct.i) cls.push('on');
      if (i === acct.i) cls.push('now');
      if (i === buyIndex) cls.push('buy');
      if (i === sellIndex) cls.push('sell');
      var title = hm(i);
      if (i === buyIndex) title += ' · 买入 ' + buyFill().qty + UNIT;
      if (i === sellIndex) title += ' · 卖出 ' + sellFill().qty + UNIT;
      if (i > acct.i) title += ' · 未揭示';
      cells.push('<i class="' + cls.join(' ') + '" title="' + title + '"></i>');
    }
    html('strip', cells.join(''));
    text('stripText', '今日 ' + (acct.i - DAY_START + 1) + ' / ' + DAY_BARS + ' 根');

    Array.prototype.forEach.call(document.querySelectorAll('[data-window]'), function (button) {
      button.classList.toggle('on', button.dataset.window === windowMode);
      button.setAttribute('aria-pressed', String(button.dataset.window === windowMode));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-ma]'), function (button) {
      var on = maOn[button.dataset.ma];
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    });
  }

  // ------------------------------------------------------------ 下单面板
  function validate() {
    if (ended()) return { text: '回放已结束，不能再下单。', info: true };
    if (side === 'buy') {
      if (cleared()) return { text: '本轮已完成一次建仓和一次清仓，可查看复盘或重新练习。', info: true };
      if (hasFill()) return { text: '本轮已建仓，只支持一次清仓。', info: true };
      var qty = parseQty($('qty').value);
      if (!qty) return { text: '请输入正整数数量。' };
      if (qty > maxBuy()) {
        return { text: '当前可用资金不足：按当前价最多可买 ' + maxBuy() + ' ' + UNIT + '。' };
      }
      return null;
    }
    if (!position().qty) return { text: '当前没有可卖持仓。', info: true };
    return null;
  }

  function renderTicket() {
    var total = totals();
    var pos = position();
    text('acctTotal', money(total.total));
    text('acctCash', money(acct.cash));
    text('acctMarket', money(total.value));
    text('acctPnl', signedMoney(total.pnl) + '（' + percent(total.pnl / PRINCIPAL * 100) + '）');
    $('acctPnl').className = 'num ' + tint(total.pnl);
    text('acctRealized', signedMoney(acct.realized));
    $('acctRealized').className = 'num ' + tint(acct.realized);

    // 计划
    var locked = hasFill();
    var percentValue = plan.percent;
    $('planToggle').setAttribute('aria-expanded', String(planOpen));
    $('planBody').hidden = !planOpen;
    $('planPercent').disabled = locked;
    $('planReason').disabled = locked;
    if (percentValue) {
      var budget = PRINCIPAL * percentValue / 100;
      text('planSummary', percentValue + '% · 约 ' + money(budget) + ' 元');
    } else {
      text('planSummary', '未记录');
    }
    var planNote = $('planNote');
    if (locked) {
      planNote.textContent = '计划已随本轮下单冻结，不能再修改。';
      planNote.className = 'plan-note locked';
    } else if (percentValue) {
      planNote.textContent = '按当前价 ' + price(quote()) + ' 约可买 ' +
        review.planShares(PRINCIPAL, percentValue, quote()) + ' ' + UNIT + '。下单后不可修改。';
      planNote.className = 'plan-note';
    } else {
      planNote.textContent = '计划在下单前记录，下单后不可修改。';
      planNote.className = 'plan-note';
    }

    // 方向
    var buyOk = canBuy();
    var sellOk = canSell();
    if (side === 'buy' && !buyOk && sellOk) side = 'sell';
    if (side === 'sell' && !sellOk && buyOk) side = 'buy';
    var trading = buyOk || sellOk;
    $('sideBuy').disabled = !buyOk;
    $('sideSell').disabled = !sellOk;
    $('sideBuy').classList.toggle('on', trading && side === 'buy');
    $('sideSell').classList.toggle('on', trading && side === 'sell');
    $('sideBuy').setAttribute('aria-pressed', String(trading && side === 'buy'));
    $('sideSell').setAttribute('aria-pressed', String(trading && side === 'sell'));
    var sideNote = '';
    if (!trading) {
      if (ended()) sideNote = '回放已结束，不能再下单。';
      else if (cleared()) sideNote = '本轮已完成一次建仓和一次清仓。';
    } else if (side === 'sell' && !pos.qty) {
      sideNote = '当前没有持仓，卖出不可用。';
    } else if (side === 'buy' && hasFill()) {
      sideNote = '本轮已建仓，只支持一次清仓。';
    }
    text('sideNote', sideNote);

    // 数量
    var qtyInput = $('qty');
    var qty;
    if (side === 'sell') {
      qty = pos.qty;
      setInput(qtyInput, String(qty));
      qtyInput.disabled = true;
      text('qtyLabel', '清仓数量（' + UNIT + '）');
      text('qtyLimit', '可卖 ' + qty + ' ' + UNIT);
    } else {
      qty = parseQty(qtyInput.value);
      qtyInput.disabled = !buyOk;
      text('qtyLabel', '委托数量（' + UNIT + '）');
      text('qtyLimit', '可买 ' + maxBuy() + ' ' + UNIT);
    }
    $('qtyDec').disabled = side === 'sell' || !buyOk || !qty;
    $('qtyInc').disabled = side === 'sell' || !buyOk || qty >= maxBuy();
    Array.prototype.forEach.call($('chips').querySelectorAll('button'), function (chip) {
      chip.disabled = side === 'sell' || !buyOk;
    });

    // 预估与成交
    text('estTime', hm(acct.i));
    text('estPrice', price(quote()));
    text('estAmount', qty ? money(qty * quote()) + ' 元' : '—');
    var rule;
    if (ended()) rule = '回放已结束，最后一根按收盘价估值。';
    else if (side === 'sell') rule = '成交按下一根（' + hm(acct.i + 1) + '）开盘价，实现盈亏以成交为准。';
    else rule = '成交按下一根（' + hm(acct.i + 1) + '）开盘价，金额以成交为准。';
    text('estRule', rule);

    var estPlan = $('estPlan');
    if (trading && side === 'buy' && plan.percent && qty) {
      var weight = qty * quote() / PRINCIPAL * 100;
      var gap = weight - plan.percent;
      estPlan.hidden = false;
      if (Math.abs(gap) < 0.005) {
        estPlan.textContent = '与计划一致：计划 ' + plan.percent + '%，本次估算 ' + weight.toFixed(2) + '%。';
        estPlan.className = 'est-plan ok';
      } else {
        estPlan.textContent = '计划 ' + plan.percent + '%，本次估算 ' + weight.toFixed(2) + '%，相差 ' +
          points(gap) + ' 个百分点，可以继续。';
        estPlan.className = 'est-plan';
      }
    } else {
      estPlan.hidden = true;
    }

    // 不可交易时收起方向、数量与预估，只留下状态与下一步动作
    $('sideSection').hidden = !trading;
    $('qtySection').hidden = !trading;
    $('estimateSection').hidden = !trading;
    var stateBox = $('ticketState');
    stateBox.hidden = trading;
    if (!trading) {
      if (cleared()) {
        stateBox.textContent = '本轮已完成：' + hm(buyFill().i) + ' 买入 ' + buyFill().qty + ' ' + UNIT + '，' +
          hm(sellFill().i) + ' 卖出 ' + sellFill().qty + ' ' + UNIT + '。';
      } else if (pos.qty) {
        stateBox.textContent = '回放已结束，仍持有 ' + pos.qty + ' ' + UNIT + '，按 15:00 收盘价估值。';
      } else {
        stateBox.textContent = '回放已结束。';
      }
    }

    // 提交
    var submit = $('submit');
    var note = $('submitNote');
    var label;
    if (!trading) {
      submit.disabled = false;
      if (cleared()) {
        label = '查看本次复盘';
        note.textContent = '本轮持仓已归零。复盘是只读的，不改变账户与进度。';
      } else {
        label = '重新练习';
        note.textContent = pos.qty ? '未平仓按 15:00 收盘价估值，本轮不生成复盘。' : '已到当日最后一根。';
      }
      note.className = 'submit-note info';
    } else {
      var error = validate();
      submit.disabled = !!error;
      if (side === 'sell') label = '模拟卖出全部 ' + qty + ' ' + UNIT;
      else label = qty ? '模拟买入 ' + qty + ' ' + UNIT + ' · 约 ' + money(qty * quote()) + ' 元' : '模拟买入';
      note.textContent = error ? error.text : '';
      note.className = 'submit-note' + (error && error.info ? ' info' : '');
    }
    text('submit', label);

    renderReceipt();
  }

  function renderReceipt() {
    var box = $('receipt');
    if (!receipt) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    var out = [];
    if (receipt.kind === 'buy') {
      var trade = receipt.trade;
      var floating = position().qty * quote() - position().cost;
      box.className = 'receipt buy';
      out.push('<div class="receipt-title"><span class="side-tag">买入成交</span>' + hm(trade.i) + ' 开盘价</div>');
      out.push('<div class="receipt-rows">');
      out.push('<div>成交价<b class="num">' + price(trade.price) + '</b></div>');
      out.push('<div>数量<b class="num">' + trade.qty + ' ' + UNIT + '</b></div>');
      out.push('<div>成交额<b class="num">' + money(trade.amount) + ' 元</b></div>');
      out.push('<div>买入后现金<b class="num">' + money(trade.cash) + ' 元</b></div>');
      out.push('<div>持仓<b class="num">' + position().qty + ' ' + UNIT + '</b></div>');
      out.push('<div>浮动盈亏<b class="num ' + tint(floating) + '">' + signedMoney(floating) + ' 元</b></div>');
      out.push('</div>');
      out.push('<p class="receipt-note">买点已标在 ' + hm(trade.i) + ' 那根 K 线上。继续点「下一根」观察，或清仓结束本轮。</p>');
    } else if (receipt.kind === 'sell') {
      var sell = receipt.trade;
      box.className = 'receipt sell';
      out.push('<div class="receipt-title"><span class="side-tag">清仓成交</span>' + hm(sell.i) + ' 开盘价</div>');
      out.push('<div class="receipt-rows">');
      out.push('<div>成交价<b class="num">' + price(sell.price) + '</b></div>');
      out.push('<div>数量<b class="num">' + sell.qty + ' ' + UNIT + '</b></div>');
      out.push('<div>成交额<b class="num">' + money(sell.amount) + ' 元</b></div>');
      out.push('<div>实现盈亏<b class="num ' + tint(sell.profit) + '">' + signedMoney(sell.profit) + ' 元</b></div>');
      out.push('<div>清仓后现金<b class="num">' + money(sell.cash) + ' 元</b></div>');
      out.push('</div>');
      out.push('<p class="receipt-note">卖点已标在 ' + hm(sell.i) + ' 那根 K 线上，本轮持仓归零。</p>');
    } else {
      box.className = 'receipt reject';
      out.push('<div class="receipt-title"><span class="side-tag">未成交</span>' + esc(receipt.title) + '</div>');
      out.push('<div class="receipt-rows">');
      if (receipt.advanced) {
        out.push('<div>' + hm(receipt.index) + ' 开盘价<b class="num">' + price(receipt.price) + '</b></div>');
        out.push('<div>所需金额<b class="num">' + money(receipt.needed) + ' 元</b></div>');
        out.push('<div>可用金额<b class="num">' + money(receipt.cash) + ' 元</b></div>');
        out.push('</div>');
        out.push('<p class="receipt-note">时间已推进到 ' + hm(receipt.index) + '，账户未变动。可以调整数量后重新下单。</p>');
      } else {
        out.push('</div>');
        out.push('<p class="receipt-note">' + esc(receipt.message) + ' 时间没有推进。</p>');
      }
    }
    box.innerHTML = out.join('');
  }

  // ------------------------------------------------------------ 明细
  function renderLedger() {
    text('nPos', position().qty ? 1 : 0);
    text('nFills', acct.trades.length);
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (button) {
      var on = button.dataset.tab === ledgerTab;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', String(on));
    });
    var pos = position();
    var body = $('ledgerBody');
    if (ledgerTab === 'position') {
      if (!pos.qty) {
        body.innerHTML = '<div class="empty">' + icon('box') +
          '<span>暂无持仓。可以在右侧输入数量后模拟买入，或先点「下一根」观望，不下单也能推进。</span></div>';
        return;
      }
      var value = pos.qty * quote();
      var floating = value - pos.cost;
      body.innerHTML = table(
        ['标的', '持仓数量', '成本价', '现价', '市值（元）', '浮动盈亏', '操作'],
        [[
          '<b>' + esc(sample.name) + '</b><small>' + sample.symbol + '</small>',
          pos.qty + ' ' + UNIT,
          price(pos.cost / pos.qty),
          price(quote()),
          money(value),
          '<span class="' + tint(floating) + '">' + signedMoney(floating) + '<small>' + percent(floating / pos.cost * 100) + '</small></span>',
          '<button type="button" class="btn btn-ghost btn-small" data-exit="1">卖出</button>'
        ]]
      );
      var exitButton = body.querySelector('[data-exit]');
      if (exitButton) {
        exitButton.onclick = function () {
          side = 'sell';
          render();
          focusTicket();
        };
      }
    } else if (ledgerTab === 'fills') {
      if (!acct.trades.length) {
        body.innerHTML = '<div class="empty">' + icon('list') + '<span>还没有成交记录。每次下单会推进一根 K 线，并在这里留下成交价与成交后现金。</span></div>';
        return;
      }
      body.innerHTML = table(
        ['K 线结束时间', '方向', '成交价', '数量', '成交额（元）', '已实现盈亏', '成交后现金（元）'],
        acct.trades.slice().reverse().map(function (trade) {
          var buy = trade.side === 'buy';
          return [
            rows[trade.i][0],
            buy ? '<span class="up">买入</span>' : '<span class="dn">卖出</span>',
            price(trade.price),
            trade.qty + ' ' + UNIT,
            money(trade.amount),
            trade.profit === null ? '—' : '<span class="' + tint(trade.profit) + '">' + signedMoney(trade.profit) + '</span>',
            money(trade.cash)
          ];
        })
      );
    } else {
      var total = totals();
      body.innerHTML = '<div class="equity-box">' +
        '<div class="equity-head"><span class="label">累计收益（虚拟元）</span>' +
        '<span><b class="num ' + tint(total.pnl) + '">' + signedMoney(total.pnl) + '</b>' +
        '<small>' + percent(total.pnl / PRINCIPAL * 100) + '</small></span></div>' +
        '<canvas id="equity" role="img" aria-label="累计收益曲线"></canvas></div>';
      drawEquity();
    }
  }

  function table(head, body) {
    return '<div class="tablewrap"><table><thead><tr>' +
      head.map(function (cell) { return '<th>' + cell + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      body.map(function (row) {
        return '<tr>' + row.map(function (cell, index) {
          return '<td data-title="' + head[index] + '">' + cell + '</td>';
        }).join('') + '</tr>';
      }).join('') +
      '</tbody></table></div>';
  }

  function icon(name) {
    var paths = {
      box: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10',
      list: 'M6 4h12v16H6z M9 8h6M9 12h6M9 16h3'
    };
    return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" ' +
      'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[name] + '"/></svg>';
  }

  function drawEquity() {
    var canvas = $('equity');
    if (!canvas) return;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    if (!w || !h) return;
    var ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    var g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    var values = engine.equity();
    var high = Math.max(0, Math.max.apply(null, values));
    var low = Math.min(0, Math.min.apply(null, values));
    var extra = Math.max((high - low) * 0.14, 500);
    var top = high + extra;
    var bottom = low - extra;
    var left = 4;
    var right = w - 62;
    var y = function (value) { return 10 + (top - value) / (top - bottom) * (h - 38); };
    var x = function (index) { return left + index / Math.max(1, values.length - 1) * (right - left); };
    g.font = '11px "Segoe UI","PingFang SC","Microsoft YaHei UI",sans-serif';
    g.textBaseline = 'middle';
    [high, 0, low].forEach(function (value) {
      if (value !== 0 && value !== high && value !== low) return;
      g.beginPath();
      g.strokeStyle = value === 0 ? '#C7D6D3' : '#E7EEEC';
      g.setLineDash(value === 0 ? [] : [3, 3]);
      g.moveTo(0, y(value));
      g.lineTo(right, y(value));
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#7C8F8D';
      g.textAlign = 'right';
      g.fillText(signedMoney(value), w - 4, y(value));
    });
    g.beginPath();
    values.forEach(function (value, index) {
      if (index === 0) g.moveTo(x(index), y(value));
      else g.lineTo(x(index), y(value));
    });
    g.strokeStyle = '#075F59';
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.stroke();
    g.lineTo(x(values.length - 1), y(0));
    g.lineTo(x(0), y(0));
    g.closePath();
    g.fillStyle = 'rgba(7,95,89,0.08)';
    g.fill();
    g.fillStyle = '#7C8F8D';
    g.textAlign = 'left';
    g.fillText(rows[acct.start][0].slice(5), 0, h - 10);
    g.textAlign = 'right';
    g.fillText(rows[acct.i][0].slice(5), right, h - 10);
  }

  function renderMobileBar() {
    var total = totals();
    text('mTotal', money(total.total));
    text('mCash', money(acct.cash));
    $('mBuy').disabled = !canBuy();
    $('mSell').disabled = !canSell();
  }

  // ------------------------------------------------------------ 复盘
  function reviewData() {
    var buy = buyFill();
    var sell = sellFill();
    var base = {
      entryPriceMills: buy.price,
      exitPriceMills: sell.price,
      buyIndex: buy.i,
      sellIndex: sell.i,
      principalMills: PRINCIPAL
    };
    var actual = review.roundMetrics(rows, assign({ quantity: buy.qty }, base));
    var planQty = plan.percent ? review.planShares(PRINCIPAL, plan.percent, buy.price) : 0;
    var planned = planQty ? review.roundMetrics(rows, assign({ quantity: planQty }, base)) : null;
    var trial = trialQty ? review.roundMetrics(rows, assign({ quantity: trialQty }, base)) : null;
    return { buy: buy, sell: sell, actual: actual, planQty: planQty, planned: planned, trial: trial };
  }

  function assign(target, source) {
    for (var key in source) target[key] = source[key];
    return target;
  }

  function reviewWindow() {
    var buy = buyFill();
    var sell = sellFill();
    if (evidence === 'buy') return { from: Math.max(0, buy.i - 31), to: buy.i };
    if (evidence === 'sell') return { from: Math.max(0, sell.i - 31), to: sell.i };
    return { from: Math.max(0, buy.i - 23), to: sell.i };
  }

  function renderReview() {
    if (view !== 'review' || !cleared()) return;
    var data = reviewData();
    var buy = data.buy;
    var sell = data.sell;
    var actual = data.actual;

    text('rvRealized', signedMoney(sell.profit) + ' 元');
    $('rvRealized').className = 'num rv-big ' + tint(sell.profit);
    text('rvRealizedSub', '清仓 ' + sell.qty + ' ' + UNIT + ' · 共 ' + acct.trades.length + ' 笔成交 · 零费用零滑点');
    html('rvFacts', [
      ['买入', hm(buy.i) + ' · ' + price(buy.price)],
      ['卖出', hm(sell.i) + ' · ' + price(sell.price)],
      ['持有', actual.heldBars + ' 根 K 线'],
      ['收益率（占初始本金）', percent(actual.realizedPercent)]
    ].map(function (row) {
      return '<div><dt>' + row[0] + '</dt><dd class="num">' + row[1] + '</dd></div>';
    }).join(''));

    html('rvObservation',
      '买入 <b>' + buy.qty + ' ' + UNIT + '</b>，成交额 <b>' + money(buy.amount) + ' 元</b>，占初始本金 <b>' +
      actual.buyWeightPercent.toFixed(2) + '%</b>；买入那根（' + hm(buy.i) + '）收盘时仓位 <b>' +
      actual.weightAtBuyClosePercent.toFixed(2) + '%</b>。持有期间最深收盘浮盈亏出现在 <b>' +
      actual.minCloseAt.slice(11) + '</b>，为 <b>' + signedMoney(actual.minClosePnlMills) + ' 元</b>；' +
      hm(sell.i) + ' 清仓实现 <b>' + signedMoney(actual.realizedMills) + ' 元</b>。');

    var planLine = $('rvPlanLine');
    if (plan.percent) {
      var gap = actual.weightAtBuyClosePercent - plan.percent;
      planLine.hidden = false;
      planLine.innerHTML = '计划仓位 <b>' + plan.percent + '%</b>，买入后收盘仓位 <b>' +
        actual.weightAtBuyClosePercent.toFixed(2) + '%</b>，相差 <b>' + Math.abs(gap).toFixed(2) +
        ' 个百分点</b>。' + (plan.reason ? '当时记录的理由：「' + esc(plan.reason) + '」。' : '');
    } else {
      planLine.hidden = true;
    }

    // 证据按钮与只读横幅
    var buttons = [
      ['buy', '查看买入', hm(buy.i)],
      ['sell', '查看卖出', hm(sell.i)]
    ];
    html('rvEvidenceBtns', buttons.map(function (item) {
      var on = evidence === item[0];
      return '<button type="button" class="btn btn-small ' + (on ? 'btn-primary' : 'btn-ghost') +
        '" data-evidence="' + item[0] + '" aria-pressed="' + on + '">' + item[1] + ' · ' + item[2] + '</button>';
    }).join(''));
    Array.prototype.forEach.call($('rvEvidenceBtns').querySelectorAll('[data-evidence]'), function (button) {
      button.onclick = function () {
        var target = button.dataset.evidence;
        evidence = evidence === target ? null : target;
        rvHover = { index: null, y: null };
        renderReview();
      };
    });

    var banner = $('rvBanner');
    if (evidence) {
      var anchorIndex = evidence === 'buy' ? buy.i : sell.i;
      banner.hidden = false;
      text('rvBannerText', '只读证据 · 截止 ' + hm(anchorIndex) + (evidence === 'buy' ? ' 买入成交' : ' 卖出成交') +
        ' · 不改变账户与进度');
      text('rvChartNote', '只显示截止该笔成交的行情，不用之后的走势解释当时的决定。');
    } else {
      banner.hidden = true;
      text('rvChartNote', '买入与卖出都按所在 K 线的开盘价成交，图中已标出买卖点。');
    }

    var win = reviewWindow();
    rvChart.draw({
      rows: rows,
      from: win.from,
      to: win.to,
      prevCloseMills: PREV_CLOSE,
      sessionStartIndex: START,
      markers: acct.trades.map(function (trade) {
        return { index: trade.i, side: trade.side, price: trade.price };
      }),
      markerPrices: true,
      costMills: null,
      ma: maOn,
      hover: rvHover,
      anchor: evidence ? (evidence === 'buy' ? buy.i : sell.i) : null
    });
    html('rvReadout', readoutHtml(rvHover.index == null ? win.to : rvHover.index, rvHover.index != null));

    // 成交证据
    html('rvEvidenceRows', [
      { mark: 'buy', label: '买', title: hm(buy.i) + ' 买入 ' + buy.qty + ' ' + UNIT + ' · ' + price(buy.price),
        sub: '成交额 ' + money(buy.amount) + ' 元 · 成交后现金 ' + money(buy.cash) + ' 元', key: 'buy' },
      { mark: 'sell', label: '卖', title: hm(sell.i) + ' 卖出 ' + sell.qty + ' ' + UNIT + ' · ' + price(sell.price),
        sub: '成交额 ' + money(sell.amount) + ' 元 · 实现盈亏 ' + signedMoney(sell.profit) + ' 元', key: 'sell' }
    ].map(function (row) {
      return '<div class="evidence-row"><span class="evidence-mark ' + row.mark + '">' + row.label + '</span>' +
        '<span class="evidence-main"><b class="num">' + row.title + '</b><span>' + row.sub + '</span></span>' +
        '<button type="button" class="btn btn-ghost btn-small" data-focus="' + row.key + '">' +
        (row.key === 'buy' ? '查看买入' : '查看卖出') + '</button></div>';
    }).join('') +
      '<p class="evidence-note">持仓变化：0 → ' + buy.qty + ' ' + UNIT + ' → 0；现金 ' +
      money(PRINCIPAL) + ' → ' + money(buy.cash) + ' → ' + money(sell.cash) + ' 元。</p>');
    Array.prototype.forEach.call($('rvEvidenceRows').querySelectorAll('[data-focus]'), function (button) {
      button.onclick = function () {
        evidence = button.dataset.focus;
        rvHover = { index: null, y: null };
        renderReview();
        $('rvBanner').scrollIntoView({ block: 'nearest' });
      };
    });

    // 计划与实际
    var compare = [];
    if (plan.percent) {
      compare.push(['计划仓位', plan.percent + '%（约 ' + money(PRINCIPAL * plan.percent / 100) + ' 元）', '']);
      compare.push(['按计划可买', data.planQty + ' ' + UNIT + '（按 ' + price(buy.price) + ' 向下取整）', '']);
      compare.push(['实际买入', buy.qty + ' ' + UNIT + ' · ' + money(buy.amount) + ' 元', '']);
      compare.push(['买入金额占初始本金', actual.buyWeightPercent.toFixed(2) + '%', '']);
      compare.push(['买入那根收盘仓位', actual.weightAtBuyClosePercent.toFixed(2) + '%',
        '与计划相差 ' + Math.abs(actual.weightAtBuyClosePercent - plan.percent).toFixed(2) + ' 个百分点']);
    } else {
      compare.push(['实际买入', buy.qty + ' ' + UNIT + ' · ' + money(buy.amount) + ' 元', '']);
      compare.push(['买入金额占初始本金', actual.buyWeightPercent.toFixed(2) + '%', '']);
      compare.push(['买入那根收盘仓位', actual.weightAtBuyClosePercent.toFixed(2) + '%', '']);
    }
    html('rvCompare', (plan.percent ? '' : '<p class="compare-empty">未记录计划，只展示事实，不评价执行偏差。</p>') +
      '<div class="compare-rows">' + compare.map(function (row) {
        return '<div class="compare-row"><span>' + row[0] + '</span><span><b class="num">' + row[1] + '</b>' +
          (row[2] ? '<span class="delta"> ' + row[2] + '</span>' : '') + '</span></div>';
      }).join('') + '</div>');

    // 试算
    text('rvTrialFixed', '固定：' + hm(buy.i) + ' 买入价 ' + price(buy.price) + '，' + hm(sell.i) + ' 卖出价 ' +
      price(sell.price) + '，持有 ' + actual.heldBars + ' 根。');
    $('rvPlanBtn').disabled = !data.planQty;
    $('rvActualBtn').disabled = trialQty === buy.qty;
    var trialNote;
    if (!data.planQty) trialNote = '未记录计划，「按计划试算」不可用；可以直接输入股数试算。';
    else if (trialQty === buy.qty) trialNote = '当前与实际数量相同。点「按计划试算」按计划预算 ' +
      money(PRINCIPAL * plan.percent / 100) + ' 元换算成 ' + data.planQty + ' ' + UNIT + '。';
    else trialNote = '只改变买入股数，成交时点与价格不变。';
    text('rvTrialNote', trialNote);

    var trial = data.trial;
    var rowsHtml = [
      ['买入金额', money(actual.buyAmountMills) + ' 元', trial ? money(trial.buyAmountMills) + ' 元' : '—',
        trial ? signedMoney(trial.buyAmountMills - actual.buyAmountMills) + ' 元' : '—'],
      ['占初始本金', actual.buyWeightPercent.toFixed(2) + '%', trial ? trial.buyWeightPercent.toFixed(2) + '%' : '—',
        trial ? points(trial.buyWeightPercent - actual.buyWeightPercent) + ' 个百分点' : '—'],
      ['买入那根收盘仓位', actual.weightAtBuyClosePercent.toFixed(2) + '%',
        trial ? trial.weightAtBuyClosePercent.toFixed(2) + '%' : '—',
        trial ? points(trial.weightAtBuyClosePercent - actual.weightAtBuyClosePercent) + ' 个百分点' : '—'],
      ['最深收盘浮盈亏', signedMoney(actual.minClosePnlMills) + ' 元',
        trial ? signedMoney(trial.minClosePnlMills) + ' 元' : '—',
        trial ? lossDiff(actual.minClosePnlMills, trial.minClosePnlMills) : '—'],
      ['清仓收益', signedMoney(actual.realizedMills) + ' 元', trial ? signedMoney(trial.realizedMills) + ' 元' : '—',
        trial ? signedMoney(trial.realizedMills - actual.realizedMills) + ' 元' : '—']
    ];
    html('rvTrialTable', '<table><thead><tr><th>指标</th><th>实际 ' + buy.qty + ' ' + UNIT + '</th><th>试算 ' +
      (trialQty ? trialQty + ' ' + UNIT : '—') + '</th><th>试算 − 实际</th></tr></thead><tbody>' +
      rowsHtml.map(function (row) {
        return '<tr><td data-title="指标">' + row[0] + '</td>' +
          '<td data-title="实际 ' + buy.qty + ' ' + UNIT + '" class="trial-actual">' + row[1] + '</td>' +
          '<td data-title="试算">' + row[2] + '</td>' +
          '<td data-title="试算 − 实际" class="trial-diff">' + row[3] + '</td></tr>';
      }).join('') + '</tbody></table>');
  }

  function lossDiff(actualMills, trialMills) {
    var delta = trialMills - actualMills;
    if (delta === 0) return '相同';
    return delta > 0 ? '浮亏少 ' + money(delta) + ' 元' : '浮亏多 ' + money(-delta) + ' 元';
  }

  function setView(next) {
    if (next === 'review' && !cleared()) return;
    closeSheet();
    if (next === 'review' && trialQty === null) {
      trialQty = buyFill().qty;
      setInput($('rvQty'), String(trialQty));
    }
    view = next;
    evidence = null;
    rvHover = { index: null, y: null };
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  // ------------------------------------------------------------ 动作
  function step() {
    if (ended()) return;
    engine.advance(1);
    hover = { index: null, y: null };
    render();
  }

  function submitOrder() {
    if (!canBuy() && !canSell()) {
      if (cleared()) setView('review');
      else $('restartDialog').showModal();
      return;
    }
    var error = validate();
    if (error) { renderTicket(); return; }
    var qty = side === 'sell' ? position().qty : parseQty($('qty').value);
    var before = acct.i;
    try {
      var trade = engine.order(0, side, qty);
      receipt = { kind: side, trade: trade };
      if (side === 'buy') side = 'sell';
      else side = 'buy';
    } catch (failure) {
      if (acct.i !== before) {
        var open = rows[acct.i][1][0];
        receipt = {
          kind: 'reject',
          advanced: true,
          title: '跳空导致资金不足',
          index: acct.i,
          price: open,
          needed: qty * open,
          cash: acct.cash
        };
      } else {
        receipt = { kind: 'reject', advanced: false, title: '委托未成交', message: failure.message };
      }
    }
    hover = { index: null, y: null };
    render();
  }

  function setSide(next) {
    side = next;
    if (next === 'sell') setInput($('qty'), String(position().qty));
    render();
  }

  function changeQty(next) {
    var limit = maxBuy();
    var value = Math.max(0, Math.min(limit, next));
    setInput($('qty'), String(value));
    renderTicket();
  }

  function readPlan() {
    var raw = $('planPercent').value.replace(/[^\d]/g, '').slice(0, 3);
    setInput($('planPercent'), raw);
    var value = raw === '' ? null : Number(raw);
    if (value !== null && (value < 1 || value > 100)) value = null;
    plan.percent = value;
    plan.reason = $('planReason').value.trim();
    renderTicket();
  }

  function openSheet(wantedSide) {
    if (wantedSide) setSide(wantedSide);
    $('colSide').classList.add('open');
    $('sheetBackdrop').hidden = false;
  }

  function closeSheet() {
    $('colSide').classList.remove('open');
    $('sheetBackdrop').hidden = true;
  }

  function focusTicket() {
    if (window.matchMedia('(max-width: 860px)').matches) {
      openSheet(side);
    } else {
      $('ticket').scrollIntoView({ block: 'nearest' });
    }
  }

  // ------------------------------------------------------------ 图表实例
  var chart = window.FinSeedChart.create($('chart'), {
    onHover: function (index, point) {
      hover = index == null ? { index: null, y: null } : { index: index, y: point.y };
      renderChart();
      renderReadout();
    }
  });

  var rvChart = window.FinSeedChart.create($('rvChart'), {
    onHover: function (index, point) {
      rvHover = index == null ? { index: null, y: null } : { index: index, y: point.y };
      renderReview();
    }
  });

  // ------------------------------------------------------------ 渲染入口
  function render() {
    syncView();
    renderHeader();
    renderInstrument();
    renderChart();
    renderReadout();
    renderControls();
    renderTicket();
    renderLedger();
    renderMobileBar();
    renderReview();
  }

  // ------------------------------------------------------------ 事件
  $('btnStep').addEventListener('click', step);

  $('ticket').addEventListener('submit', function (event) {
    event.preventDefault();
    submitOrder();
  });

  $('sideBuy').addEventListener('click', function () { setSide('buy'); });
  $('sideSell').addEventListener('click', function () { setSide('sell'); });

  $('qty').addEventListener('input', function () {
    var clean = $('qty').value.replace(/[^\d]/g, '').slice(0, 9);
    setInput($('qty'), clean);
    renderTicket();
  });
  $('qty').addEventListener('focus', function () { $('qty').select(); });
  $('qtyDec').addEventListener('click', function () { changeQty(parseQty($('qty').value) - 1); });
  $('qtyInc').addEventListener('click', function () { changeQty(parseQty($('qty').value) + 1); });
  Array.prototype.forEach.call($('chips').querySelectorAll('button'), function (chip) {
    chip.addEventListener('click', function () {
      var ratio = chip.dataset.chip;
      if (ratio === '10') changeQty(10);
      else changeQty(Math.floor(maxBuy() * Number(ratio)));
    });
  });

  $('planToggle').addEventListener('click', function () {
    planOpen = !planOpen;
    renderTicket();
  });
  $('planPercent').addEventListener('input', readPlan);
  $('planReason').addEventListener('input', readPlan);

  Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (button) {
    button.addEventListener('click', function () {
      ledgerTab = button.dataset.tab;
      renderLedger();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-window]'), function (button) {
    button.addEventListener('click', function () {
      windowMode = button.dataset.window;
      hover = { index: null, y: null };
      renderChart();
      renderReadout();
      renderControls();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-ma]'), function (button) {
    button.addEventListener('click', function () {
      maOn[button.dataset.ma] = !maOn[button.dataset.ma];
      renderChart();
      renderReadout();
      renderControls();
    });
  });

  Array.prototype.forEach.call($('viewSwitch').querySelectorAll('button'), function (button) {
    button.addEventListener('click', function () { setView(button.dataset.view); });
  });

  $('btnRules').addEventListener('click', function () { $('rulesDialog').showModal(); });
  $('btnRestart').addEventListener('click', function () { $('restartDialog').showModal(); });
  $('restartDialog').addEventListener('close', function () {
    if ($('restartDialog').returnValue === 'restart') newSession();
  });

  $('rvBack').addEventListener('click', function () { setView('practice'); });
  $('rvNew').addEventListener('click', function () { newSession(); });
  $('rvExitEvidence').addEventListener('click', function () {
    evidence = null;
    rvHover = { index: null, y: null };
    renderReview();
  });
  $('rvQty').addEventListener('input', function () {
    var clean = $('rvQty').value.replace(/[^\d]/g, '').slice(0, 9);
    setInput($('rvQty'), clean);
    var value = parseQty(clean);
    trialQty = value > 0 ? value : null;
    renderReview();
  });
  $('rvPlanBtn').addEventListener('click', function () {
    var data = reviewData();
    if (!data.planQty) return;
    trialQty = data.planQty;
    setInput($('rvQty'), String(trialQty));
    renderReview();
  });
  $('rvActualBtn').addEventListener('click', function () {
    trialQty = buyFill().qty;
    setInput($('rvQty'), String(trialQty));
    renderReview();
  });

  $('mBuy').addEventListener('click', function () { openSheet('buy'); });
  $('mSell').addEventListener('click', function () { openSheet('sell'); });
  $('btnCloseSheet').addEventListener('click', closeSheet);
  $('sheetBackdrop').addEventListener('click', closeSheet);

  document.addEventListener('keydown', function (event) {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') { closeSheet(); return; }
    if (view !== 'practice') return;
    if (event.target && event.target.matches('input, textarea, select')) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      step();
    }
  });

  window.addEventListener('resize', function () {
    renderChart();
    if (view === 'review') renderReview();
    if (ledgerTab === 'equity') drawEquity();
  });

  newSession();
})();
