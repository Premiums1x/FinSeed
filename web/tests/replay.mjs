// Node 22. Run from web/. Defaults to the in-memory API, or pass a local FastAPI base URL.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";
import { analyse, groupTrades } from "../src/lib/review.ts";

const stock = "600519", etf = "510300";

async function check(base) {
  async function request(path, body) {
    const res = await fetch(base + "/replay" + path, body && {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, commandId: randomUUID() }),
    });
    const result = await res.json();
    assert.equal(res.status, 200, JSON.stringify(result).slice(0, 300));
    return result;
  }
  const { defaultStartAt, datasetId } = await request("/options");
  const start = await request("/sessions", { startAt: defaultStartAt, datasetId });
  const path = "/sessions/" + start.id;
  const snapshots = [start], trades = [];
  async function order(symbol, quantity, side = "BUY") {
    const result = await request(path + "/orders", { symbol, side, quantity, expectedVersion: snapshots.at(-1).version });
    assert.equal(result.status, "FILLED");
    trades.push(result.fill);
    snapshots.push(result.snapshot);
  }
  await order(stock, 11);
  await order(etf, 123);
  await order(stock, 7);
  await order(stock, 5, "SELL");
  const plan = { targetPct: 20, reason: "first", decisionCloseMills: start.quotes.find(q => q.symbol === stock).bars.at(-1).closeMills };
  const plans = { [trades[0].id]: plan };
  const partial = groupTrades((await request(path + "/fills")).items, plans);
  assert.equal(partial.rounds.length, 0);
  assert.equal(partial.open.get(stock).quantity, 13);
  assert.equal(partial.open.get(etf).quantity, 123);
  assert.equal(partial.open.get(stock).realizedMills, trades[3].realizedMills);
  await order(etf, 123, "SELL");
  await order(stock, 13, "SELL");
  await order(stock, 1);
  await order(stock, 1, "SELL");
  const { items: fills } = await request(path + "/fills");
  const { items: points } = await request(path + "/equity");
  assert.equal(points.length, snapshots.length);
  for (const [i, p] of points.entries()) {
    assert.equal(p.at, snapshots[i].currentAt);
    assert.equal(p.totalMills, snapshots[i].account.totalMills);
    assert.equal(p.cashMills, snapshots[i].account.cashMills);
    for (const q of snapshots[i].quotes) assert.equal(p.closesMills[q.symbol], q.bars.at(-1).closeMills);
  }
  const { rounds, open } = groupTrades(fills, plans);
  assert.equal(open.size, 0);
  assert.deepEqual(rounds.map(r => r.fills.map(f => trades.findIndex(x => x.id === f.id))), [[1, 4], [0, 2, 3, 5], [6, 7]]);
  const [fund, split, reopened] = rounds;
  assert.equal(split.plan, plan);
  assert.equal(reopened.plan, null);
  assert.equal(split.bought, 18);
  assert.equal(split.spentMills, trades[0].amountMills + trades[2].amountMills);
  assert.equal(split.realizedMills, trades[3].realizedMills + trades[5].realizedMills);
  assert.equal(rounds.reduce((n, r) => n + r.realizedMills, 0), points.at(-1).pnlMills);
  for (const [r, b, s] of [[fund, 2, 5], [split, 1, 6], [reopened, 7, 8]]) {
    const data = analyse(r, points);
    const held = snapshots.slice(b, s).map(snap => snap.positions.find(p => p.symbol === r.buy.symbol));
    assert.equal(data.weight(r.buy.quantity), held[0].marketValueMills / points[b].totalMills);
    assert.equal(data.low.unrealizedMills, Math.min(...held.map(p => p.unrealizedMills)));
    assert.equal(data.path.at(-1).pnlMills, r.realizedMills);
    for (const [i, pos] of held.entries()) {
      const realized = r === split && i >= 3 ? trades[3].realizedMills : 0;
      assert.equal(data.path[i + 1].pnlMills, pos.unrealizedMills + realized);
    }
  }
  assert.equal(analyse(split, points).trial, null);
  const spare = Math.min(points[3].cashMills, points[2].cashMills - 7 * points[2].closesMills[stock]);
  assert.equal(analyse(fund, points).trial.maxQty, 123 + Math.floor(spare / trades[1].priceMills));
  assert.deepEqual(rounds.map(r => r.realizedMills), [1230, -107140, 2560]);
  assert.equal(points.at(-1).totalMills, 99896650);
  assert.equal(analyse(fund, points.slice(2)), null);
  console.log("Reconciled stock, ETF and reopening (mills)", rounds.map(r => r.realizedMills), points.at(-1).pnlMills);
}

if (process.argv[2]) {
  const base = new URL(process.argv[2]);
  assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
  await check(base.href.replace(/\/$/, ""));
} else {
  const server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false }, optimizeDeps: { noDiscovery: true } });
  try {
    await server.listen();
    await check("http://127.0.0.1:" + server.httpServer.address().port + "/api");
  } finally {
    await server.close();
  }
}
