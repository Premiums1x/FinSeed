import { useEffect } from "react";
import { amount as yuan } from "@/lib/replay-format";
import type { PathPoint } from "@/lib/report-types";
import { parts } from "@/lib/utils";
import { theme, useChart } from "./chart-base";

/**
 * 本轮收益变化曲线。数据直接来自服务端 metrics.path，
 * 前端不重算，也不把它和行情混在一起。
 * 持仓周期很长时只画线不画点，横轴标签自动避让。
 */
export function PathChart({
  path,
  lowAt,
  focusAt,
  compact,
}: {
  path: PathPoint[];
  /** 服务端给出的最低收盘浮盈亏时刻 */
  lowAt: string;
  /** 点击右侧时刻列表后高亮的那一根 */
  focusAt: string | null;
  compact: boolean;
}) {
  const { host, chart } = useChart();

  useEffect(() => {
    if (!chart || path.length < 2) return;
    const t = theme(host.current!);
    const n = path.length;
    const values = path.map((p) => p.pnlMills / 1000);
    const hi = Math.max(0, ...values);
    const lo = Math.min(0, ...values);
    const gap = (hi - lo || 1) * 0.18;
    const stamp = (i: number) => parts(path[i].at);
    const multi = stamp(0).date !== stamp(n - 1).date;
    const label = (i: number) =>
      i === 0 ? "买入前" : i === n - 1 ? "清仓" : multi ? stamp(i).m + "/" + stamp(i).d + " " + stamp(i).time : stamp(i).time;
    const lowIndex = path.findIndex((p) => p.at === lowAt);
    const focusIndex = focusAt ? path.findIndex((p) => p.at === focusAt) : -1;
    const axisValue = (v: number) => (Math.abs(v) < 1e-9 ? "0" : (v > 0 ? "+" : "−") + (Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)));

    chart.setOption(
      {
        animation: false,
        textStyle: { fontFamily: t.font },
        grid: { left: 8, right: compact ? 52 : 64, top: 20, bottom: 30 },
        tooltip: {
          trigger: "axis",
          backgroundColor: t.ink,
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: t.card, fontSize: 13, fontFamily: t.font },
          formatter: (ps: any) => {
            const i = ps[0].dataIndex;
            return label(i) + "<br/>本轮盈亏 <b>" + yuan(path[i].pnlMills, true) + "</b> 元";
          },
        },
        axisPointer: { lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } },
        xAxis: {
          type: "category",
          data: path.map((_, i) => i),
          boundaryGap: false,
          axisTick: { show: false },
          axisLine: { onZero: false, lineStyle: { color: t.line } },
          axisLabel: {
            color: t.sub,
            fontSize: 12,
            margin: 10,
            hideOverlap: true,
            showMinLabel: true,
            showMaxLabel: true,
            alignMinLabel: "left",
            alignMaxLabel: "right",
            formatter: (_: string, i: number) => label(i),
          },
        },
        yAxis: {
          position: "right",
          min: lo - gap,
          max: hi + gap,
          splitNumber: 4,
          splitLine: { lineStyle: { color: t.line } },
          axisLabel: { color: t.sub, fontSize: 11, showMinLabel: false, showMaxLabel: false, hideOverlap: true, formatter: (v: number) => axisValue(v) },
        },
        series: [
          {
            type: "line",
            data: values,
            animation: false,
            symbol: "circle",
            showSymbol: n <= 30,
            symbolSize: 6,
            lineStyle: { color: t.ink, width: 2.5, cap: "round", join: "round" },
            itemStyle: { color: t.ink, borderColor: t.card, borderWidth: 1.5 },
            areaStyle: { color: t.ink, opacity: 0.08, origin: 0 },
            markLine: {
              symbol: "none",
              silent: true,
              animation: false,
              data: [
                { yAxis: 0, lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } },
                ...(focusIndex >= 0 ? [{ xAxis: focusIndex, lineStyle: { color: t.what, width: 2 }, label: { show: false } }] : []),
              ],
            },
            markPoint: {
              animation: false,
              silent: true,
              symbol: "circle",
              symbolSize: 13,
              itemStyle: { color: t.what, borderColor: t.card, borderWidth: 3 },
              label: { show: false },
              data: [
                { coord: [n - 1, values[n - 1]] },
                ...(lowIndex >= 0 && path[lowIndex].pnlMills < 0 ? [{ coord: [lowIndex, values[lowIndex]] }] : []),
              ],
            },
          },
        ],
      } as any,
      { replaceMerge: ["series"] },
    );
  }, [chart, host, path, lowAt, focusAt, compact]);

  return <div ref={host} className="size-full" role="img" aria-label="本轮收益变化曲线，从买入前到清仓" />;
}
