import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { newCommand, replayClient, ReplayError } from "@/lib/replay-client";
import { groupTrades } from "@/lib/review";
import { store } from "@/lib/store";
import type { Fill, OrderResult, Plan, Snapshot } from "@/lib/types";
import { parts } from "@/lib/utils";

export const SPEEDS = [1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];
export type Notice = { kind: "fill"; fill: Fill } | { kind: "warn"; text: string };

/** 交易台：由 URL 中的局 ID 决定数据，本身从不创建新局。 */
export function useReplay(id: string) {
  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "offline">("loading");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [fills, setFills] = useState<Fill[]>([]);
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [ordering, setOrdering] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** 写操作结果不明：锁住新操作，只允许用原请求重新确认 */
  const [unresolved, setUnresolved] = useState<{ retry: () => void } | null>(null);
  const [retrying, setRetrying] = useState(false);

  const live = useRef(true);
  const latest = useRef<Snapshot | null>(null);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const locked = useRef(false);

  const accept = useCallback((s: Snapshot) => {
    // 丢弃已离开页面、其他局或更旧版本的响应
    if (!live.current || s.id !== id || (latest.current && s.version < latest.current.version)) return;
    latest.current = s;
    setSnapshot(s);
    if (s.status === "FINISHED") setPlaying(false);
  }, [id]);

  const load = useCallback(async () => {
    setPlaying(false);
    setPhase((p) => (p === "ready" ? p : "loading"));
    try {
      const r = await replayClient.read(id);
      if (!live.current) return;
      accept(r.snapshot);
      setFills(r.fills);
      setPlans(r.plans);
      setPhase("ready");
    } catch (e) {
      if (live.current) setPhase(e instanceof ReplayError && e.status === 404 ? "missing" : "offline");
    }
  }, [accept, id]);

  useEffect(() => {
    live.current = true;
    void load();
    const onHide = () => document.hidden && setPlaying(false);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      live.current = false;
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [load]);

  /** 所有写操作排队，同一时刻最多一个在途。 */
  const enqueue = useCallback(<T,>(job: () => Promise<T>) => {
    const run = tail.current.then(job, job);
    tail.current = run.catch(() => undefined);
    return run;
  }, []);

  /** 执行一次写操作。send 固定了操作编号和参数，结果不明时可以原样重发。 */
  const commit = useCallback(async <T,>(send: () => Promise<T>, done: (r: T) => boolean): Promise<boolean> => {
    try {
      return done(await send());
    } catch (e) {
      setPlaying(false);
      if (e instanceof ReplayError && e.uncertain) {
        locked.current = true;
        setUnresolved({
          retry: async () => {
            setRetrying(true);
            locked.current = false;
            setUnresolved(null);
            await commit(send, done);
            if (!locked.current) await load();
            setRetrying(false);
          },
        });
        return false;
      }
      setNotice({ kind: "warn", text: e instanceof Error ? e.message : "操作没有完成，请重试" });
      if (e instanceof ReplayError && e.status === 409) await load();
      return false;
    }
  }, [load]);

  const advance = useCallback((mode: "BAR" | "NEXT_DAY" = "BAR") => enqueue(async () => {
    const s = latest.current;
    if (locked.current || !live.current || !s || s.status !== "ACTIVE") return;
    const cmd = newCommand();
    await commit(() => replayClient.advance(s, mode, cmd), (next) => {
      accept(next);
      setNotice(null);
      return true;
    });
  }), [accept, commit, enqueue]);

  useEffect(() => {
    if (!playing) return;
    let on = true;
    (async () => {
      while (on) {
        await new Promise((r) => setTimeout(r, 1000 / speed));
        if (on) await advance();
      }
    })();
    return () => {
      on = false;
    };
  }, [playing, speed, advance]);

  /**
   * 先暂停并等待在途推进。若等待期间行情更新，用户点击时看到的报价已经过期，
   * 此时不下单，提示核对新报价后再确认。
   */
  const order = useCallback(async (symbol: string, side: "BUY" | "SELL", quantity: number, plan?: Omit<Plan, "decisionCloseMills">) => {
    if (ordering || locked.current) return false;
    const seen = latest.current!.version;
    setPlaying(false);
    setOrdering(true);
    const ok = await enqueue(async () => {
      const s = latest.current!;
      if (locked.current) return false;
      if (s.version !== seen) {
        const bar = s.quotes.find((q) => q.symbol === symbol)!.bars.at(-1)!;
        setNotice({ kind: "warn", text: `行情刚更新到 ${parts(bar.at).time}，请核对新报价后再确认。` });
        return false;
      }
      const decisionCloseMills = s.quotes.find((q) => q.symbol === symbol)!.bars.at(-1)!.closeMills;
      const cmd = newCommand();
      return commit(() => replayClient.order(s, symbol, side, quantity, cmd), (r: OrderResult) => {
        const fill = r.fill;
        // 计划先落本机，即使此时已离开页面也能在复盘中找到
        const next = fill && side === "BUY" && plan ? store.savePlan(s.id, fill.id, { ...plan, decisionCloseMills }) : null;
        accept(r.snapshot);
        if (!fill) {
          setNotice({ kind: "warn", text: "下一根开盘价跳涨，资金不足，这笔没有成交。" });
          return false;
        }
        if (next) setPlans(next);
        setFills((f) => (f.some((x) => x.id === fill.id) ? f : [fill, ...f]));
        setNotice({ kind: "fill", fill });
        return true;
      });
    });
    setOrdering(false);
    return ok;
  }, [accept, commit, enqueue, ordering]);

  const { rounds, open } = useMemo(() => groupTrades(fills, plans), [fills, plans]);
  return { phase, snapshot, fills, plans, rounds, open, playing, setPlaying, speed, setSpeed, ordering, notice, setNotice, unresolved, retrying, advance, order, reload: load };
}
export type Replay = ReturnType<typeof useReplay>;
