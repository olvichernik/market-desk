#!/usr/bin/env python3
"""cycle.json: where bitcoin stands in its cycle, measured against the three earlier ones.

Runs from GitHub Actions right after feeds.py: no secrets, no dependencies, nobody's computer.
Everything is recomputed from public history on every refresh, so a missed day heals itself.

Sources. The first one is required; a part whose own source is silent keeps its previous values and its own date,
and the page hides whatever has grown old.
  - Coin Metrics community API: the daily close (PriceUSD), market value to realized value (CapMVRVCur) and the daily
    issuance in dollars (IssTotUSD), since July 2010. The realized price is the close divided by MVRV.
  - Bitstamp daily candles since August 2011: the highest and the lowest traded price of the earlier cycles, daily volume.
  - Hyperliquid daily candles of the BTC perpetual: the peak and the low of the current cycle, found the same way
    the main page finds them.
  - FRED, series NASDAQ100: daily closes of the Nasdaq-100.
  - alternative.me: the fear and greed index, daily since February 2018.
  - mempool.space (blockstream.info as a spare): the block height, for the date of the next halving.

Conventions, the same as on the main page: a cycle's peak and low are the highest and the lowest traded price, not a
day's close; averages and oscillators are computed from daily closes (a day closes at 00:00 UTC); weeks run Monday to
Sunday.
"""
import bisect
import csv
import datetime as dt
import io
import json
import os
import sys
import time
import urllib.request

OUT = "cycle.json"
CM = ("https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur,IssTotUSD"
      "&frequency=1d&page_size=10000&start_time=2010-07-01")
BITSTAMP = "https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=%d"
BITSTAMP_T0 = 1313625600                          # 2011-08-18, the exchange's first day
HL = "https://api.hyperliquid.xyz/info"
NDX = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=NASDAQ100&cosd=2012-01-01"
FNG = "https://api.alternative.me/fng/?limit=0"
TIPS = ["https://mempool.space/api/blocks/tip/height", "https://blockstream.info/api/blocks/tip/height"]
UA = "market-desk feed (+https://github.com/olvichernik/market-desk)"
FORCE = os.environ.get("FORCE_LEVELS") == "true"
SAMPLES = os.environ.get("CYCLE_SAMPLES")         # local test: a folder with saved answers instead of the network
TODAY = os.environ.get("CYCLE_TODAY")             # local test: pretend it is this day

D = dt.date.fromisoformat
# The earlier cycles: where to look for the peak and until when for the low. "spare" is what Bitstamp's own candles
# give, kept for a run when Bitstamp is silent.
CYCLES = [
    {"name": "2013", "peak": ("2013-06-01", "2014-06-01"), "until": "2016-01-01", "halving": "2016-07-09",
     "spare": (("2013-11-30", 1163.0), ("2015-01-14", 152.4))},
    {"name": "2017", "peak": ("2017-06-01", "2018-06-01"), "until": "2020-01-01", "halving": "2020-05-11",
     "spare": (("2017-12-17", 19666.0), ("2018-12-15", 3122.28))},
    {"name": "2021", "peak": ("2021-01-01", "2022-06-01"), "until": "2023-12-31", "halving": "2024-04-20",
     "spare": (("2021-11-10", 69000.0), ("2022-11-21", 15479.0))},
]
CUR_FROM = "2024-06-01"                           # the current cycle's peak is the highest price since this day
NEXT_HALVING = 1_050_000
SPAN = 700                                        # days after a peak drawn on the overlay chart
HOLD = 14                                         # closes in a row above a level that count as "back above it"
QUIET = 60                                        # days without a new low of BTC / Nasdaq-100 that count as "the low is behind"


def get(url, data=None, timeout=45):
    head = {"User-Agent": UA, "Accept": "application/json, text/csv;q=0.9, */*;q=0.5"}
    if data is not None:
        head["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=head)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8")


def text_of(name, url, data=None):
    """Text from the network, or from a saved file when testing locally."""
    if SAMPLES:
        return open(os.path.join(SAMPLES, name), encoding="utf-8").read()
    return get(url, data)


def num(v):
    try:
        f = float(v)
        return f if f == f and abs(f) != float("inf") else None
    except (TypeError, ValueError):
        return None


def stamp(now):
    return now.strftime("%Y-%m-%dT%H:%M:%SZ")


def utc_day(ts):
    return dt.datetime.fromtimestamp(int(ts), dt.timezone.utc).date()


def optional(name, fn):
    try:
        return fn()
    except Exception as e:
        print(name, "unavailable:", repr(e))
        return None


# ---------------------------------------------------------------- sources

def load_cm(today):
    rows, url, page = [], CM, 0
    while url and page < 6:
        j = json.loads(text_of("cm.json" if page == 0 else "cm%d.json" % page, url))
        rows += j.get("data") or []
        url, page = j.get("next_page_url"), page + 1
        if SAMPLES:
            break
    seen = {}
    for r in rows:
        try:
            d = D(str(r.get("time"))[:10])
        except ValueError:
            continue
        p = num(r.get("PriceUSD"))
        if p and p > 0:
            m, i = num(r.get("CapMVRVCur")), num(r.get("IssTotUSD"))
            seen[d] = (p, m if m and m > 0 else None, i if i and i > 0 else None)
    days = sorted(seen)
    while days and seen[days[-1]][1] is None:     # the newest day can arrive with a price but without MVRV yet
        days.pop()
    if len(days) < 5000:
        raise ValueError("Coin Metrics: %d days only" % len(days))
    if (days[-1] - days[0]).days + 1 != len(days):
        raise ValueError("Coin Metrics: gaps in the daily series")
    if (today - days[-1]).days > 6:
        raise ValueError("Coin Metrics: the last day is %s" % days[-1])
    if any(seen[d][1] is None or seen[d][2] is None for d in days[400:]):
        raise ValueError("Coin Metrics: holes in MVRV or issuance")
    return {"d0": days[0], "dates": days, "close": [seen[d][0] for d in days],
            "mvrv": [seen[d][1] or 0 for d in days], "iss": [seen[d][2] or 0 for d in days]}


def load_bitstamp(today):
    rows, start, page = {}, BITSTAMP_T0, 0
    while page < 12:
        j = json.loads(text_of("bitstamp%d.json" % page, BITSTAMP % start))
        got = j["data"]["ohlc"]
        for c in got:
            h, l, cl, v = num(c.get("high")), num(c.get("low")), num(c.get("close")), num(c.get("volume"))
            if h and l and cl and 0 < l <= cl <= h and v is not None and v >= 0:
                rows[utc_day(c["timestamp"])] = (h, l, cl, v)
        page += 1
        if len(got) < 1000:
            break
        start = int(got[-1]["timestamp"]) + 86400
        if not SAMPLES:
            time.sleep(0.4)
    days = sorted(rows)
    if len(days) < 5000 or (today - days[-1]).days > 3:
        raise ValueError("Bitstamp: %d days, the last one is %s" % (len(days), days[-1] if days else None))
    return rows


def load_hl(today):
    now_ms = int(time.time() * 1000)
    body = json.dumps({"type": "candleSnapshot", "req": {"coin": "BTC", "interval": "1d", "startTime": 1756684800000, "endTime": now_ms}}).encode()
    rows = {}
    for c in json.loads(text_of("hl.json", HL, body)):
        h, l, cl = num(c.get("h")), num(c.get("l")), num(c.get("c"))
        if h and l and cl and 0 < l <= cl <= h:
            rows[utc_day(int(c["t"]) // 1000)] = (h, l, cl)
    days = sorted(rows)
    if len(days) < 300 or (today - days[-1]).days > 3:
        raise ValueError("Hyperliquid: %d days, the last one is %s" % (len(days), days[-1] if days else None))
    return rows


def load_ndx(today):
    out = []
    for r in csv.DictReader(io.StringIO(text_of("ndx.csv", NDX))):
        d, v = r.get("observation_date") or r.get("DATE"), num(r.get("NASDAQ100"))
        if d and v and v > 0:
            out.append((D(d), v))
    out.sort()
    if len(out) < 3000 or (today - out[-1][0]).days > 12:
        raise ValueError("FRED: %d days, the last one is %s" % (len(out), out[-1][0] if out else None))
    return out


def load_fng(today):
    out = {}
    for r in json.loads(text_of("fng.json", FNG)).get("data") or []:
        v = num(r.get("value"))
        if v is not None and 0 <= v <= 100:
            out[utc_day(r.get("timestamp"))] = int(v)
    days = sorted(out)
    if len(days) < 2000 or (today - days[-1]).days > 4:
        raise ValueError("alternative.me: %d days, the last one is %s" % (len(days), days[-1] if days else None))
    return out


def load_tip():
    for i, url in enumerate(TIPS):
        try:
            h = int(text_of("tip.txt" if i == 0 else "tip2.txt", url).strip())
            if 900_000 < h < NEXT_HALVING + 210_000:
                return h
        except Exception as e:
            print("block height:", url.split("/")[2], repr(e))
    raise ValueError("no block height")


# ---------------------------------------------------------------- arithmetic

def rolling_mean(a, n):
    """Mean of the last n values ending at each index; None until there are n of them."""
    out, s = [None] * len(a), 0.0
    for i, v in enumerate(a):
        s += v
        if i >= n:
            s -= a[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


def rsi(closes, n=14):
    """Wilder's RSI. Values aligned to closes, and the smoothed (gain, loss) after each close."""
    vals, st = [None] * len(closes), [None] * len(closes)
    if len(closes) <= n:
        return vals, st
    ch = [closes[i] - closes[i - 1] for i in range(1, len(closes))]
    ag, al = sum(max(c, 0) for c in ch[:n]) / n, sum(max(-c, 0) for c in ch[:n]) / n
    val = lambda g, l: 100.0 if l == 0 else 100 - 100 / (1 + g / l)
    vals[n], st[n] = val(ag, al), (ag, al)
    for i in range(n + 1, len(closes)):
        c = ch[i - 1]
        ag, al = (ag * (n - 1) + max(c, 0)) / n, (al * (n - 1) + max(-c, 0)) / n
        vals[i], st[i] = val(ag, al), (ag, al)
    return vals, st


def rsi_step(state, prev, px, n=14):
    ag, al = state
    c = px - prev
    ag, al = (ag * (n - 1) + max(c, 0)) / n, (al * (n - 1) + max(-c, 0)) / n
    return 100.0 if al == 0 else 100 - 100 / (1 + ag / al)


def first_hold(flags, start, n=HOLD):
    """Index of the first day from `start` that opens a run of n true values; None if there is none."""
    run = 0
    for i in range(start, len(flags)):
        run = run + 1 if flags[i] else 0
        if run == n:
            return i - n + 1
    return None


def failed_hold(flags, dates, start, n=HOLD):
    """The longest earlier stretch of n or more true days that began after a false one and has ended since."""
    best, run, seen_false = None, 0, False
    for i in range(start, len(flags)):
        if flags[i]:
            run += 1
            continue
        if seen_false and run >= n and (best is None or run > best["days"]):
            best = {"from": dates[i - run].isoformat(), "to": dates[i - 1].isoformat(), "days": run}
        run, seen_false = 0, True
    return best


def tail_run(flags):
    run = 0
    for f in reversed(flags):
        if not f:
            break
        run += 1
    return run


def r1(v):
    return None if v is None else round(v, 1)


def r2(v):
    return None if v is None else round(v, 2)


def r3(v):
    return None if v is None else round(v, 3)


def iso(d):
    return d.isoformat()


def pick(vals, dates, lo, hi, best=min):
    """The lowest (or highest) value among the days lo..hi, as {"v", "d"}; None when the window is empty."""
    a, b = bisect.bisect_left(dates, lo), bisect.bisect_right(dates, hi)
    got = [(vals[i], dates[i]) for i in range(a, b) if vals[i] is not None]
    if not got:
        return None
    v, d = best(got, key=lambda x: x[0])
    return {"v": v, "d": iso(d)}


# ---------------------------------------------------------------- the build

def build(now, old):
    today = D(TODAY) if TODAY else now.date()
    cm = load_cm(today)
    bs = optional("Bitstamp", lambda: load_bitstamp(today))
    hl = optional("Hyperliquid", lambda: load_hl(today))
    ndx = optional("FRED", lambda: load_ndx(today))
    fng = optional("alternative.me", lambda: load_fng(today))
    tip = optional("block height", load_tip)

    dates, close, mvrv, iss = cm["dates"], cm["close"], cm["mvrv"], cm["iss"]
    n, last = len(dates), dates[-1]
    ix = lambda d: (d - cm["d0"]).days
    realized = [close[i] / mvrv[i] if mvrv[i] else None for i in range(n)]

    # daily closes: the 200-day average and the Mayer multiple, the Puell multiple
    ma200 = rolling_mean(close, 200)
    mayer = [close[i] / ma200[i] if ma200[i] else None for i in range(n)]
    iss365 = rolling_mean(iss, 365)
    puell = [iss[i] / iss365[i] if iss365[i] and i >= 800 else None for i in range(n)]      # the first years of issuance in dollars are noise

    # weeks, Monday to Sunday; the 200-week average for every day counts that day as the week's latest close
    wk_i = [i for i in range(n) if dates[i].weekday() == 6]
    wk_end, wk_close = [dates[i] for i in wk_i], [close[i] for i in wk_i]
    pre = [0.0]
    for c in wk_close:
        pre.append(pre[-1] + c)
    w200 = [None] * n
    for i in range(n):
        k = bisect.bisect_left(wk_end, dates[i])            # full weeks that ended before this day's week
        if k >= 199:
            w200[i] = (pre[k] - pre[k - 199] + close[i]) / 200
    w200r = [close[i] / w200[i] - 1 if w200[i] else None for i in range(n)]
    rsiw, rsiw_st = rsi(wk_close)

    # months
    mo_i = [i for i in range(n - 1) if dates[i].month != dates[i + 1].month]
    mo_end, mo_close = [dates[i] for i in mo_i], [close[i] for i in mo_i]
    rsim, rsim_st = rsi(mo_close)

    # volume against its own 90 days before, Bitstamp
    vol_d, vol_r = [], []
    if bs:
        vol_d = sorted(bs)
        v = [bs[d][3] for d in vol_d]
        m90 = rolling_mean(v, 90)
        vol_r = [None] * len(v)
        for i in range(91, len(v)):
            if m90[i - 1] and m90[i - 1] > 0:
                vol_r[i] = v[i] / m90[i - 1]

    fng_d = sorted(fng) if fng else []
    fng_v = [fng[d] for d in fng_d]

    # BTC against the Nasdaq-100: every calendar day against the index's latest close
    ratio = [None] * n
    if ndx:
        nd, nv = [x[0] for x in ndx], [x[1] for x in ndx]
        for i in range(n):
            k = bisect.bisect_right(nd, dates[i])
            if k and (dates[i] - nd[k - 1]).days <= 6:
                ratio[i] = close[i] / nv[k - 1]

    above_rp = [mvrv[i] >= 1 for i in range(n)]
    above_ma = [bool(ma200[i]) and close[i] >= ma200[i] for i in range(n)]
    above_w = [bool(w200[i]) and close[i] >= w200[i] for i in range(n)]

    def extremes(lo, hi, until):
        """The highest traded price in lo..hi and the lowest after it until `until`, Bitstamp candles."""
        days = [d for d in sorted(bs) if lo <= d <= hi]
        pk = max(days, key=lambda d: bs[d][0])
        after = [d for d in sorted(bs) if pk <= d <= until]
        lw = min(after, key=lambda d: bs[d][1])
        return (pk, bs[pk][0]), (lw, bs[lw][1])

    def series(pk, px, upto):
        a = ix(pk)
        b = min(ix(upto), a + SPAN, n - 1)
        return [r1((close[i] / px - 1) * 100) for i in range(a, b + 1)], [r3(mvrv[i]) for i in range(a, b + 1)]

    def bear(pk, lw, end, lowpx):
        """What a bear market reached between its peak and `end` (a few days past the low for the earlier ones)."""
        week = dt.timedelta(days=7)
        out = {
            "mayer": pick(mayer, dates, pk, end),
            "w200": pick(w200r, dates, pk, end),
            "puell": pick(puell, dates, pk, end),
            "rsiW": pick(rsiw, wk_end, pk, end),
            "rsiM": pick(rsim, mo_end, pk, end + dt.timedelta(days=31) if end != last else end),
            "fng": pick(fng_v, fng_d, pk, end) if fng_d and fng_d[0] <= pk + dt.timedelta(days=120) else None,
            "vol": pick(vol_r, vol_d, lw - dt.timedelta(days=30), lw + dt.timedelta(days=3), max) if vol_d else None,
        }
        for k, digits in (("mayer", 3), ("puell", 3), ("rsiW", 1), ("rsiM", 1), ("vol", 1)):
            if out[k]:
                out[k]["v"] = round(out[k]["v"], digits)
        if out["w200"]:
            out["w200"]["v"] = r1(out["w200"]["v"] * 100)
        return out

    cycles, zones = [], []
    for c in CYCLES:
        if bs:
            (pk, ppx), (lw, lpx) = extremes(D(c["peak"][0]), D(c["peak"][1]), D(c["until"]))
        else:
            (pk, ppx), (lw, lpx) = ((D(c["spare"][0][0]), c["spare"][0][1]), (D(c["spare"][1][0]), c["spare"][1][1]))
        li, pi = ix(lw), ix(pk)
        end = lw + dt.timedelta(days=7)
        wide = min(li + 400, n - 1)
        below = sum(1 for i in range(pi, wide + 1) if mvrv[i] < 1)
        back = {}
        for key, flags in (("realized", above_rp), ("ma200", above_ma), ("w200", above_w)):
            j = first_hold(flags, li + 1)
            back[key] = j - li if j is not None else None
        dd, mv = series(pk, ppx, pk + dt.timedelta(days=SPAN))
        row = {"name": c["name"], "peak": {"d": iso(pk), "px": ppx}, "low": {"d": iso(lw), "px": lpx}, "days": (lw - pk).days,
               "dd": r1((lpx / ppx - 1) * 100), "lowR": r2(lpx / realized[li]) if realized[li] else None,
               "toHalving": (D(c["halving"]) - lw).days, "below": below, "min": bear(pk, lw, end, lpx), "back": back, "dd_": dd, "mv_": mv}
        # the stretch where bitcoin lost to the index: from the ratio's high around the peak to its low around the bottom
        if ndx:
            a, b = max(ix(pk - dt.timedelta(days=365)), 0), ix(pk + dt.timedelta(days=60))
            hi = max((i for i in range(a, b + 1) if ratio[i]), key=lambda i: ratio[i], default=None)
            if hi is not None:
                lo = min((i for i in range(hi, min(li + 120, n - 1) + 1) if ratio[i]), key=lambda i: ratio[i])
                row["ratioLag"] = lo - li
                zones.append({"cycle": c["name"], "from": iso(dates[hi]), "to": iso(dates[lo]), "days": lo - hi,
                              "btc": r1((close[lo] / close[hi] - 1) * 100), "ndx": r1(((close[lo] / ratio[lo]) / (close[hi] / ratio[hi]) - 1) * 100)})
        cycles.append(row)

    # the current cycle: Hyperliquid's candles as on the main page. When Hyperliquid is silent, the extremes it gave
    # before are kept and only the newer days are read from the spare (Bitstamp's candles, or plain closes).
    def scan(cand):
        days = [d for d in sorted(cand or {}) if d >= D(CUR_FROM)]
        if not days or days[0] > D("2025-09-01"):           # the candles must start before the peak
            return None
        p = max(days, key=lambda d: cand[d][0])
        l = min((d for d in days if d >= p), key=lambda d: cand[d][1])
        return (p, cand[p][0]), (l, cand[l][1])

    def carry(prev, since, cand):
        peak, low = prev
        for d in sorted(cand):
            if d <= since:
                continue
            if cand[d][0] > peak[1]:
                peak, low = (d, cand[d][0]), (d, cand[d][1])
            elif cand[d][1] < low[1]:
                low = (d, cand[d][1])
        return peak, low

    oc = (old or {}).get("cur") or {}
    try:
        kept = ((D(oc["peak"]["d"]), float(oc["peak"]["px"])), (D(oc["low"]["d"]), float(oc["low"]["px"])))
        kept_day, kept_src = D(old["close"]["d"]), str(oc.get("extremes") or "")
    except Exception:
        kept = None
    spare = {d: bs[d][:3] for d in bs} if bs else {dates[i]: (close[i], close[i], close[i]) for i in range(n)}
    got = scan(hl)
    if got:
        src_ext = "Hyperliquid"
    elif kept and kept_src == "Hyperliquid":
        got, src_ext = carry(kept, kept_day, spare), "Hyperliquid"
    elif bs:
        got, src_ext = scan(spare), "Bitstamp"
    elif kept:
        got, src_ext = carry(kept, kept_day, spare), kept_src or "closes"
    if not got:
        got, src_ext = scan(spare), "closes"
    cur_peak, cur_low = got
    pk, ppx = cur_peak
    lw, lpx = cur_low
    pi = ix(pk)
    li = min(ix(lw), n - 1)
    dd, mv = series(pk, ppx, last)
    cur_min = bear(pk, lw, last, lpx)
    if vol_d:                                     # for the current cycle the spike is looked for across the whole decline
        cur_min["vol"] = pick(vol_r, vol_d, pk, vol_d[-1], max)
        if cur_min["vol"]:
            cur_min["vol"]["v"] = round(cur_min["vol"]["v"], 1)
    cur = {"peak": {"d": iso(pk), "px": round(ppx, 2)}, "low": {"d": iso(lw), "px": round(lpx, 2)}, "lowR": r2(lpx / realized[li]) if realized[li] else None,
           "below": sum(1 for i in range(pi, n) if mvrv[i] < 1), "extremes": src_ext,
           "runs": {"realized": tail_run(above_rp), "ma200": tail_run(above_ma), "w200": tail_run(above_w)},
           "failed": {"realized": failed_hold(above_rp, dates, pi), "ma200": failed_hold(above_ma, dates, pi), "w200": failed_hold(above_w, dates, pi)},
           "now": {"mvrv": r3(mvrv[-1]), "mayer": r3(mayer[-1]), "w200": r1(w200r[-1] * 100) if w200r[-1] is not None else None, "puell": r3(puell[-1]),
                   "rsiW": r1(rsi_step(rsiw_st[-1], wk_close[-1], close[-1]) if wk_end[-1] != last else rsiw[-1]),
                   "rsiM": r1(rsi_step(rsim_st[-1], mo_close[-1], close[-1]) if mo_end[-1] != last else rsim[-1]),
                   "fng": {"v": fng_v[-1], "d": iso(fng_d[-1])} if fng_d else None,
                   "vol": {"v": round(vol_r[-2], 1), "d": iso(vol_d[-2])} if vol_d and vol_r[-2] else None},
           "min": cur_min, "dd_": dd, "mv_": mv}
    # the running week and month can undercut the lowest weekly and monthly close so far
    for key in ("rsiW", "rsiM"):
        v = cur["now"][key]
        if v is not None and (cur["min"][key] is None or v < cur["min"][key]["v"]):
            cur["min"][key] = {"v": v, "d": iso(last), "open": True}

    doc = {"v": 1, "updated": stamp(now), "close": {"v": round(close[-1], 2), "d": iso(last)},
           "src": {"close": "Coin Metrics", "volume": "Bitstamp" if bs else None, "extremes": src_ext, "index": "FRED" if ndx else None,
                   "mood": "alternative.me" if fng else None},
           "live": {"realized": {"v": round(realized[-1], 2), "d": iso(last)},
                    "ma200base": round(sum(close[-199:]), 2), "ma200": round(ma200[-1], 2),
                    "w200base": round(pre[-1] - pre[-200], 2),
                    "w200": round(w200[-1], 2),
                    "rsiW": {"ag": rsiw_st[-1][0], "al": rsiw_st[-1][1], "prev": round(wk_close[-1], 2), "end": iso(wk_end[-1])},
                    "rsiM": {"ag": rsim_st[-1][0], "al": rsim_st[-1][1], "prev": round(mo_close[-1], 2), "end": iso(mo_end[-1])}},
           "rules": {"hold": HOLD, "quiet": QUIET, "span": SPAN},
           "cur": cur, "cycles": cycles}

    # the next halving: ten minutes a block from the latest height
    oh = (old or {}).get("halving") or {}
    if tip:
        doc["halving"] = {"height": tip, "at": stamp(now), "next": NEXT_HALVING,
                          "eta": iso((now + dt.timedelta(minutes=10 * (NEXT_HALVING - tip))).date())}
    elif oh.get("eta"):
        doc["halving"] = oh

    # the index: its falls of 15% and deeper, and where bitcoin's own low came
    if ndx:
        nd, nv = [x[0] for x in ndx], [x[1] for x in ndx]
        eps, peak_i, low_i, open_ep = [], 0, 0, False
        for i in range(1, len(nv)):
            if nv[i] > nv[peak_i]:
                if open_ep:
                    eps.append((peak_i, low_i, True))
                peak_i, low_i, open_ep = i, i, False
            else:
                if nv[i] < nv[low_i]:
                    low_i = i
                if nv[low_i] / nv[peak_i] - 1 <= -0.15:
                    open_ep = True
        if open_ep:
            eps.append((peak_i, low_i, False))
        rows = []
        for p, l, done in eps:
            if nd[l] < D("2015-01-01"):
                continue
            a, b = nd[p], min(nd[l] + dt.timedelta(days=90), last)
            if bs:
                days = [d for d in sorted(bs) if a <= d <= b]
                bl = min(days, key=lambda d: bs[d][1])
                blow = {"d": iso(bl), "px": bs[bl][1]}
            else:
                i0 = min(range(ix(a), ix(b) + 1), key=lambda i: close[i])
                bl, blow = dates[i0], {"d": iso(dates[i0]), "px": round(close[i0], 2)}
            ti = ix(nd[l])
            rows.append({"peak": iso(nd[p]), "low": iso(nd[l]), "depth": r1((nv[l] / nv[p] - 1) * 100), "done": done,
                         "btcLow": blow, "lag": (bl - nd[l]).days,
                         "btc": r1((close[min(ti, n - 1)] / close[ix(nd[p])] - 1) * 100),
                         "btc180": r1((close[ti + 180] / close[ti] - 1) * 100) if ti + 180 < n else None})
        # the current stretch of weakness against the index
        a, b = max(ix(pk - dt.timedelta(days=365)), 0), min(ix(pk + dt.timedelta(days=60)), n - 1)
        hi = max((i for i in range(a, b + 1) if ratio[i]), key=lambda i: ratio[i])
        lo = min((i for i in range(hi, n) if ratio[i]), key=lambda i: ratio[i])
        zones.append({"cycle": "now", "from": iso(dates[hi]), "to": iso(dates[lo]), "days": lo - hi, "open": True,
                      "btc": r1((close[lo] / close[hi] - 1) * 100), "ndx": r1(((close[lo] / ratio[lo]) / (close[hi] / ratio[hi]) - 1) * 100)})
        first = next(i for i in range(n) if ratio[i] and dates[i] >= D("2013-01-01"))
        weekly = [[iso(dates[i]), round(ratio[i], 4)] for i in wk_i if i >= first and ratio[i]]
        if wk_end[-1] != last and ratio[-1]:
            weekly.append([iso(last), round(ratio[-1], 4)])
        doc["ndx"] = {"last": {"d": iso(nd[-1]), "v": nv[-1]}, "ratio": {"v": round(ratio[-1], 4), "d": iso(last),
                      "min": {"v": round(ratio[lo], 4), "d": iso(dates[lo])}, "since": (last - dates[lo]).days},
                      "zones": zones, "episodes": rows, "weekly": weekly}
    elif (old or {}).get("ndx"):
        doc["ndx"] = old["ndx"]
        for c in cycles:                            # the lag of the ratio's low is history: keep what was computed before
            prev = next((x for x in (old.get("cycles") or []) if x.get("name") == c["name"]), None)
            if prev and prev.get("ratioLag") is not None:
                c["ratioLag"] = prev["ratioLag"]

    # parts whose source was silent this time keep their previous values
    if not bs and old:
        for c in cycles:
            prev = next((x for x in (old.get("cycles") or []) if x.get("name") == c["name"]), None)
            if prev and (prev.get("min") or {}).get("vol"):
                c["min"]["vol"] = prev["min"]["vol"]
        oc = old.get("cur") or {}
        cur["min"]["vol"] = (oc.get("min") or {}).get("vol")
    if not fng and old:
        for c in cycles:
            prev = next((x for x in (old.get("cycles") or []) if x.get("name") == c["name"]), None)
            if prev and (prev.get("min") or {}).get("fng"):
                c["min"]["fng"] = prev["min"]["fng"]
        oc = old.get("cur") or {}
        cur["min"]["fng"], cur["now"]["fng"] = (oc.get("min") or {}).get("fng"), (oc.get("now") or {}).get("fng")
    return doc


def dump(doc):
    """One readable line per block, the long rows on lines of their own."""
    one = lambda x: json.dumps(x, ensure_ascii=False, separators=(",", ":"))
    cur = dict(doc["cur"])
    cyc = [dict(c) for c in doc["cycles"]]
    ndx = dict(doc["ndx"]) if doc.get("ndx") else None
    head = {k: v for k, v in doc.items() if k not in ("cur", "cycles", "ndx")}
    parts = [one(head)[:-1]]
    def with_series(c):
        dd, mv = c.pop("dd_"), c.pop("mv_")
        return one(c)[:-1] + ',\n"ddLine":' + one(dd) + ',\n"mvLine":' + one(mv) + "}"
    parts.append('"cur":' + with_series(cur))
    parts.append('"cycles":[\n' + ",\n".join(with_series(c) for c in cyc) + "\n]")
    if ndx:
        weekly, eps = ndx.pop("weekly"), ndx.pop("episodes")
        parts.append('"ndx":' + one(ndx)[:-1] + ',\n"episodes":[\n' + ",\n".join(one(e) for e in eps) + '\n],\n"weekly":' + one(weekly) + "}")
    return ",\n".join(parts) + "}\n"


def main():
    now = dt.datetime.now(dt.timezone.utc)
    try:
        old = json.load(open(OUT, encoding="utf-8"))
    except Exception:
        old = None
    if old and not FORCE and not SAMPLES:
        try:
            age = (now - dt.datetime.fromisoformat(str(old.get("updated")).replace("Z", "+00:00"))).total_seconds()
        except ValueError:
            age = 1e9
        if age < 2 * 3600 and old.get("v") == 1:
            print("cycle.json is fresh")
            return
    doc = build(now, old if old and old.get("v") == 1 else None)
    text = dump(doc)
    back = json.loads(text)
    if len(back["cycles"]) != len(CYCLES) or len(back["cur"]["ddLine"]) < 30:
        raise ValueError("odd result")
    open(OUT, "w", encoding="utf-8").write(text)
    c = back["cur"]
    print("cycle.json: close %s on %s, peak %s, low %s, %d bytes" % (back["close"]["v"], back["close"]["d"], c["peak"], c["low"], len(text)))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:                        # never fail the workflow: a stale file hides itself on the page
        print("cycle skipped:", repr(e))
        if SAMPLES:
            raise
