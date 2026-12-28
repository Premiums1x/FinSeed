import { holdings } from "@/lib/replay-format";
import { ArrowRight, LoaderCircle, RotateCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { StatePage } from "@/components/brand";
import { CalendarPage, DayTile } from "@/components/calendar-page";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/overlay";
import { useCompact } from "@/hooks/use-compact";
import { useCurrentSession, useOptions, useStart } from "@/hooks/use-session";
import { cn, parts } from "@/lib/utils";

const WEEK = ["一", "二", "三", "四", "五", "六", "日"];

function Month({ y, m, byDate, value, onPick }: { y: number; m: number; byDate: Map<string, string>; value: string; onPick: (at: string) => void }) {
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  return (
    <section aria-label={`${y}年${m}月`}>
      <h3 className="mb-2 flex items-baseline gap-1 max-lg:hidden"><span className="text-[26px] font-black leading-none tracking-tight">{m}</span><span className="font-bold">月</span></h3>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-sm">
        {WEEK.map((w) => <span key={w} className="pb-1 text-xs text-ink-2">{w}</span>)}
        {Array.from({ length: days }, (_, i) => {
          const date = `${y}-${String(m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
          const at = byDate.get(date);
          const on = at === value;
          const style = i === 0 ? { gridColumnStart: lead + 1 } : undefined;
          return at ? (
            <button key={date} type="button" style={style} aria-pressed={on} aria-label={`${m}月${i + 1}日`} onClick={() => onPick(at)}
              className={cn("mx-auto grid size-9 place-items-center rounded-xl font-bold transition-[background-color,transform] duration-150 hover:bg-what-soft active:scale-90 max-lg:size-11 max-lg:text-base", on && "scale-110 bg-ink text-paper hover:bg-ink")}>
              {i + 1}
            </button>
          ) : <span key={date} style={style} className="grid h-9 place-items-center text-ink-2/45 max-lg:h-11">{i + 1}</span>;
        })}
      </div>
    </section>
  );
}

export default function Start() {
  const session = useCurrentSession();
  const { options, failed, reload } = useOptions();
  const { start, busy, error } = useStart();
  const compact = useCompact();
  const [value, setValue] = useState("");
  const [month, setMonth] = useState("");
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (options && !value) {
      setValue(options.defaultStartAt);
      setMonth(options.defaultStartAt.slice(0, 7));
    }
  }, [options, value]);
  const { byDate, months } = useMemo(() => {
    const starts = options?.starts ?? [];
    return { byDate: new Map(starts.map((s) => [s.slice(0, 10), s])), months: [...new Set(starts.map((s) => s.slice(0, 7)))] };
  }, [options]);

  if (failed) return <Page title="历史回放"><StatePage title="没有读到可选的日期" actions={<Button variant="sun" size="lg" onClick={reload}><RotateCw />重新读取</Button>}>请检查网络后重试。</StatePage></Page>;
  if (!options || !value) return <Page title="历史回放"><StatePage title="正在摆好日历…" busy /></Page>;

  const day = parts(value);
  const current = session.phase === "ready" ? session.data.snapshot : null;
  const at = current && parts(current.currentAt);
  // 旧局状态未知时也按“已有进度”处理，避免误换
  const guarded = !!current || session.phase === "offline";
  const go = () => (guarded ? setAsking(true) : start(value));
  const pick = (v: string) => {
    setValue(v);
    setMonth(v.slice(0, 7));
  };
  return (
    <Page title="历史回放">
      <div className="mx-auto grid w-full max-w-[1440px] gap-x-12 gap-y-8 px-5 pb-12 pt-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:px-10 lg:pt-6">
        <div className="min-w-0">
          {current && at && (
            <div className="mb-7 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[24px] bg-ink p-4 pr-5 text-paper">
              <DayTile at={current.currentAt} />
              <p className="min-w-0 flex-1 leading-snug"><b className="text-[17px]">你有一局停在 {at.short} {at.time}</b><br /><span className="text-sm opacity-75">{current.positions[0] ? holdings(current.positions) : "目前没有持仓"}</span></p>
              <Button asChild variant="sun" className="max-sm:w-full"><Link to={`/replay/${current.id}`} viewTransition>继续这一局<ArrowRight /></Link></Button>
            </div>
          )}
          <h1 className="display text-[clamp(34px,4.2vw,60px)]">{current ? "换一天重新开始" : "想回到哪一天？"}</h1>
          <p className="mt-2 max-w-[42em] text-ink-2">选一个交易日，从上午 11:00 开始。</p>
          {compact && (
            <div className="-mx-5 mt-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none]" role="group" aria-label="月份">
              {months.map((m) => <button key={m} type="button" aria-pressed={m === month} onClick={() => setMonth(m)} className={cn("h-11 shrink-0 rounded-full px-4 font-bold", m === month ? "bg-ink text-paper" : "bg-paper")}>{Number(m.slice(5))}月</button>)}
            </div>
          )}
          <div className="mt-4 rounded-[28px] bg-paper p-4 lg:mt-4 lg:grid lg:grid-cols-3 lg:gap-x-8 lg:gap-y-5 lg:p-6">
            {(compact ? months.filter((m) => m === month) : months).map((m) => <Month key={m} y={Number(m.slice(0, 4))} m={Number(m.slice(5))} byDate={byDate} value={value} onPick={pick} />)}
          </div>
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="mx-auto w-[210px] pt-3 max-lg:hidden"><CalendarPage at={value} className="vt-day" /></div>
          <Button variant="sun" size="lg" className="w-full lg:mt-6" disabled={busy} onClick={go}>
            {busy && <LoaderCircle className="animate-spin" />}从 {day.short} {day.time} 开始
          </Button>
          <p className="mt-2 min-h-6 text-center text-sm" aria-live="polite">
            {error ? <span className="font-medium">{error}</span> : value !== options.defaultStartAt && <button type="button" className="font-bold text-what underline-offset-4 hover:underline" onClick={() => pick(options.defaultStartAt)}>恢复默认的 {parts(options.defaultStartAt).short}</button>}
          </p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-[15px]">
            {[["标的", "贵州茅台、沪深300ETF"], ["本金", "10 万虚拟元"], ["节奏", "每根 K 线 5 分钟"], ["成交", "按下一根的开盘价"], ["费用", "不计手续费和分红"]].map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-2">{k}</dt><dd className="font-bold">{v}</dd></div>)}
          </dl>
        </aside>
      </div>
      <Confirm
        open={asking} onOpenChange={setAsking} title={`另开一局，从 ${day.short}开始？`} action="另开一局" onConfirm={() => start(value)}
        body={at ? <>现在这局停在 {at.short} {at.time}。另开后，首页和复盘只显示新的一局。</> : <>没读到上一局的进度。另开后，首页和复盘只显示新的一局。</>}
      />
    </Page>
  );
}
