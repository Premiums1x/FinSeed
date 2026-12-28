const BASE = "http://127.0.0.1:8000/api/v1";

export class ApiError extends Error {
  constructor(public code: string, message: string, public status = 0) {
    super(message);
  }
}

type Method = "GET" | "POST";

function request<T>(path: string, method: Method = "GET", body?: object): Promise<T> {
  return new Promise((resolve, reject) => {
    uni.request({
      url: BASE + path,
      method,
      data: body,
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

export const newCommand = () => `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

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

export type ReplayBar = { at: string; openMills: number; highMills: number; lowMills: number; closeMills: number; volume: number };
export type ReplayQuote = { symbol: string; name: string; unit: string; previousCloseMills: number | null; bars: ReplayBar[] };
export type ReplayPosition = { symbol: string; quantity: number; costMills: number; marketValueMills: number; unrealizedMills: number };
export type ReplaySnapshot = {
  id: string;
  datasetId: string;
  version: number;
  startAt: string;
  currentAt: string;
  status: "ACTIVE" | "FINISHED";
  hasNextDay: boolean;
  account: { initialMills: number; cashMills: number; marketValueMills: number; totalMills: number; realizedMills: number; unrealizedMills: number; pnlMills: number };
  positions: ReplayPosition[];
  quotes: ReplayQuote[];
};
export type ReplayFill = {
  id: string;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  barEndAt: string;
  priceMills: number;
  amountMills: number;
  realizedMills: number | null;
};
export type ReplayOptions = { datasetId: string; starts: string[]; defaultStartAt: string; symbols: { symbol: string; name: string; unit: string }[] };
export type OrderResult = { status: "FILLED" | "REJECTED"; reason: string | null; fill: ReplayFill | null; snapshot: ReplaySnapshot };

export type InvestQuote = {
  id: string;
  symbol: string;
  name: string;
  kind: "STOCK" | "ETF";
  unit: "股" | "份";
  status: string;
  lastMills: number;
  previousCloseMills: number;
  openMills: number;
  highMills: number;
  lowMills: number;
};
export type InvestAccount = {
  id: string;
  version: number;
  cashMills: number;
  totalMills: number;
  pnlMills: number;
  positions: { symbol: string; quantity: number; marketValueMills: number; unrealizedMills: number }[];
  fills: { id: string; symbol: string; side: string; quantity: number; priceMills: number; amountMills: number; realizedMills: number | null }[];
};
export type InvestState = {
  market: { mode: string; status: string; quotes: InvestQuote[]; progress: { read: number; total: number } | null };
  account: InvestAccount | null;
};

export const api = {
  listReports: (params: ReportQuery = {}) =>
    request<{ items: ArchiveItem[]; nextCursor: string | null }>("/reports" + query(params)),
  getReport: (id: string) => request<ReportDetail>("/reports/" + encodeURIComponent(id)),
  getContext: (sessionId: string, fillId: string) =>
    request<FillContext>(`/replay/sessions/${encodeURIComponent(sessionId)}/fills/${encodeURIComponent(fillId)}/context`),
  getProfile: () => request<Profile>("/me"),
  listSessions: () => request<{ items: SessionCard[]; nextCursor: string | null }>("/replay/sessions"),
  replayOptions: () => request<ReplayOptions>("/replay/options"),
  createSession: (datasetId: string, startAt: string, commandId: string) =>
    request<ReplaySnapshot>("/replay/sessions", "POST", { commandId, datasetId, startAt }),
  getSession: (id: string) => request<ReplaySnapshot>("/replay/sessions/" + encodeURIComponent(id)),
  getFills: (id: string) => request<{ version: number; items: ReplayFill[] }>("/replay/sessions/" + encodeURIComponent(id) + "/fills"),
  advance: (id: string, expectedVersion: number, mode: "BAR" | "NEXT_DAY", commandId: string) =>
    request<ReplaySnapshot>("/replay/sessions/" + encodeURIComponent(id) + "/advance", "POST", { commandId, expectedVersion, mode }),
  order: (id: string, body: { commandId: string; expectedVersion: number; symbol: string; side: "BUY" | "SELL"; quantity: number; plan?: { reason: string | null; targetWeightBps: number | null; holdingBars: number | null } }) =>
    request<OrderResult>("/replay/sessions/" + encodeURIComponent(id) + "/orders", "POST", body),
  investMarket: () => request<InvestState>("/invest/market"),
  investAccount: (id: string) => request<InvestState>("/invest/accounts/" + encodeURIComponent(id)),
  investOpen: (commandId: string) => request<InvestState>("/invest/accounts", "POST", { commandId }),
  investNext: (id: string, expectedVersion: number, commandId: string) =>
    request<InvestState>("/invest/accounts/" + encodeURIComponent(id) + "/next", "POST", { commandId, expectedVersion }),
  investOrder: (id: string, body: { commandId: string; expectedVersion: number; symbol: string; side: "BUY" | "SELL"; quantity: number; quoteId: string }) =>
    request<InvestState>("/invest/accounts/" + encodeURIComponent(id) + "/orders", "POST", body),
};
