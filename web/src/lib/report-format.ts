import type { FindingCode, ReportDetail, ReportStatus, Trial, TrialReason } from "./report-types";
import { percent } from "./utils";

/**
 * 报告数据的展示换算与用户可读的说明。
 * 金额一律是千分之一元整数，仓位与收益率一律是整数基点，只在这里换成文字。
 */

/** 报告来源：真实服务端、开发样例或本机计算。三者不能混为一谈。 */
export type ReportSource = "server" | "sample" | "local";

export const REPORT_SOURCE: ReportSource = import.meta.env.VITE_API_BASE ? "server" : import.meta.env.DEV ? "sample" : "local";

export const SOURCE_LABEL: Record<ReportSource, string> = {
  server: "服务端报告",
  sample: "开发样例",
  local: "本机计算",
};

/** 基点 → 比例：3000 → 0.3 */
export const bpsRatio = (bps: number) => bps / 10000;
/** 基点 → 百分数数值：7761 → 77.61 */
export const bpsPercent = (bps: number) => bps / 100;
/** 基点 → 百分数文本：7761 → "77.61%" */
export const bpsText = (bps: number, sign = false, digits = 2) => percent(bps / 10000, sign, digits);
/** 百分点差：4761 → "47.61" */
export const pointsText = (bps: number) => (Math.abs(bps) / 100).toFixed(2);

/** 试算数量按实际数量线性缩放，展示前取整到千分之一元。 */
export const scaleMills = (mills: number, qty: number, actualQty: number) => (actualQty > 0 ? Math.round((mills * qty) / actualQty) : 0);

/**
 * 试算数量对应的买后仓位。用服务端给的入场总权益与入场收盘价推算，
 * 实际数量处应与 entryWeightBps 一致，计划数量处应与 plannedWeightBps 一致。
 */
export function trialWeightBps(trial: Trial, entryPriceMills: number, qty: number) {
  const total = trial.entryTotalMills + (qty - trial.actualQty) * (trial.entryCloseMills - entryPriceMills);
  return total > 0 ? Math.round(((qty * trial.entryCloseMills) / total) * 10000) : 0;
}

export const REPORT_STATUS: Record<ReportStatus, { label: string; hint: string }> = {
  PENDING: { label: "排队中", hint: "报告已经提交，还没有开始处理。" },
  PROCESSING: { label: "生成中", hint: "后台正在处理，数值算好后会先显示。" },
  READY: { label: "已完成", hint: "数值、成交证据和 AI 分析都已生成。" },
  DEGRADED: { label: "仅数值", hint: "数值和成交证据可用，AI 分析没有生成。" },
  FAILED: { label: "核算失败", hint: "这份报告的核算没有通过。" },
};

/** 只有这两个状态需要继续轮询。 */
export const isPollingStatus = (status: ReportStatus) => status === "PENDING" || status === "PROCESSING";

export type FailureInfo = { title: string; detail: string; /** 重试是否可能有用 */ retry: boolean };

const FAILURES: Record<string, FailureInfo> = {
  MODEL_DISABLED: { title: "这次没有生成 AI 分析", detail: "当前没有启用分析模型，报告只核对了数值和成交证据。", retry: false },
  HISTORICAL: { title: "这是旧局补建的报告", detail: "旧局只补做数值核算，不生成 AI 分析。", retry: false },
  PROVIDER_AUTH: { title: "分析模型没有通过验证", detail: "模型服务的授权有问题，AI 分析暂时不可用。数值和成交证据不受影响。", retry: false },
  PROVIDER_BALANCE: { title: "分析模型余额不足", detail: "模型服务余额不够，AI 分析暂时不可用。数值和成交证据不受影响。", retry: false },
  PROVIDER_UNAVAILABLE: { title: "分析模型暂时连不上", detail: "模型服务超时或不可用，数值和成交证据不受影响。", retry: true },
  INVALID_EXPLANATION: { title: "AI 分析没有通过校验", detail: "模型给出的解释和成交记录对不上，已经隐藏。数值和成交证据不受影响。", retry: true },
  CALCULATION_FAILED: { title: "数值核算没有通过", detail: "这一轮的盈亏没有通过核对，所以不展示任何数字。", retry: true },
  LEASE_EXHAUSTED: { title: "报告任务多次尝试仍未完成", detail: "后台连续领取后还是没算完。", retry: true },
  REPORT_NOT_RETRYABLE: { title: "这份报告现在不需要重试", detail: "它已经在排队，或者已经算完。", retry: false },
  MARKET_DATA_UNAVAILABLE: { title: "行情数据不完整", detail: "这段时间的行情读不到，暂时无法展示这段证据。", retry: false },
  NOT_FOUND: { title: "找不到这份报告或成交", detail: "链接可能已经失效，或者它不属于当前这一局。", retry: false },
  NETWORK: { title: "暂时连不上报告服务", detail: "网络恢复后会继续读取。", retry: true },
  INVALID_RESPONSE: { title: "报告数据读不出来", detail: "服务返回的内容和约定不一致。", retry: false },
};

const UNKNOWN_FAILURE: FailureInfo = { title: "报告服务没有正常响应", detail: "请稍后再试一次。", retry: false };

/** 把技术错误码换成普通用户能看懂的说明，不展示堆栈、密钥或原始错误码。 */
export const failureInfo = (code: string | null | undefined): FailureInfo => (code ? FAILURES[code] ?? UNKNOWN_FAILURE : UNKNOWN_FAILURE);

export const TRIAL_REASON: Record<TrialReason, string> = {
  MULTIPLE_FILLS: "这一轮有分批买卖，只改首次买入数量会让后面的成交对不上，所以不提供数量试算。",
  NO_TARGET: "首次买入没有记录计划仓位，没有可以对照的计划数量。",
  ZERO_QUANTITY: "计划仓位按当时的资金买不到 1 个单位，所以不显示计划收益。",
};

export const FINDING_LABEL: Record<FindingCode, string> = {
  OVER_TARGET: "仓位高于计划",
  UNDER_TARGET: "仓位低于计划",
  CLOSED_GAIN: "清仓盈利",
  CLOSED_LOSS: "清仓亏损",
  PARTIAL_EXIT: "分批卖出",
};

/** 证据编号只在当前报告内有效，用它在本报告里找对应成交。 */
export const evidenceOf = (report: ReportDetail, id: string) => report.evidence.find((e) => e.id === id) ?? null;

/** 首次买入的证据，仓位试算要用它的成交价。 */
export const openingEvidence = (report: ReportDetail) => report.evidence.find((e) => e.fill.id === report.openingFillId) ?? report.evidence[0] ?? null;
