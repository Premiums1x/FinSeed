"""Build the offline demo from the two validated FinSeed files. Python 3.9+."""
import csv
import json
from pathlib import Path
from decimal import Decimal
from datetime import datetime
from collections import Counter

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parent / 'market-lab' / 'intraday'


def read(code):
    rows = {}
    with (DATA / f'{code}-replay-5m.csv').open(encoding='utf-8-sig', newline='') as f:
        for t, *values in list(csv.reader(f))[1:]:
            datetime.strptime(t, '%Y-%m-%d %H:%M')
            exact = [Decimal(x)*1000 for x in values[:4]]
            o,h,l,c = map(int, exact)
            v = int(values[4])
            if (t in rows or [o,h,l,c] != exact or not 0 < l <= min(o,c) <= max(o,c) <= h
                    or v < 0):
                raise ValueError((code, t))
            rows[t] = [o,h,l,c,v]
    days = Counter(t[:10] for t in rows)
    if not days or any(count != 48 for count in days.values()):
        raise ValueError(f'{code} incomplete')
    return rows


if __name__ == '__main__':
    stock, fund = read('600519'), read('510300')
    dates = sorted(stock.keys() & fund.keys())
    if len(dates) < 96 or len(dates) % 48:
        raise ValueError('Incomplete shared history')
    rows = [[t,stock[t],fund[t]] for t in dates]
    template = (ROOT/'template.html').read_text(encoding='utf-8')
    page = template.replace('/*ENGINE*/',(ROOT/'engine.js').read_text(encoding='utf-8'))
    page = page.replace('/*APP*/',(ROOT/'app.js').read_text(encoding='utf-8'))
    page = page.replace('/*DATA*/',json.dumps(rows,separators=(',',':')))
    output = ROOT/'FinSeed-Replay.html'
    output.write_text(page, encoding='utf-8')
    print(output, len(dates), dates[0], dates[-1])
