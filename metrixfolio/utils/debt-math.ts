import { Debt } from '@/types/debt';

export interface AmortizationSimulation {
  monthsRemaining: number;
  payoffDateIso: string | null;
  totalInterestRemaining: number;
  totalPaidRemaining: number;
  firstMonthInterest: number;
  firstMonthPrincipal: number;
  /** Estimated pure principal (Restschuld without future interest) */
  estimatedPrincipal: number;
  isUnderpaying: boolean;
  hasSchedule: boolean;
  yearlySchedule: {
    year: number;
    remainingBalance: number;
    interestPaid: number;
    principalPaid: number;
  }[];
}

export interface SondertilgungComparison {
  baseline: AmortizationSimulation;
  accelerated: AmortizationSimulation;
  interestSaved: number;
  monthsSaved: number;
}

function addMonthsToDate(start: Date, months: number): string {
  const d = new Date(start.getFullYear(), start.getMonth() + months, 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Given a bank balance that ALREADY includes future interest (Gesamtrückzahlung),
 * reverse-engineers the true present value (pure Restschuld / Barwert) using the
 * standard German annuity + balloon present value formula.
 */
export function estimatePrincipalFromTotalWithInterest(params: {
  totalWithInterest: number;
  annualInterestRate: number;
  monthlyPayment: number;
  schlussrate?: number;
}): number {
  const { totalWithInterest, annualInterestRate, monthlyPayment, schlussrate = 0 } =
    params;

  if (totalWithInterest <= 0) return 0;
  const r = Math.max(0, annualInterestRate) / 100 / 12;
  if (r <= 0 || monthlyPayment <= 0) return totalWithInterest;

  const balloon = Math.max(0, Math.min(schlussrate, totalWithInterest));
  const nonBalloon = Math.max(0, totalWithInterest - balloon);
  const n = nonBalloon / monthlyPayment;
  if (n <= 0) {
    return balloon / Math.pow(1 + r, 1);
  }

  const pvAnnuity = monthlyPayment * ((1 - Math.pow(1 + r, -n)) / r);
  const pvBalloon = balloon > 0 ? balloon / Math.pow(1 + r, n) : 0;
  return Math.min(totalWithInterest, Math.max(0, pvAnnuity + pvBalloon));
}

/**
 * Simulates German monthly annuity amortization (Annuitätendarlehen / Ratenkredit / Ballonfinanzierung).
 */
export function simulateLoanAmortization(params: {
  balance: number;
  annualInterestRate: number;
  monthlyPayment: number;
  schlussrate?: number;
  interestIncluded?: boolean;
  oneTimeExtra?: number;
  monthlyExtra?: number;
  maxMonths?: number;
}): AmortizationSimulation {
  const {
    balance,
    annualInterestRate,
    monthlyPayment,
    schlussrate = 0,
    interestIncluded = false,
    oneTimeExtra = 0,
    monthlyExtra = 0,
    maxMonths = 600,
  } = params;

  const purePrincipal = interestIncluded
    ? estimatePrincipalFromTotalWithInterest({
        totalWithInterest: balance,
        annualInterestRate,
        monthlyPayment,
        schlussrate,
      })
    : balance;

  const startBalance = Math.max(0, purePrincipal - Math.max(0, oneTimeExtra));
  const monthlyRate = Math.max(0, annualInterestRate) / 100 / 12;
  const effectiveMonthly = Math.max(0, monthlyPayment) + Math.max(0, monthlyExtra);

  if (startBalance <= 0) {
    return {
      monthsRemaining: 0,
      payoffDateIso: addMonthsToDate(new Date(), 0),
      totalInterestRemaining: 0,
      totalPaidRemaining: Math.min(purePrincipal, Math.max(0, oneTimeExtra)),
      firstMonthInterest: 0,
      firstMonthPrincipal: 0,
      estimatedPrincipal: purePrincipal,
      isUnderpaying: false,
      hasSchedule: true,
      yearlySchedule: [],
    };
  }

  const firstMonthInterest = startBalance * monthlyRate;

  if (effectiveMonthly <= 0) {
    return {
      monthsRemaining: 0,
      payoffDateIso: null,
      totalInterestRemaining: 0,
      totalPaidRemaining: startBalance,
      firstMonthInterest,
      firstMonthPrincipal: 0,
      estimatedPrincipal: purePrincipal,
      isUnderpaying: false,
      hasSchedule: false,
      yearlySchedule: [],
    };
  }

  if (effectiveMonthly <= firstMonthInterest + 0.005) {
    return {
      monthsRemaining: maxMonths,
      payoffDateIso: null,
      totalInterestRemaining: firstMonthInterest * maxMonths,
      totalPaidRemaining: effectiveMonthly * maxMonths,
      firstMonthInterest,
      firstMonthPrincipal: effectiveMonthly - firstMonthInterest,
      estimatedPrincipal: purePrincipal,
      isUnderpaying: true,
      hasSchedule: false,
      yearlySchedule: [],
    };
  }

  let remaining = startBalance;
  let totalInterest = 0;
  let totalPaid = Math.min(purePrincipal, Math.max(0, oneTimeExtra));
  let months = 0;

  const now = new Date();
  const yearlyMap = new Map<
    number,
    { year: number; remainingBalance: number; interestPaid: number; principalPaid: number }
  >();

  const targetBalloon = Math.max(0, Math.min(schlussrate, startBalance));

  while (remaining > 0.01 && months < maxMonths) {
    months++;
    const interest = remaining * monthlyRate;
    let principal = effectiveMonthly - interest;

    if (targetBalloon > 0 && remaining - principal <= targetBalloon + 0.01) {
      totalInterest += interest;
      totalPaid += remaining + interest;
      const year = now.getFullYear() + Math.floor((now.getMonth() + months - 1) / 12);
      const prev = yearlyMap.get(year) || {
        year,
        remainingBalance: 0,
        interestPaid: 0,
        principalPaid: 0,
      };
      prev.interestPaid += interest;
      prev.principalPaid += remaining;
      prev.remainingBalance = 0;
      yearlyMap.set(year, prev);
      remaining = 0;
      break;
    }

    if (principal >= remaining) {
      principal = remaining;
      totalInterest += interest;
      totalPaid += principal + interest;
      remaining = 0;
    } else {
      remaining -= principal;
      totalInterest += interest;
      totalPaid += effectiveMonthly;
    }

    const year = now.getFullYear() + Math.floor((now.getMonth() + months - 1) / 12);
    const prev = yearlyMap.get(year) || {
      year,
      remainingBalance: remaining,
      interestPaid: 0,
      principalPaid: 0,
    };
    prev.interestPaid += interest;
    prev.principalPaid += principal;
    prev.remainingBalance = Math.max(0, remaining);
    yearlyMap.set(year, prev);
  }

  return {
    monthsRemaining: months,
    payoffDateIso: addMonthsToDate(now, months),
    totalInterestRemaining: totalInterest,
    totalPaidRemaining: totalPaid,
    firstMonthInterest,
    firstMonthPrincipal: Math.max(0, effectiveMonthly - firstMonthInterest),
    estimatedPrincipal: purePrincipal,
    isUnderpaying: false,
    hasSchedule: true,
    yearlySchedule: Array.from(yearlyMap.values()),
  };
}

export function simulateDebt(
  debt: Debt,
  oneTimeExtra = 0,
  monthlyExtra = 0,
): AmortizationSimulation {
  return simulateLoanAmortization({
    balance: debt.amount || 0,
    annualInterestRate: debt.interest_rate || 0,
    monthlyPayment: debt.monthly_payment || 0,
    schlussrate: debt.schlussrate || 0,
    interestIncluded: Boolean(debt.interest_included),
    oneTimeExtra,
    monthlyExtra,
  });
}

export function compareSondertilgung(
  debt: Debt,
  oneTimeExtra: number,
  monthlyExtra: number,
): SondertilgungComparison {
  const baseline = simulateDebt(debt, 0, 0);
  const accelerated = simulateDebt(debt, oneTimeExtra, monthlyExtra);

  const interestSaved = Math.max(
    0,
    baseline.totalInterestRemaining - accelerated.totalInterestRemaining,
  );
  const monthsSaved = Math.max(
    0,
    baseline.monthsRemaining - accelerated.monthsRemaining,
  );

  return {
    baseline,
    accelerated,
    interestSaved,
    monthsSaved,
  };
}

export function formatMonthsDuration(months: number): string {
  if (months <= 0) return '0 mo';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} mo`;
  if (m === 0) return `${y} yr`;
  return `${y} yr ${m} mo`;
}
