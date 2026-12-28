import { ArrowRight, Crosshair, LoaderCircle, Minus, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Notice, Replay } from "@/hooks/use-replay";
import { plannedQty } from "@/lib/review";
import type { Draft } from "@/lib/store";
import { plansFrom } from "@/lib/replay-client";
import type { Fill, Plan, PlanIntent, Position, Quote, Round, Snapshot } from "@/lib/types";
import { amount as yuan, priceOf, unit } from "@/lib/replay-format";
import { cheng, cn, parts, percent, planGap, tone } from "@/lib/utils";
import { OverSwatch, PositionGauge } from "./position-gauge";
import { Button } from "./ui/button";

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0"><dt className="text-xs text-ink-2">{label}</dt><dd className="figure mt-0.5 text-[15px]">{children}</dd></div>
);

function Stamp({ fill }: { fill: Fill }) {
  return (
    <div key={fill.id} className="stamp grid size-[74px] shrink-0 place-content-center rounded-full border-[3px] border-what text-center text-what outline outline-1 -outline-offset-[7px] outline-what" aria-hidden>
      <span className="text-[15px] font-black leading-none">{fill.side === "BUY" ? "买入" : "卖出"}</span>
      <span className="mt-1 text-xs font-bold leading-none">{parts(fill.barEndAt).time}</span>
    </div>
  );
}

/** 只播报需要用户处理的情况，成交由印章和内容切换表达，同时提供读屏文本 */
export function NoticeLine({ notice, className }: { notice: Notice | null; className?: string }) {
  return (
    <div aria-live="polite" className={className}>
      {notice?.kind === "warn" && <p className="animate-rise mb-3 rounded-2xl border border-warn/25 bg-warn-soft px-4 py-2.5 text-sm font-bold text-warn">{notice.text}</p>}
      {notice?.kind === "fill" && <span className="sr-only">{notice.fill.side === "BUY" ? "买入" : "卖出"}成交，{notice.fill.quantity} {unit(notice.fill.symbol)}，价格 {priceOf(notice.fill.symbol, notice.fill.priceMills)} 元</span>}
    </div>
  );
}

type BuyProps = { snapshot: Snapshot; quote: Quote; draft: Draft; setDraft: (d: Draft) => void; busy: boolean; onBuy: (qty: number, plan: PlanIntent) => void };

function BuyForm({ snapshot, quote, draft, setDraft, busy, onBuy }: BuyProps) {
  const { cashMills, totalMills } = snapshot.account;
  const price = quote.bars.at(-1)!.closeMills;
  const max = Math.floor(cashMills / price);
  const qty = /^\d+$/.test(draft.qty) ? Number(draft.qty) : 0;
  // 界面按“成”填写，换算成百分数保存；留空表示没有计划，不变成零
  const target = draft.target === "" ? null : Math.round(Number(draft.target) * 100) / 10;
  const targetOk = target === null || (target >= 0 && target <= 100);
  const plan = target !== null && targetOk ? target : null;
  const bars = draft.bars === "" ? null : Number(draft.bars);
  const barsOk = bars === null || (Number.isInteger(bars) && bars >= 1 && bars <= 5040);
  const suggested = plan === null ? null : plannedQty(totalMills, plan, price, max);
  const error = draft.qty === "" ? null : qty < 1 ? `请输入至少 1 ${quote.unit}的整数` : qty > max ? `现金最多够买 ${max} ${quote.unit}` : null;
  const ready = qty >= 1 && !error && targetOk && barsOk && !busy && snapshot.status === "ACTIVE";
  const weight = (price * qty) / totalMills;
  const gap = plan !== null && qty > 0 && !error ? planGap(weight, plan) : null;
  const setQty = (n: number) => setDraft({ ...draft, qty: String(Math.max(1, Math.min(max, n))) });
  const round = "grid size-11 shrink-0 place-items-center rounded-full bg-field transition-colors hover:bg-line active:scale-95";
  const [planOpen, setPlanOpen] = useState(() => Boolean(draft.target || draft.reason || draft.bars));

  return (
    <form className="flex flex-1 flex-col" onSubmit={(e) => {
      e.preventDefault();
      if (ready) onBuy(qty, { targetPct: plan, reason: draft.reason.trim(), holdingBars: bars });
    }}>
      {planOpen ? (
        <div className="rounded-2xl border border-what/20 bg-field p-2.5">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-xs font-bold text-what">交易计划（选填）</span>
            <button type="button" onClick={() => setPlanOpen(false)} className="text-xs font-bold text-ink-2 hover:text-ink">
              收起
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="rounded-xl bg-what-soft/75 px-3 py-2 focus-within:outline-3 focus-within:outline-what">
              <span className="block text-xs font-bold text-what">计划买几成</span>
              <span className="flex items-baseline">
                <input inputMode="decimal" autoComplete="off" placeholder="选填" value={draft.target} aria-invalid={!targetOk} aria-label="计划仓位，几成"
                  onChange={(e) => /^\d{0,2}(\.\d?)?$/.test(e.target.value) && setDraft({ ...draft, target: e.target.value })} className="h-7 w-full min-w-0 bg-transparent text-base font-bold outline-none placeholder:font-normal" />成
              </span>
            </label>
            <label className="rounded-xl bg-what-soft/75 px-3 py-2 focus-within:outline-3 focus-within:outline-what">
              <span className="block text-xs font-bold text-what">计划持有几根</span>
              <span className="flex items-baseline">
                <input inputMode="numeric" autoComplete="off" placeholder="选填" value={draft.bars} aria-invalid={!barsOk} aria-label="预期持有根数"
                  onChange={(e) => /^\d{0,4}$/.test(e.target.value) && setDraft({ ...draft, bars: e.target.value })} className="h-7 w-full min-w-0 bg-transparent text-base font-bold outline-none placeholder:font-normal" />根
              </span>
            </label>
          </div>
          <label className="mt-2 block rounded-xl bg-what-soft/75 px-3 py-2 focus-within:outline-3 focus-within:outline-what">
            <span className="block text-xs font-bold text-what">为什么想买</span>
            <input maxLength={60} autoComplete="off" placeholder="写下入场依据，复盘时对照" value={draft.reason} aria-label="买入理由" onChange={(e) => setDraft({ ...draft, reason: e.target.value })} className="h-7 w-full bg-transparent text-base outline-none lg:text-[15px]" />
          </label>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setPlanOpen(true)}
          className="flex items-center justify-between rounded-2xl border border-dashed border-what/35 bg-what-soft/45 px-3.5 py-2.5 text-left text-xs font-bold text-what transition-colors hover:bg-what-soft"
        >
          <span>+ 记录交易计划</span>
          <span className="font-normal text-ink-2">仓位 / 理由 / 周期（选填）</span>
        </button>
      )}

      <div className="mt-4 flex items-center gap-2">
        <button type="button" aria-label={`减少 1 ${quote.unit}`} className={round} onClick={() => setQty(qty - 1)}><Minus className="size-5" /></button>
        <label className="flex min-w-0 flex-1 items-baseline justify-center gap-1.5">
          <input id="qty" inputMode="numeric" autoComplete="off" value={draft.qty} aria-invalid={!!error} aria-label="买入数量" aria-describedby="qty-help"
            onChange={(e) => setDraft({ ...draft, qty: e.target.value.replace(/\D/g, "").slice(0, 6) })}
            style={{ width: `${Math.max(1, draft.qty.length) * 0.62 + 0.15}em` }}
            className={cn("figure bg-transparent text-right text-[52px] outline-none", error && "text-ink-2")} />
          <span className="font-bold">{quote.unit}</span>
        </label>
        <button type="button" aria-label={`增加 1 ${quote.unit}`} className={round} onClick={() => setQty(qty + 1)}><Plus className="size-5" /></button>
      </div>
      <p id="qty-help" className={cn("mt-1 text-center text-sm", error ? "font-bold text-ink" : "text-ink-2")}>{error ?? `现价 ${priceOf(quote.symbol, price)}，最多可买 ${max} ${quote.unit}`}</p>

      <PositionGauge size="lg" className="mt-2.5" value={Math.min(1, weight)} plan={plan === null ? null : plan / 100} slider={{ value: Math.min(qty, max), max: Math.floor(totalMills / price), onChange: setQty, label: "买入数量", unit: quote.unit }} />
      <div className="mt-2 min-h-10">
        {!targetOk ? <p className="text-sm font-bold">计划仓位请填 0 到 10 成之间</p>
          : !barsOk ? <p className="text-sm font-bold">预期持有根数请填 1 到 5040 之间</p>
          : suggested === 0 ? <p className="text-sm font-medium text-ink-2">计划金额或现金不足 1 {quote.unit}</p>
          : plan !== null && max < Math.floor(totalMills * plan / 100 / price)
            ? <p className="text-sm font-bold">现金不足以达到计划仓位，最多可买 {max} {quote.unit}</p>
          : gap && gap.kind !== "same" ? (
            <div className={cn("flex items-center justify-between gap-2 rounded-2xl py-1 pl-3.5 pr-1 text-sm font-bold", gap.kind === "over" ? "border border-warn/25 bg-warn-soft text-warn" : "bg-what-soft")}>
              {gap.text}
              <button type="button" onClick={() => setQty(suggested!)} className="h-8 rounded-full bg-ink px-3 text-paper">改为 {suggested} {quote.unit}</button>
            </div>
          ) : gap ? <p className="py-1 text-sm font-bold text-what">{gap.text}</p> : null}
      </div>

      <dl className="mt-auto grid grid-cols-3 gap-2 border-t-2 max-lg:mt-3 border-dashed pt-3.5">
        <Fact label="预估金额">{yuan(price * qty)}</Fact>
        <Fact label="买后仓位">{percent(weight, false, 1)}</Fact>
        <Fact label="剩余现金">{error ? "—" : yuan(cashMills - price * qty)}</Fact>
      </dl>
      <Button type="submit" variant="sun" size="lg" className="mt-4 w-full" disabled={!ready}>
        {busy && <LoaderCircle className="animate-spin" />}{busy ? "正在成交" : qty ? `买入 ${qty} ${quote.unit}` : "买入"}
      </Button>
      <p className="mt-2 text-center text-xs text-ink-2">按下一根K线开盘价成交</p>
    </form>
  );
}

function Holding({ snapshot, quote, position, cycle, plan, busy, onOrder }: { snapshot: Snapshot; quote: Quote; position: Position; cycle: { fills: Fill[]; realizedMills: number }; plan: Plan | null; busy: boolean; onOrder: (side: "BUY" | "SELL", qty: number) => Promise<boolean> }) {
  const [side, setSide] = useState<"BUY" | "SELL" | null>(null);
  const [text, setText] = useState("");
  const price = quote.bars.at(-1)!.closeMills;
  const max = side === "BUY" ? Math.floor(snapshot.account.cashMills / price) : position.quantity - 1;
  const qty = Number(text);
  const valid = Number.isSafeInteger(qty) && qty > 0 && qty <= max;
  const weight = position.marketValueMills / snapshot.account.totalMills;
  const pnl = position.unrealizedMills;
  const target = plan?.targetPct ?? null;
  const gap = target === null ? null : planGap(weight, target);
  const ended = snapshot.status !== "ACTIVE";
  // 买入按钮会原地换成卖出，短暂锁定以免连点误卖
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setArmed(true), 700);
    return () => clearTimeout(id);
  }, []);
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">手里有 {position.quantity} {quote.unit}</p>
          <p className={cn("figure mt-2.5", yuan(pnl, true).length > 8 ? "text-[32px]" : "text-[46px]", tone(pnl))}>{yuan(pnl, true)}</p>
          <p className={cn("mt-1 font-bold", tone(pnl))}>{percent(pnl / position.costMills, true)}<span className="ml-2 font-normal text-ink-2">浮动盈亏</span></p>
        </div>
        <Stamp fill={cycle.fills.at(-1)!} />
      </div>
      {(!side || ended) && (
        <>
          <div className="mt-4 flex items-baseline justify-between"><span className="font-bold">仓位</span><span className="figure text-2xl">{percent(weight, false, 1)}</span></div>
          <PositionGauge size="lg" className="mt-1" value={weight} plan={target === null ? null : target / 100} />
          {gap && <p className="mt-1.5 flex items-center gap-2 text-sm font-bold">{gap.kind === "over" && <OverSwatch />}{gap.kind === "under" && <i className="size-3.5 rounded bg-what/35" />}计划 {cheng(target!)} 成，{gap.kind === "same" ? "实际基本一致" : `实际${gap.text.slice(3)}`}</p>}
          {plan?.holdingBars != null && <p className="mt-1.5 text-sm">计划持有 {plan.holdingBars} 根</p>}
          {plan?.reason && <p className="mt-3 line-clamp-2 text-sm text-ink-2">买入时你写道：<span className="font-medium text-ink">{plan.reason}</span></p>}
          {plan?.source === "local" && <p className="text-sm text-ink-2">计划来自本机记录</p>}
          {!plan && plansFrom === "server" && <p className="mt-3 text-sm text-ink-2">计划未记录</p>}
        </>
      )}
      <dl className="mt-auto grid grid-cols-2 gap-x-3 gap-y-2 border-t-2 border-dashed pt-2.5">
        <Fact label="成本价">{priceOf(quote.symbol, position.costMills / position.quantity)}</Fact>
        <Fact label="现价">{priceOf(quote.symbol, price)}</Fact>
        <Fact label="持仓市值">{yuan(position.marketValueMills)}</Fact>
        <Fact label="剩余现金">{yuan(snapshot.account.cashMills)}</Fact>
      </dl>
      <p className="mt-3 text-sm text-ink-2">本轮 {cycle.fills.length} 笔成交 · 已实现 {yuan(cycle.realizedMills, true)} 元</p>
      {!ended && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(["BUY", "SELL"] as const).map((kind) => (
            <Button key={kind} variant={side === kind ? "ink" : "ghost"} className="border border-line"
              aria-pressed={side === kind} disabled={busy}
              onClick={() => { setSide(side === kind ? null : kind); setText(""); }}>
              {kind === "BUY" ? "加仓" : "减仓"}
            </Button>
          ))}
        </div>
      )}
      {side && !ended ? (
        <form className="mt-3" onSubmit={async (e) => {
          e.preventDefault();
          if (valid && !busy && armed && await onOrder(side, qty)) setSide(null);
        }}>
          <label className="flex items-center gap-2 rounded-2xl bg-field px-4 py-3">
            {side === "BUY" ? "再买" : "卖出"}
            <input id="adjust-qty" autoFocus aria-label="调整数量" inputMode="numeric" autoComplete="off"
              className="figure min-w-0 flex-1 rounded-lg px-1 text-right text-xl" placeholder="输入数量" value={text} disabled={busy}
              aria-invalid={!!text && !valid} onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 6))} />
            {quote.unit}
          </label>
          <p className="mt-2 text-sm text-ink-2" aria-live="polite">
            {!max ? side === "BUY" ? "现金不足，无法加仓" : "仅剩一单位，请收起减仓后全部卖出"
              : valid ? `预计${side === "BUY" ? "花费" : "收回"} ${yuan(qty * price)} 元，交易后持有 ${position.quantity + (side === "BUY" ? qty : -qty)} ${quote.unit}`
              : `请输入 1 至 ${max} ${quote.unit}${side === "SELL" ? "，清仓请用全部卖出" : ""}`}
          </p>
          <Button type="submit" variant="sun" size="lg" className="mt-3 w-full" disabled={!valid || busy}>
            {busy ? "正在成交" : side === "BUY" ? "确认加仓" : "确认减仓"}
          </Button>
        </form>
      ) : (
        <Button variant="ink" size="lg" className="mt-3 w-full" disabled={busy || ended} onClick={() => armed && onOrder("SELL", position.quantity)}>
          {busy && <LoaderCircle className="animate-spin" />}{busy ? "正在成交" : `全部卖出 ${position.quantity} ${quote.unit}`}
        </Button>
      )}
      <p className="mt-2 text-center text-xs text-ink-2">{ended ? "行情已播完，不能再卖出" : "按下一根K线开盘价成交"}</p>
    </div>
  );
}

function Result({ round, sessionId, ended, onAgain }: { round: Round; sessionId: string; ended: boolean; onAgain: () => void }) {
  const pnl = round.realizedMills;
  const a = parts(round.buy.barEndAt), b = parts(round.sell.barEndAt);
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">本轮已清仓 · {round.fills.length} 笔成交</p>
          <p className={cn("figure mt-2.5", yuan(pnl, true).length > 8 ? "text-[32px]" : "text-[46px]", tone(pnl))}>{yuan(pnl, true)}</p>
          <p className={cn("mt-1 font-bold", tone(pnl))}>{percent(pnl / round.spentMills, true)}<span className="ml-2 font-normal text-ink-2">本轮收益</span></p>
        </div>
        <Stamp fill={round.sell} />
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-3">
        <Fact label={`${a.short} ${a.time} 建仓`}>{priceOf(round.buy.symbol, round.buy.priceMills)}</Fact>
        <Fact label={`${b.short} ${b.time} 清仓`}>{priceOf(round.sell.symbol, round.sell.priceMills)}</Fact>
      </dl>
      <div className="mt-auto rounded-[22px] bg-what-soft p-5">
        <p className="display text-[26px] leading-tight">{round.fills.length === 2 ? <>如果当时<br />少买一些呢？</> : <>分批买卖，<br />每笔赚亏多少？</>}</p>
        <Button asChild variant="ink" size="lg" className="mt-4 w-full"><Link to={`/reviews/${sessionId}/${round.sell.id}`} viewTransition>回看这次买卖<ArrowRight /></Link></Button>
      </div>
      {!ended && <Button variant="ghost" className="mt-2 w-full" onClick={onAgain}>在这一局里继续练</Button>}
    </div>
  );
}

export function Records({ replay, focusId, onLocate }: { replay: Replay; focusId?: string; onLocate: (f: Fill) => void }) {
  const { fills, rounds, snapshot } = replay;
  const { account } = snapshot!;
  return (
    <div className="flex flex-1 flex-col">
      <dl className="grid grid-cols-2 gap-3 border-b-2 border-dashed pb-4">
        <Fact label="总资产">{yuan(account.totalMills)}</Fact>
        <Fact label="本局累计盈亏"><span className={tone(account.pnlMills)}>{yuan(account.pnlMills, true)}</span></Fact>
        <Fact label="可用现金">{yuan(account.cashMills)}</Fact>
        <Fact label="已完成买卖">{rounds.length} 次</Fact>
      </dl>
      {fills.length ? (
        <ul className="-mx-2 mt-2 min-h-0 flex-1 overflow-y-auto">
          {fills.map((f) => {
            const buy = f.side === "BUY";
            const p = parts(f.barEndAt);
            return (
              <li key={f.id} className={cn("flex items-center rounded-2xl", f.id === focusId && "bg-what-soft")}>
                <button type="button" title="在图中定位" onClick={() => onLocate(f)} className="group flex min-w-0 flex-1 items-center gap-1.5 rounded-2xl p-2 text-left">
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-full font-black", buy ? "bg-ink text-paper" : "border-2 border-ink")}>{buy ? "买" : "卖"}</span>
                  <span className="min-w-0 leading-snug"><span className="figure block text-sm">{priceOf(f.symbol, f.priceMills)} × {f.quantity} {unit(f.symbol)}</span><span className="text-xs text-ink-2">{f.symbol} · {p.short} {p.time}</span></span>
                  <span className={cn("figure ml-auto text-[15px]", tone(f.realizedMills ?? 0))}>{f.realizedMills != null && yuan(f.realizedMills, true)}</span>
                  <Crosshair className="size-4 shrink-0 text-ink-2 group-hover:text-what" />
                </button>
                {rounds.some((r) => r.sell.id === f.id) && <Link to={`/reviews/${snapshot!.id}/${f.id}`} viewTransition className="grid h-11 place-items-center rounded-full px-3 text-sm font-bold text-what hover:bg-what-soft">复盘</Link>}
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-5 text-ink-2">还没有成交</p>}
    </div>
  );
}

type Props = {
  replay: Replay; quote: Quote; draft: Draft; setDraft: (d: Draft) => void; position: Position | null;
  result: Round | null; onDone: (side: "BUY" | "SELL") => void; onAgain: () => void;
};
export function OrderSlip({ replay, quote, draft, setDraft, position, result, onDone, onAgain }: Props) {
  const { snapshot, ordering, order, notice, unresolved, open, plans } = replay;
  const s = snapshot!;
  const busy = ordering || !!unresolved;
  const cycle = open.get(quote.symbol);
  return (
    <>
      <NoticeLine notice={notice} />
      {position && cycle ? (
        <Holding snapshot={s} quote={quote} position={position} cycle={cycle} plan={plans[cycle.fills[0].id] ?? null} busy={busy} onOrder={async (side, qty) => {
          const ok = await order(quote.symbol, side, qty);
          if (ok) onDone(side);
          return ok;
        }} />
      ) : result ? (
        <Result round={result} sessionId={s.id} ended={s.status !== "ACTIVE"} onAgain={onAgain} />
      ) : s.status !== "ACTIVE" ? (
        <p className="text-ink-2">行情已播完，不能再买入。</p>
      ) : (
        <BuyForm snapshot={s} quote={quote} draft={draft} setDraft={setDraft} busy={busy} onBuy={async (qty, p) => {
          if (await order(quote.symbol, "BUY", qty, p)) onDone("BUY");
        }} />
      )}
    </>
  );
}
