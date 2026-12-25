import { useEffect, useSyncExternalStore } from "react";
import { investClient, InvestError, newCommand, type OrderInput } from "@/lib/invest-client";
import type { InvestState } from "@/lib/invest-types";

type Store = {
  phase: "loading" | "ready" | "offline";
  data: InvestState | null;
  busy: "open" | "next" | "order" | "reset" | null;
  /** 上一次操作的提示，下一次操作开始时清除 */
  error: string | null;
  /** 结果不明的操作。确认之前不接受新操作 */
  pending: (() => Promise<Outcome>) | null;
  watch: string[];
};
export type Outcome = "done" | "failed" | "unknown";

/** 三个页面共用一份状态，切页不重复加载。组件不自行记账，只展示服务端返回的结果。 */
let store: Store = { phase: "loading", data: null, busy: null, error: null, pending: null, watch: investClient.watchlist() };
const listeners = new Set<() => void>();
const set = (patch: Partial<Store>) => {
  store = { ...store, ...patch };
  listeners.forEach((f) => f());
};

let loading: Promise<void> | null = null;
function load() {
  loading ??= investClient.load()
    .then((data) => set({ phase: "ready", data }), () => set(store.data ? { error: "网络没有连上，显示的是上次读到的内容" } : { phase: "offline" }))
    .finally(() => (loading = null));
  return loading;
}

async function run(busy: NonNullable<Store["busy"]>, send: () => Promise<InvestState>): Promise<Outcome> {
  if (store.busy) return "failed";
  set({ busy, error: null });
  try {
    set({ data: await send(), phase: "ready", pending: null });
    return "done";
  } catch (e) {
    if (!(e instanceof InvestError)) throw e;
    if (e.uncertain) {
      // send 固定了操作编号和参数，重新确认时原样重发，不会重复记账
      set({ pending: () => run(busy, send), error: "网络中断，不确定是否成功" });
      return "unknown";
    }
    set({ error: e.message, pending: null });
    if (e.status === 409 || e.status === 404) await load();
    return "failed";
  } finally {
    set({ busy: null });
  }
}
const start = (busy: NonNullable<Store["busy"]>, make: (id: string, version: number, cmd: string) => Promise<InvestState>) => {
  const a = store.data?.account;
  if (!a || store.pending) return Promise.resolve<Outcome>("failed");
  const cmd = newCommand();
  return run(busy, () => make(a.id, a.version, cmd));
};

export const invest = {
  reload: () => {
    if (!store.data) set({ phase: "loading" });
    return load();
  },
  open: () => {
    if (store.pending) return Promise.resolve<Outcome>("failed");
    const cmd = newCommand();
    return run("open", () => investClient.open(cmd));
  },
  next: () => start("next", investClient.next),
  reset: () => start("reset", investClient.reset),
  order: (o: OrderInput) => start("order", (id, v, cmd) => investClient.order(id, v, cmd, o)),
  resolve: () => store.pending?.() ?? Promise.resolve<Outcome>("failed"),
  /** 操作成功后读取服务端返回的最新一笔成交 */
  latestFill: () => store.data?.account?.fills[0] ?? null,
  clearError: () => store.error && !store.pending && set({ error: null }),
  toggleWatch: (symbol: string) => {
    const watch = store.watch.includes(symbol) ? store.watch.filter((x) => x !== symbol) : [...store.watch, symbol];
    investClient.saveWatchlist(watch);
    set({ watch });
  },
};

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export function useInvest() {
  const s = useSyncExternalStore(subscribe, () => store);
  useEffect(() => void load(), []);
  return s;
}
