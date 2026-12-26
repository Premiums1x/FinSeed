"""Migrate and seed one disposable database per test run, shared by both modes."""

import os

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, select
from sqlalchemy.orm import Session

from app.db import ROOT, connect
from app.main import create_app
from app.market import import_data
from app.models import Bar


@pytest.fixture(scope="session")
def engine(tmp_path_factory):
    url = (
        os.getenv("FINSEED_TEST_URL")
        or "sqlite:///" + (tmp_path_factory.mktemp("db") / "test.db").as_posix()
    )
    db = connect(url)
    try:
        if inspect(db).get_table_names():
            pytest.fail("Use an empty dedicated test database")
        with pytest.MonkeyPatch.context() as mp:
            mp.setenv("FINSEED_DATABASE_URL", url)
            command.upgrade(Config(str(ROOT / "alembic.ini")), "head")
        assert import_data(db)[1] == 10080
        assert import_data(db)[1] == 0
        with Session(db) as s:
            assert s.scalar(select(func.count()).select_from(Bar)) == 10080
        yield db
    finally:
        db.dispose()


@pytest.fixture
def client(engine):
    with TestClient(create_app(engine)) as c:
        yield c
