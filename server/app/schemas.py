from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator
from pydantic.alias_generators import to_camel


class Schema(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, extra="forbid")


class Create(Schema):
    command_id: str = Field(min_length=1, max_length=128, pattern=r"\S")
    dataset_id: str = Field(min_length=1, max_length=64)
    start_at: str


class Write(Schema):
    command_id: str = Field(min_length=1, max_length=128, pattern=r"\S")
    expected_version: StrictInt = Field(ge=0)


class Advance(Write):
    mode: Literal["BAR", "NEXT_DAY"]


class Plan(Schema):
    reason: str | None = Field(default=None, max_length=60)
    target_weight_bps: StrictInt | None = Field(default=None, ge=0, le=10000)
    holding_bars: StrictInt | None = Field(default=None, ge=1, le=5040)

    @field_validator("reason", mode="before")
    @classmethod
    def trim(cls, value):
        return (value.strip() or None) if isinstance(value, str) else value


class RecordedPlan(Plan):
    decision_version: int
    decision_seq: int
    decision_at: str
    decision_close_mills: int


class Trade(Write):
    symbol: str
    side: Literal["BUY", "SELL"]
    quantity: StrictInt = Field(ge=1, le=9007199254740991)
    plan: Plan | None = None

    @model_validator(mode="after")
    def buy_only(self):
        if self.plan and not self.plan.model_dump(exclude_none=True):
            self.plan = None
        if self.plan and self.side != "BUY":
            raise ValueError("Only buys support plans")
        return self


class Instrument(Schema):
    symbol: str
    name: str
    unit: Literal["股", "份"]


class Options(Schema):
    dataset_id: str
    starts: list[str]
    default_start_at: str
    symbols: list[Instrument]


class Bar(Schema):
    at: str
    open_mills: int
    high_mills: int
    low_mills: int
    close_mills: int
    volume: int


class Quote(Instrument):
    previous_close_mills: int | None
    bars: list[Bar]


class Preview(Schema):
    start_at: str
    quotes: list[Quote]


class Account(Schema):
    initial_mills: int
    cash_mills: int
    market_value_mills: int
    total_mills: int
    realized_mills: int
    unrealized_mills: int
    pnl_mills: int


class Position(Schema):
    symbol: str
    quantity: int
    cost_mills: int
    market_value_mills: int
    unrealized_mills: int


class Snapshot(Preview):
    id: str
    dataset_id: str
    rules_version: str
    version: int
    current_at: str
    status: Literal["ACTIVE", "FINISHED"]
    has_next_day: bool
    account: Account
    positions: list[Position]


class Fill(Schema):
    plan: RecordedPlan | None = None
    id: str
    symbol: str
    side: Literal["BUY", "SELL"]
    quantity: int
    bar_end_at: str
    price_mills: int
    amount_mills: int
    realized_mills: int | None
    cash_after_mills: int


class Result(Schema):
    status: Literal["FILLED", "REJECTED"]
    reason: str | None
    fill: Fill | None
    snapshot: Snapshot


class Fills(Schema):
    version: int
    items: list[Fill]


class Point(Schema):
    at: str
    closes_mills: dict[str, int]
    total_mills: int
    cash_mills: int
    pnl_mills: int


class Equity(Schema):
    version: int
    items: list[Point]
