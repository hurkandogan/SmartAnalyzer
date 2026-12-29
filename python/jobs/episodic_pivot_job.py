import sys
import os
import json
import logging
from datetime import datetime, timedelta
import pandas as pd
import numpy as np
import yfinance as yf

from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), '.env'))

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from database.db import SessionLocal
from database.models import ScreenerUniverse, AnalysisScore, Candle
from utils.market_time import trading_today, utc_now_naive

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("episodic_pivot_job")


def check_earnings_catalyst(symbol: str, ep_date) -> dict:
    """Checks if symbol had an earnings release within [-4, +1] calendar days of ep_date."""
    try:
        t = yf.Ticker(symbol)
        ed = t.earnings_dates
        if ed is not None and not ed.empty:
            for idx_dt, row in ed.head(6).iterrows():
                d = idx_dt.date() if hasattr(idx_dt, 'date') else idx_dt
                diff = (ep_date - d).days
                if -1 <= diff <= 4:
                    surprise = row.get('Surprise(%)')
                    if pd.notna(surprise):
                        surprise = round(float(surprise), 1)
                    else:
                        surprise = None
                    return {
                        'is_earnings_ep': True,
                        'earnings_date': str(d),
                        'eps_surprise_pct': surprise,
                    }
    except Exception:
        pass
    return {'is_earnings_ep': False, 'earnings_date': None, 'eps_surprise_pct': None}


def calculate_episodic_pivot(symbol: str, df: pd.DataFrame, fund_data: dict):
    """
    Post-EP (Episodic Pivot) Swing Detector & Quantitative Scoring Engine (0-100).
    Finds stocks with a fresh 1-5 trading day institutional shock (+8% gap / +10% move, >=2.5x RVOL)
    that held their EP Low and are suitable for swing entry (no 1-min ORH required).
    """
    if len(df) < 40:
        return None

    df = df[df['Volume'] > 0].copy().reset_index(drop=True)
    if len(df) < 35:
        return None

    close = df['Close'].astype(float)
    high = df['High'].astype(float)
    low = df['Low'].astype(float)
    opn = df['Open'].astype(float)
    vol = df['Volume'].astype(float)
    dates = df['Date']

    n = len(df)
    current_price = float(close.iloc[-1])
    if current_price < 15.0:
        return None

    # Precompute ADR(20) and ATR(14)
    daily_range_pct = ((high - low) / close.replace(0, np.nan)) * 100.0
    adr20_series = daily_range_pct.rolling(window=20).mean()
    current_adr20 = float(adr20_series.iloc[-1]) if pd.notna(adr20_series.iloc[-1]) else float(daily_range_pct.mean())
    if pd.isna(current_adr20) or current_adr20 <= 0:
        current_adr20 = 3.0

    prev_close_s = close.shift(1)
    tr_series = pd.concat(
        [(high - low), (high - prev_close_s).abs(), (low - prev_close_s).abs()],
        axis=1,
    ).max(axis=1)
    atr14_series = tr_series.rolling(window=14).mean()
    current_atr14 = float(atr14_series.iloc[-1]) if pd.notna(atr14_series.iloc[-1]) else float(tr_series.mean())
    if pd.isna(current_atr14) or current_atr14 <= 0:
        current_atr14 = current_price * 0.04

    # Moving averages
    ema10 = float(close.ewm(span=10, adjust=False).mean().iloc[-1])
    ema20 = float(close.ewm(span=20, adjust=False).mean().iloc[-1])
    sma50 = float(close.rolling(50).mean().iloc[-1]) if n >= 50 else None

    # Search last 5 trading days for the strongest qualifying EP shock day
    lookback_start = max(21, n - 5)
    best_ep = None

    for idx in range(lookback_start, n):
        prev_c = float(close.iloc[idx - 1])
        if prev_c <= 0:
            continue

        ep_open = float(opn.iloc[idx])
        ep_high = float(high.iloc[idx])
        ep_low = float(low.iloc[idx])
        ep_close = float(close.iloc[idx])
        ep_vol = float(vol.iloc[idx])

        gap_pct = ((ep_open - prev_c) / prev_c) * 100.0
        day_move_pct = ((ep_close - prev_c) / prev_c) * 100.0

        # 1. Shock Gate: >= 8% gap-up OR (>= 10% close surge with >= 4% gap)
        if not (gap_pct >= 8.0 or (day_move_pct >= 10.0 and gap_pct >= 4.0)):
            continue
        if day_move_pct < 7.0:
            continue
        # 1b. Anti-Exhaustion Gap Cap: skip parabolic >30% gap / >35% 1-day spikes (meme/biotech dumps)
        if gap_pct > 30.0 or day_move_pct > 35.0:
            continue

        # 2. Institutional Volume Shock: >= 2.5x 20-day pre-EP average volume & >= $15M dollar vol
        pre_vol_ma20 = float(vol.iloc[max(0, idx - 20):idx].mean())
        if pre_vol_ma20 <= 0:
            continue
        ep_rvol = ep_vol / pre_vol_ma20
        ep_dollar_vol = ep_vol * ep_close
        if ep_rvol < 2.5 or ep_dollar_vol < 15_000_000:
            continue

        # 3. Anti-Buyout / M&A Pinning Filter: EP day must show real trading range (>= 1.5%)
        ep_intraday_range_pct = ((ep_high - ep_low) / ep_low) * 100.0 if ep_low > 0 else 0.0
        if ep_intraday_range_pct < 1.5:
            continue

        # 4. Closing Strength (Anti Gap-and-Fail): must close in top 55% of EP day's range
        closing_pos = (ep_close - ep_low) / (ep_high - ep_low) if ep_high > ep_low else 0.5
        if closing_pos < 0.45:
            continue

        # 5. Intact Structure (if Day 2-5): no subsequent daily close below EP Low (with 1% tolerance)
        days_since_ep = (n - 1) - idx
        intact = True
        if days_since_ep > 0:
            post_closes = close.iloc[idx + 1:]
            if float(post_closes.min()) < ep_low * 0.99:
                intact = False
            # Also check post-EP buyout pinning (flat line after gap)
            post_ranges = daily_range_pct.iloc[idx + 1:]
            if len(post_ranges) >= 2 and float(post_ranges.mean()) < 1.0:
                intact = False
        if not intact:
            continue

        # Prefer highest shock score (gap + rvol)
        shock_rank = day_move_pct + (ep_rvol * 3.0)
        if best_ep is None or shock_rank > best_ep['shock_rank']:
            best_ep = {
                'idx': idx,
                'date': dates.iloc[idx],
                'days_since_ep': days_since_ep,
                'gap_pct': gap_pct,
                'day_move_pct': day_move_pct,
                'ep_rvol': ep_rvol,
                'ep_dollar_vol': ep_dollar_vol,
                'ep_high': ep_high,
                'ep_low': ep_low,
                'ep_close': ep_close,
                'closing_pos': closing_pos,
                'shock_rank': shock_rank,
            }

    if best_ep is None:
        return {
            'symbol': symbol,
            'score': 0,
            'status': 'no_setup',
            'price': current_price,
            'suggested_stop': None,
            'risk_pct': None,
            'reason': json.dumps({'status': 'no_setup', 'score': 0}),
        }

    # ── Qualifying EP Found! Compute 100-Point EP Score ──
    idx = best_ep['idx']
    days_since_ep = best_ep['days_since_ep']
    gap_pct = best_ep['gap_pct']
    day_move_pct = best_ep['day_move_pct']
    ep_rvol = best_ep['ep_rvol']
    ep_high = best_ep['ep_high']
    ep_low = best_ep['ep_low']
    closing_pos = best_ep['closing_pos']

    # Check prior 63-day (3-month) return BEFORE EP day ("Neglected Stock" bonus!)
    pre_start = max(0, idx - 63)
    pre_base_close = float(close.iloc[pre_start])
    pre_ep_close = float(close.iloc[idx - 1])
    prior_3m_ret_pct = ((pre_ep_close - pre_base_close) / pre_base_close) * 100.0 if pre_base_close > 0 else 0.0

    # Check earnings catalyst only for the handful of qualifying EP stocks
    ep_date_obj = best_ep['date']
    if isinstance(ep_date_obj, str):
        ep_date_obj = datetime.strptime(ep_date_obj[:10], '%Y-%m-%d').date()
    elif hasattr(ep_date_obj, 'date'):
        ep_date_obj = ep_date_obj.date()
    catalyst = check_earnings_catalyst(symbol, ep_date_obj)

    breakdown = {}

    # A. Shock & Volume Power (Max 30)
    shock_pts = 0.0
    if day_move_pct >= 20.0 or gap_pct >= 15.0:
        shock_pts += 15.0
    elif day_move_pct >= 14.0 or gap_pct >= 11.0:
        shock_pts += 12.0
    else:
        shock_pts += 9.0

    if ep_rvol >= 5.0:
        shock_pts += 15.0
    elif ep_rvol >= 3.5:
        shock_pts += 12.0
    else:
        shock_pts += 8.0
    breakdown['shock_volume'] = round(shock_pts, 1)

    # B. Neglected Stock / Base Bonus (Max 25)
    # Best EPs emerge from sideways/neglected bases where institutions were underweight
    if prior_3m_ret_pct <= 15.0:
        neglect_pts = 25.0
    elif prior_3m_ret_pct <= 30.0:
        neglect_pts = 18.0
    elif prior_3m_ret_pct <= 50.0:
        neglect_pts = 11.0
    else:
        neglect_pts = 5.0
    breakdown['neglected_base'] = round(neglect_pts, 1)

    # C. Catalyst & Fundamentals (Max 20)
    cat_pts = 0.0
    if catalyst['is_earnings_ep']:
        cat_pts += 10.0
    else:
        cat_pts += 4.0  # Non-earnings shock (FDA / contract / guidance)

    fund_total = float(fund_data.get('fund_score', 0) or 0)
    rev_growth = fund_data.get('rev_growth')
    has_net_cash = bool(fund_data.get('has_net_cash', False))
    try:
        rev_growth = float(rev_growth) if rev_growth is not None else None
    except Exception:
        rev_growth = None

    if fund_total >= 55.0 or (rev_growth is not None and rev_growth >= 0.20):
        cat_pts += 10.0
    elif fund_total >= 35.0 or (rev_growth is not None and rev_growth >= 0.10) or has_net_cash:
        cat_pts += 6.0
    else:
        cat_pts += 3.0
    breakdown['catalyst_fund'] = round(min(20.0, cat_pts), 1)

    # D. Closing Strength & Post-EP Tightness (Max 15)
    close_pts = 8.0 if closing_pos >= 0.70 else (6.0 if closing_pos >= 0.55 else 4.0)
    post_tight_pts = 5.0  # Day 0 fresh EP default
    if days_since_ep > 0:
        # Reward holding above EP midpoint with lighter volume (mini High Tight Flag)
        ep_mid = (ep_high + ep_low) / 2.0
        post_vol_avg = float(vol.iloc[idx + 1:].mean())
        vol_contracting = post_vol_avg < (best_ep['ep_rvol'] * 0.65 * float(vol.iloc[max(0, idx - 20):idx].mean()))
        if current_price >= ep_mid and vol_contracting:
            post_tight_pts = 7.0
        elif current_price >= ep_mid:
            post_tight_pts = 5.0
        else:
            post_tight_pts = 2.0
    breakdown['closing_tightness'] = round(min(15.0, close_pts + post_tight_pts), 1)

    # E. Stop Loss & Risk Control (Max 10)
    # Primary EP Stop: EP Day Low (-0.5% buffer), capped at 15% max risk and at least 4% room
    raw_ep_stop = round(ep_low * 0.995, 2)
    atr_stop = round(current_price - (2.0 * current_atr14), 2)
    suggested_stop = max(raw_ep_stop, round(current_price * 0.85, 2))
    if suggested_stop > current_price * 0.96:
        suggested_stop = min(raw_ep_stop, atr_stop)
    if suggested_stop < current_price * 0.85:
        suggested_stop = round(current_price * 0.85, 2)

    risk_pct = round(((current_price - suggested_stop) / current_price) * 100.0, 2)
    if risk_pct <= 8.5:
        rr_pts = 10.0
    elif risk_pct <= 12.0:
        rr_pts = 7.0
    else:
        rr_pts = 4.0
    breakdown['risk_control'] = round(rr_pts, 1)

    raw_score = int(round(sum(breakdown.values())))

    if raw_score >= 74:
        status = 'candidate'
    elif raw_score >= 65:
        status = 'watch'
    else:
        status = 'no_setup'

    final_score = 0 if status == 'no_setup' else raw_score

    reason_payload = {
        'status': status,
        'score': final_score,
        'raw_score': raw_score,
        'ep_date': str(ep_date_obj),
        'days_since_ep': int(days_since_ep),
        'is_earnings_ep': catalyst['is_earnings_ep'],
        'eps_surprise_pct': catalyst['eps_surprise_pct'],
        'breakdown': breakdown,
        'metrics': {
            'gap_pct': round(gap_pct, 2),
            'day_move_pct': round(day_move_pct, 2),
            'ep_rvol': round(ep_rvol, 2),
            'ep_dollar_vol_m': round(best_ep['ep_dollar_vol'] / 1_000_000.0, 1),
            'closing_pos_pct': round(closing_pos * 100.0, 1),
            'prior_3m_ret_pct': round(prior_3m_ret_pct, 1),
            'ep_high': round(ep_high, 2),
            'ep_low': round(ep_low, 2),
            'adr20': round(current_adr20, 2),
            'atr14': round(current_atr14, 2),
        },
        'trade_params': {
            'entry_reference': round(current_price, 2),
            'pivot_high': round(ep_high, 2),
            'suggested_stop': suggested_stop,
            'stop_basis': 'ep_day_low',
            'stop_execution': 'EOD_CLOSE',
            'breakeven_trigger_pct': 8.0,
            'risk_pct': risk_pct,
        },
        'fundamentals': {
            'fund_score': fund_total,
            'rev_growth': rev_growth,
            'has_net_cash': has_net_cash,
        },
    }

    return {
        'symbol': symbol,
        'score': final_score,
        'status': status,
        'price': current_price,
        'ema10': ema10,
        'ema20': ema20,
        'sma50': sma50,
        'suggested_stop': suggested_stop,
        'risk_pct': risk_pct,
        'ep_date': str(ep_date_obj),
        'days_since_ep': int(days_since_ep),
        'gap_pct': round(gap_pct, 1),
        'day_move_pct': round(day_move_pct, 1),
        'ep_rvol': round(ep_rvol, 1),
        'is_earnings_ep': catalyst['is_earnings_ep'],
        'reason': json.dumps(reason_payload),
    }


def main():
    db = SessionLocal()
    try:
        session_date = trading_today()
        logger.info(f"Starting Post-EP (Episodic Pivot) Analysis Job for date: {session_date}")

        fund_scores = db.query(AnalysisScore).filter(AnalysisScore.analysis_type == 'fundamentals').all()
        fund_map = {}
        for r in fund_scores:
            data = r.reason if isinstance(r.reason, dict) else {}
            if isinstance(r.reason, str):
                try:
                    data = json.loads(r.reason)
                except Exception:
                    data = {}
            fund_map[r.symbol] = {
                'fund_score': r.score or 0,
                'rev_growth': data.get('revenue_growth'),
                'has_net_cash': bool(data.get('has_net_cash')),
            }

        symbols = [s[0] for s in db.query(ScreenerUniverse.symbol).filter(ScreenerUniverse.is_active == 1).all()]
        cutoff_date = session_date - timedelta(days=120)
        candles_raw = db.query(
            Candle.symbol, Candle.date, Candle.open, Candle.high, Candle.low, Candle.close, Candle.volume
        ).filter(Candle.date >= cutoff_date).order_by(Candle.symbol, Candle.date).all()

        candles_df = pd.DataFrame(candles_raw, columns=['symbol', 'date', 'open', 'high', 'low', 'close', 'volume'])
        candles_by_sym = {sym: g.reset_index(drop=True) for sym, g in candles_df.groupby('symbol')}

        analyzed_count = 0
        candidate_count = 0
        watch_count = 0

        for sym in symbols:
            g = candles_by_sym.get(sym)
            if g is None or len(g) < 40:
                continue

            df_sym = pd.DataFrame({
                'Date': g['date'],
                'Open': g['open'],
                'High': g['high'],
                'Low': g['low'],
                'Close': g['close'],
                'Volume': g['volume'],
            })

            try:
                res = calculate_episodic_pivot(sym, df_sym, fund_map.get(sym, {}))
                if not res:
                    continue

                analyzed_count += 1
                if res['status'] == 'no_setup':
                    continue

                if res['status'] == 'candidate':
                    candidate_count += 1
                    cat_tag = "📊 EARNINGS" if res.get('is_earnings_ep') else "⚡ CATALYST"
                    logger.info(
                        f"💥 [EP CANDIDATE] {sym:5s} | Score: {res['score']:2d} | {cat_tag} | "
                        f"EP: {res['ep_date']} (D+{res['days_since_ep']}) | Gap: +{res['gap_pct']}% Move: +{res['day_move_pct']}% | "
                        f"RVOL: {res['ep_rvol']}x | Close: ${res['price']:.2f} | Stop: ${res['suggested_stop']:.2f} (-{res['risk_pct']}%)"
                    )
                elif res['status'] == 'watch':
                    watch_count += 1
                    logger.info(
                        f"👀 [EP WATCH]     {sym:5s} | Score: {res['score']:2d} | EP: {res['ep_date']} | "
                        f"Move: +{res['day_move_pct']}% | RVOL: {res['ep_rvol']}x | Close: ${res['price']:.2f}"
                    )

                existing_score = db.query(AnalysisScore).filter(
                    AnalysisScore.symbol == sym,
                    AnalysisScore.analysis_type == 'episodic_pivot',
                    AnalysisScore.as_of_date == session_date,
                ).first()

                if existing_score:
                    existing_score.score = res['score']
                    existing_score.status = res['status']
                    existing_score.reason = res['reason']
                    existing_score.price = res['price']
                    existing_score.created_at = utc_now_naive()
                else:
                    new_score = AnalysisScore(
                        symbol=sym,
                        analysis_type='episodic_pivot',
                        score=res['score'],
                        status=res['status'],
                        reason=res['reason'],
                        price=res['price'],
                        created_at=utc_now_naive(),
                        as_of_date=session_date,
                    )
                    db.add(new_score)

                db.commit()
            except Exception as e:
                logger.error(f"Error analyzing {sym} for Episodic Pivot: {e}")
                db.rollback()

        logger.info(
            f"Episodic Pivot Analysis completed. Analyzed: {analyzed_count} | Candidates: {candidate_count} | Watch: {watch_count}"
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
