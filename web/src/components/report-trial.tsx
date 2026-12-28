import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { PositionGauge } from "@/components/position-gauge";
import { amount as yuan, unit } from "@/lib/replay-format";
import { bpsText, scaleMills, trialWeightBps, TRIAL_REASON } from "@/lib/report-format";
import type { Metrics, PathPoint, Trial } from "@/lib/report-types";
import { cn, parts, tone } from "@/lib/utils";
import { theme, useChart } from "./chart-base";

/** 只改数量，买卖时间和价格不变：实际与试算两条曲线用同一段行情。 */
function TrialChart({ path, symbol, actualQty, trialQty, compact }: { path: PathPoint[]; symbol: string; actualQty: number; trialQty: number; compact: boolean }) {
  const { host, chart } = useChart();

  useEffect(() => {
    if (!chart || path.length < 2) return;
    const t = theme(host.current!);
    const n = path.length;
    // 坐标范围以较大的数量为准：往少了拖，刻度不动，差距一目了然
    const top = Math.max(trialQty, actualQty) / 1000;
    const per = (q: number) => path.map((p) => (p.pnlMills / actualQty) * q / 1000);
    const actual = per(actualQty);
    const trial = per(trialQty);
    const units = path.map((p) => (p.pnlMills / actualQty) * top);
    const hi = Math.max(0, ...units);
    const lo = Math.min(0, ...units);
    const gap = (hi - lo || 1) * 0.2;
    const stamp = (i: number) => parts(path[i].at);
    const multi = stamp(0).date !== stamp(n - 1).date;
    const label = (i: number) =>
      i === 0 ? "买入前" : i === n - 1 ? "清仓" : multi ? stamp(i).m + "/" + stamp(i).d + " " + stamp(i).time : stamp(i).time;
    const line = (values: number[], color: string, width: number, trialLine: boolean) => ({
      type: "line" as const,
      data: values,
      animation: false,
      silent: true,
      symbol: "circle" as const,
      showSymbol: n <= 14,
      symbolSize: trialLine ? 8 : 6,
      lineStyle: { color, width, cap: "round" as const, join: "round" as const },
      itemStyle: { color, borderColor: t.card, borderWidth: 1.5 },
      markPoint: {
        animation: false,
        silent: true,
        symbol: "circle" as const,
        symbolSize: trialLine ? 15 : 12,
        itemStyle: { color, borderColor: t.card, borderWidth: 3 },
        label: { show: false },
        data: [{ coord: [n - 1, values[n - 1]] }],
      },
    });

    chart.setOption(
      {
        animation: false,
        textStyle: { fontFamily: t.font },
        grid: { left: 14, right: compact ? 50 : 64, top: 14, bottom: 30 },
        tooltip: {
          trigger: "axis",
          backgroundColor: t.ink,
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: t.card, fontSize: 13, fontFamily: t.font },
          formatter: (ps: any) => {
            const i = ps[0].dataIndex;
            const u = path[i].pnlMills / actualQty;
            return (
              label(i) +
              "<br/>实际 " + actualQty + " " + unit(symbol) + "　<b>" + yuan(u * actualQty, true) + "</b>" +
              "<br/>试算 " + trialQty + " " + unit(symbol) + "　<b>" + yuan(u * trialQty, true) + "</b>"
            );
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
          axisLabel: {
            color: t.sub,
            fontSize: 11,
            showMinLabel: false,
            showMaxLabel: false,
            hideOverlap: true,
            formatter: (v: number) => (Math.abs(v) < 1e-9 ? "0" : (v > 0 ? "+" : "−") + (Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1))),
          },
        },
        series: [
          { ...line(actual, t.ink, 2.5, false), z: 3, markLine: { symbol: "none", silent: true, animation: false, data: [{ yAxis: 0 }], lineStyle: { color: t.sub, type: "dashed" }, label: { show: false } } },
          { ...line(trial, t.what, 4, true), z: 4, areaStyle: { color: t.what, opacity: 0.14, origin: 0 } },
        ],
      } as any,
      { replaceMerge: ["series"] },
    );
  }, [chart, host, path, symbol, actualQty, trialQty, compact]);

  return <div ref={host} className="size-full" role="img" aria-label="实际与试算数量在持有期间的盈亏曲线" />;
}

/** 用金额变化说明数量的影响，不评价决定好坏。 */
function compare(diff: number, final: number, trialFinal: number, low: number, trialLow: number) {
  if (diff === 0) return "和实际数量一样。";
  const d = trialFinal - final;
  const verb = final > 0 ? (d < 0 ? "少赚" : "多赚") : d > 0 ? "少亏" : "多亏";
  const first = final === 0 ? "最后都是不赚不亏" : "最后" + verb + " " + yuan(Math.abs(d)) + " 元";
  return low < 0
    ? first + "，途中最深的浮亏从 " + yuan(-low) + " 元" + (diff < 0 ? "缩小" : "扩大") + "到 " + yuan(-trialLow) + " 元。"
    : first + "，持有期间每次收盘都没有浮亏。";
}

type Column = { name: string; qty: number; pnl: number; low: number; weightBps: number; className: string; trial?: boolean };

/**
 * 仓位对照：实际操作、原始计划和其他试算数量放在一起看。
 * 实际与按计划两列直接用服务端核算结果；试算列按数量线性缩放，明确标注为试算，
 * 数量被限制在服务端返回的 maxQty 之内。
 */
export function TrialLab({ metrics, symbol, entryPriceMills, compact }: { metrics: Metrics; symbol: string; entryPriceMills: number; compact: boolean }) {
  const trial = metrics.trial as Trial;
  const max = trial.maxQty;
  const planned = trial.plannedQty;
  // 默认取实际数量的一半：三列各不相同，按计划那一列点一下就能对齐
  const [qty, setQty] = useState(() => Math.min(max, Math.max(1, Math.floor(trial.actualQty / 2))));
  const [text, setText] = useState(String(qty));

  const pick = (n: number) => {
    const v = Math.max(1, Math.min(max, n));
    setQty(v);
    setText(String(v));
  };

  const weightBps = (q: number) => trialWeightBps(trial, entryPriceMills, q);
  const trialFinal = scaleMills(metrics.realizedMills, qty, trial.actualQty);
  const trialLow = scaleMills(metrics.lowUnrealizedMills, qty, trial.actualQty);
  const trialWeight = weightBps(qty);
  const ratio = trialWeight / 10000;
  const fullQty = Math.max(qty, ratio > 0 ? Math.round(qty / ratio) : max);

  const columns: Column[] = [
    { name: "实际", qty: trial.actualQty, pnl: metrics.realizedMills, low: metrics.lowUnrealizedMills, weightBps: metrics.entryWeightBps, className: "border border-line border-l-4 border-l-ink bg-field" },
    ...(planned !== null && planned >= 1
      ? [{ name: "按计划", qty: planned, pnl: trial.plannedRealizedMills ?? 0, low: trial.plannedLowMills ?? 0, weightBps: trial.plannedWeightBps ?? 0, className: "border border-what/20 bg-what-soft" }]
      : []),
    { name: "试算", qty, pnl: trialFinal, low: trialLow, weightBps: trialWeight, className: "border border-dashed border-what/45 bg-what-soft", trial: true },
  ];

  const round11 = "grid size-11 max-sm:size-10 shrink-0 place-items-center rounded-full border border-line bg-paper text-ink transition-colors hover:bg-what-soft active:scale-95";
  const chip = (on: boolean) => cn("h-10 rounded-full px-4 text-sm font-bold transition-colors", on ? "bg-ink text-paper" : "bg-field hover:bg-what-soft");
  const half = Math.floor(trial.actualQty / 2);

  return (
    <section id="lab" className="scroll-mt-0 border-t border-line bg-field">
      <div className="mx-auto max-w-[1440px] px-3 pb-10 pt-10 lg:px-10 lg:pb-14 lg:pt-9">
        <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 px-2 text-ink">
          <h2 className="display flex flex-wrap items-center gap-x-3 gap-y-1 text-[clamp(26px,3.6vw,52px)] max-sm:gap-x-2">
            如果当时买
            <span className="flex items-center gap-2">
              <button type="button" aria-label={"减少 1 " + unit(symbol)} className={round11} onClick={() => pick(qty - 1)}>
                <Minus className="size-5" />
              </button>
              <input
                id="trial"
                inputMode="numeric"
                autoComplete="off"
                aria-label="试算数量"
                value={text}
                style={{ width: Math.max(2.1, text.length * 0.65 + 0.5) + "em" }}
                className="figure rounded-2xl border-2 border-what/35 bg-paper py-1 text-center text-what outline-none focus:border-what"
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 5);
                  setText(v);
                  if (Number(v) >= 1 && Number(v) <= max) setQty(Number(v));
                }}
                onBlur={() => pick(Number(text) || qty)}
              />
              <button type="button" aria-label={"增加 1 " + unit(symbol)} className={round11} onClick={() => pick(qty + 1)}>
                <Plus className="size-5" />
              </button>
            </span>
            {unit(symbol)}
          </h2>
          <p className="max-w-[27em] text-[17px] font-medium text-ink-2 lg:min-h-[3.2em]" aria-live="polite">
            {compare(qty - trial.actualQty, metrics.realizedMills, trialFinal, metrics.lowUnrealizedMills, trialLow)}
          </p>
        </div>

        <div className="mt-5 grid gap-5 rounded-[28px] border border-line bg-paper p-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8 lg:p-7">
          <div className="min-w-0">
            <div className="flex flex-wrap gap-5 text-sm font-bold">
              <span className="flex items-center gap-2">
                <i className="h-1 w-5 rounded bg-ink" />实际 {trial.actualQty} {unit(symbol)}
              </span>
              <span className="flex items-center gap-2 text-what">
                <i className="h-1.5 w-5 rounded bg-what" />试算 {qty} {unit(symbol)}
              </span>
            </div>
            <div className="mt-2 h-[210px] lg:h-[clamp(200px,calc(100dvh-490px),340px)]">
              <TrialChart path={metrics.path} symbol={symbol} actualQty={trial.actualQty} trialQty={qty} compact={compact} />
            </div>
            <PositionGauge
              size="lg"
              tone="what"
              className="mt-5"
              value={Math.min(1, ratio)}
              actual={metrics.entryWeightBps / 10000}
              plan={null}
              slider={{ value: qty, max: fullQty, onChange: pick, label: "试算数量", unit: unit(symbol) }}
            />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {planned !== null && planned >= 1 && (
                <button type="button" className={chip(qty === planned)} onClick={() => pick(planned)}>
                  按计划 {planned} {unit(symbol)}
                </button>
              )}
              {trial.actualQty > 1 && (
                <button type="button" className={chip(qty === half)} onClick={() => pick(half)}>
                  少买一半
                </button>
              )}
              <button type="button" className={chip(qty === trial.actualQty)} onClick={() => pick(trial.actualQty)}>
                和实际一样
              </button>
              <span className="text-sm text-ink-2 lg:ml-auto">当时最多可买 {max} {unit(symbol)}</span>
            </div>
            {planned === null && metrics.trialReason && <p className="mt-3 text-sm text-ink-2">{TRIAL_REASON[metrics.trialReason]}</p>}
            {planned === 0 && <p className="mt-3 text-sm text-ink-2">{TRIAL_REASON.ZERO_QUANTITY}</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            {columns.map((c) => (
              <dl key={c.name} className={cn("flex flex-col justify-center rounded-[22px] p-4 lg:p-6", c.className)}>
                <div className="flex items-baseline justify-between gap-2">
                  <dt className={cn("font-extrabold", c.trial && "text-what")}>
                    {c.name}
                    {c.trial && <span className="ml-2 rounded-full bg-what/15 px-2 py-0.5 text-xs font-bold">非实际成交</span>}
                  </dt>
                  <dd className="figure text-[15px]">
                    {c.qty} {unit(symbol)}
                    <span className="text-ink-2 max-sm:block">　{bpsText(c.weightBps, false, 1)}</span>
                  </dd>
                </div>
                <dt className="sr-only">最终收益</dt>
                <dd className={cn("figure mt-2 text-[clamp(27px,3.4vw,46px)]", tone(c.pnl))}>{yuan(c.pnl, true)}</dd>
                <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                  <dt className="text-ink-2">最低收盘浮盈亏</dt>
                  <dd className={cn("figure text-[17px]", tone(c.low))}>{yuan(c.low, true)}</dd>
                </div>
              </dl>
            ))}
          </div>
        </div>
        <p className="mt-4 px-2 text-sm text-ink-2">
          只改数量，买卖时间和价格不变。实际与按计划两列是服务端核算结果，试算列按数量等比例推算，不会改动账户，也没有计手续费。
        </p>
      </div>
    </section>
  );
}

/** 分批交易时没有数量试算，说明原因并保留逐笔记录。 */
export function TrialClosed({ reason }: { reason: Metrics["trialReason"] }) {
  return (
    <section id="lab" className="mx-auto max-w-[1100px] px-5 py-12 lg:px-10">
      <h2 className="display text-3xl">这一轮不做数量试算</h2>
      <p className="mt-3 max-w-[44em] text-ink-2">{reason ? TRIAL_REASON[reason] : "这一轮的成交记录不完整，无法按数量试算。"}</p>
    </section>
  );
}
