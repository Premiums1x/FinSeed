import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { StatusPill } from "@/components/report-status";
import { DayTile } from "@/components/calendar-page";
import { amount as yuan, nameOf, unit } from "@/lib/replay-format";
import { isPollingStatus } from "@/lib/report-format";
import type { ReportSummary } from "@/lib/report-types";
import type { Round } from "@/lib/types";
import { cheng, cn, parts, tone } from "@/lib/utils";

/**
 * 列表卡片只使用报告摘要：不清仓不出现，数值没算好就不显示数字，
 * 也不会为了渲染列表去请求每份报告的详情。
 */
export function ReportRoundCard({ summary, round, sessionId }: { summary: ReportSummary; round: Round | null; sessionId: string }) {
  const symbol = summary.symbol;
  const failed = summary.status === "FAILED";
  const waiting = isPollingStatus(summary.status);
  const pnl = failed ? null : summary.realizedMills;
  const at = round ? parts(round.buy.barEndAt) : parts(summary.cutoffAt);
  const to = round ? parts(round.sell.barEndAt) : null;
  // 计划随成交由服务端保存，列表只读不改写
  const planFacts = round?.plan
    ? [
        round.plan.targetPct === null ? null : "计划仓位 " + cheng(round.plan.targetPct) + " 成",
        round.plan.holdingBars === null ? null : "计划持有 " + round.plan.holdingBars + " 根",
      ]
        .filter(Boolean)
        .join("　")
    : "";
  return (
    <Link
      to={"/reviews/" + sessionId + "/" + summary.closingFillId}
      viewTransition
      className="group relative grid overflow-hidden rounded-[28px] bg-paper transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_48px_-22px_rgb(61_80_230/.4)] lg:grid-cols-[1.05fr_1fr]"
    >
      <div className="p-6 lg:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <DayTile at={round ? round.buy.barEndAt : summary.cutoffAt} />
          {to && at.date !== to.date && (
            <>
              <span className="h-0.5 w-4 rounded bg-line" />
              <DayTile at={round!.sell.barEndAt} />
            </>
          )}
          <div className="ml-1 leading-snug">
            <p className="font-extrabold">
              {nameOf(symbol)}
              {round ? " · 累买 " + round.bought + " " + unit(symbol) : ""}
            </p>
            <p className="text-sm text-ink-2">
              {round ? at.time + " 买入，" + to!.time + " 卖出" : "清仓于 " + parts(summary.cutoffAt).short + " " + parts(summary.cutoffAt).time}
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <StatusPill status={summary.status} />
          {waiting && <span className="text-sm text-ink-2">数值算好后会先显示，不用等 AI 分析</span>}
        </div>
        {pnl !== null ? (
          <>
            <p className={cn("figure mt-5 text-[clamp(40px,5vw,68px)]", tone(pnl))}>{yuan(pnl, true)}</p>
            <p className="mt-1 text-ink-2">本轮收益</p>
          </>
        ) : (
          <p className="mt-5 text-[17px] font-bold">{failed ? "核算没有通过，这份报告不展示数字" : "数值还在核算中"}</p>
        )}
      </div>
      <div className="flex flex-col justify-between gap-6 bg-what-soft/55 p-6 lg:p-8">
        <div className="min-w-0">
          <p className="line-clamp-3 text-[15px]">
            {round?.plan?.reason ? "“" + round.plan.reason + "”" : <span className="text-ink-2">这一轮没有记录买入理由</span>}
          </p>
          {planFacts && <p className="mt-3 text-sm text-ink-2">{planFacts}</p>}
        </div>
        <div className="flex items-end justify-between gap-4">
          <span className="text-sm text-ink-2">打开报告、证据和仓位对照</span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 py-2 font-bold text-paper">
            复盘
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
          </span>
        </div>
      </div>
    </Link>
  );
}

/** 已清仓但服务端没有报告的轮次：如实说明，不拿本机计算冒充服务端报告。 */
export function RoundWithoutReport({ round, sessionId, reason }: { round: Round; sessionId: string; reason: string }) {
  const at = parts(round.buy.barEndAt);
  const to = parts(round.sell.barEndAt);
  return (
    <div className="grid gap-4 rounded-[28px] bg-paper p-6 lg:grid-cols-[1.05fr_1fr] lg:p-8">
      <div>
        <div className="flex items-center gap-3">
          <DayTile at={round.buy.barEndAt} />
          <div className="leading-snug">
            <p className="font-extrabold">
              {nameOf(round.buy.symbol)} · 累买 {round.bought} {unit(round.buy.symbol)}
            </p>
            <p className="text-sm text-ink-2">
              {at.time} 买入，{to.time} 卖出
            </p>
          </div>
        </div>
        <p className="mt-5 text-[17px] font-bold">这一轮还没有报告</p>
        <p className="mt-1 text-ink-2">{reason}</p>
      </div>
      <div className="flex flex-col justify-end gap-3 bg-field/60 rounded-[22px] p-5">
        <p className="text-sm text-ink-2">成交记录仍然保留在交易台里。</p>
        <Link to={"/replay/" + sessionId} viewTransition className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 font-bold text-paper">
          回到这一局
          <ArrowRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}
