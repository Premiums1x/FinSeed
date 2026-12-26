/** 自由投资的前端数据形状。金额与价格均为千分之一元整数，时间为带时区的 ISO 字符串。 */
export type InvestQuote = {
  /** 每次报价唯一，下单时带回，用于判断确认前价格是否变化 */
  id: string;
  symbol: string; name: string; kind: "STOCK" | "ETF"; unit: "股" | "份"; digits: 2 | 3;
  status: "VALID" | "STALE" | "MISSING";
  lastMills: number; previousCloseMills: number; openMills: number; highMills: number; lowMills: number;
  bidMills: number | null; askMills: number | null;
  /** 当日累计成交，单位为手 */
  volumeLots: number;
  sourceTime: string;
  /** 已读取的采样点，不含之后的报价 */
  samples: { at: string; lastMills: number; volumeLots: number }[];
};
export type Market = {
  mode: "SAMPLE" | "LIVE";
  /** 只有 OPEN 可以交易。其余状态一律只读。 */
  status: "OPEN" | "READONLY" | "ENDED" | "CLOSED" | "UNAVAILABLE";
  source: string;
  receivedAt: string | null;
  /** 图表横轴范围。样本模式为整段采样的起止时间 */
  range: { from: string; to: string } | null;
  progress: { read: number; total: number } | null;
  quotes: InvestQuote[];
};
export type Holding = {
  symbol: string; quantity: number; costMills: number; marketValueMills: number; unrealizedMills: number;
};
export type InvestOrder = {
  id: string; symbol: string; side: "BUY" | "SELL"; quantity: number; status: "FILLED"; quoteTime: string; fillId: string;
};
export type InvestFill = {
  id: string; orderId: string; symbol: string; side: "BUY" | "SELL"; quantity: number; priceMills: number; amountMills: number;
  quoteTime: string; realizedMills: number | null; cashBeforeMills: number; cashAfterMills: number;
};
export type CashEntry = {
  id: string; type: "INITIAL" | "BUY" | "SELL"; amountMills: number; balanceMills: number; at: string; fillId: string | null;
};
export type InvestAccount = {
  id: string; version: number;
  initialMills: number; cashMills: number; marketValueMills: number; totalMills: number;
  realizedMills: number; unrealizedMills: number; pnlMills: number;
  positions: Holding[];
  /** 以下明细均为倒序 */
  orders: InvestOrder[]; fills: InvestFill[]; ledger: CashEntry[];
  /** 每次读取报价后的总资产，升序 */
  history: { at: string; totalMills: number }[];
};
/** account 为 null 表示尚未进入模拟，只能看行情 */
export type InvestState = {
  market: Market;
  account: InvestAccount | null;
  /** FastAPI 下单回执。重发时原成交可能已随账户重置归档。 */
  executedFillId?: string | null;
};
