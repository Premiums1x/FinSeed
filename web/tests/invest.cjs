// Run with a local Playwright installation against the integrated Web + FastAPI app.
// Each run uses a fresh browser context and only trades on the offline sample.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

async function run() {
  const base = new URL(process.argv[2] || "http://127.0.0.1:5174");
  assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const button = name => page.getByRole("button", { name, exact: true });
  // An empty live feed has a sample CTA instead of the regular feed switch.
  const switchToSample = () => button("历史样本").or(button("用历史样本练习")).first().click();
  const go = path => page.goto(base.origin + path);
  const sample = "/api/v1/invest/accounts";
  const response = suffix => page.waitForResponse(r =>
    new URL(r.url()).pathname.startsWith(sample) && r.url().endsWith(suffix)
      && r.request().method() === "POST" && r.ok()).then(r => r.json());

  try {
    await go("/invest");
    await switchToSample();
    const opened = response(sample);
    await button("进入样本模拟").click();
    const first = await opened;
    assert.equal(first.market.mode, "SAMPLE");
    assert.equal(first.account.cashMills, 100000000);
    await button("更新报价").waitFor();
    await go("/invest/quotes/600519");
    await button("买入 10 股").click();

    // Lose the first receipt after a real commit. Retry from the global status bar.
    let committed;
    await page.route("**/api/v1/invest/accounts/*/orders", async route => {
      if (route.request().method() !== "POST" || committed) return route.continue();
      const res = await route.fetch();
      committed = await res.json();
      await route.abort();
    });
    await button("确认买入").click();
    await button("重新确认").waitFor();
    const retried = response("/orders");
    await button("重新确认").click();
    const buy = await retried;
    assert.ok(committed.executedFillId);
    assert.equal(buy.executedFillId, committed.executedFillId);
    assert.equal(buy.account.fills.length, 1);
    assert.equal(buy.account.cashMills, 84752500);
    await button("继续交易").click();
    const next = response("/next");
    await button("更新报价").click();
    await next;
    await button("卖出").click();
    await button("清仓 10 股").click();
    const sold = response("/orders");
    await button("确认清仓").click();
    const sale = await sold;
    assert.equal(sale.account.fills.length, 2);
    assert.equal(sale.account.ledger.length, 3);
    assert.equal(sale.account.cashMills, 100000000 + sale.account.realizedMills);
    await page.getByRole("link", { name: "查看我的资产" }).click();
    const fills = page.getByRole("tab", { name: "成交 2" });
    await fills.waitFor();
    await page.reload();
    await fills.waitFor();
    await page.getByRole("tab", { name: "资金流水" }).click();
    await go("/invest");
    await button("盘中行情").click();
    await switchToSample();
    await page.getByRole("link", { name: "我的资产" }).waitFor();
    assert.deepEqual(errors, []);
    console.log("Invest UI passed: replayed receipt, two fills, ledger, reload, feed switch", sale.account.cashMills);
  } catch (error) {
    console.error((await page.locator("body").innerText()).slice(-500), errors);
    throw error;
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
