import { store } from "@/lib/store";
import { amount, holdings } from "@/lib/replay-format";
import { ArrowRight, LoaderCircle, RotateCw } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Sprout } from "@/components/brand";
import { PositionGauge } from "@/components/position-gauge";
import { RoundCard } from "@/components/round-card";
import { SceneChart } from "@/components/scene-chart";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { useCompact } from "@/hooks/use-compact";
import { useCurrentSession, useOptions, useStart } from "@/hooks/use-session";
import { replayClient, SYMBOL, type SessionData } from "@/lib/replay-client";
import { INVEST_ENABLED } from "@/lib/invest-client";
import { plannedQty, toRounds } from "@/lib/review";
import type { Fill, Quote } from "@/lib/types";
import { cn, parts, percent, tone, yuan } from "@/lib/utils";

const FALLBACK = "2026-07-22 11:00";
const PRINCIPAL = 100_000_000; // 固定 10 万虚拟本金，千分之一元
const SLIP = 356;

/** 整个首页是一个场景：上面是问题，下面是停在那一刻的行情，答案写在行情右侧的空白里。 */
function Scene({ title, lead, quote, fills, first, slip }: {
  title: ReactNode; lead: ReactNode; quote: Quote | null; fills?: Fill[]; first?: boolean; slip: ReactNode;
}) {
  const compact = useCompact();
  return (
    <section className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-3 pb-4 lg:min-h-[640px] lg:max-h-[860px] lg:px-10 lg:pb-7">
      <div className="relative grid gap-x-12 gap-y-4 px-2 pb-6 pt-3 lg:grid-cols-[minmax(0,1fr)_356px] lg:items-end lg:px-0 lg:pb-7 lg:pt-4">
        <h1 className="display text-[clamp(42px,min(6.2vw,11.4vh),92px)]">{title}</h1>
        {/* 与下方卡片左缘对齐 */}
        <div className="font-medium lg:-ml-6 lg:pb-2 lg:text-[17px]">
          {INVEST_ENABLED && (
            <div className="mb-3 inline-flex rounded-full bg-ink/8 p-1 text-sm font-bold" aria-label="投资模式">
              <span className="grid h-9 place-items-center rounded-full bg-ink px-4 text-paper" aria-current="true">历史回放</span>
              <Link to="/invest" viewTransition className="grid h-9 place-items-center rounded-full px-4 transition-colors hover:bg-ink/8">自由投资</Link>
            </div>
          )}
          {lead}
        </div>
      </div>
      <div className="night relative z-10 flex min-h-0 flex-1 flex-col rounded-[28px] bg-field p-4 lg:min-h-[400px] lg:rounded-[36px] lg:p-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 lg:pr-[380px]">
          <h2 className="font-extrabold">{quote?.name ?? "贵州茅台"}<span className="ml-2 font-normal text-ink-2">{quote?.symbol ?? SYMBOL}　5分钟K线</span></h2>
        </div>
        <div className="relative mt-2 h-[158px] lg:h-auto lg:min-h-0 lg:flex-1">
          {quote && <SceneChart quote={quote} fills={fills} roll={first} demo={first} count={compact ? 36 : 66} reserve={compact ? 0 : SLIP + 12} />}
        </div>
        <div className="day z-10 mt-3 flex flex-col rounded-[24px] bg-paper p-4 lg:absolute lg:inset-y-6 lg:right-6 lg:mt-0 lg:p-6" style={compact ? undefined : { width: SLIP }}>{slip}</div>
      </div>
    </section>
  );
}

function FirstVisit({ note }: { note?: string }) {
  const { options, failed, reload } = useOptions();
  const { start, busy, error } = useStart();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [n, setN] = useState(3);
  const at = options?.defaultStartAt ?? FALLBACK;
  const day = parts(at);
  useEffect(() => {
    if (!options) return;
    let live = true;
    // 预览不可用时仍可开局，只是首页少了行情图
    replayClient.preview(options.defaultStartAt).then((q) => live && setQuote(q), () => undefined);
    return () => {
      live = false;
    };
  }, [options]);

  const price = quote?.bars.at(-1)!.closeMills ?? null;
  const change = price !== null && quote!.previousCloseMills != null ? price / quote!.previousCloseMills - 1 : null;
  const qty = price === null ? null : plannedQty(PRINCIPAL, n * 10, price, Math.floor(PRINCIPAL / price));
  // 只用图上已经看得到的昨收举例，不涉及之后的行情
  const prev = quote?.previousCloseMills ?? null;
  const heldQty = qty === null || prev === null ? 0 : Math.min(qty, Math.floor(PRINCIPAL / prev));
  const heldPnl = prev === null || price === null ? 0 : heldQty * (price - prev);
  return (
    <Scene
      quote={quote} first
      title={<>{change === null ? "回到那天上午，" : `茅台${change < 0 ? "跌" : "涨"}了 ${percent(Math.abs(change))}，`}<br />换你，买不买？</>}
      lead={<>
        <p>{day.y}年{day.short}{day.half} {Number(day.time.slice(0, 2))} 点的真实行情。用 10 万模拟金买卖，一买一卖后可以改数量重算。</p>
        {note && <p className="mt-2 text-sm">{note}</p>}
      </>}
      slip={failed ? (
        <div className="my-auto">
          <p className="display text-2xl">暂时连不上行情服务</p>
          <Button variant="sun" size="lg" className="mt-5 w-full" onClick={reload}><RotateCw />重新连接</Button>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-extrabold">你打算买几成仓？</h3>
              <p className="min-h-5 text-sm text-ink-2">{qty !== null && <>约 {qty} 股，{yuan(qty * price!)} 元</>}</p>
            </div>
            <p className="figure text-[48px] lg:text-[56px]">{n}<span className="ml-1 text-[.45em]">成</span></p>
          </div>
          <PositionGauge className="mt-1 lg:my-auto" value={n / 10} slider={{ value: n, max: 10, unit: "成", label: "计划仓位", onChange: setN }} />
          {heldQty > 0 && (
            <p className="order-1 mt-3 rounded-2xl bg-what-soft px-4 py-2.5 text-sm leading-snug lg:order-none lg:mt-2" aria-live="polite">
              要是昨天收盘就买了 {heldQty} 股，<br />到现在{heldPnl < 0 ? "亏" : "赚"}
              <b className={cn("figure mx-1 text-xl", tone(heldPnl))}>{yuan(Math.abs(heldPnl))}</b>元
            </p>
          )}
          <Button variant="sun" size="lg" className="mt-3 w-full" disabled={!options || busy} onClick={() => start(at, { qty: String(qty || 10), target: String(n), reason: "", bars: "" })}>
            {busy && <LoaderCircle className="animate-spin" />}带着 {n} 成的计划进去{!busy && <ArrowRight />}
          </Button>
          <div className="order-2 mt-1.5 flex justify-between lg:order-none text-sm font-bold">
            <button type="button" disabled={!options || busy} className="h-10 rounded-full px-2 hover:underline" onClick={() => start(at)}>先不买，进去看看</button>
            <Link to="/replay" viewTransition className="grid h-10 place-items-center rounded-full px-2 hover:underline">换一天</Link>
          </div>
          {error && <p className="order-3 text-sm font-bold" role="alert">{error}</p>}
        </>
      )}
    />
  );
}

function Returning({ data }: { data: SessionData }) {
  const { snapshot: s, fills, plans, equity } = data;
  const now = parts(s.currentAt);
  const rounds = useMemo(() => toRounds(fills, plans), [fills, plans]);
  const last = rounds.at(-1);
  const selected = store.selected(s.id);
  const held = s.positions.find((p) => p.symbol === selected) ?? s.positions[0];
  const symbol = held?.symbol ?? last?.buy.symbol ?? selected;
  const quote = s.quotes.find((q) => q.symbol === symbol) ?? s.quotes[0];
  const ended = s.status === "FINISHED";
  const pnl = held?.unrealizedMills ?? 0;
  const closedAt = rounds.findLast((r) => r.buy.symbol === symbol)?.sell.barEndAt;
  const entry = fills.findLast((f) => f.symbol === symbol && f.side === "BUY" && (!closedAt || f.barEndAt > closedAt));
  const plan = entry ? plans[entry.id] : null;
  const go = <Button asChild variant="sun" size="lg" className="mt-4 w-full"><Link to={`/replay/${s.id}`} viewTransition>{ended ? "查看这一局" : `从 ${now.time} 继续`}<ArrowRight /></Link></Button>;
  return (
    <>
      <Scene
        quote={quote} fills={fills.filter((f) => f.symbol === symbol)}
        title={held
          ? <>手里有 {held.quantity} {quote.unit}，<br />{ended ? "行情播完了。" : "继续拿，还是卖？"}</>
          : last
            ? <>上一轮卖完了，<br />{last.fills.length === 2 ? "换个数量看看？" : "回看每笔成交？"}</>
            : <>你还没出手，<br />{ended ? "行情播完了。" : "现在买不买？"}</>}
        lead={<><p>上次看到 {now.short} {now.time}</p>{held && <p>{holdings(s.positions)}</p>}
          {!held && last && <Button asChild variant="ink" className="mt-3"><Link to={`/reviews/${s.id}/${last.sell.id}`} viewTransition>回看这一笔<ArrowRight /></Link></Button>}</>}
        slip={
          <>
            <h3 className="text-lg font-extrabold">{held ? "浮动盈亏" : "你的模拟账户"}</h3>
            {held ? (
              <>
                <p className={cn("figure mt-3 text-[46px] lg:mt-auto", tone(pnl))}>{amount(pnl, true)}</p>
                <p className="mt-4 flex justify-between font-bold"><span>仓位</span><span className="figure">{percent(held.marketValueMills / s.account.totalMills, false, 1)}</span></p>
                <PositionGauge value={held.marketValueMills / s.account.totalMills} plan={plan?.targetPct == null ? null : plan.targetPct / 100} />
              </>
            ) : (
              <dl className="mt-3 grid gap-4 lg:my-auto">
                <div><dt className="text-sm text-ink-2">可用现金</dt><dd className="figure mt-1 text-[38px]">{amount(s.account.cashMills)}</dd></div>
                <div className="flex gap-10">
                  <div><dt className="text-sm text-ink-2">本局累计盈亏</dt><dd className={cn("figure mt-1 text-xl", tone(s.account.pnlMills))}>{amount(s.account.pnlMills, true)}</dd></div>
                  <div><dt className="text-sm text-ink-2">完成买卖</dt><dd className="figure mt-1 text-xl">{rounds.length} 次</dd></div>
                </div>
              </dl>
            )}
            <div className="lg:mt-auto">{go}<Button asChild variant="ghost" className="mt-1.5 w-full"><Link to="/replay" viewTransition>换一天重新开始</Link></Button></div>
          </>
        }
      />
      {last && (
        <section className="mx-auto w-full max-w-[1440px] px-3 pb-10 pt-4 lg:px-10 lg:pb-14">
          <div className="mb-4 flex items-center justify-between gap-4 px-2 lg:px-0">
            <h2 className="display text-[clamp(24px,2.5vw,36px)]">最近一笔买卖</h2>
            {rounds.length > 1 && <Button asChild><Link to="/reviews" viewTransition>本局全部 {rounds.length} 笔</Link></Button>}
          </div>
          <RoundCard round={last} equity={equity} sessionId={s.id} featured />
        </section>
      )}
    </>
  );
}

export default function Home() {
  const session = useCurrentSession();
  return (
    <Page title="首页" className="bg-sun">
      {session.phase === "loading" ? (
        <div className="grid flex-1 place-items-center" role="status"><Sprout className="w-28" sway /><span className="sr-only">正在读取练习进度</span></div>
      ) : session.phase === "ready" ? (
        <Returning data={session.data} />
      ) : session.phase === "offline" ? (
        <Scene
          quote={null} title={<>行情服务<br />没有连上。</>} lead={<p>进度没有丢，连上后可以继续。</p>}
          slip={<div className="my-auto"><p className="text-lg font-extrabold">请检查网络</p><Button variant="sun" size="lg" className="mt-5 w-full" onClick={session.reload}><RotateCw />重新连接</Button></div>}
        />
      ) : (
        <FirstVisit note={session.phase === "missing" ? "上次那一局已经失效，需要重新开始。" : undefined} />
      )}
    </Page>
  );
}
