// Run against Vite, local FastAPI and a separate offline review worker.
// Creates one practice session. All browser storage belongs to fresh Playwright contexts.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");

const web = new URL(process.argv[2] || "http://127.0.0.1:5174");
const api = new URL(process.argv[3] || "http://127.0.0.1:8000/api/v1");
for (const url of [web, api]) {
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.protocol === "http:");
}

async function request(path, body) {
  const res = await fetch(api.href.replace(/\/$/, "") + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  assert.ok(res.ok, path + " HTTP " + res.status);
  return res.json();
}

async function run() {
  const options = await request("/replay/options");
  const { id } = await request("/replay/sessions", {
    commandId: randomUUID(), datasetId: options.datasetId, startAt: options.defaultStartAt,
  });
  const session = "/replay/sessions/" + id;
  const reason = "检查仓位预算与实际买入量";
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  const errors = [];
  async function open(width, height) {
    const p = await browser.newPage({ viewport: { width, height } });
    p.setDefaultTimeout(18000);
    p.on("pageerror", e => errors.push(e.message));
    return p;
  }
  try {
    const page = await open(1440, 960);
    const submit = async (label, action) => {
      const response = page.waitForResponse(r =>
        r.url() === api.href.replace(/\/$/, "") + session + "/" + action && r.request().method() === "POST");
      await page.getByRole("button", { name: label, exact: true }).click();
      const receipt = await response;
      assert.ok(receipt.ok(), label + " HTTP " + receipt.status());
      return receipt.json();
    };
    await page.goto(web.origin + "/replay/" + id);
    await page.getByRole("button", { name: /记录交易计划/ }).click();
    await page.getByLabel("计划仓位，几成").fill("3");
    await page.getByLabel("买入理由").fill(reason);
    await page.getByLabel("预期持有根数").fill("11");
    await page.locator("#qty").fill("60");
    const buy = await submit("买入 60 股", "orders");
    assert.equal(buy.fill.plan.targetWeightBps, 3000);
    assert.equal(buy.fill.plan.holdingBars, 11);
    assert.equal(buy.fill.plan.decisionVersion, 0);
    await page.getByText(reason, { exact: true }).first().waitFor();
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.reload();
    await page.getByText(reason, { exact: true }).first().waitFor();
    await page.getByText("计划持有 11 根", { exact: true }).first().waitFor();
    const decision = await page.evaluate(async sid => {
      const { replayClient } = await import("/src/lib/replay-client.ts");
      return (await replayClient.read(sid)).fills[0].plan.decisionAt;
    }, id);
    for (let n = 2; n <= 11; n++) {
      const snapshot = await submit("下一根", "advance");
      assert.equal(snapshot.version, n);
    }
    const sell = await submit("全部卖出 60 股", "orders");
    assert.equal(sell.fill.realizedMills, 330600);
    const before = await request(session);
    const deepLink = web.origin + "/reviews/" + id + "/" + sell.fill.id;
    await page.goto(deepLink);
    await page.getByText(reason, { exact: true }).first().waitFor();
    const mobile = await open(390, 844);
    await mobile.goto(deepLink);
    await mobile.getByText(reason, { exact: true }).first().waitFor();
    await mobile.getByText("计划持有 11 根", { exact: true }).first().waitFor();
    // Exercise the actual Vite client independently of which screens use the new endpoints.
    let result;
    for (let i = 0; i < 30; i++) {
      result = await page.evaluate(async ({ id, closeId }) => {
        const { reportClient } = await import("/src/lib/report-client.ts");
        const list = await reportClient.listSessionReports(id);
        const item = list.items.find(r => r.closingFillId === closeId);
        if (!item) throw new Error("No report for this closing fill");
        const report = await reportClient.getReport(item.id);
        if (!report.metrics) return { report };
        const context = await reportClient.getFillContext(id, report.openingFillId);
        return { report, context };
      }, { id, closeId: sell.fill.id });
      if (result.context) break;
      await delay(500);
    }
    const { context } = result;
    let { report } = result;
    assert.ok(report.metrics, "Start the review worker and verify the calculation");
    assert.equal(report.plan.reason, reason);
    assert.equal(report.metrics.deviationBps, 4761);
    assert.equal(report.metrics.trial.plannedRealizedMills, 126730);
    assert.equal(report.evidence[0].fill.id, buy.fill.id);
    assert.equal(context.anchorAt, context.bars.at(-1).at);
    assert.equal(context.decisionAt, report.plan.decisionAt);
    assert.equal(decision, context.decisionAt);
    assert.equal(context.anchorAt, report.evidence[0].fill.barEndAt);
    const expectedModel = process.env.FINSEED_EXPECT_MODEL;
    if (expectedModel) {
      const frozen = report.metrics;
      const deadline = Date.now() + 85000;
      while (["PENDING", "PROCESSING"].includes(report.status) && Date.now() < deadline) {
        await delay(1000);
        report = await page.evaluate(async rid => {
          const { reportClient } = await import("/src/lib/report-client.ts");
          return reportClient.getReport(rid);
        }, report.id);
      }
      assert.equal(report.status, "READY", report.failureCode || "model did not finish");
      assert.deepEqual(report.metrics, frozen);
      assert.equal(report.content.model, expectedModel);
      assert.ok(report.content.findings.length);
      for (const finding of report.content.findings) {
        assert.ok(finding.evidenceIds.length);
        for (const ref of finding.evidenceIds) {
          const evidence = report.evidence.find(item => item.id === ref);
          assert.ok(evidence);
          const anchor = await page.evaluate(async ([sid, fid]) => {
            const { reportClient } = await import("/src/lib/report-client.ts");
            return reportClient.getFillContext(sid, fid);
          }, [id, evidence.fill.id]);
          assert.equal(anchor.anchorAt, evidence.fill.barEndAt);
          assert.equal(anchor.bars.at(-1).at, anchor.anchorAt);
        }
      }
    }
    assert.deepEqual(await request(session), before);
    assert.deepEqual(errors, []);
    console.log("Replay UI, cache recovery, mobile deep link and report client passed", report.status);
    console.log(deepLink, api.href.replace(/\/$/, "") + "/reports/" + report.id);
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
