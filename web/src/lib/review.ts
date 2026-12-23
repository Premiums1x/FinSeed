import type { EquityPoint, Fill, Plan, Round } from "./types";

export function toRounds(fills: Fill[], plans: Record<string, Plan>): Round[] {
  const rounds: Round[] = [];
  let buy: Fill | null = null;
  for (const f of [...fills].reverse()) {
    if (f.side === "BUY") buy = f;
    else if (buy) {
      rounds.push({ buy, sell: f, plan: plans[buy.id] ?? null });
      buy = null;
    }
  }
  return rounds;
}

/** 按计划比例折算股数：以金额为上限向下取整，并限制在可负担范围内。 */
export const plannedQty = (totalMills: number, targetPct: number, priceMills: number, max: number) =>
  Math.min(max, Math.floor((totalMills * targetPct) / 100 / priceMills));

/**
 * 买卖时点与价格固定时，盈亏与股数严格成正比。
 * 先从账户权益还原每股盈亏，再乘任意股数即为试算结果。
 */
export function analyse({ buy, sell, plan }: Round, equity: EquityPoint[]) {
  const b = equity.findIndex((p) => p.at === buy.barEndAt);
  const s = equity.findIndex((p) => p.at === sell.barEndAt);
  if (b < 1 || s <= b) return null;
  const base = equity[b - 1].pnlMills;
  const held = equity.slice(b, s).map((p) => ({ at: p.at, unit: (p.pnlMills - base) / buy.quantity }));
  const low = held.reduce((m, p) => (p.unit < m.unit ? p : m));
  const finalUnit = (sell.realizedMills ?? 0) / sell.quantity;
  const cash = buy.cashAfterMills + buy.amountMills; // 买入前空仓，现金即权益
  const closeAtBuy = buy.priceMills + held[0].unit;
  const maxQty = Math.max(buy.quantity, Math.floor(cash / Math.max(buy.priceMills, plan?.decisionCloseMills ?? 0)));
  return {
    // 从决策那根的 0 起步，以卖出成交收尾
    path: [{ at: equity[b - 1].at, unit: 0 }, ...held, { at: sell.barEndAt, unit: finalUnit }],
    low,
    finalUnit,
    bars: s - b,
    maxQty,
    planned: plan?.targetPct == null ? null : plannedQty(cash, plan.targetPct, buy.priceMills, maxQty),
    weight: (qty: number) => (qty * closeAtBuy) / (cash + qty * held[0].unit),
  };
}
export type Analysis = NonNullable<ReturnType<typeof analyse>>;
