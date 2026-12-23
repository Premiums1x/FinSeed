import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { replayClient, ReplayError, type Options, type SessionData } from "@/lib/replay-client";
import { store, type Draft } from "@/lib/store";

export type Loaded<T> =
  | { phase: "loading" | "none" | "missing" | "offline"; data: null }
  | { phase: "ready"; data: T };

/** 只读加载。id 为 null 表示没有进度；失效与断网分开，断网不会清空本机引用。 */
export function useSession(id: string | null) {
  const [state, setState] = useState<Loaded<SessionData>>({ phase: id ? "loading" : "none", data: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!id) return setState({ phase: "none", data: null });
    let live = true;
    setState({ phase: "loading", data: null });
    replayClient.read(id).then(
      (data) => live && setState({ phase: "ready", data }),
      (e) => live && setState({ phase: e instanceof ReplayError && e.status === 404 ? "missing" : "offline", data: null }),
    );
    return () => {
      live = false;
    };
  }, [id, tick]);
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/** 当前局引用在挂载时读取一次，首页、选日子、列表共用。 */
export function useCurrentSession() {
  const [id] = useState(store.currentId);
  return useSession(id);
}

export function useOptions() {
  const [options, setOptions] = useState<Options | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    replayClient.options().then(setOptions, () => setFailed(true));
  }, []);
  useEffect(load, [load]);
  return { options, failed, reload: load };
}

export function useStart() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** draft 只预填下单面板，不会下单 */
  const start = async (at: string, draft?: Draft) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const s = await replayClient.create(at);
      if (draft) store.saveDraft(s.id, draft);
      navigate(`/replay/${s.id}`, { viewTransition: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "没有开局成功，请重试");
      setBusy(false);
    }
  };
  return { start, busy, error };
}
