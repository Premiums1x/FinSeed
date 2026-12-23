import type { Position } from "./types";
import { yuan } from "./utils";

export const unit = (symbol: string) => symbol === "510300" ? "份" : "股";
export const digits = (symbol: string) => symbol === "510300" ? 3 : 2;
export const nameOf = (symbol: string) => symbol === "510300" ? "沪深300ETF" : "贵州茅台";
export const holdings = (positions: Position[]) =>
  positions.map((p) => `${nameOf(p.symbol)} ${p.quantity} ${unit(p.symbol)}`).join("、");

export function priceOf(symbol: string, mills: number, sign = false) {
  if (digits(symbol) === 2) return yuan(mills, sign);
  return (mills < 0 ? "−" : sign && mills > 0 ? "+" : "") + (Math.abs(mills) / 1000).toFixed(3);
}

/** 保留不足一分的交易尾数。 */
export function amount(mills: number, sign = false) {
  if (mills % 10 === 0) return yuan(mills, sign);
  return (mills < 0 ? "−" : sign ? "+" : "") + (Math.abs(mills) / 1000).toLocaleString("zh-CN", { minimumFractionDigits: 3 });
}
