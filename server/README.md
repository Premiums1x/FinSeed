# FinSeed 回放与自由投资服务

Python 3.12、FastAPI、SQLAlchemy 2、Alembic。运行命令均以 server 为工作目录。前端与后端同时启动见[项目首页](../README.md)。

## 选择数据库

默认无配置时使用 `server/demo.sqlite3`，适合离线演示。正式目标为 MySQL 8，使用 InnoDB 与默认 REPEATABLE READ 隔离级别。准备独立空库与仅具备该库所需权限的应用账号，参考 [.env.example](./.env.example) 在本机创建 `.env` 并把连接串替换为实际值。URL 特殊字符需编码。不要使用共享业务库。系统环境变量优先于 .env，切库后重新执行迁移和导入。

```powershell
uv sync --locked
uv run alembic upgrade head
uv run python -m app.market
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`GET /health` 只检查数据库连通性。导入后 `GET /api/v1/replay/options` 应提供 105 个日期。跨局档案用 `GET /api/v1/reports`、`GET /api/v1/replay/sessions` 和 `GET /api/v1/me`。通过 [Swagger](http://127.0.0.1:8000/docs) 操作，或访问 [OpenAPI JSON](http://127.0.0.1:8000/openapi.json)。允许本机 localhost 和 127.0.0.1 的 5173、5174、5175、5196 前端端口。仅本机演示使用固定 owner，不对公网开放。

## 启动回放报告

在 server 执行迁移后重启 API，另开一个终端启动任务进程。未启动进程时可以继续交易，清仓产生的报告会留在队列。

```powershell
uv run python -m app.review_jobs --watch
```

一次处理当前到期的任务可去掉 --watch。加 `--report 报告ID` 限定范围。旧局补建先预览，再按需落库。以下命令都可附加对应的范围参数，补建时用 `--session 会话ID`。

```powershell
uv run python -m app.cycles
uv run python -m app.cycles --apply
uv run python -m app.review_jobs
```

旧局补建默认只做数值核算，重复执行跳过已有周期。这类报告的 `retryable` 为 false，重试返回 409。核算失败的旧局可以重试，但仍只做数值，不会改去调用模型。重新启动任务进程会接手已到期的任务。任务租约 90 秒，暂时性故障最多尝试 3 次，间隔 2、4 秒。人工重试复用原报告。未启用模型时终态 DEGRADED，仍可读数值。可在 [Swagger](http://127.0.0.1:8000/docs) 查询本局报告和成交证据。

### 通过 DeepSeek API 生成复盘

同一数据库只启动一种常驻任务进程。切换前先停止原进程，避免不同配置的进程争领同一任务。仅配置密钥不会发起请求。显式使用 `--deepseek` 后，符合条件的待处理报告和新报告可能产生费用，包括超时重试。不会自动切换到其他服务。

在本机 `server/.env` 中添加 `DEEPSEEK_API_KEY`，保留已有数据库配置。不要把密钥写进前端、命令行或样例。可通过 `DEEPSEEK_MODEL` 覆盖默认模型 `deepseek-flash`。使用 [DeepSeek 官方接口](https://api-docs.deepseek.com/zh-cn/)和 [JSON 输出](https://api-docs.deepseek.com/zh-cn/guides/json_mode/)，关闭思考模式，生成上限为 512 token。

```powershell
uv run python -m app.review_jobs --watch --deepseek
```

如果只验证一份已降级报告，保持常驻任务进程关闭，改用 `uv run python -m app.review_jobs --report 报告ID --retry --deepseek`。成功后 `GET /api/v1/reports/{id}` 返回 READY，查看 `content.model` 和 `content.findings`。模型只收到匿名指标、候选结论及证据编号。服务端核对引用并填入冻结的数值，原始理由、账户和成交编号不发给模型。

未配置密钥时进程会在领取任务前退出。认证或权限问题返回 PROVIDER_AUTH，余额不足返回 PROVIDER_BALANCE，空白、截断或引用无效时返回 INVALID_EXPLANATION。这些情况保留数值，停止自动重试。限流、网络故障和服务端暂时不可用时按任务策略重试。常规测试模拟远端响应，不调用付费接口。

### 用本机模型处理新报告

离线演示可改用本机已安装的 deepseek-r1:1.5b。此模式不需要 API 密钥，服务端不会自动下载权重。

在已经运行 Ollama 的电脑上，使用本地服务的实际端口。若需要独立实例，可在模型所在电脑另开 PowerShell，指定回环地址与本地模型目录。下面的目录变量仅在模型装在非默认位置时才需要设置。

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11438'
$env:OLLAMA_NO_CLOUD = '1'
# $env:OLLAMA_MODELS = '已有的模型目录'
ollama serve
```

另一个终端在 server 目录运行以下命令。端口选项省略时使用 11434。

```powershell
uv run python -m app.review_jobs --watch --ollama deepseek-r1:1.5b --ollama-port 11438
```

仅重试一份已降级或核算失败的报告时，可用 `uv run python -m app.review_jobs --report 报告ID --retry --ollama deepseek-r1:1.5b --ollama-port 11438`。重新排队与领取在同一事务内完成。已完成的 READY 报告不会被覆盖。仅添加 --report 不会重开已结束的任务。

本地适配器只请求 127.0.0.1，先检查模型元数据，拒绝云端标签和远程别名。模型只收到匿名指标、可选结论和证据编号。先保存数值，交易不等待推理。输出需通过结构和完整引用校验，金额、比例与提示文字由服务端按本轮的冻结数据生成。无效输出降级，超时按任务重试规则处理。日志记录耗时和 token 计数。

原有 `--model` 兼容自定义 HTTPS 服务，与 `--deepseek`、`--ollama` 互斥。为 FINSEED_REVIEW_URL 配置兼容 Chat Completions 的完整 HTTPS 地址，同时提供 FINSEED_REVIEW_KEY 和 FINSEED_REVIEW_MODEL。不会读取 DeepSeek 专用密钥。

## 代码导读

- [invest.py](./app/invest.py) 实现历史样本与盘中账户、下单、查询和重置。迁移 `0002` 增加四张表，原有回放记录保留。两种模式共用 `trading.book` 计算持仓、现金和已实现收益。
- [quotes.py](./app/quotes.py) 管理报价和交易时段。在独立终端执行 `uv run python -m app.quotes --watch`。一次性检查可执行 `uv run python -m app.quotes --count 3`。启动 API 不会主动访问外网。

- [market.py](./app/market.py) 读取与日线核对过的两份 5 分钟 CSV。固定验证首批 2026-07-21 至 12-22 的 105 个完整交易日，要求两标的逐时点对齐、单位正确、日 OHLC 匹配。先校验再单事务导入，内容相同复用版本。变更日期范围时需显式更新验收清单。数据库保存无时区 UTC，接口输出北京时间。每个标的最多返回截至当前进度的 164 根。
- [main.py](./app/main.py) 定义回放端点，每条写命令只有一个事务。[schemas.py](./app/schemas.py) 声明输入和输出，禁止客户端指定成交价、余额或用户。
- [replay.py](./app/replay.py) 按用户和局限制访问，锁定会话后检查命令与版本。开局锁本机用户。每次新意图使用新 commandId，结果未知时原键同参重试。相同请求取原结果，重试旧命令后再 GET 当前快照。行情按冻结版本和原截止点重建。SQLite 使用显式写事务，MySQL 使用行锁。
- [trading.py](./app/trading.py) 管理资金与成本。当前价不足不推进。下一根开盘跳涨导致资金不足时推进、拒单、重估，保留订单，不产生成交或资金流水。金额用整数千分之一元。chart equity 从起点开始逐根扫描，跳日仍保留中间估值。
- [models.py](./app/models.py) 定义持久化模型。迁移 0003 增加计划，0004 增加持仓周期、报告和任务。正式登录和奖励尚未实现。

## 回归检查

```powershell
uv run pytest -q
uv run ruff check app tests migrations
uv run alembic check
```

已启动联调 Vite、FastAPI 和仅带 `--watch` 的数值任务进程时，可在 server 额外执行以下命令。需 Node 22、可加载的 Playwright 和 Chromium。可指定 CHROME_PATH 指向 Chrome，使用外部安装时让 NODE_PATH 包含对应的 node_modules。

```powershell
node tests/review_browser.cjs http://127.0.0.1:5174 http://127.0.0.1:8000/api/v1
```

浏览器脚本使用新上下文，创建一局练习并保留记录。验证计划提交、清缓存刷新、桌面与移动视口深链，再通过 Vite 中的报告客户端读取服务端报告与证据。完整报告面板由 `web/tests/report_browser.cjs` 覆盖。

真实模型测试默认跳过。在单独的 PowerShell 中执行以下命令，第一项只在临时库验证本机模型。第二项还需要前端、API 和已启用对应模型的常驻任务进程。它会等待 READY，检查结果和每条引用是否能定位正确的成交。

```powershell
$env:FINSEED_TEST_OLLAMA = 'deepseek-r1:1.5b'
$env:FINSEED_TEST_OLLAMA_PORT = '11438'
uv run pytest -q -s --log-cli-level=INFO tests/test_ollama.py::test_installed_model
$env:FINSEED_EXPECT_MODEL = $env:FINSEED_TEST_OLLAMA
node tests/review_browser.cjs
```

pytest 默认使用独立临时 SQLite。要重跑 MySQL 测试，给当前终端设置 `FINSEED_TEST_URL` 指向一次性空 MySQL 数据库，再运行 pytest。测试检测到已有表会拒绝运行，结束后保留该测试库供检查。测试环境和开发库请分开。严禁把凭据提交到 Git。

演示范围包括默认与非默认起点、短持仓、一买一清、双标的持仓、部分卖出、跳空拒单、终局、旧请求、并发命令、故障回滚和归属校验。自由投资回归另覆盖跨模式账户隔离、重置、过期报价和休市只读。
