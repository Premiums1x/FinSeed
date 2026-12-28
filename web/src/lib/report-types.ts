import type { Bar, Fill, RecordedPlan } from "./types";
export type { RecordedPlan };

/**
 * 与 server/app/report_schema.py 的 wire 类型一致，JSON 为 camelCase。
 * 金额与价格为千分之一元整数，权重与收益率为整数基点，时间为北京时间分钟键。
 * 报告状态变化不推进交易版本。
 */

export type ReportStatus = "PENDING" | "PROCESSING" | "READY" | "DEGRADED" | "FAILED";

/** 成交记录，含随订单保存的计划。 */
export type ReportFill = Fill;

export type ReportSummary = {
  id: string; symbol: string; status: ReportStatus;
  openingFillId: string; closingFillId: string;
  cutoffAt: string;
  /** 旧局缺少截止版本时为 null。 */
  cutoffVersion: number | null;
  /** 报告尚未算出数值时为 null。 */
  realizedMills: number | null;
};

export type SessionReports = { version: number; items: ReportSummary[] };

/** 跨局档案里的一条报告，附带所属局与开局时刻。 */
export type ArchiveItem = ReportSummary & { sessionId: string; startAt: string };

export type ReportArchive = { items: ArchiveItem[]; nextCursor: string | null };

export type SessionCard = {
  id: string;
  startAt: string;
  currentAt: string;
  status: string;
  version: number;
  reportCount: number;
  updatedAt: string;
};

export type SessionArchive = { items: SessionCard[]; nextCursor: string | null };

export type Profile = {
  id: string;
  kind: "LOCAL_DEMO";
  sessionCount: number;
  reportCount: number;
  latestReport: ArchiveItem | null;
};

/** 一笔成交的证据：成交后的剩余数量与剩余成本。 */
export type Evidence = {
  id: string;
  fill: ReportFill;
  decisionAt: string;
  remainingQuantity: number;
  remainingCostMills: number;
};

/** 一买一清的数量试算；分批交易为 null。 */
export type Trial = {
  maxQty: number;
  actualQty: number;
  plannedQty: number | null;
  plannedRealizedMills: number | null;
  plannedLowMills: number | null;
  plannedWeightBps: number | null;
  decisionTotalMills: number;
  entryTotalMills: number;
  entryCloseMills: number;
  decisionCloseMills: number;
};

export type TrialReason = "MULTIPLE_FILLS" | "NO_TARGET" | "ZERO_QUANTITY";

export type PathPoint = { at: string; pnlMills: number };

export type Metrics = {
  holdingBars: number;
  spentMills: number;
  realizedMills: number;
  returnBps: number;
  entryWeightBps: number;
  /** 实际仓位减计划仓位，没有计划时为 null。 */
  deviationBps: number | null;
  lowAt: string;
  lowCloseMills: number;
  lowUnrealizedMills: number;
  path: PathPoint[];
  trial: Trial | null;
  trialReason: TrialReason | null;
};

export type FindingCode = "OVER_TARGET" | "UNDER_TARGET" | "CLOSED_GAIN" | "CLOSED_LOSS" | "PARTIAL_EXIT";

export type Finding = { code: FindingCode; evidenceIds: string[]; text: string; topic: string };

export type Explanation = { model: string; promptVersion: string; findings: Finding[] };

export type ReportDetail = ReportSummary & {
  sessionId: string;
  datasetId: string;
  rulesVersion: string;
  cutoffSeq: number;
  plan: RecordedPlan | null;
  metrics: Metrics | null;
  evidence: Evidence[];
  content: Explanation | null;
  limitations: string[];
  failureCode: string | null;
  retryable: boolean;
};

/** 成交证据窗口：只读，截止成交所在 K 线，最多 164 根，不移动回放时钟。 */
export type FillContext = {
  sessionId: string;
  version: number;
  symbol: string;
  fillId: string;
  decisionAt: string;
  anchorAt: string;
  bars: Bar[];
};
