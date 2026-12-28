import type { Plan } from "./types";

/** 本机只保存当前局引用、计划与草稿。余额和成交始终以服务端为准。 */
const CURRENT = "finseed.session";
const planKey = (id: string) => `finseed.plans.${id}`;
const draftKey = (id: string) => `finseed.draft2.${id}`;

const read = <T,>(s: Storage, key: string, fallback: T): T => {
  try {
    return (JSON.parse(s.getItem(key) ?? "null") as T) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (s: Storage, key: string, v: unknown) => {
  try {
    s.setItem(key, JSON.stringify(v));
  } catch { /* 存储不可用时仍可练习，只是不能恢复 */ }
};

/** target 为计划几成，如 "3"、"2.5"；bars 为预期持有根数 */
export type Draft = { qty: string; target: string; reason: string; bars: string };
export const emptyDraft: Draft = { qty: "10", target: "", reason: "", bars: "" };

/** 旧版本存下的计划没有持有根数与来源，读出时补齐。 */
const localPlans = (id: string): Record<string, Plan> => {
  const saved = read<Record<string, Partial<Plan>>>(localStorage, planKey(id), {});
  return Object.fromEntries(Object.entries(saved).map(([fillId, p]) => [fillId, {
    targetPct: p.targetPct ?? null,
    reason: p.reason ?? "",
    holdingBars: p.holdingBars ?? null,
    decisionCloseMills: p.decisionCloseMills ?? 0,
    source: "local" as const,
  }]));
};

export const store = {
  currentId: () => {
    try {
      return localStorage.getItem(CURRENT);
    } catch {
      return null;
    }
  },
  setCurrentId: (id: string) => {
    try {
      localStorage.setItem(CURRENT, id);
    } catch { /* 同上 */ }
  },
  /** 只在开发服务里作为计划来源；联调时计划按成交回读。 */
  plans: localPlans,
  savePlan(id: string, fillId: string, plan: Plan) {
    const next = { ...localPlans(id), [fillId]: { ...plan, source: "local" as const } };
    write(localStorage, planKey(id), next);
    return next;
  },
  selected: (id: string) => read<string>(sessionStorage, `finseed.symbol.${id}`, "600519"),
  select: (id: string, symbol: string) => write(sessionStorage, `finseed.symbol.${id}`, symbol),
  /** 旧草稿没有持有根数，读出时补齐。 */
  draft: (id: string): Draft => ({ ...emptyDraft, ...read<Partial<Draft>>(sessionStorage, draftKey(id), {}) }),
  saveDraft: (id: string, d: Draft) => write(sessionStorage, draftKey(id), d),
};
