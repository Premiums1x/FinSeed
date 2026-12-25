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

/** target 为计划几成仓，如 "3"、"2.5" */
export type Draft = { qty: string; target: string; reason: string };
export const emptyDraft: Draft = { qty: "10", target: "", reason: "" };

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
  plans: (id: string) => read<Record<string, Plan>>(localStorage, planKey(id), {}),
  savePlan(id: string, fillId: string, plan: Plan) {
    const next = { ...store.plans(id), [fillId]: plan };
    write(localStorage, planKey(id), next);
    return next;
  },
  selected: (id: string) => read<string>(sessionStorage, `finseed.symbol.${id}`, "600519"),
  select: (id: string, symbol: string) => write(sessionStorage, `finseed.symbol.${id}`, symbol),
  draft: (id: string) => read<Draft>(sessionStorage, draftKey(id), emptyDraft),
  saveDraft: (id: string, d: Draft) => write(sessionStorage, draftKey(id), d),
};
