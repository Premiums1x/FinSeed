import { Crosshair } from "lucide-react";
import { amount as yuan, priceOf, unit } from "@/lib/replay-format";
import type { ReportDetail } from "@/lib/report-types";
import { cn, parts, tone } from "@/lib/utils";

/**
 * 逐笔成交记录。数量、价格、成交后剩余数量与成本都来自服务端 evidence，
 * 前端不重算。每一笔都能直接打开当时的行情窗口。
 */
export function Trades({ report, onOpen }: { report: ReportDetail; onOpen: (ids: string[], index: number) => void }) {
  const symbol = report.symbol;
  if (report.evidence.length === 0) return null;
  return (
    <section id="trades" className="scroll-mt-6">
      <div className="mx-auto w-full max-w-[1440px] px-5 py-12 lg:px-10 lg:py-16">
        <h2 className="display text-[clamp(30px,3.6vw,52px)]">这 {report.evidence.length} 笔成交</h2>
        <p className="mt-2 max-w-[44em] text-ink-2">
          每一笔都能打开当时的行情：下单前你看到什么，和订单真正成交时发生了什么。
        </p>
        <ol className="my-7 divide-y divide-line rounded-[28px] bg-paper px-6 py-2 lg:px-8">
          {report.evidence.map((item, i) => {
            const fill = item.fill;
            const at = parts(fill.barEndAt);
            const buy = fill.side === "BUY";
            return (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-full font-black", buy ? "bg-ink text-paper" : "border-2 border-ink")}>
                    {buy ? "买" : "卖"}
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold">
                      {buy ? "买入" : "卖出"} {fill.quantity} {unit(symbol)} × {priceOf(symbol, fill.priceMills)}
                      <span className="ml-2 text-xs font-bold text-what">{item.id}</span>
                    </p>
                    <p className="text-sm text-ink-2">
                      {at.short} {at.time} · 成交额 {yuan(fill.amountMills)} 元 · 成交后剩余 {item.remainingQuantity} {unit(symbol)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {fill.realizedMills !== null && (
                    <div className="text-right">
                      <p className={cn("font-bold", tone(fill.realizedMills))}>已实现 {yuan(fill.realizedMills, true)} 元</p>
                      <p className="text-sm text-ink-2">结转成本 {yuan(fill.amountMills - fill.realizedMills)} 元</p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen([item.id], 0)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-field px-3.5 text-sm font-bold transition-colors hover:bg-what-soft"
                  >
                    <Crosshair className="size-4 text-what" />
                    看当时行情
                  </button>
                </div>
                <span className="sr-only">第 {i + 1} 笔</span>
              </li>
            );
          })}
        </ol>
        {report.metrics && (
          <p className="font-bold">
            累计买入 {yuan(report.metrics.spentMills)} 元 · 本轮收益 {yuan(report.metrics.realizedMills, true)} 元
          </p>
        )}
      </div>
    </section>
  );
}
