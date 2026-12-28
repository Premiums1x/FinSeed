import { LoaderCircle, RotateCw, Star } from "lucide-react";
import { useState } from "react";
import { invest, useInvest } from "@/hooks/use-invest";
import { FEEDS, type Feed } from "@/lib/invest-client";
import type { InvestAccount, InvestQuote, InvestState, Market } from "@/lib/invest-types";
import { cheng, cn, percent, tone, yuan } from "@/lib/utils";
import { StatePage } from "./brand";
import { PositionGauge } from "./position-gauge";
import { Button } from "./ui/button";
import { Confirm } from "./ui/overlay";

/** 按标的精度显示价格：股票两位，ETF 三位 */
export const price = (mills: number, digits: number) => (mills / 1000).toLocaleString("zh-CN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const clock = (iso: string) => iso.slice(11, 19);
export const day = (iso: string) => `${Number(iso.slice(0, 4))}年${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日`;
/** 同一天只写时刻，跨天的记录带上日期 */
export const when = (iso: string, today: string | null) => (today && iso.slice(0, 10) !== today.slice(0, 10) ? `${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日 ` : "") + clock(iso);
export const changeOf = (q: InvestQuote) => q.lastMills - q.previousCloseMills;
export const signedPrice = (mills: number, digits: number) => (mills > 0 ? "+" : mills < 0 ? "−" : "") + price(Math.abs(mills), digits);

/** 不能交易的原因。返回 null 表示可以下单。 */
export function blockedBy(market: Market, quote: InvestQuote | undefined, lost = false): string | null {
  if (lost) return "网络没有连上，暂时不能交易";
  if (market.status === "ENDED") return "样本已读完，只能查看";
  if (market.status === "CLOSED") return "休市中，暂时不能交易";
  if (market.status !== "OPEN") return "行情只读，暂时不能交易";
  if (!quote || quote.status === "MISSING") return "没有有效报价，暂时不能交易";
  if (quote.status === "STALE") return "报价已过期，暂时不能交易";
  return null;
}

/** 标的在仓位尺上的固定颜色，全部用墨色系，表示已经持有 */
export const holdingInk = (symbol: string) => (symbol === "600519" ? "var(--ink)" : "color-mix(in srgb, var(--ink) 46%, transparent)");

/** 10 格资产：一格是总资产的一成，空格是现金 */
export function AssetGauge({ account, quotes, className }: { account: InvestAccount; quotes: InvestQuote[]; className?: string }) {
  let from = 0;
  const segments = account.positions.map((p) => {
    const seg = { from, to: from + p.marketValueMills / account.totalMills, background: holdingInk(p.symbol) };
    from = seg.to;
    return seg;
  });
  const items = [
    ...account.positions.map((p) => ({ key: p.symbol, name: quotes.find((q) => q.symbol === p.symbol)?.name ?? p.symbol, value: p.marketValueMills, color: holdingInk(p.symbol) })),
    { key: "cash", name: "现金", value: account.cashMills, color: null },
  ];
  return (
    <div className={className}>
      <PositionGauge value={0} size="lg" segments={segments} />
      <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {items.map((x) => (
          <li key={x.key} className="flex items-center gap-2">
            <i className={cn("size-3.5 rounded", !x.color && "bg-[var(--cell,var(--line))]")} style={x.color ? { background: x.color } : undefined} />
            {x.name}<b className="figure">{x.value > 0 && x.value / account.totalMills < 0.005 ? "不到 0.1" : cheng((x.value / account.totalMills) * 100)} 成</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WatchButton({ symbol, name, className }: { symbol: string; name: string; className?: string }) {
  const on = useInvest().watch.includes(symbol);
  return (
    <button type="button" aria-pressed={on} aria-label={on ? `取消自选${name}` : `自选${name}`} onClick={() => invest.toggleWatch(symbol)}
      className={cn("inline-flex h-11 items-center gap-1.5 rounded-full bg-ink/10 px-4 text-sm font-bold transition-[background-color,transform] hover:bg-ink/18 active:scale-95", className)}>
      <Star key={String(on)} className={cn("size-[18px]", on && "animate-rise fill-current")} />{on ? "已自选" : "自选"}
    </button>
  );
}

/** 相邻两次采样超过这个间隔（采集中断或午休），走势断开，不用直线连过去 */
export const isGap = (from: string, to: string) => Date.parse(to) - Date.parse(from) > 30_000;

/** 已读取报价的走势。横轴是整段采样时间，右侧留空的是还没读取的部分。 */
export function SampleTrace({ quote, range, className }: { quote: InvestQuote; range: Market["range"]; className?: string }) {
  const s = quote.samples;
  if (!range || !s.length) return null;
  const a = Date.parse(range.from), span = Date.parse(range.to) - a || 1;
  const hi = Math.max(...s.map((p) => p.lastMills)), lo = Math.min(...s.map((p) => p.lastMills));
  const x = (at: string) => 2 + ((Date.parse(at) - a) / span) * 96;
  const y = (v: number) => (hi === lo ? 50 : 14 + ((hi - v) / (hi - lo)) * 72);
  const line = s.map((p, i) => `${i && !isGap(s[i - 1].at, p.at) ? "L" : "M"}${x(p.at)} ${y(p.lastMills)}`).join("");
  const last = s.at(-1)!;
  return (
    <div className={cn("relative", className)} role="img" aria-label={`${clock(s[0].at)} 至 ${clock(last.at)} 共 ${s.length} 次采样`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <path d={`M${x(last.at)} ${y(last.lastMills)}H100`} stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 6" vectorEffect="non-scaling-stroke" opacity=".4" />
      </svg>
      <i className="absolute size-3 -translate-1/2 rounded-full bg-current ring-4 ring-paper transition-[left,top] duration-300" style={{ left: `${x(last.at)}%`, top: `${y(last.lastMills)}%` }} />
      {(s.length <= 2 || hi === lo) && (
        <span className="pointer-events-none absolute bottom-0 right-0 text-[11px] font-medium text-ink-2">
          {hi === lo ? `仅 ${s.length} 次采样 · 暂未波动` : `采样 ${s.length} 次`}
        </span>
      )}
    </div>
  );
}

/** 当日最低到最高，标出昨收、今开和现价 */
export function DayRange({ quote: q, className }: { quote: InvestQuote; className?: string }) {
  const lo = Math.min(q.lowMills, q.previousCloseMills), hi = Math.max(q.highMills, q.previousCloseMills);
  const at = (v: number) => `${((v - lo) / (hi - lo || 1)) * 100}%`;
  return (
    <div className={className}>
      <div className="relative mx-1.5 h-7" aria-hidden>
        <i className="absolute inset-x-0 top-3 h-1.5 rounded-full bg-ink/16" />
        <i className="absolute top-1.5 h-[18px] w-0.5 -translate-x-1/2 rounded bg-ink-2" style={{ left: at(q.previousCloseMills) }} />
        <i className="absolute top-[7px] size-4 -translate-x-1/2 rounded-full bg-ink ring-4 ring-paper transition-[left] duration-300" style={{ left: at(q.lastMills) }} />
      </div>
      <div className="flex justify-between text-xs text-ink-2">
        <span>最低 <b className="figure text-[13px] font-bold text-ink">{price(q.lowMills, q.digits)}</b></span>
        <span>最高 <b className="figure text-[13px] font-bold text-ink">{price(q.highMills, q.digits)}</b></span>
      </div>
      <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-ink-2">
        <div><dt className="inline">昨收 </dt><dd className="figure inline text-[13px] text-ink">{price(q.previousCloseMills, q.digits)}</dd></div>
        <div><dt className="inline">今开 </dt><dd className="figure inline text-[13px] text-ink">{price(q.openMills, q.digits)}</dd></div>
      </dl>
    </div>
  );
}

/** 价格变化时闪一下，提示报价已更新 */
export function Price({ quote: q, className }: { quote: InvestQuote; className?: string }) {
  if (q.status === "MISSING") return <span className={cn("figure text-ink-2", className)}>暂无报价</span>;
  return <span key={q.lastMills} className={cn("figure animate-[fade-in_260ms]", tone(changeOf(q)), className)}>{price(q.lastMills, q.digits)}</span>;
}
export function Change({ quote: q, className }: { quote: InvestQuote; className?: string }) {
  if (q.status === "MISSING") return null;
  const c = changeOf(q);
  return <span className={cn("figure", tone(c), className)}>{signedPrice(c, q.digits)}　{percent(c / q.previousCloseMills, true)}</span>;
}

const FEED_NAME: Record<Feed, string> = { LIVE: "盘中行情", SAMPLE: "历史样本" };
/** 盘中与历史样本之间切换。只有一种行情时不显示。 */
function FeedSwitch() {
  const { feed, busy, pending } = useInvest();
  if (FEEDS.length < 2) return null;
  return (
    <div className="flex rounded-full bg-field p-1 max-sm:w-full" role="group" aria-label="行情来源">
      {FEEDS.map((f) => (
        <button key={f} type="button" aria-pressed={feed === f} disabled={!!busy || !!pending} onClick={() => invest.use(f)}
          className={cn("h-9 rounded-full px-4 font-bold text-ink-2 transition-colors max-sm:flex-1", feed === f && "bg-ink text-paper")}>{FEED_NAME[f]}</button>
      ))}
    </div>
  );
}

/** 常驻状态条：现在是哪种环境、行情到哪一刻、下一步能做什么 */
export function MarketBar({ state, feeds = false }: { state: InvestState; feeds?: boolean }) {
  const { busy, error, pending, lost } = useInvest();
  const [asking, setAsking] = useState(false);
  const { market: m, account } = state;
  const left = m.progress ? m.progress.total - m.progress.read : 0;
  const sample = m.mode === "SAMPLE";
  const live = m.status === "CLOSED" ? "休市中，只能查看" : m.quotes.every((q) => q.status !== "VALID") ? "报价没有更新，暂时不能交易" : "自动更新";
  return (
    <div className="mx-auto w-full max-w-[1440px] px-3 lg:px-10">
      <div className="flex min-h-13 flex-wrap items-center gap-x-4 gap-y-1 rounded-[20px] bg-paper py-1.5 pl-4 pr-1.5 text-sm">
        {feeds && <FeedSwitch />}
        <b>{sample ? (account ? "历史样本模拟 · 虚拟资金" : "历史样本 · 只读") : account ? "盘中模拟 · 虚拟资金" : "盘中行情 · 只读"}</b>
        {m.receivedAt && <span className="text-ink-2">{day(m.receivedAt)} <span className="figure text-ink">{clock(m.receivedAt)}</span></span>}
        {(account || !sample) && (
          <div className="ml-auto flex min-h-9 items-center gap-1 max-sm:w-full max-sm:justify-between">
            {!sample ? <span className={cn("sm:px-2", live === "自动更新" ? "text-ink-2" : "font-bold")}>{live}</span> : m.status === "ENDED" ? <span className="font-bold sm:px-2">样本已读完，只能查看</span> : (
              <>
                <span className="text-ink-2 sm:px-2">{left === 1 ? "再更新一次就结束" : `还有 ${left} 次报价`}</span>
                <Button size="sm" disabled={!!busy || !!pending} onClick={invest.next}>{busy === "next" ? <LoaderCircle className="animate-spin" /> : <RotateCw />}更新报价</Button>
              </>
            )}
            {account && (
              <>
                <i className="mx-1 h-4 w-px bg-line max-sm:hidden" aria-hidden />
                <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-soft" disabled={!!busy || !!pending} onClick={() => setAsking(true)}>重置</Button>
              </>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite">
        {lost && !error && (
          <div className="animate-rise mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[20px] border border-warn/25 bg-warn-soft py-2 pl-4 pr-2 text-sm font-bold text-warn">
            <span className="py-1.5">网络没有连上，显示的是上次读到的内容</span>
            <button type="button" onClick={invest.reload} className="h-9 rounded-full bg-ink px-4 text-paper">重新连接</button>
          </div>
        )}
        {error && (
          <div className="animate-rise mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[20px] border border-danger/25 bg-danger-soft py-2 pl-4 pr-2 text-sm font-bold text-danger">
            <span className="py-1.5">{error}{pending && "，请先确认"}</span>
            {pending ? <button type="button" disabled={!!busy} onClick={invest.resolve} className="h-9 rounded-full bg-ink px-4 text-paper disabled:opacity-60">{busy ? "正在确认…" : "重新确认"}</button>
              : <button type="button" onClick={invest.clearError} className="h-9 rounded-full px-3 hover:bg-danger/10">知道了</button>}
          </div>
        )}
      </div>
      <Confirm open={asking} onOpenChange={setAsking} title="重置模拟账户？" action="重置" onConfirm={invest.reset} body="持仓和全部记录会清空，回到 10 万模拟金。不影响其他账户。" />
    </div>
  );
}

/** 加载、断网、样本缺失共用。返回 null 表示可以显示页面内容。 */
export function InvestGate() {
  const { phase, data, feed } = useInvest();
  const other = feed === "LIVE" && FEEDS.includes("SAMPLE") && <Button size="lg" onClick={() => invest.use("SAMPLE")}>用历史样本练习</Button>;
  if (phase === "offline") return <StatePage title="行情没有连上" actions={<Button variant="sun" size="lg" onClick={invest.reload}><RotateCw />重新连接</Button>}>请检查网络后重试。</StatePage>;
  if (!data) return <StatePage title="正在读取行情…" busy />;
  if (feed === "LIVE") return <StatePage title="暂时没有盘中行情" actions={<>{other}<Button variant="ghost" size="lg" onClick={invest.reload}><RotateCw />重新读取</Button></>}>行情服务还没有收到报价。</StatePage>;
  return <StatePage title="行情不可用" actions={<Button variant="sun" size="lg" onClick={invest.reload}><RotateCw />重新读取</Button>}>没有读到行情数据。</StatePage>;
}

export const Pnl = ({ value, className }: { value: number; className?: string }) => <span className={cn("figure", tone(value), className)}>{yuan(value, true)}</span>;

export function EnterButton({ className }: { className?: string }) {
  const { busy, pending, feed } = useInvest();
  return <Button variant="sun" size="lg" className={className} disabled={!!busy || !!pending} onClick={invest.open}>{busy === "open" && <LoaderCircle className="animate-spin" />}{feed === "LIVE" ? "开始盘中模拟" : "进入样本模拟"}</Button>;
}
