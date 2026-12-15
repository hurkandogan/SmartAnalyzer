export interface CryptoCoinMetrics {
  symbol: string;
  base: string;
  category: string;
  vol_rank: number;
  quote_volume_24h?: number;
  price: number;
  ret_1d: number | null;
  ret_7d: number | null;
  ret_30d: number | null;
  ret_90d?: number | null;
  ema10?: number | null;
  ema20?: number | null;
  ema50?: number | null;
  ema200?: number | null;
  sma50?: number | null;
  sma200?: number | null;
  dist_ema10_pct?: number | null;
  dist_ema20_pct?: number | null;
  dist_ema50_pct?: number | null;
  dist_ema200_pct?: number | null;
  dist_sma50_pct?: number | null;
  dist_sma200_pct?: number | null;
  ema10_4h?: number | null;
  ema20_4h?: number | null;
  ema50_4h?: number | null;
  above_ema10?: boolean;
  above_ema20?: boolean;
  above_sma50?: boolean;
  above_sma200?: boolean;
  trend_state: 'UPTREND' | 'PULLBACK' | 'DOWNTREND';
  atr14_pct?: number | null;
  adr14_pct?: number | null;
  rvol_1d: number | null;
  rvol_4h: number | null;
  breakout_4h?: boolean;
  is_tightening?: boolean;
  funding_rate_pct: number | null;
  funding_warning?: 'EXTREME_LONG_CROWDING' | 'HIGH_FUNDING' | 'SHORT_SQUEEZE_FUEL' | null;
  cross_state: 'GOLDEN' | 'DEATH' | null;
  cross_gap_pct?: number | null;
  recent_cross:
    | 'GOLDEN_CROSS'
    | 'DEATH_CROSS'
    | 'APPROACHING_GOLDEN'
    | 'APPROACHING_DEATH'
    | null;
  days_since_cross?: number | null;
  rs_vs_btc_7d: number | null;
  rs_vs_btc_30d?: number | null;
  // Setup-specific fields
  setup_mode?: 'momentum_4h' | 'swing_1d' | 'cross_radar';
  score?: number;
  grade?: 'A+' | 'A' | 'B';
  suggested_stop?: number | null;
  stop_pct?: number | null;
  signal_note?: string;
}

export interface CryptoNarrative {
  name: string;
  count: number;
  median_1d: number;
  median_7d: number;
  median_30d: number;
  pct_above_ema20: number;
  pct_above_sma50: number;
  state: 'LEADING' | 'IMPROVING' | 'WEAKENING' | 'LAGGING';
  leaders: string[];
}

export interface CryptoDashboardData {
  generated_at: string;
  updated_at?: string;
  elapsed_sec?: number;
  regime: {
    overall_light: 'green' | 'yellow' | 'red';
    composite_score: number;
    label: string;
    summary: string;
    breadth: {
      universe_size: number;
      pct_above_ema10: number;
      pct_above_ema20: number;
      pct_above_sma50: number;
      pct_above_sma200: number;
    };
    avg_funding_pct: number;
    eth_btc_ratio: number | null;
  };
  macro: {
    fear_greed: {
      value: number;
      classification: string;
      delta_7d: number;
    } | null;
    global: {
      btc_dominance: number | null;
      eth_dominance: number | null;
      total_mcap_usd: number | null;
      mcap_change_24h: number | null;
    } | null;
  };
  majors: {
    BTC: CryptoCoinMetrics | null;
    ETH: CryptoCoinMetrics | null;
    SOL: CryptoCoinMetrics | null;
  };
  narratives: CryptoNarrative[];
  setups: {
    momentum_4h: CryptoCoinMetrics[];
    swing_1d: CryptoCoinMetrics[];
    cross_radar: CryptoCoinMetrics[];
  };
  counts: {
    universe: number;
    momentum_4h: number;
    swing_1d: number;
    cross_radar: number;
    golden_crosses: number;
    death_crosses: number;
  };
  top_coins: CryptoCoinMetrics[];
}
