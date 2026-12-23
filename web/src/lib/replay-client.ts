import { store } from "./store";
import type { Bar, EquityPoint, Fill, Instrument, OrderResult, Plan, Quote, Snapshot } from "./types";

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
    const data = await res.text().then((text) => JSON.parse(text, (key, value) => {
      if (["at", "currentAt", "startAt", "barEndAt"].includes(key)
          && typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+08:00$/.test(value)) {
        return value.slice(0, 16).replace("T", " ");
      }
      return value;
    })).catch(() => null);
    if (!res.ok || !data) throw new ReplayError(data?.code ?? "UNKNOWN", data?.message ?? "回放服务没有正常响应", res.ok ? 0 : res.status);
    return data as T;
  }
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
        return { snapshot: accumulate(snap), fills: fills.items, equity: equity.items, plans: store.plans(id) };
      }
      if (attempt >= 3) throw new ReplayError("VERSION_CONFLICT", "交易进度仍在变化，请稍后重新加载", 409);
    }
  },
  advance: async (s: Snapshot, mode: "BAR" | "NEXT_DAY", commandId: string) =>
    accumulate(await request<Snapshot>(`/sessions/${s.id}/advance`, { commandId, expectedVersion: s.version, mode })),
  async order(s: Snapshot, symbol: string, side: "BUY" | "SELL", quantity: number, commandId: string) {
    const r = await request<OrderResult>(`/sessions/${s.id}/orders`, { commandId, expectedVersion: s.version, symbol, side, quantity });
    return { ...r, snapshot: accumulate(r.snapshot) };
  },
};
