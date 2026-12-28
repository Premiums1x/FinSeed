import { useEffect } from "react";
import type { Bar, Fill } from "@/lib/types";
import { digits, priceOf } from "@/lib/replay-format";
import { parts, tone } from "@/lib/utils";
import { candles, fillMarks, theme, timeAxis, useChart } from "./chart-base";

/**
 * 证据窗口的 K 线。
 * 只接收调用方已经裁剪过的 K 线：决策视图截止 decisionAt，成交视图截止 anchorAt。
 * 图表本身不做任何时间外推：不画均线，不补未来空位，
 * 纵轴、提示框和成交标记都只来自传入的数据，因此不会泄露后续行情。
 */
export function EvidenceChart({
  bars,
  symbol,
  marks,
  nowAt,
  nowLabel,
  compact,
}: {
  bars: Bar[];
  symbol: string;
  /** 只包含截止时刻之前的成交 */
  marks: Fill[];
  /** 当前视角的时间线 */
  nowAt: string;
  nowLabel: string;
  compact: boolean;
}) {
  const { host, chart } = useChart();

  useEffect(() => {
    if (!chart || !bars.length) return;
    const t = theme(host.current!);
    const at = bars.map((b) => b.at);
    const window = 60;
    const range = at.length > window ? { startValue: at.length - window, endValue: at.length - 1 } : { startValue: 0, endValue: at.length - 1 };
    chart.setOption(
      {
        animation: false,
        textStyle: { fontFamily: t.font },
        grid: { left: 4, right: compact ? 56 : 66, top: 30, bottom: 28 },
        tooltip: {
          trigger: "axis",
          backgroundColor: t.ink,
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: t.card, fontSize: 13, fontFamily: t.font },
          formatter: (ps: any) => {
            const x = bars[ps[0].dataIndex];
            if (!x) return "";
            const p = parts(x.at);
            return (
              p.short + " " + p.time +
              "<br/>开 " + priceOf(symbol, x.openMills) + "　收 " + priceOf(symbol, x.closeMills) +
              "<br/>高 " + priceOf(symbol, x.highMills) + "　低 " + priceOf(symbol, x.lowMills)
            );
          },
        },
        axisPointer: { lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } },
        dataZoom: [{ type: "inside", minValueSpan: 8, zoomOnMouseWheel: "ctrl", moveOnMouseWheel: false, ...range }],
        xAxis: { type: "category", data: at, ...timeAxis(t) },
        yAxis: {
          position: "right",
          scale: true,
          splitNumber: 4,
          boundaryGap: ["12%", "10%"],
          splitLine: { lineStyle: { color: t.line } },
          axisLabel: { color: t.sub, fontSize: 11, formatter: (v: number) => v.toFixed(digits(symbol)), showMinLabel: false, showMaxLabel: false },
        },
        series: [
          {
            ...candles(bars, t),
            markLine: {
              symbol: "none",
              silent: true,
              animation: false,
              data: at.includes(nowAt)
                ? [
                    {
                      xAxis: nowAt,
                      lineStyle: { color: t.what, width: 2, type: "solid" },
                      label: {
                        show: true,
                        position: "end",
                        distance: 8,
                        formatter: nowLabel,
                        color: t.card,
                        backgroundColor: t.what,
                        padding: [4, 7],
                        borderRadius: 5,
                        fontSize: 11,
                        fontWeight: 700,
                        fontFamily: t.font,
                      },
                    },
                  ]
                : [],
            },
          },
          fillMarks(marks, t),
        ],
      } as any,
      { replaceMerge: ["series"] },
    );
  }, [chart, host, bars, symbol, marks, nowAt, nowLabel, compact]);

  const last = bars.at(-1);
  if (!last) return null;
  const cell = (k: string, v: number) => (
    <span>
      {k} <b className={"font-medium " + tone(v - last.openMills)}>{priceOf(symbol, v)}</b>
    </span>
  );
  return (
    <div className="relative h-full min-h-0">
      <div className="pointer-events-none absolute inset-x-1 top-1 z-10 flex gap-x-3 overflow-hidden whitespace-nowrap text-xs text-ink-2">
        <span className="text-ink">
          {parts(last.at).short} {parts(last.at).time}
        </span>
        {cell("开", last.openMills)}
        {cell("高", last.highMills)}
        {cell("低", last.lowMills)}
        {cell("收", last.closeMills)}
      </div>
      <div ref={host} className="size-full" role="img" aria-label={"截至 " + parts(last.at).short + " " + parts(last.at).time + " 的 5 分钟 K 线"} />
    </div>
  );
}
