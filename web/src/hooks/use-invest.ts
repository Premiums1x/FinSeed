import { useEffect, useSyncExternalStore } from "react";
import { FEEDS, investClient, InvestError, newCommand, type Feed, type OrderInput } from "@/lib/invest-client";
import type { InvestFill, InvestState } from "@/lib/invest-types";

type Store = {
  feed: Feed;
  phase: "loading" | "ready" | "offline";
  data: InvestState | null;
  busy: "open" | "next" | "order" | "reset" | null;
  /** 上一次操作的提示，下一次操作开始时清除 */
  error: string | null;
  code: string | null;
  /** 最近一次读取失败，页面显示的是旧内容，恢复前不能交易 */
  lost: boolean;
  /** 结果不明的操作。确认之前不接受新操作 */
  pending: (() => Promise<Outcome>) | null;
  /** Vite 样本重置后仍会复用账户和初始流水编号。 */
  resets: number;
  watch: string[];
};
export type Outcome = "done" | "failed" | "unknown";

/** 三个页面共用一份状态，切页不重复加载。组件不自行记账，只展示服务端返回的结果。 */
let store: Store = { feed: investClient.feed(), phase: "loading", data: null, busy: null, error: null, code: null, lost: false, pending: null, resets: 0, watch: investClient.watchlist() };
const listeners = new Set<() => void>();
const set = (patch: Partial<Store>) => {
  store = { ...store, ...patch };
  listeners.forEach((f) => f());
};

/** 读取途中可能换了行情、开了户或成交了一笔。这时读到的是旧状态，丢弃。 */
function outdated(feed: Feed, data: InvestState) {
  if (feed !== store.feed) return true;
  if ((data.account?.id ?? null) !== investClient.accountId(feed)) return true;
  const now = store.data?.account;
  return !!now && now.id === data.account?.id && data.account.version < now.version;
}

let loading: { feed: Feed; done: Promise<void> } | null = null;
function load(): Promise<void> {
  const { feed } = store;
  if (loading?.feed === feed) return loading.done;
  const job = {
    feed,
    done: investClient.load(feed)
      .then((data) => { if (!outdated(feed, data)) set({ phase: "ready", data, lost: false }); },
        () => { if (feed === store.feed) set(store.data ? { lost: true } : { phase: "offline" }); })
      .finally(() => { if (loading === job) loading = null; }),
  };
  loading = job;
  return job.done;
}

/** 盘中行情自动更新。页面不可见、正在提交或结果待确认时不读取。 */
let timer: ReturnType<typeof setTimeout> | undefined;
const idle = () => store.feed === "LIVE" && !document.hidden && !store.busy && !store.pending;
function poll() {
  clearTimeout(timer);
  if (store.feed !== "LIVE" || !listeners.size) return;
  const active = store.data?.market.status === "OPEN" || store.data?.market.status === "READONLY";
  timer = setTimeout(async () => {
    if (idle()) await load();
    poll();
  }, active ? 3000 : 15000);
}
const wake = () => {
  if (idle()) void load().then(poll);
};

type OnSuccess = (data: InvestState) => void;

async function run(busy: NonNullable<Store["busy"]>, send: () => Promise<InvestState>, onSuccess?: OnSuccess): Promise<Outcome> {
  if (store.busy) return "failed";
  set({ busy, error: null, code: null });
  try {
    const data = await send();
    set({ data, phase: "ready", pending: null, lost: false, resets: store.resets + (busy === "reset" ? 1 : 0) });
    onSuccess?.(data);
    return "done";
  } catch (e) {
    if (!(e instanceof InvestError)) throw e;
    if (e.uncertain) {
      // send 固定了操作编号和参数，重新确认时原样重发，不会重复记账
      set({ pending: () => run(busy, send, onSuccess), error: "网络中断，不确定是否成功" });
      return "unknown";
    }
    set({ error: e.message, code: e.code, pending: null });
    if (e.status === 409 || e.status === 404) await load();
    return "failed";
  } finally {
    set({ busy: null });
  }
}
const start = (busy: NonNullable<Store["busy"]>, make: (feed: Feed, id: string, version: number, cmd: string) => Promise<InvestState>, onSuccess?: OnSuccess) => {
  const a = store.data?.account;
  if (!a || store.pending) return Promise.resolve<Outcome>("failed");
  const cmd = newCommand(), { feed } = store;
  return run(busy, () => make(feed, a.id, a.version, cmd), onSuccess);
};

export const invest = {
  reload: () => {
    if (!store.data) set({ phase: "loading" });
    return load();
  },
  open: () => {
    if (store.pending) return Promise.resolve<Outcome>("failed");
    const cmd = newCommand(), { feed } = store;
    return run("open", () => investClient.open(feed, cmd));
  },
  next: () => start("next", investClient.next),
  reset: () => start("reset", investClient.reset),
  /** 提交途中来了新报价，但价格仍是用户核对过的那个时，换成新报价编号重新提交。价格变了则交还用户核对。 */
  order: async (o: OrderInput, agreedMills: number, onReceipt: (fill: InvestFill | null) => void): Promise<Outcome> => {
    const before = store.data?.account;
    if (!before) return "failed";
    // 无论用户从状态栏还是下单面板重试，均结清原确认单。期间可能有其他窗口成交。
    const complete = ({ account, executedFillId }: InvestState) => {
      let fill = account?.fills.find((f) => f.id === executedFillId);
      // 开发样本没有回执编号，仅在明确只多了一笔成交时采用它。
      if (executedFillId === undefined && FEEDS.length === 1 && account?.version === before.version + 1 && account.fills.length === before.fills.length + 1) {
        fill = account.fills[0];
      }
      if (fill?.symbol !== o.symbol || fill.side !== o.side || fill.quantity !== o.quantity) {
        onReceipt(null);
        set({ error: executedFillId === null ? "这笔委托已成交，记录已随账户重置归档。" : "委托已处理，请在资产页核对成交记录。" });
        return;
      }
      onReceipt(fill);
    };
    for (let i = 0; ; i++) {
      const result = await start("order", (feed, id, v, cmd) => investClient.order(feed, id, v, cmd, o), complete);
      if (result !== "failed" || store.code !== "QUOTE_CHANGED") return result;
      if (store.lost || store.data?.account?.id !== before.id || store.data.account.version !== before.version) return result;
      const q = store.data?.market.quotes.find((x) => x.symbol === o.symbol);
      if (q && q.lastMills !== agreedMills) set({ error: null });
      if (i === 2 || q?.status !== "VALID" || q.lastMills !== agreedMills) return result;
      o = { ...o, quoteId: q.id };
    }
  },
  /** 切换行情来源，同时换到对应的账户 */
  use: (feed: Feed) => {
    if (feed === store.feed || !FEEDS.includes(feed) || store.busy || store.pending) return;
    investClient.saveFeed(feed);
    set({ feed, data: null, phase: "loading", error: null, code: null, lost: false });
    void load().then(poll);
  },
  resolve: () => store.pending?.() ?? Promise.resolve<Outcome>("failed"),
  clearError: () => store.error && !store.pending && set({ error: null }),
  toggleWatch: (symbol: string) => {
    const watch = store.watch.includes(symbol) ? store.watch.filter((x) => x !== symbol) : [...store.watch, symbol];
    investClient.saveWatchlist(watch);
    set({ watch });
  },
};

const subscribe = (f: () => void) => {
  if (!listeners.size) document.addEventListener("visibilitychange", wake);
  listeners.add(f);
  if (listeners.size === 1) poll();
  return () => {
    listeners.delete(f);
    if (listeners.size) return;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", wake);
  };
};
export function useInvest() {
  const s = useSyncExternalStore(subscribe, () => store);
  useEffect(() => void load(), []);
  return s;
}
