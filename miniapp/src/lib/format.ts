export const yuan = (mills: number | null | undefined, sign = false) => {
  if (mills === null || mills === undefined) return "—";
  const n = mills / 1000;
  const text = Math.abs(n).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n < 0 ? "−" : sign && n > 0 ? "+" : "") + text;
};

export const price = (mills: number | null | undefined) => {
  if (mills === null || mills === undefined) return "—";
  return (mills / 1000).toFixed(2);
};

export const nameOf = (symbol: string) => (symbol === "510300" ? "沪深300ETF" : "贵州茅台");
export const unitOf = (symbol: string) => (symbol === "510300" ? "份" : "股");

const WEEK = "日一二三四五六";

export const parts = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2})/.exec(value);
  if (!match) return { date: value, time: "", y: 0, m: 0, d: 0, short: value, weekday: "", half: "" };
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const time = match[4];
  const w = WEEK[new Date(y, m - 1, d).getDay()];
  return {
    date: `${match[1]}-${match[2]}-${match[3]}`,
    time,
    y,
    m,
    d,
    short: `${m}月${d}日`,
    weekday: `星期${w}`,
    half: Number(time.slice(0, 2)) < 12 ? "上午" : "下午",
  };
};

export const minute = (value: string) => {
  const p = parts(value);
  return p.time ? `${p.date} ${p.time}` : value;
};

export const stamp = (value: string) => {
  const p = parts(value);
  return p.time ? `${p.short} ${p.time}` : value;
};

export const toneClass = (value: number | null | undefined) => {
  if (value === null || value === undefined || value === 0) return "";
  return value > 0 ? "up" : "down";
};

export const chengFromBps = (bps: number) => String(Number((bps / 1000).toFixed(1)));
export const bpsText = (bps: number) => (bps / 100).toFixed(2) + "%";

export const STATUS: Record<string, string> = {
  PENDING: "排队中",
  PROCESSING: "生成中",
  READY: "已完成",
  DEGRADED: "仅数值",
  FAILED: "核算失败",
};

export const STATUS_HINT: Record<string, string> = {
  PENDING: "报告已经提交，还没有开始处理。",
  PROCESSING: "后台正在处理，数值算好后会先显示。",
  READY: "数值、成交证据和 AI 分析都已生成。",
  DEGRADED: "数值和成交证据可用，AI 分析没有生成。",
  FAILED: "这份报告的核算没有通过。",
};

export const FAILURE: Record<string, { title: string; detail: string }> = {
  MODEL_DISABLED: { title: "这次没有生成 AI 分析", detail: "当前没有启用分析模型，报告只核对了数值和成交证据。" },
  HISTORICAL: { title: "这是旧局补建的报告", detail: "旧局只补做数值核算，不生成 AI 分析。" },
  PROVIDER_AUTH: { title: "分析模型没有通过验证", detail: "模型服务的授权有问题，AI 分析暂时不可用。数值和成交证据不受影响。" },
  PROVIDER_BALANCE: { title: "分析模型余额不足", detail: "模型服务余额不够，AI 分析暂时不可用。数值和成交证据不受影响。" },
  PROVIDER_UNAVAILABLE: { title: "分析模型暂时连不上", detail: "模型服务超时或不可用，数值和成交证据不受影响。" },
  INVALID_EXPLANATION: { title: "AI 分析没有通过校验", detail: "模型给出的解释和成交记录对不上，已经隐藏。数值和成交证据不受影响。" },
  CALCULATION_FAILED: { title: "数值核算没有通过", detail: "这一轮的盈亏没有通过核对，所以不展示任何数字。" },
  LEASE_EXHAUSTED: { title: "报告任务多次尝试仍未完成", detail: "后台连续领取后还是没算完。" },
  MARKET_DATA_UNAVAILABLE: { title: "行情数据不完整", detail: "这段时间的行情读不到，暂时无法展示这段证据。" },
};

export const TRIAL_REASON: Record<string, string> = {
  MULTIPLE_FILLS: "这一轮有分批买卖，只改首次买入数量会让后面的成交对不上，所以不提供数量试算。",
  NO_TARGET: "首次买入没有记录计划仓位，没有可以对照的计划数量。",
  ZERO_QUANTITY: "计划仓位按当时的资金买不到 1 个单位，所以不显示计划收益。",
};

export const isPolling = (status: string) => status === "PENDING" || status === "PROCESSING";
