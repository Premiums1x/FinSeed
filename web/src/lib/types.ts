/** 字段与 docs/replay-api.md 一致。金额单位均为千分之一元整数。 */
export type Instrument = { symbol: string; name: string; unit: "股" | "份" };
export type Bar = { at: string; openMills: number; highMills: number; lowMills: number; closeMills: number; volume: number };
export type Position = { symbol: string; quantity: number; costMills: number; marketValueMills: number; unrealizedMills: number };

/** 下单时记录的计划与下单前已知信息，随成交回读；无记录为 null。 */
export type RecordedPlan = {
  reason: string | null;
  targetWeightBps: number | null;
  holdingBars: number | null;
  decisionVersion: number;
  decisionSeq: number;
  decisionAt: string;
  decisionCloseMills: number;
};

export type Fill = {
  id: string; symbol: string; side: "BUY" | "SELL"; quantity: number; barEndAt: string;
  priceMills: number; amountMills: number; realizedMills: number | null; cashAfterMills: number;
  plan: RecordedPlan | null;
};
export type Quote = Instrument & { previousCloseMills: number | null; bars: Bar[] };
export type Snapshot = {
  id: string; datasetId: string; rulesVersion: string; version: number; startAt: string; currentAt: string;
  status: "ACTIVE" | "FINISHED"; hasNextDay: boolean;
  account: {
    initialMills: number; cashMills: number; marketValueMills: number; totalMills: number;
    realizedMills: number; unrealizedMills: number; pnlMills: number;
  };
  positions: Position[];
  quotes: Quote[];
};

export type EquityPoint = {
  at: string; pnlMills: number; totalMills: number; cashMills: number; closesMills: Record<string, number>;
};

export type OrderResult = { status: "FILLED" | "REJECTED"; reason: string | null; fill: Fill | null; snapshot: Snapshot };

/** 计划来源：服务端按成交回读，或仅开发服务的本机记录。 */
export type PlanSource = "server" | "local";
/** 界面使用的计划：仓位按百分数保存（3 成即 30），来源标清。 */
export type Plan = {
  targetPct: number | null;
  reason: string;
  holdingBars: number | null;
  decisionCloseMills: number;
  source: PlanSource;
};
/** 表单提交的意图，接口单位在请求边界换算。 */
export type PlanIntent = { targetPct: number | null; reason: string; holdingBars: number | null };

/** 同一标的从首次建仓到归零，按清仓成交 ID 定位。 */
export type Round = {
  buy: Fill; sell: Fill; plan: Plan | null; fills: Fill[];
  otherBuys: Fill[]; // 持有期间需为其他标的保留的买单
  bought: number; spentMills: number; realizedMills: number;
};
