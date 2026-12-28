import { BookOpenCheck, CalendarDays, ChartNoAxesCombined, House } from "lucide-react";
import type { ReactNode } from "react";
import { NavLink, ScrollRestoration } from "react-router";
import { INVEST_ENABLED } from "@/lib/invest-client";
import { cn } from "@/lib/utils";
import { Logo } from "./brand";

const NAV = [
  { to: "/", label: "首页", icon: House },
  // 正式接口未接入时，生产环境不显示
  ...(INVEST_ENABLED ? [{ to: "/invest", label: "自由投资", icon: ChartNoAxesCombined }] : []),
  { to: "/replay", label: "历史回放", icon: CalendarDays },
  { to: "/reviews", label: "投资复盘", icon: BookOpenCheck },
];

export function TopNav({ right }: { right?: ReactNode }) {
  return (
    <header className="relative z-20 mx-auto flex h-16 w-full max-w-[1440px] shrink-0 items-center gap-8 px-5 lg:px-10">
      <Logo />
      <nav aria-label="主导航" className="flex gap-1 max-lg:hidden">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === "/"} viewTransition className={({ isActive }) => cn("rounded-full px-4 py-1.5 font-bold transition-colors hover:bg-ink/8", isActive && "bg-ink text-paper hover:bg-ink")}>
            {n.label}
          </NavLink>
        ))}
      </nav>
      <div className="ml-auto text-sm">
        {right ?? (
          <NavLink to="/me" viewTransition className="rounded-full px-3 py-1.5 font-bold text-ink-2 hover:bg-ink/8 aria-[current=page]:bg-ink aria-[current=page]:text-paper">
            我的
          </NavLink>
        )}
      </div>
    </header>
  );
}

/** 一级页外壳。手机端底部是唯一的固定导航。 */
export function Page({ title, className, children, tabs = true }: { title: string; className?: string; children: ReactNode; tabs?: boolean }) {
  return (
    <div className={cn("flex min-h-dvh flex-col", tabs && "max-lg:pb-[calc(64px+env(safe-area-inset-bottom))]", className)}>
      <title>{`${title} · FinSeed`}</title>
      <TopNav />
      <main className="flex flex-1 flex-col">{children}</main>
      {tabs && (
        <nav aria-label="主导航" className="fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col bg-paper pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_0_var(--line)] lg:hidden">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} viewTransition className="group flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-bold text-ink-2 aria-[current=page]:text-ink">
              <span className="grid h-8 w-14 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-sun"><Icon className="size-5" /></span>
              {label}
            </NavLink>
          ))}
        </nav>
      )}
      <ScrollRestoration />
    </div>
  );
}
