# FinSeed

FinSeed 用真实历史行情和虚拟资金练习投资决策。先记录计划，再操作行情回放，按标的清仓后核对各笔收益，单次买卖还可以试算其他仓位。仅供学习，不提供真实交易。

## 本地运行

- **只体验前端**　进入 `web`，运行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。默认走 Vite 内存服务，重启后旧局可能失效。
- **体验持久化后端**　Python 3.12 和 uv 安装好后，按下方两组 PowerShell 命令在项目根目录分别启动。后端默认使用项目内 SQLite，MySQL 8 配置和测试说明见[后端指南](./server/README.md)。

```powershell
Set-Location server
uv sync --locked
uv run alembic upgrade head
uv run python -m app.market
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```powershell
Set-Location web
pnpm install --frozen-lockfile
$env:VITE_API_BASE = 'http://127.0.0.1:8000/api/v1'
$env:VITE_INVEST_API = "$env:VITE_API_BASE/invest"
pnpm dev --host 127.0.0.1 --port 5174 --strictPort
```

打开 [Web](http://127.0.0.1:5174) 和 [Swagger](http://127.0.0.1:8000/docs)。Vite 在启动或构建时读取环境变量。建议把仅前端模式留在 5173 端口，避免两种服务共用浏览器存档。只在本机使用固定演示身份。

打开[自由投资](http://127.0.0.1:5174/invest)。休市或离线演示时选择「历史样本」，即可用本地保存的真实报价练习。盘中自动采集需在另一个终端运行以下命令，退出时按 Ctrl+C。没有报价或报价失效时不能成交。

```powershell
Set-Location server
uv run python -m app.quotes --watch
```

### 开启清仓复盘任务

从项目根目录另开终端。已在运行的旧版 API 需要先升级数据库并重启。任务进程与 API 使用同一个数据库。默认无需外网和模型密钥。

```powershell
Set-Location server
uv run python -m app.review_jobs --watch
```

清仓后可在 Swagger 查询本局 reports 和每份报告的证据。未配置模型时 DEGRADED 表示可读数值，AI 解释不可用。启用 AI 时按[服务端指南](./server/README.md)为任务命令添加 `--deepseek` 使用 DeepSeek API，或添加 `--ollama 模型名:标签` 在本机推理。一次只选一种，付费 API 需显式开启。

## 如何验收

### 自由投资

在历史样本中进入模拟，买 10 股贵州茅台，现金应为 84,752.50 元。更新一次报价，清仓后到账户核对两笔成交和三笔流水。刷新后记录保留。切换盘中行情和历史回放，三套账户各自记账。联调服务启动并配置 Playwright 后，在 `web` 下运行 `node tests/invest.cjs` 可复测下单、丢失回执后重试及资金流水。

### 历史回放

首页选择 3 成计划，默认 2026-07-22 11:00 进入，实际买入 60 股。成交后推进 10 根再清仓，本轮收益应为 +330.60 元。查看复盘，按 3 成试算 23 股，最终收益 +126.73 元。切回原局检查余额。行情样本在 `market-lab/intraday/`，可离线演示。

### 双标的验收

另开默认局，依次买茅台 11 股、买 ETF 123 份、加仓茅台 7 股、减仓茅台 5 股。此时两只仍在持仓，已实现 −40.992 元，没有完整复盘。先清 ETF 再清茅台，复盘列表应有两轮。ETF 收益 +1.23 元，茅台收益 −107.14 元。再买茅台 1 股并清仓，新增一轮收益 +2.56 元，账户余额 99,896.65 元。全程无需手动推进。

在 `web` 下使用 Node 22.20 或兼容版本运行以下脚本。前两条在未设置 `VITE_API_BASE` 的终端运行，验证[报告样例](./docs/samples/reports.json)和内存回放。最后一条连接已启动的本机 FastAPI，创建独立模拟局，不改浏览器当前局。测试会清仓，建议只启用纯数值任务进程。

```powershell
node --experimental-strip-types tests/reports.mjs
node --experimental-strip-types tests/replay.mjs
node --experimental-strip-types tests/replay.mjs http://127.0.0.1:8000/api/v1
```

联调 Vite、FastAPI 和任务进程都已启动，并准备好 Playwright 与 Chrome 后，可继续跑报告页面回归。开发样例用 5173，真实后端用 5174。

```powershell
node tests/report_states_browser.cjs http://127.0.0.1:5173
node tests/report_browser.cjs http://127.0.0.1:5174 http://127.0.0.1:8000/api/v1 single
node tests/report_browser.cjs http://127.0.0.1:5174 http://127.0.0.1:8000/api/v1 batch
```

## 功能范围

Web 回放支持贵州茅台和沪深300ETF 共用资金、分批买卖、记录计划和按标的清仓复盘。自由投资已接入 FastAPI 的历史样本与盘中模拟。清仓后可在复盘页查看本局或全部记录的服务端报告、成交证据和可降级的模型分析。个人中心汇总本机演示身份的练习进度。

- 微信小程序可做历史回放、自由投资样本练习和复盘，见 [miniapp/README.md](./miniapp/README.md)。学习任务尚未接入。
- Web 设计与自由投资界面的初始版本保存在标签 `v0.1.0-web-design` 和 `v0.2.0-invest-ui`。
- [行情验证](./market-lab/intraday/README.md) · [离线引擎](./replay/README.md) · [报告接口类型](./server/app/report_schema.py)

数据用于本地验证。公开发布仓库或部署前单独核对行情及样本的展示、转发权限。
