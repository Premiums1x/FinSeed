"""Local-only FastAPI entry point. Authentication is intentionally not exposed."""

import logging
import time

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from . import invest, market, replay, reports, review_jobs, trading
from . import report_schema as review
from . import schemas as dto
from .db import connect
from .market import ApiError

log = logging.getLogger("uvicorn.error")
BASE = "/api/v1/replay"


def create_app(engine=None):
    engine = engine if engine is not None else connect()
    writer = engine.execution_options(writer=True)
    api = FastAPI(title="FinSeed · 本地模拟投资", version="0.1.0")
    api.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )
    api.add_middleware(
        CORSMiddleware,
        allow_origins=[
            f"http://{h}:{p}" for h in ("localhost", "127.0.0.1") for p in (5173, 5174, 5175, 5196)
        ],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    @api.middleware("http")
    async def timing(request: Request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        log.info(
            "%s %s %s %.1fms",
            request.method,
            request.url.path,
            response.status_code,
            (time.perf_counter() - start) * 1000,
        )
        return response

    @api.exception_handler(ApiError)
    async def business_error(_, exc):
        return JSONResponse(exc.body, status_code=exc.status)

    @api.exception_handler(RequestValidationError)
    async def invalid(_, exc):
        qty = any("quantity" in e["loc"] for e in exc.errors())
        return JSONResponse(
            {
                "code": "INVALID_QUANTITY" if qty else "INVALID_INPUT",
                "message": "数量必须为正整数" if qty else "请检查请求参数",
            },
            status_code=422,
        )

    @api.exception_handler(SQLAlchemyError)
    async def database_error(_, exc):
        log.error("database error %s", type(exc).__name__)
        return JSONResponse(
            {"code": "DATABASE_UNAVAILABLE", "message": "存储暂不可用，请使用原操作编号重试"},
            status_code=503,
        )

    @api.get("/health")
    def health():
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "ok", "database": engine.dialect.name}

    @api.get("/api/v1/me", response_model=review.Profile)
    def me():
        with Session(engine) as db:
            return reports.profile(db)

    @api.get("/api/v1/reports", response_model=review.Archive)
    def report_archive(
        limit: int | None = Query(default=None),
        cursor: str | None = Query(default=None),
        symbol: str | None = Query(default=None),
        status: str | None = Query(default=None),
        sessionId: str | None = Query(default=None),
    ):
        with Session(engine) as db:
            return reports.archive(
                db, limit=limit, cursor=cursor, symbol=symbol, status=status, session_id=sessionId
            )

    @api.get(BASE + "/sessions", response_model=review.SessionList)
    def session_archive(limit: int | None = Query(default=None), cursor: str | None = Query(default=None)):
        with Session(engine) as db:
            return reports.sessions(db, limit=limit, cursor=cursor)

    @api.get(BASE + "/options", response_model=dto.Options)
    def options():
        with Session(engine) as db:
            ds = market.latest(db)
            return {
                "datasetId": ds.id,
                "starts": ds.starts,
                "defaultStartAt": ds.starts[1],
                "symbols": [market.instrument(s) for s in market.SYMBOLS],
            }

    @api.get(BASE + "/preview", response_model=dto.Preview)
    def preview(startAt: str = Query()):
        with Session(engine) as db:
            ds = market.latest(db)
            seq = market.start_index(ds, startAt)
            return {"startAt": startAt, "quotes": market.quotes(db, ds.id, seq)}

    def write(sid, action, intent):
        # A command ID may race across different sessions. A unique key protects
        # the ledger. Retry in a fresh transaction after a conflicting insert.
        for attempt in range(2):
            try:
                with Session(writer) as db, db.begin():
                    status, data = replay.command(db, sid, action, intent)
                    if status == 200:
                        model = dto.Result if action == "orders" else dto.Snapshot
                        response = model.model_validate(data)
                    else:
                        response = JSONResponse(data, status_code=status)
                return response
            except IntegrityError:
                if attempt:
                    raise

    @api.post(BASE + "/sessions", response_model=dto.Snapshot)
    def create(intent: dto.Create):
        return write(None, "create", intent)

    path = BASE + "/sessions/{sid}"

    @api.get(path, response_model=dto.Snapshot)
    def read(sid: str):
        with Session(engine) as db:
            game = replay.owned(db, sid)
            return replay.expand(db, replay.snapshot(db, game), game.current)

    @api.post(path + "/advance", response_model=dto.Snapshot)
    def advance(sid: str, intent: dto.Advance):
        return write(sid, "advance", intent)

    @api.post(path + "/orders", response_model=dto.Result)
    def order(sid: str, intent: dto.Trade):
        return write(sid, "orders", intent)

    @api.get(path + "/fills", response_model=dto.Fills)
    def fills(sid: str):
        with Session(engine) as db:
            game = replay.owned(db, sid)
            plans = trading.recorded_plans(db, game)
            return {
                "version": game.version,
                "items": [
                    trading.fill_view(f, plans.get(f.order_id))
                    for f in reversed(trading.history(db, game))
                ],
            }

    @api.get(path + "/equity", response_model=dto.Equity)
    def equity(sid: str):
        with Session(engine) as db:
            game = replay.owned(db, sid)
            bars = market.window(db, game.dataset_id, game.start, game.current)
            return {"version": game.version, "items": trading.curve(db, game, bars)}

    @api.get(path + "/reports", response_model=review.Reports)
    def report_list(sid: str):
        with Session(engine) as db:
            return reports.listing(db, sid)

    @api.get(path + "/fills/{fid}/context", response_model=review.Context)
    def fill_context(sid: str, fid: str):
        with Session(engine) as db:
            return reports.context(db, sid, fid)

    @api.get("/api/v1/reports/{rid}", response_model=review.Detail)
    def read_report(rid: str):
        with Session(engine) as db:
            return reports.detail(db, reports.owned(db, rid))

    @api.post("/api/v1/reports/{rid}/retry", response_model=review.Detail)
    def retry_report(rid: str):
        with Session(writer) as db, db.begin():
            return review_jobs.retry(db, rid)

    api.include_router(invest.router(engine, live=False))
    api.include_router(invest.router(engine, live=True))
    return api


app = create_app()
