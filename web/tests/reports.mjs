// Run from web with Node 22. Exercises the Vite fixtures without a database.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { reportDevServer } from "../dev/report-server.ts";

// An absent fixture must not break unrelated requests, including replay startup.
let middleware;
reportDevServer("nonexistent-reports.json").configureServer({
  middlewares: { use: (_, handler) => { middleware = handler; } },
  config: { logger: { error: () => {} } },
});
for (const url of ["/replay/options", "/replay/sessions/example/fills", "/invest/market"]) {
  let forwarded = false;
  middleware({ method: "GET", url }, {}, () => { forwarded = true; });
  assert.ok(forwarded);
}

const server = await createServer({
  server: { host: "127.0.0.1", port: 0, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const originalFetch = globalThis.fetch;
try {
  await server.listen();
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const { reportClient: client } = await server.ssrLoadModule("/src/lib/report-client.ts");
  globalThis.fetch = (path, init) => {
    assert.ok(path.startsWith("/api/"), "run without VITE_API_BASE");
    return originalFetch(origin + path, init);
  };
  for (const status of ["PENDING", "PROCESSING", "READY", "DEGRADED", "FAILED"]) {
    assert.equal((await client.getReport(status)).status, status);
  }
  for (const sid of ["sample-session", "batch-session"]) {
    const { items } = await client.listSessionReports(sid);
    assert.equal(items.length, sid === "sample-session" ? 1 : 2);
    for (const item of items) {
      const report = await client.getReport(item.id);
      assert.equal(report.sessionId, sid);
      assert.equal(report.evidence.at(-1).fill.id, item.closingFillId);
      for (const { fill, decisionAt } of report.evidence) {
        const ctx = await client.getFillContext(sid, fill.id);
        assert.equal(ctx.fillId, fill.id);
        assert.equal(ctx.decisionAt, decisionAt);
        assert.equal(ctx.bars.at(-1).at, fill.barEndAt);
        assert.match(ctx.anchorAt, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
        if (fill.plan) assert.equal(fill.plan.decisionAt, decisionAt);
      }
    }
  }
  await assert.rejects(client.getReport("constructor"), { status: 404 });
  await assert.rejects(client.listSessionReports("__proto__"), { status: 404 });
  await assert.rejects(client.getFillContext("batch-session", "sample-report-1-E1"), { status: 404 });
  console.log("Report fixtures passed: 5 states, 3 reports, evidence, route isolation");
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
