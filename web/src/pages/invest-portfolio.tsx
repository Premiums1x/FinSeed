import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { Tabs } from "radix-ui";
import { useState } from "react";
import { Link } from "react-router";
import { AssetGauge, EnterButton, holdingInk, InvestGate, MarketBar, Pnl, price, when } from "@/components/invest-parts";
import { StatePage } from "@/components/brand";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { useInvest } from "@/hooks/use-invest";
import type { InvestAccount, InvestQuote, InvestState } from "@/lib/invest-types";
import { cn, percent, yuan } from "@/lib/utils";

/** 每次读取报价后的总资产。点太少时不画线。 */
function AssetTrend({ account }: { account: InvestAccount }) {
  const h = account.history;
  const values = h.map((p) => p.totalMills), hi = Math.max(...values), lo = Math.min(...values);
  if (h.length < 3 || hi === lo) return <p className="grid h-full min-h-24 place-items-center rounded-[20px] bg-field px-4 text-center text-sm text-ink-2">{h.length < 3 ? "报价再更新几次，这里会显示资产变化" : "总资产还没有变化"}</p>;
  const x = (i: number) => (i / (h.length - 1)) * 100, y = (v: number) => 8 + ((hi - v) / (hi - lo)) * 84;
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join("");
  return (
    <figure className="flex h-full min-h-28 flex-col">
      <div className="relative min-h-0 flex-1">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img" aria-label={`总资产从 ${yuan(values[0])} 变为 ${yuan(values.at(-1)!)}`}>
          <path d={`${line}L100 100L0 100Z`} fill="var(--ink)" opacity=".07" />
          <path d={line} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <figcaption className="mt-2 flex justify-between text-xs text-ink-2"><span>{when(h[0].at, h.at(-1)!.at)}</span><span>最高 {yuan(hi)}　最低 {yuan(lo)}</span><span>{when(h.at(-1)!.at, null)}</span></figcaption>
    </figure>
  );
}

function Holdings({ account, quotes }: { account: InvestAccount; quotes: InvestQuote[] }) {
  if (!account.positions.length) {
    return (
      <div className="rounded-[28px] bg-paper p-6 lg:p-8">
        <h2 className="display text-2xl">还没有持仓</h2>
        <div className="mt-5 flex flex-wrap gap-2">{quotes.map((q) => <Button key={q.symbol} asChild><Link to={`/invest/quotes/${q.symbol}`} viewTransition>看看{q.name}<ArrowRight /></Link></Button>)}</div>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      {account.positions.map((p) => {
        const q = quotes.find((x) => x.symbol === p.symbol)!;
        return (
          <Link key={p.symbol} to={`/invest/quotes/${p.symbol}`} viewTransition className="group rounded-[28px] bg-paper p-5 transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-20px_rgb(28_24_51/.4)] lg:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex gap-3">
                <i className="mt-1.5 size-4 shrink-0 rounded-[5px]" style={{ background: holdingInk(p.symbol) }} />
                <div><h3 className="text-lg font-extrabold leading-tight">{q.name}</h3><p className="mt-0.5 text-sm text-ink-2">{p.quantity} {q.unit}，占 {percent(p.marketValueMills / account.totalMills, false, 1)}</p></div>
              </div>
              <div className="text-right"><Pnl value={p.unrealizedMills} className="block text-2xl" /><span className="mt-1 block text-xs text-ink-2">浮动盈亏 {percent(p.unrealizedMills / p.costMills, true)}</span></div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t-2 border-dashed pt-4 sm:grid-cols-4">
              {([["成本价", price(p.costMills / p.quantity, q.digits)], ["现价", price(q.lastMills, q.digits)], ["持仓成本", yuan(p.costMills)], ["市值", yuan(p.marketValueMills)]] as const).map(([k, v]) => <div key={k}><dt className="text-xs text-ink-2">{k}</dt><dd className="figure mt-1 text-[15px]">{v}</dd></div>)}
            </dl>
          </Link>
        );
      })}
    </div>
  );
}

function Records({ account, quotes, today }: { account: InvestAccount; quotes: InvestQuote[]; today: string | null }) {
  const [tab, setTab] = useState("fills");
  /** 成交与流水通过成交编号互相定位 */
  const [open, setOpen] = useState<string | null>(null);
  const meta = (symbol: string) => quotes.find((q) => q.symbol === symbol)!;
  const go = (t: string, fillId: string) => {
    setTab(t);
    setOpen(fillId);
  };
  const badge = (side: "BUY" | "SELL") => <span className={cn("grid size-9 shrink-0 place-items-center rounded-full font-black", side === "BUY" ? "bg-ink text-paper" : "border-2 border-ink")}>{side === "BUY" ? "买" : "卖"}</span>;
  const empty = <p className="py-6 text-ink-2">还没有记录</p>;
  const trigger = "h-10 flex-1 rounded-full text-sm font-bold text-ink-2 transition-colors data-[state=active]:bg-paper data-[state=active]:text-ink data-[state=active]:shadow-[0_1px_4px_rgb(28_24_51/.16)]";
  const row = "flex w-full items-center gap-3 rounded-[18px] px-2 py-2.5 text-left";
  return (
    <section className="rounded-[28px] bg-paper p-5 lg:p-6" aria-label="明细">
      <Tabs.Root value={tab} onValueChange={(t) => { setTab(t); setOpen(null); }}>
        <Tabs.List className="flex rounded-full bg-field p-1" aria-label="明细类型">
          <Tabs.Trigger value="fills" className={trigger}>成交 {account.fills.length || ""}</Tabs.Trigger>
          <Tabs.Trigger value="orders" className={trigger}>订单 {account.orders.length || ""}</Tabs.Trigger>
          <Tabs.Trigger value="ledger" className={trigger}>资金流水</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="fills" className="mt-3 outline-none">
          {account.fills.length ? account.fills.map((f) => {
            const q = meta(f.symbol), on = open === f.id;
            return (
              <div key={f.id} className={cn("-mx-2 rounded-[18px] transition-colors", on && "bg-field")}>
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : f.id)} className={cn(row, !on && "hover:bg-field")}>
                  {badge(f.side)}
                  <span className="min-w-0 leading-snug"><b className="block truncate">{q.name}</b><span className="text-xs text-ink-2">{when(f.quoteTime, today)}　{price(f.priceMills, q.digits)} × {f.quantity}</span></span>
                  <span className="ml-auto text-right leading-snug"><span className="figure block text-[15px]">{f.side === "BUY" ? "−" : "+"}{yuan(f.amountMills)}</span>{f.realizedMills !== null && <span className="text-xs text-ink-2">盈亏 <Pnl value={f.realizedMills} /></span>}</span>
                  <ChevronDown className={cn("size-4 shrink-0 text-ink-2 transition-transform", on && "rotate-180")} />
                </button>
                {on && (
                  <div className="animate-rise px-3 pb-3 pl-14 text-sm">
                    <p>现金 <span className="figure">{yuan(f.cashBeforeMills)}</span> <ArrowRight className="mx-0.5 inline size-3.5" aria-label="变为" /> <b className="figure">{yuan(f.cashAfterMills)}</b></p>
                    <button type="button" className="mt-1 h-8 font-bold text-what hover:underline" onClick={() => go("ledger", f.id)}>查看这笔流水</button>
                  </div>
                )}
              </div>
            );
          }) : empty}
        </Tabs.Content>
        <Tabs.Content value="orders" className="mt-3 outline-none">
          {account.orders.length ? account.orders.map((o) => {
            const q = meta(o.symbol);
            return (
              <button key={o.id} type="button" onClick={() => go("fills", o.fillId)} className={cn(row, "hover:bg-field")}>
                {badge(o.side)}
                <span className="min-w-0 leading-snug"><b className="block truncate">{o.side === "BUY" ? "买入" : "卖出"}{q.name}</b><span className="text-xs text-ink-2">{when(o.quoteTime, today)}　{o.quantity} {q.unit}</span></span>
                <span className="ml-auto rounded-full bg-field px-3 py-1 text-xs font-bold">全部成交</span>
              </button>
            );
          }) : empty}
        </Tabs.Content>
        <Tabs.Content value="ledger" className="mt-3 outline-none">
          {account.ledger.map((c) => {
            const f = c.fillId ? account.fills.find((x) => x.id === c.fillId) : null;
            const body = (
              <>
                <span className="min-w-0 leading-snug"><b className="block truncate">{f ? `${f.side === "BUY" ? "买入" : "卖出"}${meta(f.symbol).name}` : "模拟本金"}</b><span className="text-xs text-ink-2">{when(c.at, today)}</span></span>
                <span className="ml-auto text-right leading-snug"><span className="figure block text-[15px]">{yuan(c.amountMills, true)}</span><span className="text-xs text-ink-2">余额 <span className="figure">{yuan(c.balanceMills)}</span></span></span>
              </>
            );
            return f
              ? <button key={c.id} type="button" onClick={() => go("fills", f.id)} className={cn(row, "hover:bg-field", open === f.id && "bg-what-soft hover:bg-what-soft")}>{body}</button>
              : <div key={c.id} className={row}>{body}</div>;
          })}
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}

function Portfolio({ state, account }: { state: InvestState; account: InvestAccount }) {
  const { quotes } = state.market;
  return (
    <>
      <MarketBar state={state} />
      <div className="animate-rise mx-auto w-full max-w-[1440px] px-3 pb-10 pt-3 lg:px-10">
        <Link to="/invest" viewTransition className="inline-flex h-11 items-center gap-2 rounded-full pr-4 font-bold hover:opacity-70"><ArrowLeft className="size-5" />自由投资</Link>
        <section className="rounded-[28px] bg-paper p-5 lg:rounded-[36px] lg:p-8">
          <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,400px)]">
            <div>
              <h1 className="font-bold">我的模拟资产</h1>
              <p className="figure mt-1.5 text-[clamp(44px,6.2vw,84px)] font-black">{yuan(account.totalMills)}</p>
              <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                <div><dt className="text-xs text-ink-2">累计盈亏</dt><dd className="mt-1"><Pnl value={account.pnlMills} className="text-xl" /></dd></div>
                <div><dt className="text-xs text-ink-2">已实现</dt><dd className="mt-1"><Pnl value={account.realizedMills} className="text-xl" /></dd></div>
                <div><dt className="text-xs text-ink-2">未实现</dt><dd className="mt-1"><Pnl value={account.unrealizedMills} className="text-xl" /></dd></div>
                <div><dt className="text-xs text-ink-2">可用现金</dt><dd className="figure mt-1 text-xl">{yuan(account.cashMills)}</dd></div>
              </dl>
            </div>
            <AssetTrend account={account} />
          </div>
          <AssetGauge account={account} quotes={quotes} className="mt-6" />
        </section>
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Holdings account={account} quotes={quotes} />
          <Records account={account} quotes={quotes} today={state.market.receivedAt} />
        </div>
      </div>
    </>
  );
}

export default function InvestPortfolio() {
  const { data } = useInvest();
  const ok = data && data.market.status !== "UNAVAILABLE";
  return (
    <Page title="我的资产">
      {!ok ? <InvestGate /> : data.account ? <Portfolio state={data} account={data.account} />
        : <><MarketBar state={data} /><StatePage title="还没有模拟账户" actions={<EnterButton />}>进入后有 10 万模拟金。</StatePage></>}
    </Page>
  );
}
