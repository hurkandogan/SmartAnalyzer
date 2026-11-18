import { Timestamp } from 'firebase-admin/firestore';
import { CategoryType } from './settings';

export interface MultiCurrencyValue {
  USD: number;
  EUR: number;
  TRY: number;
  [key: string]: number;
}

export interface Asset {
  id: string;
  symbol: string;
  name: string;
  amount: number;
  currency: string;
  category_id: string;
  source: string;
  avg_cost: number;
  multiplier: number;
  current_price: number;
  unrealized_pnl: number;
  market_value?: number;

  prices?: {
    current: MultiCurrencyValue;
    avg_cost: MultiCurrencyValue;
  };
  metrics?: {
    market_value: MultiCurrencyValue;
    cost_basis: MultiCurrencyValue;
    unrealized_pnl: MultiCurrencyValue;
    pnl_percent: number;
  };

  original_currency?: string;
  original_avg_cost?: number;
  original_current_price?: number;
  strike?: string;
  right?: string;
  expiry?: string;
  type?: string;
  sector?: string;
  industry?: string;
  bucket?: 'core' | 'satellite';
  cash_breakdown?: Record<string, number> | null;
}

export interface ClosedAsset extends Asset {
  close_price: number;
  close_date: number; // unix timestamp
  realized_pnl: number;
}
