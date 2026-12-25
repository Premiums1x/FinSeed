/**
 * 仅开发期：自由投资的历史样本模拟。
 * 行情来自 market-lab 中一段约一分钟的真实快照，账户与撮合只在 Node 进程内，
 * 与历史回放互不引用。生产构建不会包含本文件。
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import type { Plugin } from "vite";
import type { CashEntry, InvestFill, InvestOrder, InvestQuote, InvestState } from "../src/lib/invest-types";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SAMPLE = path.join(ROOT, "market-lab/intraday/quotes-20261223-100730.csv");
/** 模拟记录独立存放，重启开发服务后仍可继续 */
const STORE = path.resolve(import.meta.dirname, "../node_modules/.cache/finseed-invest-demo.json");
const PRINCIPAL = 100_000_000;
/** 进入前先展示前 4 次报价，进入后从这里继续，不会先看到后面的价格 */
const OPENING = 3;
/** 源时间落后采集时间超过此值即视为过期，不能成交 */
const STALE_MS = 15_000;
const META = [
  { symbol: "600519", name: "贵州茅台", kind: "STOCK", unit: "股", digits: 2 },
  { symbol: "510300", name: "沪深300ETF", kind: "ETF", unit: "份", digits: 3 },
] as const;

type Row = Omit<InvestQuote, "samples" | "name" | "kind" | "unit" | "digits"> & { receivedAt: string };
type Session = {
  id: string; version: number; frame: number; cash: number; realized: number;
  pos: Record<string, { qty: number; cost: number }>;
  orders: InvestOrder[]; fills: InvestFill[]; ledger: CashEntry[]; history: { at: string; totalMills: number }[];
  replies: [string, string][];
};

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const mills = (text: string) => {
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  const [a, b = ""] = text.split(".");
  return Number(a) * 1000 + Number(b.padEnd(3, "0"));
};

/** 按采集轮次分组。某只标的缺价或过期只影响它自己。 */
export function readFrames(csv: string): Map<string, Row>[] {
  const frames = new Map<string, Map<string, Row>>();
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [receivedAt, , symbol, sourceTime, last, prev, open, high, low, volume, bid, ask] = line.split(",");
    const lastMills = mills(last), previousCloseMills = mills(prev), openMills = mills(open), highMills = mills(high), lowMills = mills(low);
    const complete = lastMills && previousCloseMills && openMills && highMills && lowMills;
    const lag = Date.parse(receivedAt) - Date.parse(sourceTime);
    const frame = frames.get(receivedAt) ?? new Map<string, Row>();
    frames.set(receivedAt, frame);
    frame.set(symbol, {
      id: `${symbol}@${sourceTime}`, symbol, sourceTime, receivedAt,
      status: !complete ? "MISSING" : lag >= 0 && lag <= STALE_MS ? "VALID" : "STALE",
      lastMills: lastMills ?? 0, previousCloseMills: previousCloseMills ?? 0, openMills: openMills ?? 0, highMills: highMills ?? 0, lowMills: lowMills ?? 0,
      bidMills: mills(bid), askMills: mills(ask), volumeLots: Number(volume),
    });
  }
  return [...frames.values()];
}

export function investDevServer(): Plugin {
  return {
    name: "finseed-invest-dev",
    apply: "serve",
    configureServer(server) {
      let frames: Map<string, Row>[] = [];
      try {
        frames = readFrames(fs.readFileSync(SAMPLE, "utf8"));
      } catch {
        server.config.logger.warn("[finseed] 没有找到自由投资行情样本，页面会显示行情不可用");
      }
      const sessions = new Map<string, Session>();
      try {
        for (const s of JSON.parse(fs.readFileSync(STORE, "utf8")) as Session[]) sessions.set(s.id, s);
      } catch { /* 首次运行没有记录 */ }
      const save = () => {
        fs.mkdirSync(path.dirname(STORE), { recursive: true });
        fs.writeFileSync(STORE, JSON.stringify([...sessions.values()].slice(-20)));
      };
      const last = frames.length - 1;
      const received = (f: number) => [...frames[f].values()][0].receivedAt;
      const price = (s: Session, symbol: string) => frames[s.frame].get(symbol)?.lastMills ?? 0;
      const valueOf = (s: Session) => Object.entries(s.pos).reduce((sum, [k, p]) => sum + p.qty * price(s, k), 0);

      const view = (s: Session | null): InvestState => {
        if (last < OPENING) return { market: { mode: "SAMPLE", status: "UNAVAILABLE", source: "腾讯行情", receivedAt: null, range: null, progress: null, quotes: [] }, account: null };
        const f = s?.frame ?? OPENING;
        const times = frames.flatMap((x) => [...x.values()].map((r) => r.sourceTime)).sort();
        const quotes = META.flatMap((meta): InvestQuote[] => {
          const row = frames[f].get(meta.symbol);
          if (!row) return [];
          const { receivedAt: _, ...rest } = row;
          const samples = frames.slice(0, f + 1).flatMap((x) => {
            const r = x.get(meta.symbol);
            return r && r.status === "VALID" ? [{ at: r.sourceTime, lastMills: r.lastMills, volumeLots: r.volumeLots }] : [];
          });
          return [{ ...rest, ...meta, samples }];
        });
        const market: InvestState["market"] = {
          mode: "SAMPLE", source: "腾讯行情", status: !s ? "READONLY" : f >= last ? "ENDED" : "OPEN",
          receivedAt: received(f), range: { from: times[0], to: times.at(-1)! }, progress: { read: f + 1, total: frames.length }, quotes,
        };
        if (!s) return { market, account: null };
        const value = valueOf(s);
        const cost = Object.values(s.pos).reduce((sum, p) => sum + p.cost, 0);
        return {
          market,
          account: {
            id: s.id, version: s.version, initialMills: PRINCIPAL, cashMills: s.cash, marketValueMills: value, totalMills: s.cash + value,
            realizedMills: s.realized, unrealizedMills: value - cost, pnlMills: s.cash + value - PRINCIPAL,
            positions: META.flatMap(({ symbol }) => {
              const p = s.pos[symbol];
              if (!p?.qty) return [];
              const v = p.qty * price(s, symbol);
              return [{ symbol, quantity: p.qty, costMills: p.cost, marketValueMills: v, unrealizedMills: v - p.cost }];
            }),
            orders: [...s.orders].reverse(), fills: [...s.fills].reverse(), ledger: [...s.ledger].reverse(), history: s.history,
          },
        };
      };

      const fresh = (id: string, version: number): Session => ({
        id, version, frame: OPENING, cash: PRINCIPAL, realized: 0, pos: {}, orders: [], fills: [],
        ledger: [{ id: `${id}-c0`, type: "INITIAL", amountMills: PRINCIPAL, balanceMills: PRINCIPAL, at: received(OPENING), fillId: null }],
        history: [{ at: received(OPENING), totalMills: PRINCIPAL }], replies: [],
      });

      const trade = (s: Session, body: any) => {
        const meta = META.find((m) => m.symbol === body.symbol);
        const { side, quantity } = body;
        if (!meta) throw new HttpError(422, "UNKNOWN_SYMBOL", "暂不支持这只标的");
        if (side !== "BUY" && side !== "SELL") throw new HttpError(422, "INVALID_INPUT", "买卖方向不正确");
        if (!Number.isSafeInteger(quantity) || quantity < 1) throw new HttpError(422, "INVALID_QUANTITY", "请输入有效的整数数量");
        if (s.frame >= last) throw new HttpError(409, "SAMPLE_ENDED", "样本已读完，不能再交易");
        const q = frames[s.frame].get(meta.symbol);
        if (!q || q.status === "MISSING") throw new HttpError(409, "QUOTE_MISSING", "没有有效报价，暂时不能交易");
        if (q.status === "STALE") throw new HttpError(409, "QUOTE_STALE", "报价已过期，暂时不能交易");
        if (body.quoteId !== q.id) throw new HttpError(409, "QUOTE_CHANGED", "报价变了，请重新核对");
        const p = (s.pos[meta.symbol] ??= { qty: 0, cost: 0 });
        const amount = q.lastMills * quantity;
        if (side === "BUY" && amount > s.cash) throw new HttpError(422, "INSUFFICIENT_CASH", "可用现金不足");
        if (side === "SELL" && quantity > p.qty) throw new HttpError(422, "INSUFFICIENT_POSITION", p.qty ? "超过了持有数量" : "还没有持有，不能卖出");
        const before = s.cash;
        let realized: number | null = null;
        if (side === "BUY") {
          p.qty += quantity;
          p.cost += amount;
          s.cash -= amount;
        } else {
          // 部分卖出按比例四舍五入分摊成本，清仓时结清余下成本
          const basis = quantity === p.qty ? p.cost : Math.round((p.cost * quantity) / p.qty);
          p.qty -= quantity;
          p.cost -= basis;
          s.cash += amount;
          realized = amount - basis;
          s.realized += realized;
        }
        const n = s.fills.length + 1;
        const fillId = `${s.id}-f${n}`, orderId = `${s.id}-o${n}`;
        s.orders.push({ id: orderId, symbol: meta.symbol, side, quantity, status: "FILLED", quoteTime: q.sourceTime, fillId });
        s.fills.push({ id: fillId, orderId, symbol: meta.symbol, side, quantity, priceMills: q.lastMills, amountMills: amount, quoteTime: q.sourceTime, realizedMills: realized, cashBeforeMills: before, cashAfterMills: s.cash });
        s.ledger.push({ id: `${s.id}-c${n}`, type: side, amountMills: s.cash - before, balanceMills: s.cash, at: q.sourceTime, fillId });
      };

      const readBody = async (req: IncomingMessage) => {
        let text = "";
        for await (const chunk of req) text += chunk;
        try {
          return JSON.parse(text || "{}");
        } catch {
          throw new HttpError(422, "INVALID_INPUT", "请求格式不正确");
        }
      };

      const route = async (req: IncomingMessage) => {
        const [root, id, action] = (req.url ?? "").split("?")[0].split("/").filter(Boolean);
        const post = req.method === "POST";
        if (root === "market" && !post) return view(null);
        if (root !== "accounts") throw new HttpError(404, "NOT_FOUND", "接口不存在");
        if (!id && post) {
          const { commandId } = await readBody(req);
          if (last < OPENING) throw new HttpError(503, "MARKET_DATA_UNAVAILABLE", "行情样本不可用");
          if (typeof commandId !== "string" || !/^[\w.-]{8,80}$/.test(commandId)) throw new HttpError(422, "INVALID_INPUT", "缺少操作编号");
          // 开户命令直接作为去重依据，重试返回同一个账户
          const known = [...sessions.values()].find((x) => x.replies[0]?.[0] === commandId);
          if (known) return view(known);
          const s = fresh(randomUUID(), 0);
          s.replies.push([commandId, "open"]);
          sessions.set(s.id, s);
          save();
          return view(s);
        }
        const s = sessions.get(id ?? "");
        if (!s) throw new HttpError(404, "NOT_FOUND", "模拟记录已失效");
        if (!post && !action) return view(s);
        if (!post || !["next", "orders", "reset"].includes(action)) throw new HttpError(404, "NOT_FOUND", "接口不存在");
        const body = await readBody(req);
        const key = JSON.stringify([action, body]);
        const seen = s.replies.find(([c]) => c === body.commandId);
        if (seen) {
          if (seen[1] !== key) throw new HttpError(409, "COMMAND_CONFLICT", "重复的操作编号");
          return view(s); // 已执行过，返回当前状态，不重复记账
        }
        if (!body.commandId) throw new HttpError(422, "INVALID_INPUT", "缺少操作编号");
        if (body.expectedVersion !== s.version) throw new HttpError(409, "VERSION_CONFLICT", "账户状态已更新，请重新核对");
        if (action === "orders") trade(s, body);
        else if (action === "reset") Object.assign(s, fresh(s.id, s.version), { replies: s.replies });
        else {
          if (s.frame >= last) throw new HttpError(409, "SAMPLE_ENDED", "样本已读完");
          s.frame++;
          s.history.push({ at: received(s.frame), totalMills: s.cash + valueOf(s) });
        }
        s.version++;
        s.replies.push([body.commandId, key]);
        if (s.replies.length > 60) s.replies.splice(1, 1);
        save();
        return view(s);
      };

      server.middlewares.use("/api/invest", async (req, res) => {
        res.setHeader("content-type", "application/json; charset=utf-8");
        try {
          res.end(JSON.stringify(await route(req)));
        } catch (e) {
          const err = e instanceof HttpError ? e : new HttpError(500, "INTERNAL", "行情服务出错");
          if (!(e instanceof HttpError)) server.config.logger.error(String(e));
          res.statusCode = err.status;
          res.end(JSON.stringify({ code: err.code, message: err.message }));
        }
      });
    },
  };
}
