import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { investDevServer } from "./dev/invest-server.ts";
import { replayDevServer } from "./dev/replay-server.ts";
import { reportDevServer } from "./dev/report-server.ts";

export default defineConfig({
  // 报告样例服务排在回放之前，报告与证据路径先于成交列表匹配
  plugins: [react(), tailwindcss(), reportDevServer(), replayDevServer(), investDevServer()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: { chunkSizeWarningLimit: 1000 },
});
