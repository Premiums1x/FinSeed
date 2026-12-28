import { minuteKeyReviver } from "./minute-key";
import type { Bar } from "./types";
import type {
  ArchiveItem, Evidence, Explanation, FillContext, Finding, Metrics, PathPoint,
  Profile, RecordedPlan, ReportArchive, ReportDetail, ReportFill, ReportSummary,
  SessionArchive, SessionReports, Trial,
} from "./report-types";

/**
 * 报告接口的独立入口。只读查询，不复用 replay-client 的请求、行情缓存和写命令队列。
 * 轮询、重试与缓存键由 hooks/use-report.ts 负责，这里只发一次请求并校验结构。
 */
const BASE = `${import.meta.env.VITE_API_BASE ?? "/api"}`;

/** 报告接口返回的时间字段，统一成与成交、图表相同的分钟键。 */
const TIME_KEYS = ["at", "anchorAt", "decisionAt", "cutoffAt", "lowAt", "barEndAt", "startAt", "currentAt", "updatedAt"];

const STATUSES = ["PENDING", "PROCESSING", "READY", "DEGRADED", "FAILED"] as const;
const SIDES = ["BUY", "SELL"] as const;
const TRIAL_REASONS = ["MULTIPLE_FILLS", "NO_TARGET", "ZERO_QUANTITY"] as const;
const FINDING_CODES = ["OVER_TARGET", "UNDER_TARGET", "CLOSED_GAIN", "CLOSED_LOSS", "PARTIAL_EXIT"] as const;

export class ReportError extends Error {
  /** status 为 0 表示没有拿到可用的 HTTP 响应。 */
  constructor(public code: string, message: string, public status = 0) {
    super(message);
  }
  /** 断网或服务端异常：读取失败，页面应保留最后一次可信结果。 */
  get offline() {
    return this.status === 0 || this.status >= 500;
  }
}

type Parser<T> = (raw: unknown, status: number) => T;

/** method 只用于人工重试；signal 让页面卸载时能取消在途请求。 */
type RequestOptions = { method?: "GET" | "POST"; signal?: AbortSignal };

async function request<T>(path: string, parse: Parser<T>, options: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { method: options.method ?? "GET", headers: { accept: "application/json" }, signal: options.signal });
  } catch {
    throw new ReportError("NETWORK", "连接不上报告服务，请检查网络后重试");
  }
  const data = await res.text().then((text) => JSON.parse(text, minuteKeyReviver(...TIME_KEYS))).catch(() => null);
  if (!res.ok || data === null) {
    throw new ReportError(data?.code ?? "UNKNOWN", data?.message ?? "报告服务没有正常响应", res.ok ? 0 : res.status);
  }
  return parse(data, res.status);
}

/*
 * 结构校验：开发期样例与真实响应走同一套检查，契约漂移会在这里暴露。
 * 未知字段放行，缺失或类型不符的字段报出具体路径。
 */
const bad = (path: string, status: number): never => {
  throw new ReportError("INVALID_RESPONSE", `报告接口返回的结构不对：${path}`, status);
};
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

const rec = (v: unknown, path: string, status: number): Record<string, unknown> => (isRecord(v) ? v : bad(path, status));
const text = (v: unknown, path: string, status: number) => (isText(v) ? v : bad(path, status));
const int = (v: unknown, path: string, status: number) => (isInt(v) ? v : bad(path, status));
const list = (v: unknown, path: string, status: number): unknown[] => (Array.isArray(v) ? v : bad(path, status));
const pick = <T extends string>(v: unknown, allowed: readonly T[], path: string, status: number): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : bad(path, status);

function parsePlan(raw: unknown, path: string, status: number): RecordedPlan | null {
  // 成交视图总会带 plan 键，缺失按无计划处理
  if (raw === null || raw === undefined) return null;
  const p = rec(raw, path, status);
  return {
    reason: p.reason === null ? null : text(p.reason, `${path}.reason`, status),
    targetWeightBps: p.targetWeightBps === null ? null : int(p.targetWeightBps, `${path}.targetWeightBps`, status),
    holdingBars: p.holdingBars === null ? null : int(p.holdingBars, `${path}.holdingBars`, status),
    decisionVersion: int(p.decisionVersion, `${path}.decisionVersion`, status),
    decisionSeq: int(p.decisionSeq, `${path}.decisionSeq`, status),
    decisionAt: text(p.decisionAt, `${path}.decisionAt`, status),
    decisionCloseMills: int(p.decisionCloseMills, `${path}.decisionCloseMills`, status),
  };
}

function parseFill(raw: unknown, path: string, status: number): ReportFill {
  const f = rec(raw, path, status);
  return {
    id: text(f.id, `${path}.id`, status),
    symbol: text(f.symbol, `${path}.symbol`, status),
    side: pick(f.side, SIDES, `${path}.side`, status),
    quantity: int(f.quantity, `${path}.quantity`, status),
    barEndAt: text(f.barEndAt, `${path}.barEndAt`, status),
    priceMills: int(f.priceMills, `${path}.priceMills`, status),
    amountMills: int(f.amountMills, `${path}.amountMills`, status),
    realizedMills: f.realizedMills === null ? null : int(f.realizedMills, `${path}.realizedMills`, status),
    cashAfterMills: int(f.cashAfterMills, `${path}.cashAfterMills`, status),
    plan: parsePlan(f.plan, `${path}.plan`, status),
  };
}

function parseBar(raw: unknown, path: string, status: number): Bar {
  const b = rec(raw, path, status);
  return {
    at: text(b.at, `${path}.at`, status),
    openMills: int(b.openMills, `${path}.openMills`, status),
    highMills: int(b.highMills, `${path}.highMills`, status),
    lowMills: int(b.lowMills, `${path}.lowMills`, status),
    closeMills: int(b.closeMills, `${path}.closeMills`, status),
    volume: int(b.volume, `${path}.volume`, status),
  };
}

function parseSummary(raw: unknown, path: string, status: number): ReportSummary {
  const s = rec(raw, path, status);
  return {
    id: text(s.id, `${path}.id`, status),
    symbol: text(s.symbol, `${path}.symbol`, status),
    status: pick(s.status, STATUSES, `${path}.status`, status),
    openingFillId: text(s.openingFillId, `${path}.openingFillId`, status),
    closingFillId: text(s.closingFillId, `${path}.closingFillId`, status),
    cutoffAt: text(s.cutoffAt, `${path}.cutoffAt`, status),
    cutoffVersion: s.cutoffVersion === null ? null : int(s.cutoffVersion, `${path}.cutoffVersion`, status),
    realizedMills: s.realizedMills === null ? null : int(s.realizedMills, `${path}.realizedMills`, status),
  };
}

function parseEvidence(raw: unknown, path: string, status: number): Evidence {
  const e = rec(raw, path, status);
  return {
    id: text(e.id, `${path}.id`, status),
    fill: parseFill(e.fill, `${path}.fill`, status),
    decisionAt: text(e.decisionAt, `${path}.decisionAt`, status),
    remainingQuantity: int(e.remainingQuantity, `${path}.remainingQuantity`, status),
    remainingCostMills: int(e.remainingCostMills, `${path}.remainingCostMills`, status),
  };
}

function parseTrial(raw: unknown, path: string, status: number): Trial | null {
  if (raw === null) return null;
  const t = rec(raw, path, status);
  return {
    maxQty: int(t.maxQty, `${path}.maxQty`, status),
    actualQty: int(t.actualQty, `${path}.actualQty`, status),
    plannedQty: t.plannedQty === null ? null : int(t.plannedQty, `${path}.plannedQty`, status),
    plannedRealizedMills: t.plannedRealizedMills === null ? null : int(t.plannedRealizedMills, `${path}.plannedRealizedMills`, status),
    plannedLowMills: t.plannedLowMills === null ? null : int(t.plannedLowMills, `${path}.plannedLowMills`, status),
    plannedWeightBps: t.plannedWeightBps === null ? null : int(t.plannedWeightBps, `${path}.plannedWeightBps`, status),
    decisionTotalMills: int(t.decisionTotalMills, `${path}.decisionTotalMills`, status),
    entryTotalMills: int(t.entryTotalMills, `${path}.entryTotalMills`, status),
    entryCloseMills: int(t.entryCloseMills, `${path}.entryCloseMills`, status),
    decisionCloseMills: int(t.decisionCloseMills, `${path}.decisionCloseMills`, status),
  };
}

function parsePathPoint(raw: unknown, path: string, status: number): PathPoint {
  const p = rec(raw, path, status);
  return { at: text(p.at, `${path}.at`, status), pnlMills: int(p.pnlMills, `${path}.pnlMills`, status) };
}

function parseMetrics(raw: unknown, path: string, status: number): Metrics | null {
  if (raw === null) return null;
  const m = rec(raw, path, status);
  return {
    holdingBars: int(m.holdingBars, `${path}.holdingBars`, status),
    spentMills: int(m.spentMills, `${path}.spentMills`, status),
    realizedMills: int(m.realizedMills, `${path}.realizedMills`, status),
    returnBps: int(m.returnBps, `${path}.returnBps`, status),
    entryWeightBps: int(m.entryWeightBps, `${path}.entryWeightBps`, status),
    deviationBps: m.deviationBps === null ? null : int(m.deviationBps, `${path}.deviationBps`, status),
    lowAt: text(m.lowAt, `${path}.lowAt`, status),
    lowCloseMills: int(m.lowCloseMills, `${path}.lowCloseMills`, status),
    lowUnrealizedMills: int(m.lowUnrealizedMills, `${path}.lowUnrealizedMills`, status),
    path: list(m.path, `${path}.path`, status).map((p, i) => parsePathPoint(p, `${path}.path[${i}]`, status)),
    trial: parseTrial(m.trial, `${path}.trial`, status),
    trialReason: m.trialReason === null ? null : pick(m.trialReason, TRIAL_REASONS, `${path}.trialReason`, status),
  };
}

function parseExplanation(raw: unknown, path: string, status: number): Explanation | null {
  if (raw === null) return null;
  const c = rec(raw, path, status);
  const findings = list(c.findings, `${path}.findings`, status).map((raw, i): Finding => {
    const p = `${path}.findings[${i}]`;
    const f = rec(raw, p, status);
    return {
      code: pick(f.code, FINDING_CODES, `${p}.code`, status),
      evidenceIds: list(f.evidenceIds, `${p}.evidenceIds`, status).map((id, n) => text(id, `${p}.evidenceIds[${n}]`, status)),
      text: text(f.text, `${p}.text`, status),
      topic: text(f.topic, `${p}.topic`, status),
    };
  });
  return { model: text(c.model, `${path}.model`, status), promptVersion: text(c.promptVersion, `${path}.promptVersion`, status), findings };
}

const parseSessionReports: Parser<SessionReports> = (raw, status) => {
  const r = rec(raw, "reports", status);
  return {
    version: int(r.version, "reports.version", status),
    items: list(r.items, "reports.items", status).map((item, i) => parseSummary(item, `reports.items[${i}]`, status)),
  };
};

function parseArchiveItem(raw: unknown, path: string, status: number): ArchiveItem {
  const s = rec(raw, path, status);
  return {
    ...parseSummary(s, path, status),
    sessionId: text(s.sessionId, `${path}.sessionId`, status),
    startAt: text(s.startAt, `${path}.startAt`, status),
  };
}

const parseArchive: Parser<ReportArchive> = (raw, status) => {
  const r = rec(raw, "archive", status);
  return {
    items: list(r.items, "archive.items", status).map((item, i) => parseArchiveItem(item, `archive.items[${i}]`, status)),
    nextCursor: r.nextCursor === null ? null : text(r.nextCursor, "archive.nextCursor", status),
  };
};

const parseSessionArchive: Parser<SessionArchive> = (raw, status) => {
  const r = rec(raw, "sessions", status);
  return {
    items: list(r.items, "sessions.items", status).map((item, i) => {
      const s = rec(item, `sessions.items[${i}]`, status);
      return {
        id: text(s.id, `sessions.items[${i}].id`, status),
        startAt: text(s.startAt, `sessions.items[${i}].startAt`, status),
        currentAt: text(s.currentAt, `sessions.items[${i}].currentAt`, status),
        status: text(s.status, `sessions.items[${i}].status`, status),
        version: int(s.version, `sessions.items[${i}].version`, status),
        reportCount: int(s.reportCount, `sessions.items[${i}].reportCount`, status),
        updatedAt: text(s.updatedAt, `sessions.items[${i}].updatedAt`, status),
      };
    }),
    nextCursor: r.nextCursor === null ? null : text(r.nextCursor, "sessions.nextCursor", status),
  };
};

const parseProfile: Parser<Profile> = (raw, status) => {
  const p = rec(raw, "me", status);
  return {
    id: text(p.id, "me.id", status),
    kind: p.kind === "LOCAL_DEMO" ? "LOCAL_DEMO" : bad("me.kind", status),
    sessionCount: int(p.sessionCount, "me.sessionCount", status),
    reportCount: int(p.reportCount, "me.reportCount", status),
    latestReport: p.latestReport === null ? null : parseArchiveItem(p.latestReport, "me.latestReport", status),
  };
};

const parseReportDetail: Parser<ReportDetail> = (raw, status) => {
  const d = rec(raw, "report", status);
  return {
    ...parseSummary(d, "report", status),
    sessionId: text(d.sessionId, "report.sessionId", status),
    datasetId: text(d.datasetId, "report.datasetId", status),
    rulesVersion: text(d.rulesVersion, "report.rulesVersion", status),
    cutoffSeq: int(d.cutoffSeq, "report.cutoffSeq", status),
    plan: parsePlan(d.plan, "report.plan", status),
    metrics: parseMetrics(d.metrics, "report.metrics", status),
    evidence: list(d.evidence, "report.evidence", status).map((e, i) => parseEvidence(e, `report.evidence[${i}]`, status)),
    content: parseExplanation(d.content, "report.content", status),
    limitations: list(d.limitations, "report.limitations", status).map((l, i) => text(l, `report.limitations[${i}]`, status)),
    failureCode: d.failureCode === null ? null : text(d.failureCode, "report.failureCode", status),
    retryable: typeof d.retryable === "boolean" ? d.retryable : bad("report.retryable", status),
  };
};

const parseFillContext: Parser<FillContext> = (raw, status) => {
  const c = rec(raw, "context", status);
  return {
    sessionId: text(c.sessionId, "context.sessionId", status),
    version: int(c.version, "context.version", status),
    symbol: text(c.symbol, "context.symbol", status),
    fillId: text(c.fillId, "context.fillId", status),
    decisionAt: text(c.decisionAt, "context.decisionAt", status),
    anchorAt: text(c.anchorAt, "context.anchorAt", status),
    bars: list(c.bars, "context.bars", status).map((b, i) => parseBar(b, `context.bars[${i}]`, status)),
  };
};

export const reportClient = {
  /** 本局报告列表：按清仓倒序，用 closingFillId 找报告编号。 */
  listSessionReports: (sessionId: string, signal?: AbortSignal) =>
    request(`/replay/sessions/${encodeURIComponent(sessionId)}/reports`, parseSessionReports, { signal }),
  /** 当前身份的跨局报告。cursor 取上一页最后一条的报告编号。 */
  listArchive: (query: { cursor?: string | null; symbol?: string; status?: string; sessionId?: string } = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.symbol) params.set("symbol", query.symbol);
    if (query.status) params.set("status", query.status);
    if (query.sessionId) params.set("sessionId", query.sessionId);
    const suffix = params.size ? "?" + params.toString() : "";
    return request("/reports" + suffix, parseArchive, { signal });
  },
  listSessions: (cursor?: string | null, signal?: AbortSignal) =>
    request("/replay/sessions" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), parseSessionArchive, { signal }),
  getProfile: (signal?: AbortSignal) => request("/me", parseProfile, { signal }),
  /** 报告详情：数值、证据、解释与限制。读取不会触发写入或模型调用。 */
  getReport: (reportId: string, signal?: AbortSignal) => request(`/reports/${encodeURIComponent(reportId)}`, parseReportDetail, { signal }),
  /** 成交证据窗口：校验归属，只读，不推进交易。 */
  getFillContext: (sessionId: string, fillId: string, signal?: AbortSignal) =>
    request(`/replay/sessions/${encodeURIComponent(sessionId)}/fills/${encodeURIComponent(fillId)}/context`, parseFillContext, { signal }),
  /**
   * 人工重试：只在用户明确点击时调用，不新建报告，返回同一份详情。
   * 进入页面、刷新、重新联网都不会触发它。
   */
  retryReport: (reportId: string) => request(`/reports/${encodeURIComponent(reportId)}/retry`, parseReportDetail, { method: "POST" }),
};
