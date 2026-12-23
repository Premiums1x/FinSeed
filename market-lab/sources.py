"""Public daily prices and NAV for the three FinSeed pilot instruments."""
import os

# Winsock may fail before DNS in stripped Windows child environments.
if os.name == "nt" and not os.environ.get("SystemRoot"):
    import ctypes
    _buf = ctypes.create_unicode_buffer(32768)
    if 0 < ctypes.windll.kernel32.GetWindowsDirectoryW(_buf, len(_buf)) < len(_buf):
        os.environ["SystemRoot"] = _buf.value

import json
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from decimal import Decimal
from urllib.parse import urlencode

CODES = ("600519", "510300", "000051")
FUND = CODES[-1]


def request_json(url, headers=None):
    request = urllib.request.Request(url, headers=headers or {})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return json.load(response, parse_float=Decimal)
        except urllib.error.HTTPError as exc:
            if exc.code not in (500, 502, 503, 504) or attempt == 2:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == 2:
                raise
        time.sleep(2 ** attempt)


def nav_pages(start, end):
    page = 1
    total = None
    seen = 0
    while True:
        query = urlencode(dict(fundCode=FUND, pageIndex=page, pageSize=20,
                               startDate=start, endDate=end))
        obj = request_json("https://api.fund.eastmoney.com/f10/lsjz?" + query,
                           {"Referer": "https://fundf10.eastmoney.com/"})
        if obj.get("ErrCode") != 0 or not isinstance(obj.get("Data"), dict):
            raise ValueError(f"基金接口异常或空数据 ErrCode={obj.get('ErrCode')}")
        count = int(obj["TotalCount"])
        if total is None:
            total = count
        if count != total or int(obj["PageIndex"]) != page or not 0 < count <= (end-start).days+1:
            raise ValueError("基金页码或总条数变化，请重试")
        records = obj["Data"]["LSJZList"]
        if not records or len(records) > 20 or seen + len(records) > count:
            raise ValueError("基金分页缺失或条数异常")
        for r in records:
            yield r["FSRQ"], (Decimal(r["DWJZ"]),)
        seen += len(records)
        if seen == total:
            return
        page += 1
        time.sleep(0.25)


def quotes(code, start, end):
    # A window of 365 calendar days has fewer than 300 weekdays.
    while start <= end:
        # Balance windows so a range ending just after New Year has no
        # holiday-only trailing request during an initial import.
        days = (end - start).days + 1
        batches = (days + 364) // 365
        last = start + timedelta(days=(days - 1) // batches)
        url = ("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get"
               f"?param=sh{code},day,{start},{last},300,")
        obj = request_json(url)
        if obj.get("code") != 0:
            raise ValueError(f"行情接口异常 code={obj.get('code')}")
        records = obj["data"]["sh"+code]["day"]
        if not records or len(records) >= 300:
            raise ValueError(f"空行情或可能截断 {start} 至 {last}")
        for day, op, close, high, low, lots, *_ in records:
            if not start <= date.fromisoformat(day) <= last:
                raise ValueError(f"返回日期超出请求区间 {day}")
            yield day, tuple(map(Decimal, (op, high, low, close, lots)))
        start = last + timedelta(days=1)


def fetch(code, start, end):
    if code not in CODES or start > end:
        raise ValueError("标的或日期错误")
    result = {}
    records = nav_pages(start, end) if code == FUND else quotes(code, start, end)
    for day, values in records:
        d = date.fromisoformat(day)
        if day in result or not start <= d <= end or d.weekday() >= 5 or day != d.isoformat():
            raise ValueError(f"日期无效或重复 {day}")
        if any(not n.is_finite() or n <= 0 for n in values):
            raise ValueError(f"无效价格或成交量 {day}")
        if code != FUND:
            op, high, low, close, _ = values
            if not low <= min(op, close) <= max(op, close) <= high:
                raise ValueError(f"开高低收不一致 {day}")
        result[day] = values
    if not result:
        raise ValueError("接口未返回记录")
    return dict(sorted(result.items()))
