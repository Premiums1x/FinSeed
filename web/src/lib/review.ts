import type { EquityPoint, Fill, Plan, Round } from "./types";

/** 成交接口倒序。每个标的独立累计，只有持仓归零才生成复盘。 */
export function groupTrades(fills: Fill[], plans: Record<string, Plan>) {
  const rounds: Round[] = [];
  type Cycle = Omit<Round, "buy" | "sell" | "plan"> & { quantity: number };
  const open = new Map<string, Cycle>();
  for (const f of [...fills].reverse()) {
    const cycle: Cycle = open.get(f.symbol) ?? { fills: [], otherBuys: [], quantity: 0, bought: 0, spentMills: 0, realizedMills: 0 };
    cycle.fills.push(f);
    if (f.side === "BUY") {
      for (const [symbol, held] of open) {
        if (symbol !== f.symbol) held.otherBuys.push(f);
      }
      cycle.quantity += f.quantity;
      cycle.bought += f.quantity;
      cycle.spentMills += f.amountMills;
    } else {
      cycle.quantity -= f.quantity;
      cycle.realizedMills += f.realizedMills!;
    }
    if (cycle.quantity === 0) {
      const buy = cycle.fills[0];
      rounds.push({ ...cycle, buy, sell: f, plan: plans[buy.id] ?? null });
      open.delete(f.symbol);
    } else {
      open.set(f.symbol, cycle);
    }
  }
  return { rounds, open };
}

export const toRounds = (fills: Fill[], plans: Record<string, Plan>) => groupTrades(fills, plans).rounds;

export const plannedQty = (totalMills: number, targetPct: number, priceMills: number, max: number) =>
  Math.min(max, Math.floor((totalMills * targetPct) / 100 / priceMills));

/** 每根先按开盘成交更新持仓，再按本标的收盘价估值。部分卖出沿用服务端结转的整数成本。 */
export function analyse(round: Round, equity: EquityPoint[]) {
  const { buy, sell, plan, fills } = round;
  const b = equity.findIndex((p) => p.at === buy.barEndAt);
  const s = equity.findIndex((p) => p.at === sell.barEndAt);
  if (b < 1 || s <= b) return null;
  const decision = equity[b - 1];
  const path = [{ at: decision.at, pnlMills: 0 }];
  let low: { at: string; unrealizedMills: number; closeMills: number } | null = null;
  let quantity = 0, cost = 0, realized = 0, next = 0;
  const otherBuys = new Map(round.otherBuys.map((f) => [f.barEndAt, f]));
  let spareCash = decision.cashMills;
  for (let i = b; i <= s; i++) {
    const point = equity[i];
    const closeMills = point.closesMills?.[buy.symbol];
    if (!Number.isFinite(closeMills)) return null;
    const f = fills[next];
    if (f?.barEndAt === point.at) {
      next++;
      if (f.side === "BUY") {
        quantity += f.quantity;
        cost += f.amountMills;
      } else {
        quantity -= f.quantity;
        realized += f.realizedMills!;
        cost -= f.amountMills - f.realizedMills!;
      }
    }
    const unrealizedMills = quantity * closeMills - cost;
    if (quantity > 0 && (!low || unrealizedMills < low.unrealizedMills)) {
      low = { at: point.at, unrealizedMills, closeMills };
    }
    // 同期买单在前一根收盘时还要通过资金预检，开盘价更低时尤其要保留差额。
    const other = otherBuys.get(point.at);
    if (other) {
      const before = equity[i - 1];
      spareCash = Math.min(spareCash, before.cashMills - other.quantity * before.closesMills[other.symbol]);
    }
    if (i < s) spareCash = Math.min(spareCash, point.cashMills);
    path.push({ at: point.at, pnlMills: realized + unrealizedMills });
  }
  if (!low || quantity || cost || next !== fills.length || realized !== round.realizedMills) return null;
  const entry = equity[b];
  const close = entry.closesMills[buy.symbol];
  const weight = (qty: number) =>
    (qty * close) / (entry.totalMills + (qty - buy.quantity) * (close - buy.priceMills));
  // 单次买卖试算需保留同期其他成交所用的现金，并满足决策收盘价预检。
  const maxQty = Math.min(
    Math.floor(decision.cashMills / decision.closesMills[buy.symbol]),
    buy.quantity + Math.floor(spareCash / buy.priceMills),
  );
  const trial = fills.length === 2 ? {
    maxQty,
    planned: plan?.targetPct == null ? null : plannedQty(decision.totalMills, plan.targetPct, buy.priceMills, maxQty),
  } : null;
  return { path, low, bars: s - b, weight, trial };
}
export type Analysis = NonNullable<ReturnType<typeof analyse>>;
