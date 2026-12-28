import { amount as yuan, nameOf, unit } from "@/lib/replay-format";
import { ArrowRight } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { plansFrom } from "@/lib/replay-client";
import { analyse, type Analysis } from "@/lib/review";
import type { EquityPoint, Round } from "@/lib/types";
import { cheng, cn, parts, percent, planGap, tone } from "@/lib/utils";
import { DayTile } from "./calendar-page";
import { PositionGauge } from "./position-gauge";

/** 本轮已实现加收盘浮动盈亏，以卖出成交收尾 */
function PnlTrace({ data, className }: { data: Analysis; className?: string }) {
  const units = data.path.map((p) => p.pnlMills);
  const hi = Math.max(...units), lo = Math.min(...units), span = hi - lo || 1;
  const y = (u: number) => 8 + ((hi - u) / span) * 84;
  const x = (i: number) => (i / (units.length - 1)) * 300;
  const line = units.map((u, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(u).toFixed(1)}`).join("");
  const color = units.at(-1)! > 0 ? "var(--up)" : units.at(-1)! < 0 ? "var(--down)" : "var(--ink)";
  return (
    <svg viewBox="0 0 300 100" preserveAspectRatio="none" className={cn("w-full overflow-visible", className)} role="img" aria-label="本轮已实现与浮动盈亏之和">
      <path d={`${line}L300 ${y(0)}L0 ${y(0)}Z`} fill={color} opacity=".1" />
      <path d={`M0 ${y(0)}H300`} stroke="var(--ink-2)" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" opacity=".55" />
      <path d={line} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function RoundCard({ round, equity, sessionId, featured }: { round: Round; equity: EquityPoint[]; sessionId: string; featured?: boolean }) {
  const { buy, sell, plan } = round;
  const data = useMemo(() => analyse(round, equity), [round, equity]);
  const pnl = round.realizedMills;
  const a = parts(buy.barEndAt), b = parts(sell.barEndAt);
  const weight = data?.weight(buy.quantity) ?? null;
  const target = plan?.targetPct ?? null;
  const gap = weight !== null && target !== null ? planGap(weight, target) : null;
  return (
    <Link
      to={`/reviews/${sessionId}/${sell.id}`}
      viewTransition
      className={cn("group relative grid overflow-hidden rounded-[28px] bg-paper transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_48px_-22px_rgb(61_80_230/.4)]", featured && "lg:grid-cols-[1.05fr_1fr]")}
    >
      <div className="p-6 lg:p-8">
        <div className="flex items-center gap-3">
          <DayTile at={buy.barEndAt} />
          {a.date !== b.date && <><span className="h-0.5 w-4 rounded bg-line" /><DayTile at={sell.barEndAt} /></>}
          <div className="ml-1 leading-snug">
            <p className="font-extrabold">{nameOf(buy.symbol)} · 累买 {round.bought} {unit(buy.symbol)}</p>
            <p className="text-sm text-ink-2">{a.time} 买入，{b.time} 卖出{data && `，持有 ${data.bars} 根`}</p>
          </div>
        </div>
        <p className={cn("figure mt-6", featured ? "text-[clamp(44px,5.4vw,72px)]" : "text-[42px]", tone(pnl))}>{yuan(pnl, true)}</p>
        <p className={cn("mt-1 font-bold", tone(pnl))}>{percent(pnl / round.spentMills, true)}<span className="ml-2 font-normal text-ink-2">本轮收益</span></p>
        <div className="mt-6">
          {weight !== null && <PositionGauge value={weight} plan={target === null ? null : target / 100} />}
          <p className="mt-2 text-[15px]">
            {weight !== null && <>首次买到 <b>{percent(weight, false, 1)}</b> 仓位。</>}
            {target !== null ? <>计划 {cheng(target)} 成{gap && `，${gap.text}`}。</> : <span className="text-ink-2">未记录计划仓位。</span>}
            {plan?.holdingBars != null && <>计划持有 {plan.holdingBars} 根。</>}
            {plan?.source === "local" && <span className="text-ink-2">（本机记录）</span>}
          </p>
        </div>
      </div>
      <div className={cn("flex flex-col justify-between gap-6 bg-what-soft/55 p-6 lg:p-8", !featured && "pt-5")}>
        {data && <PnlTrace data={data} className={featured ? "h-40 lg:h-52" : "h-20"} />}
        <div className="flex items-end justify-between gap-4">
          <p className="line-clamp-2 min-w-0 text-[15px]">{plan?.reason ? <>“{plan.reason}”</> : <span className="text-ink-2">{plansFrom === "server" ? "没有记录买入理由" : "没有写买入理由"}</span>}</p>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 py-2 font-bold text-paper">复盘<ArrowRight className="size-4 transition-transform group-hover:translate-x-1" /></span>
        </div>
      </div>
    </Link>
  );
}
