/**
 * 仅开发期：在 Vite dev server 内实现 docs/replay-api.md 的端点。
 * 完整行情与模拟引擎只存在于 Node 进程，浏览器只收到已揭示的部分，
 * 生产构建不会包含本文件。
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import vm from "node:vm";
import type { Plugin } from "vite";
import type { Bar, Fill, Snapshot } from "../src/lib/types";

type Row = [string, number[], number[]];
type Trade = { i: number; asset: number; side: "buy" | "sell"; qty: number; price: number; amount: number; profit: number | null; cash: number };
type Engine = {
  account: { i: number; start: number; principal: number; cash: number; realized: number; pos: { qty: number; cost: number }[]; trades: Trade[] };
  totals(): { value: number; total: number; open: number; pnl: number };
  advance(n?: number): void;
  order(asset: number, side: "buy" | "sell", qty: number): Trade;
  equity(): number[];
};
type Session = { id: string; version: number; sim: Engine; replies: Map<string, { key: string; body: unknown }> };

const ROOT = path.resolve(import.meta.dirname, "../..");
const DATASET = "intraday-5m-dev";
const WINDOW = 164;
const SYMBOLS = [
  { symbol: "600519", name: "贵州茅台", unit: "股" as const },
  { symbol: "510300", name: "沪深300ETF", unit: "份" as const },
];

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

function readCsv(symbol: string): [string, number[]][] {
  const file = path.join(ROOT, "market-lab/intraday", `${symbol}-replay-5m.csv`);
  return fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1).map((line) => {
    const [at, ...raw] = line.split(",");
    // 价格固定三位小数，去掉小数点即为千分之一元整数
    return [at, [...raw.slice(0, 4).map((x) => Number(x.replace(".", ""))), Number(raw[4])]];
  });
}

function load() {
  const [a, b] = SYMBOLS.map((s) => readCsv(s.symbol));
  const rows: Row[] = a.map(([at, v], i) => {
    if (b[i]?.[0] !== at) throw new Error(`样本时间未对齐：${at}`);
    return [at, v, b[i][1]];
  });
  const source = fs.readFileSync(path.join(ROOT, "replay/engine.js"), "utf8");
  const create = vm.runInNewContext(`${source}\ncreateReplay`) as (rows: Row[], start: number) => Engine;
  return { rows, create };
}

const readBody = async (req: IncomingMessage) => {
  let text = "";
  for await (const chunk of req) text += chunk;
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new HttpError(422, "INVALID_INPUT", "请求格式不正确");
  }
};

export function replayDevServer(): Plugin {
  return {
    name: "finseed-replay-dev",
    apply: "serve",
    configureServer(server) {
      const { rows, create } = load();
      const sessions = new Map<string, Session>();
      const created = new Map<string, string>(); // 开局命令去重，原键重试返回同一局
      const day = (i: number) => rows[i][0].slice(0, 10);

      const snapshot = (s: Session): Snapshot => {
        const { account } = s.sim;
        const t = s.sim.totals();
        const i = account.i;
        let first = i;
        while (first > 0 && day(first - 1) === day(i)) first--;
        return {
          id: s.id, datasetId: DATASET, rulesVersion: "demo-1", version: s.version,
          startAt: rows[account.start][0], currentAt: rows[i][0],
          status: i >= rows.length - 1 ? "FINISHED" : "ACTIVE",
          hasNextDay: day(i) !== day(rows.length - 1),
          account: {
            initialMills: account.principal, cashMills: account.cash, marketValueMills: t.value,
            totalMills: t.total, realizedMills: account.realized, unrealizedMills: t.open, pnlMills: t.pnl,
          },
          positions: account.pos.flatMap((p, a) => {
            if (!p.qty) return [];
            const value = p.qty * rows[i][a === 0 ? 1 : 2][3];
            return [{ symbol: SYMBOLS[a].symbol, quantity: p.qty, costMills: p.cost, marketValueMills: value, unrealizedMills: value - p.cost }];
          }),
          quotes: SYMBOLS.map((meta, a) => ({
            ...meta,
            previousCloseMills: first > 0 ? rows[first - 1][a === 0 ? 1 : 2][3] : null,
            bars: rows.slice(Math.max(0, i + 1 - WINDOW), i + 1).map((r): Bar => {
              const [openMills, highMills, lowMills, closeMills, volume] = r[a === 0 ? 1 : 2];
              return { at: r[0], openMills, highMills, lowMills, closeMills, volume };
            }),
          })),
        };
      };

      const toFill = (s: Session, t: Trade, n: number): Fill => ({
        id: `${s.id}-${n + 1}`, symbol: SYMBOLS[t.asset].symbol, side: t.side === "buy" ? "BUY" : "SELL",
        quantity: t.qty, barEndAt: rows[t.i][0], priceMills: t.price, amountMills: t.amount,
        realizedMills: t.profit, cashAfterMills: t.cash,
        plan: null, // 开发服务不保存计划，界面用本机记录并标清来源
      });

      const placeOrder = (s: Session, body: { symbol: string; side: string; quantity: number }) => {
        const asset = SYMBOLS.findIndex((x) => x.symbol === body.symbol);
        if (asset < 0) throw new HttpError(422, "UNKNOWN_SYMBOL", "暂不支持该标的");
        if (!Number.isSafeInteger(body.quantity) || body.quantity < 1) throw new HttpError(422, "INVALID_QUANTITY", "请输入有效的整数数量");
        if (body.side !== "BUY" && body.side !== "SELL") throw new HttpError(422, "INVALID_INPUT", "买卖方向不正确");
        const { account } = s.sim;
        const close = rows[account.i][asset === 0 ? 1 : 2][3];
        if (body.side === "BUY" && body.quantity > Math.floor(account.cash / close)) throw new HttpError(422, "INSUFFICIENT_CASH", "可用资金不足，请减少数量");
        if (body.side === "SELL" && body.quantity > account.pos[asset].qty) throw new HttpError(422, "INSUFFICIENT_POSITION", "可卖数量不足");
        const before = account.trades.length;
        try {
          s.sim.order(asset, body.side === "BUY" ? "buy" : "sell", body.quantity);
        } catch {
          // 预检已通过，此处只可能是下一根跳空导致资金不足，时间已前进
          s.version++;
          return { status: "REJECTED", reason: "GAP_INSUFFICIENT_CASH", fill: null, snapshot: snapshot(s) };
        }
        s.version++;
        return { status: "FILLED", reason: null, fill: toFill(s, account.trades[before], before), snapshot: snapshot(s) };
      };

      const command = (s: Session, action: string, body: any) => {
        const key = JSON.stringify([action, body]);
        const seen = s.replies.get(body.commandId);
        if (seen) {
          if (seen.key !== key) throw new HttpError(409, "COMMAND_CONFLICT", "重复的操作编号");
          return seen.body;
        }
        if (!body.commandId || !Number.isInteger(body.expectedVersion)) throw new HttpError(422, "INVALID_INPUT", "缺少操作编号或版本");
        if (body.expectedVersion !== s.version) throw new HttpError(409, "VERSION_CONFLICT", "回放状态已更新，请重试");
        const i = s.sim.account.i;
        if (i >= rows.length - 1) throw new HttpError(409, "SESSION_FINISHED", "这段历史行情已播放完毕");
        let reply: unknown;
        if (action === "orders") reply = placeOrder(s, body);
        else {
          let n = 1;
          if (body.mode === "NEXT_DAY") {
            while (i + n < rows.length && day(i + n) === day(i)) n++;
            if (i + n >= rows.length) throw new HttpError(409, "NO_NEXT_DAY", "没有下一个交易日了");
          } else if (body.mode !== "BAR") throw new HttpError(422, "INVALID_INPUT", "推进方式不正确");
          s.sim.advance(n);
          s.version++;
          reply = snapshot(s);
        }
        s.replies.set(body.commandId, { key, body: reply });
        if (s.replies.size > 50) s.replies.delete(s.replies.keys().next().value!);
        return reply;
      };

      const starts = rows.filter((r) => r[0].endsWith("11:00")).map((r) => r[0]);
      const route = async (req: IncomingMessage) => {
        const [root, id, action] = (req.url ?? "").split("?")[0].split("/").filter(Boolean);
        const post = req.method === "POST";
        if (root === "options" && !post) return { datasetId: DATASET, starts, defaultStartAt: "2026-07-22 11:00", symbols: SYMBOLS };
        // 契约外的只读补充：开局前预览。只含起点及以前的 K 线，与开局后第一眼看到的一致
        if (root === "preview" && !post) {
          const startAt = new URL(req.url ?? "", "http://local").searchParams.get("startAt") ?? "";
          if (!starts.includes(startAt)) throw new HttpError(422, "INVALID_START", "起点不可用");
          const sim = create(rows, rows.findIndex((r) => r[0] === startAt));
          return { startAt, quotes: snapshot({ id: "preview", version: 0, sim, replies: new Map() }).quotes };
        }
        if (root !== "sessions") throw new HttpError(404, "NOT_FOUND", "接口不存在");
        if (!id && post) {
          const body = await readBody(req);
          const before = sessions.get(created.get(body.commandId) ?? "");
          if (before) return snapshot(before);
          if (!starts.includes(body.startAt)) throw new HttpError(422, "INVALID_START", "起点不可用");
          const s: Session = { id: randomUUID(), version: 0, sim: create(rows, rows.findIndex((r) => r[0] === body.startAt)), replies: new Map() };
          sessions.set(s.id, s);
          if (body.commandId) created.set(body.commandId, s.id);
          return snapshot(s);
        }
        const s = sessions.get(id);
        if (!s) throw new HttpError(404, "NOT_FOUND", "这一局已失效");
        if (post && (action === "advance" || action === "orders")) return command(s, action, await readBody(req));
        if (!post && !action) return snapshot(s);
        if (!post && action === "fills") return { version: s.version, items: s.sim.account.trades.map((t, n) => toFill(s, t, n)).reverse() };
        if (!post && action === "equity") {
          const { start, principal, trades } = s.sim.account;
          const balances = new Map(trades.map((t) => [t.i, t.cash]));
          let cashMills = principal;
          const items = s.sim.equity().map((pnlMills, n) => {
            const [at, stock, etf] = rows[start + n];
            cashMills = balances.get(start + n) ?? cashMills;
            return { at, pnlMills, totalMills: principal + pnlMills, cashMills, closesMills: { "600519": stock[3], "510300": etf[3] } };
          });
          return { version: s.version, items };
        }
        throw new HttpError(404, "NOT_FOUND", "接口不存在");
      };

      server.middlewares.use("/api/replay", async (req, res) => {
        res.setHeader("content-type", "application/json; charset=utf-8");
        try {
          res.end(JSON.stringify(await route(req)));
        } catch (e) {
          const err = e instanceof HttpError ? e : new HttpError(500, "INTERNAL", "回放服务出错");
          if (!(e instanceof HttpError)) server.config.logger.error(String(e));
          res.statusCode = err.status;
          res.end(JSON.stringify({ code: err.code, message: err.message }));
        }
      });
    },
  };
}
