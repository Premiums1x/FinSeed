import { useState, type ReactNode } from "react";
import { cn, parts } from "@/lib/utils";

function Sheet({ at, foot, className }: { at: string; foot?: ReactNode; className?: string }) {
  const p = parts(at);
  return (
    <div className={cn("cal-sheet", className)}>
      <div className="cal-head"><span>{p.y}年{p.m}月</span><span>{p.weekday}</span></div>
      <div className="cal-day">{p.d}</div>
      <div className="text-center font-bold" style={{ fontSize: "7.4cqw", lineHeight: 1.2, paddingBottom: "9cqw" }}>{p.half} {p.time}</div>
      {foot && <div className="border-t-2 border-dashed border-[#dcd9e6]" style={{ padding: "4.4cqw 6cqw 5cqw", fontSize: "5cqw", lineHeight: 1.5 }}>{foot}</div>}
    </div>
  );
}

/** 撕页日历。日期变化时，旧的一页会被撕下。 */
export function CalendarPage({ at, foot, onTurn, className }: { at: string; foot?: ReactNode; onTurn?: () => void; className?: string }) {
  const [shown, setShown] = useState(at);
  const [torn, setTorn] = useState<string | null>(null);
  if (at !== shown) {
    setTorn(shown);
    setShown(at);
  }
  const body = (
    <>
      <i className="cal-under rotate-[2.6deg] opacity-55" />
      <i className="cal-under -rotate-[1.4deg] opacity-80" />
      <Sheet at={at} foot={foot} className="cal-shadow" />
      {torn && <div key={torn} className="cal-tearing absolute inset-0" onAnimationEnd={() => setTorn(null)}><Sheet at={torn} foot={foot} className="cal-shadow" /></div>}
      {onTurn && <i className="cal-fold z-[4]" />}
      <i className="absolute left-[22%] top-0 z-[5] h-[5cqw] w-[2.6cqw] -translate-y-1/2 rounded-full bg-[#1c1833] ring-[.7cqw] ring-white" />
      <i className="absolute right-[22%] top-0 z-[5] h-[5cqw] w-[2.6cqw] -translate-y-1/2 rounded-full bg-[#1c1833] ring-[.7cqw] ring-white" />
    </>
  );
  return onTurn
    ? <button type="button" onClick={onTurn} aria-label={`${parts(at).short}，翻到下一个交易日`} className={cn("cal block w-full text-left", className)}>{body}</button>
    : <div className={cn("cal", className)}>{body}</div>;
}

/** 小号日历块，用于交易台与记录 */
export function DayTile({ at, className }: { at: string; className?: string }) {
  const p = parts(at);
  return (
    <div className={cn("w-13 shrink-0 overflow-hidden rounded-[9px] bg-white text-center text-[#1c1833] shadow-[0_0_0_1px_rgb(28_24_51/.1)]", className)}>
      <div className="bg-[#1c1833] py-0.5 text-xs font-bold leading-4 text-white">{p.m}月</div>
      <div key={p.date} className="animate-rise py-1.5 text-[27px] font-black leading-none tracking-[-.04em]">{p.d}</div>
    </div>
  );
}
