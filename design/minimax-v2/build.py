# -*- coding: utf-8 -*-
"""FinSeed v2 · 数据构建脚本。

读取 market-lab/intraday/600519-replay-5m.csv（真实历史 5 分钟线），
生成同目录下的 data.js，并把 replay/engine.js 原样复制为 engine.js。
只在本目录内写文件，不修改任何已有文件。
"""
import csv
import hashlib
import json
import os
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
CSV_PATH = os.path.join(ROOT, 'market-lab', 'intraday', '600519-replay-5m.csv')
ENGINE_PATH = os.path.join(ROOT, 'replay', 'engine.js')
CODE = '600519'
NAME = '贵州茅台'
START_SLOT = 17  # 每个交易日的第 18 根 = 11:00


def mills(text):
    return int(round(float(text) * 1000))


def read_bars():
    bars, days = [], []
    with open(CSV_PATH, newline='', encoding='utf-8') as fh:
        for row in csv.DictReader(fh):
            stamp = row['time'].strip()
            date = stamp[:10]
            bars.append([
                stamp,
                mills(row['open']), mills(row['high']),
                mills(row['low']), mills(row['close']),
                int(row['volume_shares']),
            ])
            if not days or days[-1]['date'] != date:
                days.append({'date': date, 'first': len(bars) - 1, 'count': 0})
            days[-1]['count'] += 1
    return bars, days


def main():
    with open(CSV_PATH, 'rb') as fh:
        digest = hashlib.sha256(fh.read()).hexdigest()
    bars, days = read_bars()
    payload = {
        'code': CODE,
        'name': NAME,
        'interval': '5m',
        'unit': '千分之一元',
        'source': 'market-lab/intraday/600519-replay-5m.csv',
        'sha256': digest,
        'startSlot': START_SLOT,
        'days': days,
        'bars': bars,
    }
    body = json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
    script = (
        '/* 由 build.py 生成，请勿手改。\n'
        ' * 来源：market-lab/intraday/600519-replay-5m.csv（真实历史 5 分钟线）\n'
        ' * bars[i] = [时间, 开盘, 最高, 最低, 收盘, 成交量(股)]；价格为千分之一元整数。\n'
        ' */\n'
        '(function (root) {\n'
        "  'use strict';\n"
        '  var data = ' + body + ';\n'
        '  root.FINSEED_DATA = data;\n'
        "  if (typeof module === 'object' && module.exports) module.exports = data;\n"
        "})(typeof globalThis !== 'undefined' ? globalThis : this);\n"
    )
    out = os.path.join(HERE, 'data.js')
    with open(out, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(script)
    shutil.copyfile(ENGINE_PATH, os.path.join(HERE, 'engine.js'))
    print('data.js:', len(bars), 'bars,', len(days), 'days,', os.path.getsize(out), 'bytes')
    print('engine.js: copied from replay/engine.js')


if __name__ == '__main__':
    main()
