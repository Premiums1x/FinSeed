import { ChevronLeft, ChevronRight, LoaderCircle, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { EvidenceChart } from "@/components/evidence-chart";
import { useFillContext } from "@/hooks/use-fill-context";
import { amount as yuan, nameOf, priceOf, unit } from "@/lib/replay-format";
import { evidenceOf, failureInfo, bpsText, REPORT_STATUS } from "@/lib/report-format";
import type { Evidence, ReportDetail } from "@/lib/report-types";
import { cn, parts } from "@/lib/utils";

type View = "decision" | "anchor";

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs text-ink-2">{label}</dt>
    <dd className="figure mt-0.5 text-[15px]">{children}</dd>
  </div>
);

const stamp = (at: string) => {
  const p = parts(at);
  return p.short + " " + p.time;
};

/**
 * 成交证据窗口。整个过程只读：不推进回放时间，不改交易版本，不动现金和持仓，
 * 也不写交易台的行情缓存。关闭后页面不卸载，阅读位置和上下文都还在。
 *
 * 证据关联严格按 finding.evidenceIds → 本报告 evidence[].id → evidence[].fill.id → getFillContext，
 * 编号 E1、E2 只在当前报告内有效，不会被当成成交 ID 去请求接口。
 */
export function EvidenceDialog({
  open,
  onOpenChange,
  report,
  sessionId,
  ids,
  index,
  onIndex,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: ReportDetail;
  sessionId: string;
  /** 一条结论引用的证据编号，可能多笔 */
  ids: string[];
  index: number;
  onIndex: (next: number) => void;
}) {
  const items = useMemo(() => ids.map((id) => evidenceOf(report, id)).filter((e): e is Evidence => e !== null), [ids, report]);
  const current = items[index] ?? null;
  const [view, setView] = useState<View>("decision");
  const context = useFillContext(open && current ? sessionId : null, open && current ? current.fill.id : null);

  // 换一笔证据时回到决策视角，先看当时能看到什么
  useEffect(() => setView("decision"), [current?.id]);

  const cutoff = context.context ? (view === "decision" ? context.context.decisionAt : context.context.anchorAt) : null;
  const bars = useMemo(
    () => (context.context && cutoff ? context.context.bars.filter((b) => b.at <= cutoff) : []),
    [context.context, cutoff],
  );
  const marks = useMemo(() => {
    if (!current || !cutoff) return [];
    return report.evidence
      .filter((e) => e.fill.symbol === current.fill.symbol && e.fill.barEndAt <= cutoff)
      .map((e) => e.fill);
  }, [current, cutoff, report]);

  const symbol = current?.fill.symbol ?? report.symbol;
  const before = useMemo(() => {
    if (!current) return null;
    const at = report.evidence.findIndex((e) => e.id === current.id);
    return report.evidence.slice(0, Math.max(0, at)).filter((e) => e.fill.symbol === current.fill.symbol).at(-1) ?? null;
  }, [current, report]);
  const plan = current?.fill.plan ?? null;
  const last = bars.at(-1) ?? null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[#0c0a1a]/55 data-[state=open]:animate-[fade-in_200ms]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="day fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col overflow-hidden rounded-t-[24px] bg-paper pb-[env(safe-area-inset-bottom)] outline-none data-[state=closed]:animate-[sheet-out_180ms_ease-in] data-[state=open]:animate-[sheet-in_300ms_cubic-bezier(.2,.8,.2,1)] lg:inset-x-0 lg:bottom-0 lg:top-0 lg:m-auto lg:h-fit lg:max-h-[88dvh] lg:w-[min(1080px,calc(100vw-48px))] lg:rounded-[28px] lg:pb-0"
        >
          <Dialog.Title className="sr-only">成交证据</Dialog.Title>
          <header className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-4 lg:px-7 lg:pt-6">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={cn("grid size-7 place-items-center rounded-full text-xs font-black", current?.fill.side === "SELL" ? "border-2 border-ink" : "bg-ink text-paper")}>
                  {current?.fill.side === "SELL" ? "卖" : "买"}
                </span>
                <b className="text-lg">{nameOf(symbol)}</b>
                <span className="text-ink-2">{symbol}</span>
                {current && (
                  <span className="figure text-[15px]">
                    {current.fill.quantity} {unit(symbol)}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-sm text-ink-2">
                {current ? "证据 " + current.id + " · 第 " + (index + 1) + " / " + items.length + " 笔" : "这条结论没有可查看的成交记录"}
              </p>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {items.length > 1 && (
                <>
                  <button type="button" aria-label="上一笔证据" disabled={index === 0} onClick={() => onIndex(index - 1)} className="grid size-11 place-items-center rounded-full bg-field disabled:opacity-40">
                    <ChevronLeft className="size-5" />
                  </button>
                  <button type="button" aria-label="下一笔证据" disabled={index >= items.length - 1} onClick={() => onIndex(index + 1)} className="grid size-11 place-items-center rounded-full bg-field disabled:opacity-40">
                    <ChevronRight className="size-5" />
                  </button>
                </>
              )}
              <Dialog.Close aria-label="关闭证据窗口" className="grid size-11 place-items-center rounded-full bg-field">
                <X className="size-5" />
              </Dialog.Close>
            </div>
          </header>

          {current ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 lg:px-7 lg:pb-7">
              <div role="group" aria-label="观察视角" className="grid grid-cols-2 gap-1 rounded-2xl bg-field p-1">
                {([["decision", "决策时看到的"], ["anchor", "成交时发生的"]] as const).map(([key, text]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                    className={cn("h-10 rounded-xl text-sm font-bold transition-colors", view === key ? "bg-paper text-ink shadow-[0_1px_4px_rgb(28_24_51/.16)]" : "text-ink-2 hover:bg-ink/8")}
                  >
                    {text}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-sm text-ink-2">
                {view === "decision"
                  ? "下单之前你只能看到这些 K 线，之后的行情没有加载。蓝线是决策时刻。"
                  : "订单按这一根的开盘价成交，行情截止到这一根。蓝线是成交时刻。"}
              </p>

              <div className="mt-3 h-[260px] rounded-[22px] bg-field p-2 lg:h-[340px]">
                {context.phase === "loading" ? (
                  <div className="grid h-full place-items-center text-ink-2">
                    <span className="flex items-center gap-2">
                      <LoaderCircle className="size-4 animate-spin" />正在打开当时的行情…
                    </span>
                  </div>
                ) : context.phase === "error" ? (
                  <div className="grid h-full place-items-center px-6 text-center">
                    <p className="font-bold">{failureInfo(context.error?.code).title}</p>
                    <p className="mt-1 text-sm text-ink-2">{failureInfo(context.error?.code).detail}</p>
                  </div>
                ) : last ? (
                  <EvidenceChart
                    bars={bars}
                    symbol={symbol}
                    marks={marks}
                    nowAt={cutoff!}
                    nowLabel={view === "decision" ? "决策时刻" : "成交时刻"}
                    compact={bars.length > 80}
                  />
                ) : (
                  <div className="grid h-full place-items-center text-ink-2">这段时间没有可显示的 K 线。</div>
                )}
              </div>

              {view === "decision" ? (
                <section className="mt-4">
                  <h3 className="text-sm font-extrabold">下单前你知道的</h3>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 rounded-[22px] bg-field p-4 sm:grid-cols-3">
                    <Fact label="决策时间">{stamp(current.decisionAt)}</Fact>
                    <Fact label="当时收盘价">{last ? priceOf(symbol, last.closeMills) : "—"}</Fact>
                    <Fact label="此前持有">
                      {before ? before.remainingQuantity + " " + unit(symbol) : "0 " + unit(symbol)}
                    </Fact>
                    <Fact label="此前剩余成本">{before ? yuan(before.remainingCostMills) : yuan(0)}</Fact>
                    <Fact label="这一单方向">{current.fill.side === "BUY" ? "买入" : "卖出"}</Fact>
                    <Fact label="计划数量">{current.fill.quantity + " " + unit(symbol)}</Fact>
                  </dl>
                  <div className="mt-3 rounded-[22px] bg-what-soft/60 p-4">
                    <p className="text-xs font-bold text-what">当时记录的计划</p>
                    {plan ? (
                      <>
                        <p className="mt-1 text-[17px] font-medium">{plan.reason || <span className="text-ink-2">没有写买入理由</span>}</p>
                        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
                          <span>计划仓位 {plan.targetWeightBps === null ? "未记录" : bpsText(plan.targetWeightBps, false, 0)}</span>
                          <span>计划持有 {plan.holdingBars === null ? "未记录" : plan.holdingBars + " 根"}</span>
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-ink-2">这一单没有记录计划。</p>
                    )}
                  </div>
                </section>
              ) : (
                <section className="mt-4">
                  <h3 className="text-sm font-extrabold">实际发生了什么</h3>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 rounded-[22px] bg-field p-4 sm:grid-cols-3">
                    <Fact label="成交时间">{stamp(current.fill.barEndAt)}</Fact>
                    <Fact label="成交价">{priceOf(symbol, current.fill.priceMills)}</Fact>
                    <Fact label="成交数量">{current.fill.quantity + " " + unit(symbol)}</Fact>
                    <Fact label="成交金额">{yuan(current.fill.amountMills)}</Fact>
                    <Fact label="成交后剩余">{current.remainingQuantity + " " + unit(symbol)}</Fact>
                    <Fact label="成交后剩余成本">{yuan(current.remainingCostMills)}</Fact>
                    {current.fill.realizedMills !== null && <Fact label="这一笔已实现">{yuan(current.fill.realizedMills, true)}</Fact>}
                    <Fact label="成交后现金">{yuan(current.fill.cashAfterMills)}</Fact>
                  </dl>
                </section>
              )}
              <p className="mt-4 text-xs text-ink-2">
                证据窗口只读，不会推进回放时间，也不会改变现金、持仓或交易版本。
              </p>
            </div>
          ) : (
            <div className="grid place-items-center px-6 py-14 text-center">
              <p className="font-bold">{REPORT_STATUS[report.status].label}的报告里没有这条证据</p>
              <p className="mt-1 text-ink-2">报告重新生成后，证据编号可能变化。</p>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
