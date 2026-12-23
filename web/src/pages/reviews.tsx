import { ArrowRight, RotateCw } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { StatePage } from "@/components/brand";
import { RoundCard } from "@/components/round-card";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { useCurrentSession } from "@/hooks/use-session";
import type { SessionData } from "@/lib/replay-client";
import { toRounds } from "@/lib/review";
import { holdings, amount as yuan } from "@/lib/replay-format";
import { parts } from "@/lib/utils";

function List({ data }: { data: SessionData }) {
  const { snapshot: s, fills, plans, equity } = data;
  const rounds = useMemo(() => toRounds(fills, plans).reverse(), [fills, plans]);
  const held = holdings(s.positions);
  const from = parts(s.startAt), to = parts(s.currentAt);
  const goOn = <Button asChild variant="sun" size="lg"><Link to={`/replay/${s.id}`} viewTransition>{s.status === "FINISHED" ? "查看这一局" : "继续这一局"}<ArrowRight /></Link></Button>;

  if (!rounds.length) {
    return held
      ? <StatePage title={`${held} 仍在持仓`} actions={goOn}>每只标的清仓后单独复盘。</StatePage>
      : <StatePage title="还没有可以复盘的买卖" actions={goOn}>买入再卖出一次，这里就有记录了。</StatePage>;
  }
  const [first, ...rest] = rounds;
  return (
    <div className="mx-auto w-full max-w-[1440px] px-5 pb-16 pt-6 lg:px-10 lg:pt-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1 className="display text-[clamp(36px,4.8vw,68px)]">本局的 {rounds.length} 次买卖</h1>
          <p className="mt-2 text-ink-2">{from.short} {from.time} 至 {from.date === to.date ? "" : `${to.short} `}{to.time}</p>
        </div>
        {goOn}
      </div>
      {held && (
        <p className="mb-5 flex flex-wrap items-center gap-x-3 rounded-2xl bg-paper px-5 py-3.5">
          <b>持有 {held}</b><span className="text-ink-2">浮动盈亏 {yuan(s.account.unrealizedMills, true)} 元</span>
        </p>
      )}
      <div className="animate-rise"><RoundCard round={first} equity={equity} sessionId={s.id} featured /></div>
      {rest.length > 0 && <div className="mt-5 grid gap-5 lg:grid-cols-2">{rest.map((r, i) => {
        const wide = rest.length % 2 === 1 && i === 0; // 单数时首张通栏，不留半行空白
        return <div key={r.sell.id} className={wide ? "lg:col-span-2" : undefined}><RoundCard round={r} equity={equity} sessionId={s.id} featured={wide} /></div>;
      })}</div>}
    </div>
  );
}

export default function Reviews() {
  const session = useCurrentSession();
  const begin = <Button asChild variant="sun" size="lg"><Link to="/replay" viewTransition>选一天开始</Link></Button>;
  return (
    <Page title="投资复盘">
      {session.phase === "loading" ? <StatePage title="正在翻找记录…" busy />
        : session.phase === "ready" ? <List data={session.data} />
        : session.phase === "offline" ? <StatePage title="暂时连不上回放服务" actions={<Button variant="sun" size="lg" onClick={session.reload}><RotateCw />重新读取</Button>}>记录还在，请检查网络后重试。</StatePage>
        : session.phase === "missing" ? <StatePage title="上一局的记录已经失效" actions={begin}>找不到上一局的记录，需要重新开始。</StatePage>
        : <StatePage title="还没有买卖记录" actions={begin}>买入再卖出一次，就能在这里复盘。</StatePage>}
    </Page>
  );
}
