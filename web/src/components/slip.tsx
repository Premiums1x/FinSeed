import { ArrowRight, Crosshair, LoaderCircle, Minus, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Notice, Replay } from "@/hooks/use-replay";
import { plannedQty } from "@/lib/review";
import type { Draft } from "@/lib/store";
import type { Fill, Plan, Position, Quote, Round, Snapshot } from "@/lib/types";
import { cheng, cn, parts, percent, planGap, tone, yuan } from "@/lib/utils";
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
      {notice?.kind === "warn" && <p className="animate-rise mb-3 rounded-2xl bg-ink px-4 py-2.5 text-sm font-bold text-paper">{notice.text}</p>}
      {notice?.kind === "fill" && <span className="sr-only">{notice.fill.side === "BUY" ? "买入" : "卖出"}成交，{notice.fill.quantity} 股，价格 {yuan(notice.fill.priceMills)} 元</span>}
    </div>
  );
}

type BuyProps = { snapshot: Snapshot; quote: Quote; draft: Draft; setDraft: (d: Draft) => void; busy: boolean; onBuy: (qty: number, plan: { targetPct: number | null; reason: string }) => void };

function BuyForm({ snapshot, quote, draft, setDraft, busy, onBuy }: BuyProps) {
  const { cashMills, totalMills } = snapshot.account;
  const price = quote.bars.at(-1)!.closeMills;
  const max = Math.floor(cashMills / price);
  const qty = /^\d+$/.test(draft.qty) ? Number(draft.qty) : 0;
  // 界面按“成”填写，换算成百分数保存
  const target = draft.target === "" ? null : Math.round(Number(draft.target) * 100) / 10;
  const targetOk = target === null || (target > 0 && target <= 100);
  const plan = target !== null && targetOk ? target : null;
  const suggested = plan === null ? null : plannedQty(totalMills, plan, price, max);
  const error = draft.qty === "" ? null : qty < 1 ? "请输入 1 股以上的整数" : qty > max ? `现金最多够买 ${max} 股` : null;
  const ready = qty >= 1 && !error && targetOk && !busy && snapshot.status === "ACTIVE";
  const weight = (price * qty) / totalMills;
  const gap = plan !== null && qty > 0 && !error ? planGap(weight, plan) : null;
  const setQty = (n: number) => setDraft({ ...draft, qty: String(Math.max(1, Math.min(max, n))) });
  const round = "grid size-11 shrink-0 place-items-center rounded-full bg-field transition-colors hover:bg-line active:scale-95";

  return (
    <form className="flex flex-1 flex-col" onSubmit={(e) => {
      e.preventDefault();
      if (ready) onBuy(qty, { targetPct: plan, reason: draft.reason.trim() });
    }}>
      <div className="grid grid-cols-[112px_1fr] gap-2">
        <label className="rounded-2xl bg-what-soft/70 px-3.5 py-2 focus-within:outline-3 focus-within:outline-what">
          <span className="block text-xs font-bold text-what">计划买几成</span>
          <span className="flex items-baseline">
            <input inputMode="decimal" autoComplete="off" placeholder="选填" value={draft.target} aria-invalid={!targetOk} aria-label="计划仓位，几成"
              onChange={(e) => /^\d{0,2}(\.\d?)?$/.test(e.target.value) && setDraft({ ...draft, target: e.target.value })} className="h-7 w-full min-w-0 bg-transparent text-base font-bold outline-none placeholder:font-normal" />成
          </span>
        </label>
        <label className="rounded-2xl bg-what-soft/70 px-3.5 py-2 focus-within:outline-3 focus-within:outline-what">
          <span className="block text-xs font-bold text-what">为什么想买</span>
          <input maxLength={60} autoComplete="off" placeholder="选填" value={draft.reason} aria-label="买入理由" onChange={(e) => setDraft({ ...draft, reason: e.target.value })} className="h-7 w-full bg-transparent text-base outline-none lg:text-[15px]" />
        </label>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <button type="button" aria-label="减少 1 股" className={round} onClick={() => setQty(qty - 1)}><Minus className="size-5" /></button>
        <label className="flex min-w-0 flex-1 items-baseline justify-center gap-1.5">
          <input id="qty" inputMode="numeric" autoComplete="off" value={draft.qty} aria-invalid={!!error} aria-label="买入股数" aria-describedby="qty-help"
            onChange={(e) => setDraft({ ...draft, qty: e.target.value.replace(/\D/g, "").slice(0, 6) })}
            style={{ width: `${Math.max(1, draft.qty.length) * 0.62 + 0.15}em` }}
            className={cn("figure bg-transparent text-right text-[52px] outline-none", error && "text-ink-2")} />
          <span className="font-bold">股</span>
        </label>
        <button type="button" aria-label="增加 1 股" className={round} onClick={() => setQty(qty + 1)}><Plus className="size-5" /></button>
      </div>
      <p id="qty-help" className={cn("mt-1 text-center text-sm", error ? "font-bold text-ink" : "text-ink-2")}>{error ?? `现价 ${yuan(price)}，最多可买 ${max} 股`}</p>

      <PositionGauge size="lg" className="mt-2.5" value={max ? Math.min(1, qty / max) : 0} plan={plan === null ? null : plan / 100} slider={{ value: Math.min(qty, max), max, onChange: setQty, label: "买入股数", unit: "股" }} />
      <div className="mt-2 min-h-10">
        {!targetOk ? <p className="text-sm font-bold">计划仓位请填 0 到 10 成之间</p>
          : suggested === 0 ? <p className="text-sm font-medium text-ink-2">按这个比例还不够买 1 股</p>
          : gap && gap.kind !== "same" ? (
            <div className={cn("flex items-center justify-between gap-2 rounded-2xl py-1 pl-3.5 pr-1 text-sm font-bold", gap.kind === "over" ? "bg-ink text-paper" : "bg-what-soft")}>
              {gap.text}
              <button type="button" onClick={() => setQty(suggested!)} className={cn("h-8 rounded-full px-3", gap.kind === "over" ? "bg-paper text-ink" : "bg-ink text-paper")}>改为 {suggested} 股</button>
            </div>
          ) : gap ? <p className="py-1 text-sm font-bold text-what">{gap.text}</p> : null}
      </div>

      <dl className="mt-auto grid grid-cols-3 gap-2 border-t-2 max-lg:mt-3 border-dashed pt-3.5">
        <Fact label="预估金额">{yuan(price * qty)}</Fact>
        <Fact label="买后仓位">{percent(weight, false, 1)}</Fact>
        <Fact label="剩余现金">{error ? "—" : yuan(cashMills - price * qty)}</Fact>
      </dl>
      <Button type="submit" variant="sun" size="lg" className="mt-4 w-full" disabled={!ready}>
        {busy && <LoaderCircle className="animate-spin" />}{busy ? "正在成交" : qty ? `买入 ${qty} 股` : "买入"}
      </Button>
      <p className="mt-2 text-center text-xs text-ink-2">按下一根K线开盘价成交</p>
    </form>
  );
}

function Holding({ snapshot, quote, position, buy, plan, busy, onSell }: { snapshot: Snapshot; quote: Quote; position: Position; buy: Fill; plan: Plan | null; busy: boolean; onSell: () => void }) {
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
          <p className="font-bold">手里有 {position.quantity} 股</p>
          <p className={cn("figure mt-2.5 text-[50px]", tone(pnl))}>{yuan(pnl, true)}</p>
          <p className={cn("mt-1 font-bold", tone(pnl))}>{percent(pnl / position.costMills, true)}<span className="ml-2 font-normal text-ink-2">浮动盈亏</span></p>
        </div>
        <Stamp fill={buy} />
      </div>
      <div className="mt-6 flex items-baseline justify-between"><span className="font-bold">仓位</span><span className="figure text-2xl">{percent(weight, false, 1)}</span></div>
      <PositionGauge size="lg" className="mt-1" value={weight} plan={target === null ? null : target / 100} />
      {gap && <p className="mt-1.5 flex items-center gap-2 text-sm font-bold">{gap.kind === "over" && <OverSwatch />}{gap.kind === "under" && <i className="size-3.5 rounded bg-what/35" />}计划 {cheng(target!)} 成，{gap.kind === "same" ? "实际基本一致" : `实际${gap.text.slice(3)}`}</p>}
      {plan?.reason && <p className="mt-3 line-clamp-2 text-sm text-ink-2">买入时你写道：<span className="font-medium text-ink">{plan.reason}</span></p>}
      <dl className="mt-auto grid grid-cols-2 gap-x-3 gap-y-3 border-t-2 border-dashed pt-3.5">
        <Fact label="成本价">{yuan(position.costMills / position.quantity)}</Fact>
        <Fact label="现价">{yuan(quote.bars.at(-1)!.closeMills)}</Fact>
        <Fact label="持仓市值">{yuan(position.marketValueMills)}</Fact>
        <Fact label="剩余现金">{yuan(snapshot.account.cashMills)}</Fact>
      </dl>
      <Button variant="ink" size="lg" className="mt-4 w-full" disabled={!armed || busy || ended} onClick={onSell}>
        {busy && <LoaderCircle className="animate-spin" />}{busy ? "正在成交" : `全部卖出 ${position.quantity} 股`}
      </Button>
      <p className="mt-2 text-center text-xs text-ink-2">{ended ? "行情已播完，不能再卖出" : "按下一根K线开盘价成交"}</p>
    </div>
  );
}

function Result({ round, sessionId, ended, onAgain }: { round: Round; sessionId: string; ended: boolean; onAgain: () => void }) {
  const pnl = round.sell.realizedMills ?? 0;
  const a = parts(round.buy.barEndAt), b = parts(round.sell.barEndAt);
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">这次买卖完成了</p>
          <p className={cn("figure mt-2.5 text-[50px]", tone(pnl))}>{yuan(pnl, true)}</p>
          <p className={cn("mt-1 font-bold", tone(pnl))}>{percent(pnl / round.buy.amountMills, true)}<span className="ml-2 font-normal text-ink-2">单笔收益</span></p>
        </div>
        <Stamp fill={round.sell} />
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-3">
        <Fact label={`${a.short} ${a.time} 买入`}>{yuan(round.buy.priceMills)}</Fact>
        <Fact label={`${b.short} ${b.time} 卖出`}>{yuan(round.sell.priceMills)}</Fact>
      </dl>
      <div className="mt-auto rounded-[22px] bg-what-soft p-5">
        <p className="display text-[26px] leading-tight">如果当时<br />少买一些呢？</p>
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
                <button type="button" title="在图中定位" onClick={() => onLocate(f)} className="group flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-2 text-left">
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-full font-black", buy ? "bg-ink text-paper" : "border-2 border-ink")}>{buy ? "买" : "卖"}</span>
                  <span className="min-w-0 leading-snug"><span className="figure block text-[15px]">{yuan(f.priceMills)} × {f.quantity}</span><span className="text-xs text-ink-2">{p.short} {p.time}</span></span>
                  <span className={cn("figure ml-auto text-[15px]", tone(f.realizedMills ?? 0))}>{f.realizedMills != null && yuan(f.realizedMills, true)}</span>
                  <Crosshair className="size-4 shrink-0 text-ink-2 group-hover:text-what" />
                </button>
                {!buy && <Link to={`/reviews/${snapshot!.id}/${f.id}`} viewTransition className="grid h-11 place-items-center rounded-full px-3 text-sm font-bold text-what hover:bg-what-soft">复盘</Link>}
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
  const { snapshot, ordering, order, notice, unresolved, fills, plans } = replay;
  const s = snapshot!;
  const busy = ordering || !!unresolved;
  const buy = position ? fills.find((f) => f.side === "BUY") : null;
  return (
    <>
      <NoticeLine notice={notice} />
      {position && buy ? (
        <Holding snapshot={s} quote={quote} position={position} buy={buy} plan={plans[buy.id] ?? null} busy={busy} onSell={async () => {
          if (await order(quote.symbol, "SELL", position.quantity)) onDone("SELL");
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
