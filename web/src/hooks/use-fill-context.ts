import { useEffect, useState } from "react";
import { reportClient, ReportError } from "@/lib/report-client";
import type { FillContext } from "@/lib/report-types";

/**
 * 成交证据窗口。只读：不推进回放时间，不改交易版本，不碰交易台的行情缓存。
 * 同一笔成交的窗口内容固定，读过一次就留在这个模块的缓存里，
 * 关闭再打开证据不需要重新请求。
 */
const cache = new Map<string, FillContext>();

export type FillContextState = {
  phase: "idle" | "loading" | "ready" | "error";
  context: FillContext | null;
  error: ReportError | null;
};

const IDLE: FillContextState = { phase: "idle", context: null, error: null };

export function useFillContext(sessionId: string | null, fillId: string | null): FillContextState {
  const key = sessionId && fillId ? sessionId + "/" + fillId : null;
  const [state, setState] = useState<FillContextState>(IDLE);

  useEffect(() => {
    if (!key) {
      setState(IDLE);
      return;
    }
    const hit = cache.get(key);
    if (hit) {
      setState({ phase: "ready", context: hit, error: null });
      return;
    }
    let live = true;
    const controller = new AbortController();
    setState({ phase: "loading", context: null, error: null });
    reportClient.getFillContext(sessionId!, fillId!, controller.signal).then(
      (context) => {
        cache.set(key, context);
        if (live) setState({ phase: "ready", context, error: null });
      },
      (e) => {
        if (!live || controller.signal.aborted) return;
        setState({ phase: "error", context: null, error: e instanceof ReportError ? e : new ReportError("UNKNOWN", "证据窗口读取失败") });
      },
    );
    return () => {
      live = false;
      controller.abort();
    };
  }, [key, sessionId, fillId]);

  return state;
}
