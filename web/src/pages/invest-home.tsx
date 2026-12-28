import { ArrowRight, Search, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { AssetGauge, Change, clock, day, DayRange, EnterButton, InvestGate, MarketBar, Pnl, Price, SampleTrace, WatchButton } from "@/components/invest-parts";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { useInvest } from "@/hooks/use-invest";
import type { InvestAccount, InvestQuote, InvestState, Market } from "@/lib/invest-types";
import { cn, tone, yuan } from "@/lib/utils";

function AssetPanel({ account, quotes }: { account: InvestAccount; quotes: InvestQuote[] }) {
  return (
    <section className="rounded-[28px] border border-line border-t-4 border-t-sun bg-paper p-5 lg:rounded-[32px] lg:px-8 lg:py-6 [--cell:var(--field)]" aria-label="模拟账户">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h1 className="font-bold">模拟总资产</h1>
          <p className="figure mt-1.5 text-[clamp(44px,6.6vw,88px)] font-black">{yuan(account.totalMills)}</p>
        </div>
        <div className="flex items-end gap-2.5 max-sm:w-full">
          <div className="rounded-[20px] bg-field px-5 py-3 max-sm:flex-1"><p className="text-xs text-ink-2">累计盈亏</p><Pnl value={account.pnlMills} className="mt-1 block text-xl" /></div>
          <Button asChild variant="ink" size="lg"><Link to="/invest/portfolio" viewTransition>我的资产<ArrowRight /></Link></Button>
        </div>
      </div>
      <AssetGauge account={account} quotes={quotes} className="mt-3" />
    </section>
  );
}

function EntryPanel({ market }: { market: Market }) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-[24px] border border-line border-l-[6px] border-l-sun bg-paper px-6 py-4 lg:rounded-[28px] lg:px-8 lg:py-5">
      <div>
        <h1 className="display text-[clamp(24px,2.8vw,36px)]">10 万模拟金，自己挑，自己买。</h1>
        {market.mode === "LIVE" ? <p className="mt-2 font-medium text-ink-2">{market.status === "CLOSED" ? "现在休市，开市后可以买卖。也可以先用历史样本练习。" : "按盘中报价成交，资金是虚拟的。"}</p>
          : market.range && <p className="mt-2 font-medium text-ink-2">用 {day(market.range.from)} {clock(market.range.from).slice(0, 5)} 起约一分钟的真实报价练习。</p>}
      </div>
      <EnterButton className="max-sm:w-full" />
    </section>
  );
}

function StockCard({ quote: q, market, account }: { quote: InvestQuote; market: Market; account: InvestAccount | null }) {
  const held = account?.positions.find((p) => p.symbol === q.symbol);
  return (
    <article className="group relative flex flex-col rounded-[28px] border border-line bg-paper p-5 transition-transform duration-300 hover:-translate-y-1 lg:p-7" style={{ viewTransitionName: `stock-${q.symbol}` }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-xl font-extrabold leading-tight"><Link to={`/invest/quotes/${q.symbol}`} viewTransition className="after:absolute after:inset-0 after:rounded-[28px]">{q.name}</Link></h3>
          <p className="mt-0.5 text-sm text-ink-2">{q.symbol}　{q.kind === "ETF" ? "ETF" : "股票"}{q.status === "STALE" && "　报价已过期"}</p>
        </div>
        <WatchButton symbol={q.symbol} name={q.name} className="relative z-10" />
      </div>
      <div className="mt-4 grid items-center gap-x-8 gap-y-3 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div>
          <Price quote={q} className="block text-[clamp(32px,3.2vw,44px)]" />
          <Change quote={q} className="mt-2 block text-base" />
        </div>
        <SampleTrace quote={q} range={market.range} className={cn("h-20", tone(q.lastMills - q.previousCloseMills))} />
      </div>
      <DayRange quote={q} className="mt-4" />
      {held && <p className="mt-4 flex items-baseline justify-between border-t pt-3.5 text-sm"><span>持有 <b className="figure text-base">{held.quantity} {q.unit}</b></span><Pnl value={held.unrealizedMills} className="text-lg" /></p>}
    </article>
  );
}

function MarketList({ state }: { state: InvestState }) {
  const { watch } = useInvest();
  const [tab, setTab] = useState<"all" | "watch">("all");
  const [kind, setKind] = useState<"ALL" | "STOCK" | "ETF">("ALL");
  const [text, setText] = useState("");
  const key = text.trim().toLowerCase();
  const list = state.market.quotes.filter((q) => (tab === "all" || watch.includes(q.symbol)) && (kind === "ALL" || q.kind === kind) && (!key || q.symbol.includes(key) || q.name.toLowerCase().includes(key)));
  const chip = (on: boolean) => cn("h-10 rounded-full px-4 text-sm font-bold transition-colors", on ? "bg-ink text-paper" : "hover:bg-ink/8");
  return (
    <section className="mt-6" aria-label="行情">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-1">
        <div className="flex gap-5" role="group" aria-label="列表">
          {([["all", "市场"], ["watch", `自选${watch.length ? ` ${watch.length}` : ""}`]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={cn("display text-[28px] transition-colors", tab === k ? "text-ink" : "text-ink-2 hover:text-ink")}>{label}</button>
          ))}
        </div>
        <div className="flex rounded-full bg-paper p-1" role="group" aria-label="类型">
          {([["ALL", "全部"], ["STOCK", "股票"], ["ETF", "ETF"]] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cn(chip(kind === k), "h-9")}>{label}</button>)}
        </div>
        <label className="ml-auto flex h-11 items-center gap-2 rounded-full bg-paper px-4 focus-within:outline-3 focus-within:outline-what max-sm:ml-0 max-sm:w-full lg:w-72">
          <Search className="size-[18px] shrink-0 text-ink-2" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="代码或名称" aria-label="按代码或名称搜索" className="min-w-0 flex-1 bg-transparent text-base outline-none lg:text-[15px]" />
          {text && <button type="button" aria-label="清除" onClick={() => setText("")} className="grid size-7 place-items-center rounded-full hover:bg-field"><X className="size-4" /></button>}
        </label>
      </div>
      {list.length ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2 [&>*:only-child]:lg:col-span-2">{list.map((q) => <StockCard key={q.symbol} quote={q} market={state.market} account={state.account} />)}</div>
      ) : (
        <div className="mt-4 rounded-[28px] bg-paper px-6 py-12 text-center">
          <p className="text-lg font-extrabold">{key ? `没有找到“${text.trim()}”` : tab === "watch" && !watch.length ? "还没有自选" : "没有符合条件的标的"}</p>
          <p className="mt-1 text-ink-2">{key ? `目前有${state.market.quotes.map((q) => q.name).join("和")}。` : tab === "watch" && !watch.length ? "在市场里点“自选”就会加到这里。" : "换个筛选条件看看。"}</p>
          <Button className="mt-5" onClick={() => { setText(""); setKind("ALL"); setTab("all"); }}>查看全部</Button>
        </div>
      )}
    </section>
  );
}

export default function InvestHome() {
  const { data } = useInvest();
  const ok = data && data.market.status !== "UNAVAILABLE";
  return (
    <Page title="自由投资">
      {!ok ? <InvestGate /> : (
        <>
          <MarketBar state={data} feeds />
          <div className="animate-rise mx-auto w-full max-w-[1440px] px-3 pb-10 pt-3 lg:px-10">
            {data.account ? <AssetPanel account={data.account} quotes={data.market.quotes} /> : <EntryPanel market={data.market} />}
            <MarketList state={data} />
            <p className="mt-5 px-1 text-xs text-ink-2">行情来源：{data.market.source}{data.market.mode === "SAMPLE" && "，历史采样"}</p>
          </div>
        </>
      )}
    </Page>
  );
}
