// Offline contract examples. No API, DB, network or generated HTML needed.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const create = vm.runInNewContext(fs.readFileSync(path.join(__dirname, "engine.js"), "utf8") + "\ncreateReplay");

function load(symbol) {
  const file = path.join(__dirname, "../market-lab/intraday", symbol + "-replay-5m.csv");
  const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  const unit = symbol === "600519" ? "shares" : "units";
  assert.equal(lines.shift(), "time,open,high,low,close,volume_" + unit);
  return lines.map(line => {
    const [at, ...raw] = line.split(",");
    assert.equal(raw.length, 5);
    const prices = raw.slice(0, 4).map(x => {
      assert.match(x, /^\d+\.\d{3}$/);
      return Number(x.replace(".", ""));
    });
    const [o,h,l,c] = prices;
    assert.ok(l > 0 && l <= Math.min(o,c) && Math.max(o,c) <= h);
    assert.match(raw[4], /^\d+$/);
    return [at, [...prices, Number(raw[4])]];
  });
}
const a = load("600519"), b = load("510300");
assert.equal(a.length, 5040);
assert.equal(a.length,b.length);
const days = new Map();
const rows = a.map(([at, prices],i) => {
  assert.equal(at,b[i][0]);
  if(i) assert.ok(at > a[i-1][0]);
  const [day, time] = at.split(" ");
  if(!days.has(day)) days.set(day, []);
  days.get(day).push(Number(time.slice(0,2))*60 + Number(time.slice(3)));
  return [at,prices,b[i][1]];
});
assert.equal(days.size,105);
const times = Array.from({length:48},(_,i)=>(i < 24 ? 570 : 780) + 5*(i%24+1));
for (const bars of days.values()) assert.deepEqual(bars,times);
const at = t => rows.findIndex(r => r[0] === "2026-07-22 " + t);
const start = at("11:00");
assert.equal(start,65);
assert.equal(rows[47][1][3],1308000);
assert.equal(rows[47][2][3],4787);
const holiday = rows.findIndex(r=>r[0] === "2026-09-30 15:00");
assert.equal(rows[holiday+1][0],"2026-10-08 09:35");
const sim = create(rows,start);
assert.throws(()=>sim.order(0,"sell",1));
assert.throws(()=>sim.order(0,"buy",78));
assert.equal(sim.account.i,start);
assert.equal(sim.order(0,"buy",10).price,1293990);
assert.equal(sim.account.cash,87060100);
assert.equal(sim.totals().pnl,-21900);
assert.equal(sim.order(0,"sell",10).price,1292750);
assert.equal(sim.account.cash,99987600);
assert.equal(sim.account.realized,-12400);
assert.equal(sim.totals().open,0);

const gap = create(rows,at("10:55"));
gap.order(0,"buy",10);
assert.equal(gap.account.i,start);
assert.equal(gap.totals().total,99996400);
assert.equal(gap.account.cash,87056500);
assert.throws(()=>gap.order(1,"buy",18084), /下一根/);
assert.equal(gap.account.i,at("11:05"));
assert.equal(gap.account.cash,87056500);
assert.equal(gap.account.trades.length,1);
assert.equal(gap.account.pos[0].qty,10);
assert.equal(gap.account.pos[1].qty,0);
assert.equal(gap.totals().total,99974500);
const empty = create(rows,start);
assert.throws(()=>empty.order(1,"buy",20772),/下一根/);
assert.equal(empty.account.i,start+1);
assert.equal(empty.account.cash,100000000);

const split = create(rows,start);
split.order(0,"buy",10);
split.order(1,"buy",100);
split.order(0,"sell",4);
assert.equal(split.account.pos[0].cost,7763940);
split.order(0,"sell",6);
assert.equal(split.account.pos[0].cost,0);
assert.equal(split.account.pos[1].qty,100);
assert.equal(split.totals().pnl,split.totals().open+split.account.realized);
assert.equal(rows[at("11:30")+1][0],"2026-07-22 13:05");
assert.equal(rows[at("15:00")+1][0],"2026-07-23 09:35");
const last = create(rows,rows.length-2);
last.order(0,"buy",1);
assert.throws(()=>last.order(0,"sell",1));
assert.equal(last.account.pos[0].qty,1);
console.log("PASS | 2 x 5040 bars, 105 aligned days, prechecks, fills, gaps with/without holdings, partial exit, breaks, final bar");
