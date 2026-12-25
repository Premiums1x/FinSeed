import { useEffect } from "react";
import type { Analysis } from "@/lib/review";
import type { Bar, Fill, Round } from "@/lib/types";
import { digits, unit, amount as yuan, priceOf } from "@/lib/replay-format";
import { parts } from "@/lib/utils";
import { candles, fillMarks, focusRing, theme, timeAxis, useChart } from "./chart-base";

export type Moment = "buy" | "low" | "sell";

/** 当时的行情：持仓前后各留一段，持仓区间加底色，可定位到买入、最低、卖出。 */
export function MomentChart({ bars, round, data, moment, compact }: { bars: Bar[]; round: Round; data: Analysis; moment: Moment | null; compact: boolean }) {
  const { host, chart } = useChart();
  useEffect(() => {
    if (!chart) return;
    const t = theme(host.current!);
    const { buy, sell } = round;
    const b = Math.max(0, bars.findIndex((x) => x.at === buy.barEndAt));
    const s = Math.max(b, bars.findIndex((x) => x.at === sell.barEndAt));
    const shown = bars.slice(Math.max(0, b - (compact ? 9 : 16)), s + (compact ? 5 : 9));
    const at = shown.map((x) => x.at);
    const lowClose = data.low.closeMills;
    const target: Fill | null = moment === "buy" ? buy : moment === "sell" ? sell : moment === "low" ? { ...buy, barEndAt: data.low.at, priceMills: lowClose } : null;
    let range = { startValue: 0, endValue: at.length - 1 };
    if (target && at.length > 60) {
      const i = at.indexOf(target.barEndAt);
      if (i >= 0) range = { startValue: Math.max(0, i - 22), endValue: Math.min(at.length - 1, i + 22) };
    }
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: t.font },
      grid: { left: 4, right: compact ? 54 : 64, top: 40, bottom: 28 },
      tooltip: {
        trigger: "axis", backgroundColor: t.ink, borderWidth: 0, padding: [8, 12], textStyle: { color: t.card, fontSize: 13, fontFamily: t.font },
        formatter: (ps: any) => {
          const x = shown[ps[0].dataIndex];
          const p = parts(x.at);
          return `${p.short} ${p.time}<br/>开 ${priceOf(buy.symbol, x.openMills)}　收 ${priceOf(buy.symbol, x.closeMills)}<br/>高 ${priceOf(buy.symbol, x.highMills)}　低 ${priceOf(buy.symbol, x.lowMills)}`;
        },
      },
      axisPointer: { lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } },
      dataZoom: [{ type: "inside", minValueSpan: 8, zoomOnMouseWheel: "ctrl", moveOnMouseWheel: false, ...range }],
      xAxis: { type: "category", data: at, ...timeAxis(t) },
      yAxis: { position: "right", scale: true, splitNumber: 4, boundaryGap: ["12%", "10%"], splitLine: { lineStyle: { color: t.line } }, axisLabel: { color: t.sub, fontSize: 11, formatter: (v: number) => v.toFixed(digits(buy.symbol)), showMinLabel: false, showMaxLabel: false } },
      series: [
        { ...candles(shown, t), markArea: { silent: true, animation: false, itemStyle: { color: t.what, opacity: 0.09 }, data: [[{ xAxis: buy.barEndAt }, { xAxis: sell.barEndAt }]] } },
        fillMarks(round.fills, t),
        focusRing(target, t),
      ],
    } as any, { replaceMerge: ["series"] });
  }, [chart, host, bars, round, data, moment, compact]);
  return <div ref={host} className="size-full" role="img" aria-label="买卖前后的 5 分钟 K 线，标出买入与卖出位置" />;
}

/** 横轴只取持仓区间并铺满全宽，持有一两根也能看清。 */
export function OutcomeChart({ round, data, trial, compact }: { round: Round; data: Analysis; trial: number; compact: boolean }) {
  const { host, chart } = useChart();
  useEffect(() => {
    if (!chart) return;
    const t = theme(host.current!);
    const qty = round.buy.quantity;
    const n = data.path.length;
    // 坐标范围以较大的数量为准：往少了拖，刻度不动，差距一目了然
    const top = Math.max(trial, qty) / 1000;
    const units = data.path.map((p) => (p.pnlMills / qty) * top);
    const hi = Math.max(0, ...units), lo = Math.min(0, ...units);
    const gap = (hi - lo || 1) * 0.2;
    const lowIndex = data.path.findIndex((p) => p.at === data.low.at);
    const stamp = (i: number) => parts(data.path[i].at);
    const multi = stamp(0).date !== stamp(n - 1).date;
    const label = (i: number) => (i === 0 ? "买入前" : i === n - 1 ? "卖出" : multi ? `${stamp(i).m}/${stamp(i).d} ${stamp(i).time}` : stamp(i).time);
    const line = (q: number, color: string, width: number, trialLine: boolean) => ({
      type: "line", data: data.path.map((p) => ((p.pnlMills / qty) * q) / 1000), animation: false, silent: true,
      symbol: "circle", showSymbol: n <= 14, symbolSize: trialLine ? 8 : 6, lineStyle: { color, width, cap: "round", join: "round" }, itemStyle: { color, borderColor: t.card, borderWidth: 1.5 },
      markPoint: {
        animation: false, silent: true, symbol: "circle", symbolSize: trialLine ? 15 : 12, itemStyle: { color, borderColor: t.card, borderWidth: 3 }, label: { show: false },
        data: [{ coord: [n - 1, (round.realizedMills / qty * q) / 1000] }, ...((data.low.unrealizedMills / qty) < 0 ? [{ coord: [lowIndex, ((data.low.unrealizedMills / qty) * q) / 1000] }] : [])],
      },
    });
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: t.font },
      grid: { left: 14, right: compact ? 50 : 64, top: 14, bottom: 30 },
      tooltip: {
        trigger: "axis", backgroundColor: t.ink, borderWidth: 0, padding: [8, 12], textStyle: { color: t.card, fontSize: 13, fontFamily: t.font },
        formatter: (ps: any) => {
          const i = ps[0].dataIndex, u = data.path[i].pnlMills / qty;
          return `${label(i)}<br/>实际 ${qty} ${unit(round.buy.symbol)}　<b>${yuan(u * qty, true)}</b><br/>试算 ${trial} ${unit(round.buy.symbol)}　<b>${yuan(u * trial, true)}</b>`;
        },
      },
      axisPointer: { lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } },
      xAxis: {
        type: "category", data: data.path.map((_, i) => i), boundaryGap: false, axisTick: { show: false }, axisLine: { onZero: false, lineStyle: { color: t.line } },
        axisLabel: { color: t.sub, fontSize: 12, margin: 10, hideOverlap: true, showMinLabel: true, showMaxLabel: true, alignMinLabel: "left", alignMaxLabel: "right", formatter: (_: string, i: number) => label(i) },
      },
      yAxis: { position: "right", min: lo - gap, max: hi + gap, splitNumber: 4, splitLine: { lineStyle: { color: t.line } }, axisLabel: { color: t.sub, fontSize: 11, showMinLabel: false, showMaxLabel: false, hideOverlap: true, formatter: (v: number) => (Math.abs(v) < 1e-9 ? "0" : `${v > 0 ? "+" : "−"}${Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}`) } },
      series: [
        { ...line(qty, t.ink, 2.5, false), z: 3, markLine: { symbol: "none", silent: true, animation: false, data: [{ yAxis: 0 }], lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } } },
        { ...line(trial, t.what, 4, true), z: 4, areaStyle: { color: t.what, opacity: 0.14, origin: 0 } },
      ],
    } as any, { replaceMerge: ["series"] });
  }, [chart, host, round, data, trial, compact]);
  return <div ref={host} className="size-full" role="img" aria-label="实际与试算数量在持仓期间的盈亏曲线" />;
}
