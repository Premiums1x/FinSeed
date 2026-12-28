import { useEffect } from "react";
import type { InvestFill, InvestQuote, Market } from "@/lib/invest-types";
import type { Fill } from "@/lib/types";
import { fillMarks, theme, useChart } from "./chart-base";
import { clock, isGap, price } from "./invest-parts";

const beijing = (v: number) => new Date(v + 8 * 3600_000).toISOString().slice(11, 19);

/** 真实采样点与两次采样之间的新增成交量。横轴为整段采样时间，未读取的部分留空。 */
export function InvestChart({ quote: q, range, fills, costMills, compact }: { quote: InvestQuote; range: Market["range"]; fills: InvestFill[]; costMills: number | null; compact: boolean }) {
  const { host, chart } = useChart();
  useEffect(() => {
    if (!chart || !range) return;
    const t = theme(host.current!);
    const s = q.samples;
    const from = Date.parse(range.from), to = Date.parse(range.to), pad = Math.max((to - from) * 0.03, 2000);
    // 盘中采样点会越来越密，点太多时只画线，成交量柱同步变窄
    const dense = s.length > 40;
    // 同一次报价的多笔成交合并成一个标记
    const marks = new Map<string, Fill>();
    for (const f of [...fills].reverse()) {
      const at = Date.parse(f.quoteTime);
      if (at < from || at > to) continue;
      const key = f.quoteTime + f.side, old = marks.get(key);
      marks.set(key, { id: f.id, symbol: f.symbol, side: f.side, quantity: f.quantity + (old?.quantity ?? 0), barEndAt: f.quoteTime, priceMills: f.priceMills, amountMills: 0, realizedMills: null, cashAfterMills: 0, plan: null });
    }
    const values = s.map((p) => p.lastMills);
    const hi = Math.max(...values), lo = Math.min(...values), gap = Math.max((hi - lo) * 0.35, 10 ** (3 - q.digits) * 2);
    const min = (lo - gap) / 1000, max = (hi + gap) / 1000;
    const color = q.lastMills >= q.previousCloseMills ? t.up : t.down;
    const right = compact ? 62 : 74;
    const x = { type: "time" as const, min: from - pad, max: to + pad, axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, splitLine: { show: false } };
    const cost = costMills !== null && costMills / 1000 > min && costMills / 1000 < max ? costMills / 1000 : null;
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: t.font },
      grid: [{ left: 6, right, top: 16, height: "62%" }, { left: 6, right, bottom: 26, height: "16%" }],
      tooltip: {
        trigger: "axis", backgroundColor: t.ink, borderWidth: 0, padding: [8, 12], textStyle: { color: t.card, fontSize: 13, fontFamily: t.font },
        formatter: (ps: any) => {
          const i = s.findIndex((x) => Date.parse(x.at) === ps[0].value[0]), p = s[i];
          return p ? `${clock(p.at)}<br/>价格 <b>${price(p.lastMills, q.digits)}</b>${i ? `<br/>新增成交 ${(p.volumeLots - s[i - 1].volumeLots).toLocaleString()} 手` : ""}` : "";
        },
      },
      axisPointer: { link: [{ xAxisIndex: "all" }], lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } },
      xAxis: [
        { ...x, axisLine: { show: false }, axisLabel: { show: false } },
        { ...x, gridIndex: 1, splitNumber: compact ? 2 : 4, axisLabel: { color: t.sub, fontSize: 11, hideOverlap: true, showMinLabel: false, showMaxLabel: false, formatter: beijing } },
      ],
      yAxis: [
        { position: "right", min, max, splitNumber: 4, splitLine: { lineStyle: { color: t.line, opacity: 0.7 } }, axisLabel: { color: t.sub, fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: (v: number) => v.toFixed(q.digits) } },
        { gridIndex: 1, position: "right", splitLine: { show: false }, axisLabel: { show: false } },
      ],
      series: [
        {
          type: "line", data: s.flatMap((p, i) => [...(i && isGap(s[i - 1].at, p.at) ? [[Date.parse(p.at) - 1, null]] : []), [Date.parse(p.at), p.lastMills / 1000]]), symbol: dense ? "none" : "circle", symbolSize: 8, silent: true, z: 3,
          lineStyle: { color, width: 3, cap: "round", join: "round" }, itemStyle: { color, borderColor: t.card, borderWidth: 2 }, areaStyle: { color, opacity: 0.1, origin: "start" },
          markLine: {
            symbol: "none", silent: true, animation: false,
            data: [
              { yAxis: q.lastMills / 1000, lineStyle: { color, type: "dotted", width: 1 }, label: { position: "end", distance: 4, formatter: (q.lastMills / 1000).toFixed(q.digits), color: t.card, backgroundColor: color, padding: [4, 5, 3, 5], borderRadius: 4, fontSize: 12, fontWeight: 700, fontFamily: t.font } },
              ...(cost === null ? [] : [{ yAxis: cost, lineStyle: { color: t.ink, type: "solid", width: 1.5 }, label: { position: "insideEndTop", formatter: "我的成本", color: t.ink, fontSize: 11, fontWeight: 600 } }]),
            ],
          },
        },
        { type: "bar", xAxisIndex: 1, yAxisIndex: 1, barWidth: dense ? (compact ? 1.5 : 3) : compact ? 9 : 16, itemStyle: { color: t.ink, opacity: 0.35, borderRadius: [3, 3, 0, 0] }, data: s.slice(1).map((p, i) => [Date.parse(p.at), p.volumeLots - s[i].volumeLots]) },
        fillMarks([...marks.values()], t),
      ],
    } as any, { replaceMerge: ["series"] });
  }, [chart, host, q, range, fills, costMills, compact]);
  return <div ref={host} className="size-full" role="img" aria-label={`${q.name}的 ${q.samples.length} 次采样价格与新增成交量`} />;
}
