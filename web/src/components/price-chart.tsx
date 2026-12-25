import { useEffect, useMemo, useRef, useState } from "react";
import type { Fill, Quote } from "@/lib/types";
import { digits, priceOf } from "@/lib/replay-format";
import { parts, tone } from "@/lib/utils";
import { candles, fillMarks, focusRing, isUp, theme, timeAxis, useChart } from "./chart-base";

const PAD = 4; // 右侧留白，让最新一根不贴边
const MA = 20;

type Props = { quote: Quote; fills: Fill[]; costMills: number | null; focus: { fill: Fill; key: number } | null; compact: boolean };

export function PriceChart({ quote, fills, costMills, focus, compact }: Props) {
  const { host, chart } = useChart();
  const { bars, previousCloseMills } = quote;
  const [hover, setHover] = useState<number | null>(null);
  const span = compact ? 44 : 76;
  const view = useRef({ span, end: null as number | null }); // end=null 表示跟随最新
  const count = useRef(bars.length);
  count.current = bars.length;

  const average = useMemo(() => {
    let sum = 0;
    return bars.map((b, i) => {
      sum += b.closeMills - (i >= MA ? bars[i - MA].closeMills : 0);
      return i >= MA - 1 ? sum / MA / 1000 : "-";
    });
  }, [bars]);

  useEffect(() => {
    if (!chart) return;
    const onPointer = (e: any) => {
      const i = e.axesInfo?.[0]?.value;
      setHover(typeof i === "number" && i < count.current ? i : null);
    };
    const onZoom = () => {
      const z = (chart.getOption() as any).dataZoom[0];
      const last = count.current + PAD - 1;
      view.current = { span: z.endValue - z.startValue + 1, end: z.endValue >= last - 1 ? null : z.endValue };
    };
    const out = () => setHover(null);
    chart.on("updateAxisPointer", onPointer);
    chart.on("datazoom", onZoom);
    chart.getZr().on("globalout", out);
  }, [chart]);

  useEffect(() => {
    view.current.span = span;
  }, [span]);

  useEffect(() => {
    if (!focus) return;
    const i = bars.findIndex((b) => b.at === focus.fill.barEndAt);
    const end = i + Math.round(view.current.span / 2);
    if (i >= 0) view.current.end = end >= bars.length + PAD - 1 ? null : end;
    // 只在点击成交记录时移动视野
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  useEffect(() => {
    if (!chart) return;
    const t = theme(host.current!);
    const last = bars.at(-1)!;
    const lastColor = previousCloseMills == null ? t.ink : last.closeMills >= previousCloseMills ? t.up : t.down;
    const end = view.current.end ?? bars.length + PAD - 1;
    const tag = (color: string, bg: string) => ({ position: "end" as const, distance: 4, color, backgroundColor: bg, padding: [4, 5, 3, 5], borderRadius: 3, fontSize: 11, fontWeight: 700, fontFamily: t.font });
    const categories = [...bars.map((b) => b.at), ...Array.from({ length: PAD }, (_, i) => `pad${i}`)];
    const right = compact ? 58 : 66;
    const volume = { bottom: 28, height: compact ? "15%" : "17%" };
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: t.font },
      grid: [
        { left: 4, right, top: 32, bottom: compact ? "25%" : "27%" },
        { left: 4, right, ...volume },
      ],
      tooltip: { trigger: "axis", showContent: false },
      axisPointer: { link: [{ xAxisIndex: "all" }], lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } },
      dataZoom: [{ type: "inside", xAxisIndex: [0, 1], startValue: Math.max(0, end - view.current.span + 1), endValue: end, minValueSpan: 20 }],
      xAxis: [
        { type: "category", data: categories, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false } },
        { type: "category", gridIndex: 1, data: categories, ...timeAxis(t) },
      ],
      yAxis: [
        {
          position: "right", scale: true, splitNumber: compact ? 4 : 5, boundaryGap: ["6%", "4%"],
          splitLine: { lineStyle: { color: t.line, opacity: 0.6 } },
          axisLabel: { color: t.sub, fontSize: 11, formatter: (v: number) => v.toFixed(digits(quote.symbol)), showMinLabel: false, showMaxLabel: false },
          axisPointer: { show: !compact, label: { show: true, backgroundColor: t.sub, fontSize: 11, formatter: ({ value }: any) => Number(value).toFixed(digits(quote.symbol)) } },
        },
        { gridIndex: 1, position: "right", splitNumber: 1, splitLine: { show: false }, axisLabel: { show: false }, axisPointer: { show: false } },
      ],
      series: [
        {
          ...candles(bars, t),
          markLine: {
            symbol: "none", silent: true, animation: false,
            data: [
              ...bars.filter((b) => b.at.endsWith("09:35")).map((b) => ({ xAxis: b.at, lineStyle: { color: t.line, type: "solid" as const, width: 1 }, label: { show: false } })),
              ...(previousCloseMills == null ? [] : [{ yAxis: previousCloseMills / 1000, lineStyle: { color: t.sub, opacity: 0.6, type: "dashed" as const }, label: { position: "insideEndTop" as const, opacity: 1, formatter: "昨收", color: t.sub, backgroundColor: t.card, padding: [2, 3], fontSize: 11 } }]),
              ...(costMills == null ? [] : [{ yAxis: costMills / 1000, lineStyle: { color: t.ink, type: "solid" as const, width: 1.5 }, label: { position: "insideStartBottom" as const, formatter: "我的成本", color: t.ink, fontSize: 11, fontWeight: 600 } }]),
              { yAxis: last.closeMills / 1000, lineStyle: { color: lastColor, type: "dotted" as const, width: 1 }, label: { ...tag(t.card, lastColor), formatter: (last.closeMills / 1000).toFixed(digits(quote.symbol)) } },
            ],
          },
        },
        { type: "line", data: average, symbol: "none", silent: true, lineStyle: { color: t.what, opacity: 0.75, width: 1.6 }, z: 1 },
        {
          type: "bar", xAxisIndex: 1, yAxisIndex: 1, barMaxWidth: 20,
          data: bars.map((b) => ({ value: b.volume, itemStyle: { color: isUp(b) ? t.up : t.down, opacity: 0.5 } })),
        },
        fillMarks(fills, t),
        focusRing(focus?.fill, t),
      ],
    } as any, { replaceMerge: ["series"] });
  }, [chart, bars, average, previousCloseMills, fills, costMills, focus, compact]);

  const bar = bars[hover ?? bars.length - 1] ?? bars.at(-1)!;
  const { short, time } = parts(bar.at);
  const cell = (k: string, v: number) => (
    <span>
      {k} <b className={`font-medium ${tone(v - bar.openMills)}`}>{priceOf(quote.symbol, v)}</b>
    </span>
  );
  return (
    <div className="relative h-full min-h-0">
      <div className="pointer-events-none absolute inset-x-1 top-1 z-10 flex gap-x-3 overflow-hidden whitespace-nowrap text-xs text-ink-2">
        <span className="text-ink">{short} {time}</span>
        {!compact && cell("开", bar.openMills)}
        {cell("高", bar.highMills)}
        {cell("低", bar.lowMills)}
        {cell("收", bar.closeMills)}
        <span>量 {(bar.volume / 10000).toFixed(1)}万</span>
        {!compact && <span className="ml-auto flex items-center gap-1.5"><i className="h-0.5 w-4 rounded bg-what" />{MA} 根均线</span>}
      </div>
      <div ref={host} className="size-full" role="img" aria-label={`${quote.name} 5 分钟 K 线与成交量，最新价 ${priceOf(quote.symbol, bars.at(-1)!.closeMills)} 元`} />
    </div>
  );
}
