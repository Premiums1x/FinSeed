(() => {
  'use strict';

  const rows = window.FINSEED_ROWS;
  const STORAGE_KEY = 'finseed.kimi-v1.session';
  const PRINCIPAL = 100000000;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const appView = $('#app-view');
  const modalLayer = $('#modal-layer');
  const welcome = $('#welcome');
  const shell = $('#app-shell');
  const moneyFormatter = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const integerFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });

  let engine;
  let view = 'practice';
  let started = false;
  let actions = [];
  let rounds = [];
  let activePlan = null;
  let selectedRoundId = null;
  let playTimer = null;
  let toastTimer = null;
  let resizeObserver = null;
  let lastFocused = null;
  const ui = { side: 'buy', qty: 10, range: 60, speed: 1, hoverIndex: null, ratio: 1, reviewFocus: null };

  function icon(name, className = '') {
    return `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function escapeHtml(value = '') {
    return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
  }

  function numeric(value) { return value / 1000; }
  function number(value) { return moneyFormatter.format(numeric(value)); }
  function money(value, signed = false) {
    const amount = numeric(value);
    const prefix = amount < 0 ? '-' : signed && amount > 0 ? '+' : '';
    return `${prefix}¥${moneyFormatter.format(Math.abs(amount))}`;
  }
  function pct(value, signed = true) {
    if (!Number.isFinite(value)) return '—';
    const numberValue = value * 100;
    const prefix = numberValue > 0 && signed ? '+' : '';
    return `${prefix}${numberValue.toFixed(2)}%`;
  }
  function tone(value) { return value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral'; }
  function datePart(time) { return time.slice(0, 10).replaceAll('-', '.'); }
  function shortDate(time) { return time.slice(5, 10).replace('-', '.'); }
  function timePart(time) { return time.slice(11); }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function isComplete(round) { return Number.isInteger(round.endTrade); }
  function completedRounds() { return rounds.filter(isComplete); }
  function openRound() { return rounds.find(round => !isComplete(round)); }
  function currentPrice() { return rows[engine.account.i][1][3]; }
  function currentPlan() { return openRound()?.plan || activePlan; }
  function atEnd() { return engine.account.i >= rows.length - 1; }

  function populateDateSelect(select, selectedIndex = 0) {
    const dates = [];
    let previous = '';
    rows.forEach((row, index) => {
      const date = row[0].slice(0, 10);
      if (date !== previous && index < rows.length - 1) {
        dates.push({ date, index });
        previous = date;
      }
    });
    select.innerHTML = dates.map((item, index) => `<option value="${item.index}" ${item.index === selectedIndex ? 'selected' : ''}>${item.date.replaceAll('-', '.')} · ${index === 0 ? '第一段练习' : `历史第 ${index + 1} 段`}</option>`).join('');
  }

  function resetModel(startIndex = 0) {
    stopPlayback();
    engine = createReplay(rows, startIndex, PRINCIPAL);
    actions = [];
    rounds = [];
    activePlan = null;
    selectedRoundId = null;
    Object.assign(ui, { side: 'buy', qty: 10, range: 60, speed: 1, hoverIndex: null, ratio: 1, reviewFocus: null });
  }

  function saveSession() {
    if (!started) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, start: engine.account.start, actions, rounds, activePlan }));
    } catch (_) {
      // The prototype remains fully usable when storage is unavailable.
    }
  }

  function restoreSession() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!saved || saved.version !== 1 || !Number.isInteger(saved.start) || !Array.isArray(saved.actions)) return false;
      resetModel(saved.start);
      for (const action of saved.actions) {
        if (action.a === 'advance') engine.advance(action.n);
        if (action.a === 'order') {
          try { engine.order(0, action.side, action.qty); } catch (_) { /* Preserve consumed bars after a rejected order. */ }
        }
      }
      rounds = Array.isArray(saved.rounds) ? saved.rounds.filter(round => Number.isInteger(round.startTrade)) : [];
      activePlan = saved.activePlan && typeof saved.activePlan === 'object' ? saved.activePlan : null;
      selectedRoundId = completedRounds().at(-1)?.id ?? null;
      return true;
    } catch (_) {
      return false;
    }
  }

  function showWelcome() {
    populateDateSelect($('#start-date'), 0);
    welcome.hidden = false;
    shell.inert = true;
    document.body.style.overflow = 'hidden';
  }

  function beginSession(startIndex) {
    resetModel(startIndex);
    started = true;
    view = 'practice';
    welcome.hidden = true;
    shell.inert = false;
    document.body.style.overflow = '';
    saveSession();
    render();
    showToast('练习已开始', '先观察，再决定。未来行情不会提前出现。');
  }

  function render() {
    if (!engine) return;
    $$('.nav-item').forEach(button => button.classList.toggle('is-active', button.dataset.view === view));
    const complete = completedRounds();
    const countBadge = $('#review-count');
    countBadge.hidden = complete.length === 0;
    countBadge.textContent = complete.length;
    $('#session-context').innerHTML = `<span class="live-dot"></span>历史回放 · ${datePart(rows[engine.account.i][0])} ${timePart(rows[engine.account.i][0])}`;
    appView.innerHTML = view === 'review' ? renderReview() : view === 'learn' ? renderLearn() : renderPractice();
    if (resizeObserver) resizeObserver.disconnect();
    if (view === 'practice') {
      drawMarketChart();
      observeCanvas($('#market-chart'), drawMarketChart);
    } else if (view === 'review' && complete.length) {
      drawReviewChart();
      updateScenario();
      observeCanvas($('#review-chart'), () => { drawReviewChart(); drawComparisonChart(); });
    }
  }

  function renderPractice() {
    const account = engine.account;
    const totals = engine.totals();
    const position = account.pos[0];
    const price = currentPrice();
    const previousPrice = account.i > account.start ? rows[account.i - 1][1][3] : rows[account.i][1][0];
    const priceChange = previousPrice ? (price - previousPrice) / previousPrice : 0;
    const maxBuy = Math.floor(account.cash / price);
    const plan = currentPlan();
    const latestComplete = completedRounds().at(-1);
    const open = openRound();
    const revealed = account.i - account.start + 1;
    const progress = revealed / (rows.length - account.start) * 100;
    const end = atEnd();

    return `
      <section class="practice-page">
        <div class="page-heading">
          <div><p class="eyebrow">DECISION PRACTICE · 5 MIN</p><h1>这一刻，你会怎么做？</h1><p>不必猜对每一次涨跌。先观察，再做出你能解释的决定。</p></div>
          <div class="heading-actions"><button class="primary-button mobile-trade-button" data-action="go-trade">去交易${icon('arrow')}</button><button class="ghost-button" data-action="open-plan" aria-label="写下或查看投资计划">${icon('edit')}<span>${plan ? '查看投资计划' : '写下投资计划'}</span><span class="pill">可选</span></button></div>
        </div>
        <div class="account-strip" aria-label="模拟账户概览">
          <div class="account-metric"><span class="metric-label">总资产 ${icon('wallet')}</span><strong><span class="currency">¥</span>${number(totals.total)}</strong><small>初始资金 ¥100,000.00</small></div>
          <div class="account-metric"><span class="metric-label">可用资金</span><strong><span class="currency">¥</span>${number(account.cash)}</strong><small>仅用于本次虚拟练习</small></div>
          <div class="account-metric"><span class="metric-label">持仓市值</span><strong><span class="currency">¥</span>${number(totals.value)}</strong><small>${integerFormatter.format(position.qty)} 股 · 按最新收盘价估值</small></div>
          <div class="account-metric"><span class="metric-label">累计收益 <span class="metric-aside ${tone(totals.pnl)}">${pct(totals.pnl / PRINCIPAL)}</span></span><strong class="${tone(totals.pnl)}">${totals.pnl === 0 ? '¥0.00' : money(totals.pnl, true)}</strong><small>${account.trades.length ? `已提交 ${account.trades.length} 笔成交委托` : '第一笔决定，从观察开始'}</small></div>
        </div>
        <div class="workspace-grid">
          <div class="market-column">
            <article class="card market-card">
              <div class="instrument-bar">
                <div class="instrument-name"><span class="stock-avatar">茅</span><div><h2>贵州茅台<span>600519 · SH</span></h2><p>真实历史行情 · 5 分钟 K 线 · 不含未来数据</p></div></div>
                <div class="quote"><strong>${number(price)}</strong><span class="${tone(price - previousPrice)}">${priceChange >= 0 ? '+' : ''}${number(price - previousPrice)} &nbsp; ${pct(priceChange)}</span></div>
              </div>
              <div class="chart-toolbar">
                <div class="chart-legend"><span class="candle-legend"><i></i>5 分 K</span><span><i></i>MA5</span><span><i></i>MA20</span></div>
                <div class="chart-ranges" aria-label="图表显示范围">${[30, 60, 120].map(range => `<button data-action="set-range" data-range="${range}" class="${ui.range === range ? 'is-active' : ''}" aria-pressed="${ui.range === range}">${range}</button>`).join('')}</div>
              </div>
              <div class="chart-wrap"><canvas id="market-chart" class="market-chart" tabindex="0" aria-label="贵州茅台已揭示的 5 分钟 K 线图。移动鼠标或触摸可查看单根行情。"></canvas></div>
              <div class="chart-caption"><span>${icon('info')}订单在下一根 K 线开盘时成交，而非当前价</span><span>鼠标移动查看单根行情 · 红涨绿跌</span></div>
              <div class="playback-bar">
                <div class="time-display"><strong>${datePart(rows[account.i][0])} &nbsp; ${timePart(rows[account.i][0])}</strong><span>已揭示 ${integerFormatter.format(revealed)} 根 / 全程 ${integerFormatter.format(rows.length - account.start)} 根</span></div>
                <div class="playback-controls">
                  <button class="play-button" data-action="toggle-play" ${end ? 'disabled' : ''} aria-label="${playTimer ? '暂停行情' : '连续播放行情'}">${icon(playTimer ? 'pause' : 'play')}</button>
                  <button class="step-button" data-action="advance" data-n="1" ${end ? 'disabled' : ''}>推进 1 根</button>
                  <button class="step-button" data-action="advance" data-n="5" ${end ? 'disabled' : ''}>推进 5 根</button>
                  <select class="speed-select" id="speed-select" aria-label="播放速度"><option value="1" ${ui.speed === 1 ? 'selected' : ''}>1×</option><option value="2" ${ui.speed === 2 ? 'selected' : ''}>2×</option></select>
                </div>
                <div class="playback-status"><strong>${progress.toFixed(1)}%</strong><span>${end ? '本段行情已结束' : playTimer ? '行情正在推进' : '按你的节奏来'}</span></div>
              </div>
            </article>
            ${renderActivity()}
            ${latestComplete && !open ? `<div class="review-cta"><div><strong>第 ${latestComplete.id} 颗种子已结果</strong><p>收益只是答案之一，过程里还有值得看见的东西。</p></div><button class="primary-button" data-action="open-latest-review">查看本次复盘${icon('arrow')}</button></div>` : ''}
            ${open ? `<div class="review-cta"><div><strong>${end ? '行情已结束，仍有持仓' : '这颗种子还在生长'}</strong><p>${end ? '没有下一根 K 线可供成交，本段无法完成清仓。' : '完成一次买入并清仓后，就能回看完整的决策过程。'}</p></div>${end ? `<button class="ghost-button" data-action="new-session">换一段练习</button>` : `<button class="primary-button" data-action="go-close-position">去清仓${icon('arrow')}</button>`}</div>` : ''}
          </div>
          <aside class="decision-column" aria-label="投资决定面板">
            ${renderPlanCard(plan)}
            ${renderTradeCard(maxBuy, end)}
            ${renderPositionCard(position, totals)}
          </aside>
        </div>
      </section>`;
  }

  function renderPlanCard(plan) {
    if (!plan) return `<article class="card plan-card"><div class="card-heading"><div><h3>投资计划</h3><p>OPTIONAL · 给未来的自己</p></div>${icon('seed')}</div><p class="plan-intro">买入前留一句话。复盘时，它会帮你看见“原本想的”和“实际做的”有什么不一样。</p><button class="plan-empty-button" data-action="open-plan">＋ 写下买入理由与预期</button></article>`;
    const target = targetLabel(plan.target);
    return `<article class="card plan-card has-plan"><div class="card-heading"><div><h3>给未来的自己</h3><p>计划已保存 · 复盘时对照</p></div><span class="pill warm">已种下</span></div><p class="plan-reason">“${escapeHtml(plan.reason)}”</p><div class="plan-tags"><span class="pill">目标 · ${target}</span><span class="pill">可接受回撤 ${Number(plan.risk) * 100}%</span></div>${plan.note ? `<p class="plan-note">${escapeHtml(plan.note)}</p>` : ''}<div class="plan-footer"><span>${datePart(plan.savedAt)} ${timePart(plan.savedAt)}</span><button class="inline-link" data-action="open-plan">修改计划</button></div></article>`;
  }

  function renderTradeCard(maxBuy, end) {
    const position = engine.account.pos[0];
    const side = ui.side;
    const qty = Number.isFinite(ui.qty) ? ui.qty : 0;
    const estimate = currentPrice() * Math.max(0, qty);
    const chips = side === 'buy' ? [['10', '10 股'], ['50', '50 股'], ['100', '100 股'], ['max', '全部资金']] : [['10', '10 股'], ['50', '50 股'], ['half', '半仓'], ['all', '全部']];
    return `<article class="card trade-card">
      <div class="trade-tabs" role="tablist" aria-label="交易方向"><button class="trade-tab ${side === 'buy' ? 'is-active' : ''}" data-action="set-side" data-side="buy" role="tab" aria-selected="${side === 'buy'}">买入</button><button class="trade-tab ${side === 'sell' ? 'is-active' : ''}" data-action="set-side" data-side="sell" role="tab" aria-selected="${side === 'sell'}">卖出</button></div>
      <div class="trade-body">
        <div class="field-label"><span>${side === 'buy' ? '买入数量' : '卖出数量'}（整数股）</span><button data-action="${side === 'buy' ? 'set-max-buy' : 'set-all-sell'}">${side === 'buy' ? `最多约 ${integerFormatter.format(maxBuy)} 股` : `可卖 ${integerFormatter.format(position.qty)} 股`}</button></div>
        <div class="quantity-stepper"><button data-action="step-qty" data-delta="-1" aria-label="减少 1 股">${icon('minus')}</button><input id="qty-input" type="number" inputmode="numeric" min="1" step="1" value="${Math.max(0, qty)}" aria-label="交易数量，整数股"><button data-action="step-qty" data-delta="1" aria-label="增加 1 股">${icon('plus')}</button></div>
        <div class="quick-quantities">${chips.map(([value, label]) => `<button data-action="qty-preset" data-value="${value}">${label}</button>`).join('')}</div>
        <div class="order-estimate"><div class="estimate-row"><span>当前参考价</span><strong>${money(currentPrice())}</strong></div><div class="estimate-row"><span>${side === 'buy' ? '预计占用资金' : '预计卖出金额'}</span><strong class="emphasis">${money(estimate)}</strong></div></div>
        <button class="trade-submit ${side}" data-action="open-order" ${end ? 'disabled' : ''}>${end ? '本段行情已结束' : `提交${side === 'buy' ? '买入' : '卖出'}委托`}</button>
        <p class="trade-hint">${icon('info')}提交后推进一根 K 线，并按其开盘价成交。暂不计手续费、税费与滑点。</p>
      </div>
    </article>`;
  }

  function renderPositionCard(position, totals) {
    if (!position.qty) return `<article class="card position-card"><div class="card-heading"><div><h3>当前持仓</h3><p>POSITION</p></div><span class="pill">空仓</span></div><div class="position-empty"><div class="empty-seed">${icon('seed')}</div><p>还没有持仓。你可以继续观察，<br>也可以从一笔小额练习开始。</p></div></article>`;
    const openPnl = totals.open;
    const returnRate = position.cost ? openPnl / position.cost : 0;
    const allocation = totals.total ? totals.value / totals.total * 100 : 0;
    return `<article class="card position-card"><div class="card-heading"><div><h3>当前持仓</h3><p>贵州茅台 · 600519</p></div><span class="pill warm">持有中</span></div><div class="position-main"><strong>${integerFormatter.format(position.qty)}<small>股</small></strong><div class="position-pnl"><strong class="${tone(openPnl)}">${money(openPnl, true)}</strong><span class="${tone(openPnl)}">${pct(returnRate)}</span></div></div><div class="position-grid"><div><span>平均成本</span><strong>${money(position.cost / position.qty)}</strong></div><div><span>持仓市值</span><strong>${money(totals.value)}</strong></div></div><div class="allocation"><i style="width:${clamp(allocation, 0, 100)}%"></i><b></b></div><div class="allocation-label"><span>持仓 ${allocation.toFixed(1)}%</span><span>现金 ${(100 - allocation).toFixed(1)}%</span></div></article>`;
  }

  function renderActivity() {
    const trades = engine.account.trades;
    let content;
    if (!trades.length) {
      content = `<div class="activity-empty">${icon('history')}<div><strong>你的决定会留在这里</strong><p>每一笔成交的时间、价格、数量都会成为复盘材料。</p></div></div>`;
    } else {
      content = `<div class="activity-list">${trades.slice(-4).reverse().map(trade => `<div class="activity-item"><div class="activity-time">${shortDate(rows[trade.i][0])}<span>${timePart(rows[trade.i][0])}</span></div><span class="activity-dot ${trade.side}">${trade.side === 'buy' ? '买' : '卖'}</span><div class="activity-detail"><strong>${trade.side === 'buy' ? '买入' : '卖出'} ${integerFormatter.format(trade.qty)} 股</strong><span>成交价 ${money(trade.price)} · ${money(trade.amount)}</span></div><div class="activity-profit ${trade.profit === null ? 'neutral' : tone(trade.profit)}">${trade.profit === null ? '已成交' : money(trade.profit, true)}</div></div>`).join('')}</div>`;
    }
    return `<article class="card activity-card"><div class="card-heading"><div><h3>决策足迹</h3><p>只记录真实成交，不替你做评价</p></div><span class="pill">${trades.length} 笔</span></div>${content}</article>`;
  }

  function advance(n, fromPlayback = false) {
    if (!engine || atEnd()) {
      stopPlayback();
      if (!fromPlayback) showToast('本段行情已结束', '可以清仓后查看复盘，或换一段历史行情。');
      else render();
      return;
    }
    const before = engine.account.i;
    engine.advance(n);
    actions.push({ a: 'advance', n: engine.account.i - before });
    ui.hoverIndex = null;
    if (atEnd()) stopPlayback();
    saveSession();
    render();
  }

  function startPlayback() {
    if (atEnd()) return;
    clearInterval(playTimer);
    playTimer = setInterval(() => advance(1, true), ui.speed === 2 ? 320 : 650);
  }

  function stopPlayback() {
    if (playTimer) clearInterval(playTimer);
    playTimer = null;
  }

  function pauseForModal() {
    const wasPlaying = Boolean(playTimer);
    stopPlayback();
    if (wasPlaying) render();
  }

  function executeOrder() {
    const side = ui.side;
    const qty = Math.trunc(ui.qty);
    const beforeIndex = engine.account.i;
    const previousQty = engine.account.pos[0].qty;
    let trade;
    try {
      trade = engine.order(0, side, qty);
    } catch (error) {
      if (engine.account.i !== beforeIndex) actions.push({ a: 'order', side, qty });
      saveSession();
      closeModal();
      render();
      showToast('委托未成交', error.message, true);
      return;
    }
    actions.push({ a: 'order', side, qty });
    if (side === 'buy' && previousQty === 0) {
      const round = { id: rounds.length + 1, startTrade: engine.account.trades.length - 1, endTrade: null, plan: activePlan ? structuredClone(activePlan) : null };
      rounds.push(round);
      activePlan = null;
    }
    const active = openRound();
    if (side === 'sell' && previousQty > 0 && engine.account.pos[0].qty === 0 && active) {
      active.endTrade = engine.account.trades.length - 1;
      selectedRoundId = active.id;
    }
    closeModal();
    saveSession();
    render();
    if (side === 'sell' && engine.account.pos[0].qty === 0) {
      showToast('一颗种子结果了', `已按 ${timePart(rows[trade.i][0])} 开盘价 ${money(trade.price)} 清仓。`, false, '查看复盘', () => {
        selectedRoundId = active?.id ?? completedRounds().at(-1)?.id;
        navigate('review');
      });
    } else {
      showToast(`${side === 'buy' ? '买入' : '卖出'}已成交`, `${timePart(rows[trade.i][0])} · ${integerFormatter.format(trade.qty)} 股 · ${money(trade.price)}`);
    }
  }

  function openOrder() {
    const qty = Number(ui.qty);
    const side = ui.side;
    const position = engine.account.pos[0];
    if (!Number.isSafeInteger(qty) || qty < 1) return showToast('数量需要是正整数', '请输入至少 1 股，不支持小数股。', true);
    if (side === 'sell' && qty > position.qty) return showToast('可卖数量不足', `当前持有 ${integerFormatter.format(position.qty)} 股，请调整卖出数量。`, true);
    if (side === 'buy' && qty > Math.floor(engine.account.cash / currentPrice())) return showToast('当前可用资金不足', `按当前参考价最多可买 ${integerFormatter.format(Math.floor(engine.account.cash / currentPrice()))} 股。下一根开盘价变化也可能导致委托失败。`, true);
    pauseForModal();
    const amount = currentPrice() * qty;
    openModal('确认这笔决定', '委托确认后，将自动推进到下一根 5 分钟 K 线。', `<div class="order-ticket"><div class="order-ticket-side"><strong class="${side}">${side === 'buy' ? '买入' : '卖出'} · 贵州茅台</strong><span>${integerFormatter.format(qty)} 股</span></div><dl><div><dt>当前参考价</dt><dd>${money(currentPrice())}</dd></div><div><dt>按参考价估算</dt><dd>${money(amount)}</dd></div><div><dt>实际成交价</dt><dd>下一根 K 线开盘价</dd></div></dl></div><div class="execution-note">${icon('info')}<p>下一根尚未揭示，因此现在无法知道成交价。若下一根开盘上涨导致资金不足，委托将不会成交。</p></div><div class="modal-actions"><button class="ghost-button" data-action="close-modal">再想想</button><button class="primary-button" data-action="confirm-order">确认并推进一根${icon('arrow')}</button></div>`);
  }

  function choice(name, value, label, current) {
    return `<label class="choice-chip"><input type="radio" name="${name}" value="${value}" ${String(value) === String(current) ? 'checked' : ''}><span>${label}</span></label>`;
  }

  function openPlan() {
    pauseForModal();
    const plan = currentPlan() || { reason: '趋势转强', target: '0.02', risk: '0.05', note: '' };
    openModal('给未来的自己留句话', '计划是可选的。它不是预测作业，而是一次决策快照。', `<form id="plan-form"><div class="form-field"><span>为什么考虑买入？</span><div class="choice-grid">${['趋势转强', '低位布局', '长期看好', '观察学习', '其他'].map(reason => choice('reason', reason, reason, plan.reason)).join('')}</div></div><div class="form-field"><span>这次期待什么？</span><div class="choice-grid">${choice('target', 'experience', '体验完整流程', plan.target)}${choice('target', '0.02', '收益达到 2%', plan.target)}${choice('target', '0.05', '收益达到 5%', plan.target)}</div></div><div class="form-field"><span>最多能接受多大回撤？</span><div class="choice-grid">${['0.02', '0.05', '0.1'].map(risk => choice('risk', risk, `${Number(risk) * 100}%`, plan.risk)).join('')}</div></div><div class="form-field"><label for="plan-note">想对复盘时的自己说什么？<small>可选 · 最多 200 字</small></label><textarea id="plan-note" name="note" maxlength="200" placeholder="例如：不要因为一根阴线就慌着卖出，先回到买入理由。">${escapeHtml(plan.note)}</textarea></div><p class="form-footnote">计划只保存在本机，用于本次练习与复盘，不构成投资建议。</p><div class="modal-actions"><button type="button" class="ghost-button" data-action="close-modal">直接练习</button><button type="submit" class="primary-button">保存投资计划${icon('check')}</button></div></form>`, true);
  }

  function savePlan(form) {
    const data = new FormData(form);
    const plan = { reason: data.get('reason') || '观察学习', target: data.get('target') || 'experience', risk: data.get('risk') || '0.05', note: String(data.get('note') || '').trim(), savedAt: rows[engine.account.i][0] };
    const open = openRound();
    if (open) open.plan = plan;
    else activePlan = plan;
    closeModal();
    saveSession();
    render();
    showToast('计划已保存', open ? '本次复盘会与这份计划对照。' : '下一次从空仓买入时，会带上这份计划。');
  }

  function targetLabel(target) {
    return target === 'experience' ? '体验完整流程' : `收益达到 ${Number(target) * 100}%`;
  }

  function openNewSession() {
    pauseForModal();
    const currentDate = rows[engine.account.i][0].slice(0, 10);
    const currentStart = rows.findIndex(row => row[0].startsWith(currentDate));
    openModal('换一段历史行情', '新的练习会重新拥有 ¥100,000 虚拟资金。', `<div class="form-field"><label for="new-start-date">选择新的起点日期</label><select id="new-start-date" class="review-select" style="width:100%"></select></div><div class="session-form-note">当前练习记录将被替换。本原型只保留一段进行中的练习；已完成的复盘也会随新练习重新开始。</div><div class="modal-actions"><button class="ghost-button" data-action="close-modal">继续当前练习</button><button class="primary-button" data-action="confirm-new-session">开始新练习${icon('arrow')}</button></div>`);
    populateDateSelect($('#new-start-date'), Math.max(0, currentStart));
  }

  function openRules() {
    pauseForModal();
    openModal('练习场规则', '理解规则，比追求一次好结果更重要。', `<ol class="rules-modal-list"><li><span>01</span><div><strong>只看见已经推进到的行情</strong><p>图表与指标仅使用已揭示 K 线。你可以逐根推进，也可以连续播放，但无法提前查看未来。</p></div></li><li><span>02</span><div><strong>下一根开盘价成交</strong><p>提交委托后会推进一根 K 线，并按其开盘价成交。当前收盘价只用于估算，不是承诺成交价。</p></div></li><li><span>03</span><div><strong>真实计算，不加真实风险</strong><p>初始资金 100,000 元，支持整数股，不允许透支或卖空。当前不计手续费、税费与滑点。</p></div></li><li><span>04</span><div><strong>完整买入并清仓后生成复盘</strong><p>可拆分手数买卖。持仓回到 0 股时，本轮练习完成；持仓期间的收益与波动均由行情计算。</p></div></li></ol><div class="modal-actions"><button class="primary-button" data-action="close-modal">明白了</button></div>`);
  }

  function openModal(title, subtitle, body, wide = false) {
    lastFocused = document.activeElement;
    modalLayer.innerHTML = `<section class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><div><h2 id="modal-title">${title}</h2><p>${subtitle}</p></div><button class="modal-close" data-action="close-modal" aria-label="关闭弹窗">${icon('close')}</button></div><div class="modal-body">${body}</div></section>`;
    modalLayer.hidden = false;
    shell.inert = true;
    requestAnimationFrame(() => $('.modal-close', modalLayer)?.focus());
  }

  function closeModal() {
    modalLayer.hidden = true;
    modalLayer.innerHTML = '';
    if (welcome.hidden) shell.inert = false;
    if (lastFocused?.isConnected) lastFocused.focus({ preventScroll: true });
  }

  function showToast(title, message, error = false, actionLabel = '', callback = null) {
    clearTimeout(toastTimer);
    const region = $('#toast-region');
    region.innerHTML = '';
    const toast = document.createElement('div');
    toast.className = `toast ${error ? 'error' : ''}`;
    toast.innerHTML = `${icon(error ? 'info' : 'check')}<div class="toast-copy"><strong>${escapeHtml(title)}</strong>${escapeHtml(message)}</div>`;
    if (actionLabel && callback) {
      const button = document.createElement('button');
      button.textContent = actionLabel;
      button.addEventListener('click', () => { region.innerHTML = ''; callback(); });
      toast.append(button);
    }
    region.append(toast);
    toastTimer = setTimeout(() => { if (toast.isConnected) toast.remove(); }, error ? 6500 : 5000);
  }

  function navigate(nextView) {
    stopPlayback();
    view = nextView;
    if (view === 'review') {
      const complete = completedRounds();
      if (!complete.some(round => round.id === selectedRoundId)) selectedRoundId = complete.at(-1)?.id ?? null;
      ui.ratio = 1;
      ui.reviewFocus = null;
    }
    render();
    appView.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function roundTrades(round) { return engine.account.trades.slice(round.startTrade, round.endTrade + 1); }

  function calculateRound(round, ratio = 1) {
    const trades = roundTrades(round);
    if (!trades.length) return { invalid: '本轮还没有可计算的交易。' };
    const first = trades[0];
    const startCash = first.side === 'buy' ? first.cash + first.amount : first.cash - first.amount;
    let projectedQty = 0;
    const quantities = trades.map((trade, index) => {
      if (trade.side === 'buy') {
        const quantity = ratio === 1 ? trade.qty : Math.max(1, Math.round(trade.qty * ratio));
        projectedQty += quantity;
        return quantity;
      }
      const quantity = index === trades.length - 1 ? projectedQty : Math.min(projectedQty, ratio === 1 ? trade.qty : Math.max(1, Math.round(trade.qty * ratio)));
      projectedQty -= quantity;
      return quantity;
    });
    let cash = startCash;
    let quantity = 0;
    let cost = 0;
    let cursor = 0;
    let buyAmount = 0;
    let maxDrawdown = 0;
    let maxDrawdownAmount = 0;
    let peak = startCash;
    let minOpen = 0;
    let maxOpen = 0;
    let minEquityChange = 0;
    const equity = [];
    const executed = [];
    for (let i = first.i; i <= trades.at(-1).i; i++) {
      while (cursor < trades.length && trades[cursor].i === i) {
        const trade = trades[cursor];
        const qty = quantities[cursor];
        if (qty > 0) {
          const amount = trade.price * qty;
          if (trade.side === 'buy') {
            if (amount > cash) return { invalid: `按 ${pct(ratio, false)} 仓位计算，第 ${cursor + 1} 笔买入会超出当时可用资金。请降低倍率。` };
            cash -= amount;
            quantity += qty;
            cost += amount;
            buyAmount += amount;
          } else {
            if (qty > quantity) return { invalid: '这个倍率导致中途可卖数量不足，请尝试其他倍率。' };
            const basis = qty === quantity ? cost : Math.round(cost * qty / quantity);
            cash += amount;
            quantity -= qty;
            cost -= basis;
          }
          executed.push({ ...trade, qty, amount, cash });
        }
        cursor++;
      }
      const value = quantity * rows[i][1][3];
      const total = cash + value;
      const openPnl = quantity ? value - cost : 0;
      if (quantity) {
        minOpen = Math.min(minOpen, openPnl);
        maxOpen = Math.max(maxOpen, openPnl);
      }
      peak = Math.max(peak, total);
      const drawdownAmount = peak - total;
      maxDrawdownAmount = Math.max(maxDrawdownAmount, drawdownAmount);
      if (peak > 0) maxDrawdown = Math.max(maxDrawdown, drawdownAmount / peak);
      minEquityChange = Math.min(minEquityChange, total - startCash);
      equity.push({ i, value: total, open: openPnl, quantity });
    }
    const profit = cash - startCash;
    return { invalid: null, startCash, endCash: cash, profit, returnRate: buyAmount ? profit / buyAmount : 0, buyAmount, maxDrawdown, maxDrawdownAmount, minOpen, maxOpen, minEquityChange, equity, executed, firstQty: quantities[0], holdingBars: trades.at(-1).i - first.i + 1 };
  }

  function selectedRound() {
    const complete = completedRounds();
    return complete.find(round => round.id === selectedRoundId) || complete.at(-1);
  }

  function renderReview() {
    const complete = completedRounds();
    if (!complete.length) {
      const position = engine.account.pos[0].qty;
      return `<section class="empty-page"><div class="empty-illustration"><div class="empty-seed">${icon('seed')}</div></div><p class="eyebrow">YOUR FIRST REVIEW</p><h1>${position ? '种子还在生长，先别急着下结论' : '第一份复盘，从一次完整决定开始'}</h1><p>${position ? `当前还持有 ${integerFormatter.format(position)} 股。完成清仓后，就能回看买卖点、资金波动和计划差异。` : '完成一次买入并清仓，FinSeed 会依据真实交易记录整理复盘。这里不会有虚构的 AI 点评。'}</p><button class="primary-button" data-action="nav" data-view="practice">回到练习场${icon('arrow')}</button></section>`;
    }
    const round = selectedRound();
    const stats = calculateRound(round);
    const trades = roundTrades(round);
    const plan = round.plan;
    return `<section class="review-page">
      <div class="page-heading review-heading"><div><p class="eyebrow">DECISION REVIEW · ROUND ${String(round.id).padStart(2, '0')}</p><h1>结果之外，再看一看过程。</h1><p>这份报告只依据本轮真实行情与成交记录计算。</p></div><select id="review-round-select" class="review-select" aria-label="选择复盘轮次">${complete.slice().reverse().map(item => `<option value="${item.id}" ${item.id === round.id ? 'selected' : ''}>第 ${item.id} 次完整练习</option>`).join('')}</select></div>
      <div class="review-hero"><div class="review-result"><p class="eyebrow">本次已实现收益</p><strong class="result-number ${tone(stats.profit)}">${money(stats.profit, true)}</strong><p>${stats.profit > 0 ? '这次决定带来了正收益，也值得看看承担了怎样的波动。' : stats.profit < 0 ? '结果不理想，但它已经成为一份真实的学习材料。' : '收益回到起点，过程中的决定依然值得回看。'}</p><div class="review-date">${rows[trades[0].i][0]} — ${rows[trades.at(-1).i][0]}</div></div><div class="result-emblem">${icon('seed')}<span>第 ${String(round.id).padStart(2, '0')} 颗种子 · 已结果</span></div></div>
      <div class="review-metrics"><div class="review-metric"><span>累计买入金额收益率</span><strong class="${tone(stats.profit)}">${pct(stats.returnRate)}</strong><small>净收益 ÷ 本轮累计买入金额</small></div><div class="review-metric"><span>持有期最大回撤</span><strong>${pct(stats.maxDrawdown, false)}</strong><small>总资产从期间峰值回落最多 ${money(stats.maxDrawdownAmount)}</small></div><div class="review-metric"><span>期间最大浮亏</span><strong class="${tone(stats.minOpen)}">${money(stats.minOpen)}</strong><small>持仓市值减剩余持仓成本</small></div><div class="review-metric"><span>从买入到清仓</span><strong>${stats.holdingBars} <small style="display:inline;font-size:10px">根 K 线</small></strong><small>${trades.length} 笔成交 · ${stats.executed.filter(t => t.side === 'buy').length} 次买入</small></div></div>
      <div class="review-grid"><div class="review-main">
        <article class="card review-chart-card" id="review-chart-card"><div class="card-heading review-chart-head"><div><h2>回到决定发生的地方</h2><p>点击下方的决策足迹，可在行情上定位</p></div><span class="pill">5 分钟 K 线</span></div><div class="review-chart-wrap"><canvas id="review-chart" class="market-chart" tabindex="0" aria-label="本轮持有期间及前后已揭示行情，标记真实买入和卖出位置"></canvas></div><div class="review-chart-foot"><div class="marker-legend"><span><i>买</i>买入位置</span><span><i>卖</i>卖出位置</span></div><span>仅展示当时已经揭示、可用于回看的真实行情</span></div></article>
        <article class="card timeline-card"><div class="card-heading"><div><h2>决策时间线</h2><p>成交时间与价格均来自交易引擎</p></div><span class="pill">${trades.length} 个决定</span></div><div class="decision-timeline">${trades.map((trade, index) => `<button class="decision-event" data-action="focus-trade" data-index="${trade.i}"><span class="event-time">${shortDate(rows[trade.i][0])}<span>${timePart(rows[trade.i][0])}</span></span><span class="event-marker ${trade.side}">${trade.side === 'buy' ? '买' : '卖'}</span><span class="event-copy"><strong>${trade.side === 'buy' ? '种下仓位' : trade.i === trades.at(-1).i ? '完成清仓' : '减少仓位'} · ${integerFormatter.format(trade.qty)} 股</strong><span>成交 ${money(trade.price)} · 金额 ${money(trade.amount)}</span><span class="event-focus">在行情中定位 →</span></span><span class="event-profit ${trade.profit === null ? 'neutral' : tone(trade.profit)}">${trade.profit === null ? '—' : money(trade.profit, true)}</span></button>`).join('')}</div></article>
      </div><aside class="review-side">
        ${renderPlanReview(round, stats)}
        ${renderFacts(round, stats)}
        <article class="ai-placeholder">${icon('spark')}<h3>AI 投资导师 · 尚未接入</h3><p>未来这里可以讨论你的决策习惯，并推荐针对性练习。当前版本不会伪装生成 AI 分析；上方的“事实镜子”仅是规则计算。</p><span>没有模拟 AI 结论</span></article>
      </aside></div>
      ${renderDecisionLab(round, stats)}
    </section>`;
  }

  function renderPlanReview(round, stats) {
    const plan = round.plan;
    if (!plan) return `<article class="card plan-review-card"><div class="card-heading"><div><h2>计划对照</h2><p>PLAN VS. REALITY</p></div><span class="pill">未记录</span></div><p class="plan-intro">本轮开始前没有写下计划，因此无法比较“原本想的”和“实际做的”。下次可以留一句买入理由，让复盘多一个坐标。</p><button class="ghost-button full-button" data-action="nav" data-view="practice">回到练习场</button></article>`;
    const targetMet = plan.target === 'experience' ? true : stats.returnRate >= Number(plan.target);
    const riskMet = stats.maxDrawdown <= Number(plan.risk);
    return `<article class="card plan-review-card"><div class="card-heading"><div><h2>计划对照</h2><p>当时的想法，现在的答案</p></div><span class="pill warm">已对照</span></div><div class="plan-compare"><div class="compare-row"><span>买入理由</span><div><strong>${escapeHtml(plan.reason)}</strong><p>这是你在行情继续推进前留下的真实记录。</p></div></div><div class="compare-row"><span>预期目标</span><div><strong>${targetLabel(plan.target)}</strong><p>实际累计买入金额收益率为 ${pct(stats.returnRate)}。</p><span class="compare-status ${targetMet ? 'met' : 'missed'}">${plan.target === 'experience' ? '已完成一次完整流程' : targetMet ? '达到预设目标' : '未达到预设目标'}</span></div></div><div class="compare-row"><span>风险预期</span><div><strong>可接受回撤 ${Number(plan.risk) * 100}%</strong><p>持有期实际最大回撤为 ${pct(stats.maxDrawdown, false)}。</p><span class="compare-status ${riskMet ? 'met' : 'missed'}">${riskMet ? '波动处于预设范围' : '波动超出预设范围'}</span></div></div></div>${plan.note ? `<blockquote class="original-note">“${escapeHtml(plan.note)}”<br>— 写给复盘时的自己</blockquote>` : ''}</article>`;
  }

  function renderFacts(round, stats) {
    const trades = roundTrades(round);
    const buys = trades.filter(trade => trade.side === 'buy').length;
    const sells = trades.length - buys;
    const facts = [
      round.plan ? `你在买入前记录了“${round.plan.reason}”，本次计划已保留在时间线上。` : '本轮没有投资计划，因此这里只描述交易事实，不推测你的动机。',
      stats.maxDrawdown > 0 ? `持有期总资产曾从峰值最多回落 ${money(stats.maxDrawdownAmount)}，最大回撤为 ${pct(stats.maxDrawdown, false)}。` : '按已揭示收盘价计算，持有期总资产没有跌破此前峰值。',
      `本轮共有 ${buys} 次买入、${sells} 次卖出，共 ${stats.holdingBars} 根 K 线；最终持仓为 0 股。`
    ];
    return `<article class="card facts-card"><div class="card-heading"><div><h2>事实镜子</h2><p>规则计算，不是 AI 评价</p></div>${icon('review')}</div><div class="fact-list">${facts.map((fact, index) => `<div class="fact-item"><span>${index + 1}</span><p>${escapeHtml(fact)}</p></div>`).join('')}</div></article>`;
  }

  function renderDecisionLab(round, stats) {
    return `<article class="card decision-lab"><div class="lab-header"><div class="lab-title"><span class="lab-icon">${icon('sliders')}</span><div><h2>如果当时，仓位不一样？</h2><p>锁住每次买卖的时间与成交价，只改变数量，重新计算结果与波动。</p></div></div><span class="lab-lock">${icon('check')}行情与成交时点保持不变</span></div><div class="lab-body"><div class="lab-controls"><label for="ratio-slider">调整本轮所有委托的仓位倍率</label><div class="ratio-value"><strong id="ratio-number">${Math.round(ui.ratio * 100)}</strong><span>% 原始仓位</span></div><input id="ratio-slider" class="ratio-slider" type="range" min="25" max="200" step="5" value="${Math.round(ui.ratio * 100)}" aria-label="仓位倍率"><div class="ratio-ticks"><span>25%</span><span>100%</span><span>200%</span></div><div class="ratio-presets">${[.5, 1, 1.5, 2].map(ratio => `<button data-action="ratio-preset" data-ratio="${ratio}" class="${ui.ratio === ratio ? 'is-active' : ''}">${ratio * 100}%</button>`).join('')}</div><div class="quantity-change" id="quantity-change"></div><p class="lab-note">数量按倍率四舍五入为整数股，买入至少 1 股；最后一笔卖出自动调整为全部剩余持仓。中途卖出不会超过当时持仓。若资金不足，会明确提示方案不可实现。</p></div><div class="lab-result" id="lab-result"></div></div></article>`;
  }

  function updateScenario() {
    const round = selectedRound();
    if (!round || !$('#lab-result')) return;
    const actual = calculateRound(round, 1);
    const scenario = calculateRound(round, ui.ratio);
    $('#ratio-number').textContent = Math.round(ui.ratio * 100);
    $('#ratio-slider').value = Math.round(ui.ratio * 100);
    $$('.ratio-presets button').forEach(button => button.classList.toggle('is-active', Number(button.dataset.ratio) === ui.ratio));
    const quantityChange = $('#quantity-change');
    if (scenario.invalid) {
      quantityChange.innerHTML = `<span>首笔买入数量</span><div><strong>方案不可实现</strong></div><small>请降低仓位倍率后重试。</small>`;
      $('#lab-result').innerHTML = `<div class="lab-error">${escapeHtml(scenario.invalid)}</div>`;
      return;
    }
    const firstOriginal = roundTrades(round)[0].qty;
    quantityChange.innerHTML = `<span>首笔买入数量</span><div><strong>${integerFormatter.format(firstOriginal)} 股</strong>${icon('arrow')}<strong>${integerFormatter.format(scenario.firstQty)} 股</strong></div><small>首笔成交额 ${money(scenario.executed[0]?.amount || 0)} · 最后一笔仍完成清仓</small>`;
    const delta = scenario.profit - actual.profit;
    $('#lab-result').innerHTML = `<div class="comparison-metrics"><div class="comparison-metric"><span>最终收益</span><strong class="${tone(scenario.profit)}">${money(scenario.profit, true)}</strong><small class="${tone(delta)}">较实际 ${money(delta, true)}</small></div><div class="comparison-metric"><span>最大回撤</span><strong>${pct(scenario.maxDrawdown, false)}</strong><small>实际 ${pct(actual.maxDrawdown, false)}</small></div><div class="comparison-metric"><span>最大浮亏</span><strong class="${tone(scenario.minOpen)}">${money(scenario.minOpen)}</strong><small>实际 ${money(actual.minOpen)}</small></div></div><div class="comparison-chart-wrap"><canvas id="comparison-chart" class="comparison-chart" aria-label="实际仓位与调整仓位后的总资产曲线对照"></canvas></div><div class="comparison-legend"><div><span><i></i>实际仓位</span><span><i></i>${Math.round(ui.ratio * 100)}% 仓位</span></div><span>同一时点 · 同一成交价 · 不同数量</span></div>`;
    drawComparisonChart(actual, scenario);
  }

  function renderLearn() {
    return `<section class="learn-page"><div class="learn-hero"><p class="eyebrow">A SMALL GUIDE BEFORE YOU BEGIN</p><h1>先理解自己的决定，<br>再理解复杂的市场。</h1><p>这里没有“必涨秘诀”。只有几个能帮你看懂练习过程的基本概念。</p>${icon('book')}</div><div class="learn-grid"><div class="card lesson-list">
      <details class="lesson" open><summary><span>01</span><strong>为什么我看到的成交价，和提交时不一样？</strong>${icon('chevron')}</summary><div class="lesson-content"><p>FinSeed 使用<strong>下一根 5 分钟 K 线的开盘价</strong>成交。你提交委托时，下一根还没有揭示，所以无法提前知道成交价。</p><p>这和真实交易中的“市价委托”体验更接近：当前价格只是参考，不是承诺。若下一根价格上涨导致可用资金不足，委托会失败，行情仍会继续推进。</p></div></details>
      <details class="lesson"><summary><span>02</span><strong>浮动盈亏和最终实现收益，有什么区别？</strong>${icon('chevron')}</summary><div class="lesson-content"><p>持有期间，持仓会按最新已揭示收盘价估值。市值减去剩余持仓成本，就是<strong>浮动盈亏</strong>；它会随着行情不断变化。</p><p>卖出后，卖出金额与对应持仓成本之间的差值才成为已实现收益。一次完整复盘关注的是整轮最终现金变化，而不只盯某一个瞬间。</p><div class="lesson-formula">持仓市值 = 持有股数 × 最新收盘价</div></div></details>
      <details class="lesson"><summary><span>03</span><strong>最大回撤，为什么和最终收益一样重要？</strong>${icon('chevron')}</summary><div class="lesson-content"><p>两次最终收益相同的练习，过程可能完全不同：一次平稳，一次曾大幅亏损再回升。<strong>最大回撤</strong>描述总资产从持有期内的峰值到随后低点最多回落了多少。</p><p>它不是“最坏未来”的预测，只是对已经发生过程的度量。在仓位对照实验中，你可以看到更大仓位如何同时放大结果与波动。</p><div class="lesson-formula">回撤 =（此前资产峰值 − 当前总资产）÷ 此前资产峰值</div></div></details>
      <details class="lesson"><summary><span>04</span><strong>怎样写一份对复盘有用的投资计划？</strong>${icon('chevron')}</summary><div class="lesson-content"><p>不需要写长篇研究。记录三个坐标就够了：<strong>为什么买、期待什么、能承受多大波动</strong>。如果愿意，再留一句“什么情况下我会改变决定”。</p><p>计划不是要求你机械执行，也不是预测正确率考试。它只是帮助未来的你理解：当时的依据是什么，后来有没有被短期波动带走。</p><button class="inline-link" data-action="nav" data-view="practice">回到练习场，试写一份计划 →</button></div></details>
      <details class="lesson"><summary><span>05</span><strong>仓位对照实验，能说明什么？</strong>${icon('chevron')}</summary><div class="lesson-content"><p>实验锁定每次买卖的时间与成交价，只改变数量。这样可以单独观察“仓位大小”对最终收益和持有期波动的影响，而不是重新选择买卖点。</p><p>它只是一次确定性的历史计算，不代表其他仓位在未来也会得到相同比例的结果，更不是仓位建议。</p></div></details>
    </div><aside class="guide-side"><article class="card rules-card"><h2>练习场约定</h2><ul class="rule-list"><li>${icon('check')}<span>初始虚拟资金固定为 ¥100,000</span></li><li>${icon('check')}<span>使用真实贵州茅台 5 分钟历史 K 线</span></li><li>${icon('check')}<span>支持整数股，不允许透支或卖空</span></li><li>${icon('check')}<span>当前忽略手续费、税费与滑点</span></li><li>${icon('check')}<span>所有资产和复盘结果都由引擎计算</span></li></ul><button class="secondary-button full-button" style="margin-top:20px" data-action="open-rules">查看完整规则</button></article><article class="card glossary-card"><h2>三个常见词</h2><dl class="glossary-list"><div><dt>K 线</dt><dd>一根 K 线记录一段时间内的开盘、最高、最低和收盘价。</dd></div><div><dt>持仓成本</dt><dd>买入所付出的金额；部分卖出时，剩余成本按比例保留。</dd></div><div><dt>清仓</dt><dd>把本轮持仓全部卖出，使持有数量回到 0 股。</dd></div></dl></article></aside></div><p class="learn-disclaimer">FinSeed 仅用于投资学习与模拟实践，不提供投资建议，不涉及任何真实资金。</p></section>`;
  }

  function observeCanvas(canvas, callback) {
    if (!canvas || !window.ResizeObserver) return;
    resizeObserver = new ResizeObserver(() => {
      if (canvas.isConnected) callback();
    });
    resizeObserver.observe(canvas.parentElement);
  }

  function prepareCanvas(canvas) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.font = '10px Bahnschrift, Microsoft YaHei, sans-serif';
    return { context, width, height };
  }

  function nicePrice(value) { return number(Math.round(value)); }

  function drawMarketChart() {
    const canvas = $('#market-chart');
    const prepared = prepareCanvas(canvas);
    if (!prepared || !engine) return;
    const { context: ctx, width: w, height: h } = prepared;
    const account = engine.account;
    const start = Math.max(account.start, account.i - ui.range + 1);
    const indices = Array.from({ length: account.i - start + 1 }, (_, index) => start + index);
    const margin = { left: w < 500 ? 8 : 14, right: w < 500 ? 49 : 61, top: 16, bottom: 27 };
    const volumeHeight = 53;
    const priceBottom = h - margin.bottom - volumeHeight;
    const plotWidth = w - margin.left - margin.right;
    const step = plotWidth / Math.max(indices.length, 1);
    const x = index => margin.left + (index - start + .5) * step;
    let low = Math.min(...indices.map(index => rows[index][1][2]));
    let high = Math.max(...indices.map(index => rows[index][1][1]));
    const position = account.pos[0];
    if (position.qty) {
      const costPrice = position.cost / position.qty;
      low = Math.min(low, costPrice);
      high = Math.max(high, costPrice);
    }
    const padding = Math.max((high - low) * .09, 100);
    low -= padding;
    high += padding;
    const y = price => margin.top + (high - price) / (high - low) * (priceBottom - margin.top);
    const volumeTop = priceBottom + 18;
    const volumeBottom = h - margin.bottom;
    const maxVolume = Math.max(...indices.map(index => rows[index][1][4]), 1);

    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#edf1ee';
    ctx.fillStyle = '#8c9993';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let line = 0; line <= 4; line++) {
      const lineY = margin.top + (priceBottom - margin.top) * line / 4;
      ctx.beginPath(); ctx.moveTo(margin.left, lineY); ctx.lineTo(w - margin.right, lineY); ctx.stroke();
      ctx.fillText(nicePrice(high - (high - low) * line / 4), w - margin.right + 8, lineY);
    }

    indices.forEach((index, positionIndex) => {
      const previousDate = index > start ? rows[index - 1][0].slice(0, 10) : '';
      const date = rows[index][0].slice(0, 10);
      if (date !== previousDate && positionIndex > 0) {
        ctx.strokeStyle = '#e2e9e5';
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(x(index), margin.top); ctx.lineTo(x(index), volumeBottom); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#9aa49f';
        ctx.fillText(shortDate(rows[index][0]), x(index) + 4, margin.top + 7);
      }
    });

    const candleWidth = clamp(step * .58, 1.4, 9);
    indices.forEach(index => {
      const bar = rows[index][1];
      const up = bar[3] >= bar[0];
      const color = up ? '#d66057' : '#16816b';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = Math.max(1, Math.min(1.3, step * .12));
      ctx.beginPath(); ctx.moveTo(x(index), y(bar[1])); ctx.lineTo(x(index), y(bar[2])); ctx.stroke();
      const top = y(Math.max(bar[0], bar[3]));
      const bottom = y(Math.min(bar[0], bar[3]));
      if (up) ctx.fillRect(x(index) - candleWidth / 2, top, candleWidth, Math.max(1.4, bottom - top));
      else {
        ctx.lineWidth = 1;
        ctx.strokeRect(x(index) - candleWidth / 2, top, candleWidth, Math.max(1.4, bottom - top));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x(index) - candleWidth / 2 + 1, top + 1, Math.max(0, candleWidth - 2), Math.max(0, bottom - top - 2));
      }
      ctx.globalAlpha = .28;
      ctx.fillStyle = color;
      const volumeHeightValue = rows[index][1][4] / maxVolume * (volumeBottom - volumeTop);
      ctx.fillRect(x(index) - candleWidth / 2, volumeBottom - volumeHeightValue, candleWidth, volumeHeightValue);
      ctx.globalAlpha = 1;
    });

    [[5, '#5873c8'], [20, '#e9b94f']].forEach(([period, color]) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      let drawing = false;
      indices.forEach(index => {
        if (index - account.start + 1 < period) { drawing = false; return; }
        let sum = 0;
        for (let cursor = index - period + 1; cursor <= index; cursor++) sum += rows[cursor][1][3];
        const average = sum / period;
        if (!drawing) ctx.moveTo(x(index), y(average));
        else ctx.lineTo(x(index), y(average));
        drawing = true;
      });
      ctx.stroke();
    });

    if (position.qty) {
      const cost = position.cost / position.qty;
      ctx.strokeStyle = '#b18a34';
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(margin.left, y(cost)); ctx.lineTo(w - margin.right, y(cost)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#9b7725';
      ctx.textAlign = 'left';
      ctx.fillText('成本', margin.left + 3, y(cost) - 8);
    }

    account.trades.filter(trade => trade.i >= start && trade.i <= account.i).forEach(trade => {
      const bar = rows[trade.i][1];
      const markerY = trade.side === 'buy' ? Math.min(priceBottom - 13, y(bar[2]) + 14) : Math.max(margin.top + 13, y(bar[1]) - 14);
      ctx.fillStyle = trade.side === 'buy' ? '#d66057' : '#16816b';
      ctx.beginPath(); ctx.arc(x(trade.i), markerY, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '8px Microsoft YaHei, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(trade.side === 'buy' ? '买' : '卖', x(trade.i), markerY + .5);
      ctx.font = '10px Bahnschrift, Microsoft YaHei, sans-serif';
    });

    const labelCount = Math.min(indices.length, w < 500 ? 3 : 5);
    const labelPositions = new Set(Array.from({ length: labelCount }, (_, index) => Math.round(index * (indices.length - 1) / Math.max(1, labelCount - 1))));
    ctx.fillStyle = '#98a39e';
    ctx.textAlign = 'center';
    indices.forEach((index, localIndex) => {
      if (labelPositions.has(localIndex)) ctx.fillText(timePart(rows[index][0]), x(index), h - 10);
    });

    if (ui.hoverIndex !== null && ui.hoverIndex >= start && ui.hoverIndex <= account.i) drawCrosshair(ctx, ui.hoverIndex, { x, y, margin, w, h, priceBottom, start });

    canvas.onpointermove = event => {
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const nearest = clamp(Math.floor((localX - margin.left) / step), 0, indices.length - 1);
      ui.hoverIndex = start + nearest;
      drawMarketChart();
    };
    canvas.onpointerleave = () => { ui.hoverIndex = null; drawMarketChart(); };
    canvas.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const base = ui.hoverIndex ?? account.i;
      ui.hoverIndex = clamp(base + (event.key === 'ArrowRight' ? 1 : -1), start, account.i);
      drawMarketChart();
    };
  }

  function drawCrosshair(ctx, index, layout) {
    const { x, y, margin, w, priceBottom } = layout;
    const bar = rows[index][1];
    const crossX = x(index);
    const crossY = y(bar[3]);
    ctx.strokeStyle = 'rgba(36,63,53,.35)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(crossX, margin.top); ctx.lineTo(crossX, priceBottom); ctx.moveTo(margin.left, crossY); ctx.lineTo(w - margin.right, crossY); ctx.stroke();
    ctx.setLineDash([]);
    const boxW = 158;
    const boxH = 116;
    const boxX = crossX + 12 + boxW < w - margin.right ? crossX + 12 : crossX - boxW - 12;
    const boxY = clamp(crossY - 45, margin.top + 4, priceBottom - boxH - 4);
    ctx.fillStyle = 'rgba(21,62,52,.96)';
    ctx.beginPath(); ctx.roundRect(boxX, boxY, boxW, boxH, 7); ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ctx.font = '10px Bahnschrift, Microsoft YaHei, sans-serif';
    ctx.fillText(rows[index][0], boxX + 10, boxY + 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(`开 ${number(bar[0])}    高 ${number(bar[1])}`, boxX + 10, boxY + 38);
    ctx.fillText(`低 ${number(bar[2])}    收 ${number(bar[3])}`, boxX + 10, boxY + 57);
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ctx.fillText(`成交量 ${integerFormatter.format(bar[4])} 股`, boxX + 10, boxY + 78);
    ctx.fillStyle = bar[3] >= bar[0] ? '#ffc2ba' : '#a9dfd0';
    ctx.fillText(`${bar[3] >= bar[0] ? '上涨' : '下跌'} ${money(bar[3] - bar[0], true)}`, boxX + 10, boxY + 99);
  }

  function drawReviewChart() {
    const canvas = $('#review-chart');
    const prepared = prepareCanvas(canvas);
    const round = selectedRound();
    if (!prepared || !round) return;
    const { context: ctx, width: w, height: h } = prepared;
    const trades = roundTrades(round);
    const start = Math.max(engine.account.start, trades[0].i - 5);
    const end = Math.min(engine.account.i, trades.at(-1).i + 5);
    const indices = Array.from({ length: end - start + 1 }, (_, index) => start + index);
    const margin = { left: 12, right: w < 500 ? 48 : 62, top: 25, bottom: 29 };
    const plotWidth = w - margin.left - margin.right;
    const plotHeight = h - margin.top - margin.bottom;
    const step = plotWidth / Math.max(indices.length, 1);
    const x = index => margin.left + (index - start + .5) * step;
    let low = Math.min(...indices.map(index => rows[index][1][2]));
    let high = Math.max(...indices.map(index => rows[index][1][1]));
    const padding = Math.max((high - low) * .12, 100);
    low -= padding; high += padding;
    const y = price => margin.top + (high - price) / (high - low) * plotHeight;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(233,185,79,.055)';
    ctx.fillRect(x(trades[0].i) - step / 2, margin.top, Math.max(step, x(trades.at(-1).i) - x(trades[0].i) + step), plotHeight);
    ctx.strokeStyle = '#edf1ee';
    ctx.fillStyle = '#8c9993';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let line = 0; line <= 4; line++) {
      const lineY = margin.top + plotHeight * line / 4;
      ctx.beginPath(); ctx.moveTo(margin.left, lineY); ctx.lineTo(w - margin.right, lineY); ctx.stroke();
      ctx.fillText(nicePrice(high - (high - low) * line / 4), w - margin.right + 7, lineY);
    }
    const candleWidth = clamp(step * .57, 1.5, 9);
    indices.forEach(index => {
      const bar = rows[index][1];
      const up = bar[3] >= bar[0];
      const color = up ? '#d66057' : '#16816b';
      ctx.strokeStyle = color; ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(x(index), y(bar[1])); ctx.lineTo(x(index), y(bar[2])); ctx.stroke();
      const top = y(Math.max(bar[0], bar[3]));
      const bottom = y(Math.min(bar[0], bar[3]));
      if (up) ctx.fillRect(x(index) - candleWidth / 2, top, candleWidth, Math.max(1.3, bottom - top));
      else {
        ctx.strokeRect(x(index) - candleWidth / 2, top, candleWidth, Math.max(1.3, bottom - top));
        ctx.fillStyle = '#fff'; ctx.fillRect(x(index) - candleWidth / 2 + 1, top + 1, Math.max(0, candleWidth - 2), Math.max(0, bottom - top - 2));
      }
    });
    if (ui.reviewFocus !== null && ui.reviewFocus >= start && ui.reviewFocus <= end) {
      ctx.strokeStyle = '#5873c8'; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(x(ui.reviewFocus), margin.top); ctx.lineTo(x(ui.reviewFocus), h - margin.bottom); ctx.stroke(); ctx.setLineDash([]);
    }
    trades.forEach(trade => {
      const markerY = trade.side === 'buy' ? Math.min(h - margin.bottom - 14, y(rows[trade.i][1][2]) + 16) : Math.max(margin.top + 14, y(rows[trade.i][1][1]) - 16);
      ctx.strokeStyle = trade.side === 'buy' ? '#d66057' : '#16816b';
      ctx.beginPath(); ctx.moveTo(x(trade.i), trade.side === 'buy' ? y(rows[trade.i][1][2]) : y(rows[trade.i][1][1])); ctx.lineTo(x(trade.i), markerY); ctx.stroke();
      ctx.fillStyle = trade.side === 'buy' ? '#d66057' : '#16816b';
      ctx.beginPath(); ctx.arc(x(trade.i), markerY, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '9px Microsoft YaHei, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(trade.side === 'buy' ? '买' : '卖', x(trade.i), markerY + .5);
    });
    ctx.font = '10px Bahnschrift, Microsoft YaHei, sans-serif'; ctx.fillStyle = '#98a39e'; ctx.textAlign = 'center';
    const labelCount = Math.min(indices.length, w < 500 ? 3 : 5);
    const labelPositions = new Set(Array.from({ length: labelCount }, (_, index) => Math.round(index * (indices.length - 1) / Math.max(1, labelCount - 1))));
    indices.forEach((index, local) => {
      if (labelPositions.has(local)) ctx.fillText(`${shortDate(rows[index][0])} ${timePart(rows[index][0])}`, clamp(x(index), 45, w - margin.right - 35), h - 10);
    });
    canvas.onpointermove = null;
    canvas.onpointerleave = null;
  }

  function drawComparisonChart(providedActual, providedScenario) {
    const canvas = $('#comparison-chart');
    const prepared = prepareCanvas(canvas);
    const round = selectedRound();
    if (!prepared || !round) return;
    const actual = providedActual || calculateRound(round, 1);
    const scenario = providedScenario || calculateRound(round, ui.ratio);
    if (scenario.invalid) return;
    const { context: ctx, width: w, height: h } = prepared;
    const margin = { left: 8, right: 58, top: 15, bottom: 25 };
    const values = [...actual.equity, ...scenario.equity].map(point => point.value);
    let min = Math.min(...values); let max = Math.max(...values);
    const padding = Math.max((max - min) * .2, 1000);
    min -= padding; max += padding;
    const plotW = w - margin.left - margin.right;
    const plotH = h - margin.top - margin.bottom;
    const firstI = actual.equity[0].i;
    const lastI = actual.equity.at(-1).i;
    const x = index => margin.left + (index - firstI) / Math.max(1, lastI - firstI) * plotW;
    const y = value => margin.top + (max - value) / (max - min) * plotH;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#edf1ee'; ctx.fillStyle = '#98a39e'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let line = 0; line <= 2; line++) {
      const lineY = margin.top + plotH * line / 2;
      ctx.beginPath(); ctx.moveTo(margin.left, lineY); ctx.lineTo(w - margin.right, lineY); ctx.stroke();
      ctx.fillText(moneyFormatter.format(numeric(max - (max - min) * line / 2)), w - margin.right + 6, lineY);
    }
    const drawLine = (equity, color, lineWidth, dashed = false) => {
      ctx.strokeStyle = color; ctx.lineWidth = lineWidth; ctx.setLineDash(dashed ? [4, 3] : []); ctx.beginPath();
      equity.forEach((point, index) => { if (index === 0) ctx.moveTo(x(point.i), y(point.value)); else ctx.lineTo(x(point.i), y(point.value)); });
      ctx.stroke(); ctx.setLineDash([]);
    };
    drawLine(actual.equity, '#a5b0ab', 1.7);
    drawLine(scenario.equity, '#245e4e', 2.1);
    [actual, scenario].forEach((stats, index) => {
      const point = stats.equity.at(-1);
      ctx.fillStyle = index === 0 ? '#a5b0ab' : '#245e4e';
      ctx.beginPath(); ctx.arc(x(point.i), y(point.value), 3.5, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = '#98a39e'; ctx.textAlign = 'center';
    ctx.fillText(shortDate(rows[firstI][0]) + ' ' + timePart(rows[firstI][0]), margin.left + 35, h - 8);
    ctx.fillText(shortDate(rows[lastI][0]) + ' ' + timePart(rows[lastI][0]), w - margin.right - 35, h - 8);
  }

  function handleClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'start-session') beginSession(Number($('#start-date').value));
    if (action === 'nav') navigate(button.dataset.view);
    if (action === 'go-home') navigate('practice');
    if (action === 'open-latest-review') { selectedRoundId = completedRounds().at(-1)?.id; navigate('review'); }
    if (action === 'set-side') { ui.side = button.dataset.side; ui.qty = ui.side === 'sell' ? Math.max(1, Math.min(engine.account.pos[0].qty, ui.qty || 10)) : Math.max(1, ui.qty || 10); render(); }
    if (action === 'step-qty') { ui.qty = Math.max(1, Math.trunc(Number(ui.qty) || 0) + Number(button.dataset.delta)); render(); }
    if (action === 'qty-preset') {
      const value = button.dataset.value;
      if (value === 'max') ui.qty = Math.max(0, Math.floor(engine.account.cash / currentPrice()));
      else if (value === 'all') ui.qty = engine.account.pos[0].qty;
      else if (value === 'half') ui.qty = Math.max(1, Math.floor(engine.account.pos[0].qty / 2));
      else ui.qty = Number(value);
      render();
    }
    if (action === 'set-max-buy') { ui.qty = Math.max(0, Math.floor(engine.account.cash / currentPrice())); render(); }
    if (action === 'set-all-sell') { ui.qty = engine.account.pos[0].qty; render(); }
    if (action === 'set-range') { ui.range = Number(button.dataset.range); ui.hoverIndex = null; render(); }
    if (action === 'advance') advance(Number(button.dataset.n));
    if (action === 'toggle-play') { if (playTimer) stopPlayback(); else startPlayback(); render(); }
    if (action === 'open-order') openOrder();
    if (action === 'confirm-order') executeOrder();
    if (action === 'open-plan') openPlan();
    if (action === 'close-modal') closeModal();
    if (action === 'new-session') openNewSession();
    if (action === 'confirm-new-session') { const start = Number($('#new-start-date').value); closeModal(); started = true; beginSession(start); }
    if (action === 'open-rules') openRules();
    if (action === 'go-trade') { $('.trade-card')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); }
    if (action === 'go-close-position') { ui.side = 'sell'; ui.qty = engine.account.pos[0].qty; render(); $('.trade-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    if (action === 'ratio-preset') { ui.ratio = Number(button.dataset.ratio); updateScenario(); }
    if (action === 'focus-trade') {
      ui.reviewFocus = Number(button.dataset.index);
      drawReviewChart();
      $('#review-chart-card')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    }
  }

  function handleInput(event) {
    if (event.target.id === 'qty-input') ui.qty = Number(event.target.value);
    if (event.target.id === 'ratio-slider') { ui.ratio = Number(event.target.value) / 100; updateScenario(); }
  }

  function handleChange(event) {
    if (event.target.id === 'speed-select') { ui.speed = Number(event.target.value); if (playTimer) startPlayback(); }
    if (event.target.id === 'review-round-select') { selectedRoundId = Number(event.target.value); ui.ratio = 1; ui.reviewFocus = null; render(); }
  }

  function handleSubmit(event) {
    if (event.target.id === 'plan-form') { event.preventDefault(); savePlan(event.target); }
  }

  function handleKeydown(event) {
    if (event.key === 'Escape' && !modalLayer.hidden) closeModal();
    if (event.key === 'Tab' && !modalLayer.hidden) {
      const focusable = $$('button:not(:disabled), input, select, textarea, summary, [tabindex="0"]', modalLayer).filter(element => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }

  function exposeForVerification() {
    window.FinSeed = Object.freeze({
      snapshot: () => ({ view, start: engine.account.start, index: engine.account.i, revealed: engine.account.i - engine.account.start + 1, totals: engine.totals(), position: { ...engine.account.pos[0] }, trades: structuredClone(engine.account.trades), rounds: structuredClone(rounds), plan: activePlan ? structuredClone(activePlan) : null, playing: Boolean(playTimer) }),
      roundStats: id => { const round = rounds.find(item => item.id === id && isComplete(item)); return round ? calculateRound(round, 1) : null; },
      scenarioStats: (id, ratio) => { const round = rounds.find(item => item.id === id && isComplete(item)); return round ? calculateRound(round, ratio) : null; },
      marketChecksum: () => ({ count: rows.length, first: rows[0], last: rows.at(-1) })
    });
  }

  function boot() {
    if (!Array.isArray(rows) || rows.length < 2 || typeof createReplay !== 'function') {
      appView.innerHTML = '<section class="empty-page"><h1>行情文件未能载入</h1><p>请确认 engine.js 与 market-data.js 和 index.html 位于同一目录，然后重新打开。</p></section>';
      return;
    }
    document.addEventListener('click', handleClick);
    document.addEventListener('input', handleInput);
    document.addEventListener('change', handleChange);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('keydown', handleKeydown);
    modalLayer.addEventListener('click', event => { if (event.target === modalLayer) closeModal(); });
    started = restoreSession();
    if (!started) { resetModel(0); showWelcome(); }
    else { welcome.hidden = true; shell.inert = false; }
    render();
    exposeForVerification();
  }

  boot();
})();
