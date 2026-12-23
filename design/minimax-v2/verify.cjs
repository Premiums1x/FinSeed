/* FinSeed v2 · verify.cjs —— 离线核对，不需要浏览器
 * 用法：node design/minimax-v2/verify.cjs
 * 核对对象：data.js（真实行情）、engine.js（引擎副本）、core.js（会话/计划/复盘/试算）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dir = __dirname;
const data = require('./data.js');
const engineSrc = fs.readFileSync(path.join(dir, 'engine.js'), 'utf8');
const originSrc = fs.readFileSync(path.join(dir, '..', '..', 'replay', 'engine.js'), 'utf8');
const createReplay = new Function(engineSrc + '\nreturn createReplay;')();
globalThis.createReplay = createReplay;
const Core = require('./core.js');

const results = [];
function check(name, cond, detail) {
  results.push({ name: name, ok: !!cond, detail: detail === undefined ? '' : String(detail) });
}
function skip(name, detail) {
  results.push({ name: name, ok: true, skipped: true, detail: detail });
}

const bars = data.bars;
const days = data.days;

// ---------------------------------------------------------------- 数据与引擎
const h1 = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'engine.js'))).digest('hex');
const h2 = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, '..', '..', 'replay', 'engine.js'))).digest('hex');
check('engine.js 与 replay/engine.js 逐字节一致', h1 === h2, h1.slice(0, 16));

const csvBuf = fs.readFileSync(path.join(dir, '..', '..', data.source));
check('data.js 记录的 sha256 与行情文件一致', crypto.createHash('sha256').update(csvBuf).digest('hex') === data.sha256, data.sha256.slice(0, 16));

check('行情 5040 根 / 105 个交易日', bars.length === 5040 && days.length === 105, bars.length + ' / ' + days.length);
check('每个交易日 48 根', days.every(function (d) { return d.count === 48; }));

let broken = 0;
for (let i = 0; i < bars.length; i++) {
  const b = bars[i];
  if (!(b[2] >= Math.max(b[1], b[4]) && b[3] <= Math.min(b[1], b[4]) && b[2] >= b[3] && b[5] > 0)) broken++;
  if (i && !(b[0] > bars[i - 1][0])) broken++;
}
check('K 线高低价自洽、时间严格递增', broken === 0, '异常 ' + broken + ' 根');

const s0 = Core.startIndex(data, 1, Core.START_SLOT);
check('默认起点 = 2026-07-22 11:00（全量索引 65）', s0 === 65 && bars[65][0] === '2026-07-22 11:00', 'index ' + s0);

const opts = Core.dayOptions(data);
check('起点选择器覆盖 105 个交易日且都留有推进余量', opts.length === 105 && opts.every(function (o) { return o.remaining >= 1; }) && opts[1].start === 65);

// ---------------------------------------------------------------- 一局完整流程
const ses = Core.createSession(data, s0);
check('开局：揭示 66 根、现金 100,000 元、阶段=观察', ses.revealed() === 66 && ses.totals().cash === Core.PRINCIPAL && ses.stage() === 'observe');

let r = ses.buy(10);
check('没有计划不能下单，且时间不前进', !r.ok && ses.index === s0 && ses.trades().length === 0, r.message);

r = ses.savePlan({ pct: 30, reasons: [], horizon: 'day', budget: 1500, target: null });
check('计划缺少理由被拒', !r.ok, r.message);
r = ses.savePlan({ pct: 30, reasons: ['dip', 'trend', 'value', 'news'], horizon: 'day', budget: 1500, target: null });
check('理由超过三个被拒', !r.ok, r.message);
r = ses.savePlan({ pct: 0, reasons: ['dip'], horizon: 'day', budget: 1500, target: null });
check('投入比例越界被拒', !r.ok, r.message);
r = ses.savePlan({ pct: 30, reasons: ['dip', 'trend'], horizon: 'day', budget: 1500, target: 10, note: '先小仓试试' });
check('计划保存成功，阶段=建仓', r.ok && ses.stage() === 'build' && ses.plan().reasons.length === 2 && ses.plan().target === 10);

const close0 = bars[s0][4];
r = ses.previewBuy(0);
check('数量 0 被拒', !r.ok, r.message);
r = ses.previewBuy(ses.maxBuy() + 1);
check('超过可用资金被拒且时间不前进', !r.ok && ses.index === s0, r.message);
r = ses.previewBuy(10);
check('买入预览金额 = 10 × 当前收盘价', r.ok && r.est === 10 * close0 && r.cashAfter === Core.PRINCIPAL - 10 * close0);

r = ses.buy(10);
const t1 = r.trade;
check('买入成交在下一根、按该根开盘价', r.ok && t1.i === s0 + 1 && t1.price === bars[s0 + 1][1] && t1.qty === 10, bars[t1.i][0] + ' @ ' + Core.money(t1.price));
check('买入后现金 = 本金 − 成交金额', ses.totals().cash === Core.PRINCIPAL - t1.price * 10);
check('阶段=持有、计划被冻结', ses.stage() === 'hold' && ses.plan().frozen === true);
r = ses.savePlan({ pct: 50, reasons: ['dip'], horizon: 'day', budget: 100, target: null });
check('下单后不能再改计划', !r.ok, r.message);
r = ses.buy(5);
check('这一局不能买第二次', !r.ok && ses.trades().length === 1, r.message);

const moved = ses.advance(6);
check('推进 6 根', moved === 6 && ses.index === s0 + 7);

const pv = ses.previewSell();
check('清仓预览按当前收盘价估算', pv.ok && pv.est === 10 * bars[ses.index][4] && pv.estProfit === 10 * bars[ses.index][4] - t1.amount);

r = ses.sell();
const t2 = r.trade;
check('清仓成交在下一根、按该根开盘价', r.ok && t2.i === s0 + 8 && t2.price === bars[s0 + 8][1] && t2.qty === 10, bars[t2.i][0] + ' @ ' + Core.money(t2.price));
check('实现盈亏 = 数量 ×（卖价 − 买价）', t2.profit === 10 * (t2.price - t1.price) && ses.totals().realized === t2.profit);
check('清仓后现金 = 本金 + 实现盈亏，仓位归零，阶段=清仓', ses.totals().cash === Core.PRINCIPAL + t2.profit && ses.position().qty === 0 && ses.stage() === 'closed');
check('账户总资产 = 现金', ses.totals().total === ses.totals().cash);

// ---------------------------------------------------------------- 复盘
const rv = ses.review();
check('复盘可生成，区间与序列长度正确', !!rv && rv.from === t1.i && rv.to === t2.i && rv.series.length === t2.i - t1.i + 1);

let minClose = Infinity;
let maxClose = -Infinity;
for (let i = t1.i; i < t2.i; i++) {
  if (bars[i][4] < minClose) minClose = bars[i][4];
  if (bars[i][4] > maxClose) maxClose = bars[i][4];
}
check('最深收盘浮亏按 5 分钟收盘价计算', rv.deepest.pnl === 10 * (minClose - t1.price) && rv.deepest.close === minClose, Core.signedMoney(rv.deepest.pnl));
check('最高收盘浮盈按 5 分钟收盘价计算', rv.peak.pnl === 10 * (maxClose - t1.price) && rv.peak.close === maxClose, Core.signedMoney(rv.peak.pnl));
check('复盘实现盈亏、投入金额与账户一致', rv.realized === t2.profit && rv.invested === t1.amount && rv.proceeds === t2.amount);
check('清仓后未推进时 after.bars = 0', rv.after.bars === 0);
ses.advance(5);
check('继续推进后 after 统计跟着更新', ses.review().after.bars === 5 && ses.review().after.last === bars[ses.index][4]);

const pc = rv.planCompare;
check('计划对照：实际投入占比 = 投入 ÷ 本金', pc.actualPct === t1.amount / Core.PRINCIPAL && pc.plannedPct === 0.3);
check('计划对照：计划股数按买入价折算', pc.plannedQty === Math.floor(Math.floor(Core.PRINCIPAL * 0.3) / t1.price), '计划 ' + pc.plannedQty + ' 股 / 实际 ' + pc.actualQty + ' 股');
check('计划对照：买入那根收盘时的仓位', pc.weightAtBuyClose === t1.amount / (t1.cash + 10 * bars[t1.i][4]), (pc.weightAtBuyClose * 100).toFixed(2) + '%');

check('自动观察全部由本局数据生成', rv.observations.length >= 5 && rv.observations.every(function (o) { return o.id && o.title && o.text && o.chip; }), rv.observations.length + ' 条');
const budgetObs = rv.observations.filter(function (o) { return o.id === 'budget'; })[0];
check('风险预算观察按同一口径判定', !!budgetObs && (rv.deepest.pnl >= 0 ? budgetObs.tone === 'good' : (-rv.deepest.pnl > 1500 * 1000 ? budgetObs.tone === 'warn' : budgetObs.tone === 'good')), budgetObs ? budgetObs.tone + ' / ' + budgetObs.chip : '缺失');

let lin = 0;
[1, 23, 60, rv.maxTrialQty].forEach(function (q) {
  const w = ses.whatIf(q);
  if (!(w.realized === q * (t2.price - t1.price) && w.invested === q * t1.price && w.series.length === rv.series.length && w.deepest === q * rv.deepest.delta)) lin++;
});
check('换个数量：盈亏与数量严格成正比', lin === 0, '试算 ' + [1, 23, 60, rv.maxTrialQty].join('/') + ' 股');
check('试算不改变账户', ses.trades().length === 2 && ses.totals().cash === Core.PRINCIPAL + t2.profit);
check('试算数量上限 = 本金 ÷ 买入价', rv.maxTrialQty === Math.floor(Core.PRINCIPAL / t1.price), rv.maxTrialQty + ' 股');
const wMax = ses.whatIf(rv.maxTrialQty);
check('试算的风险预算判定（预算 1,500 元 = 1,500,000 千分之一元）', wMax.breach === (-wMax.deepest > 1500 * 1000), '最深 ' + Core.signedMoney(wMax.deepest) + ' / 预算 1,500');
const wSmall = ses.whatIf(1);
check('小数量的风险预算判定', wSmall.breach === (-wSmall.deepest > 1500 * 1000), '1 股最深 ' + Core.signedMoney(wSmall.deepest));

let leaked = false;
try { ses.bar(ses.index + 1); } catch (e) { leaked = true; }
check('未揭示的时点不可读取（结构性防穿越）', leaked);

ses.openReview();
check('进入复盘阶段', ses.stage() === 'review');
ses.closeReview();
check('退出复盘回到清仓阶段', ses.stage() === 'closed');
r = ses.sell();
check('没有持仓不能卖出', !r.ok, r.message);

const eq = ses.equity();
check('引擎净值序列末值 = 账户累计盈亏', eq.length === ses.index - s0 + 1 && eq[eq.length - 1] === ses.totals().pnl);

// ---------------------------------------------------------------- 格式化
check('风险预算按「元」格式化（不是千分之一元）', Core.yuan(1500, 0) === '1,500' && Core.yuan(2000, 0) === '2,000' && budgetObs.chip.indexOf('1,500') >= 0, budgetObs.chip);
check('金额格式化', Core.money(99987600) === '99,987.60' && Core.money(-457800) === '−457.80' && Core.money(100000000) === '100,000.00' && Core.signedMoney(330600) === '+330.60' && Core.money(0) === '0.00');
check('百分比格式化', Core.pct(0.0033) === '+0.33%' && Core.pct(-0.004578) === '−0.46%' && Core.pct(0) === '0.00%');
check('成交手数格式化', Core.lots(709962) === '7,100');

// ---------------------------------------------------------------- 边界
const sd = Core.createSession(data, s0);
const mv = sd.nextDay();
check('「下一交易日」跳到次日首根 09:35', sd.index === days[2].first && bars[sd.index][0].slice(11) === '09:35' && mv === days[2].first - s0);

const se = Core.createSession(data, bars.length - 30);
check('靠近末日的起点合法', se.index === bars.length - 30);
se.savePlan({ pct: 100, reasons: ['try'], horizon: 'day', budget: 0, target: null });
const mEnd = se.advance(1000);
check('推进到末根后被钳制', mEnd === 29 && se.index === bars.length - 1 && se.atEnd);
r = se.buy(1);
check('末根不能再下单', !r.ok && r.message.indexOf('最后一根') >= 0, r.message);

const sh = Core.createSession(data, bars.length - 40);
sh.savePlan({ pct: 10, reasons: ['try'], horizon: 'day', budget: 500, target: null });
const rb = sh.buy(1);
sh.advance(1000);
check('买入后一直持有到末根：不能生成复盘', rb.ok && sh.position().qty === 1 && sh.review() === null && sh.stage() === 'hold');

// ---------------------------------------------------------------- 跳空拒单（真实样本内搜索）
let gapAt = -1;
for (let i = 1; i < bars.length - 2; i++) {
  const cap = Math.floor(Core.PRINCIPAL / bars[i][4]);
  if (bars[i + 1][1] * cap > Core.PRINCIPAL) { gapAt = i; break; }
}
if (gapAt < 0) {
  skip('跳空上涨导致满仓委托被拒', '样本内没有能让满仓委托被拒的跳空');
} else {
  const sg = Core.createSession(data, gapAt);
  sg.savePlan({ pct: 100, reasons: ['try'], horizon: 'day', budget: 0, target: null });
  const rr = sg.buy(sg.maxBuy());
  check('跳空上涨：委托被拒、时间前进一根、账户不变', !rr.ok && rr.gap === true && sg.index === gapAt + 1 && sg.trades().length === 0 && sg.totals().cash === Core.PRINCIPAL, bars[gapAt][0] + ' → ' + rr.message);
}

// ---------------------------------------------------------------- 输出
let failed = 0;
let skipped = 0;
results.forEach(function (it) {
  if (it.skipped) { skipped++; console.log('SKIP  ' + it.name + (it.detail ? '  — ' + it.detail : '')); return; }
  if (!it.ok) failed++;
  console.log((it.ok ? 'PASS  ' : 'FAIL  ') + it.name + (it.detail ? '  — ' + it.detail : ''));
});
console.log('\n' + results.length + ' 项：' + (results.length - failed - skipped) + ' 通过，' + failed + ' 失败，' + skipped + ' 跳过');
process.exit(failed ? 1 : 0);
