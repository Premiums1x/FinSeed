'use strict';
// Offline checks for the design sample. Run from the project root:
//   node design/minimax-v1/verify.cjs
// Loads the generated fragment, the verbatim engine copy and the shared review
// maths, then replays the scenarios from the design brief.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const here = __dirname;
const sandbox = { console: console };
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const file of ['engine.js', 'data.js', 'review.js']) {
  vm.runInContext(fs.readFileSync(path.join(here, file), 'utf8'), sandbox, { filename: file });
}

const sample = sandbox.FINSEED_SAMPLE;
const rows = sample.rows;
const createReplay = sandbox.createReplay;
const review = sandbox.FinSeedReview;
const startIndex = rows.findIndex((row) => row[0] === sample.startAt);
const lastIndex = rows.length - 1;

let failures = 0;
function check(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + '  ' + actual + (ok ? '' : '  expected ' + expected));
}
function yuan(mills) {
  return (mills / 1000).toFixed(2);
}
function newSession() {
  return createReplay(rows, startIndex, sample.principalMills);
}
function indexOfTime(stamp) {
  return rows.findIndex((row) => row[0] === stamp);
}

console.log('--- fragment ---');
check('rows in fragment', rows.length, 96);
check('session start index', startIndex, 65);
check('session start time', rows[startIndex][0], '2026-07-22 11:00');
check('revealed bars at start', startIndex + 1, 66);
check('previous close (2026-07-21 15:00)', rows[47][1][3], 1308000);
check('session last bar', rows[lastIndex][0], '2026-07-22 15:00');

console.log('--- scenario 1: buy 10, clear at once ---');
let s = newSession();
let t = s.order(0, 'buy', 10);
check('fill time', rows[t.i][0], '2026-07-22 11:05');
check('fill price', t.price, 1293990);
check('cash after buy', s.account.cash, 87060100);
check('position after buy', s.account.pos[0].qty, 10);
t = s.order(0, 'sell', 10);
check('cash after clearing', s.account.cash, 99987600);
check('cash in yuan', yuan(s.account.cash), '99987.60');
check('realized', s.account.realized, -12400);

console.log('--- scenario 2: 78 shares is refused at the current bar ---');
s = newSession();
let refused = '';
try {
  s.order(0, 'buy', 78);
} catch (error) {
  refused = error.message;
}
check('refusal message', refused, '当前可用资金不足');
check('time not advanced', s.account.i, startIndex);
check('cash untouched', s.account.cash, 100000000);
check('no fills', s.account.trades.length, 0);

console.log('--- scenario 3: plan 30%, buy 60, advance to 13:25, clear ---');
s = newSession();
const planPercent = 30;
const buy = s.order(0, 'buy', 60);
const buyIndex = buy.i;
s.advance(indexOfTime('2026-07-22 13:25') - s.account.i);
check('advanced to', rows[s.account.i][0], '2026-07-22 13:25');
const sell = s.order(0, 'sell', 60);
const sellIndex = sell.i;
check('exit bar', rows[sellIndex][0], '2026-07-22 13:30');
check('exit price', sell.price, 1299500);
check('actual realized', s.account.realized, 330600);
check('actual realized in yuan', yuan(s.account.realized), '330.60');

const entry = buy.price;
const planQty = review.planShares(sample.principalMills, planPercent, entry);
check('plan shares', planQty, 23);
const actual = review.roundMetrics(rows, {
  quantity: 60, entryPriceMills: entry, exitPriceMills: sell.price,
  buyIndex: buyIndex, sellIndex: sellIndex, principalMills: sample.principalMills
});
const planned = review.roundMetrics(rows, {
  quantity: planQty, entryPriceMills: entry, exitPriceMills: sell.price,
  buyIndex: buyIndex, sellIndex: sellIndex, principalMills: sample.principalMills
});
check('actual min close pnl', actual.minClosePnlMills, -457800);
check('planned min close pnl', planned.minClosePnlMills, -175490);
check('planned realized', planned.realizedMills, 126730);
check('planned realized in yuan', yuan(planned.realizedMills), '126.73');
check('actual buy weight %', actual.buyWeightPercent.toFixed(2), '77.64');
check('actual weight at buy close %', actual.weightAtBuyClosePercent.toFixed(2), '77.61');
check('planned buy weight %', planned.buyWeightPercent.toFixed(2), '29.76');
check('planned weight at buy close %', planned.weightAtBuyClosePercent.toFixed(2), '29.73');
check('gap to plan in points', (actual.weightAtBuyClosePercent - planPercent).toFixed(2), '47.61');
check('shares not bought', 60 - planQty, 37);
check('min close pnl saved', (planned.minClosePnlMills - actual.minClosePnlMills) / 1000, 282.31);
check('profit given up', (actual.realizedMills - planned.realizedMills) / 1000, 203.87);
console.log('      min close at ' + actual.minCloseAt + ' (' + yuan(actual.minClosePnlMills) + ' / ' + yuan(planned.minClosePnlMills) + ')');
console.log('      held bars ' + actual.heldBars);

console.log('--- scenario 4: review maths never touches the account ---');
const before = JSON.stringify(s.account);
review.roundMetrics(rows, {
  quantity: 23, entryPriceMills: entry, exitPriceMills: sell.price,
  buyIndex: buyIndex, sellIndex: sellIndex, principalMills: sample.principalMills
});
check('account unchanged after recompute', JSON.stringify(s.account), before);

console.log('--- scenario 5: last bar refuses orders ---');
s = newSession();
s.advance(lastIndex - s.account.i);
let ended = '';
try {
  s.order(0, 'buy', 1);
} catch (error) {
  ended = error.message;
}
check('ended message', ended, '行情已结束');
check('status at last bar', rows[s.account.i][0], '2026-07-22 15:00');

console.log('--- scenario 6: gap rejection when the next open is higher ---');
let gap = null;
for (let i = startIndex; i < lastIndex && !gap; i++) {
  const limit = Math.floor(sample.principalMills / rows[i][1][3]);
  if (limit >= 1 && limit * rows[i + 1][1][0] > sample.principalMills) gap = { index: i, quantity: limit };
}
if (!gap) {
  console.log('SKIP  no bar in the sample day opens high enough to reject a full-size order');
} else {
  const session = createReplay(rows, gap.index, sample.principalMills);
  let message = '';
  try {
    session.order(0, 'buy', gap.quantity);
  } catch (error) {
    message = error.message;
  }
  check('gap rejection message', message, '下一根开盘价上涨，资金不足，委托未成交');
  check('gap rejection advances time', session.account.i, gap.index + 1);
  check('gap rejection keeps cash', session.account.cash, sample.principalMills);
  check('gap rejection leaves no fill', session.account.trades.length, 0);
  console.log('      rejected at ' + rows[gap.index + 1][0] + ' with ' + gap.quantity + ' shares');
}

console.log(failures ? failures + ' check(s) failed' : 'all checks passed');
process.exit(failures ? 1 : 0);
