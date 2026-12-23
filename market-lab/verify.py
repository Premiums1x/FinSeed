"""FinSeed · python verify.py [--probe]  (Python 3.9+, standard library)."""
import csv
import json
import sys
from sources import fetch
from pathlib import Path
from datetime import date, timedelta
from decimal import Decimal as D

HERE = Path(__file__).resolve().parent
DATA = json.loads((HERE / 'observations.json').read_text(encoding='utf-8'), parse_float=D)
CODES = ['600519','510300','000051']


def require(test, message):
    if not test:
        raise ValueError(message)


def index(rows):
    dates = [d for d,*_ in rows]
    require(dates == sorted(set(dates)), "Duplicate or unsorted dates")
    for day,*values in rows:
        require(date.fromisoformat(day).weekday() < 5, day)
        if len(values)==1:
            require(values[0]>0, day)
        else:
            o,h,l,c,v = values
            require(0 < l <= min(o,c) <= max(o,c) <= h, day)
            if isinstance(v,int):
                require(v > 0, day)
    return {d:r for d,*r in rows}


def validate():
    tables = {}
    for code, pair in DATA.items():
        main, check = index(pair['main']), index(pair['check'])
        tables[code] = {}
        for day, values in main.items():
            if day not in check:
                print('Missing reference',code,day)
                continue
            ref = check[day]
            if code == '000051':
                ok = values == ref
                row = values
            else:
                tol = D('0.005') if code=='510300' else D(0)
                price_ok = all(abs(a-b)<=tol for a,b in zip(values[:4],ref[:4]))
                volume = values[4]
                unit = {'M':10**6,'B':10**9}[volume[-1]]
                volume_ok = abs(D(volume[:-1])*unit-ref[4]) <= D('0.005')*unit
                ok = price_ok and volume_ok
                row = values[:4] + [ref[4]]
            if ok:
                tables[code][day] = row
            else:
                print('Excluded',code,day,values,ref)
        print(code,len(tables[code]),'matched of',len(main))
    common = sorted(set.intersection(*(set(t) for t in tables.values())))
    start = date(2026,11,24)
    expected = [start + timedelta(days=i) for i in range(28)]
    require(common==[d.isoformat() for d in expected if d.weekday()<5], 'Unexpected sample dates')
    rows = [[day] + sum((tables[c][day] for c in CODES),[]) for day in common]
    columns = ['date'] + [code+'_'+f for code in CODES[:2] for f in ('open','high','low','close','volume')] + ['000051_nav']
    with (HERE/'verified.csv').open('w',encoding='utf-8',newline='') as file:
        out = csv.writer(file)
        out.writerow(columns)
        out.writerows(rows)
    page = HERE/'FinSeed.html'
    if page.exists():
        payload = page.read_text(encoding='utf-8').split('id="fs-quotes">',1)[1].split('</script>',1)[0]
        require(json.loads(payload,parse_float=D)==rows,'Chart values differ from CSV')
        print('Chart values equal CSV')
    print('OK',len(rows),'dates',common[0],common[-1])


def probe():
    failed = False
    for code in CODES:
        try:
            checked = fetch(code,date(2025,1,1),date(2025,12,31))
            print('PROBE OK',code,len(checked),min(checked),max(checked))
        except Exception as exc:
            failed = True
            print('PROBE FAILED',code,type(exc).__name__,str(exc)[:180])
    if failed:
        raise SystemExit(1)


if __name__ == '__main__':
    validate()
    if '--probe' in sys.argv:
        probe()
