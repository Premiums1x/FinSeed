import { ArrowLeft, ReceiptText, RotateCw } from "lucide-react";
import { Tabs } from "radix-ui";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { StatePage } from "@/components/brand";
import { DayTile } from "@/components/calendar-page";
import { PriceChart } from "@/components/price-chart";
import { TopNav } from "@/components/shell";
import { NoticeLine, OrderSlip, Records } from "@/components/slip";
import { Transport } from "@/components/transport";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/overlay";
import { useCompact } from "@/hooks/use-compact";
import { useReplay } from "@/hooks/use-replay";
import { nameOf, priceOf, amount as yuan } from "@/lib/replay-format";
import { emptyDraft, store, type Draft } from "@/lib/store";
import type { Fill } from "@/lib/types";
import { cn, parts, percent, tone } from "@/lib/utils";

export default function DeskRoute() {
  const { sessionId = "" } = useParams();
  // 换局即重新挂载，旧局的在途响应不会写进新局
  return <div className="night min-h-dvh bg-field"><Desk key={sessionId} id={sessionId} /></div>;
}

const draftKey = (id: string, symbol: string) => symbol === "600519" ? id : `${id}.${symbol}`;

function Desk({ id }: { id: string }) {
  const replay = useReplay(id);
  const compact = useCompact();
  const { phase, snapshot, fills, rounds, playing, setPlaying, advance, notice, setNotice, unresolved, retrying, ordering, reload } = replay;
  const [symbol, setSymbol] = useState<string>(() => store.selected(id) === "510300" ? "510300" : "600519");
  const [draft, setDraftState] = useState<Draft>(() => store.draft(draftKey(id, symbol)));
  const [seen, setSeen] = useState<Record<string, string>>({}); // 已选择“继续练”的那一轮
  const [sheet, setSheet] = useState<"order" | "records" | null>(null);
  const [tab, setTab] = useState("order");
  const [focus, setFocus] = useState<{ fill: Fill; key: number } | null>(null);
  const setDraft = (d: Draft) => {
    setDraftState(d);
    store.saveDraft(draftKey(id, symbol), d);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!snapshot || sheet || ordering || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest("input,button,a,[role=slider],[role=tab]")) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying(!playing);
      } else if (e.code === "ArrowRight" && !playing) advance();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [snapshot, sheet, ordering, playing, setPlaying, advance]);

  if (phase !== "ready" || !snapshot) {
    return (
      <>
        <title>历史回放 · FinSeed</title>
        <TopNav />
        {phase === "missing" ? <StatePage title="这一局已经失效" actions={<Button asChild variant="sun" size="lg"><Link to="/replay">选一天重新开始</Link></Button>}>找不到这一局的记录。</StatePage>
          : phase === "offline" ? <StatePage title="暂时连不上回放服务" actions={<Button variant="sun" size="lg" onClick={reload}><RotateCw />重新连接</Button>}>进度没有丢，连上后可以继续。</StatePage>
          : <StatePage title="正在翻回那一天…" busy />}
      </>
    );
  }

  const switchTo = (next: string) => {
    setPlaying(false);
    setFocus(null);
    setNotice(null);
    if (next !== symbol) {
      store.select(id, next);
      setSymbol(next);
      setDraftState(store.draft(draftKey(id, next)));
    }
  };
  const quote = snapshot.quotes.find((q) => q.symbol === symbol)!;
  const last = quote.bars.at(-1)!;
  const change = quote.previousCloseMills == null ? null : last.closeMills - quote.previousCloseMills;
  const position = snapshot.positions.find((p) => p.symbol === symbol) ?? null;
  const lastRound = rounds.findLast((r) => r.buy.symbol === symbol) ?? null;
  const result = !position && lastRound && lastRound.sell.id !== seen[symbol] ? lastRound : null;
  const now = parts(snapshot.currentAt);
  const ended = snapshot.status === "FINISHED";

  const again = () => {
    if (lastRound) setSeen({ ...seen, [symbol]: lastRound.sell.id });
    setDraft(emptyDraft);
    setNotice(null);
  };
  const locate = (fill: Fill) => {
    if (ordering || unresolved || retrying) return;
    switchTo(fill.symbol);
    setSheet(null);
    setFocus({ fill, key: Date.now() });
  };
  const slip = <OrderSlip key={symbol} replay={replay} quote={quote} draft={draft} setDraft={setDraft} position={position} result={result} onAgain={again} onDone={(side) => {
    setFocus(null);
    // 买入后收起面板看图，卖出后留在面板里看结果
    if (side === "BUY") setSheet(null);
    else setDraft(emptyDraft);
  }} />;
  const records = <Records replay={replay} focusId={focus?.fill.id} onLocate={locate} />;
  const tabStyle = "h-9 flex-1 rounded-full text-sm font-bold text-ink-2 transition-colors data-[state=active]:bg-paper data-[state=active]:text-ink data-[state=active]:shadow-[0_1px_4px_rgb(28_24_51/.16)]";

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <title>{`${now.short} ${now.time} 历史回放 · FinSeed`}</title>
      {compact ? (
        <header className="flex h-13 shrink-0 items-center gap-1 px-2">
          <Link to="/replay" viewTransition aria-label="返回历史回放" className="grid size-11 place-items-center rounded-full"><ArrowLeft className="size-5" /></Link>
          <p className="text-sm leading-tight"><span className="block text-xs text-ink-2">模拟总资产</span><b className="figure text-[15px]">{yuan(snapshot.account.totalMills)}</b></p>
          <button type="button" onClick={() => { setPlaying(false); setSheet("records"); }} className="ml-auto flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-bold"><ReceiptText className="size-5" />记录 {fills.length}</button>
        </header>
      ) : (
        <TopNav right={
          <dl className="flex items-baseline gap-6">
            <div className="flex items-baseline gap-2"><dt className="text-ink-2">模拟总资产</dt><dd className="figure text-lg">{yuan(snapshot.account.totalMills)}</dd></div>
            <div className="flex items-baseline gap-2"><dt className="text-ink-2">累计盈亏</dt><dd className={cn("figure text-lg", tone(snapshot.account.pnlMills))}>{yuan(snapshot.account.pnlMills, true)}</dd></div>
          </dl>
        } />
      )}

      {unresolved || retrying ? (
        <div role="alert" className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 border-y border-warn/25 bg-warn-soft px-5 py-2.5 text-warn lg:px-10">
          <p className="text-sm font-bold">连接中断，不确定上一步是否成功，请先确认。</p>
          <button type="button" disabled={retrying} onClick={unresolved?.retry} className="h-9 rounded-full bg-ink px-4 text-sm font-bold text-paper disabled:opacity-60">{retrying ? "正在确认…" : "重新确认"}</button>
        </div>
      ) : null}

      <main className="mx-auto grid min-h-0 w-full max-w-[1440px] flex-1 gap-6 px-3 pb-3 lg:grid-cols-[minmax(0,1fr)_356px] lg:px-10 lg:pb-5">
        <section className="flex min-h-0 min-w-0 flex-col gap-3" aria-label="历史行情">
          <div role="group" aria-label="切换标的，共用现金和回放时间" className="grid shrink-0 grid-cols-2 gap-1 rounded-2xl border border-line bg-paper/75 p-1">
            {snapshot.quotes.map((q) => {
              const held = snapshot.positions.find((p) => p.symbol === q.symbol);
              return (
                <button key={q.symbol} type="button" aria-pressed={symbol === q.symbol}
                  disabled={ordering || !!unresolved || retrying}
                  onClick={() => { switchTo(q.symbol); setTab("order"); }}
                  className="group flex min-h-10 flex-wrap items-center justify-center gap-x-2 rounded-xl px-2 text-sm font-bold text-ink-2 transition-colors hover:bg-paper/60 hover:text-ink aria-pressed:bg-paper aria-pressed:text-ink aria-pressed:shadow-[inset_0_-2.5px_0_var(--sun)] max-sm:text-xs">
                  <i className="size-2 shrink-0 rounded-full bg-line group-aria-pressed:bg-sun" aria-hidden />
                  {nameOf(q.symbol)}<span className="max-sm:hidden">{q.symbol}</span>
                  <span className="font-normal">{held ? `${held.quantity} ${q.unit}` : "空仓"}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3.5 px-1">
            <div className="vt-day rounded-[9px]"><DayTile at={snapshot.currentAt} /></div>
            <div>
              <p className="figure text-[30px]">{now.time}</p>
              <p className="mt-1 text-xs text-ink-2"><span className="max-sm:hidden">{now.y}年 </span><span className="max-sm:hidden">{now.weekday}</span><span className="whitespace-nowrap rounded-full sm:ml-2 bg-ink/12 px-2 py-0.5 font-bold text-ink">历史回放{ended ? "已播完" : playing ? "中" : "已暂停"}</span></p>
            </div>
            <div className="ml-auto text-right">
              <h1 className="text-sm font-bold">{nameOf(quote.symbol)}<span className="ml-1.5 font-normal text-ink-2">{quote.symbol}</span></h1>
              <p className="mt-0.5 flex items-baseline justify-end gap-x-3 max-sm:flex-col max-sm:items-end">
                <span className={cn("font-bold max-sm:order-2 max-sm:text-sm", tone(change ?? 0))}>{change == null ? "昨收 —" : `${priceOf(symbol, change, true)}　${percent(change / quote.previousCloseMills!, true)}`}</span>
                <span className={cn("figure text-[34px] lg:text-[44px]", tone(change ?? 0))}>{priceOf(symbol, last.closeMills)}</span>
              </p>
            </div>
          </div>
          <div className="min-h-0 flex-1 [--chart-ground:var(--field)]">
            <PriceChart key={symbol} quote={quote} fills={fills.filter((f) => f.symbol === symbol)} costMills={position ? position.costMills / position.quantity : null} focus={focus} compact={compact} />
          </div>
          <Transport replay={replay} />
        </section>

        {!compact && (
          <aside className="relative min-h-0 overflow-hidden rounded-[26px] border border-line bg-paper" aria-label="交易">
            <Tabs.Root value={tab} onValueChange={setTab} className="flex h-full flex-col">
              <Tabs.List className="mx-5 mt-4 flex shrink-0 rounded-full bg-field p-1">
                <Tabs.Trigger value="order" className={tabStyle}>{position ? "持仓" : result ? "结果" : "下单"}</Tabs.Trigger>
                <Tabs.Trigger value="records" className={tabStyle}>本局记录 {fills.length || ""}</Tabs.Trigger>
              </Tabs.List>
              <Tabs.Content value="order" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-4 pt-4 outline-none">{slip}</Tabs.Content>
              <Tabs.Content value="records" className="flex min-h-0 flex-1 flex-col px-5 pb-4 pt-5 outline-none">{records}</Tabs.Content>
            </Tabs.Root>
          </aside>
        )}
      </main>

      {compact && (
        <footer className="shrink-0 px-3 pb-[calc(10px+env(safe-area-inset-bottom))]">
          {!sheet && <NoticeLine notice={notice} />}
          <div className="flex items-center gap-3 rounded-[24px] border border-line bg-paper py-2.5 pl-5 pr-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-ink-2">{position ? `${position.quantity} ${quote.unit}，仓位 ${percent(position.marketValueMills / snapshot.account.totalMills, false, 1)}` : result ? "这次买卖的收益" : "可用现金"}</p>
              <p className={cn("figure mt-1 text-xl", position ? tone(position.unrealizedMills) : result && tone(result.realizedMills))}>{position ? yuan(position.unrealizedMills, true) : result ? yuan(result.realizedMills, true) : yuan(snapshot.account.cashMills)}</p>
            </div>
            {!(ended && !position && !result) && (
              <Button variant={position ? "ink" : "sun"} size="lg" className="h-13 px-6" onClick={() => { setPlaying(false); setSheet("order"); }}>{position ? "看持仓" : result ? "看结果" : "买入"}</Button>
            )}
          </div>
          <BottomSheet open={sheet !== null} onOpenChange={(v) => !v && setSheet(null)} title={sheet === "records" ? "本局记录" : "交易"}>
            <div className="px-5 pb-5 pt-4">
              <h2 className="mb-5 flex h-9 items-center text-xl font-black">{sheet === "records" ? "本局记录" : position ? `${quote.name} · 持仓` : result ? `${quote.name} · 结果` : `买入${quote.name}`}</h2>
              {sheet === "records" ? records : slip}
            </div>
          </BottomSheet>
        </footer>
      )}
    </div>
  );
}
