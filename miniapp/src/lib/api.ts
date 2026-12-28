const BASE = "http://127.0.0.1:8000/api/v1";

export class ApiError extends Error {
  constructor(public code: string, message: string, public status = 0) {
    super(message);
  }
}

type Method = "GET" | "POST";

function request<T>(path: string, method: Method = "GET"): Promise<T> {
  return new Promise((resolve, reject) => {
    uni.request({
      url: BASE + path,
      method,
      timeout: 15000,
      success: (res) => {
        const data = res.data as { code?: string; message?: string };
        if (res.statusCode >= 400) {
          reject(new ApiError(data?.code || "UNKNOWN", data?.message || "报告服务没有正常响应", res.statusCode));
          return;
        }
        resolve(res.data as T);
      },
      fail: () => reject(new ApiError("NETWORK", "连接不上报告服务，请检查网络后重试")),
    });
  });
}

export type ArchiveItem = {
  id: string;
  symbol: string;
  status: string;
  openingFillId: string;
  closingFillId: string;
  cutoffAt: string;
  realizedMills: number | null;
  sessionId: string;
  startAt: string;
};

export type ReportFill = {
  id: string;
  side: string;
  quantity: number;
  barEndAt: string;
  priceMills: number;
  amountMills?: number;
};

export type ReportDetail = ArchiveItem & {
  cutoffSeq: number;
  plan: { reason: string | null; targetWeightBps: number | null; holdingBars: number | null } | null;
  metrics: {
    holdingBars: number;
    spentMills: number;
    realizedMills: number;
    returnBps: number;
    entryWeightBps: number;
    deviationBps: number | null;
    lowAt: string;
    lowCloseMills: number;
    lowUnrealizedMills: number;
    path: { at: string; pnlMills: number }[];
    trial: { plannedQty: number | null; plannedRealizedMills: number | null } | null;
    trialReason: string | null;
  } | null;
  evidence: {
    id: string;
    fill: ReportFill;
    decisionAt: string;
    remainingQuantity: number;
    remainingCostMills: number;
  }[];
  content: { findings: { code: string; topic: string; text: string; evidenceIds: string[] }[] } | null;
  limitations: string[];
  failureCode: string | null;
  retryable: boolean;
};

export type FillContext = {
  sessionId: string;
  fillId: string;
  symbol: string;
  decisionAt: string;
  anchorAt: string;
  bars: { at: string; openMills: number; highMills: number; lowMills: number; closeMills: number }[];
};

export type Profile = {
  id: string;
  kind: string;
  sessionCount: number;
  reportCount: number;
  latestReport: ArchiveItem | null;
};

export type SessionCard = {
  id: string;
  startAt: string;
  currentAt: string;
  status: string;
  version: number;
  reportCount: number;
  updatedAt: string;
};

export type ReportQuery = {
  cursor?: string;
  symbol?: string;
  status?: string;
};

function query(params: ReportQuery) {
  const parts = Object.entries(params)
    .filter(([, value]) => value)
    .map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(String(value)));
  return parts.length ? "?" + parts.join("&") : "";
}

export const api = {
  listReports: (params: ReportQuery = {}) =>
    request<{ items: ArchiveItem[]; nextCursor: string | null }>("/reports" + query(params)),
  getReport: (id: string) => request<ReportDetail>("/reports/" + encodeURIComponent(id)),
  getContext: (sessionId: string, fillId: string) =>
    request<FillContext>(`/replay/sessions/${encodeURIComponent(sessionId)}/fills/${encodeURIComponent(fillId)}/context`),
  getProfile: () => request<Profile>("/me"),
  listSessions: () => request<{ items: SessionCard[]; nextCursor: string | null }>("/replay/sessions"),
};
