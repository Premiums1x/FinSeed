"""Two independent clocks. The API never contacts the quote provider."""

import argparse
import csv
import io
import time
from datetime import datetime, timedelta
from functools import lru_cache
from hashlib import sha256
from urllib.request import urlopen

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import connect
from .market import BEIJING, OWNER, SAMPLES, SYMBOLS, mills, unavailable
from .models import QuoteFrame, User

OPENING = 3
TTL = timedelta(seconds=15)
LIVE = "LIVE"
SAMPLE = SAMPLES / "intraday" / "quotes-20261223-100730.csv"
URL = "https://qt.gtimg.cn/q=" + ",".join("sh" + s for s in SYMBOLS)

# SSE notices 20251222_10802507 and 20261223_10841920. Unknown years stay read-only.
CLOSURES = {
    2026: [(101, 103), (215, 223), (404, 406), (501, 505), (619, 621), (925, 927), (1001, 1007)],
    2027: [(101, 103), (205, 213), (403, 405), (501, 505), (609, 609), (915, 915), (1001, 1007)],
}


def now():
    return datetime.now(BEIJING)


def continuous(at):
    d = at.month * 100 + at.day
    t = at.hour * 100 + at.minute
    return (
        at.weekday() < 5
        and at.year in CLOSURES
        and not any(a <= d <= b for a, b in CLOSURES[at.year])
        and (930 <= t < 1130 or 1300 <= t < 1457)
    )


def parse(symbol, source, values):
    last, prev, opening, high, low, lots, bid, ask = values
    if source.utcoffset() != BEIJING.utcoffset(None) or symbol not in SYMBOLS:
        raise ValueError("unexpected market or time zone")
    stamp = source.isoformat(timespec="seconds")
    prices = [mills(x) for x in (last, prev, opening, high, low)]
    if not (prices[4] <= prices[0] <= prices[3]) or int(lots) < 0:
        raise ValueError("invalid OHLC or volume")
    return {
        "id": f"{symbol}@{stamp}",
        "symbol": symbol,
        "sourceTime": stamp,
        "name": SYMBOLS[symbol][0],
        "unit": SYMBOLS[symbol][1],
        "kind": "STOCK" if symbol == "600519" else "ETF",
        "digits": 2 if symbol == "600519" else 3,
        "lastMills": prices[0],
        "previousCloseMills": prices[1],
        "openMills": prices[2],
        "highMills": prices[3],
        "lowMills": prices[4],
        "volumeLots": int(lots),
        "bidMills": mills(bid) if bid and float(bid) else None,
        "askMills": mills(ask) if ask and float(ask) else None,
    }


@lru_cache(maxsize=1)
def sample():
    try:
        data = SAMPLE.read_bytes()
        frames = {}
        rows = csv.reader(io.StringIO(data.decode("utf-8-sig")))
        next(rows, None)
        for received, _, symbol, stamp, *values in rows:
            batch = frames.setdefault(received, {})
            if symbol in batch:
                raise ValueError("duplicate")
            batch[symbol] = parse(symbol, datetime.fromisoformat(stamp), values)
        if len(frames) <= OPENING or any(set(row) != set(SYMBOLS) for row in frames.values()):
            raise ValueError("incomplete")
        return sha256(data.replace(b"\r\n", b"\n")).hexdigest(), [
            QuoteFrame(id=i, received_at=at, quotes=row)
            for i, (at, row) in enumerate(sorted(frames.items()))
        ]
    except (OSError, ValueError, ArithmeticError, csv.Error) as exc:
        raise unavailable() from exc


def decode(text):
    batch = {}
    for line in text.strip().splitlines():
        f = line.split("~")
        if len(f) < 35 or not line.startswith("v_sh" + f[2] + "=") or f[2] in batch:
            raise ValueError("invalid Tencent quote")
        source = datetime.strptime(f[30], "%Y%m%d%H%M%S").replace(tzinfo=BEIJING)
        batch[f[2]] = parse(f[2], source, [f[i] for i in (3, 4, 5, 33, 34, 6, 9, 19)])
    if set(batch) != set(SYMBOLS):
        raise ValueError("incomplete quote batch")
    return batch


def publish(db, batch, received):
    # Serialize publication and order decisions for this single-user application.
    if not db.get(User, OWNER, with_for_update=True):
        raise unavailable()
    latest = db.scalar(select(QuoteFrame).order_by(QuoteFrame.id.desc()).limit(1))
    if set(batch) != set(SYMBOLS):
        raise ValueError("incomplete batch")
    for symbol, q in batch.items():
        if datetime.fromisoformat(q["sourceTime"]) > received:
            raise ValueError("future quote")
        if latest:
            prev = latest.quotes[symbol]
            if q["sourceTime"] < prev["sourceTime"] or (q["id"] == prev["id"] and q != prev):
                raise ValueError("regressing or inconsistent quote")
    if latest and (
        latest.quotes == batch or received <= datetime.fromisoformat(latest.received_at)
    ):
        return False
    db.add(QuoteFrame(received_at=received.isoformat(timespec="milliseconds"), quotes=batch))
    return True


def window(db, live, game):
    if live:
        rows = list(db.scalars(select(QuoteFrame).order_by(QuoteFrame.id.desc()).limit(180)))
        return LIVE, rows[::-1]
    feed, frames = sample()
    if game and game.feed != feed:
        raise unavailable()
    return feed, frames[: (game.cursor if game else OPENING) + 1]


def describe(frames, live, active):
    market = {
        "mode": "LIVE" if live else "SAMPLE",
        "source": "腾讯行情",
        "status": "UNAVAILABLE",
        "receivedAt": None,
        "range": None,
        "progress": None,
        "quotes": [],
    }
    if not frames:
        return market
    last = frames[-1]
    received = datetime.fromisoformat(last.received_at)
    clock = now() if live else received
    status = "OPEN" if active else "READONLY"
    if live:
        if not continuous(clock):
            status = "CLOSED"
    else:
        total = len(sample()[1])
        market["progress"] = {"read": len(frames), "total": total}
        if len(frames) == total:
            status = "ENDED"
    stamps = []
    for symbol, q in last.quotes.items():
        source = datetime.fromisoformat(q["sourceTime"])
        valid = source <= received <= clock <= source + TTL and (not live or continuous(source))
        samples = {}
        for frame in frames:
            p = frame.quotes[symbol]
            at = p["sourceTime"]
            if at[:10] == q["sourceTime"][:10]:
                samples[at] = {"at": at, "lastMills": p["lastMills"], "volumeLots": p["volumeLots"]}
        stamps.extend(samples)
        market["quotes"].append(
            dict(q, status="VALID" if valid else "STALE", samples=list(samples.values()))
        )
    market.update(status=status, receivedAt=last.received_at)
    if not live:
        stamps.extend(q["sourceTime"] for q in sample()[1][-1].quotes.values())
    market["range"] = {"from": min(stamps), "to": max(stamps)}
    return market


def collect():
    parser = argparse.ArgumentParser(description="Batch quotes for the local simulator")
    parser.add_argument("--watch", action="store_true", help="poll during continuous trading only")
    parser.add_argument("--count", type=int, default=1, help="bounded diagnostic samples")
    args = parser.parse_args()
    if not 1 <= args.count <= 60:
        parser.error("--count must be 1..60")
    engine = connect().execution_options(writer=True)
    remaining = args.count
    while args.watch or remaining:
        if args.watch and not continuous(now()):
            time.sleep(30)
            continue
        try:
            with urlopen(URL, timeout=8) as response:
                batch = decode(response.read(65536).decode("gb18030"))
            received = now()
            with Session(engine) as db, db.begin():
                saved = publish(db, batch, received)
            print(
                received.isoformat(),
                "saved" if saved else "unchanged",
                *(q["id"] for q in batch.values()),
                flush=True,
            )
        except (ValueError, ArithmeticError, OSError) as exc:
            if not args.watch:
                raise
            print("quote unavailable", type(exc).__name__, flush=True)
        remaining -= 1
        if args.watch or remaining:
            time.sleep(5)


if __name__ == "__main__":
    collect()
