import { ArrowRight, RotateCw } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { StatePage } from "@/components/brand";
import { ReportRoundCard, RoundWithoutReport } from "@/components/report-round-card";
import { SourceBadge } from "@/components/report-status";
import { RoundCard } from "@/components/round-card";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { useSessionReports } from "@/hooks/use-report";
import { useCurrentSession } from "@/hooks/use-session";
import type { SessionData } from "@/lib/replay-client";
import { amount as yuan, holdings } from "@/lib/replay-format";
import { REPORT_SOURCE, type ReportSource } from "@/lib/report-format";
import { toRounds } from "@/lib/review";
import type { ReportSummary } from "@/lib/report-types";
import { parts } from "@/lib/utils";

const SAMPLES = [
  { to: "/reviews/sample-session/sample-report-1-E2", label: "默认局 · READY" },
  { to: "/reviews/sample-session/sample-report-1-E2?state=PENDING", label: "PENDING" },
  { to: "/reviews/sample-session/sample-report-1-E2?state=PROCESSING", label: "PROCESSING" },
  { to: "/reviews/sample-session/sample-report-1-E2?state=DEGRADED", label: "DEGRADED" },
  { to: "/reviews/sample-session/sample-report-1-E2?state=FAILED", label: "FAILED" },
  { to: "/reviews/batch-session/batch-report-1-E4", label: "分批 · 茅台" },
  { to: "/reviews/batch-session/batch-report-2-E2", label: "分批 · ETF" },
];

function Header({ data, count, source, busy }: { data: SessionData; count: number; source: ReportSource; busy: boolean }) {
  const s = data.snapshot;
  const from = parts(s.startAt), to = parts(s.currentAt);
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
      <div>
        <h1 className="display text-[clamp(36px,4.8vw,68px)]">本局的 {count} 次买卖</h1>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-ink-2">
          <span>
            {from.short} {from.time} 至 {from.date === to.date ? "" : to.short + " "}
            {to.time}
          </span>
          <SourceBadge source={source} />
          {busy && <span className="text-sm">报告还在生成，列表会自动更新</span>}
        </p>
      </div>
      <Button asChild variant="sun" size="lg">
        <Link to={"/replay/" + s.id} viewTransition>
          {s.status === "FINISHED" ? "查看这一局" : "继续这一局"}
          <ArrowRight />
        </Link>
      </Button>
    </div>
  );
}

/** 接入服务端报告后的列表：按清仓成交关联报告，不为渲染列表请求详情。 */
function ServerList({ data, items, source, busy, stale, onRefresh }: { data: SessionData; items: ReportSummary[]; source: ReportSource; busy: boolean; stale: boolean; onRefresh: () => void }) {
  const { snapshot: s, fills, plans } = data;
  const rounds = useMemo(() => toRounds(fills, plans).reverse(), [fills, plans]);
  const held = holdings(s.positions);
  const matched = new Set<string>();
  const cards = items.map((summary) => {
    const round = rounds.find((r) => r.sell.id === summary.closingFillId) ?? null;
    if (round) matched.add(round.sell.id);
    return { summary, round };
  });
  const orphans = rounds.filter((r) => !matched.has(r.sell.id));

  if (!cards.length && !orphans.length) {
    return held ? (
      <StatePage title={held + " 仍在持仓"} actions={<Button asChild variant="sun" size="lg"><Link to={"/replay/" + s.id} viewTransition>继续这一局<ArrowRight /></Link></Button>}>
        每只标的清仓后单独复盘。
      </StatePage>
    ) : (
      <StatePage title="还没有可以复盘的买卖" actions={<Button asChild variant="sun" size="lg"><Link to={"/replay/" + s.id} viewTransition>继续这一局<ArrowRight /></Link></Button>}>
        买入再卖出一次，这里就有记录了。
      </StatePage>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] px-5 pb-16 pt-6 lg:px-10 lg:pt-10">
      <Header data={data} count={cards.length + orphans.length} source={source} busy={busy} />
      {stale && (
        <p className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-paper px-5 py-3.5">
          <span>上次的读取没有成功，下面是上一次的结果。</span>
          <button type="button" onClick={onRefresh} className="inline-flex items-center gap-1.5 font-bold text-what">
            <RotateCw className="size-4" />重新读取
          </button>
        </p>
      )}
      {held && (
        <p className="mb-5 flex flex-wrap items-center gap-x-3 rounded-2xl bg-paper px-5 py-3.5">
          <b>持有 {held}</b>
          <span className="text-ink-2">浮动盈亏 {yuan(s.account.unrealizedMills, true)} 元</span>
          <span className="text-ink-2">清仓后才会生成完整报告</span>
        </p>
      )}
      <div className="grid gap-5">
        {cards.map(({ summary, round }) => (
          <div key={summary.id} className="animate-rise">
            <ReportRoundCard summary={summary} round={round} sessionId={s.id} />
          </div>
        ))}
        {orphans.map((round) => (
          <RoundWithoutReport key={round.sell.id} round={round} sessionId={s.id} reason="服务端还没有为这一轮生成报告。" />
        ))}
      </div>
    </div>
  );
}

/** 仅前端模式：没有服务端报告，沿用本机计算并标清来源。 */
function LocalList({ data }: { data: SessionData }) {
  const { snapshot: s, fills, plans, equity } = data;
  const rounds = useMemo(() => toRounds(fills, plans).reverse(), [fills, plans]);
  const held = holdings(s.positions);
  const goOn = (
    <Button asChild variant="sun" size="lg">
      <Link to={"/replay/" + s.id} viewTransition>
        {s.status === "FINISHED" ? "查看这一局" : "继续这一局"}
        <ArrowRight />
      </Link>
    </Button>
  );

  if (!rounds.length) {
    return held ? (
      <StatePage title={held + " 仍在持仓"} actions={goOn}>
        每只标的清仓后单独复盘。
      </StatePage>
    ) : (
      <StatePage title="还没有可以复盘的买卖" actions={goOn}>
        买入再卖出一次，这里就有记录了。
      </StatePage>
    );
  }
  const [first, ...rest] = rounds;
  return (
    <div className="mx-auto w-full max-w-[1440px] px-5 pb-16 pt-6 lg:px-10 lg:pt-10">
      <Header data={data} count={rounds.length} source="local" busy={false} />
      {held && (
        <p className="mb-5 flex flex-wrap items-center gap-x-3 rounded-2xl bg-paper px-5 py-3.5">
          <b>持有 {held}</b>
          <span className="text-ink-2">浮动盈亏 {yuan(s.account.unrealizedMills, true)} 元</span>
        </p>
      )}
      <div className="animate-rise">
        <RoundCard round={first} equity={equity} sessionId={s.id} featured />
      </div>
      {rest.length > 0 && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {rest.map((r, i) => {
            const wide = rest.length % 2 === 1 && i === 0; // 单数时首张通栏，不留半行空白
            return (
              <div key={r.sell.id} className={wide ? "lg:col-span-2" : undefined}>
                <RoundCard round={r} equity={equity} sessionId={s.id} featured={wide} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Reviews() {
  const session = useCurrentSession();
  const id = session.phase === "ready" ? session.data.snapshot.id : null;
  const reports = useSessionReports(id);
  const begin = (
    <Button asChild variant="sun" size="lg">
      <Link to="/replay" viewTransition>
        选一天开始
      </Link>
    </Button>
  );
  const items = reports.data?.items ?? [];
  // 接入真实后端时报告是唯一权威；仅前端模式没有服务端报告才用本机计算
  const useServer = REPORT_SOURCE === "server" ? true : items.length > 0;
  const busy = reports.polling && items.some((item) => item.status === "PENDING" || item.status === "PROCESSING");

  return (
    <Page title="投资复盘">
      {session.phase === "loading" ? (
        <StatePage title="正在翻找记录…" busy />
      ) : session.phase === "ready" ? (
        <>
          {useServer ? (
            <ServerList
              data={session.data}
              items={items}
              source={REPORT_SOURCE === "server" ? "server" : "sample"}
              busy={busy}
              stale={reports.stale}
              onRefresh={reports.refresh}
            />
          ) : (
            <LocalList data={session.data} />
          )}
          {REPORT_SOURCE === "sample" && (
            <aside className="mx-auto w-full max-w-[1440px] px-5 pb-16 lg:px-10">
              <div className="rounded-[24px] bg-paper p-5">
                <p className="text-sm font-extrabold">开发样例</p>
                <p className="mt-1 text-sm text-ink-2">
                  下面这些报告来自 docs/samples/reports.json，用来核对五种报告状态和证据跳转，不是真实服务端数据。
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {SAMPLES.map((sample) => (
                    <li key={sample.to}>
                      <Link to={sample.to} className="inline-flex h-9 items-center rounded-full bg-field px-3.5 text-sm font-bold hover:bg-what-soft">
                        {sample.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          )}
        </>
      ) : session.phase === "offline" ? (
        <StatePage title="暂时连不上回放服务" actions={<Button variant="sun" size="lg" onClick={session.reload}><RotateCw />重新读取</Button>}>
          记录还在，请检查网络后重试。
        </StatePage>
      ) : session.phase === "missing" ? (
        <StatePage title="上一局的记录已经失效" actions={begin}>
          找不到上一局的记录，需要重新开始。
        </StatePage>
      ) : (
        <StatePage title="还没有买卖记录" actions={begin}>
          买入再卖出一次，就能在这里复盘。
        </StatePage>
      )}
    </Page>
  );
}
