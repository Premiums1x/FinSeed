"""FinSeed day-end collector. Python 3.12, no external packages."""
from sources import CODES, FUND, fetch

import argparse
import csv
from datetime import date, datetime, timedelta, timezone
import io
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
from contextlib import closing

ROOT = Path(__file__).resolve().parent
TZ = timezone(timedelta(hours=8))
FIRST = date(2025, 1, 1)
FIELDS = ('date', 'open', 'high', 'low', 'close', 'volume_lots')


def database(path):
    db = sqlite3.connect(path, timeout=15)
    db.execute("""CREATE TABLE IF NOT EXISTS history(
        code TEXT NOT NULL, day TEXT NOT NULL, payload TEXT NOT NULL,
        changed_at TEXT NOT NULL, PRIMARY KEY(code,day))""")
    return db


def history(db, code):
    return dict(db.execute("SELECT day,payload FROM history WHERE code=? ORDER BY day", (code,)))


def update(db, code, until, stamp):
    existing = history(db, code)
    last = date.fromisoformat(max(existing)) if existing else FIRST
    start = max(FIRST, last-timedelta(days=14))
    result = fetch(code, start, until)
    missing = {d for d in existing if start.isoformat() <= d <= until.isoformat()} - result.keys()
    if missing:
        raise ValueError(f"回查遗漏 {min(missing)}，保留原记录")
    changed = []
    added = 0
    for day, values in result.items():
        payload = json.dumps([str(x) for x in values])
        if existing.get(day) != payload:
            changed.append((code, day, payload, stamp))
            added += day not in existing
    with db:
        db.executemany("""INSERT INTO history VALUES (?,?,?,?)
            ON CONFLICT(code, day) DO UPDATE SET
            payload=excluded.payload,changed_at=excluded.changed_at""", changed)
    print(f"{code} {start}..{until} 收到 {len(result)} 新增 {added} 修订 {len(changed)-added} 最新 {max(result)}", flush=True)


def write_atomic(path, content):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode='w',
                                     encoding='utf-8', newline='') as f:
        tmp = Path(f.name)
        f.write(content)
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def export(db, folder, stamp, failures):
    series = []
    for code in CODES:
        rows = [[day, *json.loads(payload)] for day, payload in history(db, code).items()]
        if rows:
            out = io.StringIO()
            writer = csv.writer(out)
            writer.writerow(('date', 'unit_nav') if code == FUND else FIELDS)
            writer.writerows(rows)
            write_atomic(folder / (code+'.csv'), out.getvalue())
        series.append([[d, *[float(v) for v in values]] for d,*values in rows[-20:]])
    if any(len(points) < 20 for points in series):
        print("有标的不足 20 条，未覆盖现有图表", file=sys.stderr)
        return False
    base = (ROOT/'FinSeed.html').read_text(encoding='utf-8')
    marker = 'id="fs-quotes">'
    before, after = base.split(marker, 1)
    rest = after.split('</script>', 1)[1]
    info = {'series':series, 'failed':failures, 'checked':stamp}
    payload = json.dumps(info, ensure_ascii=False, allow_nan=False)
    write_atomic(folder/'FinSeed-latest.html', before+marker+payload+'</script>'+rest)
    return True


def run(folder=ROOT, now=None):
    now = now or datetime.now(TZ)
    stamp = now.isoformat(timespec='seconds')
    until = now.date() if now.hour >= 16 else now.date()-timedelta(days=1)
    failed = []
    with closing(database(folder/'market.sqlite3')) as db:
        for code in CODES:
            try:
                update(db, code, until, stamp)
            except Exception as exc:
                failed.append(code)
                print(f'{code} 采集失败，沿用缓存。{type(exc).__name__} {exc}', file=sys.stderr)
        published = export(db, folder, stamp, failed)
    return published and not failed


def watch():
    while True:
        try:
            run()
        except Exception as exc:
            print(f"更新异常 {exc}", file=sys.stderr)
        now = datetime.now(TZ)
        next_tick = min(t for day in (0,1) for hour,minute in ((16,10),(22,30))
                        if (t := (now+timedelta(days=day)).replace(
                            hour=hour,minute=minute,second=0,microsecond=0)) > now)
        print("下次检查", next_tick.isoformat(), flush=True)
        while datetime.now(TZ) < next_tick:
            time.sleep(min(60, max(0,(next_tick-datetime.now(TZ)).total_seconds())))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--watch', action='store_true', help='启动后持续运行，每天 16:10 和 22:30 北京时间更新')
    if parser.parse_args().watch:
        watch()
    else:
        sys.exit(0 if run() else 1)
