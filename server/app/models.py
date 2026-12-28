from datetime import datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Mapped
from sqlalchemy.orm import mapped_column as col

from .db import Base


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = col(String(36), primary_key=True)


class Instrument(Base):
    __tablename__ = "instruments"
    symbol: Mapped[str] = col(String(6), primary_key=True)
    name: Mapped[str] = col(String(40))
    unit: Mapped[str] = col(String(8))


class Dataset(Base):
    __tablename__ = "datasets"
    id: Mapped[str] = col(String(64), primary_key=True)
    published_at: Mapped[datetime]
    manifest: Mapped[dict] = col(JSON)
    starts: Mapped[list] = col(JSON)
    size: Mapped[int]


class Bar(Base):
    __tablename__ = "bars"
    dataset_id: Mapped[str] = col(ForeignKey("datasets.id"), primary_key=True)
    symbol: Mapped[str] = col(ForeignKey("instruments.symbol"), primary_key=True)
    seq: Mapped[int] = col(primary_key=True)
    end_at: Mapped[datetime]
    o: Mapped[int] = col(BigInteger)
    h: Mapped[int] = col(BigInteger)
    l: Mapped[int] = col(BigInteger)
    c: Mapped[int] = col(BigInteger)
    volume: Mapped[int] = col(BigInteger)
    __table_args__ = (UniqueConstraint("dataset_id", "symbol", "end_at"),)


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[str] = col(String(36), primary_key=True)
    user_id: Mapped[str] = col(ForeignKey("users.id"))
    mode: Mapped[str] = col(String(16))
    initial: Mapped[int] = col(BigInteger)
    cash: Mapped[int] = col(BigInteger)
    realized: Mapped[int] = col(BigInteger, default=0)
    __table_args__ = (CheckConstraint("cash >= 0"),)


class Position(Base):
    __tablename__ = "positions"
    account_id: Mapped[str] = col(ForeignKey("accounts.id"), primary_key=True)
    symbol: Mapped[str] = col(ForeignKey("instruments.symbol"), primary_key=True)
    quantity: Mapped[int] = col(BigInteger)
    cost: Mapped[int] = col(BigInteger)
    __table_args__ = (
        CheckConstraint("quantity >= 0 AND cost >= 0 AND (quantity > 0 OR cost = 0)"),
    )


class Replay(Base):
    __tablename__ = "replay_sessions"
    id: Mapped[str] = col(String(36), primary_key=True)
    user_id: Mapped[str] = col(ForeignKey("users.id"))
    account_id: Mapped[str] = col(ForeignKey("accounts.id"), unique=True)
    dataset_id: Mapped[str] = col(ForeignKey("datasets.id"))
    rules: Mapped[str] = col(String(24))
    start: Mapped[int]
    current: Mapped[int]
    version: Mapped[int]
    status: Mapped[str] = col(String(16))
    updated_at: Mapped[datetime]
    __table_args__ = (Index("ix_owner_updated", "user_id", "updated_at"),)


class Command(Base):
    __tablename__ = "replay_commands"
    user_id: Mapped[str] = col(ForeignKey("users.id"), primary_key=True)
    key_hash: Mapped[str] = col(String(64), primary_key=True)
    command_id: Mapped[str] = col(String(128))
    session_id: Mapped[str | None] = col(ForeignKey("replay_sessions.id"))
    action: Mapped[str] = col(String(16))
    fingerprint: Mapped[str] = col(String(64))
    http_status: Mapped[int]
    outcome: Mapped[dict] = col(JSON)


class Order(Base):
    __tablename__ = "orders"
    id: Mapped[str] = col(String(36), primary_key=True)
    account_id: Mapped[str] = col(ForeignKey("accounts.id"))
    command_key: Mapped[str] = col(String(64))
    symbol: Mapped[str] = col(ForeignKey("instruments.symbol"))
    side: Mapped[str] = col(String(4))
    quantity: Mapped[int] = col(BigInteger)
    decided_at: Mapped[datetime]
    status: Mapped[str] = col(String(16))
    reason: Mapped[str | None] = col(String(48))
    __table_args__ = (UniqueConstraint("account_id", "command_key"),)


class InvestmentPlan(Base):
    __tablename__ = "investment_plans"
    order_id: Mapped[str] = col(ForeignKey("orders.id"), primary_key=True)
    reason: Mapped[str | None] = col(String(60))
    target_weight_bps: Mapped[int | None]
    holding_bars: Mapped[int | None]
    decision_version: Mapped[int]
    decision_seq: Mapped[int]
    decision_close: Mapped[int] = col(BigInteger)


class Fill(Base):
    __tablename__ = "fills"
    id: Mapped[str] = col(String(36), primary_key=True)
    order_id: Mapped[str] = col(ForeignKey("orders.id"), unique=True)
    account_id: Mapped[str] = col(ForeignKey("accounts.id"))
    symbol: Mapped[str] = col(ForeignKey("instruments.symbol"))
    side: Mapped[str] = col(String(4))
    quantity: Mapped[int] = col(BigInteger)
    price: Mapped[int] = col(BigInteger)
    amount: Mapped[int] = col(BigInteger)
    realized: Mapped[int | None] = col(BigInteger)
    cash_after: Mapped[int] = col(BigInteger)
    bar_end_at: Mapped[datetime]
    __table_args__ = (UniqueConstraint("account_id", "bar_end_at"),)


class Entry(Base):
    __tablename__ = "ledger_entries"
    account_id: Mapped[str] = col(ForeignKey("accounts.id"), primary_key=True)
    seq: Mapped[int] = col(primary_key=True)
    kind: Mapped[str] = col(String(12))
    ref: Mapped[str] = col(String(36))
    delta: Mapped[int] = col(BigInteger)
    cash_after: Mapped[int] = col(BigInteger)
    __table_args__ = (UniqueConstraint("account_id", "kind", "ref"),)


class Cycle(Base):
    __tablename__ = "position_cycles"
    opening_id: Mapped[str] = col(ForeignKey("fills.id"), primary_key=True)
    account_id: Mapped[str] = col(ForeignKey("accounts.id"))
    symbol: Mapped[str] = col(String(6))
    # NULL on closed rows, allowing repeat entries on SQLite and MySQL.
    active_symbol: Mapped[str | None] = col(String(6))
    quantity: Mapped[int] = col(BigInteger)
    closing_id: Mapped[str | None] = col(ForeignKey("fills.id"), unique=True)
    __table_args__ = (
        UniqueConstraint("account_id", "active_symbol"),
        CheckConstraint(
            "(quantity > 0 AND active_symbol IS NOT NULL AND active_symbol = symbol "
            "AND closing_id IS NULL) OR (quantity = 0 AND active_symbol IS NULL "
            "AND closing_id IS NOT NULL)"
        ),
    )


class Report(Base):
    __tablename__ = "position_reports"
    id: Mapped[str] = col(String(36), primary_key=True)
    session_id: Mapped[str] = col(ForeignKey("replay_sessions.id"))
    opening_id: Mapped[str] = col(ForeignKey("position_cycles.opening_id"), unique=True)
    dataset_id: Mapped[str] = col(ForeignKey("datasets.id"))
    rules: Mapped[str] = col(String(24))
    cutoff_version: Mapped[int | None]
    cutoff_seq: Mapped[int]
    cutoff_at: Mapped[datetime]
    status: Mapped[str] = col(String(16))
    packet: Mapped[dict | None] = col(JSON)
    content: Mapped[dict | None] = col(JSON)
    failure: Mapped[str | None] = col(String(48))
    __table_args__ = (UniqueConstraint("session_id", "cutoff_seq"),)


class ReviewJob(Base):
    __tablename__ = "review_jobs"
    report_id: Mapped[str] = col(ForeignKey("position_reports.id"), primary_key=True)
    # MySQL DATETIME defaults to whole seconds, which can round an immediate job up.
    due: Mapped[datetime | None] = col(DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"))
    token: Mapped[str | None] = col(String(36))
    attempts: Mapped[int]
    offline: Mapped[bool]
    __table_args__ = (Index("ix_review_due", "due", "report_id"),)


class Investment(Base):
    """Stable client id. Reset switches the underlying ledger without deleting it."""

    __tablename__ = "investments"
    id: Mapped[str] = col(String(36), primary_key=True)
    user_id: Mapped[str] = col(ForeignKey("users.id"))
    account_id: Mapped[str] = col(ForeignKey("accounts.id"), unique=True)
    feed: Mapped[str] = col(String(64))
    start: Mapped[int]
    version: Mapped[int]
    cursor: Mapped[int]


class InvestCommand(Base):
    __tablename__ = "invest_commands"
    user_id: Mapped[str] = col(ForeignKey("users.id"), primary_key=True)
    key_hash: Mapped[str] = col(String(64), primary_key=True)
    fingerprint: Mapped[str] = col(String(64))
    investment_id: Mapped[str] = col(ForeignKey("investments.id"))
    status: Mapped[int]
    error: Mapped[dict | None] = col(JSON)


class InvestFill(Base):
    __tablename__ = "invest_fills"
    id: Mapped[str] = col(String(36), primary_key=True)
    order_id: Mapped[str] = col(ForeignKey("orders.id"), unique=True)
    account_id: Mapped[str] = col(ForeignKey("accounts.id"))
    seq: Mapped[int]
    frame: Mapped[int]
    quote_id: Mapped[str] = col(String(96))
    quote_time: Mapped[datetime]
    price: Mapped[int] = col(BigInteger)
    realized: Mapped[int | None] = col(BigInteger)
    __table_args__ = (UniqueConstraint("account_id", "seq"),)


class QuoteFrame(Base):
    __tablename__ = "quote_frames"
    id: Mapped[int] = col(primary_key=True, autoincrement=True)
    received_at: Mapped[str] = col(String(40), unique=True)
    quotes: Mapped[dict] = col(JSON)
