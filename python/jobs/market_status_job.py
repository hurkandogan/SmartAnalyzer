import os
import sys
import json
import time
import logging
from datetime import datetime, timezone
import psycopg2
from psycopg2.extras import RealDictCursor
import yfinance as yf
import pandas as pd
import numpy as np
from dotenv import load_dotenv

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] market_status_job: %(message)s")
logger = logging.getLogger("market_status_job")

DB_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/smart_analyser")

INDEX_CONFIG = [
    {
        "symbol": "QQQ",
        "name": "Invesco QQQ (Nasdaq 100)",
        "short_name": "Nasdaq 100",
        "role": "Growth & Tech Leaders Compass",
    },
    {
        "symbol": "SPY",
        "name": "SPDR S&P 500 ETF",
        "short_name": "S&P 500",
        "role": "Broad Cap-Weighted Market",
    },
    {
        "symbol": "RSP",
        "name": "Invesco S&P 500 Equal Weight",
        "short_name": "S&P Equal Weight",
        "role": "True Market Participation (Breadth ETF)",
    },
    {
        "symbol": "IWM",
        "name": "iShares Russell 2000 ETF",
        "short_name": "Russell 2000",
        "role": "Small-Cap & Speculative Risk Appetite",
    },
]

MACRO_OPTION_TICKERS = [
    "^VIX",
    "^VIX9D",
    "^VIX3M",
    "^SKEW",
    "HYG",
    "TLT",
    "^TNX",
    "DX-Y.NYB",
    "XLY",
    "XLP",
]

SECTOR_ETF_CONFIG = [
    {"symbol": "XLK", "name": "Technology", "filter_hint": "Software"},
    {"symbol": "SMH", "name": "Semiconductors", "filter_hint": "Semiconductors"},
    {"symbol": "XLC", "name": "Comm. Services", "filter_hint": "Internet"},
    {"symbol": "XLY", "name": "Consumer Discret.", "filter_hint": "Retail"},
    {"symbol": "XLF", "name": "Financials", "filter_hint": "Banks"},
    {"symbol": "XLI", "name": "Industrials", "filter_hint": "Aerospace"},
    {"symbol": "XLV", "name": "Healthcare", "filter_hint": "Healthcare"},
    {"symbol": "XBI", "name": "Biotech", "filter_hint": "Biotechnology"},
    {"symbol": "XLE", "name": "Energy", "filter_hint": "Oil&Gas"},
    {"symbol": "XLP", "name": "Consumer Staples", "filter_hint": "Food"},
    {"symbol": "XLU", "name": "Utilities", "filter_hint": "Electric"},
    {"symbol": "XLB", "name": "Materials", "filter_hint": "Mining"},
    {"symbol": "XLRE", "name": "Real Estate", "filter_hint": "REITS"},
]


def safe_round(val, digits=2):
    if val is None:
        return None
    try:
        f = float(val)
        if np.isnan(f) or np.isinf(f):
            return None
        return round(f, digits)
    except Exception:
        return None


def analyze_index_series(df: pd.DataFrame, meta: dict, ticker_info: dict = None) -> dict:
    """Computes live MAs, slopes, distances, and traffic light for an index ETF, incorporating live premarket/postmarket quotes."""
    if df is None or df.empty:
        return {
            **meta,
            "price": None,
            "light": "yellow",
            "status_label": "No Data",
        }

    closes = df["Close"].dropna()
    if len(closes) < 20:
        return {
            **meta,
            "price": safe_round(closes.iloc[-1]) if len(closes) else None,
            "light": "yellow",
            "status_label": "Insufficient History",
        }

    ema10_s = closes.ewm(span=10, adjust=False).mean()
    ema20_s = closes.ewm(span=20, adjust=False).mean()
    ema50_s = closes.ewm(span=50, adjust=False).mean()
    ema200_s = closes.ewm(span=200, adjust=False).mean()
    sma50_s = closes.rolling(50).mean()
    sma200_s = closes.rolling(200).mean()

    hist_last = float(closes.iloc[-1])
    hist_prev = float(closes.iloc[-2]) if len(closes) >= 2 else hist_last
    close_5d_ago = float(closes.iloc[-6]) if len(closes) >= 6 else hist_prev

    # Inspect live ticker info for pre-market / post-market price
    info = ticker_info or {}
    pre_price = info.get("preMarketPrice")
    post_price = info.get("postMarketPrice")
    reg_price = info.get("regularMarketPrice")
    market_state = info.get("marketState") or "REGULAR"

    price = hist_last
    session_tag = "REG"
    change_1d_pct = ((hist_last - hist_prev) / hist_prev) * 100.0 if hist_prev else 0.0

    if market_state == "PRE" and pre_price is not None and pre_price > 0:
        price = float(pre_price)
        session_tag = "PRE"
        # In premarket, change is measured against yesterday's regular close (hist_last)
        change_1d_pct = ((price - hist_last) / hist_last) * 100.0 if hist_last else 0.0
    elif market_state == "POST" and post_price is not None and post_price > 0:
        price = float(post_price)
        session_tag = "POST"
        change_1d_pct = ((price - hist_last) / hist_last) * 100.0 if hist_last else 0.0
    elif reg_price is not None and reg_price > 0:
        price = float(reg_price)
        # If today's regular session is live and regularMarketPreviousClose is available
        reg_prev = info.get("regularMarketPreviousClose")
        base_prev = float(reg_prev) if reg_prev else hist_prev
        change_1d_pct = ((price - base_prev) / base_prev) * 100.0 if base_prev else 0.0

    change_5d_pct = ((price - close_5d_ago) / close_5d_ago) * 100.0 if close_5d_ago else 0.0

    ema10 = float(ema10_s.iloc[-1])
    ema20 = float(ema20_s.iloc[-1])
    ema50 = float(ema50_s.iloc[-1]) if not np.isnan(ema50_s.iloc[-1]) else ema20
    ema200 = float(ema200_s.iloc[-1]) if not np.isnan(ema200_s.iloc[-1]) else ema50
    sma50 = float(sma50_s.iloc[-1]) if not np.isnan(sma50_s.iloc[-1]) else ema20
    sma200 = float(sma200_s.iloc[-1]) if len(closes) >= 200 and not np.isnan(sma200_s.iloc[-1]) else sma50

    ema10_5d_ago = float(ema10_s.iloc[-6]) if len(ema10_s) >= 6 else ema10
    ema20_5d_ago = float(ema20_s.iloc[-6]) if len(ema20_s) >= 6 else ema20
    sma50_5d_ago = float(sma50_s.iloc[-6]) if len(sma50_s) >= 6 and not np.isnan(sma50_s.iloc[-6]) else sma50

    ema10_slope_pct = ((ema10 - ema10_5d_ago) / ema10_5d_ago) * 100.0 if ema10_5d_ago else 0.0
    ema20_slope_pct = ((ema20 - ema20_5d_ago) / ema20_5d_ago) * 100.0 if ema20_5d_ago else 0.0
    sma50_slope_pct = ((sma50 - sma50_5d_ago) / sma50_5d_ago) * 100.0 if sma50_5d_ago else 0.0

    above_ema10 = price > ema10
    above_ema20 = price > ema20
    above_ema50 = price > ema50
    above_ema200 = price > ema200
    above_sma50 = price > sma50
    above_sma200 = price > sma200
    ema10_gt_ema20 = ema10 > ema20
    ema20_rising = ema20_slope_pct >= -0.05

    dist_ema10_pct = ((price - ema10) / ema10) * 100.0
    dist_ema20_pct = ((price - ema20) / ema20) * 100.0
    dist_ema50_pct = ((price - ema50) / ema50) * 100.0
    dist_ema200_pct = ((price - ema200) / ema200) * 100.0
    dist_sma50_pct = ((price - sma50) / sma50) * 100.0
    dist_sma200_pct = ((price - sma200) / sma200) * 100.0

    # Traffic Light Logic (Qullamaggie Index Rules)
    if above_ema10 and above_ema20 and ema10_gt_ema20 and above_sma50:
        light = "green"
        status_label = "Full Bull Surf (Price > EMA10 > EMA20 > SMA50)"
        short_status = "BULL SURF"
        score = 95 if above_sma200 else 82
    elif above_ema20 and ema10_gt_ema20:
        light = "green"
        status_label = "Early Surf / Holding EMA20"
        short_status = "EARLY SURF"
        score = 78 if above_sma200 else 70
    elif above_sma50 and (above_ema20 or ema10_gt_ema20):
        light = "yellow"
        status_label = "Pullback to EMA20/SMA50 Support"
        short_status = "PULLBACK / SUPPORT"
        score = 58
    elif above_sma50 or (above_sma200 and dist_ema20_pct > -2.5):
        light = "yellow"
        status_label = "Choppy / Testing Key Support"
        short_status = "CHOP / CAUTION"
        score = 45
    else:
        light = "red"
        if not above_sma200 and not above_sma50:
            status_label = "Bearish Downtrend (Below EMA10/20, SMA50 & SMA200)"
            short_status = "DEEP BEAR"
            score = 15
        else:
            status_label = "Correction Mode (Below EMA10, EMA20 & SMA50)"
            short_status = "CORRECTION"
            score = 25

    return {
        **meta,
        "price": safe_round(price),
        "session_tag": session_tag,
        "market_state": market_state,
        "change_1d_pct": safe_round(change_1d_pct),
        "change_5d_pct": safe_round(change_5d_pct),
        "ema10": safe_round(ema10),
        "ema20": safe_round(ema20),
        "ema50": safe_round(ema50),
        "ema200": safe_round(ema200),
        "sma50": safe_round(sma50),
        "sma200": safe_round(sma200),
        "ema10_slope_pct": safe_round(ema10_slope_pct),
        "ema20_slope_pct": safe_round(ema20_slope_pct),
        "sma50_slope_pct": safe_round(sma50_slope_pct),
        "dist_ema10_pct": safe_round(dist_ema10_pct),
        "dist_ema20_pct": safe_round(dist_ema20_pct),
        "dist_ema50_pct": safe_round(dist_ema50_pct),
        "dist_ema200_pct": safe_round(dist_ema200_pct),
        "dist_sma50_pct": safe_round(dist_sma50_pct),
        "dist_sma200_pct": safe_round(dist_sma200_pct),
        "above_ema10": bool(above_ema10),
        "above_ema20": bool(above_ema20),
        "above_ema50": bool(above_ema50),
        "above_ema200": bool(above_ema200),
        "above_sma50": bool(above_sma50),
        "above_sma200": bool(above_sma200),
        "ema10_gt_ema20": bool(ema10_gt_ema20),
        "ema20_rising": bool(ema20_rising),
        "light": light,
        "status_label": status_label,
        "short_status": short_status,
        "health_score": score,
    }


def fetch_live_market_and_options_data():
    """Fetches 1y daily + live intraday quotes for indices, sector ETFs, and macro/options indicators."""
    info_tickers = [m["symbol"] for m in INDEX_CONFIG] + MACRO_OPTION_TICKERS
    sector_etf_syms = [s["symbol"] for s in SECTOR_ETF_CONFIG]
    all_tickers = list(dict.fromkeys(info_tickers + sector_etf_syms))
    data = yf.download(all_tickers, period="1y", group_by="ticker", threads=True, progress=False)

    # Fetch live quotes/info only for indices + macro tickers (keeps job fast)
    ticker_objects = yf.Tickers(" ".join(info_tickers))
    live_infos = {}
    for sym in info_tickers:
        try:
            t = ticker_objects.tickers.get(sym)
            live_infos[sym] = t.info if t else {}
        except Exception:
            live_infos[sym] = {}

    # Compute Sector ETFs MA Stack (EMA10/20/50/200 + SMA50/200 + 1D/5D/20D)
    sector_etfs = []
    for meta in SECTOR_ETF_CONFIG:
        sym = meta["symbol"]
        try:
            df_s = data[sym] if sym in data else pd.DataFrame()
            closes = df_s["Close"].dropna() if not df_s.empty else pd.Series(dtype=float)
            if len(closes) < 25:
                continue
            price = float(closes.iloc[-1])
            prev_1d = float(closes.iloc[-2]) if len(closes) >= 2 else price
            prev_5d = float(closes.iloc[-6]) if len(closes) >= 6 else prev_1d
            prev_20d = float(closes.iloc[-21]) if len(closes) >= 21 else prev_5d

            c1d = ((price - prev_1d) / prev_1d) * 100.0 if prev_1d else 0.0
            c5d = ((price - prev_5d) / prev_5d) * 100.0 if prev_5d else 0.0
            c20d = ((price - prev_20d) / prev_20d) * 100.0 if prev_20d else 0.0

            e10 = float(closes.ewm(span=10, adjust=False).mean().iloc[-1])
            e20 = float(closes.ewm(span=20, adjust=False).mean().iloc[-1])
            e50 = float(closes.ewm(span=50, adjust=False).mean().iloc[-1])
            e200 = float(closes.ewm(span=200, adjust=False).mean().iloc[-1])
            s50 = float(closes.rolling(50).mean().iloc[-1]) if len(closes) >= 50 else e50
            s200 = float(closes.rolling(200).mean().iloc[-1]) if len(closes) >= 200 else e200

            ab_e10 = price > e10
            ab_e20 = price > e20
            ab_e50 = price > e50
            ab_e200 = price > e200
            ab_s50 = price > s50
            ab_s200 = price > s200

            if ab_e10 and ab_e20 and ab_e50:
                etf_light = "green"
                trend_state = "LEADING"
            elif ab_e10 and not ab_e50:
                etf_light = "cyan"
                trend_state = "RECOVERING"
            elif ab_e50 or ab_e20:
                etf_light = "yellow"
                trend_state = "PULLBACK"
            else:
                etf_light = "red"
                trend_state = "WEAK"

            sector_etfs.append({
                **meta,
                "price": safe_round(price),
                "change_1d_pct": safe_round(c1d),
                "change_5d_pct": safe_round(c5d),
                "change_20d_pct": safe_round(c20d),
                "ema10": safe_round(e10),
                "ema20": safe_round(e20),
                "ema50": safe_round(e50),
                "ema200": safe_round(e200),
                "sma50": safe_round(s50),
                "sma200": safe_round(s200),
                "above_ema10": bool(ab_e10),
                "above_ema20": bool(ab_e20),
                "above_ema50": bool(ab_e50),
                "above_ema200": bool(ab_e200),
                "above_sma50": bool(ab_s50),
                "above_sma200": bool(ab_s200),
                "dist_ema10_pct": safe_round(((price - e10) / e10) * 100.0),
                "dist_ema20_pct": safe_round(((price - e20) / e20) * 100.0),
                "dist_ema50_pct": safe_round(((price - e50) / e50) * 100.0),
                "dist_ema200_pct": safe_round(((price - e200) / e200) * 100.0),
                "light": etf_light,
                "trend_state": trend_state,
            })
        except Exception as e:
            logger.warning(f"Sector ETF {sym} failed: {e}")

    sector_etfs.sort(key=lambda x: (x.get("change_5d_pct") or -999), reverse=True)

    indices = {}
    for meta in INDEX_CONFIG:
        sym = meta["symbol"]
        df = data[sym] if sym in data else pd.DataFrame()
        indices[sym] = analyze_index_series(df, meta, live_infos.get(sym))

    # Calculate Equal-Weight (RSP) vs Cap-Weight (SPY & QQQ) Rotation
    rsp = indices.get("RSP", {})
    spy = indices.get("SPY", {})
    qqq = indices.get("QQQ", {})

    rsp_spy_1d = safe_round((rsp.get("change_1d_pct") or 0) - (spy.get("change_1d_pct") or 0))
    rsp_spy_5d = safe_round((rsp.get("change_5d_pct") or 0) - (spy.get("change_5d_pct") or 0))
    rsp_qqq_5d = safe_round((rsp.get("change_5d_pct") or 0) - (qqq.get("change_5d_pct") or 0))

    if rsp.get("above_sma50") and not qqq.get("above_sma50"):
        rotation_light = "yellow"
        rotation_title = "Defensive / Value Rotation (RSP Outperforming Tech)"
        rotation_desc = "Equal-weight S&P 500 (RSP) is holding above SMA50 while Nasdaq (QQQ) is below SMA50. Mega-cap tech is under distribution while broader non-tech stocks are showing resilience."
    elif rsp.get("above_ema20") and qqq.get("above_ema20") and spy.get("above_ema20"):
        rotation_light = "green"
        rotation_title = "Broad Bull Participation (RSP + SPY + QQQ Aligned)"
        rotation_desc = "Both equal-weight (RSP) and cap-weight indices (SPY/QQQ) are surfing above EMA20. High-probability environment for breakout continuation."
    elif not rsp.get("above_ema20") and qqq.get("above_ema20"):
        rotation_light = "yellow"
        rotation_title = "Narrow Mega-Cap Market (QQQ Up, RSP Lagging)"
        rotation_desc = "Index gains are concentrated in mega-cap leaders while average stocks (RSP) lag below EMA20. Keep breakout selection ultra-tight."
    else:
        rotation_light = "red"
        rotation_title = "Broad Market Selling Pressure (Both RSP & QQQ Weak)"
        rotation_desc = "Selling pressure is hitting both mega-caps and equal-weight stocks. Protect capital and wait for EMA10/20 reclaim."

    rotation = {
        "rsp_vs_spy_1d_pct": rsp_spy_1d,
        "rsp_vs_spy_5d_pct": rsp_spy_5d,
        "rsp_vs_qqq_5d_pct": rsp_qqq_5d,
        "light": rotation_light,
        "title": rotation_title,
        "description": rotation_desc,
    }

    # Macro & Options Volatility Analysis
    def extract_series_stats(ticker_sym):
        if ticker_sym not in data:
            return None
        s = data[ticker_sym]["Close"].dropna()
        if len(s) < 5:
            return None
        hist_last = float(s.iloc[-1])
        hist_prev = float(s.iloc[-2]) if len(s) >= 2 else hist_last

        inf = live_infos.get(ticker_sym) or {}
        m_state = inf.get("marketState") or "REGULAR"
        pre_p = inf.get("preMarketPrice")
        post_p = inf.get("postMarketPrice")
        reg_p = inf.get("regularMarketPrice")

        last = hist_last
        chg1d = ((hist_last - hist_prev) / hist_prev) * 100.0 if hist_prev else 0.0

        if m_state == "PRE" and pre_p is not None and pre_p > 0:
            last = float(pre_p)
            chg1d = ((last - hist_last) / hist_last) * 100.0 if hist_last else 0.0
        elif m_state == "POST" and post_p is not None and post_p > 0:
            last = float(post_p)
            chg1d = ((last - hist_last) / hist_last) * 100.0 if hist_last else 0.0
        elif reg_p is not None and reg_p > 0:
            last = float(reg_p)
            reg_prev = inf.get("regularMarketPreviousClose")
            base_prev = float(reg_prev) if reg_prev else hist_prev
            chg1d = ((last - base_prev) / base_prev) * 100.0 if base_prev else 0.0

        ema20 = float(s.ewm(span=20, adjust=False).mean().iloc[-1])
        sma50 = float(s.rolling(50).mean().iloc[-1]) if len(s) >= 50 else ema20
        return {
            "price": safe_round(last),
            "change_1d_pct": safe_round(chg1d),
            "ema20": safe_round(ema20),
            "sma50": safe_round(sma50),
            "above_ema20": bool(last > ema20),
            "above_sma50": bool(last > sma50),
        }

    vix_stats = extract_series_stats("^VIX") or {"price": 20.0, "change_1d_pct": 0.0, "ema20": 18.0, "above_ema20": True}
    vix9d_stats = extract_series_stats("^VIX9D") or {"price": vix_stats["price"], "change_1d_pct": 0.0}
    vix3m_stats = extract_series_stats("^VIX3M") or {"price": vix_stats["price"] * 1.05, "change_1d_pct": 0.0}
    hyg_stats = extract_series_stats("HYG") or {"price": 78.0, "change_1d_pct": 0.0, "ema20": 78.0, "above_ema20": True}
    tlt_stats = extract_series_stats("TLT") or {"price": 90.0, "change_1d_pct": 0.0, "ema20": 90.0, "above_ema20": False}
    tnx_stats = extract_series_stats("^TNX") or {"price": 4.2, "change_1d_pct": 0.0, "ema20": 4.2, "above_ema20": False}
    dxy_stats = extract_series_stats("DX-Y.NYB") or {"price": 103.0, "change_1d_pct": 0.0, "ema20": 103.0, "above_ema20": False}

    vix_val = vix_stats["price"] or 20.0
    vix9d_val = vix9d_stats["price"] or vix_val
    vix3m_val = vix3m_stats["price"] or (vix_val * 1.05)

    term_ratio = safe_round(vix_val / vix3m_val, 3) if vix3m_val else 1.0
    short_term_ratio = safe_round(vix9d_val / vix_val, 3) if vix_val else 1.0

    # VIX Term Structure: Contango (VIX < VIX3M) vs Backwardation (VIX >= VIX3M)
    if term_ratio >= 1.02 or short_term_ratio >= 1.08:
        term_light = "red"
        term_state = "BACKWARDATION (Acute Fear / Hedge Panic)"
        term_desc = "Short-term volatility (VIX / VIX9D) has spiked above 3-month VIX3M. Institutional desks are paying a premium for immediate crash protection."
    elif term_ratio >= 0.95:
        term_light = "yellow"
        term_state = "FLAT / CAUTION CURVE"
        term_desc = "VIX is approaching VIX3M (ratio near 1.0). Hedging demand is rising; expect wider intraday swings."
    else:
        term_light = "green"
        term_state = "CONTANGO (Normal Calm Structure)"
        term_desc = "VIX is comfortably below 3-month VIX3M. No acute institutional panic in the options market."

    # VIX Level & Options Strategy Selector
    if vix_val < 16.5:
        vix_light = "green"
        vix_regime = "LOW VOLATILITY (Cheap Options Premium)"
        options_playbook = "FAVOR BUYING PREMIUM: Long Calls/Puts, Calendar Spreads, or Vertical Debit Spreads. Implied volatility is cheap; avoid selling naked premium for thin credit."
        options_mode_badge = "DEBIT / LONG PREMIUM"
    elif vix_val <= 22.0:
        vix_light = "yellow"
        vix_regime = "MODERATE VOLATILITY (Balanced Pricing)"
        options_playbook = "FAVOR WHEEL & DIRECTIONAL SPREADS: Cash-Secured Puts on Tier-1 Wheel stocks at EMA20/SMA50 support, Covered Calls, or Defined-Risk Credit Spreads."
        options_mode_badge = "WHEEL & CREDIT SPREADS"
    else:
        vix_light = "red"
        vix_regime = "HIGH VOLATILITY / FEAR (Rich Options Premium)"
        options_playbook = "FAVOR SELLING PREMIUM (PREMIUM HARVESTING): IV is rich! Avoid buying expensive naked calls/puts (IV crush risk). Sell OTM Cash-Secured Puts on high-quality Wheel stocks or Credit Spreads once VIX peaks."
        options_mode_badge = "SELL PREMIUM / HARVEST IV"

    # Credit Appetite (HYG)
    if hyg_stats["above_ema20"] and hyg_stats["above_sma50"]:
        credit_light = "green"
        credit_status = "Risk-On Credit (HYG > EMA20 & SMA50)"
        credit_desc = "High-yield corporate bonds are trending above EMA20. Smart-money credit markets confirm equity risk appetite."
    elif hyg_stats["above_sma50"]:
        credit_light = "yellow"
        credit_status = "Neutral Credit (HYG Pullback)"
        credit_desc = "High-yield bonds slipped below EMA20 but hold SMA50. Watch for credit divergence."
    else:
        credit_light = "red"
        credit_status = "Risk-Off Credit Stress (HYG < EMA20 & SMA50)"
        credit_desc = "Smart-money bond markets are pricing in risk aversion. Equity rallies face higher failure rates until HYG reclaims EMA20."

    options_macro = {
        "vix": {
            **vix_stats,
            "light": vix_light,
            "regime": vix_regime,
            "options_mode_badge": options_mode_badge,
            "options_playbook": options_playbook,
        },
        "term_structure": {
            "vix9d": safe_round(vix9d_val),
            "vix": safe_round(vix_val),
            "vix3m": safe_round(vix3m_val),
            "vix_to_vix3m_ratio": term_ratio,
            "vix9d_to_vix_ratio": short_term_ratio,
            "light": term_light,
            "state": term_state,
            "description": term_desc,
        },
        "credit_hyg": {
            **hyg_stats,
            "light": credit_light,
            "status": credit_status,
            "description": credit_desc,
        },
        "rates_and_fx": {
            "tnx_10y": tnx_stats,
            "tlt_bonds": tlt_stats,
            "dxy_dollar": dxy_stats,
        },
    }

    return indices, rotation, options_macro, data, sector_etfs


def compute_database_breadth_and_setups():
    """Computes 1,618-stock internal breadth, 4-color distribution, 14d trajectory, sector breadth, and active setups."""
    conn = psycopg2.connect(DB_URL)
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            # 1. 14-day daily breadth history + latest snapshot
            cur.execute("""
                SELECT
                    date::text AS date,
                    COUNT(*) AS total_stocks,
                    COUNT(*) FILTER (WHERE close > ema_10) AS above_ema10_count,
                    COUNT(*) FILTER (WHERE close > ema_20) AS above_ema20_count,
                    COUNT(*) FILTER (WHERE ema_10 > ema_20) AS ema10_gt_ema20_count,
                    COUNT(*) FILTER (WHERE close > sma_50) AS above_sma50_count,
                    COUNT(*) FILTER (WHERE close > sma_200) AS above_sma200_count,
                    -- 4-Zone Stock Classification:
                    -- Green (Full Bull Surf): Close > EMA10 AND EMA10 > EMA20 AND Close > SMA50
                    COUNT(*) FILTER (
                        WHERE close > ema_10 AND ema_10 > ema_20 AND close > sma_50
                    ) AS green_bull_surf_count,
                    -- Cyan (Early Surf / Turnaround Zone): Close > EMA20 AND EMA10 > EMA20 AND Close <= SMA50
                    COUNT(*) FILTER (
                        WHERE close > ema_20 AND ema_10 > ema_20 AND close <= sma_50
                    ) AS cyan_early_surf_count,
                    -- Yellow (Pullback / Consolidation): Above either EMA20 or SMA50, but not in Green or Cyan surf
                    COUNT(*) FILTER (
                        WHERE (close > sma_50 OR close > ema_20)
                          AND NOT (close > ema_10 AND ema_10 > ema_20 AND close > sma_50)
                          AND NOT (close > ema_20 AND ema_10 > ema_20 AND close <= sma_50)
                    ) AS yellow_pullback_count,
                    -- Red (Bear / Broken): Close <= EMA20 AND Close <= SMA50
                    COUNT(*) FILTER (
                        WHERE close <= ema_20 AND close <= sma_50
                    ) AS red_bear_count
                FROM candles
                WHERE date >= CURRENT_DATE - INTERVAL '30 days'
                  AND ema_20 IS NOT NULL
                  AND sma_50 IS NOT NULL
                GROUP BY date
                HAVING COUNT(*) >= 500
                ORDER BY date DESC
                LIMIT 14
            """)
            daily_rows = cur.fetchall()

            if not daily_rows:
                raise RuntimeError("No candle breadth rows found in database")

            latest = daily_rows[0]
            prev_1d = daily_rows[1] if len(daily_rows) >= 2 else latest
            prev_5d = daily_rows[min(5, len(daily_rows) - 1)]

            def row_to_metrics(r):
                tot = max(1, int(r["total_stocks"]))
                return {
                    "date": r["date"],
                    "total_stocks": tot,
                    "above_ema10_count": int(r["above_ema10_count"]),
                    "above_ema20_count": int(r["above_ema20_count"]),
                    "ema10_gt_ema20_count": int(r["ema10_gt_ema20_count"]),
                    "above_sma50_count": int(r["above_sma50_count"]),
                    "above_sma200_count": int(r["above_sma200_count"]),
                    "pct_above_ema10": round(100.0 * int(r["above_ema10_count"]) / tot, 1),
                    "pct_above_ema20": round(100.0 * int(r["above_ema20_count"]) / tot, 1),
                    "pct_ema10_gt_ema20": round(100.0 * int(r["ema10_gt_ema20_count"]) / tot, 1),
                    "pct_above_sma50": round(100.0 * int(r["above_sma50_count"]) / tot, 1),
                    "pct_above_sma200": round(100.0 * int(r["above_sma200_count"]) / tot, 1),
                    "green_bull_surf_count": int(r["green_bull_surf_count"]),
                    "cyan_early_surf_count": int(r["cyan_early_surf_count"]),
                    "yellow_pullback_count": int(r["yellow_pullback_count"]),
                    "red_bear_count": int(r["red_bear_count"]),
                    "green_bull_surf_pct": round(100.0 * int(r["green_bull_surf_count"]) / tot, 1),
                    "cyan_early_surf_pct": round(100.0 * int(r["cyan_early_surf_count"]) / tot, 1),
                    "yellow_pullback_pct": round(100.0 * int(r["yellow_pullback_count"]) / tot, 1),
                    "red_bear_pct": round(100.0 * int(r["red_bear_count"]) / tot, 1),
                }

            history_14d = [row_to_metrics(r) for r in reversed(daily_rows)]
            curr_m = row_to_metrics(latest)
            prev1_m = row_to_metrics(prev_1d)
            prev5_m = row_to_metrics(prev_5d)

            delta_1d_ema10_pct = round(curr_m["pct_above_ema10"] - prev1_m["pct_above_ema10"], 1)
            delta_1d_ema20_pct = round(curr_m["pct_above_ema20"] - prev1_m["pct_above_ema20"], 1)
            delta_5d_ema20_pct = round(curr_m["pct_above_ema20"] - prev5_m["pct_above_ema20"], 1)
            net_ema10_stocks_1d = curr_m["above_ema10_count"] - prev1_m["above_ema10_count"]
            net_ema20_stocks_1d = curr_m["above_ema20_count"] - prev1_m["above_ema20_count"]

            # Breadth Thrust / Tsunami Alert
            if delta_1d_ema10_pct <= -10.0 or delta_1d_ema20_pct <= -8.0:
                thrust_light = "red"
                thrust_state = "TSUNAMI BREADTH DROP"
                thrust_desc = f"{abs(net_ema10_stocks_1d)} stocks lost their EMA10 in a single session ({delta_1d_ema10_pct:+.1f}%). Broad institutional distribution wave — expect high breakout failure rate."
            elif delta_1d_ema10_pct >= 10.0 or delta_1d_ema20_pct >= 8.0:
                thrust_light = "green"
                thrust_state = "BREADTH THRUST SURGE"
                thrust_desc = f"+{net_ema10_stocks_1d} stocks reclaimed EMA10 in a single session ({delta_1d_ema10_pct:+.1f}%). Powerful institutional accumulation wave across the universe."
            elif curr_m["pct_above_ema20"] >= 58.0 and delta_5d_ema20_pct >= 0:
                thrust_light = "green"
                thrust_state = "HEALTHY EXPANDING BREADTH"
                thrust_desc = f"{curr_m['pct_above_ema20']}% of universe is above EMA20 with positive 5-day momentum ({delta_5d_ema20_pct:+.1f}%)."
            elif curr_m["pct_above_ema20"] >= 45.0:
                thrust_light = "yellow"
                thrust_state = "MIXED / SELECTIVE BREADTH"
                thrust_desc = f"{curr_m['pct_above_ema20']}% of stocks hold EMA20 (1D change: {delta_1d_ema20_pct:+.1f}%). Market internals are split; focus only on top RS & Phase 1/2 setups."
            else:
                thrust_light = "red"
                thrust_state = "WEAK / CONTRACTING BREADTH"
                thrust_desc = f"Only {curr_m['pct_above_ema20']}% of stocks are above EMA20. Most stocks are in downtrends; preserve cash."

            # Overall Breadth Traffic Light
            if curr_m["pct_above_ema20"] >= 58.0 and curr_m["pct_above_sma50"] >= 52.0 and delta_1d_ema10_pct > -8.0:
                breadth_light = "green"
            elif curr_m["pct_above_ema20"] >= 45.0 and delta_1d_ema10_pct > -12.0:
                breadth_light = "yellow"
            else:
                breadth_light = "red"

            # 2. Sector Breadth & 5-Day Rotation Velocity Leaderboard
            cur.execute("""
                WITH ranked AS (
                    SELECT
                        symbol, date, close, ema_10, ema_20, sma_50, sma_200,
                        ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY date DESC) AS rn
                    FROM candles
                    WHERE date >= CURRENT_DATE - INTERVAL '45 days'
                      AND ema_20 IS NOT NULL
                ),
                curr AS (SELECT * FROM ranked WHERE rn = 1),
                prev5 AS (SELECT * FROM ranked WHERE rn = 6),
                prev20 AS (SELECT * FROM ranked WHERE rn = 21)
                SELECT
                    COALESCE(NULLIF(su.sector, ''), 'Other') AS sector,
                    COUNT(*) AS total,
                    ROUND(100.0 * COUNT(*) FILTER (WHERE c.close > c.ema_10) / COUNT(*), 1) AS pct_above_ema10,
                    ROUND(100.0 * COUNT(*) FILTER (WHERE c.close > c.ema_20) / COUNT(*), 1) AS pct_above_ema20,
                    ROUND(100.0 * COUNT(*) FILTER (WHERE c.close > c.sma_50) / COUNT(*), 1) AS pct_above_sma50,
                    ROUND(100.0 * COUNT(*) FILTER (WHERE c.close > c.sma_200) / NULLIF(COUNT(*) FILTER (WHERE c.sma_200 IS NOT NULL), 0), 1) AS pct_above_sma200,
                    ROUND(100.0 * COUNT(*) FILTER (WHERE c.close > c.ema_10 AND c.ema_10 > c.ema_20 AND c.close > c.sma_50) / COUNT(*), 1) AS bull_surf_pct,
                    ROUND(100.0 * COUNT(*) FILTER (WHERE p5.close > p5.ema_10) / NULLIF(COUNT(p5.symbol), 0), 1) AS prev5_pct_ema10,
                    ROUND(100.0 * COUNT(*) FILTER (WHERE p5.close > p5.ema_20) / NULLIF(COUNT(p5.symbol), 0), 1) AS prev5_pct_ema20,
                    ROUND((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CASE WHEN p5.close > 0 THEN ((c.close - p5.close) / p5.close) * 100.0 END))::numeric, 2) AS median_ret_5d,
                    ROUND((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CASE WHEN p20.close > 0 THEN ((c.close - p20.close) / p20.close) * 100.0 END))::numeric, 2) AS median_ret_20d
                FROM curr c
                LEFT JOIN prev5 p5 ON p5.symbol = c.symbol
                LEFT JOIN prev20 p20 ON p20.symbol = c.symbol
                JOIN screener_universe su ON su.symbol = c.symbol
                WHERE su.is_active = 1
                  AND su.sector IS NOT NULL
                  AND su.sector <> ''
                GROUP BY su.sector
                HAVING COUNT(*) >= 12
                ORDER BY pct_above_ema20 DESC, bull_surf_pct DESC
            """)
            sector_rows = []
            for r in cur.fetchall():
                pe10 = float(r["pct_above_ema10"] or 0)
                pe20 = float(r["pct_above_ema20"] or 0)
                ps50 = float(r["pct_above_sma50"] or 0)
                ps200 = float(r["pct_above_sma200"] or 0)
                bsurf = float(r["bull_surf_pct"] or 0)
                d5_e10 = round(pe10 - float(r["prev5_pct_ema10"] or pe10), 1)
                d5_e20 = round(pe20 - float(r["prev5_pct_ema20"] or pe20), 1)
                m5 = safe_round(r["median_ret_5d"])
                m20 = safe_round(r["median_ret_20d"])

                if d5_e20 >= 12.0 or (d5_e10 >= 15.0 and pe10 > pe20):
                    rot_state = "ROTATING_IN"
                elif pe20 >= 58.0 and d5_e20 > -8.0:
                    rot_state = "LEADING"
                elif d5_e20 <= -10.0:
                    rot_state = "COOLING"
                else:
                    rot_state = "LAGGING"

                sector_rows.append({
                    "sector": r["sector"],
                    "total": int(r["total"]),
                    "pct_above_ema10": pe10,
                    "pct_above_ema20": pe20,
                    "pct_above_sma50": ps50,
                    "pct_above_sma200": ps200,
                    "bull_surf_pct": bsurf,
                    "delta_5d_ema10_pct": d5_e10,
                    "delta_5d_ema20_pct": d5_e20,
                    "median_ret_5d": m5,
                    "median_ret_20d": m20,
                    "rotation_state": rot_state,
                    "light": "green" if pe20 >= 60 else ("yellow" if pe20 >= 45 else "red"),
                })

            # 3. Active Strategy Setups & Options Wheel Readiness from latest analysis_scores
            cur.execute("""
                WITH latest_scores AS (
                    SELECT DISTINCT ON (symbol, analysis_type)
                        symbol, analysis_type, score, status, reason, price, COALESCE(as_of_date, created_at::date) AS dt
                    FROM analysis_scores
                    ORDER BY symbol, analysis_type, COALESCE(as_of_date, created_at::date) DESC, created_at DESC
                ),
                max_dates AS (
                    SELECT analysis_type, MAX(dt) AS max_dt
                    FROM latest_scores
                    GROUP BY analysis_type
                )
                SELECT ls.symbol, ls.analysis_type, ls.score, ls.status, ls.reason, ls.price, ls.dt::text
                FROM latest_scores ls
                JOIN max_dates md ON md.analysis_type = ls.analysis_type AND ls.dt = md.max_dt
            """)
            score_rows = cur.fetchall()

            qulla_candidates = 0
            qulla_watch = 0
            qulla_sweetspot = 0

            es_candidates = 0
            es_watch = 0
            es_sweetspot = 0
            es_phase1 = 0
            es_phase2 = 0

            wheel_pass_total = 0

            for r in score_rows:
                atype = r["analysis_type"]
                st = r["status"]
                sc = float(r["score"] or 0)
                reason = r["reason"]
                if isinstance(reason, str):
                    try:
                        reason = json.loads(reason)
                    except Exception:
                        reason = {}
                elif not isinstance(reason, dict):
                    reason = {}

                if atype == "qullamaggie" and st in ("candidate", "watch") and sc > 0:
                    if st == "candidate":
                        qulla_candidates += 1
                    else:
                        qulla_watch += 1
                    if 70 <= sc <= 88:
                        qulla_sweetspot += 1

                elif atype == "early_surf" and st in ("candidate", "watch") and sc > 0:
                    if st == "candidate":
                        es_candidates += 1
                    else:
                        es_watch += 1
                    if 70 <= sc <= 88:
                        es_sweetspot += 1
                    phase = reason.get("surf_phase") or (reason.get("metrics") or {}).get("surf_phase") or ""
                    if "phase_1" in str(phase):
                        es_phase1 += 1
                    elif "phase_2" in str(phase):
                        es_phase2 += 1

                elif atype == "fundamentals":
                    if reason.get("wheel_fit") == "pass":
                        wheel_pass_total += 1

            # 4. Universe Implied Volatility (IV) & Wheel + Trend Overlap
            cur.execute("""
                WITH latest_tech AS (
                    SELECT DISTINCT ON (symbol)
                        symbol,
                        CASE WHEN iv <= 5 THEN iv * 100.0 ELSE iv END AS iv_pct,
                        rsi,
                        rvol
                    FROM technicals
                    WHERE iv IS NOT NULL AND iv > 0
                    ORDER BY symbol, date DESC
                )
                SELECT
                    COUNT(*) AS iv_count,
                    ROUND(AVG(iv_pct)::numeric, 1) AS avg_iv,
                    ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY iv_pct)::numeric, 1) AS median_iv,
                    COUNT(*) FILTER (WHERE iv_pct >= 35 AND iv_pct <= 75) AS prime_option_iv_count
                FROM latest_tech
            """)
            iv_row = cur.fetchone() or {}

            breadth_data = {
                **curr_m,
                "delta_1d_ema10_pct": delta_1d_ema10_pct,
                "delta_1d_ema20_pct": delta_1d_ema20_pct,
                "delta_5d_ema20_pct": delta_5d_ema20_pct,
                "net_ema10_stocks_1d": net_ema10_stocks_1d,
                "net_ema20_stocks_1d": net_ema20_stocks_1d,
                "light": breadth_light,
                "thrust_light": thrust_light,
                "thrust_state": thrust_state,
                "thrust_description": thrust_desc,
                "history_14d": history_14d,
                "sector_breadth": sector_rows,
            }

            setups_summary = {
                "qullamaggie": {
                    "active_total": qulla_candidates + qulla_watch,
                    "candidates": qulla_candidates,
                    "watch": qulla_watch,
                    "sweet_spot_70_88": qulla_sweetspot,
                },
                "early_surf": {
                    "active_total": es_candidates + es_watch,
                    "candidates": es_candidates,
                    "watch": es_watch,
                    "sweet_spot_70_88": es_sweetspot,
                    "phase_1_pre_cross": es_phase1,
                    "phase_2_bridge_cross": es_phase2,
                },
                "options_wheel": {
                    "wheel_fit_pass_count": wheel_pass_total,
                    "universe_median_iv_pct": float(iv_row.get("median_iv") or 0.0),
                    "universe_avg_iv_pct": float(iv_row.get("avg_iv") or 0.0),
                    "prime_iv_35_75_count": int(iv_row.get("prime_option_iv_count") or 0),
                },
            }

            return breadth_data, setups_summary
    finally:
        conn.close()


def compute_overall_regime(indices: dict, rotation: dict, breadth: dict, options_macro: dict) -> dict:
    """Combines Index Trend, Internal Breadth, and Options/Credit into a Master Traffic Light & Action Plan."""
    qqq = indices.get("QQQ", {})
    spy = indices.get("SPY", {})
    rsp = indices.get("RSP", {})
    iwm = indices.get("IWM", {})

    # 1. Index Pillar Score (0-40)
    idx_raw = (
        (qqq.get("health_score", 50) * 0.35)
        + (spy.get("health_score", 50) * 0.25)
        + (rsp.get("health_score", 50) * 0.25)
        + (iwm.get("health_score", 50) * 0.15)
    )
    index_pillar = round((idx_raw / 100.0) * 40.0, 1)

    # 2. Breadth Pillar Score (0-35)
    pct_e20 = breadth.get("pct_above_ema20", 50.0)
    pct_s50 = breadth.get("pct_above_sma50", 50.0)
    d1_e10 = breadth.get("delta_1d_ema10_pct", 0.0)

    b_score = (pct_e20 * 0.5 + pct_s50 * 0.5)
    if d1_e10 <= -10.0:
        b_score -= 20.0
    elif d1_e10 >= 10.0:
        b_score += 12.0
    b_score = max(0.0, min(100.0, b_score))
    breadth_pillar = round((b_score / 100.0) * 35.0, 1)

    # 3. Volatility & Credit Pillar Score (0-25)
    vix_light = options_macro["vix"]["light"]
    term_light = options_macro["term_structure"]["light"]
    cred_light = options_macro["credit_hyg"]["light"]

    l_map = {"green": 100.0, "yellow": 55.0, "red": 15.0}
    vc_raw = (
        l_map.get(vix_light, 50.0) * 0.35
        + l_map.get(term_light, 50.0) * 0.35
        + l_map.get(cred_light, 50.0) * 0.30
    )
    vol_credit_pillar = round((vc_raw / 100.0) * 25.0, 1)

    total_score = round(index_pillar + breadth_pillar + vol_credit_pillar, 1)

    # Master Traffic Light Decision
    tsunami = breadth.get("delta_1d_ema10_pct", 0) <= -10.0
    qqq_spy_both_red = qqq.get("light") == "red" and spy.get("light") == "red"

    if total_score >= 65.0 and not tsunami and not qqq_spy_both_red:
        overall_light = "green"
        regime_code = "FULL_BULL_SURF"
        regime_title = "BULL SURF ENVIRONMENT — GREEN LIGHT"
        headline = "Indices and internal market breadth are aligned upward. High-probability environment for swing breakouts and Early Surf entries."
        max_positions = "4 – 5 Positions (Full Deployment)"
        risk_per_trade = "1.0% Equity per Trade (1R)"
        swing_playbook = "Focus on Day-1 Candidate upgrades (Score 70–88) in Phase 1/2 Early Surf and tight Qullamaggie flags. Trail winners with EMA20 (-0.5%)."
    elif total_score >= 42.0 and not (qqq_spy_both_red and breadth.get("pct_above_ema20", 50) < 48):
        overall_light = "yellow"
        regime_code = "SELECTIVE_ROTATION_CHOP"
        regime_title = "SELECTIVE / ROTATION MODE — YELLOW LIGHT"
        if rsp.get("above_sma50") and not qqq.get("above_sma50"):
            headline = "Cap-weighted tech (QQQ/SPY) is under pressure below EMA20/SMA50, while Equal-Weight S&P 500 (RSP) and 52% of internal stocks hold support."
        else:
            headline = "Mixed market internals or sharp single-day breadth pullback. Breakouts face higher intraday whipsaw risk."
        max_positions = "1 – 2 Positions Max (Half Exposure)"
        risk_per_trade = "0.5% Equity per Trade (0.5R)"
        swing_playbook = "Avoid extended breakouts (90+ score) and lagging tech if QQQ < EMA20. Only take A+ Early Surf Phase 1/2 turnarounds in leading sectors with tight EMA20 stops."
    else:
        overall_light = "red"
        regime_code = "DEFENSIVE_CORRECTION"
        regime_title = "DEFENSIVE / CORRECTION MODE — RED LIGHT"
        headline = "Major indices (QQQ/SPY) are below falling EMA10 & EMA20 or internal breadth suffered a heavy distribution wave. Breakout failure rate is high."
        max_positions = "0 – 1 Position (Cash is King)"
        risk_per_trade = "0.25% Pilot Only or 100% Cash"
        swing_playbook = "Protect capital! Do not force swing breakouts while QQQ & SPY trade below falling EMA10/EMA20. Wait for EMA10/20 reclaim or harvest elevated options premium on Wheel stocks."

    return {
        "overall_light": overall_light,
        "regime_code": regime_code,
        "regime_title": regime_title,
        "composite_score": total_score,
        "pillars": {
            "index_trend_score": index_pillar,
            "index_trend_max": 40,
            "breadth_score": breadth_pillar,
            "breadth_max": 35,
            "vol_credit_score": vol_credit_pillar,
            "vol_credit_max": 25,
        },
        "headline": headline,
        "action_plan": {
            "max_positions": max_positions,
            "risk_per_trade": risk_per_trade,
            "swing_playbook": swing_playbook,
            "options_playbook": options_macro["vix"]["options_playbook"],
            "options_mode_badge": options_macro["vix"]["options_mode_badge"],
        },
    }


def compute_options_pricing_and_skew(data, indices: dict, options_macro: dict) -> dict:
    """Computes 1Y VIX IV Rank/Percentile, CBOE SKEW, and live QQQ 30-45 DTE Put/Call Skew."""
    # 1. VIX 1-Year IV Rank (IVR) & IV Percentile (IVP)
    vix_ivr = None
    vix_ivp = None
    vix_low_1y = None
    vix_high_1y = None
    vix_val = options_macro.get("vix", {}).get("value")
    try:
        vix_closes = data["^VIX"]["Close"].dropna()
        if len(vix_closes) >= 20:
            vix_low_1y = float(vix_closes.min())
            vix_high_1y = float(vix_closes.max())
            cur_v = float(vix_val) if vix_val is not None else float(vix_closes.iloc[-1])
            if vix_high_1y > vix_low_1y:
                vix_ivr = round(((cur_v - vix_low_1y) / (vix_high_1y - vix_low_1y)) * 100.0, 1)
                vix_ivr = max(0.0, min(100.0, vix_ivr))
            vix_ivp = round(float((vix_closes < cur_v).mean() * 100.0), 1)
    except Exception as e:
        logger.warning(f"VIX IVR computation failed: {e}")

    # 2. CBOE SKEW Index
    cboe_skew = None
    cboe_skew_5d_chg = None
    try:
        skew_closes = data["^SKEW"]["Close"].dropna()
        if len(skew_closes) >= 1:
            cboe_skew = round(float(skew_closes.iloc[-1]), 2)
            if len(skew_closes) >= 6:
                cboe_skew_5d_chg = round(float(skew_closes.iloc[-1] - skew_closes.iloc[-6]), 2)
    except Exception as e:
        logger.warning(f"CBOE SKEW fetch failed: {e}")

    # 3. Live QQQ 30-45 DTE Options Chain (5% OTM Put IV vs 5% OTM Call IV + P/C Volume & OI)
    qqq_spot = indices.get("QQQ", {}).get("price")
    selected_exp = None
    dte = None
    atm_iv = None
    otm_put_iv = None
    otm_call_iv = None
    put_call_skew_ratio = None
    pc_vol_ratio = None
    pc_oi_ratio = None

    try:
        qqq_ticker = yf.Ticker("QQQ")
        exps = qqq_ticker.options or ()
        today_dt = datetime.now(timezone.utc).date()
        best_exp = None
        best_diff = 9999
        best_dte = None
        for exp_str in exps:
            try:
                exp_dt = datetime.strptime(exp_str, "%Y-%m-%d").date()
                cur_dte = (exp_dt - today_dt).days
                if 20 <= cur_dte <= 65:
                    diff = abs(cur_dte - 35)
                    if diff < best_diff:
                        best_diff = diff
                        best_exp = exp_str
                        best_dte = cur_dte
            except Exception:
                continue

        if best_exp and qqq_spot and qqq_spot > 0:
            selected_exp = best_exp
            dte = best_dte
            chain = qqq_ticker.option_chain(best_exp)
            puts = chain.puts.copy()
            calls = chain.calls.copy()

            # Filter reasonable IVs (> 1% and < 200%)
            valid_puts = puts[(puts["impliedVolatility"] > 0.01) & (puts["impliedVolatility"] < 2.0)].copy()
            valid_calls = calls[(calls["impliedVolatility"] > 0.01) & (calls["impliedVolatility"] < 2.0)].copy()

            if not valid_puts.empty and not valid_calls.empty:
                # ATM IV (closest strike to spot)
                atm_c_idx = (valid_calls["strike"] - qqq_spot).abs().idxmin()
                atm_p_idx = (valid_puts["strike"] - qqq_spot).abs().idxmin()
                atm_iv = round(
                    ((float(valid_calls.loc[atm_c_idx, "impliedVolatility"]) + float(valid_puts.loc[atm_p_idx, "impliedVolatility"])) / 2.0) * 100.0,
                    1,
                )

                # ~5% OTM Put (strike ~ 0.95 * spot) vs ~5% OTM Call (strike ~ 1.05 * spot)
                put_target = qqq_spot * 0.95
                call_target = qqq_spot * 1.05
                otm_p_idx = (valid_puts["strike"] - put_target).abs().idxmin()
                otm_c_idx = (valid_calls["strike"] - call_target).abs().idxmin()

                p_iv = float(valid_puts.loc[otm_p_idx, "impliedVolatility"])
                c_iv = float(valid_calls.loc[otm_c_idx, "impliedVolatility"])
                otm_put_iv = round(p_iv * 100.0, 1)
                otm_call_iv = round(c_iv * 100.0, 1)
                if c_iv > 0:
                    put_call_skew_ratio = round(p_iv / c_iv, 2)

            # Put/Call Volume & Open Interest ratios
            tot_put_vol = float(puts["volume"].fillna(0).sum())
            tot_call_vol = float(calls["volume"].fillna(0).sum())
            if tot_call_vol > 0:
                pc_vol_ratio = round(tot_put_vol / tot_call_vol, 2)

            tot_put_oi = float(puts["openInterest"].fillna(0).sum())
            tot_call_oi = float(calls["openInterest"].fillna(0).sum())
            if tot_call_oi > 0:
                pc_oi_ratio = round(tot_put_oi / tot_call_oi, 2)
    except Exception as e:
        logger.warning(f"QQQ options chain skew computation failed: {e}")

    # 4. Determine Put / Call Cheapness Status & Actionable Verdict
    ivr = vix_ivr if vix_ivr is not None else 40.0
    skew = put_call_skew_ratio if put_call_skew_ratio is not None else 1.15

    # Put pricing status
    if ivr <= 28.0 and skew <= 1.15:
        put_status = "CHEAP"
    elif ivr >= 55.0 or skew >= 1.28:
        put_status = "EXPENSIVE"
    else:
        put_status = "FAIR"

    # Call pricing status
    if ivr <= 32.0 and skew >= 1.12:
        call_status = "CHEAP"
    elif ivr >= 60.0 and skew <= 1.08:
        call_status = "EXPENSIVE"
    else:
        call_status = "FAIR"

    if put_status == "CHEAP":
        verdict_color = "green"
        verdict_badge = "PUTS CHEAP — LOW-COST HEDGE WINDOW"
        verdict_text = f"VIX IV Rank ({ivr}%) and QQQ Put/Call Skew ({skew}x) are low. Outright hedge puts or long calls are attractively priced."
    elif put_status == "EXPENSIVE" and call_status == "CHEAP":
        verdict_color = "blue"
        verdict_badge = "PUTS RICH / CALLS RELATIVELY CHEAP"
        verdict_text = f"Skew is elevated ({skew}x) — institutional demand inflated Put IV while Call IV stayed reasonable. Prefer Bear Put Spreads for hedges; long Calls/Call Spreads are well-priced."
    elif put_status == "EXPENSIVE":
        verdict_color = "orange"
        verdict_badge = "PUTS EXPENSIVE — USE BEAR PUT SPREADS"
        verdict_text = f"Options IV is rich (IVR {ivr}% | Skew {skew}x). Avoid buying naked OTM puts (IV crush risk); use defined-risk Bear Put Spreads or sell premium."
    else:
        verdict_color = "yellow"
        verdict_badge = "BALANCED OPTIONS PRICING"
        verdict_text = f"VIX IV Rank ({ivr}%) and Skew ({skew}x) are in normal range. Directional Debit Spreads or 45-60 DTE hedge spreads are well-balanced."

    return {
        "vix_ivr_1y": vix_ivr,
        "vix_ivp_1y": vix_ivp,
        "vix_low_1y": safe_round(vix_low_1y),
        "vix_high_1y": safe_round(vix_high_1y),
        "cboe_skew": cboe_skew,
        "cboe_skew_5d_chg": cboe_skew_5d_chg,
        "qqq_exp": selected_exp,
        "qqq_dte": dte,
        "qqq_atm_iv_pct": atm_iv,
        "qqq_otm_put_iv_pct": otm_put_iv,
        "qqq_otm_call_iv_pct": otm_call_iv,
        "put_call_skew_ratio": put_call_skew_ratio,
        "pc_vol_ratio": pc_vol_ratio,
        "pc_oi_ratio": pc_oi_ratio,
        "put_status": put_status,
        "call_status": call_status,
        "verdict_color": verdict_color,
        "verdict_badge": verdict_badge,
        "verdict_text": verdict_text,
    }


def compute_top_detector(data, indices: dict, breadth: dict, options_macro: dict, options_pricing: dict) -> dict:
    """Computes 0-100 Early Warning Market Top / Distribution Risk Score from 5 leading sensors."""
    sensors = []
    total_risk = 0

    # ── Sensor 1: O'Neil Distribution Days (25d) on SPY & QQQ (Max 25 pts) ──
    def count_distribution_days(sym: str) -> int:
        try:
            df = data[sym].dropna(subset=["Close", "Volume"])
            if len(df) < 27:
                return 0
            tail = df.tail(26)
            closes = tail["Close"].values
            vols = tail["Volume"].values
            cnt = 0
            for i in range(1, len(closes)):
                if closes[i - 1] > 0:
                    pct = (closes[i] - closes[i - 1]) / closes[i - 1]
                    if pct <= -0.002 and vols[i] > vols[i - 1]:
                        cnt += 1
            return cnt
        except Exception:
            return 0

    spy_dist = count_distribution_days("SPY")
    qqq_dist = count_distribution_days("QQQ")
    max_dist = max(spy_dist, qqq_dist)

    if max_dist >= 6:
        s1_pts, s1_light = 25, "red"
    elif max_dist == 5:
        s1_pts, s1_light = 20, "red"
    elif max_dist == 4:
        s1_pts, s1_light = 14, "yellow"
    elif max_dist == 3:
        s1_pts, s1_light = 8, "yellow"
    else:
        s1_pts, s1_light = 2, "green"
    total_risk += s1_pts
    sensors.append({
        "id": "distribution_days",
        "label": "O'Neil Distribution Days (25d)",
        "value": f"SPY {spy_dist} / QQQ {qqq_dist}",
        "points": s1_pts,
        "max_points": 25,
        "light": s1_light,
        "detail": "High-volume down days (>= -0.2%) in last 25 sessions. 5+ signals institutional distribution.",
    })

    # ── Sensor 2: Institutional Defensive Rotation (XLY/XLP + HYG) (Max 20 pts) ──
    xly_xlp_below_ema20 = False
    xly_xlp_below_sma50 = False
    xly_xlp_5d_pct = 0.0
    try:
        xly_c = data["XLY"]["Close"].dropna()
        xlp_c = data["XLP"]["Close"].dropna()
        common_idx = xly_c.index.intersection(xlp_c.index)
        if len(common_idx) >= 50:
            ratio = xly_c.loc[common_idx] / xlp_c.loc[common_idx]
            r_ema20 = ratio.ewm(span=20, adjust=False).mean()
            r_sma50 = ratio.rolling(50).mean()
            cur_r = float(ratio.iloc[-1])
            xly_xlp_below_ema20 = cur_r < float(r_ema20.iloc[-1])
            xly_xlp_below_sma50 = cur_r < float(r_sma50.iloc[-1])
            xly_xlp_5d_pct = round(((cur_r / float(ratio.iloc[-6])) - 1.0) * 100.0, 2) if len(ratio) >= 6 else 0.0
    except Exception as e:
        logger.warning(f"XLY/XLP rotation sensor failed: {e}")

    hyg_light = options_macro.get("credit_hyg", {}).get("light", "yellow")
    s2_pts = 0
    if xly_xlp_below_sma50:
        s2_pts += 10
    elif xly_xlp_below_ema20:
        s2_pts += 6
    if hyg_light == "red":
        s2_pts += 10
    elif hyg_light == "yellow":
        s2_pts += 5
    s2_pts = min(20, s2_pts)
    s2_light = "red" if s2_pts >= 14 else ("yellow" if s2_pts >= 6 else "green")
    total_risk += s2_pts
    sensors.append({
        "id": "defensive_rotation",
        "label": "Defensive Rotation (XLY/XLP & HYG)",
        "value": f"XLY/XLP {xly_xlp_5d_pct:+.1f}% (5d) | HYG {hyg_light.upper()}",
        "points": s2_pts,
        "max_points": 20,
        "light": s2_light,
        "detail": "Smart money rotates from Discretionary (XLY) into Staples (XLP) & reduces High-Yield Credit (HYG) before tops.",
    })

    # ── Sensor 3: Breadth Divergence & 20D New Highs vs New Lows (Max 20 pts) ──
    new_highs_20d = 0
    new_lows_20d = 0
    qqq_near_20d_high = False
    try:
        qqq_c = data["QQQ"]["Close"].dropna()
        if len(qqq_c) >= 20:
            qqq_20h = float(qqq_c.tail(20).max())
            qqq_near_20d_high = ((qqq_20h - float(qqq_c.iloc[-1])) / qqq_20h) <= 0.035 if qqq_20h > 0 else False
    except Exception:
        pass

    leader_total = 0
    leader_broken = 0
    try:
        conn = psycopg2.connect(DB_URL)
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                # 20-day New Highs vs New Lows across universe
                cur.execute("""
                    WITH ranked AS (
                        SELECT
                            symbol, date, high, low, close,
                            MAX(high) OVER (PARTITION BY symbol ORDER BY date ROWS BETWEEN 19 PRECEDING AND CURRENT ROW) AS h20,
                            MIN(low) OVER (PARTITION BY symbol ORDER BY date ROWS BETWEEN 19 PRECEDING AND CURRENT ROW) AS l20,
                            ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY date DESC) AS rn
                        FROM candles
                        WHERE date >= CURRENT_DATE - INTERVAL '45 days'
                    )
                    SELECT
                        COUNT(*) FILTER (WHERE high >= h20 * 0.998) AS nh20,
                        COUNT(*) FILTER (WHERE low <= l20 * 1.002) AS nl20
                    FROM ranked
                    WHERE rn = 1
                """)
                hl_row = cur.fetchone() or {}
                new_highs_20d = int(hl_row.get("nh20") or 0)
                new_lows_20d = int(hl_row.get("nl20") or 0)

                # Leader Breakdown Canary: Qullamaggie candidates from last 5 trading days that lost EMA20/SMA50 today
                cur.execute("""
                    WITH recent_leaders AS (
                        SELECT DISTINCT symbol
                        FROM analysis_scores
                        WHERE analysis_type = 'qullamaggie'
                          AND status = 'candidate'
                          AND as_of_date >= CURRENT_DATE - INTERVAL '10 days'
                    ),
                    latest_candles AS (
                        SELECT DISTINCT ON (symbol) symbol, close, ema_20, sma_50
                        FROM candles
                        WHERE symbol IN (SELECT symbol FROM recent_leaders)
                          AND date >= CURRENT_DATE - INTERVAL '10 days'
                        ORDER BY symbol, date DESC
                    )
                    SELECT
                        COUNT(*) AS tot,
                        COUNT(*) FILTER (WHERE close < ema_20 OR close < sma_50) AS broken
                    FROM latest_candles
                    WHERE ema_20 IS NOT NULL AND sma_50 IS NOT NULL
                """)
                lb_row = cur.fetchone() or {}
                leader_total = int(lb_row.get("tot") or 0)
                leader_broken = int(lb_row.get("broken") or 0)
        finally:
            conn.close()
    except Exception as e:
        logger.warning(f"DB top detector queries failed: {e}")

    delta_5d_e20 = float(breadth.get("delta_5d_ema20_pct") or 0.0)
    pct_s50 = float(breadth.get("pct_above_sma50") or 50.0)
    s3_pts = 0
    if new_lows_20d > new_highs_20d:
        s3_pts += 10
    elif new_lows_20d > new_highs_20d * 0.65:
        s3_pts += 5
    if qqq_near_20d_high and delta_5d_e20 < -3.0:
        s3_pts += 10  # Classic hollow rally divergence!
    elif pct_s50 < 45.0:
        s3_pts += 8
    elif delta_5d_e20 < -5.0:
        s3_pts += 6
    s3_pts = min(20, s3_pts)
    s3_light = "red" if s3_pts >= 14 else ("yellow" if s3_pts >= 6 else "green")
    total_risk += s3_pts
    sensors.append({
        "id": "breadth_divergence",
        "label": "Breadth & 20D Highs/Lows",
        "value": f"{new_highs_20d} NH / {new_lows_20d} NL",
        "points": s3_pts,
        "max_points": 20,
        "light": s3_light,
        "detail": "Checks if rally is hollow (QQQ near highs while universe loses breadth or 20D lows exceed 20D highs).",
    })

    # ── Sensor 4: Leader Breakdown Canary (Max 15 pts) ──
    leader_broken_pct = round((leader_broken / leader_total) * 100.0, 1) if leader_total > 0 else 0.0
    if leader_broken_pct >= 35.0:
        s4_pts, s4_light = 15, "red"
    elif leader_broken_pct >= 20.0:
        s4_pts, s4_light = 10, "yellow"
    elif leader_broken_pct >= 12.0:
        s4_pts, s4_light = 5, "yellow"
    else:
        s4_pts, s4_light = 0, "green"
    total_risk += s4_pts
    sensors.append({
        "id": "leader_breakdown",
        "label": "Leader Breakdown Canary",
        "value": f"{leader_broken}/{leader_total} ({leader_broken_pct}%)",
        "points": s4_pts,
        "max_points": 15,
        "light": s4_light,
        "detail": "% of recent Qullamaggie candidates closing below EMA20/SMA50. Market leaders break before indices.",
    })

    # ── Sensor 5: Fear Structure (CBOE SKEW & VIX9D/VIX) (Max 20 pts) ──
    cboe_skew = options_pricing.get("cboe_skew")
    vix9d_ratio = options_macro.get("term_structure", {}).get("vix9d_to_vix_ratio")
    s5_pts = 0
    if cboe_skew is not None:
        if cboe_skew >= 150.0:
            s5_pts += 12
        elif cboe_skew >= 142.0:
            s5_pts += 8
        elif cboe_skew >= 135.0:
            s5_pts += 4
    if vix9d_ratio is not None:
        if vix9d_ratio >= 1.0:
            s5_pts += 8
        elif vix9d_ratio >= 0.96:
            s5_pts += 4
    s5_pts = min(20, s5_pts)
    s5_light = "red" if s5_pts >= 14 else ("yellow" if s5_pts >= 6 else "green")
    total_risk += s5_pts
    skew_str = f"SKEW {cboe_skew:.0f}" if cboe_skew is not None else "SKEW —"
    v9_str = f"VIX9D/VIX {vix9d_ratio:.2f}" if vix9d_ratio is not None else "VIX9D/VIX —"
    sensors.append({
        "id": "fear_structure",
        "label": "Tail-Risk (SKEW & VIX9D/VIX)",
        "value": f"{skew_str} | {v9_str}",
        "points": s5_pts,
        "max_points": 20,
        "light": s5_light,
        "detail": "CBOE SKEW > 145 shows institutional crash-put demand; VIX9D/VIX > 1.0 signals near-term stress.",
    })

    total_risk = max(0, min(100, int(round(total_risk))))
    if total_risk >= 80:
        light = "red"
        regime_label = "DISTRIBUTION / TOP CONFIRMED"
        action_summary = "High institutional distribution across multiple leading sensors. Preserve cash, tighten stops, and keep hedges active."
    elif total_risk >= 60:
        light = "orange"
        regime_label = "ELEVATED TOP RISK"
        action_summary = "Multiple early-warning cracks appearing beneath the surface. Lock partial gains, avoid new B-tier entries, and consider QQQ hedge."
    elif total_risk >= 35:
        light = "yellow"
        regime_label = "EARLY FATIGUE / WATCHFUL"
        action_summary = "Some early caution signs (rotation or tail-risk hedging). Stay selective with A+ setups and honor stops strictly."
    else:
        light = "green"
        regime_label = "LOW TOP RISK (HEALTHY)"
        action_summary = "Leading institutional sensors show low distribution pressure. Trend continuation remains favored."

    return {
        "score": total_risk,
        "light": light,
        "regime_label": regime_label,
        "action_summary": action_summary,
        "spy_dist_days": spy_dist,
        "qqq_dist_days": qqq_dist,
        "new_highs_20d": new_highs_20d,
        "new_lows_20d": new_lows_20d,
        "leader_broken_pct": leader_broken_pct,
        "sensors": sensors,
    }


def generate_market_status_payload() -> dict:
    t0 = time.time()
    indices, rotation, options_macro, raw_data, sector_etfs = fetch_live_market_and_options_data()
    breadth, setups = compute_database_breadth_and_setups()
    regime = compute_overall_regime(indices, rotation, breadth, options_macro)
    options_pricing = compute_options_pricing_and_skew(raw_data, indices, options_macro)
    top_detector = compute_top_detector(raw_data, indices, breadth, options_macro, options_pricing)

    elapsed = round(time.time() - t0, 2)
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "compute_duration_sec": elapsed,
        "latest_candle_date": breadth.get("date"),
        "regime": regime,
        "indices": indices,
        "sector_etfs": sector_etfs,
        "rotation": rotation,
        "breadth": breadth,
        "options_macro": options_macro,
        "options_pricing": options_pricing,
        "top_detector": top_detector,
        "setups": setups,
    }


if __name__ == "__main__":
    payload = generate_market_status_payload()
    print("__MARKET_STATUS_JSON_START__")
    print(json.dumps(payload))
    print("__MARKET_STATUS_JSON_END__")
