// 五种报告状态、降级说明、轮询与人工重试的浏览器验收。
// 用法：node tests/report_states_browser.cjs [webOrigin]
// 只跑仅前端开发服务（未设置 VITE_API_BASE），报告来自 docs/samples/reports.json，
// 用来核对真实后端当前不容易触发的状态。样例不是真实服务端数据。
const assert = require("node:assert/strict");
const fs = require("node:fs");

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

const web = new URL(process.argv[2] || "http://127.0.0.1:5173");
assert.ok(["127.0.0.1", "localhost"].includes(web.hostname) && web.protocol === "http:");
const shots = process.env.SHOTS_DIR;
const BASE = web.origin + "/reviews/sample-session/sample-report-1-E2";
const state = (name) => BASE + "?state=" + name;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const errors = [];
  const posts = [];
  const reads = [];

  async function open() {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("request", (r) => {
      if (r.method() !== "GET") posts.push(r.method() + " " + r.url());
      else if (r.url().includes("/api/reports/")) reads.push(r.url());
    });
    return page;
  }

  try {
    const page = await open();

    // 1. READY：数值、AI 分析和证据都在
    await page.goto(state("READY"));
    await page.getByText("开发样例").first().waitFor();
    await page.getByText("已完成").first().waitFor();
    for (const text of ["+330.60", "77.61%", "高出计划 47.61 个百分点", "−457.80"]) {
      await page.getByText(text, { exact: false }).first().waitFor();
    }
    await page.locator("#findings").getByText("仓位偏差").first().waitFor();
    if (shots) await page.screenshot({ path: shots + "/state-ready.png", fullPage: true });

    // 终态不再轮询
    const settled = reads.length;
    await wait(6000);
    assert.equal(reads.length, settled, "READY 不应继续轮询");

    // 2. PENDING：只说明状态，不展示数字，继续轮询
    await page.goto(state("PENDING"));
    await page.getByText("排队中").first().waitFor();
    assert.equal(await page.getByText("+330.60", { exact: false }).count(), 0, "PENDING 不应展示数字");
    const pendingReads = reads.length;
    await wait(7000);
    assert.ok(reads.length > pendingReads, "PENDING 应继续轮询");

    // 3. PROCESSING：数值先出来，AI 分析还在生成
    await page.goto(state("PROCESSING"));
    await page.getByText("生成中").first().waitFor();
    await page.getByText("+330.60", { exact: false }).first().waitFor();
    await page.getByText("AI 分析还在生成").waitFor();
    assert.equal(await page.locator("#findings").count(), 0, "PROCESSING 不应展示 AI 分析");

    // 4. DEGRADED：保留数值和证据，说明原因，不引导无效重试
    await page.goto(state("DEGRADED"));
    await page.getByText("仅数值").first().waitFor();
    await page.getByText("+330.60", { exact: false }).first().waitFor();
    await page.getByText("这次没有生成 AI 分析").waitFor();
    assert.equal(await page.getByRole("button", { name: /重新生成/ }).count(), 0, "未启用模型时不应提供重试按钮");
    if (shots) await page.screenshot({ path: shots + "/state-degraded.png", fullPage: true });

    // 5. FAILED：不展示任何未经核算的数字，提供重试
    await page.goto(state("FAILED"));
    await page.getByText("核算失败").first().waitFor();
    await page.getByText("数值核算没有通过").waitFor();
    assert.equal(await page.getByText("+330.60", { exact: false }).count(), 0, "FAILED 不应展示数字");
    if (shots) await page.screenshot({ path: shots + "/state-failed.png", fullPage: true });

    // 进入页面和刷新都不会自动发起重试
    assert.deepEqual(posts, [], "进入页面不应发起任何写请求");
    await page.reload();
    await page.getByText("核算失败").first().waitFor();
    assert.deepEqual(posts, [], "刷新页面不应发起任何写请求");

    // 6. 409 REPORT_NOT_RETRYABLE：给出能看懂的说明，不暴露错误码
    await page.getByRole("button", { name: /重新生成/ }).click();
    await page.getByText("这份报告现在不需要重试").waitFor();
    assert.ok(!(await page.locator("body").innerText()).includes("REPORT_NOT_RETRYABLE"), "不应展示原始错误码");
    assert.equal(posts.length, 1, "只应发出一次重试请求");

    // 7. 重试成功：连点两次也只发一次请求，成功后恢复状态追踪
    await page.route("**/api/reports/*/retry", async (route) => {
      const res = await page.request.get(web.origin + "/api/reports/FAILED");
      const body = await res.json();
      body.status = "PENDING";
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    });
    const postedBefore = posts.length;
    await page.getByRole("button", { name: /重新生成/ }).evaluate((el) => {
      el.click();
      el.click();
    });
    await page.getByText("排队中").first().waitFor();
    assert.equal(posts.length, postedBefore + 1, "重复点击只应发出一次重试请求");
    const beforePoll = reads.length;
    await wait(7000);
    assert.ok(reads.length > beforePoll, "重试成功后应恢复轮询");
    await page.unroute("**/api/reports/*/retry");

    // 8. 网络短暂失败：保留最后一次可信结果，并给出重新读取入口
    // 先正常读出数值，再让之后的轮询断网；首屏可能被开发模式重复挂载打断，不能按请求次数放行
    await page.goto(state("PROCESSING"));
    await page.getByText("+330.60", { exact: false }).first().waitFor();
    await page.route("**/api/reports/PROCESSING", (route) => route.abort("failed"));
    await page.getByRole("button", { name: /上次读取没成功/ }).waitFor({ timeout: 30000 });
    assert.ok(await page.getByText("+330.60", { exact: false }).first().isVisible(), "断网后应保留上一次的可信结果");
    await page.unroute("**/api/reports/PROCESSING");

    // 9. 证据窗口读不到行情时给出说明
    await page.goto(BASE);
    await page.getByText("已完成").first().waitFor();
    await page.route("**/api/replay/sessions/*/fills/*/context", (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "MARKET_DATA_UNAVAILABLE", message: "行情数据尚未导入或不完整" }) }),
    );
    await page.locator("#trades").getByRole("button", { name: "看当时行情" }).first().click();
    await page.getByRole("dialog").getByText("行情数据不完整").waitFor();
    await page.getByRole("button", { name: "关闭证据窗口" }).click();
    await page.unroute("**/api/replay/sessions/*/fills/*/context");

    // 10. 切换报告：换一份报告后不会显示上一份的内容
    await page.goto(web.origin + "/reviews/batch-session/batch-report-2-E2");
    await page.getByText("沪深300ETF").first().waitFor();
    await page.goto(web.origin + "/reviews/batch-session/batch-report-1-E4");
    await page.getByText("贵州茅台").first().waitFor();
    assert.equal(await page.getByText("沪深300ETF").count(), 0, "切换报告后不应残留上一份内容");

    // 模拟的失败（409、断网、503）浏览器会各打一条网络提示；除此之外不应有任何错误
    const unexpected = errors.filter(
      (line) => !/Failed to load resource: (the server responded with a status of (409|503)|net::ERR_FAILED)/.test(line),
    );
    assert.deepEqual(unexpected, [], "控制台不应有预期之外的错误");
    console.log("Report states passed: five states, degrade notice, retry, 409, stale keep, evidence error, switching");
  } finally {
    await browser.close();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
