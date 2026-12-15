#!/usr/bin/env python3
"""
Crypto Market Dashboard & Top-60 Scanner (Zero Postgres Footprint)
------------------------------------------------------------------
Fetches live 1D (250 bars) & 4H (120 bars) OHLCV directly from Binance Public
Market Data API (data-api.binance.vision), Perpetual Funding Rates from Binance
Futures, Fear & Greed Index from Alternative.me, and Global Dominance from CoinGecko.

Outputs structured JSON between __CRYPTO_DASHBOARD_JSON_START__ and
__CRYPTO_DASHBOARD_JSON_END__ for Node to sync into Firestore (screener/crypto_dashboard).
"""

import json
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError

BINANCE_SPOT_BASES = [
    "https://data-api.binance.vision",
    "https://api.binance.com",
]
BINANCE_FUTURES_BASE = "https://fapi.binance.com"
FNG_URL = "https://api.alternative.me/fng/?limit=7"
COINGECKO_GLOBAL_URL = "https://api.coingecko.com/api/v3/global"

TOP_N_UNIVERSE = 60
MIN_QUOTE_VOL_24H = 3_000_000  # $3M minimum 24h liquidity

# Stablecoins, fiat pairs, wrapped/staked duplicates, gold tokens to exclude
EXCLUDED_BASES = {
    "USDC", "FDUSD", "TUSD", "USDP", "DAI", "USDE", "BUSD", "USD1", "RLUSD",
    "BFUSD", "XUSD", "PYUSD", "EUR", "EURI", "AEUR", "GBP", "TRY", "BRL",
    "AUD", "PAXG", "XAUT", "WBTC", "WBETH", "BNSOL", "STETH", "WETH", "USTC",
    "USDD", "GUSD", "FRAX", "LUSD", "SUSD", "EURC", "AEUR", "TUSD", "USDS",
}

CORE_MAJORS = ["BTC", "ETH", "SOL"]

# Curated narrative / category map for major liquid coins
NARRATIVE_MAP = {
    # Layer-1
    "BTC": "Layer-1", "ETH": "Layer-1", "SOL": "Layer-1", "BNB": "Layer-1",
    "XRP": "Layer-1", "ADA": "Layer-1", "AVAX": "Layer-1", "SUI": "Layer-1",
    "TON": "Layer-1", "TRX": "Layer-1", "DOT": "Layer-1", "NEAR": "Layer-1",
    "APT": "Layer-1", "SEI": "Layer-1", "ATOM": "Layer-1", "ALGO": "Layer-1",
    "HBAR": "Layer-1", "XLM": "Layer-1", "LTC": "Layer-1", "BCH": "Layer-1",
    "ETC": "Layer-1", "ICP": "Layer-1", "VET": "Layer-1", "KAS": "Layer-1",
    "TIA": "Layer-1", "INJ": "Layer-1", "FTM": "Layer-1", "S": "Layer-1",
    "EGLD": "Layer-1", "MINA": "Layer-1", "FLOW": "Layer-1", "KAVA": "Layer-1",
    "BERA": "Layer-1", "IP": "Layer-1", "HYPE": "Layer-1",
    # Layer-2
    "ARB": "Layer-2", "OP": "Layer-2", "POL": "Layer-2", "MATIC": "Layer-2",
    "STRK": "Layer-2", "IMX": "Layer-2", "MANTA": "Layer-2", "ZK": "Layer-2",
    "METIS": "Layer-2", "STX": "Layer-2", "LINEA": "Layer-2", "SCROLL": "Layer-2",
    "MOVE": "Layer-2",
    # DeFi
    "UNI": "DeFi", "AAVE": "DeFi", "LINK": "DeFi", "MKR": "DeFi", "SKY": "DeFi",
    "LDO": "DeFi", "ENA": "DeFi", "PENDLE": "DeFi", "CRV": "DeFi", "SNX": "DeFi",
    "COMP": "DeFi", "RUNE": "DeFi", "JUP": "DeFi", "RAY": "DeFi", "CAKE": "DeFi",
    "DYDX": "DeFi", "GMX": "DeFi", "1INCH": "DeFi", "ETHFI": "DeFi", "EIGEN": "DeFi",
    "MORPHO": "DeFi", "AERO": "DeFi", "SUSHI": "DeFi", "CVX": "DeFi",
    # AI & Data
    "TAO": "AI & Data", "FET": "AI & Data", "RENDER": "AI & Data", "RNDR": "AI & Data",
    "WLD": "AI & Data", "GRT": "AI & Data", "AR": "AI & Data", "FIL": "AI & Data",
    "ARKM": "AI & Data", "VIRTUAL": "AI & Data", "AIXBT": "AI & Data", "KAITO": "AI & Data",
    "IO": "AI & Data", "AKT": "AI & Data", "THETA": "AI & Data", "JASMY": "AI & Data",
    # Meme
    "DOGE": "Meme", "SHIB": "Meme", "PEPE": "Meme", "WIF": "Meme", "BONK": "Meme",
    "FLOKI": "Meme", "TRUMP": "Meme", "PENGU": "Meme", "PNUT": "Meme", "NEIRO": "Meme",
    "TURBO": "Meme", "BOME": "Meme", "MEME": "Meme", "1000SATS": "Meme", "ORDI": "Meme",
    "FARTCOIN": "Meme", "SPX": "Meme", "DOGS": "Meme", "POPCAT": "Meme", "MOODENG": "Meme",
    # Infra / RWA / Gaming
    "ONDO": "Infra & RWA", "PYTH": "Infra & RWA", "QNT": "Infra & RWA", "OM": "Infra & RWA",
    "ENS": "Infra & RWA", "ZRO": "Infra & RWA", "W": "Infra & RWA", "AXL": "Infra & RWA",
    "GALA": "Gaming", "SAND": "Gaming", "MANA": "Gaming", "AXS": "Gaming",
    "BEAMX": "Gaming", "PIXEL": "Gaming", "NOT": "Gaming", "SUPER": "Gaming",
    "ZEC": "Privacy", "XMR": "Privacy", "DASH": "Privacy",
}


def http_get_json(url, timeout=12):
    req = Request(
        url,
        headers={
            "User-Agent": "SmartAnalyser-CryptoScanner/1.0",
            "Accept": "application/json",
        },
    )
    with urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_binance_spot(path_and_query, timeout=12):
    last_err = None
    for base in BINANCE_SPOT_BASES:
        try:
            return http_get_json(f"{base}{path_and_query}", timeout=timeout)
        except Exception as exc:
            last_err = exc
    raise last_err


def calc_ema(values, period):
    if len(values) < period:
        return [None] * len(values)
    k = 2.0 / (period + 1.0)
    out = [None] * len(values)
    sma = sum(values[:period]) / period
    out[period - 1] = sma
    ema = sma
    for i in range(period, len(values)):
        ema = values[i] * k + ema * (1.0 - k)
        out[i] = ema
    return out


def calc_sma(values, period):
    if len(values) < period:
        return [None] * len(values)
    out = [None] * len(values)
    running = sum(values[:period])
    out[period - 1] = running / period
    for i in range(period, len(values)):
        running += values[i] - values[i - period]
        out[i] = running / period
    return out


def calc_atr(highs, lows, closes, period=14):
    n = len(closes)
    if n < period + 1:
        return None
    trs = []
    for i in range(1, n):
        tr = max(
            highs[i] - lows[i],
            abs(highs[i] - closes[i - 1]),
            abs(lows[i] - closes[i - 1]),
        )
        trs.append(tr)
    if len(trs) < period:
        return None
    # Wilder smoothing
    atr = sum(trs[:period]) / period
    for tr in trs[period:]:
        atr = (atr * (period - 1) + tr) / period
    return atr


def safe_round(val, digits=2):
    if val is None or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))):
        return None
    return round(float(val), digits)


def smart_price_round(price):
    if price is None:
        return None
    p = float(price)
    if p >= 1000:
        return round(p, 2)
    if p >= 10:
        return round(p, 3)
    if p >= 1:
        return round(p, 4)
    if p >= 0.01:
        return round(p, 5)
    return round(p, 8)


def fetch_macro_extras():
    fng = None
    global_data = None
    funding_map = {}

    # 1. Fear & Greed Index
    try:
        raw = http_get_json(FNG_URL, timeout=10)
        items = raw.get("data", [])
        if items:
            latest = items[0]
            val = int(latest.get("value", 50))
            prev_7d = int(items[-1].get("value", val)) if len(items) > 1 else val
            fng = {
                "value": val,
                "classification": latest.get("value_classification", "Neutral"),
                "delta_7d": val - prev_7d,
            }
    except Exception as exc:
        print(f"[WARN] Fear & Greed fetch failed: {exc}", file=sys.stderr)

    # 2. CoinGecko Global (BTC.D, ETH.D, Total Market Cap)
    try:
        raw = http_get_json(COINGECKO_GLOBAL_URL, timeout=10)
        d = raw.get("data", {})
        pct = d.get("market_cap_percentage", {})
        mcap = d.get("total_market_cap", {})
        global_data = {
            "btc_dominance": safe_round(pct.get("btc"), 2),
            "eth_dominance": safe_round(pct.get("eth"), 2),
            "total_mcap_usd": safe_round(mcap.get("usd"), 0),
            "mcap_change_24h": safe_round(d.get("market_cap_change_percentage_24h_usd"), 2),
        }
    except Exception as exc:
        print(f"[WARN] CoinGecko global fetch failed: {exc}", file=sys.stderr)

    # 3. Binance Futures Perpetual Funding Rates (all symbols in 1 call)
    try:
        raw = http_get_json(f"{BINANCE_FUTURES_BASE}/fapi/v1/premiumIndex", timeout=10)
        if isinstance(raw, list):
            for row in raw:
                sym = row.get("symbol", "")
                if sym.endswith("USDT"):
                    rate = row.get("lastFundingRate")
                    if rate is not None:
                        try:
                            funding_map[sym] = float(rate) * 100.0  # in % per 8h
                        except (TypeError, ValueError):
                            pass
    except Exception as exc:
        print(f"[WARN] Binance funding fetch failed: {exc}", file=sys.stderr)

    return fng, global_data, funding_map


def select_universe():
    tickers = fetch_binance_spot("/api/v3/ticker/24hr", timeout=15)
    candidates = []
    ticker_map = {}

    for t in tickers:
        sym = t.get("symbol", "")
        if not sym.endswith("USDT"):
            continue
        base = sym[:-4]
        if not base or base in EXCLUDED_BASES:
            continue
        # Exclude leveraged tokens like BTCUP/BTCDOWN/ETHBULL
        if any(base.endswith(suf) for suf in ("UP", "DOWN", "BULL", "BEAR")) and len(base) > 4:
            continue
        try:
            qvol = float(t.get("quoteVolume", 0) or 0)
            last_p = float(t.get("lastPrice", 0) or 0)
            chg_24h = float(t.get("priceChangePercent", 0) or 0)
        except (TypeError, ValueError):
            continue

        if last_p <= 0:
            continue

        entry = {
            "symbol": sym,
            "base": base,
            "quote_volume_24h": qvol,
            "last_price": last_p,
            "change_24h": chg_24h,
        }
        ticker_map[base] = entry
        if qvol >= MIN_QUOTE_VOL_24H or base in CORE_MAJORS:
            candidates.append(entry)

    candidates.sort(key=lambda x: x["quote_volume_24h"], reverse=True)

    selected = []
    seen = set()
    # Always include BTC, ETH, SOL first
    for core in CORE_MAJORS:
        if core in ticker_map:
            selected.append(ticker_map[core])
            seen.add(core)

    for c in candidates:
        if len(selected) >= TOP_N_UNIVERSE:
            break
        if c["base"] not in seen:
            selected.append(c)
            seen.add(c["base"])

    # Assign liquidity rank
    selected.sort(key=lambda x: x["quote_volume_24h"], reverse=True)
    for idx, item in enumerate(selected, start=1):
        item["vol_rank"] = idx

    return selected


def analyze_coin(meta, funding_pct):
    sym = meta["symbol"]
    base = meta["base"]

    klines_1d = fetch_binance_spot(f"/api/v3/klines?symbol={sym}&interval=1d&limit=250", timeout=12)
    if not klines_1d or len(klines_1d) < 35:
        return None

    klines_4h = fetch_binance_spot(f"/api/v3/klines?symbol={sym}&interval=4h&limit=100", timeout=12)
    if not klines_4h or len(klines_4h) < 30:
        return None

    # Parse 1D OHLCV
    highs_1d = [float(k[2]) for k in klines_1d]
    lows_1d = [float(k[3]) for k in klines_1d]
    closes_1d = [float(k[4]) for k in klines_1d]
    vols_1d = [float(k[7]) for k in klines_1d]  # quote asset volume (USDT)

    price = closes_1d[-1]
    if price <= 0:
        return None

    ema10_arr = calc_ema(closes_1d, 10)
    ema20_arr = calc_ema(closes_1d, 20)
    ema50_arr = calc_ema(closes_1d, 50)
    ema200_arr = calc_ema(closes_1d, 200)
    sma50_arr = calc_sma(closes_1d, 50)
    sma200_arr = calc_sma(closes_1d, 200)

    ema10 = ema10_arr[-1]
    ema20 = ema20_arr[-1]
    ema50 = ema50_arr[-1]
    ema200 = ema200_arr[-1]
    sma50 = sma50_arr[-1]
    sma200 = sma200_arr[-1]

    def pct_from(ref):
        if ref is None or ref <= 0:
            return None
        return ((price - ref) / ref) * 100.0

    def ret_over(days):
        if len(closes_1d) <= days:
            return None
        prev = closes_1d[-(days + 1)]
        if prev <= 0:
            return None
        return ((price - prev) / prev) * 100.0

    ret_1d = meta["change_24h"]
    ret_7d = ret_over(7)
    ret_30d = ret_over(30)
    ret_90d = ret_over(90) if len(closes_1d) > 90 else ret_over(len(closes_1d) - 1)

    atr14 = calc_atr(highs_1d, lows_1d, closes_1d, 14)
    atr14_pct = (atr14 / price) * 100.0 if atr14 else None

    # ADR14 (%)
    adr_samples = [
        ((highs_1d[i] - lows_1d[i]) / lows_1d[i]) * 100.0
        for i in range(max(0, len(closes_1d) - 14), len(closes_1d))
        if lows_1d[i] > 0
    ]
    adr14_pct = sum(adr_samples) / len(adr_samples) if adr_samples else None

    # 1D RVOL (use max of current bar or yesterday completed bar vs 20D avg)
    avg_vol_20d = sum(vols_1d[-21:-1]) / 20.0 if len(vols_1d) >= 21 else sum(vols_1d) / len(vols_1d)
    rvol_1d = (max(vols_1d[-1], vols_1d[-2]) / avg_vol_20d) if avg_vol_20d > 0 else 1.0

    # Golden Cross / Death Cross Detection (SMA50 vs SMA200)
    cross_state = None
    cross_gap_pct = None
    recent_cross = None
    days_since_cross = None

    if sma50 is not None and sma200 is not None and sma200 > 0:
        cross_state = "GOLDEN" if sma50 > sma200 else "DEATH"
        cross_gap_pct = ((sma50 - sma200) / sma200) * 100.0

        # Scan last 30 days for an exact crossover
        max_lookback = min(30, len(closes_1d) - 201)
        for back in range(0, max(0, max_lookback)):
            idx = len(closes_1d) - 1 - back
            s50_cur, s200_cur = sma50_arr[idx], sma200_arr[idx]
            s50_prv, s200_prv = sma50_arr[idx - 1], sma200_arr[idx - 1]
            if None in (s50_cur, s200_cur, s50_prv, s200_prv):
                continue
            if s50_prv <= s200_prv and s50_cur > s200_cur:
                days_since_cross = back
                if back <= 7:
                    recent_cross = "GOLDEN_CROSS"
                break
            if s50_prv >= s200_prv and s50_cur < s200_cur:
                days_since_cross = back
                if back <= 7:
                    recent_cross = "DEATH_CROSS"
                break

        # If no exact crossover in last 7 days, check approaching within 3.5%
        if recent_cross is None and len(sma50_arr) >= 6 and sma50_arr[-6] is not None:
            sma50_rising = sma50 > sma50_arr[-6]
            if -3.5 <= cross_gap_pct < 0 and sma50_rising:
                recent_cross = "APPROACHING_GOLDEN"
            elif 0 < cross_gap_pct <= 3.5 and not sma50_rising:
                recent_cross = "APPROACHING_DEATH"

    # Parse 4H OHLCV
    highs_4h = [float(k[2]) for k in klines_4h]
    lows_4h = [float(k[3]) for k in klines_4h]
    closes_4h = [float(k[4]) for k in klines_4h]
    vols_4h = [float(k[7]) for k in klines_4h]

    ema10_4h = calc_ema(closes_4h, 10)[-1]
    ema20_4h = calc_ema(closes_4h, 20)[-1]
    ema50_4h = calc_ema(closes_4h, 50)[-1]

    avg_vol_4h = sum(vols_4h[-21:-1]) / 20.0 if len(vols_4h) >= 21 else sum(vols_4h) / len(vols_4h)
    # Check current or just-closed 4H candle volume spike
    rvol_4h = (max(vols_4h[-1], vols_4h[-2]) / avg_vol_4h) if avg_vol_4h > 0 else 1.0

    # 4H breakout: price above or within 1.5% of prior 12-bar (48h) high
    prev_48h_high = max(highs_4h[-14:-2]) if len(highs_4h) >= 14 else max(highs_4h[:-1])
    breakout_4h = price >= prev_48h_high * 0.985

    # Tightness on 1D: last 4 days range vs 14D ADR
    recent_4d_ranges = [
        ((highs_1d[i] - lows_1d[i]) / lows_1d[i]) * 100.0
        for i in range(len(closes_1d) - 4, len(closes_1d))
        if lows_1d[i] > 0
    ]
    recent_4d_adr = sum(recent_4d_ranges) / len(recent_4d_ranges) if recent_4d_ranges else None
    is_tightening = bool(recent_4d_adr and adr14_pct and recent_4d_adr <= adr14_pct * 0.92)

    # Trend state label (similar to Stock Sector ETFs)
    above_e10 = bool(ema10 and price > ema10)
    above_e20 = bool(ema20 and price > ema20)
    above_e50 = bool(ema50 and price > ema50)
    above_s50 = bool(sma50 and price > sma50)
    above_s200 = bool(sma200 and price > sma200)

    if above_e10 and above_e20 and (above_s50 or sma50 is None):
        trend_state = "UPTREND"
    elif above_e20 or above_s50:
        trend_state = "PULLBACK"
    else:
        trend_state = "DOWNTREND"

    return {
        "symbol": sym,
        "base": base,
        "category": NARRATIVE_MAP.get(base, "Other"),
        "vol_rank": meta["vol_rank"],
        "quote_volume_24h": round(meta["quote_volume_24h"], 0),
        "price": smart_price_round(price),
        "ret_1d": safe_round(ret_1d, 2),
        "ret_7d": safe_round(ret_7d, 2),
        "ret_30d": safe_round(ret_30d, 2),
        "ret_90d": safe_round(ret_90d, 2),
        "ema10": smart_price_round(ema10),
        "ema20": smart_price_round(ema20),
        "ema50": smart_price_round(ema50),
        "ema200": smart_price_round(ema200),
        "sma50": smart_price_round(sma50),
        "sma200": smart_price_round(sma200),
        "dist_ema10_pct": safe_round(pct_from(ema10), 2),
        "dist_ema20_pct": safe_round(pct_from(ema20), 2),
        "dist_ema50_pct": safe_round(pct_from(ema50), 2),
        "dist_ema200_pct": safe_round(pct_from(ema200), 2),
        "dist_sma50_pct": safe_round(pct_from(sma50), 2),
        "dist_sma200_pct": safe_round(pct_from(sma200), 2),
        "ema10_4h": smart_price_round(ema10_4h),
        "ema20_4h": smart_price_round(ema20_4h),
        "ema50_4h": smart_price_round(ema50_4h),
        "above_ema10": above_e10,
        "above_ema20": above_e20,
        "above_sma50": above_s50,
        "above_sma200": above_s200,
        "trend_state": trend_state,
        "atr14_pct": safe_round(atr14_pct, 2),
        "adr14_pct": safe_round(adr14_pct, 2),
        "rvol_1d": safe_round(rvol_1d, 2),
        "rvol_4h": safe_round(rvol_4h, 2),
        "breakout_4h": breakout_4h,
        "is_tightening": is_tightening,
        "funding_rate_pct": safe_round(funding_pct, 4) if funding_pct is not None else None,
        "cross_state": cross_state,
        "cross_gap_pct": safe_round(cross_gap_pct, 2),
        "recent_cross": recent_cross,
        "days_since_cross": days_since_cross,
    }


def score_and_classify_setups(coins, btc):
    btc_7d = (btc.get("ret_7d") or 0.0) if btc else 0.0
    btc_30d = (btc.get("ret_30d") or 0.0) if btc else 0.0

    momentum_setups = []
    swing_setups = []
    cross_signals = []

    for c in coins:
        c["rs_vs_btc_7d"] = safe_round((c["ret_7d"] or 0.0) - btc_7d, 2)
        c["rs_vs_btc_30d"] = safe_round((c["ret_30d"] or 0.0) - btc_30d, 2)

        price = c["price"]
        atr_pct = c["atr14_pct"] or 5.0
        dist_e10 = c["dist_ema10_pct"] if c["dist_ema10_pct"] is not None else 0.0
        funding = c["funding_rate_pct"] or 0.0
        rvol_4h = c["rvol_4h"] or 1.0
        rvol_1d = c["rvol_1d"] or 1.0
        rs_7d = c["rs_vs_btc_7d"] or 0.0
        rs_30d = c["rs_vs_btc_30d"] or 0.0

        # Overheated funding warning
        funding_warning = None
        if funding >= 0.05:
            funding_warning = "EXTREME_LONG_CROWDING"
        elif funding >= 0.03:
            funding_warning = "HIGH_FUNDING"
        elif funding <= -0.02:
            funding_warning = "SHORT_SQUEEZE_FUEL"
        c["funding_warning"] = funding_warning

        # ── MODE 1: Vurkaç / Momentum (4H + 1D) ──
        e10_4h = c["ema10_4h"]
        e20_4h = c["ema20_4h"]
        bull_4h = bool(e10_4h and e20_4h and price > e10_4h and e10_4h >= e20_4h * 0.995)
        bull_1d = bool(c["above_ema20"] and (c["ema10"] is None or c["ema20"] is None or c["ema10"] >= c["ema20"] * 0.985))
        has_vol = (rvol_4h >= 1.45) or (rvol_1d >= 1.45)

        if bull_4h and bull_1d and has_vol and rs_7d > 0 and dist_e10 <= 20.0:
            score = 50
            if c["breakout_4h"]:
                score += 12
            if rvol_4h >= 2.2 or rvol_1d >= 2.2:
                score += 12
            elif rvol_4h >= 1.7 or rvol_1d >= 1.7:
                score += 7
            if rs_7d >= 5.0:
                score += 12
            elif rs_7d >= 2.0:
                score += 7
            if c["above_sma50"]:
                score += 8
            if c["cross_state"] == "GOLDEN":
                score += 6
            if funding >= 0.05:
                score -= 10
            elif funding <= -0.01:
                score += 4
            if dist_e10 > 12.0:
                score -= 6

            score = max(0, min(100, int(round(score))))
            grade = "A+" if score >= 82 else ("A" if score >= 70 else "B")

            # ATR / 4H EMA20 stop (clamped 3% - 12%)
            atr_stop = price * (1.0 - max(0.03, min(0.12, (atr_pct * 1.35) / 100.0)))
            stop_p = max(atr_stop, e20_4h * 0.992) if e20_4h and e20_4h < price * 0.975 else atr_stop
            stop_pct = ((stop_p - price) / price) * 100.0

            momentum_setups.append({
                **c,
                "setup_mode": "momentum_4h",
                "score": score,
                "grade": grade,
                "suggested_stop": smart_price_round(stop_p),
                "stop_pct": safe_round(stop_pct, 2),
                "signal_note": "4H Breakout + Hacim" if c["breakout_4h"] else "4H Trend + Hacim",
            })

        # ── MODE 2: Swing / Qullamaggie (1D) ──
        prior_move = ((c["ret_30d"] or 0.0) >= 12.0) or ((c["ret_90d"] or 0.0) >= 25.0)
        surfing_mas = (
            c["ema10"] is not None
            and c["ema20"] is not None
            and price >= c["ema20"] * 0.985
            and c["ema10"] >= c["ema20"] * 0.99
            and -4.0 <= dist_e10 <= 12.0
        )
        if prior_move and surfing_mas and (c["is_tightening"] or c["breakout_4h"] or rvol_1d >= 1.5):
            score = 52
            if c["is_tightening"]:
                score += 12
            if c["above_sma50"]:
                score += 10
            if c["cross_state"] == "GOLDEN":
                score += 8
            if rs_30d >= 10.0:
                score += 10
            elif rs_30d >= 3.0:
                score += 6
            if c["above_ema10"]:
                score += 8
            if funding >= 0.05:
                score -= 8

            score = max(0, min(100, int(round(score))))
            grade = "A+" if score >= 82 else ("A" if score >= 70 else "B")

            atr_stop = price * (1.0 - max(0.04, min(0.14, (atr_pct * 1.6) / 100.0)))
            stop_p = min(atr_stop, c["ema20"] * 0.985) if c["ema20"] and c["ema20"] < price else atr_stop
            # Ensure stop is not wider than 14%
            stop_p = max(stop_p, price * 0.86)
            stop_pct = ((stop_p - price) / price) * 100.0

            swing_setups.append({
                **c,
                "setup_mode": "swing_1d",
                "score": score,
                "grade": grade,
                "suggested_stop": smart_price_round(stop_p),
                "stop_pct": safe_round(stop_pct, 2),
                "signal_note": "1D Sıkışma (EMA10/20)" if c["is_tightening"] else "1D Trend Sörfü",
            })

        # ── MODE 3: Golden / Death Cross Radar ──
        if c["recent_cross"] is not None:
            cross_signals.append({
                **c,
                "setup_mode": "cross_radar",
            })

    momentum_setups.sort(key=lambda x: (x["score"], x["rvol_4h"] or 0), reverse=True)
    swing_setups.sort(key=lambda x: (x["score"], x["rs_vs_btc_30d"] or 0), reverse=True)

    # Sort cross signals: fresh GOLDEN_CROSS first, then APPROACHING_GOLDEN, then DEATH_CROSS, then APPROACHING_DEATH
    cross_order = {
        "GOLDEN_CROSS": 0,
        "APPROACHING_GOLDEN": 1,
        "DEATH_CROSS": 2,
        "APPROACHING_DEATH": 3,
    }
    cross_signals.sort(
        key=lambda x: (
            cross_order.get(x["recent_cross"], 9),
            x["days_since_cross"] if x["days_since_cross"] is not None else 99,
            abs(x["cross_gap_pct"] or 99),
        )
    )

    return momentum_setups, swing_setups, cross_signals


def compute_narratives(coins):
    groups = {}
    for c in coins:
        cat = c["category"]
        if cat == "Other":
            continue
        groups.setdefault(cat, []).append(c)

    result = []
    for cat, members in groups.items():
        if len(members) < 2:
            continue
        n = len(members)
        ret_1d_vals = sorted([m["ret_1d"] for m in members if m["ret_1d"] is not None])
        ret_7d_vals = sorted([m["ret_7d"] for m in members if m["ret_7d"] is not None])
        ret_30d_vals = sorted([m["ret_30d"] for m in members if m["ret_30d"] is not None])

        def med(arr):
            if not arr:
                return 0.0
            mid = len(arr) // 2
            return arr[mid] if len(arr) % 2 == 1 else (arr[mid - 1] + arr[mid]) / 2.0

        pct_e20 = (sum(1 for m in members if m["above_ema20"]) / n) * 100.0
        pct_s50 = (sum(1 for m in members if m["above_sma50"]) / n) * 100.0
        med_7d = med(ret_7d_vals)
        med_1d = med(ret_1d_vals)
        med_30d = med(ret_30d_vals)

        if pct_e20 >= 65 and med_7d > 0:
            state = "LEADING"
        elif pct_e20 >= 45 or med_7d > 2.0:
            state = "IMPROVING"
        elif pct_e20 >= 25:
            state = "WEAKENING"
        else:
            state = "LAGGING"

        top_leaders = sorted(members, key=lambda x: x["ret_7d"] or -999, reverse=True)[:3]

        result.append({
            "name": cat,
            "count": n,
            "median_1d": safe_round(med_1d, 2),
            "median_7d": safe_round(med_7d, 2),
            "median_30d": safe_round(med_30d, 2),
            "pct_above_ema20": safe_round(pct_e20, 1),
            "pct_above_sma50": safe_round(pct_s50, 1),
            "state": state,
            "leaders": [m["base"] for m in top_leaders],
        })

    result.sort(key=lambda x: (x["pct_above_ema20"], x["median_7d"]), reverse=True)
    return result


def compute_regime(coins, majors, fng):
    btc = majors.get("BTC")
    eth = majors.get("ETH")
    sol = majors.get("SOL")

    n = len(coins) or 1
    pct_above_e10 = (sum(1 for c in coins if c["above_ema10"]) / n) * 100.0
    pct_above_e20 = (sum(1 for c in coins if c["above_ema20"]) / n) * 100.0
    pct_above_s50 = (sum(1 for c in coins if c["above_sma50"]) / n) * 100.0
    pct_above_s200 = (sum(1 for c in coins if c["above_sma200"]) / n) * 100.0

    funding_vals = [c["funding_rate_pct"] for c in coins if c["funding_rate_pct"] is not None]
    avg_funding = sum(funding_vals) / len(funding_vals) if funding_vals else 0.0

    # Composite Score (0 - 100)
    score = 0.0

    # 1. BTC Trend Stack (40 pts)
    if btc:
        if btc["above_ema10"]:
            score += 10
        if btc["above_ema20"]:
            score += 12
        if btc["above_sma50"]:
            score += 10
        if btc["above_sma200"]:
            score += 8

    # 2. Top-60 Breadth (30 pts)
    score += min(18.0, (pct_above_e20 / 100.0) * 18.0)
    score += min(12.0, (pct_above_s50 / 100.0) * 12.0)

    # 3. ETH & SOL Confirmation (15 pts)
    if eth and eth["above_ema20"]:
        score += 7.5
    if sol and sol["above_ema20"]:
        score += 7.5

    # 4. Sentiment & Leverage Health (15 pts)
    fng_val = fng["value"] if fng else 50
    if 35 <= fng_val <= 75:
        score += 10
    elif 20 <= fng_val < 35 or 75 < fng_val <= 85:
        score += 5
    else:
        score += 2  # extreme fear or extreme greed euphoria

    if -0.01 <= avg_funding <= 0.025:
        score += 5  # healthy leverage
    elif avg_funding < -0.01:
        score += 4  # short squeeze fuel
    elif avg_funding <= 0.045:
        score += 2
    else:
        score += 0  # dangerously crowded longs

    composite = int(round(max(0, min(100, score))))

    if composite >= 65 and btc and btc["above_ema20"]:
        light = "green"
        label = "RISK-ON (Vurkaç & Swing Aktif)"
        summary = "BTC EMA20 üzerinde ve kripto genişliği güçlü. BTC'yi yenen (RS+) liderlerde vurkaç ve swing denenebilir."
    elif composite >= 42:
        light = "yellow"
        label = "SEÇİCİ / TEMKİNLİ"
        summary = "Piyasa karışık. Sadece BTC'den belirgin şekilde güçlü (RS+) ve hacimli seçili coinlerde küçük boyutla işlem açılmalı."
    else:
        light = "red"
        label = "RISK-OFF (BTC Zayıf — Altcoin Tehlikeli)"
        summary = "BTC ana ortalamaların altında veya piyasa genişliği zayıf. Altcoin vurkaç/long denemek yüksek zarar riski taşır."

    eth_btc_ratio = None
    if eth and btc and btc["price"] and btc["price"] > 0:
        eth_btc_ratio = safe_round(eth["price"] / btc["price"], 5)

    return {
        "overall_light": light,
        "composite_score": composite,
        "label": label,
        "summary": summary,
        "breadth": {
            "universe_size": len(coins),
            "pct_above_ema10": safe_round(pct_above_e10, 1),
            "pct_above_ema20": safe_round(pct_above_e20, 1),
            "pct_above_sma50": safe_round(pct_above_s50, 1),
            "pct_above_sma200": safe_round(pct_above_s200, 1),
        },
        "avg_funding_pct": safe_round(avg_funding, 4),
        "eth_btc_ratio": eth_btc_ratio,
    }


def main():
    t0 = time.time()
    fng, global_data, funding_map = fetch_macro_extras()
    universe = select_universe()

    coins = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {
            pool.submit(analyze_coin, item, funding_map.get(item["symbol"])): item["symbol"]
            for item in universe
        }
        for fut in as_completed(futures):
            try:
                res = fut.result()
                if res:
                    coins.append(res)
            except Exception as exc:
                print(f"[WARN] Failed {futures[fut]}: {exc}", file=sys.stderr)

    coins.sort(key=lambda x: x["vol_rank"])
    majors = {c["base"]: c for c in coins if c["base"] in CORE_MAJORS}
    btc = majors.get("BTC")

    momentum_setups, swing_setups, cross_signals = score_and_classify_setups(coins, btc)
    narratives = compute_narratives(coins)
    regime = compute_regime(coins, majors, fng)

    # Compact universe snapshot for quick table / search
    universe_compact = [
        {
            "symbol": c["symbol"],
            "base": c["base"],
            "category": c["category"],
            "vol_rank": c["vol_rank"],
            "price": c["price"],
            "ret_1d": c["ret_1d"],
            "ret_7d": c["ret_7d"],
            "ret_30d": c["ret_30d"],
            "rs_vs_btc_7d": c["rs_vs_btc_7d"],
            "rvol_4h": c["rvol_4h"],
            "rvol_1d": c["rvol_1d"],
            "trend_state": c["trend_state"],
            "cross_state": c["cross_state"],
            "recent_cross": c["recent_cross"],
            "funding_rate_pct": c["funding_rate_pct"],
            "funding_warning": c["funding_warning"],
            "dist_ema20_pct": c["dist_ema20_pct"],
        }
        for c in coins
    ]

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "elapsed_sec": round(time.time() - t0, 2),
        "regime": regime,
        "macro": {
            "fear_greed": fng,
            "global": global_data,
        },
        "majors": {
            "BTC": majors.get("BTC"),
            "ETH": majors.get("ETH"),
            "SOL": majors.get("SOL"),
        },
        "narratives": narratives,
        "setups": {
            "momentum_4h": momentum_setups[:25],
            "swing_1d": swing_setups[:25],
            "cross_radar": cross_signals[:30],
        },
        "counts": {
            "universe": len(coins),
            "momentum_4h": len(momentum_setups),
            "swing_1d": len(swing_setups),
            "cross_radar": len(cross_signals),
            "golden_crosses": sum(1 for c in cross_signals if c["recent_cross"] == "GOLDEN_CROSS"),
            "death_crosses": sum(1 for c in cross_signals if c["recent_cross"] == "DEATH_CROSS"),
        },
        "top_coins": universe_compact,
    }

    print("__CRYPTO_DASHBOARD_JSON_START__")
    print(json.dumps(payload, separators=(",", ":")))
    print("__CRYPTO_DASHBOARD_JSON_END__")


if __name__ == "__main__":
    main()
