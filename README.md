# FinSeed

FinSeed 用真实历史行情和虚拟资金练习投资决策。先记录计划，再操作行情回放，清仓后对比原计划、真实模拟结果与其他仓位的试算。仅供学习，不提供真实交易。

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
pnpm dev --host 127.0.0.1 --port 5174 --strictPort
```

打开 [Web](http://127.0.0.1:5174) 和 [Swagger](http://127.0.0.1:8000/docs)。Vite 在启动或构建时读取环境变量。建议把仅前端模式留在 5173 端口，避免两种服务共用浏览器存档。只在本机使用固定演示身份。

## 如何验收

首页选择 3 成计划，默认 2026-07-22 11:00 进入，实际买入 60 股。成交后推进 10 根再清仓，本轮收益应为 +330.60 元。查看复盘，按 3 成试算 23 股，最终收益 +126.73 元。切回原局检查余额。行情样本在 `market-lab/intraday/`，可离线演示。

## 分工与进度

- 已保存 Web V2 设计基线，标签为 `v0.1.0-web-design`。当前 Web 交易界面开放贵州茅台一买一清，复盘按本局计算。FastAPI 回放已支持股票和 ETF 共用资金、分批交易、资金流水与断线后恢复查询。正式 AI 报告和自由投资仍属后续阶段。
- [产品地图](./docs/product-map.md) · [开发计划](./docs/plan.md) · [整体架构](./docs/architecture.md) · [接口契约](./docs/replay-api.md) · [行情验证](./market-lab/intraday/README.md)
- [Web 交接](./web/HANDOFF.md) · [Opus 自由投资任务](./docs/opus-investing.md) · [离线引擎](./replay/README.md)

数据用于本地验证。公开发布仓库或部署前单独核对行情及样本的展示、转发权限。
