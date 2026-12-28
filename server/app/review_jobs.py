"""Bounded leases. Never hold a transaction during a provider call."""

import argparse
import logging
import time
from datetime import timedelta
from http.client import HTTPException
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from . import reports
from .db import connect
from .market import OWNER, ApiError, now
from .models import Replay, Report, ReviewJob

LEASE_SECONDS = 90
MAX_ATTEMPTS = 3
log = logging.getLogger(__name__)


def retry(db, rid):
    job = db.scalar(
        select(ReviewJob)
        .join(Report, ReviewJob.report_id == Report.id)
        .join(Replay, Replay.id == Report.session_id)
        .where(ReviewJob.report_id == rid, Replay.user_id == OWNER)
        .with_for_update()
    )
    if not job:
        raise ApiError(404, "NOT_FOUND", "找不到该报告")
    report = db.get(Report, rid)
    if report.failure == "HISTORICAL":
        raise ApiError(409, "REPORT_NOT_RETRYABLE", "该报告无需重试")
    if report.status in ("DEGRADED", "FAILED"):
        job.attempts, job.due, job.token = 0, now(), None
        report.status, report.failure = "PENDING", None
    elif report.status not in ("PENDING", "PROCESSING"):
        raise ApiError(409, "REPORT_NOT_RETRYABLE", "该报告无需重试")
    return reports.detail(db, report)


def claim(engine, rid=None, *, retry_now=False):
    with Session(engine.execution_options(writer=True)) as db, db.begin():
        if retry_now:
            if not rid:
                raise ValueError("retry requires a report")
            # Requeue and claim under the same lock so an idle worker cannot take it.
            retry(db, rid)
        owned_reports = (
            select(Report.id)
            .join(Replay, Replay.id == Report.session_id)
            .where(Replay.user_id == OWNER)
        )
        stmt = select(ReviewJob).where(
            ReviewJob.due <= now(), ReviewJob.report_id.in_(owned_reports)
        )
        if rid is not None:
            stmt = stmt.where(ReviewJob.report_id == rid)
        job = db.scalar(
            stmt.order_by(ReviewJob.due, ReviewJob.report_id)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if not job:
            return None
        report = db.get(Report, job.report_id)
        if job.attempts >= MAX_ATTEMPTS:
            job.token = job.due = None
            report.status = "DEGRADED" if report.packet else "FAILED"
            report.failure = "LEASE_EXHAUSTED"
            return job.report_id, None, True
        job.token, job.due = str(uuid4()), now() + timedelta(seconds=LEASE_SECONDS)
        job.attempts += 1
        report.status = "PROCESSING"
        return job.report_id, job.token, job.offline


def save(engine, rid, token, *, packet=None, content=None, failure=None, transient=False):
    with Session(engine.execution_options(writer=True)) as db, db.begin():
        job = db.get(ReviewJob, rid, with_for_update=True)
        if not token or job.token != token or not job.due or job.due <= now():
            return False
        report = db.get(Report, rid)
        if packet is not None:
            report.packet = packet
            return True
        job.token = job.due = None
        report.content, report.failure = content, failure
        if transient and job.attempts < MAX_ATTEMPTS:
            job.due = now() + timedelta(seconds=2**job.attempts)
            report.status = "PENDING"
        elif not report.packet:
            report.status = "FAILED"
        else:
            report.status = "READY" if content else "DEGRADED"
        return True


def process(engine, rid=None, provider=None, *, retry_now=False):
    lease = claim(engine, rid, retry_now=retry_now)
    if not lease:
        return False
    rid, token, offline = lease
    if not token:
        return True
    try:
        with Session(engine) as db:
            report = db.get(Report, rid)
            packet = report.packet or reports.build(db, report)
        if not save(engine, rid, token, packet=packet):
            return True
    except (
        ArithmeticError,
        ApiError,
        LookupError,
        ValueError,
        TypeError,
        SQLAlchemyError,
    ) as exc:
        log.warning("Review calculation failed: %s", type(exc).__name__)
        save(engine, rid, token, failure="CALCULATION_FAILED", transient=True)
        return True
    if offline or not provider:
        save(engine, rid, token, failure="HISTORICAL" if offline else "MODEL_DISABLED")
        return True
    from .explanation import ProviderRejected, explain

    try:
        content = explain(packet, provider)
    except (OSError, HTTPException):
        save(engine, rid, token, failure="PROVIDER_UNAVAILABLE", transient=True)
    except ProviderRejected as exc:
        save(engine, rid, token, failure=exc.code)
    except (TypeError, LookupError, ValueError, RecursionError) as exc:
        log.warning("Review response rejected: %s", type(exc).__name__)
        save(engine, rid, token, failure="INVALID_EXPLANATION")
    else:
        save(engine, rid, token, content=content)
    return True


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--watch", action="store_true", help="keep polling for new orders")
    parser.add_argument("--report")
    parser.add_argument("--retry", action="store_true", help="retry one identified report")
    providers = parser.add_mutually_exclusive_group()
    providers.add_argument("--deepseek", action="store_true", help="use the paid DeepSeek API")
    providers.add_argument("--model", action="store_true", help="allow configured HTTPS provider")
    providers.add_argument("--ollama", metavar="MODEL:TAG", help="use a local Ollama model")
    parser.add_argument("--ollama-port", type=int, help="loopback port, default 11434")
    args = parser.parse_args(argv)
    if args.report is not None and not args.report.strip():
        parser.error("--report requires a nonempty ID")
    if args.retry and (not args.report or args.watch):
        parser.error("--retry requires --report and cannot be combined with --watch")
    if args.ollama_port is not None and not args.ollama:
        parser.error("--ollama-port requires --ollama")
    provider = None
    if args.deepseek:
        from .explanation import deepseek

        try:
            provider = deepseek()
        except ValueError as exc:
            parser.error(str(exc))
    if args.model:
        from .explanation import configured

        provider = configured()
        if provider is None:
            parser.error("set FINSEED_REVIEW_URL, FINSEED_REVIEW_KEY and FINSEED_REVIEW_MODEL")
    if args.ollama:
        from .ollama import OllamaProvider

        try:
            provider = OllamaProvider(
                args.ollama, 11434 if args.ollama_port is None else args.ollama_port
            )
        except ValueError as exc:
            parser.error(str(exc))
    logging.basicConfig(level=logging.INFO)
    engine = connect()
    count = 0
    while True:
        try:
            processed = process(engine, args.report, provider, retry_now=args.retry)
        except OperationalError:
            if not args.watch:
                raise
            log.warning("Review store temporarily unavailable, retrying in 5s")
            time.sleep(5)
            continue
        except ApiError as exc:
            parser.error(exc.body["code"])
        if processed:
            count += 1
            if args.retry:
                break
        elif args.watch:
            time.sleep(1)
        else:
            break
    if args.report:
        with Session(engine) as db:
            try:
                report = reports.owned(db, args.report)
            except ApiError as exc:
                parser.error(exc.body["code"])
            print(f"processed={count} status={report.status} failure={report.failure}")
    else:
        print(f"processed={count}")


if __name__ == "__main__":
    main()
