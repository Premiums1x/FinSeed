import { BarChart, CandlestickChart, EffectScatterChart, LineChart, ScatterChart } from "echarts/charts";
import { AxisPointerComponent, DataZoomInsideComponent, GridComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef, useState } from "react";
import type { Bar, Fill } from "@/lib/types";

echarts.use([
  BarChart, CandlestickChart, EffectScatterChart, LineChart, ScatterChart, AxisPointerComponent, DataZoomInsideComponent,
  GridComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, TooltipComponent, CanvasRenderer, LabelLayout,
]);

export function useChart() {
  const host = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<echarts.ECharts | null>(null);
  useEffect(() => {
    const el = host.current!;
    const c = echarts.init(el);
    setChart(c);
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el);
    // Canvas 不会等待网页字体，加载后重绘一次
    Promise.all([document.fonts.load('700 12px "Archivo Variable"'), document.fonts.load('700 12px "Noto Sans SC Variable"', "买卖昨收我的成本最低")]).then(() => !c.isDisposed() && c.resize());
    return () => {
      ro.disconnect();
      c.dispose();
    };
  }, []);
  return { host, chart };
}

/** 从图表所在容器读取变量，因此夜色与纸面场景各取各的配色 */
export const theme = (el: Element) => {
  const s = getComputedStyle(el);
  const v = (n: string) => s.getPropertyValue(n).trim();
  return { ink: v("--ink"), sub: v("--ink-2"), card: v("--chart-ground") || v("--paper"), line: v("--line"), up: v("--up"), down: v("--down"), what: v("--what"), font: v("--font-ui") };
};
type Theme = ReturnType<typeof theme>;

export const isUp = (b: Bar) => b.closeMills >= b.openMills;

export const candles = (bars: Bar[], t: Theme) => ({
  type: "candlestick" as const,
  data: bars.map((b) => [b.openMills, b.closeMills, b.lowMills, b.highMills].map((v) => v / 1000)),
  // 涨空心、跌实心：不依赖颜色也能分辨方向
  itemStyle: { color: t.card, color0: t.down, borderColor: t.up, borderColor0: t.down, borderWidth: 1.5 },
  barMaxWidth: 20,
  animation: false,
});

export const timeAxis = (t: Theme) => ({
  axisLine: { lineStyle: { color: t.line } },
  axisTick: { show: false },
  axisLabel: {
    color: t.sub, fontSize: 11, fontFamily: t.font, hideOverlap: true, margin: 9,
    interval: (_: number, v: string) => /(09:35|10:30|11:30|14:00)$/.test(v),
    formatter: (v: string) => (v.endsWith("09:35") ? `${Number(v.slice(5, 7))}/${Number(v.slice(8, 10))}` : v.slice(11)),
  },
});

/** 实际成交：圆点落在成交价上，买在下、卖在上。 */
export const fillMarks = (fills: Fill[], t: Theme) => ({
  type: "scatter" as const,
  z: 12,
  symbolSize: 11,
  silent: true,
  animation: false,
  labelLayout: { hideOverlap: true },
  data: fills.map((f) => {
    const buy = f.side === "BUY";
    return {
      value: [f.barEndAt, f.priceMills / 1000],
      itemStyle: { opacity: 1, color: buy ? t.ink : t.card, borderColor: buy ? t.card : t.ink, borderWidth: 2.5 },
      label: {
        show: true, position: (buy ? "bottom" : "top") as "bottom" | "top", distance: 16, formatter: `${buy ? "买" : "卖"} ${f.quantity}`,
        color: buy ? t.card : t.ink, backgroundColor: buy ? t.ink : t.card, borderColor: t.ink, borderWidth: 1.5,
        borderRadius: 7, padding: [5, 8, 4, 8], fontSize: 13, fontWeight: 800, fontFamily: t.font,
      },
    };
  }),
});

export const focusRing = (f: Fill | null | undefined, t: Theme) => ({
  type: "effectScatter" as const,
  z: 11,
  silent: true,
  symbolSize: 12,
  rippleEffect: { scale: 3.6, brushType: "stroke" as const, period: 2.4 },
  itemStyle: { color: t.what },
  data: f ? [[f.barEndAt, f.priceMills / 1000]] : [],
});
