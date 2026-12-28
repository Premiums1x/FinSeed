"""Wire types for the replay review, shared with the worker."""

from typing import Literal

from .schemas import Bar, Fill, RecordedPlan, Schema

Status = Literal["PENDING", "PROCESSING", "READY", "DEGRADED", "FAILED"]


class Summary(Schema):
    id: str
    symbol: str
    status: Status
    opening_fill_id: str
    closing_fill_id: str
    cutoff_at: str
    cutoff_version: int | None
    realized_mills: int | None


class Reports(Schema):
    version: int
    items: list[Summary]


class ArchiveItem(Summary):
    session_id: str
    start_at: str


class Archive(Schema):
    items: list[ArchiveItem]
    next_cursor: str | None


class SessionCard(Schema):
    id: str
    start_at: str
    current_at: str
    status: str
    version: int
    report_count: int
    updated_at: str


class SessionList(Schema):
    items: list[SessionCard]
    next_cursor: str | None


class Profile(Schema):
    id: str
    kind: Literal["LOCAL_DEMO"]
    session_count: int
    report_count: int
    latest_report: ArchiveItem | None


class Context(Schema):
    session_id: str
    version: int
    symbol: str
    fill_id: str
    decision_at: str
    anchor_at: str
    bars: list[Bar]


class Evidence(Schema):
    id: str
    fill: Fill
    decision_at: str
    remaining_quantity: int
    remaining_cost_mills: int


class Trial(Schema):
    max_qty: int
    actual_qty: int
    planned_qty: int | None
    planned_realized_mills: int | None
    planned_low_mills: int | None
    planned_weight_bps: int | None
    decision_total_mills: int
    entry_total_mills: int
    entry_close_mills: int
    decision_close_mills: int


class PathPoint(Schema):
    at: str
    pnl_mills: int


class Metrics(Schema):
    holding_bars: int
    spent_mills: int
    realized_mills: int
    return_bps: int
    entry_weight_bps: int
    deviation_bps: int | None
    low_at: str
    low_close_mills: int
    low_unrealized_mills: int
    path: list[PathPoint]
    trial: Trial | None
    trial_reason: Literal["MULTIPLE_FILLS", "NO_TARGET", "ZERO_QUANTITY"] | None


class Finding(Schema):
    code: Literal["OVER_TARGET", "UNDER_TARGET", "CLOSED_GAIN", "CLOSED_LOSS", "PARTIAL_EXIT"]
    evidence_ids: list[str]
    text: str
    topic: str


class Explanation(Schema):
    model: str
    prompt_version: str
    findings: list[Finding]


class Detail(Summary):
    session_id: str
    dataset_id: str
    rules_version: str
    cutoff_seq: int
    plan: RecordedPlan | None
    metrics: Metrics | None
    evidence: list[Evidence]
    content: Explanation | None
    limitations: list[str]
    failure_code: str | None
    retryable: bool
