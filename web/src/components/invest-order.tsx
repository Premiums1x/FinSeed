import { ArrowLeft, ArrowRight, LoaderCircle, Minus, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { invest, useInvest } from "@/hooks/use-invest";
import type { InvestAccount, InvestFill, InvestQuote, Market } from "@/lib/invest-types";
import { cheng, cn, percent, tone, yuan } from "@/lib/utils";
import { blockedBy, clock, EnterButton, Pnl, price } from "./invest-parts";
import { PositionGauge } from "./position-gauge";
import { Button } from "./ui/button";

export type Side = "BUY" | "SELL";
type Props = { market: Market; quote: InvestQuote; account: InvestAccount | null; initialSide?: Side };

const Row = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-sm text-ink-2">{k}</dt><dd className="figure text-base">{children}</dd></div>
);
const BLUE = "var(--what)", LEAVING = "color-mix(in srgb, var(--what) 34%, transparent)", OTHERS = "color-mix(in srgb, var(--ink) 20%, transparent)";

export function OrderPanel({ market, quote: q, account, initialSide = "BUY" }: Props) {
  const { busy, pending } = useInvest();
  const [side, setSide] = useState<Side>(initialSide);
  const lot = q.kind === "ETF" ? 100 : 1;
  const [text, setText] = useState(q.kind === "ETF" ? "100" : "10");
  /** 核对时看到的价格。之后价格变了，必须重新核对 */
  const [checked, setChecked] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<InvestFill | null>(null);

  if (!account) {
    return (
      <div className="flex flex-1 flex-col">
        <h2 className="text-xl font-extrabold">现在只能看行情</h2>
        <p className="mt-2 text-ink-2">进入模拟后有 10 万模拟金，可以买卖。</p>
        <EnterButton className="mt-6 w-full lg:mt-auto" />
      </div>
    );
  }

  const holding = account.positions.find((p) => p.symbol === q.symbol);
  const held = holding?.quantity ?? 0;
  const last = q.lastMills;
  const blocked = blockedBy(market, q);
  const maxBuy = last > 0 ? Math.floor(account.cashMills / last) : 0;
  const full = last > 0 ? Math.max(1, Math.floor(account.totalMills / last)) : 1;
  const max = side === "BUY" ? maxBuy : held;
  const qty = /^\d+$/.test(text) ? Number(text) : 0;
  const amount = qty * last;
  const target = side === "BUY" ? held + qty : held - qty;
  const problem = side === "SELL" && !held ? `还没有持有${q.name}，不能卖出`
    : text !== "" && qty < 1 ? `请输入 1 ${q.unit}以上的整数`
    : side === "BUY" && !maxBuy ? `现金不够买 1 ${q.unit}`
    : qty > max ? (side === "BUY" ? `现金最多买 ${max} ${q.unit}` : `最多可卖 ${max} ${q.unit}`) : null;
  const ready = qty > 0 && !problem && !blocked && !busy && !pending;
  // 与服务端相同的分摊规则，仅用于预估
  const basis = holding ? (qty >= held ? holding.costMills : Math.round((holding.costMills * qty) / held)) : 0;
  const verb = side === "BUY" ? "买入" : qty === held && held > 0 ? "清仓" : "卖出";
  const put = (n: number, s = side) => {
    setSide(s);
    setText(n > 0 ? String(Math.min(n, s === "BUY" ? maxBuy : held)) : "");
  };

  if (receipt) {
    const buy = receipt.side === "BUY";
    return (
      <div className="animate-rise flex flex-1 flex-col" role="status">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold">{buy ? "买到了" : held ? "卖出了" : "已清仓"}</h2>
            <p className="figure mt-3 text-[34px]">{receipt.quantity} {q.unit}</p>
            <p className="mt-1 text-ink-2">成交价 <b className="figure text-ink">{price(receipt.priceMills, q.digits)}</b></p>
          </div>
          <div className="stamp grid size-[74px] shrink-0 place-content-center rounded-full border-[3px] border-what text-center text-what outline outline-1 -outline-offset-[7px] outline-what" aria-hidden>
            <span className="text-[15px] font-black leading-none">{buy ? "买入" : "卖出"}</span><span className="mt-1 text-[11px] font-bold leading-none">{clock(receipt.quoteTime)}</span>
          </div>
        </div>
        <dl className="mt-5 divide-y border-y-2 border-dashed py-1">
          <Row k={buy ? "花费" : "收回"}>{yuan(receipt.amountMills)}</Row>
          {receipt.realizedMills !== null && <Row k="这笔盈亏"><Pnl value={receipt.realizedMills} /></Row>}
          <Row k="现金"><span className="text-ink-2">{yuan(receipt.cashBeforeMills)}</span> <ArrowRight className="mx-0.5 inline size-3.5" aria-label="变为" /> {yuan(receipt.cashAfterMills)}</Row>
          <Row k="现在持有">{held} {q.unit}</Row>
        </dl>
        <div className="mt-6 grid gap-2 lg:mt-auto">
          <Button variant="ink" size="lg" onClick={() => { setReceipt(null); setSide("BUY"); setText(String(q.kind === "ETF" ? 100 : 10)); }}>继续交易</Button>
          <Button asChild variant="ghost"><Link to="/invest/portfolio" viewTransition>查看我的资产</Link></Button>
        </div>
      </div>
    );
  }

  if (checked !== null) {
    const moved = checked !== last;
    const submit = async () => {
      const r = await invest.order({ symbol: q.symbol, side, quantity: qty, quoteId: q.id });
      if (r === "done") finish();
    };
    return (
      <div className="animate-rise flex flex-1 flex-col">
        <button type="button" disabled={!!busy || !!pending} onClick={() => setChecked(null)} className="-ml-2 flex h-9 w-fit items-center gap-1.5 rounded-full px-2 text-sm font-bold hover:bg-field disabled:opacity-40"><ArrowLeft className="size-4" />返回修改</button>
        <h2 className="mt-3 text-xl font-extrabold">{verb}{q.name}</h2>
        <p className="figure mt-3 text-[46px]">{qty}<span className="ml-1.5 text-lg">{q.unit}</span></p>
        {moved && !pending && (
          <p className="animate-rise mt-3 rounded-2xl bg-what-soft px-4 py-2.5 text-sm font-bold" role="alert">
            报价变了：{price(checked, q.digits)} → {price(last, q.digits)}
          </p>
        )}
        <dl className="mt-3 divide-y border-y-2 border-dashed py-1">
          <Row k={`报价 ${clock(q.sourceTime)}`}>{price(last, q.digits)}</Row>
          <Row k={side === "BUY" ? "需要" : "收回"}>{yuan(amount)}</Row>
          {side === "SELL" && <Row k="这笔盈亏"><Pnl value={amount - basis} /></Row>}
          <Row k="成交后现金">{yuan(account.cashMills + (side === "BUY" ? -amount : amount))}</Row>
          <Row k="成交后持有">{target} {q.unit}</Row>
        </dl>
        {(blocked || problem) && <p className="mt-3 text-sm font-bold" role="alert">{blocked ?? problem}</p>}
        <div className="mt-6 lg:mt-auto">
          {moved && !pending
            ? <Button variant="ink" size="lg" className="w-full" disabled={!!blocked || !!problem} onClick={() => setChecked(last)}>按新报价核对</Button>
            : pending
              ? <Button variant="ink" size="lg" className="w-full" disabled={!!busy} onClick={async () => { if ((await invest.resolve()) === "done") finish(); }}>{busy && <LoaderCircle className="animate-spin" />}重新确认是否成交</Button>
              : <Button variant={side === "BUY" ? "sun" : "ink"} size="lg" className="w-full" disabled={!ready} onClick={submit}>{busy === "order" && <LoaderCircle className="animate-spin" />}{busy === "order" ? "正在成交" : `确认${verb}`}</Button>}
          <p className="mt-2 text-center text-xs text-ink-2">不计手续费</p>
        </div>
      </div>
    );
  }

  const w = (n: number) => Math.min(1, Math.max(0, n / full));
  const others = (account.marketValueMills - (holding?.marketValueMills ?? 0)) / account.totalMills;
  const goal = Math.min(Math.max(target, 0), held + maxBuy);
  const segments = [
    ...(side === "BUY"
      ? [{ from: 0, to: w(held), background: "var(--ink)" }, { from: w(held), to: w(goal), background: BLUE }]
      : [{ from: 0, to: w(goal), background: "var(--ink)" }, { from: w(goal), to: w(held), background: LEAVING }]),
    ...(others > 0 ? [{ from: 1 - others, to: 1, background: OTHERS }] : []),
  ];
  const quick: [string, number][] = side === "BUY"
    ? [1, 3, 5].map((n): [string, number] => [`${n} 成`, Math.min(maxBuy, Math.floor((account.totalMills * n) / 10 / (last || 1)))]).concat([["全部现金", maxBuy]])
    : [["四分之一", Math.floor(held / 4)], ["一半", Math.floor(held / 2)], ["全部", held]];
  const step = "grid size-11 shrink-0 place-items-center rounded-full bg-field transition-colors hover:bg-line active:scale-95 disabled:opacity-40";
  const before = (held * last) / account.totalMills, after = (goal * last) / account.totalMills;

  return (
    <form className="flex flex-1 flex-col" onSubmit={(e) => {
      e.preventDefault();
      if (ready) setChecked(last);
    }}>
      <div className="flex rounded-full bg-field p-1" role="group" aria-label="买卖方向">
        {(["BUY", "SELL"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => { setSide(s); if (s === "SELL" && qty > held && held) setText(String(held)); }}
            className={cn("h-10 flex-1 rounded-full font-bold text-ink-2 transition-colors", side === s && "bg-ink text-paper")}>{s === "BUY" ? (held ? "加仓" : "买入") : "卖出"}</button>
        ))}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <button type="button" className={step} disabled={qty <= 1} aria-label={`减少 ${lot} ${q.unit}`} onClick={() => put(Math.max(1, qty - lot))}><Minus className="size-5" /></button>
        <label className="flex min-w-0 flex-1 items-baseline justify-center gap-1.5">
          <input inputMode="numeric" autoComplete="off" value={text} placeholder="0" aria-label={`${side === "BUY" ? "买入" : "卖出"}数量`} aria-invalid={!!problem} aria-describedby="invest-help"
            onChange={(e) => setText(e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 7))}
            style={{ width: `${Math.max(1, text.length) * 0.62 + 0.15}em` }} className={cn("figure bg-transparent text-right outline-none", text.length > 5 ? "text-[38px]" : "text-[50px]", problem && "text-ink-2")} />
          <span className="font-bold">{q.unit}</span>
        </label>
        <button type="button" className={step} disabled={qty >= max} aria-label={`增加 ${lot} ${q.unit}`} onClick={() => put(qty + lot)}><Plus className="size-5" /></button>
      </div>
      <p id="invest-help" className={cn("mt-1 text-center text-sm", problem ? "font-bold" : "text-ink-2")}>{problem ?? (side === "BUY" ? `最多可买 ${maxBuy} ${q.unit}` : `持有 ${held} ${q.unit}`)}</p>

      <div className="mt-3 flex items-baseline justify-between text-sm">
        <span className="font-bold">仓位</span>
        <span className="figure text-lg">{cheng(before * 100)} 成 <ArrowRight className="mx-0.5 inline size-4" aria-label="变为" /> <span className="text-what">{cheng(after * 100)} 成</span></span>
      </div>
      {/* 手柄停在成交后的仓位：往右是买，往左是卖 */}
      <PositionGauge value={0} segments={segments} slider={{
        value: goal, min: 0, max: full, label: `${q.name}仓位`, unit: q.unit,
        onChange: (n) => (n >= held && (n > held || !held) ? put(Math.min(n, held + maxBuy) - held, "BUY") : put(held - n, held ? "SELL" : "BUY")),
      }} />
      {others >= 0.005 && <p className="-mt-0.5 flex items-center gap-1.5 text-xs text-ink-2"><i className="size-3 rounded" style={{ background: OTHERS }} />右侧是另一只持仓</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {quick.map(([label, n]) => <button key={label} type="button" disabled={n < 1} onClick={() => put(n)} className={cn("h-9 flex-1 whitespace-nowrap rounded-full px-2 text-sm font-bold transition-colors disabled:opacity-35", n > 0 && n === qty ? "bg-ink text-paper" : "bg-field hover:bg-line")}>{label}</button>)}
      </div>

      <dl className="mt-auto grid grid-cols-2 gap-3 pt-4">
        <div><dt className="text-xs text-ink-2">{side === "BUY" ? "需要" : "收回"}</dt><dd className="figure mt-0.5 text-lg">{problem ? "—" : yuan(amount)}</dd></div>
        <div><dt className="text-xs text-ink-2">{side === "BUY" ? "可用现金" : "这笔盈亏"}</dt><dd className="figure mt-0.5 text-lg">{side === "BUY" ? yuan(account.cashMills) : problem || !qty ? "—" : <Pnl value={amount - basis} />}</dd></div>
      </dl>
      <Button type="submit" size="lg" variant={side === "BUY" ? "sun" : "ink"} className="mt-3 w-full" disabled={!ready}>{verb}{qty > 0 && !problem ? ` ${qty} ${q.unit}` : ""}</Button>
      {blocked && <p className="mt-2 text-center text-sm font-bold">{blocked}</p>}
    </form>
  );

  function finish() {
    setChecked(null);
    // 回执只取服务端返回的最新一笔成交
    setReceipt(invest.latestFill());
  }
}

export function HoldingLine({ quote: q, account }: { quote: InvestQuote; account: InvestAccount | null }) {
  const p = account?.positions.find((x) => x.symbol === q.symbol);
  if (!p) return null;
  return (
    <dl className="grid grid-cols-3 gap-3">
      <div><dt className="text-xs text-ink-2">持有</dt><dd className="figure mt-1 text-lg">{p.quantity} {q.unit}</dd></div>
      <div><dt className="text-xs text-ink-2">成本价</dt><dd className="figure mt-1 text-lg">{price(p.costMills / p.quantity, q.digits)}</dd></div>
      <div className="text-right"><dt className="text-xs text-ink-2">浮动盈亏</dt><dd className={cn("figure mt-1 text-lg", tone(p.unrealizedMills))}>{yuan(p.unrealizedMills, true)}<span className="ml-1.5 text-xs">{percent(p.unrealizedMills / p.costMills, true)}</span></dd></div>
    </dl>
  );
}
