import { ArrowUpRight } from "lucide-react";
import { unit } from "@/lib/replay-format";
import { evidenceOf, FINDING_LABEL } from "@/lib/report-format";
import type { ReportDetail } from "@/lib/report-types";
import { cn, parts } from "@/lib/utils";

/**
 * AI 辅助分析。直接展示服务端校验过的 topic 与 text，
 * 不从文字里解析数值，也不自己生成结论。
 * 每条结论后面的证据入口按 finding.evidenceIds 打开对应成交，一笔一笔看。
 */
export function Findings({ report, onOpen }: { report: ReportDetail; onOpen: (ids: string[], index: number) => void }) {
  const content = report.content;
  if (!content || content.findings.length === 0) return null;

  return (
    <section id="findings" className="scroll-mt-6">
      <div className="mx-auto w-full max-w-[1440px] px-5 py-12 lg:px-10 lg:py-16">
        <h2 className="display text-[clamp(30px,3.6vw,52px)]">AI 辅助分析</h2>
        <p className="mt-2 max-w-[42em] text-ink-2">
          每条结论都能点开支撑它的成交记录。结论由 {content.model} 生成，提示词版本 {content.promptVersion}。
        </p>
        <ol className="mt-7 grid gap-4">
          {content.findings.map((finding, i) => (
            <li key={i} className="rounded-[28px] bg-paper p-6 lg:p-8">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-what-soft px-3 py-1 text-xs font-bold text-what">{finding.topic}</span>
                <span className="text-xs text-ink-2">{FINDING_LABEL[finding.code]}</span>
              </div>
              <p className="mt-3 text-[17px] leading-relaxed lg:text-[19px]">{finding.text}</p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-ink-2">支撑这条结论的成交</span>
                {finding.evidenceIds.map((id, n) => {
                  const evidence = evidenceOf(report, id);
                  if (!evidence) {
                    return (
                      <span key={id} className="rounded-full bg-field px-3 py-1.5 text-sm text-ink-2">
                        {id} · 这份报告里找不到
                      </span>
                    );
                  }
                  const fill = evidence.fill;
                  const at = parts(fill.barEndAt);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onOpen(finding.evidenceIds, n)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full bg-field px-3.5 py-1.5 text-sm font-bold transition-colors hover:bg-what-soft",
                        finding.evidenceIds.length > 1 && "pr-3",
                      )}
                    >
                      <span className="text-what">{id}</span>
                      <span>
                        {fill.side === "BUY" ? "买入" : "卖出"} {fill.quantity} {unit(fill.symbol)}
                      </span>
                      <span className="font-normal text-ink-2">
                        {at.short} {at.time}
                      </span>
                      <ArrowUpRight className="size-4 text-ink-2" />
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
