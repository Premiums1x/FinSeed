"""Verified local sample, immutable datasets and time-bounded market reads."""

import csv
from datetime import UTC, datetime, time, timedelta, timezone
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

from sqlalchemy import func, insert, select
from sqlalchemy.orm import Session

from .db import ROOT, connect
from .models import Bar, Dataset, Instrument, User

BEIJING = timezone(timedelta(hours=8))
SYMBOLS = {"600519": ("贵州茅台", "股"), "510300": ("华泰柏瑞沪深300ETF", "份")}
OWNER = "local-demo"
DAY = 48
FIELDS = ["open", "high", "low", "close"]
TIMES = [time(m // 60, m % 60) for base in (570, 780) for m in range(base + 5, base + 121, 5)]
SAMPLES = ROOT.parent / "market-lab"


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.body = {"code": code, "message": message}


def unavailable():
    return ApiError(503, "MARKET_DATA_UNAVAILABLE", "行情数据尚未导入或不完整")


def now():
    return datetime.now(UTC).replace(tzinfo=None)


def iso(dt):
    return dt.replace(tzinfo=UTC).astimezone(BEIJING).isoformat(timespec="seconds")


def mills(raw):
    x = Decimal(raw) * 1000
    if not x.is_finite() or not 0 < x < 10**10 or x != int(x):
        raise ValueError(f"价格精度或范围异常 {raw}")
    return int(x)


def parse_file(root: Path, symbol):
    file = root / "intraday" / f"{symbol}-replay-5m.csv"
    unit = "shares" if symbol == "600519" else "units"
    rows = []
    last = None
    with file.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        if next(reader) != ["time", *FIELDS, "volume_" + unit]:
            raise ValueError("行情列名或数量单位不匹配")
        for i, (stamp, o, h, l, c, v) in enumerate(reader):
            at = datetime.strptime(stamp, "%Y-%m-%d %H:%M").replace(tzinfo=BEIJING)
            o, h, l, c = map(mills, (o, h, l, c))
            if not l <= min(o, c) <= max(o, c) <= h or not v.isdecimal():
                raise ValueError(f"{symbol} 行情数据异常 {stamp}")
            if at.time() != TIMES[i % DAY] or (last is not None and at <= last):
                raise ValueError(f"{symbol} 时间缺失或重复 {stamp}")
            last = at
            rows.append(
                {
                    "symbol": symbol,
                    "seq": i,
                    "end_at": at.astimezone(UTC).replace(tzinfo=None),
                    "o": o,
                    "h": h,
                    "l": l,
                    "c": c,
                    "volume": int(v),
                }
            )
    if not rows or len(rows) % DAY:
        raise ValueError("交易日不完整")
    with (root / f"{symbol}.csv").open(encoding="utf-8-sig") as f:
        daily = [r for r in csv.DictReader(f) if "2026-07-21" <= r["date"] <= "2026-12-22"]
    if len(daily) != 105 or len(rows) != len(daily) * DAY:
        raise ValueError("首批样本应包含 105 个完整交易日")
    for n, r in enumerate(daily):
        chunk = rows[n * DAY : (n + 1) * DAY]
        actual = [
            chunk[0]["o"],
            max(b["h"] for b in chunk),
            min(b["l"] for b in chunk),
            chunk[-1]["c"],
        ]
        if any(iso(b["end_at"])[:10] != r["date"] for b in chunk) or actual != [
            mills(r[k]) for k in FIELDS
        ]:
            raise ValueError(f"{symbol} 与日线不一致 {r['date']}")
    return rows


def import_data(engine, root=SAMPLES):
    series = [parse_file(root, s) for s in SYMBOLS]
    if [r["end_at"] for r in series[0]] != [r["end_at"] for r in series[1]]:
        raise ValueError("两标的行情时钟不一致")
    digest = sha256(b"sina-5m-raw-v1")
    for rows in series:
        for b in rows:
            digest.update((",".join(map(str, b.values())) + "\n").encode())
    key = digest.hexdigest()
    size = len(series[0])
    starts = [iso(r["end_at"]) for r in series[0][17::DAY]]
    with Session(engine) as db, db.begin():
        if db.get(Dataset, key):
            count = db.scalar(select(func.count()).select_from(Bar).where(Bar.dataset_id == key))
            if count != size * 2:
                raise unavailable()
            return key, 0
        if not db.get(User, OWNER):
            db.add(User(id=OWNER))
        for symbol, (name, unit) in SYMBOLS.items():
            if not db.get(Instrument, symbol):
                db.add(Instrument(symbol=symbol, name=name, unit=unit))
        db.add(
            Dataset(
                id=key,
                manifest={
                    "source": "sina",
                    "minutes": 5,
                    "adjustment": "raw",
                    "symbols": list(SYMBOLS),
                },
                size=size,
                starts=starts,
                published_at=now(),
            )
        )
        db.flush()
        for rows in series:
            db.execute(insert(Bar), [dict(b, dataset_id=key) for b in rows])
    return key, 2 * size


def latest(db):
    dataset = db.scalar(
        select(Dataset).order_by(Dataset.published_at.desc(), Dataset.id.desc()).limit(1)
    )
    if dataset is None:
        raise unavailable()
    return dataset


def start_index(ds, stamp):
    if stamp not in ds.starts:
        raise ApiError(422, "INVALID_START", "请选择有效交易日的 11:00")
    return ds.starts.index(stamp) * DAY + 17


def instrument(symbol):
    name, unit = SYMBOLS[symbol]
    return {"symbol": symbol, "name": name, "unit": unit}


def window(db, key, lo, hi):
    data = {s: [] for s in SYMBOLS}
    for bar in db.scalars(
        select(Bar)
        .where(Bar.dataset_id == key, Bar.seq.between(lo, hi))
        .order_by(Bar.symbol, Bar.seq)
    ):
        data[bar.symbol].append(bar)
    if any(len(v) != hi - lo + 1 for v in data.values()):
        raise unavailable()
    return data


def quotes(db, key, seq):
    lo = max(0, seq - 163)
    rows = window(db, key, lo, seq)
    prev = seq // DAY * DAY - 1
    return [
        dict(
            **instrument(s),
            previousCloseMills=bars[prev - lo].c if prev >= 0 else None,
            bars=[
                {
                    "at": iso(b.end_at),
                    "openMills": b.o,
                    "highMills": b.h,
                    "lowMills": b.l,
                    "closeMills": b.c,
                    "volume": b.volume,
                }
                for b in bars
            ],
        )
        for s, bars in rows.items()
    ]


if __name__ == "__main__":
    key, count = import_data(connect())
    print(f"dataset={key} inserted={count}")
