'use client';

import { useState, useRef, useMemo } from 'react';
import { useDebts } from '@/hooks/useDebts';
import { usePortfolio } from '@/hooks/usePortfolio';
import { useCurrencyConverter } from '@/hooks/useCurrencyConverter';
import { useAuth } from '@/context/AuthProvider';
import {
  addDebtAction,
  deleteDebtAction,
  saveDebtBanksAction,
  updateDebtAction,
} from '@/actions/debts';
import { Debt, DEBT_TYPE_LABELS, DebtType } from '@/types/debt';
import {
  compareSondertilgung,
  formatMonthsDuration,
  simulateDebt,
} from '@/utils/debt-math';
import { normalizeDecimalInput, parseLocaleNumber } from '@/utils/number-input';
import { euDateToIso, formatEuDateInput, isoToEuDate } from '@/utils/date-input';
import {
  FiPlus,
  FiTrash2,
  FiEdit2,
  FiPercent,
  FiCalendar,
  FiShield,
  FiLock,
  FiSliders,
  FiTrendingUp,
  FiHome,
  FiLayers,
  FiAlertTriangle,
  FiCheckCircle,
  FiRotateCcw,
} from 'react-icons/fi';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const formatCurrency = (val: number, currency: 'EUR' | 'USD' = 'EUR') =>
  new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);

const formatCompact = (val: number, currency: 'EUR' | 'USD' = 'EUR') =>
  new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(val);

type ActiveTab = 'loans' | 'paid_off' | 'simulator' | 'banks';

const EMPTY_FORM = {
  name: '',
  amount: '',
  currency: 'EUR' as 'EUR' | 'USD',
  bank: '',
  type: 'RATENKREDIT' as DebtType,
  original_amount: '',
  interest_rate: '',
  monthly_payment: '',
  payment_day: '',
  start_date: '',
  end_date: '',
  zinsbindung_end: '',
  schlussrate: '',
  sondertilgung_pct: '',
  interest_included: false,
  include_in_budget: false,
  budget_label: '',
  notes: '',
};

export default function DebtManager() {
  const { dataUid } = useAuth();
  const modalRef = useRef<HTMLDialogElement>(null);

  const {
    debts,
    paidOffDebts,
    banks,
    totalDebtEur,
    totalPaidOffEur,
    overallPayoffPct,
    totalMonthlyPaymentEur,
    totalMonthlyInterestEur,
    totalMonthlyPrincipalEur,
    totalRemainingInterestEur,
    weightedAvgInterestRate,
    isLoading,
    mutate,
  } = useDebts();
  const { portfolio, history } = usePortfolio();
  const { convert } = useCurrencyConverter();

  const [activeTab, setActiveTab] = useState<ActiveTab>('loans');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);

  // Simulator state
  const [simDebtId, setSimDebtId] = useState<string>('');
  const [oneTimeExtra, setOneTimeExtra] = useState<string>('5000');
  const [monthlyExtra, setMonthlyExtra] = useState<string>('0');

  // Bank manager state
  const [newBankName, setNewBankName] = useState('');
  const [savingBank, setSavingBank] = useState(false);

  // Portfolio metrics in EUR
  const portfolioEur = useMemo(() => {
    if (!portfolio) return 0;
    return (
      portfolio.totals?.total_value?.EUR ??
      convert(portfolio.total_value || 0, 'USD', 'EUR')
    );
  }, [portfolio, convert]);

  const portfolioPnlEur = useMemo(() => {
    if (!portfolio) return 0;
    return (
      portfolio.totals?.total_pnl?.EUR ??
      convert(portfolio.total_pnl || 0, 'USD', 'EUR')
    );
  }, [portfolio, convert]);

  // Estimate average monthly portfolio gain from history span (fallback: 12 months)
  const monthlyPortfolioGainEur = useMemo(() => {
    if (!history || history.length < 2) {
      return portfolioPnlEur / 12;
    }
    const first = history[0];
    const last = history[history.length - 1];
    const firstTime = new Date(first.date).getTime();
    const lastTime = new Date(last.date).getTime();
    const monthsSpan = Math.max(1, (lastTime - firstTime) / (1000 * 60 * 60 * 24 * 30.44));
    const gainUsd = (last.total_market_value || 0) - (first.total_market_value || 0);
    return convert(gainUsd / monthsSpan, 'USD', 'EUR');
  }, [history, portfolioPnlEur, convert]);

  const netWorthEur = portfolioEur - totalDebtEur;
  const portfolioToDebtPct =
    totalDebtEur > 0 ? (portfolioEur / totalDebtEur) * 100 : 0;

  const principalSharePct =
    totalMonthlyPaymentEur > 0
      ? Math.min(100, (totalMonthlyPrincipalEur / totalMonthlyPaymentEur) * 100)
      : 0;

  // Highest interest loan (Avalanche recommendation)
  const highestRateDebt = useMemo(() => {
    const withRates = debts.filter((d) => (d.interest_rate || 0) > 0 && d.amount > 0);
    if (withRates.length === 0) return null;
    return [...withRates].sort(
      (a, b) => (b.interest_rate || 0) - (a.interest_rate || 0),
    )[0];
  }, [debts]);

  // Selected loan for Sondertilgung simulator
  const selectedSimDebt = useMemo(() => {
    if (debts.length === 0) return null;
    const found = debts.find((d) => d.id === simDebtId);
    return found || highestRateDebt || debts[0];
  }, [debts, simDebtId, highestRateDebt]);

  const simComparison = useMemo(() => {
    if (!selectedSimDebt) return null;
    return compareSondertilgung(
      selectedSimDebt,
      Math.max(0, Number(oneTimeExtra) || 0),
      Math.max(0, Number(monthlyExtra) || 0),
    );
  }, [selectedSimDebt, oneTimeExtra, monthlyExtra]);

  const simChartData = useMemo(() => {
    if (!simComparison) return [];
    const years = new Set<number>();
    simComparison.baseline.yearlySchedule.forEach((s) => years.add(s.year));
    simComparison.accelerated.yearlySchedule.forEach((s) => years.add(s.year));

    const baseMap = new Map(
      simComparison.baseline.yearlySchedule.map((s) => [s.year, s.remainingBalance]),
    );
    const accMap = new Map(
      simComparison.accelerated.yearlySchedule.map((s) => [s.year, s.remainingBalance]),
    );

    return Array.from(years)
      .sort((a, b) => a - b)
      .map((year) => ({
        year: String(year),
        Baseline: Math.round(baseMap.get(year) ?? 0),
        Accelerated: Math.round(accMap.get(year) ?? 0),
      }));
  }, [simComparison]);

  // Bank breakdown
  const bankBreakdown = useMemo(() => {
    const map = new Map<string, { bank: string; totalEur: number; count: number; monthlyEur: number }>();
    for (const d of debts) {
      const key = d.bank?.trim() || 'Unspecified';
      const cur = map.get(key) || { bank: key, totalEur: 0, count: 0, monthlyEur: 0 };
      cur.totalEur += convert(d.amount, d.currency, 'EUR');
      cur.monthlyEur += convert(d.monthly_payment || 0, d.currency, 'EUR');
      cur.count += 1;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalEur - a.totalEur);
  }, [debts, convert]);

  const handleOpenModal = (debt?: Debt) => {
    if (debt) {
      setEditingId(debt.id);
      setFormData({
        name: debt.name || '',
        amount: debt.amount?.toString() || '',
        currency: debt.currency || 'EUR',
        bank: debt.bank || '',
        type: debt.type || 'RATENKREDIT',
        original_amount: debt.original_amount ? debt.original_amount.toString() : '',
        interest_rate:
          debt.interest_rate !== undefined ? debt.interest_rate.toString() : '',
        monthly_payment: debt.monthly_payment ? debt.monthly_payment.toString() : '',
        payment_day: debt.payment_day ? debt.payment_day.toString() : '',
        start_date: debt.start_date || '',
        end_date: debt.end_date || '',
        zinsbindung_end: isoToEuDate(debt.zinsbindung_end),
        schlussrate: debt.schlussrate ? debt.schlussrate.toString() : '',
        sondertilgung_pct: debt.sondertilgung_pct
          ? debt.sondertilgung_pct.toString()
          : '',
        interest_included: Boolean(debt.interest_included),
        include_in_budget: Boolean(debt.include_in_budget),
        budget_label: debt.budget_label || '',
        notes: debt.notes || '',
      });
    } else {
      setEditingId(null);
      setFormData({ ...EMPTY_FORM, bank: banks[0] || '' });
    }
    modalRef.current?.showModal();
  };

  const handleCloseModal = () => {
    modalRef.current?.close();
    setEditingId(null);
    setFormData(EMPTY_FORM);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataUid) return;
    setIsSubmitting(true);

    const payload: Omit<Debt, 'id' | 'created_at'> = {
      name: formData.name.trim(),
      amount: parseLocaleNumber(formData.amount),
      currency: formData.currency,
      bank: formData.bank.trim(),
      type: formData.type,
      original_amount: formData.original_amount
        ? parseLocaleNumber(formData.original_amount)
        : 0,
      interest_rate: formData.interest_rate
        ? parseLocaleNumber(formData.interest_rate)
        : 0,
      monthly_payment: formData.monthly_payment
        ? parseLocaleNumber(formData.monthly_payment)
        : 0,
      payment_day: formData.payment_day ? Number(formData.payment_day) : undefined,
      start_date: formData.start_date || '',
      end_date: formData.end_date || '',
      zinsbindung_end: euDateToIso(formData.zinsbindung_end),
      schlussrate: formData.schlussrate
        ? parseLocaleNumber(formData.schlussrate)
        : 0,
      sondertilgung_pct: formData.sondertilgung_pct
        ? parseLocaleNumber(formData.sondertilgung_pct)
        : 0,
      interest_included: formData.interest_included,
      include_in_budget: formData.include_in_budget,
      budget_label: formData.budget_label.trim(),
      notes: formData.notes.trim(),
    };

    const res = editingId
      ? await updateDebtAction(dataUid, editingId, payload)
      : await addDebtAction(dataUid, payload);

    if (res.success) {
      await mutate();
      handleCloseModal();
    } else {
      alert('Error: ' + res.message);
    }
    setIsSubmitting(false);
  };

  const handleToggleBudgetLink = async (debt: Debt) => {
    if (!dataUid) return;
    const nextVal = !debt.include_in_budget;
    await updateDebtAction(dataUid, debt.id, { include_in_budget: nextVal });
    mutate();
  };

  const handleDelete = async (id: string) => {
    if (!dataUid || !confirm('Are you sure you want to permanently delete this debt?')) return;
    await deleteDebtAction(dataUid, id);
    mutate();
  };

  const handleMarkPaidOff = async (debt: Debt) => {
    if (
      !dataUid ||
      !confirm(
        `Mark "${debt.name}" as Paid Off?\n\nIt will move to the Paid Off archive so your payoff progress is preserved, and stop syncing to Monthly Budget.`,
      )
    ) {
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    await updateDebtAction(dataUid, debt.id, {
      status: 'PAID_OFF',
      paid_off_date: todayIso,
      original_amount:
        debt.original_amount && debt.original_amount > 0
          ? debt.original_amount
          : debt.amount,
      amount: 0,
      include_in_budget: false,
    });
    mutate();
  };

  const handleReopenDebt = async (debt: Debt) => {
    if (!dataUid) return;
    await updateDebtAction(dataUid, debt.id, {
      status: 'ACTIVE',
      paid_off_date: '',
    });
    mutate();
  };

  const handleAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataUid || !newBankName.trim()) return;
    setSavingBank(true);
    const updated = [...banks, newBankName.trim()];
    await saveDebtBanksAction(dataUid, updated);
    setNewBankName('');
    await mutate();
    setSavingBank(false);
  };

  const handleRemoveBank = async (bankToRemove: string) => {
    if (!dataUid) return;
    setSavingBank(true);
    const updated = banks.filter((b) => b !== bankToRemove);
    await saveDebtBanksAction(dataUid, updated);
    await mutate();
    setSavingBank(false);
  };

  if (isLoading) return <div className="skeleton h-96 w-full" />;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Debts &amp; Loans</h1>
          <p className="text-sm text-base-content/60">
            Restschuld, Sollzins, Tilgung, Sondertilgung simulator &amp; budget bridge
          </p>
        </div>
        <button
          onClick={() => handleOpenModal()}
          className="btn btn-primary btn-sm sm:btn-md gap-2"
        >
          <FiPlus className="h-4 w-4" />
          Add Loan / Debt
        </button>
      </div>

      {/* KPI Cockpit */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Total Debt & Coverage */}
        <div className="rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-4 flex flex-col justify-between gap-2 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider opacity-60">
            <span>Total Restschuld</span>
            <FiHome className="h-4 w-4 text-error" />
          </div>
          <div className="text-2xl font-extrabold text-error tracking-tight">
            {formatCurrency(totalDebtEur, 'EUR')}
          </div>
          <div className="text-xs opacity-80 flex items-center justify-between">
            <span>Paid Off So Far:</span>
            <span className="font-bold text-success">
              +{formatCompact(totalPaidOffEur, 'EUR')} ({overallPayoffPct.toFixed(1)}%)
            </span>
          </div>
          <div className="text-[11px] opacity-60 flex items-center justify-between">
            <span>Portfolio / Debt:</span>
            <span className="font-semibold text-primary">
              {portfolioToDebtPct.toFixed(1)}% · NW {formatCompact(netWorthEur, 'EUR')}
            </span>
          </div>
        </div>

        {/* Monthly Rate Split (Tilgung vs Zinsen) */}
        <div className="rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-4 flex flex-col justify-between gap-2 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider opacity-60">
            <span>Monthly Rate</span>
            <FiCalendar className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight">
            {formatCurrency(totalMonthlyPaymentEur, 'EUR')}
            <span className="text-xs font-normal opacity-50"> /mo</span>
          </div>
          <div className="w-full h-2 rounded-full bg-error/30 overflow-hidden">
            <div
              className="h-full bg-success transition-all"
              style={{ width: `${principalSharePct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-success font-semibold">
              Tilgung: {formatCompact(totalMonthlyPrincipalEur, 'EUR')}
            </span>
            <span className="text-error font-semibold">
              Zinsen: {formatCompact(totalMonthlyInterestEur, 'EUR')}
            </span>
          </div>
        </div>

        {/* Weighted Avg Rate & Total Remaining Interest */}
        <div className="rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-4 flex flex-col justify-between gap-2 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider opacity-60">
            <span>Avg Sollzins</span>
            <FiPercent className="h-4 w-4 text-warning" />
          </div>
          <div className="text-2xl font-extrabold text-warning tracking-tight">
            {weightedAvgInterestRate.toFixed(2)}%
            <span className="text-xs font-normal opacity-50"> p.a.</span>
          </div>
          <div className="text-xs opacity-70 flex items-center justify-between">
            <span>Total Rem. Interest:</span>
            <span className="font-bold text-error">
              {formatCompact(totalRemainingInterestEur, 'EUR')}
            </span>
          </div>
          <div className="text-[11px] opacity-55">
            {debts.filter((d) => d.include_in_budget).length} of {debts.length} synced to Monthly Budget
          </div>
        </div>

        {/* Portfolio Monthly Return vs Interest Cost */}
        <div className="rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-4 flex flex-col justify-between gap-2 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider opacity-60">
            <span>Portfolio vs Interest</span>
            <FiTrendingUp className="h-4 w-4 text-info" />
          </div>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-2xl font-extrabold tracking-tight ${
                monthlyPortfolioGainEur >= totalMonthlyInterestEur
                  ? 'text-success'
                  : 'text-warning'
              }`}
            >
              {formatCompact(monthlyPortfolioGainEur, 'EUR')}
            </span>
            <span className="text-xs opacity-50">/mo avg gain</span>
          </div>
          <div className="text-xs opacity-70 flex items-center justify-between">
            <span>Interest Cost:</span>
            <span className="font-bold text-error">
              −{formatCompact(totalMonthlyInterestEur, 'EUR')}/mo
            </span>
          </div>
          <div className="text-[11px] opacity-55">
            {monthlyPortfolioGainEur >= totalMonthlyInterestEur
              ? 'Portfolio growth exceeds monthly interest'
              : `Gap: ${formatCompact(totalMonthlyInterestEur - monthlyPortfolioGainEur, 'EUR')}/mo`}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs tabs-boxed bg-base-200/60 p-1 w-fit flex-wrap">
        <button
          type="button"
          className={`tab tab-sm gap-1.5 ${activeTab === 'loans' ? 'tab-active font-bold' : ''}`}
          onClick={() => setActiveTab('loans')}
        >
          <FiLayers className="h-3.5 w-3.5" />
          Active ({debts.length})
        </button>
        <button
          type="button"
          className={`tab tab-sm gap-1.5 ${activeTab === 'paid_off' ? 'tab-active font-bold' : ''}`}
          onClick={() => setActiveTab('paid_off')}
        >
          <FiCheckCircle className="h-3.5 w-3.5 text-success" />
          Paid Off ({paidOffDebts.length})
        </button>
        <button
          type="button"
          className={`tab tab-sm gap-1.5 ${activeTab === 'simulator' ? 'tab-active font-bold' : ''}`}
          onClick={() => setActiveTab('simulator')}
        >
          <FiSliders className="h-3.5 w-3.5" />
          Sondertilgung Simulator
        </button>
        <button
          type="button"
          className={`tab tab-sm gap-1.5 ${activeTab === 'banks' ? 'tab-active font-bold' : ''}`}
          onClick={() => setActiveTab('banks')}
        >
          <FiHome className="h-3.5 w-3.5" />
          Banks ({banks.length})
        </button>
      </div>

      {/* TAB 1: LOANS LIST */}
      {activeTab === 'loans' && (
        <div className="space-y-4">
          {debts.length === 0 ? (
            <div className="rounded-2xl border border-base-content/10 bg-base-100/50 p-10 text-center text-base-content/50">
              No loans or debts recorded yet. Click &quot;Add Loan / Debt&quot; to get started.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {debts.map((debt) => {
                const sim = simulateDebt(debt);
                const original = debt.original_amount || 0;
                const paidPct =
                  original > 0
                    ? Math.max(0, Math.min(100, ((original - debt.amount) / original) * 100))
                    : null;

                return (
                  <div
                    key={debt.id}
                    className="rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-5 flex flex-col gap-3 shadow-sm hover:border-primary/30 transition-colors"
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-bold">{debt.name}</h3>
                          {debt.bank && (
                            <span className="badge badge-sm badge-outline">
                              {debt.bank}
                            </span>
                          )}
                          {debt.type && (
                            <span className="badge badge-sm badge-ghost">
                              {DEBT_TYPE_LABELS[debt.type]}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs opacity-65">
                          {debt.payment_day && (
                            <span>Abbuchung: {debt.payment_day}. des Monats</span>
                          )}
                          {debt.zinsbindung_end && (
                            <span>· Zinsbindung bis {isoToEuDate(debt.zinsbindung_end)}</span>
                          )}
                          {debt.schlussrate ? (
                            <span className="badge badge-warning badge-xs">
                              Schlussrate: {formatCompact(debt.schlussrate, debt.currency)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleBudgetLink(debt)}
                          className={`btn btn-xs gap-1 ${
                            debt.include_in_budget
                              ? 'btn-success btn-outline'
                              : 'btn-ghost opacity-60'
                          }`}
                          title={
                            debt.include_in_budget
                              ? 'Synced to Monthly Budget (visible to Melisa)'
                              : 'Private (hidden from Monthly Budget)'
                          }
                        >
                          {debt.include_in_budget ? (
                            <>
                              <FiShield className="h-3 w-3" /> Budget
                            </>
                          ) : (
                            <>
                              <FiLock className="h-3 w-3" /> Private
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMarkPaidOff(debt)}
                          className="btn btn-ghost btn-xs btn-square text-success"
                          title="Mark as Paid Off (archive)"
                        >
                          <FiCheckCircle className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleOpenModal(debt)}
                          className="btn btn-ghost btn-xs btn-square"
                          title="Edit"
                        >
                          <FiEdit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(debt.id)}
                          className="btn btn-ghost btn-xs btn-square text-error"
                          title="Delete"
                        >
                          <FiTrash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Main Numbers */}
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-base-200/40 p-3">
                      <div>
                        <div className="text-[11px] opacity-60 flex items-center gap-1">
                          <span>{debt.interest_included ? 'Total (incl. Int.)' : 'Restschuld'}</span>
                        </div>
                        <div className="font-bold font-mono text-base text-error">
                          {formatCurrency(debt.amount, debt.currency)}
                        </div>
                        {debt.interest_included && sim.estimatedPrincipal > 0 && (
                          <div className="text-[10px] opacity-60 font-mono">
                            Est. Net: {formatCompact(sim.estimatedPrincipal, debt.currency)}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-[11px] opacity-60">Rate / mo</div>
                        <div className="font-bold font-mono text-base">
                          {debt.monthly_payment
                            ? formatCurrency(debt.monthly_payment, debt.currency)
                            : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] opacity-60">Sollzins</div>
                        <div className="font-bold font-mono text-base text-warning">
                          {debt.interest_rate !== undefined && debt.interest_rate > 0
                            ? `${debt.interest_rate.toFixed(2)}%`
                            : '0.00%'}
                        </div>
                      </div>
                    </div>

                    {/* Progress bar if original_amount set */}
                    {paidPct !== null && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] opacity-65">
                          <span>Paid off: {paidPct.toFixed(1)}%</span>
                          <span>
                            Original: {formatCompact(original, debt.currency)}
                          </span>
                        </div>
                        <progress
                          className="progress progress-success w-full h-1.5"
                          value={paidPct}
                          max={100}
                        />
                      </div>
                    )}

                    {/* Amortization Footer */}
                    {sim.isUnderpaying ? (
                      <div className="text-xs text-error flex items-center gap-1.5">
                        <FiAlertTriangle className="h-3.5 w-3.5" />
                        Monthly payment does not cover monthly interest (
                        {formatCurrency(sim.firstMonthInterest, debt.currency)}).
                      </div>
                    ) : sim.hasSchedule ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-base-content/5">
                        <div className="flex items-center gap-3">
                          <span className="text-success">
                            Tilgung:{' '}
                            <strong>
                              {formatCurrency(sim.firstMonthPrincipal, debt.currency)}
                            </strong>
                          </span>
                          <span className="text-error">
                            Zinsen:{' '}
                            <strong>
                              {formatCurrency(sim.firstMonthInterest, debt.currency)}
                            </strong>
                          </span>
                        </div>
                        <div className="opacity-70">
                          {formatMonthsDuration(sim.monthsRemaining)} left
                          {sim.payoffDateIso ? ` (${sim.payoffDateIso})` : ''} · Rem.
                          Int:{' '}
                          <strong>
                            {formatCompact(sim.totalInterestRemaining, debt.currency)}
                          </strong>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs opacity-50 pt-1">
                        Add Monthly Rate &amp; Interest Rate to unlock payoff &amp;
                        interest schedule.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: PAID OFF ARCHIVE */}
      {activeTab === 'paid_off' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-success/20 bg-success/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-success">
                Total Debt Eliminated (Active + Paid Off)
              </div>
              <div className="text-2xl font-extrabold text-success font-mono mt-0.5">
                {formatCurrency(totalPaidOffEur, 'EUR')}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs opacity-70">Overall Payoff Progress</div>
              <div className="text-xl font-extrabold font-mono">
                {overallPayoffPct.toFixed(1)}%
              </div>
            </div>
          </div>

          {paidOffDebts.length === 0 ? (
            <div className="rounded-2xl border border-base-content/10 bg-base-100/50 p-10 text-center text-sm text-base-content/60">
              No paid-off loans archived yet. When you finish a loan, click the green checkmark on its card to archive it here!
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {paidOffDebts.map((debt) => {
                const settledAmt =
                  debt.original_amount && debt.original_amount > 0
                    ? debt.original_amount
                    : debt.amount;
                return (
                  <div
                    key={debt.id}
                    className="rounded-2xl border border-success/20 bg-base-100/60 p-5 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-base truncate">
                          {debt.name}
                        </span>
                        <span className="badge badge-success badge-xs gap-1">
                          <FiCheckCircle className="h-2.5 w-2.5" />
                          Paid Off
                        </span>
                        {debt.bank && (
                          <span className="badge badge-outline badge-xs">
                            {debt.bank}
                          </span>
                        )}
                      </div>
                      <div className="text-xs opacity-65 flex flex-wrap gap-2">
                        <span>
                          Paid off:{' '}
                          <strong className="text-success font-mono">
                            {formatCurrency(settledAmt, debt.currency)}
                          </strong>
                        </span>
                        {debt.paid_off_date && (
                          <span>· {isoToEuDate(debt.paid_off_date)}</span>
                        )}
                        {debt.interest_rate ? (
                          <span>· {debt.interest_rate.toFixed(2)}% p.a.</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleReopenDebt(debt)}
                        className="btn btn-ghost btn-xs gap-1"
                        title="Move back to Active"
                      >
                        <FiRotateCcw className="h-3.5 w-3.5" />
                        Reopen
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(debt.id)}
                        className="btn btn-ghost btn-xs btn-square text-error"
                        title="Permanently delete"
                      >
                        <FiTrash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SONDERTILGUNG SIMULATOR */}
      {activeTab === 'simulator' && (
        <div className="rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-6 space-y-6">
          {!selectedSimDebt ? (
            <p className="text-sm opacity-60">Add a loan first to run simulations.</p>
          ) : (
            <>
              {highestRateDebt && (
                <div className="alert bg-primary/10 border border-primary/20 text-sm">
                  <FiTrendingUp className="h-5 w-5 text-primary shrink-0" />
                  <span>
                    <strong>Avalanche Tip:</strong> Your highest interest loan is{' '}
                    <strong>{highestRateDebt.name}</strong> (
                    {highestRateDebt.interest_rate?.toFixed(2)}% p.a.). Extra
                    payments (Sondertilgung) here yield the highest guaranteed return!
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="form-control">
                  <label className="label py-1">
                    <span className="label-text text-xs font-semibold">
                      Select Loan
                    </span>
                  </label>
                  <select
                    className="select select-bordered select-sm"
                    value={selectedSimDebt.id}
                    onChange={(e) => setSimDebtId(e.target.value)}
                  >
                    {debts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.interest_rate || 0}% ·{' '}
                        {formatCompact(d.amount, d.currency)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-control">
                  <label className="label py-1">
                    <span className="label-text text-xs font-semibold">
                      One-Time Sondertilgung ({selectedSimDebt.currency})
                    </span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="input input-bordered input-sm"
                    value={oneTimeExtra}
                    onChange={(e) =>
                      setOneTimeExtra(normalizeDecimalInput(e.target.value))
                    }
                  />
                </div>

                <div className="form-control">
                  <label className="label py-1">
                    <span className="label-text text-xs font-semibold">
                      Extra Monthly Payment (+{selectedSimDebt.currency}/mo)
                    </span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="input input-bordered input-sm"
                    value={monthlyExtra}
                    onChange={(e) =>
                      setMonthlyExtra(normalizeDecimalInput(e.target.value))
                    }
                  />
                </div>
              </div>

              {simComparison && simComparison.baseline.hasSchedule ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="rounded-xl bg-success/10 border border-success/20 p-4">
                      <div className="text-xs opacity-70">Interest Saved</div>
                      <div className="text-2xl font-extrabold text-success">
                        {formatCurrency(
                          simComparison.interestSaved,
                          selectedSimDebt.currency,
                        )}
                      </div>
                      <div className="text-xs opacity-60 mt-1">
                        {formatCompact(
                          simComparison.baseline.totalInterestRemaining,
                          selectedSimDebt.currency,
                        )}{' '}
                        →{' '}
                        {formatCompact(
                          simComparison.accelerated.totalInterestRemaining,
                          selectedSimDebt.currency,
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl bg-primary/10 border border-primary/20 p-4">
                      <div className="text-xs opacity-70">Time Saved</div>
                      <div className="text-2xl font-extrabold text-primary">
                        {formatMonthsDuration(simComparison.monthsSaved)}
                      </div>
                      <div className="text-xs opacity-60 mt-1">
                        {formatMonthsDuration(simComparison.baseline.monthsRemaining)}{' '}
                        →{' '}
                        {formatMonthsDuration(
                          simComparison.accelerated.monthsRemaining,
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl bg-base-200/60 border border-base-content/10 p-4">
                      <div className="text-xs opacity-70">New Payoff Date</div>
                      <div className="text-2xl font-extrabold">
                        {simComparison.accelerated.payoffDateIso || '—'}
                      </div>
                      <div className="text-xs opacity-60 mt-1">
                        Baseline: {simComparison.baseline.payoffDateIso || '—'}
                      </div>
                    </div>
                  </div>

                  {simChartData.length > 0 && (
                    <div className="h-72 w-full pt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={simChartData}>
                          <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                          <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                          <YAxis
                            tick={{ fontSize: 11 }}
                            tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                          />
                          <Tooltip
                            formatter={(val: any) =>
                              formatCompact(Number(val), selectedSimDebt.currency)
                            }
                          />
                          <Area
                            type="monotone"
                            dataKey="Baseline"
                            stroke="#ef4444"
                            fill="#ef4444"
                            fillOpacity={0.15}
                            strokeWidth={2}
                          />
                          <Area
                            type="monotone"
                            dataKey="Accelerated"
                            stroke="#10b981"
                            fill="#10b981"
                            fillOpacity={0.25}
                            strokeWidth={2}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </>
              ) : (
                <div className="alert alert-warning text-sm">
                  Please set a Monthly Rate and Interest Rate on{' '}
                  <strong>{selectedSimDebt.name}</strong> to simulate Sondertilgung.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: BANKS MANAGER */}
      {activeTab === 'banks' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-5 space-y-4">
            <h3 className="text-lg font-bold">Debt by Bank</h3>
            {bankBreakdown.length === 0 ? (
              <p className="text-sm opacity-60">No debts assigned to banks yet.</p>
            ) : (
              <div className="space-y-2.5">
                {bankBreakdown.map((b) => (
                  <div
                    key={b.bank}
                    className="flex items-center justify-between rounded-xl bg-base-200/40 px-4 py-3"
                  >
                    <div>
                      <div className="font-semibold">{b.bank}</div>
                      <div className="text-xs opacity-60">
                        {b.count} loan(s) · {formatCurrency(b.monthlyEur, 'EUR')}/mo
                      </div>
                    </div>
                    <div className="font-mono font-bold text-error">
                      {formatCurrency(b.totalEur, 'EUR')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-5 space-y-4">
            <h3 className="text-lg font-bold">Manage Bank List</h3>
            <form onSubmit={handleAddBank} className="flex gap-2">
              <input
                type="text"
                placeholder="e.g. Sparda-Bank, BMW Bank..."
                className="input input-bordered input-sm flex-1"
                value={newBankName}
                onChange={(e) => setNewBankName(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={savingBank || !newBankName.trim()}
              >
                Add
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {banks.map((bank) => (
                <span
                  key={bank}
                  className="badge badge-lg badge-outline gap-2 py-3 px-3"
                >
                  {bank}
                  <button
                    type="button"
                    className="text-error hover:opacity-80"
                    onClick={() => handleRemoveBank(bank)}
                    disabled={savingBank}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT DEBT MODAL */}
      <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box max-w-2xl border border-base-content/10">
          <h3 className="text-lg font-bold mb-4">
            {editingId ? 'Edit Loan / Debt' : 'Add Loan / Debt'}
          </h3>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Loan Name *</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ev Kredi 1"
                  className="input input-bordered input-sm"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, name: e.target.value }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Bank</span>
                </label>
                <select
                  className="select select-bordered select-sm"
                  value={formData.bank}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, bank: e.target.value }))
                  }
                >
                  <option value="">Select bank...</option>
                  {banks.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Type</span>
                </label>
                <select
                  className="select select-bordered select-sm"
                  value={formData.type}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, type: e.target.value as DebtType }))
                  }
                >
                  {(Object.keys(DEBT_TYPE_LABELS) as DebtType[]).map((t) => (
                    <option key={t} value={t}>
                      {DEBT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Restschuld (Current Balance) *
                  </span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="155351.84"
                  className="input input-bordered input-sm"
                  value={formData.amount}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      amount: normalizeDecimalInput(e.target.value),
                    }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Currency</span>
                </label>
                <select
                  className="select select-bordered select-sm"
                  value={formData.currency}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      currency: e.target.value as 'EUR' | 'USD',
                    }))
                  }
                >
                  <option value="EUR">EUR (€)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Original Amount
                  </span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="180000"
                  className="input input-bordered input-sm"
                  value={formData.original_amount}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      original_amount: normalizeDecimalInput(e.target.value),
                    }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Sollzins (% p.a.)
                  </span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="3.65"
                  className="input input-bordered input-sm"
                  value={formData.interest_rate}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      interest_rate: normalizeDecimalInput(e.target.value),
                    }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Monthly Rate
                  </span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="870.57"
                  className="input input-bordered input-sm"
                  value={formData.monthly_payment}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      monthly_payment: normalizeDecimalInput(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Abbuchungstag (1-31)
                  </span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  placeholder="1"
                  className="input input-bordered input-sm"
                  value={formData.payment_day}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, payment_day: e.target.value }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Schlussrate (Balloon)
                  </span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  className="input input-bordered input-sm"
                  value={formData.schlussrate}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      schlussrate: normalizeDecimalInput(e.target.value),
                    }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Zinsbindung Ende (DD.MM.YYYY)
                  </span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="31.12.2035"
                  maxLength={10}
                  className="input input-bordered input-sm font-mono"
                  value={formData.zinsbindung_end}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      zinsbindung_end: formatEuDateInput(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            {/* Interest Already Included Toggle */}
            <label className="flex items-center justify-between rounded-xl border border-base-content/10 bg-base-200/40 px-4 py-3 cursor-pointer">
              <div>
                <div className="text-sm font-semibold">
                  Balance already includes interest (Gesamtrückzahlung)
                </div>
                <div className="text-xs opacity-60">
                  Enable if your bank only shows total remaining payments (principal + future interest). We will reverse-calculate net principal &amp; interest automatically.
                </div>
              </div>
              <input
                type="checkbox"
                className="toggle toggle-warning toggle-sm"
                checked={formData.interest_included}
                onChange={(e) =>
                  setFormData((p) => ({
                    ...p,
                    interest_included: e.target.checked,
                  }))
                }
              />
            </label>

            {/* Privacy Bridge Toggle */}
            <label className="flex items-center justify-between rounded-xl border border-base-content/10 bg-base-200/40 px-4 py-3 cursor-pointer">
              <div>
                <div className="text-sm font-semibold">
                  Include in Monthly Budget
                </div>
                <div className="text-xs opacity-60">
                  Sync only the monthly payment into the shared Monthly Budget tab. Keep OFF for private debts.
                </div>
              </div>
              <input
                type="checkbox"
                className="toggle toggle-success toggle-sm"
                checked={formData.include_in_budget}
                onChange={(e) =>
                  setFormData((p) => ({ ...p, include_in_budget: e.target.checked }))
                }
              />
            </label>

            <div className="modal-action pt-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleCloseModal}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={isSubmitting}
              >
                {isSubmitting && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                {editingId ? 'Update Loan' : 'Save Loan'}
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={handleCloseModal}>close</button>
        </form>
      </dialog>
    </div>
  );
}
