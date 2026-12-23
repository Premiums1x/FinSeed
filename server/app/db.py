import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")


class Base(DeclarativeBase):
    pass


def database_url():
    return os.getenv("FINSEED_DATABASE_URL") or f"sqlite:///{(ROOT / 'demo.sqlite3').as_posix()}"


def connect(url=None):
    engine = create_engine(url or database_url(), pool_pre_ping=True, hide_parameters=True)
    if engine.dialect.name == "sqlite":

        @event.listens_for(engine, "connect")
        def sqlite_config(db, _):
            db.isolation_level = None
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA busy_timeout=10000")

        @event.listens_for(engine, "begin")
        def begin(conn):
            # Explicit transactions give the same read snapshot across all queries.
            conn.exec_driver_sql(
                "BEGIN IMMEDIATE" if conn.get_execution_options().get("writer") else "BEGIN"
            )

    return engine
