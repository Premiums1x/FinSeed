/* FinSeed v2 · shots.cjs —— 浏览器验收（无头 Chrome + CDP，真实鼠标/键盘事件）
 * 用法：node design/minimax-v2/shots.cjs
 * 产出：screenshots/*.png 与逐项检查结果；任何一项失败时退出码为 1。
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = __dirname;
const outDir = path.join(dir, 'screenshots');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
const pageUrl = 'file:///' + path.join(dir, 'index.html').replace(/\\/g, '/');

const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].filter(Boolean).find(function (p) { return fs.existsSync(p); });
if (!chrome) {
  console.error('找不到 Chrome/Edge，可用环境变量 CHROME_PATH 指定');
  process.exit(2);
}

const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
setTimeout(function () {
  console.error('验收脚本超过 280 秒未结束');
  process.exit(1);
}, 280000).unref();
const checks = [];
function check(name, cond, detail) {
  checks.push({ name: name, ok: !!cond, detail: detail === undefined ? '' : String(detail) });
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finseed-v2-'));
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=1440,900', 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

let wsUrl = '';
proc.stderr.on('data', function (chunk) {
  const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(String(chunk));
  if (m) wsUrl = m[1];
});

async function main() {
  for (let i = 0; i < 100 && !wsUrl; i++) await sleep(100);
  if (!wsUrl) throw new Error('浏览器没有给出调试地址');
  const port = new URL(wsUrl).port;
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const target = list.find(function (t) { return t.type === 'page'; });
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(function (resolve, reject) {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  let seq = 0;
  const pending = new Map();
  const problems = [];
  ws.addEventListener('message', function (ev) {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      problems.push('异常：' + (msg.params.exceptionDetails.exception ? msg.params.exceptionDetails.exception.description : msg.params.exceptionDetails.text));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) {
      problems.push(msg.params.type + '：' + msg.params.args.map(function (a) { return a.value || a.description || ''; }).join(' '));
    }
  });
  function send(method, params) {
    return new Promise(function (resolve, reject) {
      const id = ++seq;
      pending.set(id, { resolve: resolve, reject: reject });
      ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
    });
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  async function evaluate(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error('evaluate 失败：' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
    }
    return r.result.value;
  }
  async function settle(ms) {
    await sleep(ms === undefined ? 220 : ms);
    await evaluate('new Promise(function(r){ var done=false; function fin(){ if(!done){ done=true; r(true); } } requestAnimationFrame(function(){ requestAnimationFrame(fin); }); setTimeout(fin, 400); })');
  }
  async function viewport(w, h, mobile) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
    await settle(120);
  }
  async function goto(u) {
    await send('Page.navigate', { url: u });
    await settle(500);
  }
  async function box(sel) {
    return evaluate('(function(){var e=document.querySelector(' + JSON.stringify(sel) +
      '); if(!e) return null; e.scrollIntoView({block:"center"}); var r=e.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height,text:(e.textContent||"").trim().slice(0,120)};})()');
  }
  async function mouse(x, y) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x, y: y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x, y: y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x, y: y, button: 'left', buttons: 0, clickCount: 1 });
  }
  async function click(sel) {
    const b = await box(sel);
    if (!b || !b.w) throw new Error('点不到：' + sel);
    await mouse(Math.round(b.x + b.w / 2), Math.round(b.y + b.h / 2));
    await settle();
    return b;
  }
  const VK = { ArrowRight: 39, ArrowLeft: 37 };
  async function key(k, modifiers) {
    const code = VK[k] || 0;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code, modifiers: modifiers || 0 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code, modifiers: modifiers || 0 });
  }
  async function type(sel, text) {
    await click(sel);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await send('Input.insertText', { text: text });
    await settle(150);
  }
  async function setRange(sel, value) {
    const info = await evaluate('(function(){var e=document.querySelector(' + JSON.stringify(sel) +
      '); if(!e) return null; e.scrollIntoView({block:"center"}); var r=e.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height,min:Number(e.min),max:Number(e.max)};})()');
    if (!info) throw new Error('找不到滑杆：' + sel);
    const ratio = (value - info.min) / (info.max - info.min);
    await mouse(Math.round(info.x + 8 + (info.w - 16) * ratio), Math.round(info.y + info.h / 2));
    await settle(120);
    for (let i = 0; i < 400; i++) {
      const cur = Number(await evaluate('Number(document.querySelector(' + JSON.stringify(sel) + ').value)'));
      if (cur === value) return cur;
      await key(cur < value ? 'ArrowRight' : 'ArrowLeft');
      await sleep(12);
    }
    throw new Error('滑杆没有调到 ' + value + '：' + sel);
  }
  async function shot(name, clipSel, scale) {
    const params = { format: 'png' };
    if (clipSel) {
      const r = await evaluate('(function(){var e=document.querySelector(' + JSON.stringify(clipSel) +
        '); if(!e) return null; e.scrollIntoView({block:"start"}); var r=e.getBoundingClientRect(); return {x:r.left+window.scrollX,y:r.top+window.scrollY,w:r.width,h:r.height};})()');
      if (r) {
        params.captureBeyondViewport = true;
        params.clip = { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 12), width: Math.min(r.w + 24, 1600), height: Math.min(r.h + 24, 4000), scale: scale || 1 };
      }
    }
    const r = await send('Page.captureScreenshot', params);
    fs.writeFileSync(path.join(outDir, name), Buffer.from(r.data, 'base64'));
    return name;
  }
  const text = function (sel) {
    return evaluate('(function(){var e=document.querySelector(' + JSON.stringify(sel) + '); return e ? (e.textContent||"").trim() : null;})()');
  };
  const stage = function () { return evaluate('document.getElementById("app").getAttribute("data-stage")'); };
  const overflow = function () {
    return evaluate('document.documentElement.scrollWidth - window.innerWidth');
  };
  const inView = function (sel) {
    return evaluate('(function(){var e=document.querySelector(' + JSON.stringify(sel) +
      '); if(!e) return false; var r=e.getBoundingClientRect(); return r.width>0 && r.height>0 && r.top>=0 && r.bottom<=window.innerHeight+1;})()');
  };
  const canvasInk = function (id) {
    return evaluate('(function(){var c=document.getElementById(' + JSON.stringify(id) +
      '); if(!c||!c.width) return 0; var d=c.getContext("2d").getImageData(0,0,c.width,c.height).data; var n=0; for(var i=3;i<d.length;i+=4){ if(d[i]>0) n++; } return n;})()');
  };

  // ============================================================ 桌面 1440×900
  await viewport(1440, 900, false);
  await goto(pageUrl);

  check('桌面首屏：阶段=观察', (await stage()) === 'observe');
  check('桌面首屏：最新价可见', /^[\d,]+\.\d{2}$/.test(await text('#q-price')), await text('#q-price'));
  check('桌面首屏：控制条在视口内', await inView('#controls'));
  check('桌面首屏：主操作在视口内', await inView('#decision [data-act="open-plan"]'));
  check('桌面首屏：无横向溢出', (await overflow()) <= 1, '溢出 ' + (await overflow()) + 'px');
  check('桌面首屏：K 线画布有内容', (await canvasInk('kline')) > 2000, (await canvasInk('kline')) + ' 个不透明像素');
  check('账户条 6 项', (await evaluate('document.querySelectorAll("#strip .cell").length')) === 6);
  check('本局盈亏曲线有内容', (await canvasInk('equity')) > 300, (await canvasInk('equity')) + ' 个不透明像素');
  check('盈亏曲线起点是本局起点', (await text('#eq-now')).indexOf('2026-07-22') < 0 && (await text('#eq-now')).indexOf('07-22 11:00') >= 0, await text('#eq-now'));
  check('阶段轨 6 个节点', (await evaluate('document.querySelectorAll("#track li").length')) === 6);
  await shot('01-observe-1440.png');

  const t0 = await text('#q-time');
  await click('#controls [data-step="1"]');
  await click('#controls [data-step="1"]');
  const t1 = await text('#q-time');
  check('点两次 +1 根：时间前进两根', t1 !== t0, t0 + ' → ' + t1);
  await evaluate('document.activeElement && document.activeElement.blur()');
  await key('ArrowRight');
  await settle();
  const t2 = await text('#q-time');
  check('键盘 → 再前进一根', t2 !== t1, t1 + ' → ' + t2);

  // 计划
  await click('#decision [data-act="open-plan"]');
  check('打开计划表单：阶段=计划', (await stage()) === 'plan');
  await setRange('#f-pct', 40);
  check('投入比例滑杆调到 40%', (await evaluate('Number(document.getElementById("f-pct").value)')) === 40, await text('#f-pct-out'));
  await click('#f-r-dip');
  await click('#f-r-trend');
  await click('#f-h-day');
  await click('#f-t-t10');
  await setRange('#f-budget', 2000);
  await type('#f-note', '跌了两天，先小仓试试');
  check('预算滑杆调到 2,000 元', (await evaluate('Number(document.getElementById("f-budget").value)')) === 2000, await text('#f-budget-out'));
  check('理由按钮处于选中态', (await evaluate('document.getElementById("f-r-dip").getAttribute("aria-pressed")')) === 'true');
  await shot('02-plan-1440.png');
  await click('#plan-form button[type="submit"]');
  check('保存计划：阶段=建仓', (await stage()) === 'build');
  check('计划卡片显示投入比例', (await text('#decision .plan-card')).indexOf('40%') >= 0, await text('#decision .plan-card'));

  // 建仓
  const plannedQty = await evaluate('window.__dbg = null');
  await click('#f-q-50');
  const previewText = await text('#buy-preview');
  check('选 50% 仓：预览更新', previewText.indexOf('占买入时总资产') >= 0 && (await evaluate('Number(document.getElementById("buy-qty").value)')) > 0, previewText.replace(/\s+/g, ' ').slice(0, 90));
  const buyLabel = await text('#btn-buy');
  check('买入按钮写明数量', /^买入 \d+ 股$/.test(buyLabel), buyLabel);
  await shot('03-build-1440.png');
  await click('#btn-buy');
  check('买入后：阶段=持有', (await stage()) === 'hold');
  const posText = await text('#ledger');
  check('持仓表出现数量与浮动盈亏', posText.indexOf('股') >= 0 && posText.indexOf('浮动盈亏') >= 0);
  check('持有：浮动盈亏不再是占位符', (await text('#strip')).indexOf('—') < 0, (await text('#strip')).replace(/\s+/g, ' ').slice(0, 80));
  await shot('04-hold-1440.png');

  await click('#controls [data-step="12"]');
  await click('#controls [data-step="12"]');
  check('推进 24 根后仍在持有', (await stage()) === 'hold');
  check('风险预算进度条出现', (await evaluate('document.querySelectorAll("#decision .meter").length')) >= 1);
  await shot('05-hold-later-1440.png');

  // 清仓
  await click('#decision [data-act="sell"]');
  check('清仓后：阶段=清仓', (await stage()) === 'closed');
  const closedText = await text('#decision');
  check('清仓卡给出已实现盈亏', closedText.indexOf('已实现盈亏') >= 0);
  await shot('06-closed-1440.png');

  // 复盘
  await click('#decision [data-act="open-review"]');
  check('进入复盘：阶段=复盘', (await stage()) === 'review');
  check('复盘标题包含买入价与清仓价', (await text('.rv-title')).indexOf('买入') >= 0 && (await text('.rv-title')).indexOf('清仓') >= 0, await text('.rv-title'));
  check('复盘指标 8 项', (await evaluate('document.querySelectorAll(".rv-metrics .m").length')) === 8);
  check('自动观察至少 5 条', (await evaluate('document.querySelectorAll(".obs li").length')) >= 5);
  check('复盘 K 线有内容', (await canvasInk('rv-kline')) > 2000);
  check('复盘曲线有内容', (await canvasInk('rv-lines')) > 800);
  check('复盘无横向溢出', (await overflow()) <= 1, '溢出 ' + (await overflow()) + 'px');
  await shot('07-review-top-1440.png');

  const deepIdx = Number(await evaluate('Number(document.getElementById("rv-scrub").min) + 0'));
  await click('#review [data-scrub]:nth-child(2)');
  const readout = await text('#rv-readout');
  check('点「最低点」：读数更新', readout.indexOf('当时浮盈亏') >= 0, readout.replace(/\s+/g, ' ').slice(0, 90));
  await setRange('#rv-scrub', deepIdx);
  check('拖动滑杆回到买入点', (await evaluate('Number(document.getElementById("rv-scrub").value)')) === deepIdx);

  const maxTrial = Number(await evaluate('Number(document.getElementById("wi-qty").max)'));
  await setRange('#wi-qty', maxTrial);
  const trialCells = await evaluate('Array.prototype.map.call(document.querySelectorAll("#wi-table tr.is-trial td"), function(td){ return td.textContent.trim(); })');
  check('试算数量=上限', (await evaluate('Number(document.getElementById("wi-qty").value)')) === maxTrial, maxTrial + ' 股');
  check('试算行给出投入与盈亏', trialCells.length === 7 && trialCells[1].indexOf('股') >= 0, trialCells.join(' | '));
  const realizedTrial = await evaluate('window.FinSeedCore && 0');
  await shot('08-review-whatif-1440.png', '.rv-block:nth-of-type(3)');
  await shot('08b-lines-zoom.png', '#rv-lines', 2);
  await shot('09-review-plan-1440.png', '.rv-block:nth-of-type(4)');

  await click('#review [data-act="close-review"]');
  check('回到交易台：阶段=清仓', (await stage()) === 'closed');

  // 下一交易日、悬停、拖动、自动播放
  await click('#controls [data-step="day"]');
  check('「下一交易日」跳到次日 09:35', (await text('#q-time')).indexOf('09:35') >= 0, await text('#q-time'));
  await click('#controls [data-step="1"]');
  await key('ArrowRight', 8);
  await settle();
  check('Shift + → 前进 12 根', (await text('#q-time')).indexOf('10:40') >= 0, await text('#q-time'));

  const cb = await box('#kline');
  const cx = Math.round(cb.x + cb.w / 2);
  const cy = Math.round(cb.y + cb.h / 2);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy });
  await settle(150);
  const tipShown = await evaluate('(function(){var t=document.getElementById("tip"); return !t.hidden && t.textContent.indexOf("开") >= 0;})()');
  check('悬停 K 线出现十字光标提示', tipShown === true);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
  for (let s = 1; s <= 8; s++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + s * 30, y: cy, button: 'left', buttons: 1 });
    await sleep(20);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + 240, y: cy, button: 'left', buttons: 0, clickCount: 1 });
  await settle(150);
  check('向右拖动回看历史后出现「回到最新」', (await evaluate('document.getElementById("btn-live").hidden')) === false);
  await shot('15-panned-1440.png');
  await click('#btn-live');
  check('点「回到最新」后按钮消失', (await evaluate('document.getElementById("btn-live").hidden')) === true);

  const beforePlay = await text('#q-time');
  await click('#btn-play');
  check('自动播放开启', (await evaluate('document.getElementById("btn-play").getAttribute("aria-pressed")')) === 'true');
  await sleep(1400);
  const afterPlay = await text('#q-time');
  check('自动播放推进了行情', afterPlay !== beforePlay, beforePlay + ' → ' + afterPlay);
  await click('#btn-play');
  check('自动播放可关闭', (await evaluate('document.getElementById("btn-play").getAttribute("aria-pressed")')) === 'false');
  const stoppedAt = await text('#q-time');
  await sleep(700);
  check('关闭后不再推进', (await text('#q-time')) === stoppedAt);
  await click('#speed [data-speed="14"]');
  const fastPressed = await evaluate('(function(){var b=document.querySelectorAll("#speed [data-speed]"); return b[2].getAttribute("aria-pressed");})()');
  check('速度可切换到「快」', fastPressed === 'true');
  await click('#speed [data-speed="6"]');

  // 深色
  await click('#btn-theme');
  check('切到深色', (await evaluate('document.documentElement.getAttribute("data-theme")')) === 'dark');
  await shot('10-dark-1440.png');
  await click('#btn-theme');

  // 对话框
  await click('#btn-rules');
  check('规则说明可打开', (await evaluate('document.getElementById("dlg-rules").open')) === true);
  check('规则说明写明成交规则', (await text('#dlg-rules')).indexOf('开盘价成交') >= 0);
  await evaluate('document.getElementById("dlg-rules").close()');
  await click('#btn-restart');
  check('换一局对话框可打开', (await evaluate('document.getElementById("dlg-restart").open')) === true);
  check('起点下拉有 105 个交易日', (await evaluate('document.getElementById("restart-day").options.length')) === 105);
  await evaluate('(function(){var s=document.getElementById("restart-day"); s.value="20"; s.dispatchEvent(new Event("change",{bubbles:true}));})()');
  check('切换起点后提示更新', (await text('#restart-hint')).indexOf(D0(20)) >= 0, await text('#restart-hint'));
  await click('#restart-go');
  check('换局后回到观察阶段', (await stage()) === 'observe');
  check('换局后现金重置为 100,000', (await text('#strip')).indexOf('100,000.00') >= 0, (await text('#strip')).replace(/\s+/g, ' ').slice(0, 60));
  check('换局后起点是所选交易日 11:00', (await text('#q-time')) === D0(20) + ' 11:00', await text('#q-time'));

  // ============================================================ 手机 390×844
  await viewport(390, 844, true);
  await goto(pageUrl);
  check('手机首屏：无横向溢出', (await overflow()) <= 1, '溢出 ' + (await overflow()) + 'px');
  check('手机首屏：底栏可见', await inView('#mbar'));
  check('手机首屏：底栏主操作可见', await inView('#mbar-cta'));
  check('手机首屏：最新价可见', await inView('#q-price'));
  check('手机首屏：K 线有内容', (await canvasInk('kline')) > 1500);
  await shot('11-mobile-observe.png');

  await click('#mbar-cta');
  check('手机点底栏主操作：决策卡进入视口', (await evaluate('(function(){var r=document.getElementById("decision").getBoundingClientRect(); return r.top < window.innerHeight;})()')) === true);
  await click('#decision [data-act="open-plan"]');
  await setRange('#f-pct', 25);
  await click('#f-r-try');
  await click('#f-h-short');
  await click('#plan-form button[type="submit"]');
  check('手机保存计划：阶段=建仓', (await stage()) === 'build');
  await click('#btn-buy');
  check('手机买入：阶段=持有', (await stage()) === 'hold');
  check('手机底栏主操作变为「去看持仓」', (await text('#mbar-cta')) === '去看持仓');
  await shot('12-mobile-hold.png');
  await click('#controls [data-step="12"]');
  await click('#decision [data-act="sell"]');
  check('手机清仓：阶段=清仓', (await stage()) === 'closed');
  await click('#mbar-cta');
  check('手机进入复盘', (await stage()) === 'review');
  check('手机复盘无横向溢出', (await overflow()) <= 1, '溢出 ' + (await overflow()) + 'px');
  await shot('13-mobile-review.png');
  await shot('14-mobile-review-whatif.png', '.rv-block:nth-of-type(3)');

  check('全程没有脚本错误或警告', problems.length === 0, problems.slice(0, 3).join(' / '));

  ws.close();
  return checks;
}

function D0(dayIndex) {
  const data = require('./data.js');
  return data.days[dayIndex].date;
}

main().then(function (list) {
  let failed = 0;
  list.forEach(function (c) {
    if (!c.ok) failed++;
    console.log((c.ok ? 'PASS  ' : 'FAIL  ') + c.name + (c.detail ? '  — ' + c.detail : ''));
  });
  console.log('\n' + list.length + ' 项：' + (list.length - failed) + ' 通过，' + failed + ' 失败');
  console.log('截图目录：' + outDir);
  proc.kill();
  setTimeout(function () { process.exit(failed ? 1 : 0); }, 300);
}).catch(function (err) {
  console.error('验收脚本出错：' + (err && err.stack ? err.stack : err));
  proc.kill();
  setTimeout(function () { process.exit(1); }, 300);
});
