"""Offline regression tests, using the project's original 20-day fixtures."""
import sources  # Restore SystemRoot before unittest.mock loads Windows asyncio.
from contextlib import closing
from datetime import date
from decimal import Decimal as D
import json
import unittest
from unittest.mock import patch

import sync


class MarketTests(unittest.TestCase):
    def test_nav_paging_and_order(self):
        def page(index, day):
            return {"ErrCode":0, "TotalCount":2, "PageIndex":index,
                    "Data":{"LSJZList":[{"FSRQ":day,"DWJZ":"1.5433"}]}}
        a, b = "2026-12-18", "2026-12-21"
        with patch("sources.request_json", side_effect=[page(1,b), page(2,a)]), \
                patch("sources.time.sleep"):
            rows = sources.fetch(sources.FUND, date.fromisoformat(a), date.fromisoformat(b))
            self.assertEqual(list(rows), [a,b])

    def test_bad_responses(self):
        for response in ({"ErrCode":-999, "Data":""}, {"ErrCode":0, "Data":None},
                         {"ErrCode":0, "Data":{"LSJZList":[]}, "TotalCount":3, "PageIndex":1}):
            with patch("sources.request_json",return_value=response), self.assertRaises(ValueError):
                sources.fetch("000051", date(2025,1,1),date(2025,12,31))
        for rows in ([("2025-01-02",(D(1),))]*2, [("2025-01-02",(D("NaN"),))]):
            with patch("sources.nav_pages",return_value=rows), self.assertRaises(ValueError):
                sources.fetch("000051", date(2025,1,1),date(2025,12,31))

    def test_price_order(self):
        raw = ["2026-12-21","1517.17","1500.93","1526.50","1492.10","29174"]
        obj = {"code":0,"data":{"sh600519":{"day":[raw]}}}
        day = date(2026,12,21)
        with patch("sources.request_json", return_value=obj):
            result = sources.fetch("600519",day,day)
            self.assertEqual(result[day.isoformat()], tuple(map(D,[raw[i] for i in (1,3,4,2,5)])))
            raw[3] = "1"
            with self.assertRaises(ValueError):
                sources.fetch("600519",day,day)

    def test_cache_recovery(self):
        sample = json.loads((sync.ROOT/'FinSeed.html').read_text(encoding="utf-8")
                            .split('id="fs-quotes">')[1].split('</script>')[0], parse_float=D)
        rows = {r[0]: (r[-1],) for r in sample}
        day = date(2026,12,21)
        code = "000051"
        with closing(sync.database(":memory:")) as db, patch("sync.fetch") as api:
            api.return_value = rows
            sync.update(db,code,day,"t1")
            sync.update(db,code,day,"t2")
            self.assertEqual(db.total_changes,20)
            old = sync.history(db,code)
            api.return_value = dict(list(rows.items())[:-1])
            with self.assertRaises(ValueError):
                sync.update(db,code,day,"t3")
            self.assertEqual(old,sync.history(db,code))
            api.side_effect = TimeoutError()
            with self.assertRaises(TimeoutError):
                sync.update(db,code,day,"t4")
            self.assertEqual(old,sync.history(db,code))
            api.side_effect = None
            api.return_value = {**rows, "2026-12-21":(D("1.54"),)}
            sync.update(db,code,day,"t5")
            self.assertEqual(db.total_changes,21)
            self.assertEqual(len(sync.history(db,code)),20)


if __name__ == "__main__":
    unittest.main()
