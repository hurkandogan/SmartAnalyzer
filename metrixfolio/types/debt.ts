export type DebtType =
  | 'IMMOBILIEN'
  | 'RATENKREDIT'
  | 'AUTOKREDIT'
  | 'KREDITKARTE'
  | 'PRIVAT'
  | 'OTHER';

export const DEBT_TYPE_LABELS: Record<DebtType, string> = {
  IMMOBILIEN: 'Immobilienkredit',
  RATENKREDIT: 'Ratenkredit',
  AUTOKREDIT: 'Autokredit',
  KREDITKARTE: 'Kreditkarte / Dispo',
  PRIVAT: 'Privatkredit',
  OTHER: 'Sonstige',
};

export const DEFAULT_GERMAN_BANKS = [
  'ING',
  'Sparkasse',
  'Commerzbank',
  'Deutsche Bank',
  'DKB',
  'Santander',
  'Volkswagen Bank',
  'Targobank',
  'Postbank',
  'Consorsbank',
  'KfW',
  'Privat',
];

export interface Debt {
  id: string;
  name: string;
  /** Current remaining principal (Restschuld) */
  amount: number;
  currency: 'USD' | 'EUR';
  created_at: number;

  // German loan & credit details (all optional for backward compatibility)
  bank?: string;
  type?: DebtType;
  /** Initial loan amount (Darlehensbetrag) */
  original_amount?: number;
  /** Annual nominal interest rate in % (Sollzins p.a.) */
  interest_rate?: number;
  /** Monthly installment (Monatliche Rate) */
  monthly_payment?: number;
  /** Day of month when payment is debited (Abbuchungstag, 1-31) */
  payment_day?: number;
  /** Loan start date (YYYY-MM-DD) */
  start_date?: string;
  /** Loan end date / Laufzeitende (YYYY-MM-DD) */
  end_date?: string;
  /** Fixed interest rate period end / Zinsbindung Ende (YYYY-MM-DD) */
  zinsbindung_end?: string;
  /** Balloon final payment / Schlussrate (common in Autokredit) */
  schlussrate?: number;
  /** Allowed annual Sondertilgung % (e.g. 5%) */
  sondertilgung_pct?: number;
  /** If true, `amount` represents total remaining payments including interest (Gesamtrückzahlung) */
  interest_included?: boolean;
  /** Privacy bridge: if true, monthly_payment syncs into Monthly Budget */
  include_in_budget?: boolean;
  /** Optional custom label when shown in Monthly Budget */
  budget_label?: string;
  /** Lifecycle status: ACTIVE (default) or PAID_OFF (archived) */
  status?: 'ACTIVE' | 'PAID_OFF';
  /** Date when the loan was fully paid off (YYYY-MM-DD) */
  paid_off_date?: string;
  notes?: string;
}
