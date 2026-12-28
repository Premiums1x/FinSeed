import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { StatePage } from "@/components/brand";
import { InvestChart } from "@/components/invest-chart";
import { HoldingLine, OrderPanel, type Side } from "@/components/invest-order";
import { blockedBy, Change, clock, day, DayRange, EnterButton, InvestGate, MarketBar, Price, price, WatchButton } from "@/components/invest-parts";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/overlay";
import { useCompact } from "@/hooks/use-compact";
import { useInvest } from "@/hooks/use-invest";
import type { InvestQuote, InvestState } from "@/lib/invest-types";
import { yuan } from "@/lib/utils";

function Detail({ state, quote: q }: { state: InvestState; quote: InvestQuote }) {
  const compact = useCompact();
  const navigate = useNavigate();
  const { key } = useLocation();
  const [sheet, setSheet] = useState<Side | null>(null);
  const { market, account } = state;
  const { lost } = useInvest();
  const held = account?.positions.find((p) => p.symbol === q.symbol);
  const fills = (account?.fills ?? []).filter((f) => f.symbol === q.symbol);
  const first = q.samples[0], last = q.samples.at(-1);
  const blocked = blockedBy(market, q, lost);
  return (
    <>
      <MarketBar state={state} />
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 gap-4 px-3 pb-4 pt-3 lg:max-h-[860px] lg:grid-cols-[minmax(0,1fr)_372px] lg:px-10 lg:pb-6">
        <section className="flex min-w-0 flex-col rounded-[28px] border border-line bg-paper p-4 lg:rounded-[36px] lg:p-6" style={{ viewTransitionName: `stock-${q.symbol}` }} aria-label="行情">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="返回" onClick={() => (key === "default" ? navigate("/invest") : navigate(-1))} className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-ink/10"><ArrowLeft className="size-5" /></button>
            <h1 className="min-w-0 text-xl font-extrabold leading-tight">{q.name}<span className="ml-2 whitespace-nowrap text-sm font-normal text-ink-2">{q.symbol}</span></h1>
            <WatchButton symbol={q.symbol} name={q.name} className="ml-auto" />
          </div>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
              <Price quote={q} className="text-[clamp(46px,5vw,68px)]" />
              <Change quote={q} className="text-lg" />
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm max-sm:w-full">
              {([["卖一", q.askMills], ["买一", q.bidMills]] as const).map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 rounded-2xl bg-field px-4 py-2.5"><dt className="text-ink-2">{k}</dt><dd className="figure text-base">{v === null ? "—" : price(v, q.digits)}</dd></div>
              ))}
            </dl>
          </div>
          <div className="mt-3 h-[230px] [--chart-ground:var(--paper)] lg:h-auto lg:min-h-[180px] lg:flex-1 lg:contain-size">
            <InvestChart quote={q} range={market.range} fills={fills} costMills={held ? held.costMills / held.quantity : null} compact={compact} />
          </div>
          <DayRange quote={q} className="mt-2" />
          <p className="mt-3 border-t pt-3 text-xs text-ink-2">
            {first && last && `${clock(first.at)} 至 ${clock(last.at)} 的 ${q.samples.length} 次采样，不是全天走势。`}
            {market.source}，{day(q.sourceTime)}
          </p>
        </section>

        {compact ? (held && <section className="rounded-[24px] bg-paper p-5"><HoldingLine quote={q} account={account} /></section>) : (
          <aside className="flex min-h-0 flex-col gap-4" aria-label="交易">
            {held && <section className="rounded-[24px] bg-paper px-6 py-4"><HoldingLine quote={q} account={account} /></section>}
            <section className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-[28px] bg-paper p-6 lg:rounded-[32px]"><OrderPanel key={q.symbol} market={market} quote={q} account={account} /></section>
          </aside>
        )}
      </div>

      {compact && (
        <footer className="sticky bottom-0 z-20 bg-field px-3 pb-[calc(10px+env(safe-area-inset-bottom))] pt-1">
          {!account ? <EnterButton className="w-full" /> : (
            <div className="flex items-center gap-2 rounded-[24px] bg-paper py-2.5 pl-5 pr-2.5">
              <div className="min-w-0 flex-1"><p className="truncate text-xs text-ink-2">{blocked ?? "可用现金"}</p><p className="figure mt-1 text-lg">{yuan(account.cashMills)}</p></div>
              {held && <Button variant="ink" size="lg" className="h-13 px-5" disabled={!!blocked} onClick={() => setSheet("SELL")}>卖出</Button>}
              <Button variant="sun" size="lg" className="h-13 px-6" disabled={!!blocked} onClick={() => setSheet("BUY")}>{held ? "加仓" : "买入"}</Button>
            </div>
          )}
          <BottomSheet open={sheet !== null} onOpenChange={(v) => !v && setSheet(null)} title={`交易${q.name}`}>
            <div className="px-5 pb-5 pt-4">
              <h2 className="mb-4 flex h-9 items-center gap-2 text-lg font-extrabold">{q.name}<Price quote={q} className="text-lg" /></h2>
              {sheet && <OrderPanel key={sheet} market={market} quote={q} account={account} initialSide={sheet} />}
            </div>
          </BottomSheet>
        </footer>
      )}
    </>
  );
}

export default function InvestQuotePage() {
  const { symbol = "" } = useParams();
  const { data, resets } = useInvest();
  // 换标的或重置（包括其他窗口的重置）时，同时关闭弹层并清空核对单和回执。
  const detailKey = [symbol, data?.account?.ledger.at(-1)?.id, resets].join("/");
  const ok = data && data.market.status !== "UNAVAILABLE";
  const quote = data?.market.quotes.find((q) => q.symbol === symbol);
  return (
    <Page title={quote?.name ?? "行情"} tabs={false}>
      {!ok ? <InvestGate /> : quote ? <Detail key={detailKey} state={data} quote={quote} />
        : <StatePage title={`没有 ${symbol} 的行情`} actions={<Button asChild variant="sun" size="lg"><Link to="/invest">查看市场</Link></Button>}>目前有{data.market.quotes.map((q) => q.name).join("和")}。</StatePage>}
    </Page>
  );
}
