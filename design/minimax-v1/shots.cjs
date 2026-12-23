'use strict';
// 用本机 Chrome / Edge 的无头模式重放样稿路径、断言关键数值并保存截图。
// 只用 Node 22 自带的 WebSocket / fetch，没有第三方依赖。
//   node design/minimax-v1/shots.cjs
// 可用环境变量 FINSEED_BROWSER 指定浏览器可执行文件。
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const here = __dirname;
const shotsDir = path.join(here, 'screenshots');
const pageUrl = 'file:///' + path.join(here, 'index.html').replace(/\\/g, '/');

const candidates = [
  process.env.FINSEED_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);

const failures = [];
function check(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures.push(label);
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + '  ' + JSON.stringify(actual) + (ok ? '' : '  expected ' + JSON.stringify(expected)));
}
function checkThat(label, condition, detail) {
  if (!condition) failures.push(label);
  console.log((condition ? 'PASS  ' : 'FAIL  ') + label + (detail ? '  ' + detail : ''));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function launch() {
  const browser = candidates.find((item) => fs.existsSync(item));
  if (!browser) {
    console.error('找不到 Chrome 或 Edge，可用 FINSEED_BROWSER 指定可执行文件路径。');
    process.exit(2);
  }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finseed-shots-'));
  const child = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error('浏览器启动超时')), 30000);
    child.stderr.on('data', (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ child: child, profile: profile, wsUrl: match[1] });
      }
    });
    child.on('exit', (code) => reject(new Error('浏览器提前退出：' + code)));
  });
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const pending = new Map();
    const waiting = new Map();
    let nextId = 0;
    socket.addEventListener('open', () => resolve({
      send(method, params) {
        const id = ++nextId;
        socket.send(JSON.stringify({ id: id, method: method, params: params || {} }));
        return new Promise((res, rej) => pending.set(id, { res: res, rej: rej }));
      },
      once(event) {
        return new Promise((res) => waiting.set(event, res));
      },
      close() { socket.close(); }
    }));
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const entry = pending.get(message.id);
        if (!entry) return;
        pending.delete(message.id);
        if (message.error) entry.rej(new Error(message.error.message));
        else entry.res(message.result);
      } else if (message.method && waiting.has(message.method)) {
        const handler = waiting.get(message.method);
        waiting.delete(message.method);
        handler(message.params);
      }
    });
    socket.addEventListener('error', () => reject(new Error('CDP 连接失败')));
  });
}

async function main() {
  fs.mkdirSync(shotsDir, { recursive: true });
  const launched = await launch();
  const port = new URL(launched.wsUrl).port;
  let target = null;
  for (let attempt = 0; attempt < 40 && !target; attempt++) {
    const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    target = list.find((item) => item.type === 'page');
    if (!target) await sleep(250);
  }
  if (!target) throw new Error('没有可用的页面目标');

  const cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', { expression: expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error('页面脚本出错：' + (result.exceptionDetails.exception ? result.exceptionDetails.exception.description : result.exceptionDetails.text));
    }
    return result.result.value;
  };
  const metrics = (width, height, mobile) => cdp.send('Emulation.setDeviceMetricsOverride', {
    width: width, height: height, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile
  });
  const open = async () => {
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: pageUrl });
    await loaded;
    await sleep(250);
  };
  const rectOf = (selector) => evaluate(
    '(() => { const el = document.querySelector(' + JSON.stringify(selector) + ');' +
    ' if (!el) return null; el.scrollIntoView({ block: "center" });' +
    ' const r = el.getBoundingClientRect();' +
    ' return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()'
  );
  const click = async (selector) => {
    const point = await rectOf(selector);
    if (!point) throw new Error('找不到元素：' + selector);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await sleep(150);
  };
  const type = async (selector, text) => {
    await click(selector);
    await cdp.send('Input.insertText', { text: text });
    await sleep(100);
  };
  const shot = async (name, fullPage) => {
    const params = { format: 'png' };
    if (fullPage) params.captureBeyondViewport = true;
    const result = await cdp.send('Page.captureScreenshot', params);
    const file = path.join(shotsDir, name);
    fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
    console.log('截图  ' + path.relative(here, file) + '  ' + fs.statSync(file).size + ' bytes');
  };
  const state = () => evaluate("({" +
    "view: document.getElementById('app').dataset.view," +
    "clock: document.getElementById('clockTime').textContent," +
    "total: document.getElementById('acctTotal').textContent," +
    "cash: document.getElementById('acctCash').textContent," +
    "market: document.getElementById('acctMarket').textContent," +
    "pnl: document.getElementById('acctPnl').textContent," +
    "realized: document.getElementById('acctRealized').textContent," +
    "submit: document.getElementById('submit').textContent," +
    "submitDisabled: document.getElementById('submit').disabled," +
    "note: document.getElementById('submitNote').textContent," +
    "strip: document.getElementById('stripText').textContent," +
    "readout: document.getElementById('readout').innerText.replace(/\s+/g, ' ').trim()," +
    "price: document.getElementById('price').textContent" +
    "})");
  const layout = () => evaluate("(() => {" +
    "const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect();" +
    " return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };" +
    "return {" +
    "vw: window.innerWidth, vh: window.innerHeight," +
    "scrollWidth: document.documentElement.scrollWidth," +
    "chart: box('#chart'), ticket: box('#ticket'), submit: box('#submit')," +
    "step: box('#btnStep'), price: box('#price'), mobileBar: box('#mobileBar')," +
    "sheetOpen: document.getElementById('colSide').classList.contains('open')" +
    "}; })()");

  console.log('--- 桌面 1440x900 ---');
  await metrics(1440, 900, false);
  await open();
  let s = await state();
  check('开局时间', s.clock, '2026-07-22 11:00');
  check('初始总资产', s.total, '100,000.00');
  check('已揭示根数', s.strip, '今日 18 / 48 根');
  let lay = await layout();
  checkThat('下单主操作在首屏内', lay.submit.bottom <= lay.vh, 'submit.bottom=' + lay.submit.bottom);
  checkThat('下一根按钮在首屏内', lay.step.bottom <= lay.vh, 'step.bottom=' + lay.step.bottom);
  checkThat('没有横向溢出', lay.scrollWidth <= lay.vw, 'scrollWidth=' + lay.scrollWidth);
  checkThat('右侧下单面板不压图表', lay.ticket.x >= lay.chart.x + lay.chart.w, 'ticket.x=' + lay.ticket.x);
  await shot('01-desktop-trading.png', false);

  await type('#qty', '78');
  s = await state();
  check('78 股时提交被禁用', s.submitDisabled, true);
  check('78 股提示资金不足', s.note, '当前可用资金不足：按当前价最多可买 77 股。');
  check('78 股不推进时间', s.clock, '2026-07-22 11:00');

  await click('#planToggle');
  await type('#planPercent', '30');
  await type('#planReason', '先小仓试一次');
  await type('#qty', '60');
  check('计划 30% 时的预估提示', await evaluate("document.getElementById('estPlan').textContent"),
    '计划 30%，本次估算 77.64%，相差 +47.64 个百分点，可以继续。');

  await click('#submit');
  s = await state();
  check('买入后时间', s.clock, '2026-07-22 11:05');
  check('买入后现金', s.cash, '22,360.60');
  check('买入后提交按钮', s.submit, '模拟卖出全部 60 股');

  for (let i = 0; i < 10; i++) await click('#btnStep');
  s = await state();
  check('推进 10 根后的时间', s.clock, '2026-07-22 13:25');
  check('读数只显示当前根', s.readout.slice(0, 16), '2026-07-22 13:25');

  await click('#submit');
  s = await state();
  check('清仓后时间', s.clock, '2026-07-22 13:30');
  check('清仓后现金', s.cash, '100,330.60');
  check('清仓实现盈亏', s.realized, '+330.60');
  check('清仓后主操作', s.submit, '查看本次复盘');
  await shot('02-desktop-cleared.png', false);

  const accountBefore = s.total + '|' + s.cash;
  await click('#submit');
  check('进入复盘视图', (await state()).view, 'review');
  const review = await evaluate("({" +
    "realized: document.getElementById('rvRealized').textContent," +
    "observation: document.getElementById('rvObservation').innerText.replace(/\s+/g, ' ').trim()," +
    "planLine: document.getElementById('rvPlanLine').innerText.replace(/\s+/g, ' ').trim()," +
    "compare: document.getElementById('rvCompare').innerText.replace(/\s+/g, ' ').trim()" +
    "})");
  check('复盘结果', review.realized, '+330.60 元');
  checkThat('复盘观察含最深收盘浮亏', review.observation.indexOf('−457.80 元') >= 0, review.observation);
  checkThat('复盘观察含买后收盘仓位', review.observation.indexOf('77.61%') >= 0, '');
  checkThat('计划偏离按事实呈现', review.planLine.indexOf('47.61 个百分点') >= 0, review.planLine);
  checkThat('数量对照含计划可买 23 股', review.compare.indexOf('23 股') >= 0, '');
  await shot('03-review-full.png', true);

  await click('#rvPlanBtn');
  const trial = await evaluate("document.getElementById('rvTrialTable').innerText.replace(/\s+/g, ' ').trim()");
  check('按计划试算股数', await evaluate("document.getElementById('rvQty').value"), '23');
  checkThat('试算清仓收益 126.73', trial.indexOf('+126.73 元') >= 0, trial);
  checkThat('试算最深浮亏 −175.49', trial.indexOf('−175.49 元') >= 0, '');
  checkThat('试算浮亏少 282.31', trial.indexOf('浮亏少 282.31 元') >= 0, '');
  await shot('04-review-plan-trial.png', false);

  await click('#rvEvidenceBtns [data-evidence="buy"]');
  check('只读证据提示', await evaluate("document.getElementById('rvBannerText').textContent"),
    '只读证据 · 截止 11:05 买入成交 · 不改变账户与进度');
  await click('#rvExitEvidence');
  const after = await state();
  checkThat('只读证据不改变账户', after.total + '|' + after.cash === accountBefore, after.total + '|' + after.cash);
  check('退出只读回到整轮', await evaluate("document.getElementById('rvBanner').hidden"), true);

  console.log('--- 桌面 1280x720 ---');
  await metrics(1280, 720, false);
  await open();
  lay = await layout();
  checkThat('1280 下单主操作可见', lay.submit.bottom <= lay.vh, 'submit.bottom=' + lay.submit.bottom);
  checkThat('1280 下一根可见', lay.step.bottom <= lay.vh, 'step.bottom=' + lay.step.bottom);
  checkThat('1280 最新价可见', lay.price.bottom <= lay.vh, 'price.bottom=' + lay.price.bottom);
  checkThat('1280 无横向溢出', lay.scrollWidth <= lay.vw, 'scrollWidth=' + lay.scrollWidth);

  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(250);
  check('方向键推进一根', (await state()).clock, '2026-07-22 11:05');

  console.log('--- 终局：推进到 15:00 ---');
  await open();
  await click('#submit');
  check('终局前买入', (await state()).clock, '2026-07-22 11:05');
  for (let i = 0; i < 40; i++) {
    if ((await state()).clock === '2026-07-22 15:00') break;
    await click('#btnStep');
  }
  s = await state();
  check('终局时间', s.clock, '2026-07-22 15:00');
  check('终局主操作', s.submit, '重新练习');
  check('终局不再有下一根', await evaluate("document.getElementById('btnStep').disabled"), true);
  check('未平仓不生成复盘入口', await evaluate("document.getElementById('viewSwitch').hidden"), true);
  checkThat('未平仓只按收盘价估值', (await evaluate("document.getElementById('ticketState').textContent")).indexOf('按 15:00 收盘价估值') >= 0,
    await evaluate("document.getElementById('ticketState').textContent"));
  check('终局持仓仍按收盘估值', (await evaluate("document.getElementById('acctMarket').textContent")).length > 0, true);

  console.log('--- 手机 390x844 ---');
  await metrics(390, 844, true);
  await open();
  lay = await layout();
  checkThat('手机无横向溢出', lay.scrollWidth <= lay.vw, 'scrollWidth=' + lay.scrollWidth);
  checkThat('底部买卖入口可见', !!lay.mobileBar && lay.mobileBar.bottom <= lay.vh, JSON.stringify(lay.mobileBar));
  checkThat('下单面板默认收起', lay.ticket.y >= lay.vh, 'ticket.y=' + lay.ticket.y);
  await shot('05-mobile-practice.png', false);

  await click('#mBuy');
  await sleep(700);
  lay = await layout();
  checkThat('下单面板已升起', lay.sheetOpen && lay.ticket.bottom <= lay.vh + 1, 'ticket.bottom=' + lay.ticket.bottom);
  checkThat('面板内主操作可见', lay.submit.bottom <= lay.vh, 'submit.bottom=' + lay.submit.bottom);
  await shot('06-mobile-order.png', false);

  await click('#submit');
  check('手机买入后时间', (await state()).clock, '2026-07-22 11:05');
  await click('#submit');
  check('手机清仓后现金', (await state()).cash, '99,987.60');
  await click('#submit');
  await sleep(250);
  s = await state();
  check('手机进入复盘', s.view, 'review');
  checkThat('复盘视图不残留遮罩', await evaluate("document.getElementById('sheetBackdrop').hidden"), '');
  await shot('07-mobile-review.png', false);

  cdp.close();
  launched.child.kill();
  await sleep(300);
  try { fs.rmSync(launched.profile, { recursive: true, force: true }); } catch (error) { /* 临时目录清理失败不影响结果 */ }

  console.log(failures.length ? failures.length + ' 项未通过：' + failures.join('、') : '全部检查通过');
  process.exit(failures.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
