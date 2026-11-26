import useSWR from 'swr';
import { useAuth } from '@/context/AuthProvider';
import { getDebtBanksAction, getDebtsAction } from '@/actions/debts';
import { getExchangeRatesAction } from '@/actions/currency';
import { CurrencyConverter } from '@/utils/currency-math';
import { Debt, DEFAULT_GERMAN_BANKS } from '@/types/debt';
import { simulateDebt } from '@/utils/debt-math';

export function useDebts() {
  const { dataUid, hasFeature } = useAuth();
  const canViewDebts = hasFeature('debts');

  const { data, error, isLoading, mutate } = useSWR(
    dataUid && canViewDebts ? ['debts-data', dataUid] : null,
    async ([_, userId]) => {
      const [allDebts, rates, banks] = await Promise.all([
        getDebtsAction(userId),
        getExchangeRatesAction(),
        getDebtBanksAction(userId),
      ]);

      const converter = new CurrencyConverter(rates);

      const activeDebts = allDebts.filter((d) => d.status !== 'PAID_OFF');
      const paidOffDebts = allDebts.filter((d) => d.status === 'PAID_OFF');

      let totalDebtUsd = 0;
      let totalDebtEur = 0;
      let totalMonthlyPaymentEur = 0;
      let totalMonthlyInterestEur = 0;
      let totalMonthlyPrincipalEur = 0;
      let totalRemainingInterestEur = 0;
      let weightedRateSum = 0;

      let totalOriginalEur = 0;
      let totalPaidOffEur = 0;

      for (const debt of activeDebts) {
        const balUsd = converter.convert(debt.amount, debt.currency, 'USD');
        const balEur = converter.convert(debt.amount, debt.currency, 'EUR');
        totalDebtUsd += balUsd;
        totalDebtEur += balEur;

        if (debt.original_amount && debt.original_amount > 0) {
          const origEur = converter.convert(
            debt.original_amount,
            debt.currency,
            'EUR',
          );
          totalOriginalEur += origEur;
          totalPaidOffEur += Math.max(0, origEur - balEur);
        } else {
          totalOriginalEur += balEur;
        }

        if (debt.interest_rate && debt.interest_rate > 0) {
          weightedRateSum += balEur * debt.interest_rate;
        }

        const sim = simulateDebt(debt);
        const monthlyRateEur = converter.convert(
          debt.monthly_payment || 0,
          debt.currency,
          'EUR',
        );
        totalMonthlyPaymentEur += monthlyRateEur;
        totalMonthlyInterestEur += converter.convert(
          sim.firstMonthInterest,
          debt.currency,
          'EUR',
        );
        totalMonthlyPrincipalEur += converter.convert(
          sim.firstMonthPrincipal,
          debt.currency,
          'EUR',
        );
        if (sim.hasSchedule) {
          totalRemainingInterestEur += converter.convert(
            sim.totalInterestRemaining,
            debt.currency,
            'EUR',
          );
        }
      }

      for (const debt of paidOffDebts) {
        const settledAmt =
          debt.original_amount && debt.original_amount > 0
            ? debt.original_amount
            : debt.amount;
        const settledEur = converter.convert(settledAmt, debt.currency, 'EUR');
        totalOriginalEur += settledEur;
        totalPaidOffEur += settledEur;
      }

      const weightedAvgInterestRate =
        totalDebtEur > 0 ? weightedRateSum / totalDebtEur : 0;
      const overallPayoffPct =
        totalOriginalEur > 0 ? (totalPaidOffEur / totalOriginalEur) * 100 : 0;

      return {
        debts: activeDebts,
        paidOffDebts,
        allDebts,
        banks,
        rates,
        totalDebtUsd,
        totalDebtEur,
        totalOriginalEur,
        totalPaidOffEur,
        overallPayoffPct,
        totalMonthlyPaymentEur,
        totalMonthlyInterestEur,
        totalMonthlyPrincipalEur,
        totalRemainingInterestEur,
        weightedAvgInterestRate,
      };
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 60000,
    },
  );

  return {
    debts: data?.debts || ([] as Debt[]),
    paidOffDebts: data?.paidOffDebts || ([] as Debt[]),
    banks: data?.banks || DEFAULT_GERMAN_BANKS,
    totalDebtUsd: data?.totalDebtUsd ?? 0,
    totalDebtEur: data?.totalDebtEur ?? 0,
    totalOriginalEur: data?.totalOriginalEur ?? 0,
    totalPaidOffEur: data?.totalPaidOffEur ?? 0,
    overallPayoffPct: data?.overallPayoffPct ?? 0,
    totalMonthlyPaymentEur: data?.totalMonthlyPaymentEur ?? 0,
    totalMonthlyInterestEur: data?.totalMonthlyInterestEur ?? 0,
    totalMonthlyPrincipalEur: data?.totalMonthlyPrincipalEur ?? 0,
    totalRemainingInterestEur: data?.totalRemainingInterestEur ?? 0,
    weightedAvgInterestRate: data?.weightedAvgInterestRate ?? 0,
    isLoading,
    isError: error,
    mutate,
  };
}
