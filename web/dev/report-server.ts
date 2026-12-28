/**
 * 仅开发期：按 docs/replay-api.md 的 M2 路径提供 B01 导出的固定样例。
 * 样例文件只在 Node 进程里读取，生产构建不包含本文件与样例内容。
 * 样例由后端 tests/test_samples.py 导出，标识已脱敏；states 便于预览五种报告状态。
 */
import fs from "node:fs";
import type { ServerResponse } from "node:http";
import path from "node:path";
import type { Plugin } from "vite";

type Samples = {
  sessions: Record<string, { version: number; items: unknown[] }>;
  reports: Record<string, unknown>;
  /** 键为 `${sessionId}/${fillId}` */
  contexts: Record<string, { sessionId: string; fillId: string }>;
  states: Record<string, unknown>;
};

const FILE = path.resolve(import.meta.dirname, "../../docs/samples/reports.json");

export function reportDevServer(file = FILE): Plugin {
  return {
    name: "finseed-report-dev",
    apply: "serve",
    configureServer(server) {
      // 每次请求重新读取，后端重新导出样例后不必重启开发服务
      const samples = () => JSON.parse(fs.readFileSync(file, "utf8")) as Samples;
      const send = (res: ServerResponse, status: number, body: unknown) => {
        res.statusCode = status;
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.end(JSON.stringify(body));
      };
      const missing = (res: ServerResponse, what: string) => send(res, 404, { code: "NOT_FOUND", message: `${what}没有记录` });

      // 挂载在 /api 且早于回放开发服务，避免 .../fills/{id}/context 被成交列表截走
      server.middlewares.use("/api", (req, res, next) => {
        if (req.method !== "GET") return next();
        const parts = (req.url ?? "").split("?")[0].split("/").filter(Boolean);
        const [a, b, c, d, e, f] = parts;
        try {
          if (a === "reports" && b && parts.length === 2) {
            const s = samples();
            // 样例编号之外，五种状态名也可直接读取，例如 /api/reports/DEGRADED
            const report = Object.hasOwn(s.reports, b) ? s.reports[b] : Object.hasOwn(s.states, b) ? s.states[b] : null;
            return report ? send(res, 200, report) : missing(res, "这份报告");
          }
          if (a === "replay" && b === "sessions" && c && d === "reports" && parts.length === 4) {
            const { sessions } = samples();
            const list = Object.hasOwn(sessions, c) ? sessions[c] : null;
            return list ? send(res, 200, list) : missing(res, "这一局的报告");
          }
          if (a === "replay" && b === "sessions" && c && d === "fills" && e && f === "context" && parts.length === 6) {
            const context = samples().contexts[`${c}/${e}`];
            return context ? send(res, 200, context) : missing(res, "这笔成交的证据");
          }
        } catch (err) {
          server.config.logger.error(String(err));
          return send(res, 500, { code: "INTERNAL", message: "报告样例读取失败，请确认 docs/samples/reports.json 存在" });
        }
        next();
      });
    },
  };
}
