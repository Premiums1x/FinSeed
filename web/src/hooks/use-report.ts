import { useCallback, useEffect, useRef, useState } from "react";
import { reportClient, ReportError } from "@/lib/report-client";
import { isPollingStatus } from "@/lib/report-format";
import type { ReportDetail, SessionReports } from "@/lib/report-types";

/**
 * 报告查询与轮询。只读，不写回放，也不触发任何交易写操作。
 * 轮询规则：只有 PENDING / PROCESSING 才继续；失败退避到最长 30 秒；
 * 标签页隐藏时暂停，恢复可见时立刻读一次；页面卸载时清掉定时器并取消在途请求。
 */

const BASE_DELAY = 2500;
const MAX_DELAY = 30000;
const TIMEOUT = 15000;
/** 连续失败到这个次数就停止自动轮询，交给用户手动刷新。 */
const MAX_FAILS = 6;
/** 找不到时再确认几次，避免报告刚创建就打开链接。 */
const MISSING_TRIES = 2;

export type ReportPhase = "none" | "loading" | "ready" | "missing" | "error";

type State<T> = { phase: ReportPhase; data: T | null; stale: boolean; error: ReportError | null; polling: boolean };

export type Polled<T> = State<T> & {
  /** 手动重新读取，保留当前结果不闪白 */
  refresh: () => void;
  /** 人工重试成功后采用新结果，并按状态恢复轮询 */
  apply: (data: T) => void;
};

const toError = (e: unknown) => (e instanceof ReportError ? e : new ReportError("UNKNOWN", "报告服务没有正常响应"));

function usePolled<T>(key: string | null, fetcher: (signal: AbortSignal) => Promise<T>, keepGoing: (data: T) => boolean): Polled<T> {
  const [state, setState] = useState<State<T>>({ phase: key ? "loading" : "none", data: null, stale: false, error: null, polling: false });
  const stateRef = useRef(state);
  stateRef.current = state;
  const latest = useRef({ key, fetcher, keepGoing });
  latest.current = { key, fetcher, keepGoing };
  const token = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const fails = useRef(0);
  const missing = useRef(0);
  const lastKey = useRef<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const clear = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const run = useCallback(async () => {
    clear();
    const current = latest.current;
    // 同一时刻只有一个在途请求；标签页隐藏时不发请求，等恢复可见再读
    if (!current.key || !alive.current || ctl.current || document.hidden) return;
    const my = token.current;
    const controller = new AbortController();
    ctl.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, TIMEOUT);
    const later = (ms: number) => {
      timer.current = setTimeout(() => void run(), ms);
    };
    try {
      const data = await current.fetcher(controller.signal);
      if (!alive.current || my !== token.current) return;
      fails.current = 0;
      missing.current = 0;
      const more = current.keepGoing(data);
      setState({ phase: "ready", data, stale: false, error: null, polling: more });
      if (more) later(BASE_DELAY);
    } catch (e) {
      if (!alive.current || my !== token.current) return;
      // 卸载或换报告造成的取消不算失败
      if (controller.signal.aborted && !timedOut) return;
      const err = toError(e);
      const prev = stateRef.current;
      if (err.status === 404) {
        if (!prev.data && missing.current < MISSING_TRIES) {
          missing.current += 1;
          setState({ ...prev, phase: "loading", error: null });
          later(BASE_DELAY * (missing.current + 1));
        } else {
          setState({ phase: prev.data ? "ready" : "missing", data: prev.data, stale: !!prev.data, error: err, polling: false });
        }
      } else if (err.status === 401 || err.status === 403) {
        setState({ phase: prev.data ? "ready" : "error", data: prev.data, stale: !!prev.data, error: err, polling: false });
      } else {
        fails.current += 1;
        const more = fails.current < MAX_FAILS;
        // 短暂失败保留最后一次可信结果，只标记为过期
        setState({ phase: prev.data ? "ready" : more ? "loading" : "error", data: prev.data, stale: !!prev.data, error: err, polling: more });
        if (more) later(Math.min(MAX_DELAY, BASE_DELAY * 2 ** fails.current));
      }
    } finally {
      clearTimeout(timeout);
      if (ctl.current === controller) ctl.current = null;
    }
  }, [clear]);

  useEffect(() => {
    alive.current = true;
    const keyChanged = lastKey.current !== key;
    lastKey.current = key;
    // 换报告时作废在途响应，旧报告不会盖住新报告
    token.current += 1;
    clear();
    ctl.current?.abort();
    ctl.current = null;
    fails.current = 0;
    missing.current = 0;
    setState((prev) =>
      keyChanged || !prev.data
        ? { phase: key ? "loading" : "none", data: null, stale: false, error: null, polling: false }
        : { ...prev, polling: true },
    );
    if (key) void run();
    const onVisible = () => {
      if (!document.hidden) void run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive.current = false;
      clear();
      ctl.current?.abort();
      ctl.current = null;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, nonce, clear, run]);

  const apply = useCallback(
    (data: T) => {
      token.current += 1;
      clear();
      ctl.current?.abort();
      ctl.current = null;
      fails.current = 0;
      missing.current = 0;
      const more = latest.current.keepGoing(data);
      setState({ phase: "ready", data, stale: false, error: null, polling: more });
      if (more) timer.current = setTimeout(() => void run(), BASE_DELAY);
    },
    [clear, run],
  );

  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  return { ...state, refresh, apply };
}

/** 本局报告列表。poll 为 false 时只读一次，详情页换编号时用。 */
export function useSessionReports(sessionId: string | null, poll = true) {
  return usePolled<SessionReports>(
    sessionId,
    (signal) => reportClient.listSessionReports(sessionId!, signal),
    (data) => poll && data.items.some((item) => isPollingStatus(item.status)),
  );
}

export function useReportDetail(reportId: string | null) {
  return usePolled<ReportDetail>(
    reportId,
    (signal) => reportClient.getReport(reportId!, signal),
    (data) => isPollingStatus(data.status),
  );
}

/**
 * 详情页按清仓成交找报告：列表只用来把 closingFillId 换成报告编号，
 * 不会为列表额外轮询，也不会为渲染列表去读每份详情。
 */
export function useReportByClosingFill(sessionId: string, closingFillId: string) {
  const list = useSessionReports(sessionId, false);
  const summary = list.data?.items.find((item) => item.closingFillId === closingFillId) ?? null;
  const detail = useReportDetail(summary?.id ?? null);
  const phase: ReportPhase = summary ? detail.phase : list.phase === "ready" ? "missing" : list.phase;
  return {
    phase,
    report: detail.data,
    error: detail.error ?? list.error,
    stale: detail.stale || list.stale,
    polling: detail.polling,
    refresh: () => {
      list.refresh();
      detail.refresh();
    },
    apply: detail.apply,
  };
}

/** 人工重试。只在用户点击时调用，重复点击只发一次请求。 */
export function useReportRetry(reportId: string | null, apply: (report: ReportDetail) => void) {
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<ReportError | null>(null);
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const retry = useCallback(async () => {
    if (!reportId || busy.current) return;
    busy.current = true;
    setRetrying(true);
    setRetryError(null);
    try {
      const next = await reportClient.retryReport(reportId);
      if (live.current) apply(next);
    } catch (e) {
      if (live.current) setRetryError(toError(e));
    } finally {
      busy.current = false;
      if (live.current) setRetrying(false);
    }
  }, [reportId, apply]);

  return { retry, retrying, retryError };
}
