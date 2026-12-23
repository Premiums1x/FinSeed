import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

/** 双叶苗：同一颗种子（决定），一片叶是实际，一片叶是试算。 */
export function Sprout({ actual = 1, trial = 0.62, className, inkClass = "text-ink", whatClass = "text-what", sway }: {
  actual?: number; trial?: number; className?: string; inkClass?: string; whatClass?: string; sway?: boolean;
}) {
  const leaf = "M0 0C-16 -70-88 -138-186 -128-190 -48-112 20 0 0Z";
  const grow = { transition: "transform 260ms cubic-bezier(.2,.8,.2,1)" };
  return (
    <svg viewBox="0 0 400 340" className={className} aria-hidden>
      <g className={cn(sway && "animate-sway")}>
        <path d="M200 304C200 268 200 236 200 176" fill="none" stroke="currentColor" strokeWidth="13" strokeLinecap="round" className={inkClass} />
        <g className={whatClass} style={{ transform: `translate(200px,196px) scale(${-trial},${trial})`, ...grow }}><path d={leaf} fill="currentColor" /></g>
        <g className={inkClass} style={{ transform: `translate(200px,182px) scale(${actual})`, ...grow }}><path d={leaf} fill="currentColor" /></g>
      </g>
      <ellipse cx="200" cy="312" rx="42" ry="20" fill="currentColor" className={inkClass} />
    </svg>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link to="/" viewTransition className="flex items-center gap-1.5 rounded-lg" aria-label="FinSeed 首页">
      <Sprout className="h-8 w-9" />
      {!compact && <span className="text-[21px] font-extrabold leading-none tracking-[-.035em]" style={{ fontStretch: "112%" }}>FinSeed</span>}
    </Link>
  );
}

/** 加载、断网、失效、无记录共用的整页状态 */
export function StatePage({ title, children, actions, busy }: { title: string; children?: ReactNode; actions?: ReactNode; busy?: boolean }) {
  return (
    <div className="mx-auto grid min-h-[60dvh] max-w-lg place-content-center justify-items-center px-6 py-14 text-center" role={busy ? "status" : undefined}>
      <Sprout className="w-36" sway={busy} actual={busy ? 0.7 : 0.9} trial={busy ? 0.7 : 0.4} />
      <h1 className="display mt-6 text-[28px]">{title}</h1>
      {children && <div className="mt-3 text-ink-2">{children}</div>}
      {actions && <div className="mt-7 flex flex-wrap justify-center gap-2.5">{actions}</div>}
    </div>
  );
}
