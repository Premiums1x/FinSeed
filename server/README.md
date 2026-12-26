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

`GET /health` 只检查数据库连通性。导入后 `GET /api/v1/replay/options` 应提供 105 个日期。通过 [Swagger](http://127.0.0.1:8000/docs) 操作，或访问 [OpenAPI JSON](http://127.0.0.1:8000/openapi.json)。允许本机 localhost 和 127.0.0.1 的 5173、5174、5196 前端端口。仅本机演示使用固定 owner，不对公网开放。

## 代码导读

- [invest.py](./app/invest.py) 实现历史样本与盘中账户、下单、查询和重置。迁移 `0002` 增加四张表，原有回放记录保留。两种模式共用 `trading.book` 计算持仓、现金和已实现收益。
- [quotes.py](./app/quotes.py) 管理报价和交易时段。在独立终端执行 `uv run python -m app.quotes --watch`。一次性检查可执行 `uv run python -m app.quotes --count 3`。启动 API 不会主动访问外网。详见[自由投资接口](../docs/invest-api.md)。

- [market.py](./app/market.py) 读取与日线核对过的两份 5 分钟 CSV。固定验证首批 2026-07-21 至 12-22 的 105 个完整交易日，要求两标的逐时点对齐、单位正确、日 OHLC 匹配。先校验再单事务导入，内容相同复用版本。变更日期范围时需显式更新验收清单。数据库保存无时区 UTC，接口输出北京时间。每个标的最多返回截至当前进度的 164 根。
- [main.py](./app/main.py) 定义 [8 个回放端点](../docs/replay-api.md)，每条写命令只有一个事务。[schemas.py](./app/schemas.py) 声明输入和输出，禁止客户端指定成交价、余额或用户。
- [replay.py](./app/replay.py) 按用户和局限制访问，锁定会话后检查命令与版本。开局锁本机用户。每次新意图使用新 commandId，结果未知时原键同参重试。相同请求取原结果，重试旧命令后再 GET 当前快照。行情按冻结版本和原截止点重建。SQLite 使用显式写事务，MySQL 使用行锁。
- [trading.py](./app/trading.py) 管理资金与成本。当前价不足不推进。下一根开盘跳涨导致资金不足时推进、拒单、重估，保留订单，不产生成交或资金流水。金额用整数千分之一元。chart equity 从起点开始逐根扫描，跳日仍保留中间估值。
- [models.py](./app/models.py) 与 [首版迁移](./migrations/versions/0001_initial.py) 定义行情、身份、会话、账户、持仓、命令、订单、成交与账本。为当前阶段按模块文件划分，尚未实现正式登录、报告任务、盘中采集和奖励。

## 回归检查

```powershell
uv run pytest -q
uv run ruff check app tests migrations
uv run alembic check
```

pytest 默认使用独立临时 SQLite。要重跑 MySQL 测试，给当前终端设置 `FINSEED_TEST_URL` 指向一次性空 MySQL 数据库，再运行 pytest。测试检测到已有表会拒绝运行，结束后保留该测试库供检查。测试环境和开发库请分开。严禁把凭据提交到 Git。

演示范围包括默认与非默认起点、短持仓、一买一清、双标的持仓、部分卖出、跳空拒单、终局、旧请求、并发命令、故障回滚和归属校验。自由投资回归另覆盖跨模式账户隔离、重置、过期报价和休市只读。
