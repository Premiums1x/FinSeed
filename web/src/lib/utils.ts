import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

const money = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const prefix = (v: number, sign: boolean) => (v < 0 ? "−" : sign && v > 0 ? "+" : "");

/** 千分之一元 → 元 */
export const yuan = (mills: number, sign = false) => {
  const text = money.format(Math.abs(mills) / 1000);
  return (text === "0.00" ? "" : prefix(mills, sign)) + text;
};
export const percent = (ratio: number, sign = false, digits = 2) => {
  const text = (Math.abs(ratio) * 100).toFixed(digits);
  return (Number(text) === 0 ? "" : prefix(ratio, sign)) + text + "%";
};
export const tone = (v: number) => (v > 0 ? "text-up" : v < 0 ? "text-down" : "text-ink");

const WEEK = "日一二三四五六";
export const parts = (at: string) => {
  const [date, time] = at.slice(0, 16).split(/[ T]/);
  const [y, m, d] = date.split("-").map(Number);
  const w = WEEK[new Date(y, m - 1, d).getDay()];
  return { date, time, y, m, d, short: `${m}月${d}日`, week: `周${w}`, weekday: `星期${w}`, half: Number(time.slice(0, 2)) < 12 ? "上午" : "下午" };
};

/** 百分数 → 几成，最多一位小数：30 → 3，77.6 → 7.8 */
export const cheng = (pct: number) => String(Number((pct / 10).toFixed(1)));

/** 实际仓位与计划的差距，用“成”表达。相差不到 1 个百分点视为一致。 */
export const planGap = (actual: number, targetPct: number) => {
  const gap = actual * 100 - targetPct;
  return { kind: Math.abs(gap) < 1 ? ("same" as const) : gap > 0 ? ("over" as const) : ("under" as const), text: Math.abs(gap) < 1 ? "和计划基本一致" : `比计划${gap > 0 ? "多" : "少"} ${cheng(Math.abs(gap))} 成` };
};
