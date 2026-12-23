import { Pause, Play, SkipForward, StepForward } from "lucide-react";
import { SPEEDS, type Replay } from "@/hooks/use-replay";
import { cn, parts } from "@/lib/utils";

/** 当日 48 根的进度条，中间留出午休。只表示时间位置，不透露后续行情。 */
function DayTrack({ at }: { at: string }) {
  const { time } = parts(at);
  const m = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const done = m <= 690 ? (m - 570) / 5 : 24 + (m - 780) / 5;
  return (
    <div className="min-w-0 flex-1" role="img" aria-label={`当日第 ${done} 根，共 48 根`}>
      <div className="flex h-6 items-end gap-[2px] sm:gap-[3px]">
        {Array.from({ length: 48 }, (_, i) => (
          <i key={i} className={cn("flex-1 rounded-full transition-[height,background-color] duration-200", i === 24 && "ml-2.5", i === done - 1 ? "h-6 bg-ink" : i < done ? "h-3 bg-ink/55" : "h-3 bg-ink/16")} />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-xs leading-none text-ink-2"><span>9:30 开盘</span><span>午休</span><span>15:00 收盘</span></div>
    </div>
  );
}

export function Transport({ replay }: { replay: Replay }) {
  const { snapshot, playing, setPlaying, speed, setSpeed, ordering, unresolved, advance } = replay;
  const s = snapshot!;
  const stop = s.status === "FINISHED" || ordering || !!unresolved;
  const side = "flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-bold transition-colors hover:bg-ink/10 disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-5";
  return (
    <div className="flex items-center gap-x-6 gap-y-3 rounded-[26px] bg-paper px-4 py-3 max-lg:flex-col-reverse max-lg:items-stretch" role="group" aria-label="回放控制">
      <div className="flex items-center gap-1.5 max-lg:justify-between">
        <button type="button" disabled={stop} onClick={() => setPlaying(!playing)} title="空格键" aria-label={playing ? "暂停" : "播放"}
          className="grid size-14 shrink-0 place-items-center rounded-full bg-sun text-[#1c1833] transition-transform hover:scale-105 active:scale-95 disabled:opacity-40 max-lg:order-2 [&_svg]:size-6">
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" className="translate-x-0.5" />}
        </button>
        <button type="button" className={cn(side, "max-lg:order-3")} disabled={stop || playing} onClick={() => advance()} title="方向键 →"><StepForward />下一根</button>
        <button type="button" className={cn(side, "max-lg:order-1")} disabled={stop || playing || !s.hasNextDay} onClick={() => advance("NEXT_DAY")}><SkipForward />次日</button>
        {/* 手机端点按循环切换，桌面端直接选择 */}
        <button type="button" className={cn(side, "min-w-12 justify-center text-base lg:hidden max-lg:order-4")} aria-label={`播放速度 ${speed} 倍，点按切换`} onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>{speed}×</button>
      </div>
      <DayTrack at={s.currentAt} />
      <div role="group" aria-label="播放速度" className="flex rounded-full bg-field p-1 max-lg:hidden">
        {SPEEDS.map((v) => (
          <button key={v} type="button" aria-pressed={v === speed} onClick={() => setSpeed(v)} className={cn("h-9 min-w-10 rounded-full px-2 text-sm font-bold text-ink-2 transition-colors", v === speed && "bg-ink text-paper")}>{v}×</button>
        ))}
      </div>
    </div>
  );
}
