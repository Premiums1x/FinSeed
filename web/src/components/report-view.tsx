import { ArrowDown, ArrowLeft, ArrowRight, RotateCw } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Sprout } from "@/components/brand";
import { DayTile } from "@/components/calendar-page";
import { EvidenceDialog } from "@/components/evidence-dialog";
import { OverSwatch, PositionGauge } from "@/components/position-gauge";
import { Findings } from "@/components/report-findings";
import { PathChart } from "@/components/report-path-chart";
import { ReportNotice, SourceBadge, StatusPill } from "@/components/report-status";
import { Trades } from "@/components/report-trades";
import { TrialClosed, TrialLab } from "@/components/report-trial";
import { Button } from "@/components/ui/button";
import { useCompact } from "@/hooks/use-compact";
import type { ReportError } from "@/lib/report-client";
import { amount as yuan, nameOf, priceOf, unit } from "@/lib/replay-format";
import { bpsPercent, bpsText, openingEvidence, pointsText, REPORT_STATUS, type ReportSource } from "@/lib/report-format";
import type { Metrics, ReportDetail } from "@/lib/report-types";
import { cheng, cn, parts, tone } from "@/lib/utils";

function BackLink() {
  const navigate = useNavigate();
  const { key } = useLocation();
  // 直接打开链接时没有来源页，回到列表
  return (
    <button type="button" onClick={() => (key === "default" ? navigate("/reviews") : navigate(-1))} className="inline-flex h-11 items-center gap-2 rounded-full pr-4 font-bold hover:opacity-70">
      <ArrowLeft className="size-5" />返回
    </button>
  );
}

const stamp = (at: string) => {
  const p = parts(at);
  return p.short + " " + p.time;
};

/** 计划与实际的差距，用服务端给的基点直接换算，不在浏览器里重算。 */
function Verdict({ report, metrics, compact }: { report: ReportDetail; metrics: Metrics; compact: boolean }) {
  const plan = report.plan;
  const symbol = report.symbol;
  const target = plan?.targetWeightBps ?? null;
  const weight = metrics.entryWeightBps;
  const deviation = metrics.deviationBps;
  const opening = openingEvidence(report);
  const buyAt = opening?.fill.barEndAt ?? report.cutoffAt;
  const day = parts(buyAt);
  const headline =
    target === null || deviation === null
      ? "买了 " + cheng(bpsPercent(weight)) + " 成仓，没有记录计划仓位。"
      : Math.abs(deviation) < 100
        ? "计划 " + cheng(bpsPercent(target)) + " 成，也确实买了 " + cheng(bpsPercent(weight)) + " 成。"
        : deviation > 0
          ? "计划 " + cheng(bpsPercent(target)) + " 成，首次买了 " + cheng(bpsPercent(weight)) + " 成。"
          : "计划 " + cheng(bpsPercent(target)) + " 成，首次只买了 " + cheng(bpsPercent(weight)) + " 成。";
  const gapText =
    deviation === null ? null : Math.abs(deviation) < 100 ? "和计划基本一致" : (deviation > 0 ? "高出计划 " : "低于计划 ") + pointsText(deviation) + " 个百分点";
  return (
    <div className="mt-5 grid items-end gap-x-14 gap-y-9 lg:grid-cols-[1.5fr_1fr]">
      <div className="animate-rise min-w-0">
        <div className="flex items-center gap-3">
          <DayTile at={buyAt} />
          <p className="font-bold leading-snug">
            {nameOf(symbol)} · 首次买入 {opening ? opening.fill.quantity : "—"} {unit(symbol)}
            <br />
            <span className="font-normal text-ink-2">
              {day.y}年 {day.weekday}，{day.time} 成交
            </span>
          </p>
        </div>
        <h1 className="display mt-5 text-[clamp(34px,4.6vw,72px)]">{headline}</h1>
        <PositionGauge size="lg" className="mt-7 max-w-[720px] [--cell:#fff]" value={weight / 10000} plan={target === null ? null : target / 10000} />
        <p className="mt-2 flex items-center gap-2 max-w-[46em]">
          {deviation !== null && deviation > 0 && <OverSwatch />}
          {gapText}
        </p>
        <p className="mt-1 text-sm text-ink-2">
          首次买入那根收盘时，该标的市值占账户总资产 {bpsText(weight, false, 2)}。
        </p>
      </div>
      <div className="night rounded-[28px] bg-field p-6 lg:p-8">
        <p className="font-bold">本轮收益 · {report.evidence.length} 笔成交</p>
        <p className={cn("figure mt-3 text-[clamp(48px,5vw,72px)]", tone(metrics.realizedMills))}>{yuan(metrics.realizedMills, true)}</p>
        <p className={cn("mt-1 text-lg font-bold", tone(metrics.realizedMills))}>
          {bpsText(metrics.returnBps, true)}
          <span className="ml-2 text-sm font-normal text-ink-2">按累计买入金额</span>
        </p>
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-5 text-sm">
          <div>
            <dt className="text-ink-2">累计买入</dt>
            <dd className="figure mt-0.5">{yuan(metrics.spentMills)}</dd>
          </div>
          <div>
            <dt className="text-ink-2">持有 K 线</dt>
            <dd className="figure mt-0.5">{metrics.holdingBars} 根</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-ink-2">持有期间最低收盘浮盈亏 · {stamp(metrics.lowAt)}</dt>
            <dd className={cn("figure mt-0.5 text-[17px]", tone(metrics.lowUnrealizedMills))}>
              {yuan(metrics.lowUnrealizedMills, true)}
              <span className="ml-2 font-normal text-ink-2">按收盘价估算</span>
            </dd>
          </div>
        </dl>
        <blockquote className="mt-5 border-t border-line pt-5">
          {plan?.holdingBars != null && <p className="mb-2 text-sm">计划持有 {plan.holdingBars} 根</p>}
          <p className="text-sm text-ink-2">首次买入理由</p>
          <p className="mt-1 text-[17px] font-medium">{plan?.reason || <span className="text-ink-2">没有记录</span>}</p>
        </blockquote>
        <Button asChild variant="sun" size="lg" className="mt-6 w-full">
          <a href={metrics.trial ? "#lab" : "#trades"}>
            {metrics.trial ? "换个数量试试" : "逐笔核对收益"}
            <ArrowDown />
          </a>
        </Button>
        {compact && <p className="mt-2 text-center text-xs text-ink-2">手机上可以左右滑动图表</p>}
      </div>
    </div>
  );
}

/** 报告还没算好时只说明状态，不阻塞用户回去继续交易。 */
function Waiting({ report }: { report: ReportDetail }) {
  return (
    <div className="mt-6 max-w-[46em]">
      <h1 className="display text-[clamp(32px,4.2vw,60px)]">{REPORT_STATUS[report.status].hint}</h1>
      <p className="mt-3 text-ink-2">
        报告可能要几十秒。你可以先回到这一局继续练习，数值算好后再回来；页面会自己继续读取，不需要刷新。
      </p>
      {report.evidence.length > 0 && (
        <p className="mt-3 text-ink-2">这一轮的 {report.evidence.length} 笔成交已经记录在案，下面可以逐笔查看。</p>
      )}
    </div>
  );
}

type Props = {
  report: ReportDetail;
  sessionId: string;
  source: ReportSource;
  /** 最近一次读取失败，当前显示的是上一次可信结果 */
  stale: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  retrying: boolean;
  retryError: ReportError | null;
};

/**
 * 服务端报告的完整页面：结论、收益曲线、AI 分析与证据、仓位对照、逐笔成交和限制说明。
 * 所有数字都来自服务端；前端只做单位换算和展示，不覆盖权威核算结果。
 */
export function ReportView({ report, sessionId, source, stale, onRefresh, onRetry, retrying, retryError }: Props) {
  const compact = useCompact();
  const [evidence, setEvidence] = useState<{ ids: string[]; index: number } | null>(null);
  const [focusAt, setFocusAt] = useState<string | null>(null);
  const failed = report.status === "FAILED";
  // 核算没通过时不展示任何未经确认的数字
  const metrics = failed ? null : report.metrics;
  const symbol = report.symbol;
  const opening = openingEvidence(report);
  const closing = report.evidence.at(-1) ?? null;
  const openEvidence = (ids: string[], index: number) => setEvidence({ ids, index });

  const moments = metrics
    ? [
        { id: "buy", name: "建仓", at: opening?.fill.barEndAt ?? report.cutoffAt, price: opening?.fill.priceMills ?? null, pnl: null, note: opening ? opening.fill.quantity + " " + unit(symbol) + "，花了 " + yuan(opening.fill.amountMills) + " 元" : "首次买入" },
        { id: "low", name: metrics.lowUnrealizedMills < 0 ? "浮亏最深" : "浮盈最少", at: metrics.lowAt, price: metrics.lowCloseMills, pnl: metrics.lowUnrealizedMills, note: "按收盘价估算" },
        { id: "sell", name: "清仓", at: closing?.fill.barEndAt ?? report.cutoffAt, price: closing?.fill.priceMills ?? null, pnl: metrics.realizedMills, note: closing ? "最后一笔 " + closing.fill.quantity + " " + unit(symbol) + "，收回 " + yuan(closing.fill.amountMills) + " 元" : "清仓" },
      ]
    : [];

  return (
    <>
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
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <StatusPill status={report.status} />
            <SourceBadge source={source} />
            {stale && (
              <button type="button" onClick={onRefresh} className="inline-flex items-center gap-1.5 rounded-full bg-paper px-3 py-1 text-xs font-bold">
                <RotateCw className="size-3.5" />上次读取没成功，重新读取
              </button>
            )}
          </div>
          {failed ? (
            <div className="mt-6 max-w-[46em]">
              <h1 className="display text-[clamp(32px,4.2vw,60px)]">这一轮的核算没有通过</h1>
              <p className="mt-3 text-ink-2">为了不给你错误的盈亏，这份报告不展示任何数字。成交记录仍然保留在交易台里。</p>
            </div>
          ) : metrics ? (
            <Verdict report={report} metrics={metrics} compact={compact} />
          ) : (
            <Waiting report={report} />
          )}
        </div>
      </section>

      {(report.status === "DEGRADED" || report.status === "FAILED") && (
        <div className="mx-auto mt-8 w-full max-w-[1440px] px-5 lg:px-10">
          <ReportNotice
            status={report.status}
            failureCode={report.failureCode}
            retryable={report.retryable}
            onRetry={onRetry}
            retrying={retrying}
            retryError={retryError}
          />
        </div>
      )}

      {metrics && (
        <section className="bg-paper">
          <div className="mx-auto max-w-[1440px] px-5 py-14 lg:px-10 lg:py-20">
            <h2 className="display text-[clamp(30px,3.6vw,52px)]">这 {metrics.holdingBars} 根 K 线里，收益怎么走</h2>
            <p className="mt-2 text-ink-2">曲线是这一轮已实现加收盘浮动盈亏，来自服务端核算</p>
            <div className="mt-7 grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="h-[280px] lg:h-[400px]">
                <PathChart path={metrics.path} lowAt={metrics.lowAt} focusAt={focusAt} compact={compact} />
              </div>
              <ol className="relative flex flex-col gap-2 self-center before:absolute before:bottom-10 before:left-[34px] before:top-10 before:w-1 before:bg-line">
                {moments.map((x) => (
                  <li key={x.id} className="relative">
                    <button
                      type="button"
                      aria-pressed={focusAt === x.at}
                      onClick={() => setFocusAt(focusAt === x.at ? null : x.at)}
                      className={cn("grid w-full grid-cols-[40px_1fr_auto] items-center gap-x-4 rounded-[22px] p-4 text-left transition-colors hover:bg-field", focusAt === x.at && "bg-what-soft hover:bg-what-soft")}
                    >
                      <span className={cn("grid size-10 place-items-center rounded-full text-[17px] font-black ring-4 ring-paper", x.id === "buy" ? "bg-ink text-paper" : x.id === "sell" ? "bg-paper shadow-[inset_0_0_0_2px_var(--ink)]" : "bg-what text-white")}>
                        {x.id === "buy" ? "买" : x.id === "sell" ? "卖" : metrics.lowUnrealizedMills < 0 ? "低" : "少"}
                      </span>
                      <span className="min-w-0">
                        <b className="block">
                          {x.name}
                          <span className="ml-2 font-normal text-ink-2">{stamp(x.at)}</span>
                        </b>
                        <span className="text-sm text-ink-2">{x.note}</span>
                      </span>
                      <span className="text-right">
                        {x.price !== null && <span className="figure block text-[17px]">{priceOf(symbol, x.price)}</span>}
                        {x.pnl !== null && <span className={cn("figure text-[15px]", tone(x.pnl))}>{yuan(x.pnl, true)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>
      )}

      {report.status === "READY" ? <Findings report={report} onOpen={openEvidence} /> : null}
      {report.status === "PROCESSING" && metrics && (
        <p className="mx-auto w-full max-w-[1440px] px-5 py-8 text-ink-2 lg:px-10">AI 分析还在生成，数值和成交证据已经可以看。</p>
      )}

      {metrics && (metrics.trial ? <TrialLab metrics={metrics} symbol={symbol} entryPriceMills={opening?.fill.priceMills ?? 0} compact={compact} /> : <TrialClosed reason={metrics.trialReason} />)}

      <Trades report={report} onOpen={openEvidence} />

      {report.limitations.length > 0 && (
        <section className="mx-auto w-full max-w-[1440px] px-5 pb-16 lg:px-10">
          <h2 className="text-sm font-extrabold text-ink-2">这份报告的说明</h2>
          <ul className="mt-2 grid gap-1 text-sm text-ink-2">
            {report.limitations.map((line, i) => (
              <li key={i}>· {line}</li>
            ))}
          </ul>
        </section>
      )}

      {evidence && (
        <EvidenceDialog
          open
          onOpenChange={(open) => !open && setEvidence(null)}
          report={report}
          sessionId={sessionId}
          ids={evidence.ids}
          index={evidence.index}
          onIndex={(next) => setEvidence({ ids: evidence.ids, index: next })}
        />
      )}
    </>
  );
}
