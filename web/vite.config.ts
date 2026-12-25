import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { investDevServer } from "./dev/invest-server.ts";
import { replayDevServer } from "./dev/replay-server.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), replayDevServer(), investDevServer()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: { chunkSizeWarningLimit: 1000 },
});
