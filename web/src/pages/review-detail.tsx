import { RotateCw } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router";
import { StatePage } from "@/components/brand";
import { ReportView } from "@/components/report-view";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { useReportByClosingFill, useReportDetail, useReportRetry } from "@/hooks/use-report";
import { failureInfo, REPORT_SOURCE } from "@/lib/report-format";
import { LocalDetail } from "./review-detail-local";

/**
 * 复盘详情路由：/reviews/:sessionId/:sellFillId
 * 先按清仓成交找到报告编号，再读详情。接入真实后端时报告是唯一权威；
 * 只有仅前端模式才退回本机计算，并且明确标注来源。
 */
export default function ReviewDetail() {
  const { sessionId = "", sellFillId = "" } = useParams();
  const [params] = useSearchParams();
  // 开发样例环境可以按状态名直接打开报告，用来核对五种报告状态
  const forced = REPORT_SOURCE === "sample" ? params.get("state") : null;
  // 指定状态时直接读那一份报告，不再按清仓成交查这一局的报告列表，避免多发一组请求
  const byClosing = useReportByClosingFill(forced ? "" : sessionId, forced ? "" : sellFillId);
  const forcedDetail = useReportDetail(forced);

  const report = forced ? forcedDetail.data : byClosing.report;
  const phase = forced ? forcedDetail.phase : byClosing.phase;
  const error = forced ? forcedDetail.error : byClosing.error;
  const stale = forced ? forcedDetail.stale : byClosing.stale;
  const refresh = forced ? forcedDetail.refresh : byClosing.refresh;
  const apply = forced ? forcedDetail.apply : byClosing.apply;
  // 只有用户点击才会发起重试，进入页面、刷新、重新联网都不会自动调用
  const { retry, retrying, retryError } = useReportRetry(report?.id ?? null, apply);
  // 只有确认这一轮没有服务端报告时才退回本机计算；读取中或读取失败都不拿本机结果顶替。
  // 纯本机模式没有报告服务，直接按本机结果打开。
  const useLocal = REPORT_SOURCE === "local" || (REPORT_SOURCE === "sample" && !forced && phase === "missing");

  const back = (
    <Button asChild variant="sun" size="lg">
      <Link to="/reviews">回到复盘列表</Link>
    </Button>
  );

  return (
    <Page title="复盘详情" tabs={false} className="bg-what-soft">
      {report ? (
        <ReportView
          report={report}
          sessionId={sessionId}
          source={REPORT_SOURCE === "server" ? "server" : "sample"}
          stale={stale}
          onRefresh={refresh}
          onRetry={retry}
          retrying={retrying}
          retryError={retryError}
        />
      ) : useLocal ? (
        <LocalDetail sessionId={sessionId} sellFillId={sellFillId} />
      ) : phase === "error" ? (
        // 读取失败只说明原因，不用本机结果顶替服务端报告
        <StatePage title={failureInfo(error?.code).title} actions={<Button variant="sun" size="lg" onClick={refresh}><RotateCw />重新读取</Button>}>
          {failureInfo(error?.code).detail}
        </StatePage>
      ) : phase === "missing" ? (
        <StatePage title="这一轮还没有报告" actions={back}>
          报告可能还没生成，或者链接已经失效。回到列表看看其他记录。
        </StatePage>
      ) : (
        <StatePage title="正在打开这份报告…" busy />
      )}
    </Page>
  );
}
