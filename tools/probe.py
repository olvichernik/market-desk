#!/usr/bin/env python3
"""One-off: save raw answers of the sources the cycle page will use, to develop against real data."""
import json, os, time, urllib.request
UA = "market-desk feed (+https://github.com/olvichernik/market-desk)"
os.makedirs("raw", exist_ok=True)
def get(url, data=None):
    h = {"User-Agent": UA, "Accept": "application/json, text/csv;q=0.9, */*;q=0.5"}
    if data is not None:
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=h)
    with urllib.request.urlopen(req, timeout=45) as r:
        return r.read().decode("utf-8")
def save(name, url, data=None):
    try:
        t = get(url, data)
        open("raw/" + name, "w", encoding="utf-8").write(t)
        print("OK ", name, len(t))
        return t
    except Exception as e:
        print("ERR", name, repr(e))
save("cm.json", "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur,IssTotUSD&frequency=1d&page_size=10000&start_time=2010-07-01")
start, n = 1313625600, 0
while n < 12:
    t = save("bitstamp%d.json" % n, "https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=%d" % start)
    if not t:
        break
    o = json.loads(t)["data"]["ohlc"]
    n += 1
    if len(o) < 1000:
        break
    start = int(o[-1]["timestamp"]) + 86400
    time.sleep(0.4)
now = int(time.time() * 1000)
body = json.dumps({"type": "candleSnapshot", "req": {"coin": "BTC", "interval": "1d", "startTime": 1756684800000, "endTime": now}}).encode()
save("hl.json", "https://api.hyperliquid.xyz/info", body)
save("ndx.csv", "https://fred.stlouisfed.org/graph/fredgraph.csv?id=NASDAQ100&cosd=2012-01-01")
save("fng.json", "https://api.alternative.me/fng/?limit=0")
save("tip.txt", "https://mempool.space/api/blocks/tip/height")
save("tip2.txt", "https://blockstream.info/api/blocks/tip/height")
