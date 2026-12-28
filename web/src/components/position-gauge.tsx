import { Slider } from "radix-ui";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

type Props = {
  /** 实际或预估仓位 0–1 */
  value: number;
  /** 计划仓位 0–1 */
  plan?: number | null;
  /** 试算时另外标出实际仓位 */
  actual?: number | null;
  tone?: "ink" | "what";
  size?: "md" | "lg";
  /** 直接指定填充段，用于展示多只持仓或调仓前后 */
  segments?: { from: number; to: number; background: string }[];
  slider?: { value: number; max: number; min?: number; onChange: (v: number) => void; label: string; unit: string };
  className?: string;
};
const GAP = 4;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** 格与格之间有间隙，标记要落在间隙中央才对得上整成 */
const at = (v: number) => `calc((100% + ${GAP}px) * ${clamp(v)} - ${GAP / 2}px)`;
const HATCH = "repeating-linear-gradient(-45deg, var(--ink) 0 3px, color-mix(in srgb, var(--ink) 16%, transparent) 3px 7px)";

/** 图例：超出计划的斜纹 */
export const OverSwatch = () => <i className="inline-block size-3.5 shrink-0 rounded" style={{ background: HATCH }} />;

function Flag({ v, name, className, tall }: { v: number; name: string; className: string; tall: boolean }) {
  return (
    <span className={cn("absolute top-3 w-[3px] -translate-x-1/2 rounded-full ring-2 ring-paper", tall ? "h-[52px]" : "h-[38px]", className)} style={{ left: at(v) }}>
      <b className={cn("absolute -top-3 whitespace-nowrap rounded-full px-1.5 text-xs font-bold leading-[18px] text-paper", className, v > 0.9 ? "right-0" : v < 0.08 ? "left-0" : "left-1/2 -translate-x-1/2")}>{name}</b>
    </span>
  );
}

/** 仓位尺：10 格，一格一成。实心是买到的，斜纹是超出计划的，浅蓝是计划了还没买的。 */
export function PositionGauge({ value, plan, actual, tone = "ink", size = "md", segments, slider, className }: Props) {
  const tall = size === "lg";
  const v = clamp(value), p = plan == null ? null : clamp(plan);
  const inside = p === null || tone === "what" ? v : Math.min(v, p);
  const parts = segments ?? [
    { from: 0, to: inside, background: tone === "ink" ? "var(--ink)" : "var(--what)" },
    { from: inside, to: v, background: HATCH },
    ...(p !== null && p > v ? [{ from: v, to: p, background: "color-mix(in srgb, var(--what) 34%, transparent)" }] : []),
  ];
  return (
    <div className={cn("relative shrink-0 select-none", tall ? "h-[84px]" : "h-[68px]", className)}>
      {/* 左右各留 11px，与滑块手柄的有效行程重合 */}
      <div className={cn("absolute inset-y-0", slider ? "inset-x-[11px]" : "inset-x-0")}>
        <div className="absolute inset-x-0 top-[18px] flex" style={{ gap: GAP }} aria-hidden>
          {Array.from({ length: 10 }, (_, i) => {
            const lo = i / 10;
            return (
              <div key={i} className="min-w-0 flex-1 text-center">
                <div className={cn("relative overflow-hidden bg-[var(--cell,var(--line))]", tall ? "h-10 rounded-[9px]" : "h-[26px] rounded-[7px]")}>
                  {parts.map((s, k) => {
                    const a = Math.max(s.from, lo), b = Math.min(s.to, lo + 0.1);
                    return b - a > 1e-6 ? <i key={k} className="absolute inset-y-0" style={{ left: `${(a - lo) * 1000}%`, width: `${(b - a) * 1000}%`, background: s.background } as CSSProperties} /> : null;
                  })}
                </div>
                <span className="mt-1 block whitespace-nowrap text-xs leading-4 text-ink-2">{i + 1}</span>
              </div>
            );
          })}
        </div>
        {p !== null && <Flag v={p} name="计划" className="bg-what" tall={tall} />}
        {actual != null && <Flag v={actual} name="实际" className="bg-ink" tall={tall} />}
      </div>
      {slider && (
        <Slider.Root
          className={cn("absolute inset-x-0 top-[18px] flex touch-none items-center", tall ? "h-10" : "h-[26px]")}
          min={0} max={Math.max(1, slider.max)} value={[Math.min(slider.value, slider.max)]}
          onValueChange={([x]) => slider.onChange(Math.max(slider.min ?? 1, x))}
        >
          <Slider.Track className="h-full grow cursor-pointer" />
          <Slider.Thumb
            aria-label={slider.label} aria-valuetext={`${slider.value} ${slider.unit}`}
            className="group relative flex h-full w-[22px] cursor-grab items-center justify-center rounded-sm bg-transparent active:cursor-grabbing"
          >
            <i className={cn("h-full w-[3px] rounded-full ring-1 ring-paper transition-transform group-active:scale-x-125", tone === "ink" ? "bg-ink" : "bg-what")} />
            <i className={cn("absolute -top-1.5 left-1/2 size-3 -translate-x-1/2 rounded-full ring-2 ring-paper shadow-[0_1px_4px_rgb(28_24_51/.28)] transition-transform group-active:scale-110", tone === "ink" ? "bg-ink" : "bg-what")} />
          </Slider.Thumb>
        </Slider.Root>
      )}
    </div>
  );
}
