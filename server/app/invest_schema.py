from typing import Literal

from pydantic import Field

from .schemas import Account, Position, Schema, Trade


class Open(Schema):
    command_id: str = Field(min_length=1, max_length=128, pattern=r"\S")


class OrderIntent(Trade):
    quote_id: str = Field(min_length=1, max_length=96)


class Tick(Schema):
    at: str
    last_mills: int
    volume_lots: int


class Quote(Schema):
    id: str
    symbol: str
    name: str
    kind: Literal["STOCK", "ETF"]
    unit: Literal["股", "份"]
    digits: Literal[2, 3]
    status: Literal["VALID", "STALE", "MISSING"]
    last_mills: int
    previous_close_mills: int
    open_mills: int
    high_mills: int
    low_mills: int
    bid_mills: int | None
    ask_mills: int | None
    volume_lots: int
    source_time: str
    samples: list[Tick]


class Market(Schema):
    mode: Literal["SAMPLE", "LIVE"]
    status: Literal["OPEN", "READONLY", "ENDED", "CLOSED", "UNAVAILABLE"]
    source: str
    received_at: str | None
    range: dict[str, str] | None
    progress: dict[str, int] | None
    quotes: list[Quote]


class OrderView(Schema):
    id: str
    symbol: str
    side: Literal["BUY", "SELL"]
    quantity: int
    status: Literal["FILLED"]
    quote_time: str
    fill_id: str


class FillView(Schema):
    id: str
    order_id: str
    symbol: str
    side: Literal["BUY", "SELL"]
    quantity: int
    price_mills: int
    amount_mills: int
    quote_time: str
    realized_mills: int | None
    cash_before_mills: int
    cash_after_mills: int


class CashEntry(Schema):
    id: str
    type: Literal["INITIAL", "BUY", "SELL"]
    amount_mills: int
    balance_mills: int
    at: str
    fill_id: str | None


class Point(Schema):
    at: str
    total_mills: int


class Portfolio(Account):
    id: str
    version: int
    positions: list[Position]
    orders: list[OrderView]
    fills: list[FillView]
    ledger: list[CashEntry]
    history: list[Point]


class State(Schema):
    market: Market
    account: Portfolio | None


class OrderResult(State):
    executed_fill_id: str | None
