import type { InvestState } from "./invest-types";

/**
 * 自由投资的数据入口，与历史回放的适配器互不引用。
 * 设置 VITE_INVEST_API 后使用正式服务，它同时提供历史样本和盘中行情（前缀加 /live）。
 * 未设置时，开发期使用 Vite 内的样本模拟，生产构建不出现入口和路由。
 */
const API: string = (import.meta.env.VITE_INVEST_API || "").replace(/\/+$/, "");
const BASE = API || (import.meta.env.DEV ? "/api/invest" : "");
export const INVEST_ENABLED = import.meta.env.DEV || !!import.meta.env.VITE_INVEST_API;

export class InvestError extends Error {
  constructor(public code: string, message: string, public status = 0) {
    super(message);
  }
  /** 断网或服务端异常时，无法判断操作是否已经生效 */
  get uncertain() {
    return this.status === 0 || this.status >= 500;
  }
}

/** 两种行情各有独立账户，数字不相加 */
export type Feed = "LIVE" | "SAMPLE";
export const FEEDS: Feed[] = API ? ["LIVE", "SAMPLE"] : ["SAMPLE"];

async function request(feed: Feed, path: string, body?: object): Promise<InvestState> {
  let res: Response;
  try {
    res = await fetch(BASE + (feed === "LIVE" ? "/live" : "") + path, {
      signal: AbortSignal.timeout(8000),
      ...(body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new InvestError("NETWORK", "网络没有连上");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new InvestError(data?.code ?? "UNKNOWN", data?.message ?? "行情服务没有正常响应", res.ok ? 0 : res.status);
  const state = data as InvestState;
  // 持仓顺序与行情列表一致，不随买入先后变化
  const rank = (s: string) => state.market.quotes.findIndex((q) => q.symbol === s);
  state.account?.positions.sort((a, b) => rank(a.symbol) - rank(b.symbol));
  return state;
}

/** 开发样本、正式样本、盘中各存一个账户编号，切换后互不覆盖 */
const accountKey = (feed: Feed) => "finseed.invest.account" + (API ? `.${feed.toLowerCase()}` : "");
const WATCH = "finseed.invest.watch", FEED = "finseed.invest.feed";
const memory = new Map<string, string | null>();
const storage = {
  get: (k: string) => {
    if (memory.has(k)) return memory.get(k)!;
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    memory.set(k, v);
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch { /* 存储不可用时，刷新后需要重新进入 */ }
  },
};

export type OrderInput = { symbol: string; side: "BUY" | "SELL"; quantity: number; quoteId: string };
export const newCommand = () => crypto.randomUUID?.() ?? `cmd-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const investClient = {
  /** 读取当前账户与行情。没有进入过，或账户失效时，只返回只读行情。 */
  async load(feed: Feed) {
    const id = storage.get(accountKey(feed));
    if (id) {
      try {
        return await request(feed, `/accounts/${encodeURIComponent(id)}`);
      } catch (e) {
        if (!(e instanceof InvestError) || e.status !== 404) throw e;
        storage.set(accountKey(feed), null);
      }
    }
    return request(feed, "/market");
  },
  async open(feed: Feed, commandId: string) {
    const s = await request(feed, "/accounts", { commandId });
    if (s.account) storage.set(accountKey(feed), s.account.id);
    return s;
  },
  next: (feed: Feed, id: string, expectedVersion: number, commandId: string) => request(feed, `/accounts/${id}/next`, { commandId, expectedVersion }),
  order: (feed: Feed, id: string, expectedVersion: number, commandId: string, o: OrderInput) => request(feed, `/accounts/${id}/orders`, { commandId, expectedVersion, ...o }),
  reset: (feed: Feed, id: string, expectedVersion: number, commandId: string) => request(feed, `/accounts/${id}/reset`, { commandId, expectedVersion }),

  accountId: (feed: Feed) => storage.get(accountKey(feed)),
  feed: () => FEEDS.find((f) => f === storage.get(FEED)) ?? FEEDS[0],
  saveFeed: (feed: Feed) => storage.set(FEED, feed),

  watchlist(): string[] {
    try {
      const v = JSON.parse(storage.get(WATCH) ?? "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  },
  saveWatchlist: (v: string[]) => storage.set(WATCH, JSON.stringify(v)),
};
