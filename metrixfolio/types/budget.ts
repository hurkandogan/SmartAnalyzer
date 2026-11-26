export type BudgetFrequency = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL';

export type BudgetCategory =
  | 'DEBT'
  | 'HOUSING'
  | 'UTILITIES'
  | 'LIVING'
  | 'ALLOWANCE'
  | 'INSURANCE'
  | 'SUBSCRIPTIONS'
  | 'SAVINGS'
  | 'EXTRA'
  | 'OTHER';

export const BUDGET_CATEGORY_LABELS: Record<BudgetCategory, string> = {
  DEBT: 'Loan / Debt',
  HOUSING: 'Housing / Hausgeld',
  UTILITIES: 'Utilities',
  LIVING: 'Groceries & Living',
  ALLOWANCE: 'Allowance',
  INSURANCE: 'Insurance & Tax',
  SUBSCRIPTIONS: 'Subscriptions & Sport',
  SAVINGS: 'Savings / Investing',
  EXTRA: 'Extra',
  OTHER: 'Other',
};

export const BUDGET_CATEGORY_COLORS: Record<BudgetCategory, string> = {
  DEBT: '#ef4444',
  HOUSING: '#f97316',
  UTILITIES: '#eab308',
  LIVING: '#10b981',
  ALLOWANCE: '#8b5cf6',
  INSURANCE: '#06b6d4',
  SUBSCRIPTIONS: '#3b82f6',
  SAVINGS: '#22c55e',
  EXTRA: '#ec4899',
  OTHER: '#6b7280',
};

export const BUDGET_FREQUENCY_LABELS: Record<BudgetFrequency, string> = {
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly (3 mo)',
  SEMIANNUAL: 'Semi-Annual (6 mo)',
  ANNUAL: 'Annual',
};

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export interface BudgetIncomeTemplate {
  id: string;
  name: string;
  amount: number;
  active: boolean;
}

export interface BudgetPriceStep {
  /** YYYY-MM from which this new amount applies */
  fromYearMonth: string;
  amount: number;
}

export interface BudgetExpenseTemplate {
  id: string;
  name: string;
  amount: number;
  category: BudgetCategory;
  frequency: BudgetFrequency;
  /** 1-12 starting month (used for QUARTERLY, SEMIANNUAL, ANNUAL) */
  startMonth?: number;
  /** Day of month (1-31) */
  paymentDay?: number;
  /** Optional YYYY-MM when this recurring expense begins */
  startYearMonth?: string;
  /** Optional YYYY-MM when this recurring expense ends (inclusive) */
  endYearMonth?: string;
  /** Optional scheduled price changes (e.g. promo rate -> standard rate) */
  priceSteps?: BudgetPriceStep[];
  /** Optional per-month exact overrides (e.g. final month Abschlagsplan adjustment) */
  monthOverrides?: Record<string, number>;
  active: boolean;
}

export interface BudgetSavingsAccount {
  id: string;
  name: string;
  amount: number;
}

export interface BudgetConfig {
  currency: 'EUR' | 'USD';
  incomeTemplates: BudgetIncomeTemplate[];
  expenseTemplates: BudgetExpenseTemplate[];
  savingsAccounts: BudgetSavingsAccount[];
  updatedAt?: number;
}

export interface MonthlyIncomeItem {
  id: string;
  name: string;
  amount: number;
  source: 'TEMPLATE' | 'EXTRA';
  sourceId?: string;
}

export interface MonthlyBudgetLineItem {
  id: string;
  name: string;
  /** Positive = expense, Negative = refund/credit */
  amount: number;
  paid: boolean;
  category: BudgetCategory;
  paymentDay?: number;
  source: 'TEMPLATE' | 'DEBT' | 'EXTRA' | 'CARRYOVER';
  sourceId?: string;
  isOverridden?: boolean;
  note?: string;
}

export interface MonthlyBudgetRecord {
  monthKey: string; // YYYY-MM
  incomes: MonthlyIncomeItem[];
  items: MonthlyBudgetLineItem[];
  updatedAt: number;
}

export interface MonthlySummaryItem {
  monthKey: string;
  monthIndex: number; // 0-11
  totalIncome: number;
  totalExpenses: number;
  totalPaid: number;
  remaining: number;
  initialized: boolean;
}

export function formatMonthKey(year: number, monthIndex0: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
}

export function parseMonthKey(monthKey: string): { year: number; monthIndex0: number } {
  const [yStr, mStr] = monthKey.split('-');
  return {
    year: Number(yStr) || new Date().getFullYear(),
    monthIndex0: Math.max(0, Math.min(11, (Number(mStr) || 1) - 1)),
  };
}

export function addMonthsToMonthKey(monthKey: string, deltaMonths: number): string {
  const { year, monthIndex0 } = parseMonthKey(monthKey);
  const d = new Date(year, monthIndex0 + deltaMonths, 1);
  return formatMonthKey(d.getFullYear(), d.getMonth());
}

export function getMonthDiffInclusive(startKey: string, endKey: string): number {
  const s = parseMonthKey(startKey);
  const e = parseMonthKey(endKey);
  return (e.year - s.year) * 12 + (e.monthIndex0 - s.monthIndex0) + 1;
}

export function getMonthRange(startKey: string, count: number): string[] {
  const safeCount = Math.max(0, Math.min(60, count));
  const out: string[] = [];
  for (let i = 0; i < safeCount; i++) {
    out.push(addMonthsToMonthKey(startKey, i));
  }
  return out;
}

export function formatMonthKeyShort(monthKey: string): string {
  if (!monthKey || !monthKey.includes('-')) return monthKey;
  const { year, monthIndex0 } = parseMonthKey(monthKey);
  return `${MONTH_SHORT[monthIndex0]} ${year}`;
}

export function doesTemplateApplyToMonth(
  tpl: BudgetExpenseTemplate,
  month1To12: number,
): boolean {
  if (!tpl.active) return false;
  if (tpl.frequency === 'MONTHLY') return true;
  const start = tpl.startMonth && tpl.startMonth >= 1 && tpl.startMonth <= 12 ? tpl.startMonth : 1;
  if (tpl.frequency === 'ANNUAL') {
    return month1To12 === start;
  }
  if (tpl.frequency === 'SEMIANNUAL') {
    return (month1To12 - start + 12) % 6 === 0;
  }
  if (tpl.frequency === 'QUARTERLY') {
    return (month1To12 - start + 12) % 3 === 0;
  }
  return true;
}

export function doesTemplateApplyToYearMonth(
  tpl: BudgetExpenseTemplate,
  monthKey: string,
): boolean {
  if (!tpl.active) return false;
  if (tpl.startYearMonth && monthKey < tpl.startYearMonth) return false;
  if (tpl.endYearMonth && monthKey > tpl.endYearMonth) return false;
  const { monthIndex0 } = parseMonthKey(monthKey);
  return doesTemplateApplyToMonth(tpl, monthIndex0 + 1);
}

export function resolveTemplateAmountForMonth(
  tpl: BudgetExpenseTemplate,
  monthKey: string,
): number {
  if (
    tpl.monthOverrides &&
    typeof tpl.monthOverrides[monthKey] === 'number' &&
    !isNaN(tpl.monthOverrides[monthKey])
  ) {
    return tpl.monthOverrides[monthKey];
  }

  if (Array.isArray(tpl.priceSteps) && tpl.priceSteps.length > 0) {
    const applicable = tpl.priceSteps
      .filter((s) => s.fromYearMonth && s.fromYearMonth <= monthKey)
      .sort((a, b) => a.fromYearMonth.localeCompare(b.fromYearMonth));
    if (applicable.length > 0) {
      return Number(applicable[applicable.length - 1].amount) || 0;
    }
  }

  return Number(tpl.amount) || 0;
}
