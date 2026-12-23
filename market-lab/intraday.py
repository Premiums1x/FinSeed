"""FinSeed: bounded quote sampling and historical minute checks. Standard library."""
from sources import request_json, CODES
from sync import ROOT, TZ, write_atomic

import argparse
from collections import defaultdict
import csv
from datetime import datetime
from decimal import Decimal as D
import io
import json
from statistics import median
import time
import urllib.request

SYMBOLS = CODES[:2]
OUT = ROOT / "intraday"
QUOTE = "https://qt.gtimg.cn/q=" + ",".join("sh"+c for c in SYMBOLS)
FIELD = ["time", "open", "high", "low", "close"]
QUOTE_FIELDS = ["received_beijing", "request_ms", "code", "source_time", "last",
                "previous_close", "open", "high", "low", "volume_lots", "bid1", "ask1"]


def save(name, fields, rows):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(fields)
    writer.writerows(rows)
    write_atomic(OUT / name, out.getvalue())


def snapshot():
    t = time.monotonic()
    with urllib.request.urlopen(QUOTE, timeout=8) as response:
        text = response.read().decode("gb18030")
    elapsed = round((time.monotonic()-t)*1000)
    at = datetime.now(TZ).isoformat(timespec="milliseconds")
    prices = {}
    for line in text.splitlines():
        f = line.split('~')
        code = f[2]
        stamp = datetime.strptime(f[30], "%Y%m%d%H%M%S").replace(tzinfo=TZ)
        if code not in SYMBOLS or code in prices or not line.startswith("v_sh"+code+"="):
            raise ValueError("报价代码异常")
        nums = [D(f[i] or "0") for i in (3,4,5,33,34,6,9,19)]
        if not all(n.is_finite() and n>=0 for n in nums) or nums[0] <= 0:
            raise ValueError("报价字段异常")
        prices[code] = [at,elapsed,code,stamp.isoformat(),*nums]
    if set(prices) != set(SYMBOLS):
        raise ValueError("缺少标的")
    return prices


def continuous(t):
    hm = t.strftime("%H%M")
    return t.weekday()<5 and ("0930" <= hm < "1130" or "1300" <= hm < "1457")


def sample(count):
    rows = []
    errors = []
    for i in range(count):
        try:
            prices = snapshot()
            rows.extend(prices.values())
            print(i+1,*(f"{c} {v[3]} {v[4]} vol={v[9]}" for c,v in prices.items()),flush=True)
        except Exception as exc:
            errors.append(str(exc))
            print("snapshot failed", exc,flush=True)
        if i+1 < count:
            time.sleep(5)
    if not rows:
        raise ValueError("没有成功的快照")
    file = "quotes-"+datetime.now(TZ).strftime("%Y%m%d-%H%M%S")+".csv"
    save(file,QUOTE_FIELDS,rows)
    print(file,"errors",len(errors))
    for c in SYMBOLS:
        q = [x for x in rows if x[2]==c]
        pairs=[(datetime.fromisoformat(x[0]),datetime.fromisoformat(x[3])) for x in q]
        age=[round((at-src).total_seconds(),2) for at,src in pairs]
        print(c,"count",len(q),"timestamp_count",len({x[3] for x in q}),
              "volume_count",len({x[9] for x in q}),"last_price_count",len({x[4] for x in q}),
              "request_ms_median",median(x[1] for x in q))
        if all(continuous(at) and continuous(src) and at.date()==src.date() for at,src in pairs):
            print("source_age_seconds min/median/max",min(age),median(age),max(age))
        else:
            print("Outside continuous trading or stale date. No latency conclusion.")
    return not errors


def slots(step):
    return {f"{n//60:02d}:{n%60:02d}" for start in (570,780)
            for n in range(start+step,start+121,step)}


def bars(code, step):
    if step==1:
        url = f"https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=sh{code},m1,,1000"
        raw = request_json(url)["data"]["sh"+code]["m1"]
        for stamp,o,c,h,l,v,*_ in raw:
            t = datetime.strptime(stamp,"%Y%m%d%H%M")
            yield (t.strftime("%Y-%m-%d %H:%M"), *map(D,(o,h,l,c,v)))
    else:
        url = ("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/"
               f"CN_MarketData.getKLineData?symbol=sh{code}&scale=5&ma=no&datalen=12000")
        for item in request_json(url):
            t = datetime.strptime(item["day"],"%Y-%m-%d %H:%M:%S")
            yield (t.strftime("%Y-%m-%d %H:%M"),*(D(item[x]) for x in ("open","high","low","close","volume")))


def points(code):
    url = f"https://web.ifzq.gtimg.cn/appstock/app/day/query?code=sh{code}"
    days = request_json(url)["data"]["sh"+code]["data"]
    for d in reversed(days):
        for point in d["data"]:
            hm,p,v,a = point.split()[:4]
            t = datetime.strptime(d["date"]+hm,"%Y%m%d%H%M")
            yield (t.strftime("%Y-%m-%d %H:%M"),D(p),D(v),D(a))


def validate(rows, tick=False):
    last = ""
    for row in rows:
        stamp,*nums = row
        if stamp <= last or any(not x.is_finite() or x<0 for x in nums) or nums[0]<=0:
            raise ValueError(f"时间或数值异常 {stamp}")
        if not tick:
            o,h,l,c,_ = nums
            if not 0 < l <= min(o,c) <= max(o,c) <= h:
                raise ValueError(f"K 线异常 {stamp}")
        last=stamp
    if not last:
        raise ValueError("空数据")


def audit(code, step, daily):
    rows = list(points(code) if step==0 else bars(code,step))
    validate(rows, step==0)
    label = {0:"points",1:"1m",5:"5m"}[step]
    units = "volume_lots" if step==1 else ("volume_shares" if code=="600519" else "volume_units")
    fields = FIELD+[units] if step else ["time","price","cumulative_lots","cumulative_amount"]
    save(f"{code}-{label}.csv",fields,rows)
    groups=defaultdict(dict)
    for row in rows:
        day,hm=row[0].split()
        groups[day][hm]=row
    wanted=slots(step or 1)
    if step in (0,1):
        wanted.add("09:30")
    full=[]
    mismatch={}
    checked=0
    for day,records in groups.items():
        if not wanted.issubset(records):
            continue
        full.append(day)
        if day not in daily:
            continue
        window=[records[t] for t in sorted(wanted)]
        observed=([window[0][1],max(x[2] for x in window),min(x[3] for x in window),window[-1][4]]
                  if step else [window[-1][1]])
        expected=daily[day] if step else daily[day][-1:]
        checked+=1
        bad=[k for k,a,b in zip(("OHLC" if step else "C"),observed,expected) if a!=b]
        if bad:
            mismatch[day]="".join(bad)
    if not full:
        raise ValueError("未找到完整交易日")
    summary=dict(count=len(rows),first=rows[0][0],last=rows[-1][0],full_days=len(full),
                 first_full=full[0],last_full=full[-1],compared=checked,mismatch=mismatch,
                 extra_points=sum(len(set(g)-wanted) for g in groups.values()))
    print(code,label,str(summary)[:460],flush=True)
    if step==5:
        usable=[v for v in rows if v[0][:10] in full and v[0][:10] in daily and v[0][:10] not in mismatch and v[0][11:] in wanted]
        if not usable:
            raise ValueError("无通过日线复核的完整交易日")
        save(f"{code}-replay-5m.csv",fields,usable)
    return summary


def history():
    result={"checked_at":datetime.now(TZ).isoformat(timespec="seconds")}
    ok=True
    for code in SYMBOLS:
        with (ROOT/(code+".csv")).open(encoding="utf8") as f:
            daily={r["date"]:[D(r[k]) for k in FIELD[1:]] for r in csv.DictReader(f)}
        result[code]={}
        for step in (0,1,5):
            try:
                result[code][step]=audit(code,step,daily)
            except Exception as exc:
                ok=False
                print(code,step,"FAILED",exc,flush=True)
                result[code][step]={"error":str(exc)}
            time.sleep(.4)
    write_atomic(OUT/"report.json",json.dumps(result,ensure_ascii=False,indent=2))
    return ok


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live",action="store_true",help="13 quotes, 5 seconds apart, then stop")
    args=parser.parse_args()
    OUT.mkdir(exist_ok=True)
    quotes_ok=sample(13 if args.live else 2)
    hist_ok=args.live or history()
    raise SystemExit(0 if quotes_ok and hist_ok else 1)
