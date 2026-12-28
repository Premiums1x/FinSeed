import { minuteKeyReviver } from "./minute-key";
import { store } from "./store";
import type { Bar, EquityPoint, Fill, Instrument, OrderResult, Plan, PlanIntent, PlanSource, Quote, RecordedPlan, Snapshot } from "./types";

/** 页面唯一的数据入口。接正式后端时设置 VITE_API_BASE 即可。 */
const BASE = `${import.meta.env.VITE_API_BASE ?? "/api"}/replay`;
export const SYMBOL = "600519";

export class ReplayError extends Error {
  constructor(public code: string, message: string, public status = 0) {
    super(message);
  }
  /** 断网或服务端异常时，无法判断写操作是否已经生效 */
  get uncertain() {
    return this.status === 0 || this.status >= 500;
  }
}

async function request<T>(path: string, body?: object): Promise<T> {
  // 网络中断时原键同参重试，服务端按 commandId 去重，不会重复成交
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(BASE + path, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    } catch {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      throw new ReplayError("NETWORK", "连接不上回放服务，请检查网络后重试");
    }
    // Keep start options unchanged for submission. Chart coordinates and fills
    // use the same Beijing minute keys for the Vite fixture and FastAPI.
    const data = await res.text().then((text) => JSON.parse(text, minuteKeyReviver("at", "currentAt", "startAt", "barEndAt", "decisionAt"))).catch(() => null);
    if (!res.ok || !data) throw new ReplayError(data?.code ?? "UNKNOWN", data?.message ?? "回放服务没有正常响应", res.ok ? 0 : res.status);
    return data as T;
  }
}

/** 计划来源：联调时按成交回读；仅前端模式没有服务端记录，保留本机能力并标清来源。 */
export const plansFrom: PlanSource = import.meta.env.VITE_API_BASE ? "server" : "local";

/** 接口单位：仓位为整数基点，3 成即 3000。 */
export type WirePlan = { reason: string | null; targetWeightBps: number | null; holdingBars: number | null };

/**
 * 只在请求边界换算。空计划不带 plan 键，空值不变成零，卖出不带计划。
 * 越界的值直接拒绝，不提交给服务端。
 */
export function toWirePlan(plan: PlanIntent | undefined, side: "BUY" | "SELL"): WirePlan | undefined {
  if (!plan || side !== "BUY") return undefined;
  const reason = plan.reason.trim() || null;
  const targetWeightBps = plan.targetPct === null ? null : Math.round(plan.targetPct * 100);
  const holdingBars = plan.holdingBars;
  if (reason !== null && reason.length > 60) throw new ReplayError("INVALID_INPUT", "买入理由最多 60 字", 422);
  if (targetWeightBps !== null && (!Number.isInteger(targetWeightBps) || targetWeightBps < 0 || targetWeightBps > 10000)) {
    throw new ReplayError("INVALID_INPUT", "计划仓位请填 0 到 10 成之间", 422);
  }
  if (holdingBars !== null && (!Number.isInteger(holdingBars) || holdingBars < 1 || holdingBars > 5040)) {
    throw new ReplayError("INVALID_INPUT", "预期持有根数请填 1 到 5040 之间", 422);
  }
  if (reason === null && targetWeightBps === null && holdingBars === null) return undefined;
  return { reason, targetWeightBps, holdingBars };
}

/** 服务端记录转成界面使用的计划，仓位换回百分数。 */
function toPlan(recorded: RecordedPlan): Plan {
  return {
    targetPct: recorded.targetWeightBps === null ? null : recorded.targetWeightBps / 100,
    reason: recorded.reason ?? "",
    holdingBars: recorded.holdingBars,
    decisionCloseMills: recorded.decisionCloseMills,
    source: "server",
  };
}

/** 成交可能来自没有计划字段的旧响应，统一成 null。 */
const withPlan = (f: Fill): Fill => ({ ...f, plan: f.plan ?? null });

/** 按成交 ID 关联计划。服务端回读优先；仅前端模式合并本机记录。 */
export function plansOf(fills: Fill[], local: Record<string, Plan> = {}): Record<string, Plan> {
  const server: Record<string, Plan> = {};
  for (const f of fills) if (f.plan) server[f.id] = toPlan(f.plan);
  return plansFrom === "local" ? { ...local, ...server } : server;
}

/* 快照每次最多带 164 根。这里按局累积已揭示的 K 线，让较长的持仓也能完整复盘。 */
const cacheKey = (id: string) => `finseed.bars.${id}`;
const caches = new Map<string, Map<string, Bar[]>>();

function accumulate(snap: Snapshot): Snapshot {
  let bars = caches.get(snap.id);
  if (!bars) {
    let saved: [string, Bar[]][] = [];
    try {
      saved = JSON.parse(sessionStorage.getItem(cacheKey(snap.id)) ?? "[]");
    } catch { /* 缓存损坏时直接用快照 */ }
    caches.set(snap.id, (bars = new Map(saved)));
  }
  const kept = bars;
  return {
    ...snap,
    quotes: snap.quotes.map((q) => {
      const first = q.bars[0].at;
      const old = kept.get(q.symbol) ?? [];
      // 只有与窗口首尾相接时才拼接，避免出现断档
      const cut = old.findIndex((b) => b.at === first);
      const merged = cut > 0 ? [...old.slice(0, cut), ...q.bars] : q.bars;
      kept.set(q.symbol, merged);
      return { ...q, bars: merged };
    }),
  };
}
window.addEventListener("pagehide", () => {
  try {
    for (const [id, bars] of caches) sessionStorage.setItem(cacheKey(id), JSON.stringify([...bars]));
  } catch { /* 存储不可用不影响当前练习 */ }
});

export const newCommand = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export type Options = { datasetId: string; starts: string[]; defaultStartAt: string; symbols: Instrument[] };
export type SessionData = { snapshot: Snapshot; fills: Fill[]; equity: EquityPoint[]; plans: Record<string, Plan> };

let options: Promise<Options> | null = null;
let creating: Promise<Snapshot> | null = null;

export const replayClient = {
  options() {
    options ??= request<Options>("/options").catch((e) => {
      options = null;
      throw e;
    });
    return options;
  },
  /** 开局前预览，只读，不创建会话，也不含起点之后的行情。 */
  preview: async (startAt: string) =>
    (await request<{ quotes: Quote[] }>(`/preview?startAt=${encodeURIComponent(startAt)}`)).quotes.find((q) => q.symbol === SYMBOL)!,
  /** 同一时刻只有一个开局请求。成功后才更新当前局引用。 */
  create(startAt: string) {
    creating ??= (async () => {
      const o = await replayClient.options();
      const s = accumulate(await request<Snapshot>("/sessions", { commandId: newCommand(), datasetId: o.datasetId, startAt }));
      store.setCurrentId(s.id);
      return s;
    })().finally(() => (creating = null));
    return creating;
  },
  /** 只读：快照、成交、权益取同一版本。 */
  async read(id: string): Promise<SessionData> {
    const path = `/sessions/${encodeURIComponent(id)}`;
    for (let attempt = 0; ; attempt++) {
      const [snap, fills, equity] = await Promise.all([
        request<Snapshot>(path),
        request<{ version: number; items: Fill[] }>(`${path}/fills`),
        request<{ version: number; items: EquityPoint[] }>(`${path}/equity`),
      ]);
      if (fills.version === snap.version && equity.version === snap.version) {
        const items = fills.items.map(withPlan);
        // 联调时计划只按成交回读，不读本机；仅前端模式才合并本机记录
        return { snapshot: accumulate(snap), fills: items, equity: equity.items, plans: plansOf(items, plansFrom === "local" ? store.plans(id) : {}) };
      }
      if (attempt >= 3) throw new ReplayError("VERSION_CONFLICT", "交易进度仍在变化，请稍后重新加载", 409);
    }
  },
  advance: async (s: Snapshot, mode: "BAR" | "NEXT_DAY", commandId: string) =>
    accumulate(await request<Snapshot>(`/sessions/${s.id}/advance`, { commandId, expectedVersion: s.version, mode })),
  /** 计划随订单一次提交；同一编号重试时请求体不变。 */
  async order(s: Snapshot, symbol: string, side: "BUY" | "SELL", quantity: number, commandId: string, plan?: PlanIntent) {
    const wire = toWirePlan(plan, side);
    const r = await request<OrderResult>(`/sessions/${s.id}/orders`, { commandId, expectedVersion: s.version, symbol, side, quantity, ...(wire ? { plan: wire } : {}) });
    return { ...r, fill: r.fill ? withPlan(r.fill) : null, snapshot: accumulate(r.snapshot) };
  },
};
