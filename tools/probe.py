#!/usr/bin/env python3
"""One-off probe: which public sources answer from a GitHub runner, and in what shape."""
import json, urllib.request, time
UA = "market-desk feed (+https://github.com/olvichernik/market-desk)"
CM = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&frequency=1d&page_size=10000"
URLS = [
    ("cm PriceUSD+MVRV tail", CM + "&metrics=PriceUSD,CapMVRVCur&start_time=2026-11-28"),
    ("cm CapRealUSD", CM + "&metrics=CapRealUSD&start_time=2026-12-01"),
    ("cm IssTotUSD", CM + "&metrics=IssTotUSD&start_time=2026-12-01"),
    ("cm CapMrktCurUSD,SplyCur", CM + "&metrics=CapMrktCurUSD,SplyCur&start_time=2026-12-01"),
    ("cm full", CM + "&metrics=PriceUSD,CapMVRVCur&start_time=2010-07-01"),
    ("kraken 1d", "https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440"),
    ("kraken 1w", "https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=10080"),
    ("bitstamp last", "https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000"),
    ("bitstamp first", "https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=1313625600"),
    ("coinbase", "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400"),
    ("binance vision", "https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000"),
    ("fred ndx", "https://fred.stlouisfed.org/graph/fredgraph.csv?id=NASDAQ100&cosd=2026-11-15"),
    ("fng", "https://api.alternative.me/fng/?limit=3"),
    ("mempool tip", "https://mempool.space/api/blocks/tip/height"),
    ("blockstream tip", "https://blockstream.info/api/blocks/tip/height"),
]
for name, url in URLS:
    t = time.time()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, text/csv;q=0.9, */*;q=0.5"})
        with urllib.request.urlopen(req, timeout=40) as r:
            body = r.read().decode("utf-8", "replace")
        print("OK  %-26s %6.1fs %8d bytes" % (name, time.time() - t, len(body)))
        try:
            j = json.loads(body)
        except Exception:
            print("    text:", body[:300].replace("\n", " | "), "...", body[-160:].replace("\n", " | "))
            continue
        if isinstance(j, dict) and "data" in j and isinstance(j["data"], list):
            d = j["data"]
            print("    rows:", len(d), "first:", json.dumps(d[0])[:200] if d else None)
            print("    last3:", json.dumps(d[-3:])[:520], "next:", str(j.get("next_page_url"))[:80])
        elif isinstance(j, dict) and "result" in j:
            for k, v in j["result"].items():
                if isinstance(v, list):
                    print("    ", k, len(v), "first:", v[0], "last2:", v[-2:])
            print("    error:", j.get("error"))
        elif isinstance(j, dict) and isinstance(j.get("data"), dict):
            o = j["data"].get("ohlc") or []
            print("    ohlc:", len(o), "first:", o[:1], "last2:", o[-2:])
        elif isinstance(j, list):
            print("    list:", len(j), "first:", str(j[0])[:200], "last:", str(j[-1])[:200])
        else:
            print("    json:", json.dumps(j)[:400])
    except Exception as e:
        print("ERR %-26s %6.1fs %r" % (name, time.time() - t, e))
        try:
            print("    body:", e.read().decode("utf-8", "replace")[:300])
        except Exception:
            pass
