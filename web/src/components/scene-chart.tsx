import { useEffect, useRef, useState } from "react";
import type { Fill, Quote } from "@/lib/types";
import { priceOf, digits } from "@/lib/replay-format";
import { parts } from "@/lib/utils";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type Props = {
  quote: Quote;
  fills?: Fill[];
  /** 打开时逐根播放到当前时刻 */
  roll?: boolean;
  /** 右侧留给下单卡片的宽度：当前时刻之后，还没有发生的部分 */
  reserve?: number;
  count: number;
  /** 用已揭示的昨收举例：假如昨天收盘买入，到现在的落差 */
  demo?: boolean;
};

/** 首页行情场景。轻量 SVG，只画已揭示的 K 线，不加载图表库。 */
export function SceneChart({ quote, fills = [], roll, reserve = 0, count, demo }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const bars = quote.bars.slice(-count);
  const [shown, setShown] = useState(() => (roll && !still() ? 6 : bars.length));
  const n = Math.min(shown, bars.length);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(host.current!);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (shown >= bars.length) return;
    const id = setTimeout(() => setShown((s) => s + 1), 26);
    return () => clearTimeout(id);
  }, [shown, bars.length]);

  const { w, h } = size;
  const tagW = 82;
  const right = w - reserve - tagW;
  const step = right / bars.length;
  const body = Math.max(3, Math.min(13, step * 0.62));
  const hi = Math.max(...bars.map((b) => b.highMills)), lo = Math.min(...bars.map((b) => b.lowMills));
  const vol = Math.max(...bars.map((b) => b.volume));
  const top = 34, base = h * 0.76, floor = h - 26;
  const y = (v: number) => top + ((hi - v) / (hi - lo || 1)) * (base - top);
  const x = (i: number) => step * (i + 0.5);
  const last = bars[n - 1];
  const prev = quote.previousCloseMills;
  const color = prev == null ? "var(--ink)" : last.closeMills >= prev ? "var(--up)" : "var(--down)";
  const now = parts(last.at);
  // 昨天最后一根，收盘价即昨收
  const eve = bars.findLastIndex((b) => b.at.slice(0, 10) < last.at.slice(0, 10));
  const ey = prev == null ? 0 : y(prev) < 52 ? y(prev) + 18 : y(prev) - 48; // 上方放不下就放到下方
  const example = demo && n === bars.length && eve >= 0 && prev != null;

  return (
    <div ref={host} className="absolute inset-0" role="img" aria-label={`${quote.name} 5 分钟 K 线，截至 ${parts(bars.at(-1)!.at).short} ${parts(bars.at(-1)!.at).time}，最新价 ${priceOf(quote.symbol, bars.at(-1)!.closeMills)} 元`}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block" fontFamily="inherit" fontSize="12" fill="var(--ink-2)" aria-hidden>
          {prev != null && prev < hi && prev > lo && (
            <>
              <path d={`M0 ${y(prev)}H${right}`} stroke="var(--ink-2)" strokeDasharray="3 5" opacity=".7" />
              <text x={right + 9} y={y(prev) + 4}>昨收</text>
            </>
          )}
          {bars.slice(0, n).map((b, i) => {
            const up = b.closeMills >= b.openMills;
            const c = up ? "var(--up)" : "var(--down)";
            const a = y(Math.max(b.openMills, b.closeMills)), z = y(Math.min(b.openMills, b.closeMills));
            const vh = (b.volume / vol) * (floor - base - 22);
            return (
              <g key={b.at}>
                <path d={`M${x(i)} ${y(b.highMills)}V${a}M${x(i)} ${z}V${y(b.lowMills)}`} stroke={c} strokeWidth="1.5" />
                <rect x={x(i) - body / 2} y={a} width={body} height={Math.max(1.5, z - a)} fill={up ? "var(--field)" : c} stroke={c} strokeWidth="1.5" />
                <rect x={x(i) - body / 2} y={floor - vh} width={body} height={vh} fill={c} opacity=".45" />
                {/(09:35|10:30|14:00)$/.test(b.at) && <text x={x(i)} y={h - 7} textAnchor={i < 2 ? "start" : "middle"}>{b.at.endsWith("09:35") ? parts(b.at).short : parts(b.at).time}</text>}
              </g>
            );
          })}
          {fills.map((f) => {
            const i = bars.findIndex((b) => b.at === f.barEndAt);
            if (i < 0) return null;
            const buy = f.side === "BUY", py = y(f.priceMills), ty = buy ? py + 14 : Math.max(top + 2, py - 38);
            const tx = i >= n - 4 ? x(i) - 40 : x(i); // 靠近当前时刻时移到左侧，避开时间线
            return (
              <g key={f.id}>
                <circle cx={x(i)} cy={py} r="5" fill={buy ? "var(--ink)" : "var(--field)"} stroke={buy ? "var(--field)" : "var(--ink)"} strokeWidth="2.5" />
                <rect x={tx - 26} y={ty} width="52" height="24" rx="7" fill={buy ? "var(--ink)" : "var(--field)"} stroke="var(--ink)" strokeWidth="1.5" />
                <text x={tx} y={ty + 16.5} textAnchor="middle" fontSize="13" fontWeight="800" fill={buy ? "var(--field)" : "var(--ink)"}>{buy ? "买" : "卖"} {f.quantity}</text>
              </g>
            );
          })}
          {example && (
            <g className="animate-[fade-in_500ms]">
              <path d={`M${x(eve)} ${y(prev)}H${x(n - 1)}V${y(last.closeMills)}Z`} fill="var(--what)" opacity=".2" />
              <path d={`M${x(eve)} ${y(prev)}L${x(n - 1)} ${y(last.closeMills)}`} stroke="var(--what)" strokeWidth="2.5" strokeDasharray="7 6" />
              <circle cx={x(eve)} cy={y(prev)} r="6" fill="var(--what)" stroke="var(--field)" strokeWidth="2.5" />
              <rect x={x(eve) - 106} y={ey} width="112" height="26" rx="7" fill="var(--what)" />
              <text x={x(eve) - 50} y={ey + 17.5} textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--field)">假如在这里买入</text>
            </g>
          )}
          <path d={`M${x(n - 1)} ${top - 8}V${floor}`} stroke="var(--ink)" strokeWidth="2" />
          <rect x={Math.max(0, x(n - 1) - 50)} y="2" width="56" height="25" rx="12.5" fill="var(--ink)" />
          <text x={Math.max(0, x(n - 1) - 50) + 28} y="19.500" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--field)">{now.time}</text>
          <rect x={x(n - 1) + 12} y={y(last.closeMills) - 13} width={tagW - 14} height="26" rx="7" fill={color} />
          <text x={x(n - 1) + 12 + (tagW - 14) / 2} y={y(last.closeMills) + 4.5} textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--field)">{(last.closeMills / 1000).toFixed(digits(quote.symbol))}</text>
        </svg>
      )}
    </div>
  );
}
