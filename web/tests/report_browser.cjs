// 对接真实后端的复盘页面浏览器验收。
// 用法：node tests/report_browser.cjs [webOrigin] [apiBase] [single|batch]
// 需要可加载的 playwright 或 playwright-core，可用 PLAYWRIGHT_PACKAGE 指向已安装的包目录或入口文件，
// 可用 CHROME_PATH 指定浏览器，设置 SHOTS_DIR 后保存关键页面截图。
// 脚本自建一局练习，不改浏览器里已有的局。single 是案例 A，batch 是案例 B。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");

function loadPlaywright() {
  for (const name of [process.env.PLAYWRIGHT_PACKAGE, "playwright", "playwright-core"].filter(Boolean)) {
    try {
      return require(name);
    } catch {
      // 继续尝试下一个
    }
  }
  throw new Error("找不到 playwright，可设置 PLAYWRIGHT_PACKAGE 指向已安装的包目录或入口文件");
}

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  ];
  return candidates.find((p) => fs.existsSync(p));
}

const web = new URL(process.argv[2] || "http://127.0.0.1:5174");
const api = new URL(process.argv[3] || "http://127.0.0.1:8000/api/v1");
const scenario = process.argv[4] || "single";
for (const url of [web, api]) {
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.protocol === "http:");
}
const apiRoot = api.href.replace(/\/$/, "");
const shots = process.env.SHOTS_DIR;

async function request(path, body) {
  const res = await fetch(apiRoot + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(res.ok, path + " HTTP " + res.status);
  return res.json();
}

async function newSession() {
  const options = await request("/replay/options");
  return request("/replay/sessions", { commandId: randomUUID(), datasetId: options.datasetId, startAt: options.defaultStartAt });
}

async function order(session, version, symbol, side, quantity, plan) {
  const result = await request(session + "/orders", { commandId: randomUUID(), expectedVersion: version, symbol, side, quantity, ...(plan ? { plan } : {}) });
  assert.equal(result.status, "FILLED", side + " " + quantity + " " + symbol);
  return result;
}

/** 等这一局的报告都进入终态，报告可能要几十秒。 */
async function waitReports(session, expected) {
  const deadline = Date.now() + 300000;
  for (;;) {
    const list = await request(session + "/reports");
    if (list.items.length === expected && list.items.every((item) => !["PENDING", "PROCESSING"].includes(item.status))) return list.items;
    assert.ok(Date.now() < deadline, "报告迟迟没有进入终态");
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function run() {
  const { chromium } = loadPlaywright();
  const start = await newSession();
  const id = start.id;
  const session = "/replay/sessions/" + id;
  let version = start.version;

  if (scenario === "batch") {
    const plan = [
      ["600519", "BUY", 11], ["510300", "BUY", 123], ["600519", "BUY", 7], ["600519", "SELL", 5],
      ["510300", "SELL", 123], ["600519", "SELL", 13], ["600519", "BUY", 1], ["600519", "SELL", 1],
    ];
    let last = null;
    for (const [symbol, side, quantity] of plan) {
      last = await order(session, version, symbol, side, quantity);
      version = last.snapshot.version;
    }
    assert.equal(last.snapshot.account.totalMills, 99896650);
  } else {
    const buy = await order(session, version, "600519", "BUY", 60, { reason: "观察开盘后的波动", targetWeightBps: 3000, holdingBars: 11 });
    version = buy.snapshot.version;
    for (let i = 0; i < 10; i++) {
      version = (await request(session + "/advance", { commandId: randomUUID(), expectedVersion: version, mode: "BAR" })).version;
    }
    const sell = await order(session, version, "600519", "SELL", 60);
    version = sell.snapshot.version;
    assert.equal(sell.fill.realizedMills, 330600);
  }

  const items = await waitReports(session, scenario === "batch" ? 3 : 1);
  const before = await request(session);
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const errors = [];
  const writes = [];

  async function open(width, height) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("request", (r) => r.method() !== "GET" && writes.push(r.method() + " " + r.url()));
    // 让列表页读到本脚本新建的这一局
    await page.addInitScript((sessionId) => {
      if (!localStorage.getItem("finseed.session")) localStorage.setItem("finseed.session", sessionId);
    }, id);
    return page;
  }

  try {
    const page = await open(1440, 900);
    await page.goto(web.origin + "/reviews");
    await page.getByText("服务端报告").first().waitFor();

    if (scenario === "batch") {
      // 三轮收益与标的都能分清
      assert.deepEqual(items.map((item) => item.realizedMills).sort((a, b) => a - b), [-107140, 1230, 2560]);
      for (const text of ["+2.56", "−107.14", "+1.23", "沪深300ETF", "贵州茅台"]) {
        await page.getByText(text, { exact: false }).first().waitFor();
      }
      if (shots) await page.screenshot({ path: shots + "/report-list-batch.png", fullPage: true });

      // 分批那一轮不开放数量试算
      const details = await Promise.all(items.map((item) => request("/reports/" + item.id)));
      const split = details.find((detail) => detail.metrics && detail.metrics.trialReason === "MULTIPLE_FILLS");
      assert.ok(split, "应有一轮分批成交");
      assert.equal(split.metrics.trial, null);
      await page.goto(web.origin + "/reviews/" + id + "/" + split.closingFillId);
      await page.getByText("这一轮不做数量试算").waitFor();
      assert.equal(await page.locator("#trades li").count(), split.evidence.length);

      // 一条结论引用多笔证据时，可以逐笔切换
      const multi = split.content?.findings.find((f) => f.evidenceIds.length > 1);
      if (multi) {
        await page.locator("#findings").getByRole("button", { name: new RegExp(multi.evidenceIds[0]) }).first().click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        assert.ok((await dialog.innerText()).includes("第 1 / " + multi.evidenceIds.length + " 笔"));
        await dialog.getByRole("button", { name: "下一笔证据" }).click();
        assert.ok((await dialog.innerText()).includes("第 2 / " + multi.evidenceIds.length + " 笔"));
        await dialog.getByRole("button", { name: "关闭证据窗口" }).click();
      } else {
        console.log("这一轮没有引用多笔证据的结论，跳过逐笔切换");
      }
    } else {
      await page.getByText("+330.60", { exact: true }).first().waitFor();
      if (shots) await page.screenshot({ path: shots + "/report-list-desktop.png", fullPage: true });

      const closingFillId = items[0].closingFillId;
      await page.goto(web.origin + "/reviews/" + id + "/" + closingFillId);
      // 报告可能要几十秒，页面自己轮询，不需要刷新
      await page.getByText("本轮收益 · 2 笔成交").waitFor({ timeout: 240000 });
      for (const text of ["+330.60", "77.61%", "高出计划 47.61 个百分点", "−457.80", "23 股", "+126.73"]) {
        await page.getByText(text, { exact: false }).first().waitFor();
      }
      assert.ok(await page.getByText("观察开盘后的波动").first().isVisible());
      if (shots) await page.screenshot({ path: shots + "/report-detail-desktop.png", fullPage: true });

      // AI 分析与证据入口
      const finding = page.locator("#findings");
      await finding.getByText("仓位偏差").first().waitFor();
      if (shots) await page.screenshot({ path: shots + "/report-findings-desktop.png", fullPage: true });
      await finding.getByRole("button", { name: /E1/ }).first().click();
      let dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.match(await dialog.getByRole("img").first().getAttribute("aria-label"), /截至 7月22日 11:00/);
      if (shots) await page.screenshot({ path: shots + "/report-evidence-decision.png" });
      await dialog.getByRole("button", { name: "成交时发生的" }).click();
      assert.match(await dialog.getByRole("img").first().getAttribute("aria-label"), /截至 7月22日 11:05/);
      if (shots) await page.screenshot({ path: shots + "/report-evidence-anchor.png" });
      await dialog.getByRole("button", { name: "关闭证据窗口" }).click();
      await dialog.waitFor({ state: "detached" });

      // 决策视图不能泄露后续行情：清仓这一笔的决策时刻是 13:25，成交在 13:30
      await page.locator("#trades").getByRole("button", { name: "看当时行情" }).nth(1).click();
      dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.match(await dialog.getByRole("img").first().getAttribute("aria-label"), /截至 7月22日 13:25/);
      const decisionText = await dialog.innerText();
      assert.ok(!decisionText.includes("13:30"), "决策视图不应出现成交时刻");
      assert.ok(!decisionText.includes("成交后剩余"), "决策视图不应出现成交结果");
      await dialog.getByRole("button", { name: "成交时发生的" }).click();
      assert.match(await dialog.getByRole("img").first().getAttribute("aria-label"), /截至 7月22日 13:30/);
      assert.ok((await dialog.innerText()).includes("1,299.50"));
      await dialog.getByRole("button", { name: "关闭证据窗口" }).click();

      // 手机视口
      const phone = await open(390, 844);
      await phone.goto(web.origin + "/reviews/" + id + "/" + closingFillId);
      await phone.getByText("本轮收益 · 2 笔成交").waitFor({ timeout: 240000 });
      await phone.locator("#trades").getByRole("button", { name: "看当时行情" }).first().click();
      const sheet = phone.getByRole("dialog");
      await sheet.waitFor();
      // 窗口先打开，行情图要等证据接口返回后才出现
      await sheet.getByRole("img").first().waitFor();
      assert.ok(await sheet.getByRole("img").first().isVisible());
      if (shots) {
        await phone.screenshot({ path: shots + "/report-detail-mobile.png", fullPage: true });
        await phone.screenshot({ path: shots + "/report-evidence-mobile.png" });
      }
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, "手机视口不应出现横向滚动，实际溢出 " + overflow);
    }

    // 只读：看完报告和证据后，这一局的时间、版本、现金和持仓都不变
    const after = await request(session);
    assert.equal(after.version, before.version);
    assert.equal(after.currentAt, before.currentAt);
    assert.equal(after.account.cashMills, before.account.cashMills);
    assert.deepEqual(after.positions, before.positions);
    assert.deepEqual(writes, [], "查看报告和证据不应发出任何写请求");
    assert.deepEqual(errors, [], "控制台不应有错误");
    console.log("Report pages passed (" + scenario + "): list, detail, findings, evidence views, read-only");
  } finally {
    await browser.close();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
