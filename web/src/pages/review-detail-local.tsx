import { ArrowDown, ArrowLeft, ArrowRight, Minus, Plus, RotateCw } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Sprout, StatePage } from "@/components/brand";
import { DayTile } from "@/components/calendar-page";
import { MomentChart, OutcomeChart, type Moment } from "@/components/review-charts";
import { OverSwatch, PositionGauge } from "@/components/position-gauge";
import { SourceBadge } from "@/components/report-status";
import { Button } from "@/components/ui/button";
import { useCompact } from "@/hooks/use-compact";
import { useSession } from "@/hooks/use-session";
import { plansFrom } from "@/lib/replay-client";
import type { SessionData } from "@/lib/replay-client";
import { analyse, toRounds, type Analysis } from "@/lib/review";
import type { Fill, Round } from "@/lib/types";
import { amount as yuan, priceOf, unit, nameOf } from "@/lib/replay-format";
import { cheng, cn, parts, percent, planGap, tone } from "@/lib/utils";

/**
 * 仅前端模式的复盘详情：数值由本机按成交和权益曲线计算，没有服务端报告。
 * 页面顶部明确标注来源，不会和真实服务端报告混在一起。
 */

function BackLink() {
  const navigate = useNavigate();
  const { key } = useLocation();
  return (
    <button type="button" onClick={() => (key === "default" ? navigate("/reviews") : navigate(-1))} className="inline-flex h-11 items-center gap-2 rounded-full pr-4 font-bold hover:opacity-70">
      <ArrowLeft className="size-5" />返回
    </button>
  );
}

function Verdict({ round, data, sessionId }: { round: Round; data: Analysis; sessionId: string }) {
  const { buy, plan } = round;
  const pnl = round.realizedMills;
  const weight = data.weight(buy.quantity);
  const target = plan?.targetPct ?? null;
  const gap = target === null ? null : planGap(weight, target);
  const day = parts(buy.barEndAt);
  return (
    <section className="relative isolate overflow-hidden bg-what-soft">
      <Sprout className="pointer-events-none absolute -bottom-[38%] -left-[14%] -z-10 w-[720px] max-w-none opacity-55 max-lg:-bottom-[12%] max-lg:w-[560px]" inkClass="text-[#c5ceff]" whatClass="text-[#e8ebff]" trial={0.8} />
      <div className="mx-auto max-w-[1440px] px-5 pb-12 pt-1 lg:px-10 lg:pb-16">
        <div className="flex items-center justify-between">
          <BackLink />
          <Button asChild>
            <Link to={"/replay/" + sessionId} viewTransition>
              回到这一局
              <ArrowRight />
            </Link>
          </Button>
        </div>
        <div className="mt-4">
          <SourceBadge source="local" />
        </div>
        <div className="mt-5 grid items-end gap-x-14 gap-y-9 lg:grid-cols-[1.5fr_1fr]">
          <div className="animate-rise min-w-0">
            <div className="flex items-center gap-3">
              <DayTile at={buy.barEndAt} />
              <p className="font-bold leading-snug">
                {nameOf(buy.symbol)} · 累买 {round.bought} {unit(buy.symbol)}
                <br />
                <span className="font-normal text-ink-2">
                  {day.y}年 {day.weekday}，{day.time} 首次买入
                </span>
              </p>
            </div>
            <h1 className="display mt-5 text-[clamp(38px,5vw,76px)]">
              {gap === null ? (
                <>
                  买了 {cheng(weight * 100)} 成仓，
                  <br />
                  {plansFrom === "server" ? "未记录计划仓位。" : "没写计划仓位。"}
                </>
              ) : gap.kind === "same" ? (
                <>
                  计划 {cheng(target!)} 成，
                  <br />
                  也确实买了 {cheng(weight * 100)} 成。
                </>
              ) : (
                <>
                  计划 {cheng(target!)} 成，
                  <br />
                  首次买了 {cheng(weight * 100)} 成。
                </>
              )}
            </h1>
            <PositionGauge size="lg" className="mt-7 max-w-[720px] [--cell:#fff]" value={weight} plan={target === null ? null : target / 100} />
            <p className="mt-2 max-w-[46em] [&_i]:mx-1 [&_i]:align-[-2px]">
              {gap?.kind === "over" ? (
                <>
                  <OverSwatch />
                  {gap.text}
                </>
              ) : gap?.kind === "under" ? (
                gap.text
              ) : (
                gap?.text
              )}
            </p>
          </div>
          <div className="night rounded-[28px] bg-field p-6 lg:p-8">
            <p className="font-bold">本轮收益 · {round.fills.length} 笔成交</p>
            <p className={cn("figure mt-3 text-[clamp(48px,5vw,72px)]", tone(pnl))}>{yuan(pnl, true)}</p>
            <p className={cn("mt-1 text-lg font-bold", tone(pnl))}>
              {percent(pnl / round.spentMills, true)}
              <span className="ml-2 text-sm font-normal text-ink-2">按累计买入金额</span>
            </p>
            <blockquote className="mt-6 border-t border-line pt-5">
              {plan?.holdingBars != null && <p className="mb-2 text-sm">计划持有 {plan.holdingBars} 根</p>}
              <p className="text-sm text-ink-2">首次买入理由{plan?.source === "local" && "（本机记录）"}</p>
              <p className="mt-1 text-[17px] font-medium">{plan?.reason || <span className="text-ink-2">{plansFrom === "server" ? "没有记录" : "没有写"}</span>}</p>
            </blockquote>
            <Button asChild variant="sun" size="lg" className="mt-6 w-full">
              <a href={data.trial ? "#lab" : "#trades"}>
                {data.trial ? "换个数量试试" : "逐笔核对收益"}
                <ArrowDown />
              </a>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Story({ round, data, bars, compact }: { round: Round; data: Analysis; bars: SessionData["snapshot"]["quotes"][number]["bars"]; compact: boolean }) {
  const { buy, sell } = round;
  const [moment, setMoment] = useState<Moment | null>(null);
  const low = data.low.unrealizedMills;
  const complete = bars.some((b) => b.at === buy.barEndAt);
  const list: { id: Moment; name: string; at: string; price: number; pnl: number | null; note: string }[] = [
    { id: "buy", name: "建仓", at: buy.barEndAt, price: buy.priceMills, pnl: null, note: buy.quantity + " " + unit(buy.symbol) + "，花了 " + yuan(buy.amountMills) + " 元" },
    { id: "low", name: low < 0 ? "浮亏最深" : "浮盈最少", at: data.low.at, price: data.low.closeMills, pnl: low, note: "按收盘价估算" },
    { id: "sell", name: "清仓", at: sell.barEndAt, price: sell.priceMills, pnl: sell.realizedMills, note: "最后一笔 " + sell.quantity + " " + unit(sell.symbol) + "，收回 " + yuan(sell.amountMills) + " 元" },
  ];
  return (
    <section className="bg-paper">
      <div className="mx-auto max-w-[1440px] px-5 py-14 lg:px-10 lg:py-20">
        <h2 className="display text-[clamp(30px,3.6vw,52px)]">持有的 {data.bars} 根 K 线</h2>
        <p className="mt-2 text-ink-2">蓝色区域是持有期间</p>
        <div className="mt-7 grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="h-[300px] lg:h-[400px]">
            {complete ? (
              <MomentChart bars={bars} round={round} data={data} moment={moment} compact={compact} />
            ) : (
              <div className="grid h-full place-items-center rounded-3xl bg-field p-6 text-center text-ink-2">买入时的K线读不到了，成交和盈亏不受影响。</div>
            )}
          </div>
          <ol className="relative flex flex-col gap-2 self-center before:absolute before:bottom-10 before:left-[34px] before:top-10 before:w-1 before:bg-line">
            {list.map((x) => (
              <li key={x.id} className="relative">
                <button type="button" aria-pressed={moment === x.id} onClick={() => setMoment(moment === x.id ? null : x.id)} className={cn("grid w-full grid-cols-[40px_1fr_auto] items-center gap-x-4 rounded-[22px] p-4 text-left transition-colors hover:bg-field", moment === x.id && "bg-what-soft hover:bg-what-soft")}>
                  <span className={cn("grid size-10 place-items-center rounded-full text-[17px] font-black ring-4 ring-paper", x.id === "buy" ? "bg-ink text-paper" : x.id === "sell" ? "bg-paper shadow-[inset_0_0_0_2px_var(--ink)]" : "bg-what text-white")}>
                    {x.id === "buy" ? "买" : x.id === "sell" ? "卖" : low < 0 ? "低" : "少"}
                  </span>
                  <span className="min-w-0">
                    <b className="block">
                      {x.name}
                      <span className="ml-2 font-normal text-ink-2">
                        {parts(x.at).short} {parts(x.at).time}
                      </span>
                    </b>
                    <span className="text-sm text-ink-2">{x.note}</span>
                  </span>
                  <span className="text-right">
                    <span className="figure block text-[17px]">{priceOf(buy.symbol, x.price)}</span>
                    {x.pnl !== null && <span className={cn("figure text-[15px]", tone(x.pnl))}>{yuan(x.pnl, true)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/** 用金额变化说明数量的影响，不评价决定好坏。 */
function compare(diff: number, final: number, trialFinal: number, low: number, trialLow: number) {
  if (diff === 0) return "和实际数量一样";
  const d = trialFinal - final;
  const verb = final > 0 ? (d < 0 ? "少赚" : "多赚") : d > 0 ? "少亏" : "多亏";
  const first = final === 0 ? "最后都是不赚不亏" : "最后" + verb + " " + yuan(Math.abs(d)) + " 元";
  return low < 0 ? first + "，途中最深的浮亏从 " + yuan(-low) + " 元" + (diff < 0 ? "缩小" : "扩大") + "到 " + yuan(-trialLow) + " 元。" : first + "，持有期间每次收盘都没有浮亏。";
}

function Lab({ round, data, compact }: { round: Round; data: Analysis; compact: boolean }) {
  const { buy, plan } = round;
  const { maxQty: max, planned } = data.trial!;
  const [trial, setTrial] = useState(Math.max(1, Math.floor(buy.quantity / 2)));
  const [text, setText] = useState(String(trial));
  const pick = (n: number) => {
    const v = Math.max(1, Math.min(max, n));
    setTrial(v);
    setText(String(v));
  };
  const final = round.realizedMills, trialFinal = (final / buy.quantity) * trial;
  const low = data.low.unrealizedMills, trialLow = (low / buy.quantity) * trial;
  const round11 = "grid size-11 max-sm:size-10 shrink-0 place-items-center rounded-full bg-white/14 text-white transition-colors hover:bg-white/24 active:scale-95";
  const chip = (on: boolean) => cn("h-10 rounded-full px-4 text-sm font-bold transition-colors", on ? "bg-ink text-paper" : "bg-field hover:bg-what-soft");
  const columns = [
    { name: "实际", qty: buy.quantity, pnl: final, low, className: "night bg-field" },
    { name: "试算", qty: trial, pnl: trialFinal, low: trialLow, className: "bg-what-soft" },
  ];
  return (
    <section id="lab" className="scroll-mt-0 bg-[#3d50e6]">
      <div className="mx-auto max-w-[1440px] px-5 pb-10 pt-10 lg:px-10 lg:pb-14 lg:pt-9">
        <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 px-2 text-white">
          <h2 className="display flex flex-wrap items-center gap-x-3 gap-y-1 text-[clamp(26px,3.6vw,52px)] max-sm:gap-x-2">
            如果当时买
            <span className="flex items-center gap-2">
              <button type="button" aria-label={"减少 1 " + unit(buy.symbol)} className={round11} onClick={() => pick(trial - 1)}>
                <Minus className="size-5" />
              </button>
              <input
                id="trial"
                inputMode="numeric"
                autoComplete="off"
                aria-label="试算数量"
                value={text}
                style={{ width: Math.max(2.1, text.length * 0.65 + 0.5) + "em" }}
                className="figure rounded-2xl bg-white/14 py-1 text-center text-white outline-none focus:bg-white/24"
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 5);
                  setText(v);
                  if (Number(v) >= 1 && Number(v) <= max) setTrial(Number(v));
                }}
                onBlur={() => pick(Number(text) || trial)}
              />
              <button type="button" aria-label={"增加 1 " + unit(buy.symbol)} className={round11} onClick={() => pick(trial + 1)}>
                <Plus className="size-5" />
              </button>
            </span>
            {unit(buy.symbol)}
          </h2>
          <p className="max-w-[27em] text-[17px] font-medium lg:min-h-[3.2em]" aria-live="polite">
            {compare(trial - buy.quantity, final, trialFinal, low, trialLow)}
          </p>
        </div>

        <div className="mt-5 grid gap-5 rounded-[28px] bg-paper p-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8 lg:p-8">
          <div className="min-w-0">
            <div className="flex gap-5 text-sm font-bold">
              <span className="flex items-center gap-2">
                <i className="h-1 w-5 rounded bg-ink" />实际 {buy.quantity} {unit(buy.symbol)}
              </span>
              <span className="flex items-center gap-2 text-what">
                <i className="h-1.5 w-5 rounded bg-what" />试算 {trial} {unit(buy.symbol)}
              </span>
            </div>
            <div className="mt-2 h-[210px] lg:h-[clamp(200px,calc(100dvh-490px),340px)]">
              <OutcomeChart round={round} data={data} trial={trial} compact={compact} />
            </div>
            <PositionGauge size="lg" tone="what" className="mt-5" value={data.weight(trial)} actual={data.weight(buy.quantity)} plan={null} slider={{ value: trial, max: Math.round(trial / data.weight(trial)), onChange: pick, label: "试算数量", unit: unit(buy.symbol) }} />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {planned !== null && planned >= 1 && (
                <button type="button" className={chip(trial === planned)} onClick={() => pick(planned)}>
                  按计划 {cheng(plan!.targetPct!)} 成，{planned} {unit(buy.symbol)}
                </button>
              )}
              {buy.quantity > 1 && (
                <button type="button" className={chip(trial === Math.floor(buy.quantity / 2))} onClick={() => pick(Math.floor(buy.quantity / 2))}>
                  少买一半
                </button>
              )}
              <button type="button" className={chip(trial === buy.quantity)} onClick={() => pick(buy.quantity)}>
                和实际一样
              </button>
              <span className="text-sm text-ink-2 lg:ml-auto">
                {planned === 0 ? "计划的 " + cheng(plan!.targetPct!) + " 成不够买 1 " + unit(buy.symbol) + "，" : ""}预留同期交易现金后最多可买 {max} {unit(buy.symbol)}
              </span>
            </div>
          </div>
          <div className="grid gap-3">
            {columns.map((c) => (
              <dl key={c.name} className={cn("flex flex-col justify-center rounded-[22px] p-5 lg:p-6", c.className)}>
                <div className="flex items-baseline justify-between gap-2">
                  <dt className={cn("font-extrabold", c.name === "试算" && "text-what")}>{c.name}</dt>
                  <dd className="figure text-[15px]">
                    {c.qty} {unit(buy.symbol)}
                    <span className="text-ink-2 max-sm:block">　{percent(data.weight(c.qty), false, 1)}</span>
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
        <p className="mt-4 px-2 text-sm text-white/85">只改数量，买卖时间和价格不变。不影响账户，未计手续费。</p>
      </div>
    </section>
  );
}

function Transactions({ round }: { round: Round }) {
  const symbol = round.buy.symbol;
  return (
    <section id="trades">
      <div className="mx-auto w-full max-w-[1440px] px-5 py-12 lg:px-10 lg:py-16">
        <h2 className="display text-[clamp(30px,3.6vw,52px)]">这 {round.fills.length} 笔成交怎么算？</h2>
        <p className="mt-2 text-ink-2">本轮有分批交易，每次加减仓都会改变持仓数量。只改首次买入量可能导致后续无法成交，因此这里保留实际记录，暂不提供数量试算。</p>
        <ol className="my-7 divide-y divide-line rounded-[28px] bg-paper px-6 py-2 lg:px-8">
          {round.fills.map((f) => {
            const at = parts(f.barEndAt);
            return (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div>
                  <p className="font-bold">
                    {f.side === "BUY" ? "买入" : "卖出"} {f.quantity} {unit(symbol)} × {priceOf(symbol, f.priceMills)}
                  </p>
                  <p className="text-sm text-ink-2">
                    {at.short} {at.time} · 成交额 {yuan(f.amountMills)} 元
                  </p>
                </div>
                {f.realizedMills !== null && (
                  <div>
                    <p className={cn("font-bold", tone(f.realizedMills))}>已实现 {yuan(f.realizedMills, true)} 元</p>
                    <p className="text-sm text-ink-2">结转成本 {yuan(f.amountMills - f.realizedMills)} 元</p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <p className="font-bold">
          累计卖出 {yuan(round.spentMills + round.realizedMills)} 元 − 累计买入 {yuan(round.spentMills)} 元 = {yuan(round.realizedMills)} 元
        </p>
      </div>
    </section>
  );
}

function Detail({ data, fillId }: { data: SessionData; fillId: string }) {
  const compact = useCompact();
  const { snapshot, fills, plans, equity } = data;
  // 按卖出成交 ID 匹配完整买卖对
  const round = useMemo(() => toRounds(fills, plans).find((r) => r.sell.id === fillId) ?? null, [fills, plans, fillId]);
  const analysis = useMemo(() => round && analyse(round, equity), [round, equity]);
  if (!round || !analysis) {
    return (
      <StatePage
        title="这一局里没有这笔买卖"
        actions={
          <>
            <Button asChild variant="sun" size="lg">
              <Link to="/reviews">看看其他记录</Link>
            </Button>
            <Button asChild size="lg">
              <Link to={"/replay/" + snapshot.id}>回到这一局</Link>
            </Button>
          </>
        }
      >
        可能还没清仓，或者链接不对。
      </StatePage>
    );
  }
  const bars = snapshot.quotes.find((q) => q.symbol === round.buy.symbol)!.bars;
  return (
    <>
      <Verdict round={round} data={analysis} sessionId={snapshot.id} />
      <Story round={round} data={analysis} bars={bars} compact={compact} />
      {analysis.trial ? <Lab round={round} data={analysis} compact={compact} /> : <Transactions round={round} />}
    </>
  );
}

/** 仅前端模式的详情入口：没有服务端报告时使用本机计算，并标清来源。 */
export function LocalDetail({ sessionId, sellFillId }: { sessionId: string; sellFillId: string }) {
  const session = useSession(sessionId);
  if (session.phase === "ready") return <Detail key={sellFillId} data={session.data} fillId={sellFillId as Fill["id"]} />;
  if (session.phase === "offline") {
    return (
      <StatePage title="暂时连不上回放服务" actions={<Button variant="sun" size="lg" onClick={session.reload}><RotateCw />重新读取</Button>}>
        记录还在，请检查网络后重试。
      </StatePage>
    );
  }
  if (session.phase === "loading") return <StatePage title="正在翻回这次买卖…" busy />;
  return (
    <StatePage title="这份复盘已经失效" actions={<Button asChild variant="sun" size="lg"><Link to="/reviews">回到复盘列表</Link></Button>}>
      找不到这一局的记录。
    </StatePage>
  );
}
