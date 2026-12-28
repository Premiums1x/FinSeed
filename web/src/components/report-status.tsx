import { LoaderCircle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { failureInfo, isPollingStatus, REPORT_STATUS, SOURCE_LABEL, type ReportSource } from "@/lib/report-format";
import type { ReportError } from "@/lib/report-client";
import type { ReportStatus } from "@/lib/report-types";
import { cn } from "@/lib/utils";

const TONE: Record<ReportStatus, string> = {
  PENDING: "bg-field text-ink-2",
  PROCESSING: "bg-what-soft text-what",
  READY: "bg-ink text-paper",
  DEGRADED: "bg-warn-soft text-warn",
  FAILED: "bg-danger-soft text-danger",
};

/** 报告状态标签：排队与生成中带转圈，三个终态一眼能分开。 */
export function StatusPill({ status, className }: { status: ReportStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold", TONE[status], className)}>
      {isPollingStatus(status) ? <LoaderCircle className="size-3.5 animate-spin" /> : <i className="size-1.5 rounded-full bg-current" />}
      {REPORT_STATUS[status].label}
    </span>
  );
}

/** 明确区分真实服务端报告、开发样例和本机计算。 */
export function SourceBadge({ source, className }: { source: ReportSource; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full bg-field px-2.5 py-1 text-xs font-bold text-ink-2", className)}>
      {SOURCE_LABEL[source]}
    </span>
  );
}

type NoticeProps = {
  status: ReportStatus;
  failureCode: string | null;
  retryable: boolean;
  onRetry?: () => void;
  retrying?: boolean;
  retryError?: ReportError | null;
  className?: string;
};

/**
 * 降级与失败说明。只讲用户能听懂的原因，不展示错误码、堆栈或模型配置。
 * 重试按钮同时受服务端 retryable 和错误性质约束：
 * 未启用模型、认证失败、余额不足、旧局补建时重试没有意义，不引导用户反复点。
 */
export function ReportNotice({ status, failureCode, retryable, onRetry, retrying, retryError, className }: NoticeProps) {
  if (status !== "DEGRADED" && status !== "FAILED") return null;
  const info = failureInfo(failureCode);
  const canRetry = retryable && info.retry && !!onRetry;
  const retryInfo = retryError ? failureInfo(retryError.code) : null;
  return (
    <div className={cn("rounded-[24px] bg-paper p-5 lg:p-6", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={status} />
        <p className="font-extrabold">{info.title}</p>
      </div>
      <p className="mt-2 text-ink-2">{info.detail}</p>
      {status === "DEGRADED" && <p className="mt-2 text-ink-2">下面的数值和成交证据都经过核对，可以放心看。</p>}
      {canRetry && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="ink" onClick={onRetry} disabled={retrying}>
            {retrying ? <LoaderCircle className="animate-spin" /> : <RotateCw />}
            {retrying ? "正在重新排队" : "重新生成一次"}
          </Button>
          <span className="text-sm text-ink-2">只会重排这一份报告，不会新建，也不会影响你的交易。</span>
        </div>
      )}
      {!canRetry && retryable && !info.retry && (
        <p className="mt-3 text-sm text-ink-2">这种情况重试也不会生成 AI 分析，需要先在服务端启用模型。</p>
      )}
      {retryInfo && (
        <p role="alert" className="mt-3 rounded-2xl bg-danger-soft px-4 py-2.5 text-sm font-bold text-danger">
          {retryInfo.title}。{retryInfo.detail}
        </p>
      )}
    </div>
  );
}
