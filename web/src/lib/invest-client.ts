import type { InvestState } from "./invest-types";

/**
 * 自由投资的数据入口，与历史回放的适配器互不引用。
 * 开发期默认使用 Vite 内的样本模拟。正式接口就绪后设置 VITE_INVEST_API，
 * 若返回结构不同，只在本文件转换。两者都没有时，入口和路由都不出现。
 */
const BASE: string = import.meta.env.VITE_INVEST_API || (import.meta.env.DEV ? "/api/invest" : "");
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

async function request(path: string, body?: object): Promise<InvestState> {
  let res: Response;
  try {
    res = await fetch(BASE + path, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new InvestError("NETWORK", "网络没有连上");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new InvestError(data?.code ?? "UNKNOWN", data?.message ?? "行情服务没有正常响应", res.ok ? 0 : res.status);
  return data as InvestState;
}

const ACCOUNT = "finseed.invest.account";
const WATCH = "finseed.invest.watch";
const storage = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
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
  async load() {
    const id = storage.get(ACCOUNT);
    if (id) {
      try {
        return await request(`/accounts/${encodeURIComponent(id)}`);
      } catch (e) {
        if (!(e instanceof InvestError) || e.status !== 404) throw e;
        storage.set(ACCOUNT, null);
      }
    }
    return request("/market");
  },
  async open(commandId: string) {
    const s = await request("/accounts", { commandId });
    if (s.account) storage.set(ACCOUNT, s.account.id);
    return s;
  },
  next: (id: string, expectedVersion: number, commandId: string) => request(`/accounts/${id}/next`, { commandId, expectedVersion }),
  order: (id: string, expectedVersion: number, commandId: string, o: OrderInput) => request(`/accounts/${id}/orders`, { commandId, expectedVersion, ...o }),
  reset: (id: string, expectedVersion: number, commandId: string) => request(`/accounts/${id}/reset`, { commandId, expectedVersion }),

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
