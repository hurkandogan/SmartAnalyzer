'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthProvider';
import { usePortfolio } from '@/hooks/usePortfolio';
import { useCurrencyConverter } from '@/hooks/useCurrencyConverter';
import {
  cleanupRemovedTemplateFromMonthsAction,
  getBudgetConfigAction,
  getBudgetPublicDebtsAction,
  getBudgetYearSummaryAction,
  getOrInitMonthBudgetAction,
  saveBudgetConfigAction,
  saveMonthBudgetAction,
  syncFutureMonthsWithTemplatesAction,
  syncMonthWithTemplatesAction,
} from '@/actions/budget';
import {
  addMonthsToMonthKey,
  BUDGET_CATEGORY_COLORS,
  BUDGET_CATEGORY_LABELS,
  BUDGET_FREQUENCY_LABELS,
  BudgetCategory,
  BudgetConfig,
  BudgetExpenseTemplate,
  BudgetFrequency,
  BudgetIncomeTemplate,
  BudgetPriceStep,
  BudgetSavingsAccount,
  formatMonthKey,
  formatMonthKeyShort,
  getMonthDiffInclusive,
  getMonthRange,
  MONTH_NAMES,
  MONTH_SHORT,
  MonthlyBudgetLineItem,
  MonthlyBudgetRecord,
  MonthlyIncomeItem,
  MonthlySummaryItem,
  parseMonthKey,
} from '@/types/budget';
import { normalizeDecimalInput, parseLocaleNumber } from '@/utils/number-input';
import {
  FiChevronLeft,
  FiChevronRight,
  FiPlus,
  FiEdit2,
  FiTrash2,
  FiRefreshCw,
  FiCheck,
  FiBarChart2,
  FiSettings,
  FiList,
  FiArrowDownLeft,
  FiSliders,
  FiSearch,
} from 'react-icons/fi';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const formatEur = (val: number) =>
  new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);

const formatCompactEur = (val: number) =>
  new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(val);

type BudgetTab = 'monthly' | 'templates' | 'yearly';
type SortMode = 'unpaid_first' | 'payment_day' | 'amount_desc';

export default function BudgetManager() {
  const { dataUid } = useAuth();
  const { portfolio } = usePortfolio();
  const { convert } = useCurrencyConverter();

  const now = new Date();
  const currentYear = now.getFullYear();
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() =>
    formatMonthKey(currentYear, now.getMonth()),
  );
  const { year: selectedYear, monthIndex0: selectedMonthIdx } =
    parseMonthKey(selectedMonthKey);

  const [activeTab, setActiveTab] = useState<BudgetTab>('monthly');
  const [sortMode, setSortMode] = useState<SortMode>('amount_desc');
  const [templateSearch, setTemplateSearch] = useState('');

  const [config, setConfig] = useState<BudgetConfig | null>(null);
  const [monthRecord, setMonthRecord] = useState<MonthlyBudgetRecord | null>(null);
  const [yearSummary, setYearSummary] = useState<MonthlySummaryItem[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([
    currentYear,
    currentYear + 1,
  ]);
  const [categoryTotals, setCategoryTotals] = useState<Record<string, number>>({});
  const [publicDebts, setPublicDebts] = useState<
    { id: string; name: string; amount: number; currency: 'EUR' | 'USD' }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modals
  const extraModalRef = useRef<HTMLDialogElement>(null);
  const editItemModalRef = useRef<HTMLDialogElement>(null);
  const incomeModalRef = useRef<HTMLDialogElement>(null);
  const tplModalRef = useRef<HTMLDialogElement>(null);
  const confirmModalRef = useRef<HTMLDialogElement>(null);

  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);

  const requestConfirm = (
    title: string,
    message: string,
    onConfirm: () => Promise<void>,
  ) => {
    setConfirmState({ title, message, onConfirm });
    confirmModalRef.current?.showModal();
  };

  const handleConfirmDelete = async () => {
    if (!confirmState || confirming) return;
    setConfirming(true);
    try {
      await confirmState.onConfirm();
      confirmModalRef.current?.close();
      setConfirmState(null);
    } finally {
      setConfirming(false);
    }
  };

  // Add Extra / Refund state
  const [extraForm, setExtraForm] = useState({
    name: '',
    amount: '',
    isRefund: false,
    category: 'EXTRA' as BudgetCategory,
    paymentDay: '',
    paid: false,
  });

  // Edit Monthly Item state
  const [editingItem, setEditingItem] = useState<MonthlyBudgetLineItem | null>(null);
  const [editItemForm, setEditItemForm] = useState({
    name: '',
    amount: '',
    category: 'OTHER' as BudgetCategory,
    paymentDay: '',
    updateTemplateToo: false,
  });

  // Monthly Income edit state
  const [newMonthIncome, setNewMonthIncome] = useState({ name: '', amount: '' });

  // Template modals / forms
  const [newIncomeTpl, setNewIncomeTpl] = useState({ name: '', amount: '' });
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [expenseTplForm, setExpenseTplForm] = useState({
    name: '',
    amount: '',
    category: 'LIVING' as BudgetCategory,
    frequency: 'MONTHLY' as BudgetFrequency,
    startMonth: '1',
    paymentDay: '',
    startYearMonth: '',
    isLimited: false,
    durationMonths: '9',
    monthOverrides: {} as Record<string, string>,
    priceSteps: [] as { fromYearMonth: string; amount: string }[],
  });
  const [newSavingsForm, setNewSavingsForm] = useState({ name: '', amount: '' });

  // Live Metrixfolio portfolio value in EUR
  const portfolioEur = useMemo(() => {
    if (!portfolio) return 0;
    return (
      portfolio.totals?.total_value?.EUR ??
      convert(portfolio.total_value || 0, 'USD', 'EUR')
    );
  }, [portfolio, convert]);

  const handleActionError = useCallback((err: unknown, fallbackMsg: string) => {
    console.error(fallbackMsg, err);
    const msg = err instanceof Error ? err.message : String(err || '');
    const isSkew =
      msg.includes('Failed to find Server Action') ||
      msg.includes('Server Action') ||
      msg.includes('ChunkLoadError');
    if (isSkew && typeof window !== 'undefined') {
      const key = 'mf_budget_reload_ts';
      const last = Number(window.sessionStorage.getItem(key) || '0');
      if (Date.now() - last > 15000) {
        window.sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
        return;
      }
      setLoadError('App was updated. Please reload the page to sync the latest version.');
      return;
    }
    setLoadError(fallbackMsg);
  }, []);

  const loadYearAndConfig = useCallback(async () => {
    if (!dataUid) return;
    try {
      const [cfg, yr, pubDebts] = await Promise.all([
        getBudgetConfigAction(dataUid),
        getBudgetYearSummaryAction(dataUid, selectedYear),
        getBudgetPublicDebtsAction(dataUid),
      ]);
      setConfig(cfg);
      setYearSummary(yr.months);
      setCategoryTotals(yr.categoryTotals);
      setPublicDebts(pubDebts);
      if (yr.availableYears?.length) {
        setAvailableYears(yr.availableYears);
      }
    } catch (err) {
      handleActionError(err, 'Failed to load budget settings. Please retry.');
    }
  }, [dataUid, selectedYear, handleActionError]);

  const hasAutoAdvancedRef = useRef(false);
  const loadSeqRef = useRef(0);

  const loadMonth = useCallback(async () => {
    if (!dataUid) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError(null);
    let willAutoAdvance = false;
    try {
      const rec = await getOrInitMonthBudgetAction(dataUid, selectedMonthKey);
      if (seq !== loadSeqRef.current) return;

      const currentMonthKey = formatMonthKey(
        new Date().getFullYear(),
        new Date().getMonth(),
      );
      if (
        !hasAutoAdvancedRef.current &&
        selectedMonthKey === currentMonthKey &&
        rec.items.length > 0 &&
        rec.items.every((i) => i.paid)
      ) {
        hasAutoAdvancedRef.current = true;
        willAutoAdvance = true;
        setSelectedMonthKey(addMonthsToMonthKey(selectedMonthKey, 1));
        return;
      }
      hasAutoAdvancedRef.current = true;
      setMonthRecord(rec);
    } catch (err) {
      if (seq === loadSeqRef.current) {
        handleActionError(err, 'Failed to load monthly budget data. Please retry.');
      }
    } finally {
      if (seq === loadSeqRef.current && !willAutoAdvance) {
        setLoading(false);
      }
    }
  }, [dataUid, selectedMonthKey, handleActionError]);

  useEffect(() => {
    loadYearAndConfig();
  }, [loadYearAndConfig]);

  useEffect(() => {
    loadMonth();
  }, [loadMonth]);

  const persistMonth = async (next: MonthlyBudgetRecord) => {
    setMonthRecord(next);
    if (!dataUid) return;
    try {
      const res = await saveMonthBudgetAction(dataUid, next);
      if (!res.success) {
        setLoadError(res.error || 'Failed to save month changes.');
        return;
      }
      setLoadError(null);
      const yr = await getBudgetYearSummaryAction(dataUid, selectedYear);
      setYearSummary(yr.months);
      setCategoryTotals(yr.categoryTotals);
      if (yr.availableYears?.length) {
        setAvailableYears(yr.availableYears);
      }
    } catch (err) {
      handleActionError(err, 'Failed to save month changes. Please reload and try again.');
    }
  };

  const persistConfig = async (next: BudgetConfig) => {
    setConfig(next);
    if (!dataUid) return;
    try {
      const res = await saveBudgetConfigAction(dataUid, next);
      if (!res.success) {
        setLoadError(res.error || 'Failed to save template changes.');
        return;
      }
      setLoadError(null);
      const currentMonthKey = formatMonthKey(
        new Date().getFullYear(),
        new Date().getMonth(),
      );
      const syncFromKey =
        currentMonthKey < selectedMonthKey ? currentMonthKey : selectedMonthKey;
      const { selectedRecord } = await syncFutureMonthsWithTemplatesAction(
        dataUid,
        syncFromKey,
        selectedMonthKey,
      );
      setMonthRecord(selectedRecord);
      const yr = await getBudgetYearSummaryAction(dataUid, selectedYear);
      setYearSummary(yr.months);
      setCategoryTotals(yr.categoryTotals);
      if (yr.availableYears?.length) {
        setAvailableYears(yr.availableYears);
      }
    } catch (err) {
      handleActionError(err, 'Failed to sync templates to months. Please reload and try again.');
    }
  };

  // Month & Year Navigation
  const shiftMonth = (delta: number) => {
    const d = new Date(selectedYear, selectedMonthIdx + delta, 1);
    setSelectedMonthKey(formatMonthKey(d.getFullYear(), d.getMonth()));
  };

  const handleSelectYear = (year: number) => {
    setSelectedMonthKey(formatMonthKey(year, selectedMonthIdx));
  };

  // Computed Monthly Totals
  const totals = useMemo(() => {
    const incomes = monthRecord?.incomes || [];
    const items = monthRecord?.items || [];

    const totalIncome = incomes.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const totalExpenses = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const totalPaid = items
      .filter((i) => i.paid)
      .reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const totalUnpaid = totalExpenses - totalPaid;
    const remaining = totalIncome - totalExpenses;
    const paidCount = items.filter((i) => i.paid).length;
    const paidPct =
      totalExpenses > 0
        ? Math.max(0, Math.min(100, (totalPaid / totalExpenses) * 100))
        : 0;

    return {
      totalIncome,
      totalExpenses,
      totalPaid,
      totalUnpaid,
      remaining,
      paidCount,
      totalCount: items.length,
      paidPct,
    };
  }, [monthRecord]);

  // Previous month deficit carryover detection
  const prevMonthDeficit = useMemo(() => {
    if (selectedMonthIdx <= 0) return 0;
    const prev = yearSummary[selectedMonthIdx - 1];
    if (!prev || !prev.initialized || prev.remaining >= -0.01) return 0;
    const alreadyCarried = (monthRecord?.items || []).some(
      (i) => i.source === 'CARRYOVER',
    );
    if (alreadyCarried) return 0;
    return Math.abs(prev.remaining);
  }, [yearSummary, selectedMonthIdx, monthRecord]);

  // Sorted items for Monthly checklist
  const sortedItems = useMemo(() => {
    const items = [...(monthRecord?.items || [])];
    if (sortMode === 'unpaid_first') {
      items.sort((a, b) => {
        if (a.paid !== b.paid) return a.paid ? 1 : -1;
        const dayA = a.paymentDay ?? 99;
        const dayB = b.paymentDay ?? 99;
        if (dayA !== dayB) return dayA - dayB;
        return b.amount - a.amount;
      });
    } else if (sortMode === 'payment_day') {
      items.sort((a, b) => (a.paymentDay ?? 99) - (b.paymentDay ?? 99));
    } else {
      items.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    }
    return items;
  }, [monthRecord, sortMode]);

  // Handlers: Monthly Checklist
  const handleTogglePaid = async (itemId: string) => {
    if (!monthRecord) return;
    const nextItems = monthRecord.items.map((item) =>
      item.id === itemId ? { ...item, paid: !item.paid } : item,
    );
    await persistMonth({ ...monthRecord, items: nextItems });
  };

  const handleCarryOverDeficit = async () => {
    if (!monthRecord || prevMonthDeficit <= 0) return;
    const newItem: MonthlyBudgetLineItem = {
      id: `carry_${Date.now()}`,
      name: `Previous Month Deficit (${MONTH_SHORT[selectedMonthIdx - 1]})`,
      amount: Number(prevMonthDeficit.toFixed(2)),
      paid: false,
      category: 'EXTRA',
      source: 'CARRYOVER',
    };
    await persistMonth({
      ...monthRecord,
      items: [newItem, ...monthRecord.items],
    });
  };

  const handleSyncTemplates = async () => {
    if (!dataUid || syncing) return;
    setSyncing(true);
    try {
      const updated = await syncMonthWithTemplatesAction(dataUid, selectedMonthKey);
      setMonthRecord(updated);
      setLoadError(null);
      const yr = await getBudgetYearSummaryAction(dataUid, selectedYear);
      setYearSummary(yr.months);
      setCategoryTotals(yr.categoryTotals);
      if (yr.availableYears?.length) {
        setAvailableYears(yr.availableYears);
      }
    } catch (err) {
      handleActionError(err, 'Failed to sync templates. Please retry.');
    } finally {
      setSyncing(false);
    }
  };

  // Add Extra / Refund
  const handleAddExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!monthRecord || !extraForm.name.trim()) return;
    const raw = Math.abs(parseLocaleNumber(extraForm.amount) || 0);
    const signedAmount = extraForm.isRefund ? -raw : raw;

    const newItem: MonthlyBudgetLineItem = {
      id: `extra_${Date.now()}`,
      name: extraForm.name.trim(),
      amount: signedAmount,
      paid: extraForm.paid,
      category: extraForm.category,
      paymentDay: extraForm.paymentDay ? Number(extraForm.paymentDay) : undefined,
      source: 'EXTRA',
    };

    await persistMonth({
      ...monthRecord,
      items: [...monthRecord.items, newItem],
    });

    setExtraForm({
      name: '',
      amount: '',
      isRefund: false,
      category: 'EXTRA',
      paymentDay: '',
      paid: false,
    });
    extraModalRef.current?.close();
  };

  // Open Edit Item Modal
  const openEditItem = (item: MonthlyBudgetLineItem) => {
    setEditingItem(item);
    setEditItemForm({
      name: item.name,
      amount: item.amount.toString(),
      category: item.category,
      paymentDay: item.paymentDay ? item.paymentDay.toString() : '',
      updateTemplateToo: false,
    });
    editItemModalRef.current?.showModal();
  };

  const handleSaveEditItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!monthRecord || !editingItem) return;

    const nextAmount = parseLocaleNumber(editItemForm.amount) || 0;
    const nextDay = editItemForm.paymentDay
      ? Number(editItemForm.paymentDay)
      : undefined;

    const nextItems = monthRecord.items.map((item) =>
      item.id === editingItem.id
        ? {
            ...item,
            name: editItemForm.name.trim() || item.name,
            amount: nextAmount,
            category: editItemForm.category,
            paymentDay: nextDay,
            isOverridden:
              item.source === 'TEMPLATE' || item.source === 'DEBT'
                ? true
                : item.isOverridden,
          }
        : item,
    );

    await persistMonth({ ...monthRecord, items: nextItems });

    // Optionally also update the recurring template for future months
    if (
      editItemForm.updateTemplateToo &&
      editingItem.source === 'TEMPLATE' &&
      editingItem.sourceId &&
      config
    ) {
      const nextTpls = config.expenseTemplates.map((tpl) =>
        tpl.id === editingItem.sourceId
          ? {
              ...tpl,
              name: editItemForm.name.trim() || tpl.name,
              amount: nextAmount,
              category: editItemForm.category,
              paymentDay: nextDay,
            }
          : tpl,
      );
      await persistConfig({ ...config, expenseTemplates: nextTpls });
    }

    editItemModalRef.current?.close();
    setEditingItem(null);
  };

  const handleDeleteMonthItem = () => {
    if (!monthRecord || !editingItem) return;
    const target = editingItem;
    editItemModalRef.current?.close();
    requestConfirm(
      'Delete Expense?',
      `Are you sure you want to remove "${target.name}" from ${MONTH_NAMES[selectedMonthIdx]} ${selectedYear}?`,
      async () => {
        const nextItems = monthRecord.items.filter((i) => i.id !== target.id);
        await persistMonth({ ...monthRecord, items: nextItems });
        setEditingItem(null);
      },
    );
  };

  // Monthly Incomes
  const handleUpdateMonthIncome = async (incId: string, amountStr: string) => {
    if (!monthRecord) return;
    const val = parseLocaleNumber(amountStr) || 0;
    const nextIncomes = monthRecord.incomes.map((inc) =>
      inc.id === incId ? { ...inc, amount: val } : inc,
    );
    await persistMonth({ ...monthRecord, incomes: nextIncomes });
  };

  const handleAddMonthIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!monthRecord || !newMonthIncome.name.trim()) return;
    const item: MonthlyIncomeItem = {
      id: `inc_extra_${Date.now()}`,
      name: newMonthIncome.name.trim(),
      amount: parseLocaleNumber(newMonthIncome.amount) || 0,
      source: 'EXTRA',
    };
    await persistMonth({
      ...monthRecord,
      incomes: [...monthRecord.incomes, item],
    });
    setNewMonthIncome({ name: '', amount: '' });
  };

  const handleDeleteMonthIncome = (incId: string) => {
    if (!monthRecord) return;
    const target = monthRecord.incomes.find((i) => i.id === incId);
    incomeModalRef.current?.close();
    requestConfirm(
      'Delete Income?',
      `Are you sure you want to remove "${target?.name || 'this income'}" from ${MONTH_NAMES[selectedMonthIdx]} ${selectedYear}?`,
      async () => {
        await persistMonth({
          ...monthRecord,
          incomes: monthRecord.incomes.filter((i) => i.id !== incId),
        });
      },
    );
  };

  // Templates & Savings Handlers
  const handleAddIncomeTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || !newIncomeTpl.name.trim()) return;
    const item: BudgetIncomeTemplate = {
      id: `inctpl_${Date.now()}`,
      name: newIncomeTpl.name.trim(),
      amount: parseLocaleNumber(newIncomeTpl.amount) || 0,
      active: true,
    };
    await persistConfig({
      ...config,
      incomeTemplates: [...config.incomeTemplates, item],
    });
    setNewIncomeTpl({ name: '', amount: '' });
  };

  const handleDeleteIncomeTemplate = (id: string) => {
    if (!config || !dataUid) return;
    const target = config.incomeTemplates.find((t) => t.id === id);
    requestConfirm(
      'Delete Income Template?',
      `Are you sure you want to delete the recurring income "${target?.name || 'this template'}"? It will also be removed from current and future months.`,
      async () => {
        const fromKey = formatMonthKey(
          new Date().getFullYear(),
          new Date().getMonth(),
        );
        await cleanupRemovedTemplateFromMonthsAction(
          dataUid,
          'INCOME',
          id,
          fromKey < selectedMonthKey ? fromKey : selectedMonthKey,
        );
        await persistConfig({
          ...config,
          incomeTemplates: config.incomeTemplates.filter((t) => t.id !== id),
        });
      },
    );
  };

  const openExpenseTplModal = (tpl?: BudgetExpenseTemplate) => {
    if (tpl) {
      setEditingTplId(tpl.id);
      const isLimited = Boolean(tpl.endYearMonth);
      const startYM = tpl.startYearMonth || selectedMonthKey;
      const duration =
        isLimited && tpl.endYearMonth
          ? Math.max(1, getMonthDiffInclusive(startYM, tpl.endYearMonth))
          : 9;
      const overridesStr: Record<string, string> = {};
      if (tpl.monthOverrides) {
        for (const [k, v] of Object.entries(tpl.monthOverrides)) {
          overridesStr[k] = String(v);
        }
      }
      setExpenseTplForm({
        name: tpl.name,
        amount: tpl.amount.toString(),
        category: tpl.category,
        frequency: tpl.frequency,
        startMonth: (tpl.startMonth || 1).toString(),
        paymentDay: tpl.paymentDay ? tpl.paymentDay.toString() : '',
        startYearMonth: tpl.startYearMonth || '',
        isLimited,
        durationMonths: String(duration),
        monthOverrides: overridesStr,
        priceSteps: (tpl.priceSteps || []).map((s) => ({
          fromYearMonth: s.fromYearMonth,
          amount: String(s.amount),
        })),
      });
    } else {
      setEditingTplId(null);
      setExpenseTplForm({
        name: '',
        amount: '',
        category: 'LIVING',
        frequency: 'MONTHLY',
        startMonth: String(selectedMonthIdx + 1),
        paymentDay: '',
        startYearMonth: '',
        isLimited: false,
        durationMonths: '9',
        monthOverrides: {},
        priceSteps: [],
      });
    }
    tplModalRef.current?.showModal();
  };

  const handleSaveExpenseTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || !expenseTplForm.name.trim()) return;

    const baseAmount = parseLocaleNumber(expenseTplForm.amount) || 0;
    const effectiveStartYM =
      expenseTplForm.startYearMonth ||
      (expenseTplForm.isLimited ? selectedMonthKey : '');
    const durationNum = Math.max(
      1,
      Math.min(60, parseInt(expenseTplForm.durationMonths, 10) || 1),
    );
    const computedEndYM =
      expenseTplForm.isLimited && effectiveStartYM
        ? addMonthsToMonthKey(effectiveStartYM, durationNum - 1)
        : undefined;

    // Clean monthOverrides: only store entries that differ from baseAmount
    const cleanedOverrides: Record<string, number> = {};
    if (expenseTplForm.isLimited && effectiveStartYM) {
      const validKeys = new Set(getMonthRange(effectiveStartYM, durationNum));
      for (const [k, rawVal] of Object.entries(expenseTplForm.monthOverrides)) {
        if (!validKeys.has(k) || rawVal.trim() === '') continue;
        const parsed = parseLocaleNumber(rawVal);
        if (Math.abs(parsed - baseAmount) > 0.0001) {
          cleanedOverrides[k] = parsed;
        }
      }
    }

    // Clean priceSteps: valid YYYY-MM and amount, sorted ascending
    const cleanedSteps: BudgetPriceStep[] = expenseTplForm.priceSteps
      .filter((s) => /^\d{4}-\d{2}$/.test(s.fromYearMonth) && s.amount.trim() !== '')
      .map((s) => ({
        fromYearMonth: s.fromYearMonth,
        amount: parseLocaleNumber(s.amount),
      }))
      .sort((a, b) => a.fromYearMonth.localeCompare(b.fromYearMonth));

    const payload: BudgetExpenseTemplate = {
      id: editingTplId || `exptpl_${Date.now()}`,
      name: expenseTplForm.name.trim(),
      amount: baseAmount,
      category: expenseTplForm.category,
      frequency: expenseTplForm.frequency,
      startMonth: Number(expenseTplForm.startMonth) || 1,
      paymentDay: expenseTplForm.paymentDay
        ? Number(expenseTplForm.paymentDay)
        : undefined,
      ...(effectiveStartYM ? { startYearMonth: effectiveStartYM } : {}),
      ...(computedEndYM ? { endYearMonth: computedEndYM } : {}),
      ...(cleanedSteps.length > 0 ? { priceSteps: cleanedSteps } : {}),
      ...(Object.keys(cleanedOverrides).length > 0
        ? { monthOverrides: cleanedOverrides }
        : {}),
      active: true,
    };

    const nextTpls = editingTplId
      ? config.expenseTemplates.map((t) => (t.id === editingTplId ? payload : t))
      : [...config.expenseTemplates, payload];

    await persistConfig({ ...config, expenseTemplates: nextTpls });
    tplModalRef.current?.close();
  };

  const handleDeleteExpenseTemplate = (id: string) => {
    if (!config || !dataUid) return;
    const target = config.expenseTemplates.find((t) => t.id === id);
    requestConfirm(
      'Delete Expense Template?',
      `Are you sure you want to delete the recurring template "${target?.name || 'this template'}"? Unpaid entries for this template will be removed from current and future months.`,
      async () => {
        const fromKey = formatMonthKey(
          new Date().getFullYear(),
          new Date().getMonth(),
        );
        await cleanupRemovedTemplateFromMonthsAction(
          dataUid,
          'EXPENSE',
          id,
          fromKey < selectedMonthKey ? fromKey : selectedMonthKey,
        );
        await persistConfig({
          ...config,
          expenseTemplates: config.expenseTemplates.filter((t) => t.id !== id),
        });
      },
    );
  };

  const handleUpdateSavings = async (id: string, amountStr: string) => {
    if (!config) return;
    const val = parseLocaleNumber(amountStr) || 0;
    const next = config.savingsAccounts.map((s) =>
      s.id === id ? { ...s, amount: val } : s,
    );
    await persistConfig({ ...config, savingsAccounts: next });
  };

  const handleAddSavingsAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || !newSavingsForm.name.trim()) return;
    const acc: BudgetSavingsAccount = {
      id: `sav_${Date.now()}`,
      name: newSavingsForm.name.trim(),
      amount: parseLocaleNumber(newSavingsForm.amount) || 0,
    };
    await persistConfig({
      ...config,
      savingsAccounts: [...config.savingsAccounts, acc],
    });
    setNewSavingsForm({ name: '', amount: '' });
  };

  const handleDeleteSavingsAccount = (id: string) => {
    if (!config) return;
    const target = config.savingsAccounts.find((s) => s.id === id);
    requestConfirm(
      'Delete Savings Account?',
      `Are you sure you want to remove "${target?.name || 'this account'}"?`,
      async () => {
        await persistConfig({
          ...config,
          savingsAccounts: config.savingsAccounts.filter((s) => s.id !== id),
        });
      },
    );
  };

  // Yearly Stats Computations
  const yearlyStats = useMemo(() => {
    const initialized = yearSummary.filter((m) => m.initialized);
    const totalIncome = initialized.reduce((s, m) => s + m.totalIncome, 0);
    const totalExpenses = initialized.reduce((s, m) => s + m.totalExpenses, 0);
    const netSavings = totalIncome - totalExpenses;
    const avgExpense = initialized.length > 0 ? totalExpenses / initialized.length : 0;

    const chartData = yearSummary.map((m) => ({
      name: MONTH_SHORT[m.monthIndex],
      Income: Math.round(m.totalIncome),
      Expenses: Math.round(m.totalExpenses),
    }));

    const catList = Object.entries(categoryTotals)
      .filter(([, val]) => val > 0)
      .sort((a, b) => b[1] - a[1]);

    return { totalIncome, totalExpenses, netSavings, avgExpense, chartData, catList };
  }, [yearSummary, categoryTotals]);

  const totalCashSavings = (config?.savingsAccounts || []).reduce(
    (s, a) => s + (Number(a.amount) || 0),
    0,
  );
  const grandTotalSavings = portfolioEur + totalCashSavings;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top Bar: Month Switcher + Segmented Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-circle"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
          >
            <FiChevronLeft className="h-5 w-5" />
          </button>
          <div className="text-center min-w-[165px]">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              {MONTH_NAMES[selectedMonthIdx]} {selectedYear}
            </h1>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-circle"
            onClick={() => shiftMonth(1)}
            aria-label="Next month"
          >
            <FiChevronRight className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented Control */}
        <div className="grid grid-cols-3 bg-base-200/70 p-1 rounded-xl w-full sm:w-auto">
          <button
            type="button"
            className={`btn btn-sm border-0 gap-1.5 ${
              activeTab === 'monthly'
                ? 'btn-primary shadow-sm'
                : 'btn-ghost opacity-75'
            }`}
            onClick={() => setActiveTab('monthly')}
          >
            <FiList className="h-3.5 w-3.5" />
            <span>Monthly</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm border-0 gap-1.5 ${
              activeTab === 'templates'
                ? 'btn-primary shadow-sm'
                : 'btn-ghost opacity-75'
            }`}
            onClick={() => setActiveTab('templates')}
          >
            <FiSettings className="h-3.5 w-3.5" />
            <span>Templates</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm border-0 gap-1.5 ${
              activeTab === 'yearly'
                ? 'btn-primary shadow-sm'
                : 'btn-ghost opacity-75'
            }`}
            onClick={() => setActiveTab('yearly')}
          >
            <FiBarChart2 className="h-3.5 w-3.5" />
            <span>Yearly</span>
          </button>
        </div>
      </div>

      {/* Year Selector + 12-Month Quick Pill Strip */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar">
          {availableYears.map((yr) => {
            const isSelected = yr === selectedYear;
            return (
              <button
                key={yr}
                type="button"
                onClick={() => handleSelectYear(yr)}
                className={`px-3 py-1 rounded-lg text-xs font-bold shrink-0 transition-all ${
                  isSelected
                    ? 'bg-secondary text-secondary-content shadow-sm'
                    : 'bg-base-200/50 hover:bg-base-200 text-base-content/65'
                }`}
              >
                {yr}
              </button>
            );
          })}
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1 hide-scrollbar">
          {MONTH_SHORT.map((label, idx) => {
            const key = formatMonthKey(selectedYear, idx);
            const isSelected = key === selectedMonthKey;
            const summary = yearSummary[idx];
            const dotColor = !summary?.initialized
              ? 'bg-base-content/20'
              : summary.remaining >= 0
                ? 'bg-success'
                : 'bg-error';

            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSelectedMonthKey(key);
                  if (activeTab === 'yearly') setActiveTab('monthly');
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all ${
                  isSelected
                    ? 'bg-primary text-primary-content shadow'
                    : 'bg-base-200/60 hover:bg-base-200 text-base-content/75'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isSelected ? 'bg-primary-content' : dotColor
                  }`}
                />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== TAB 1: MONTHLY CHECKLIST ==================== */}
      {loadError && (
        <div className="alert alert-error shadow-sm rounded-2xl text-xs sm:text-sm flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={() => {
                loadYearAndConfig();
                loadMonth();
              }}
            >
              Retry
            </button>
            <button
              type="button"
              className="btn btn-xs btn-neutral"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      )}

      {activeTab === 'monthly' && (
        <div className="space-y-4">
          {/* Top Summary Row: 3 Compact Cards + Shared Loans Box */}
          <div className="grid grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => incomeModalRef.current?.showModal()}
              className="text-left rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-2.5 sm:p-3.5 hover:border-primary/40 transition-colors flex flex-col justify-between"
            >
              <div className="text-[11px] sm:text-xs font-semibold opacity-60 flex items-center justify-between">
                <span>Income</span>
                <FiEdit2 className="h-3 w-3 opacity-50" />
              </div>
              <div className="text-sm sm:text-xl font-extrabold text-primary font-mono mt-1 truncate">
                {loading && !monthRecord ? '…' : formatEur(totals.totalIncome)}
              </div>
              <div className="text-[10px] sm:text-[11px] opacity-50 mt-0.5">
                Edit →
              </div>
            </button>

            <div className="rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-2.5 sm:p-3.5 flex flex-col justify-between">
              <div className="text-[11px] sm:text-xs font-semibold opacity-60">
                Expenses
              </div>
              <div className="text-sm sm:text-xl font-extrabold font-mono mt-1 truncate">
                {loading && !monthRecord ? '…' : formatEur(totals.totalExpenses)}
              </div>
              <div className="text-[10px] sm:text-[11px] opacity-60 mt-0.5 truncate">
                {loading && !monthRecord
                  ? 'Loading…'
                  : `${totals.paidCount}/${totals.totalCount} paid`}
              </div>
            </div>

            <div
              className={`rounded-2xl border p-2.5 sm:p-3.5 flex flex-col justify-between ${
                totals.remaining >= 0
                  ? 'border-success/30 bg-success/10'
                  : 'border-error/30 bg-error/10'
              }`}
            >
              <div className="text-[11px] sm:text-xs font-semibold opacity-70">
                Remaining
              </div>
              <div
                className={`text-sm sm:text-xl font-extrabold font-mono mt-1 truncate ${
                  totals.remaining >= 0 ? 'text-success' : 'text-error'
                }`}
              >
                {loading && !monthRecord ? '…' : formatEur(totals.remaining)}
              </div>
              <div className="text-[10px] sm:text-[11px] opacity-65 mt-0.5 truncate">
                {loading && !monthRecord
                  ? 'Loading…'
                  : totals.remaining >= 0
                    ? 'Surplus'
                    : 'Deficit'}
              </div>
            </div>

            {/* 4th Box: Non-Private Loans Overview */}
            <div className="col-span-3 lg:col-span-2 rounded-2xl border border-base-content/10 bg-base-100/60 backdrop-blur-md p-3 sm:p-3.5 flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="opacity-65">Loans (Remaining)</span>
                <span className="font-mono font-extrabold text-error">
                  {formatEur(
                    publicDebts.reduce(
                      (sum, d) => sum + convert(d.amount, d.currency, 'EUR'),
                      0,
                    ),
                  )}
                </span>
              </div>

              {publicDebts.length === 0 ? (
                <div className="text-[11px] opacity-45 py-1">
                  No shared loans linked to budget.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-0.5 border-t border-base-content/5">
                  {publicDebts.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-1.5 text-[11px]"
                    >
                      <span className="truncate opacity-75">{d.name}</span>
                      <span className="font-mono font-semibold shrink-0">
                        {formatEur(convert(d.amount, d.currency, 'EUR'))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Paid vs Remaining-to-Debit Progress Bar */}
          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 px-3.5 py-2.5 sm:px-4 sm:py-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs sm:text-sm">
              <span className="text-success font-semibold">
                Paid: {loading && !monthRecord ? '…' : formatEur(totals.totalPaid)}
              </span>
              <span className="text-warning font-semibold">
                Pending: {loading && !monthRecord ? '…' : formatEur(totals.totalUnpaid)}
              </span>
            </div>
            <progress
              className="progress progress-success w-full h-2"
              value={loading && !monthRecord ? undefined : totals.paidPct}
              max={100}
            />
          </div>

          {/* Carryover Banner if previous month ended negative */}
          {prevMonthDeficit > 0 && (
            <div className="rounded-2xl border border-warning/30 bg-warning/10 p-3.5 flex items-center justify-between gap-3">
              <div className="text-xs sm:text-sm">
                <strong>{MONTH_NAMES[selectedMonthIdx - 1]}</strong> ended with a{' '}
                <strong className="text-error">
                  −{formatEur(prevMonthDeficit)}
                </strong>{' '}
                deficit. Carry it over to this month?
              </div>
              <button
                type="button"
                className="btn btn-warning btn-xs sm:btn-sm shrink-0 gap-1"
                onClick={handleCarryOverDeficit}
              >
                <FiArrowDownLeft className="h-3.5 w-3.5" />
                Carry Over
              </button>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <FiSliders className="h-3.5 w-3.5 opacity-50" />
              <select
                className="select select-bordered select-xs"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
              >
                <option value="unpaid_first">Unpaid First</option>
                <option value="payment_day">Debit Day</option>
                <option value="amount_desc">Amount (High)</option>
              </select>

              <button
                type="button"
                className="btn btn-ghost btn-xs gap-1"
                onClick={handleSyncTemplates}
                disabled={syncing}
                title="Sync recurring templates & budget-linked loans into this month"
              >
                <FiRefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Sync Templates</span>
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm gap-1.5"
              onClick={() => extraModalRef.current?.showModal()}
            >
              <FiPlus className="h-4 w-4" />
              Add Extra / Refund
            </button>
          </div>

          {/* Checklist Items (Touch-friendly on mobile, sleek & slim on desktop) */}
          {loading ? (
            <div className="space-y-2">
              <div className="skeleton h-12 sm:h-9 w-full rounded-xl" />
              <div className="skeleton h-12 sm:h-9 w-full rounded-xl" />
              <div className="skeleton h-12 sm:h-9 w-full rounded-xl" />
            </div>
          ) : sortedItems.length === 0 ? (
            <div className="rounded-2xl border border-base-content/10 bg-base-100/50 p-8 text-center space-y-3">
              <p className="text-sm opacity-65">
                No expenses recorded for this month yet.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setActiveTab('templates')}
                >
                  Configure Recurring Templates
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => extraModalRef.current?.showModal()}
                >
                  Add One-Off Item
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2 sm:space-y-1">
              {sortedItems.map((item) => {
                const isRefund = item.amount < 0;
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl sm:rounded-xl border px-3.5 py-3 sm:px-3 sm:py-1.5 flex items-center justify-between gap-3 transition-all ${
                      item.paid
                        ? 'border-base-content/5 bg-base-200/35 opacity-60'
                        : 'border-base-content/10 bg-base-100/70 hover:border-primary/30 shadow-xs'
                    }`}
                  >
                    {/* Left: Touch-friendly on mobile, compact inline on desktop */}
                    <div className="flex items-center gap-3 sm:gap-2.5 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-success checkbox-md sm:checkbox-sm shrink-0"
                        checked={item.paid}
                        onChange={() => handleTogglePaid(item.id)}
                      />

                      <button
                        type="button"
                        onClick={() => openEditItem(item)}
                        className="text-left min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:gap-2.5"
                      >
                        <div
                          className={`font-semibold text-sm truncate ${
                            item.paid ? 'line-through opacity-75' : ''
                          }`}
                        >
                          {item.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 sm:mt-0">
                          <span
                            className="inline-block w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor:
                                BUDGET_CATEGORY_COLORS[item.category] || '#6b7280',
                            }}
                          />
                          <span className="text-[11px] opacity-60">
                            {BUDGET_CATEGORY_LABELS[item.category] || item.category}
                          </span>
                          {item.paymentDay && (
                            <span className="text-[11px] opacity-50">
                              · Day {item.paymentDay}
                            </span>
                          )}
                          {item.source === 'DEBT' && (
                            <span className="badge badge-xs badge-outline badge-error">
                              Loan
                            </span>
                          )}
                          {item.source === 'EXTRA' && !isRefund && (
                            <span className="badge badge-xs badge-secondary badge-outline">
                              Extra
                            </span>
                          )}
                          {isRefund && (
                            <span className="badge badge-xs badge-success">
                              Refund
                            </span>
                          )}
                          {item.isOverridden && (
                            <span className="badge badge-xs badge-warning badge-outline">
                              Edited
                            </span>
                          )}
                        </div>
                      </button>
                    </div>

                    {/* Right: Amount */}
                    <button
                      type="button"
                      onClick={() => openEditItem(item)}
                      className="text-right shrink-0 pl-2"
                    >
                      <div
                        className={`font-mono font-bold text-sm ${
                          isRefund
                            ? 'text-success'
                            : item.paid
                              ? 'opacity-70'
                              : ''
                        }`}
                      >
                        {formatEur(item.amount)}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: TEMPLATES & SAVINGS ==================== */}
      {activeTab === 'templates' && config && (
        <div className="space-y-6">
          {/* Savings Card */}
          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">Savings &amp; Cash</h2>
                <p className="text-xs opacity-60">
                  Metrixfolio updates live from your portfolio; track Tagesgeld accounts here.
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs opacity-60">Total Savings</div>
                <div className="text-xl font-extrabold text-success font-mono">
                  {formatEur(grandTotalSavings)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-xl bg-primary/10 border border-primary/20 px-4 py-3">
                <div>
                  <div className="font-semibold text-sm">Metrixfolio (Live)</div>
                  <div className="text-xs opacity-60">Auto-synced from portfolio</div>
                </div>
                <div className="font-mono font-bold text-primary">
                  {formatEur(portfolioEur)}
                </div>
              </div>

              {config.savingsAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-base-200/40 px-4 py-2.5"
                >
                  <span className="font-medium text-sm">{acc.name}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      defaultValue={acc.amount}
                      onChange={(e) => {
                        e.target.value = normalizeDecimalInput(e.target.value);
                      }}
                      onBlur={(e) => handleUpdateSavings(acc.id, e.target.value)}
                      className="input input-bordered input-xs w-28 text-right font-mono font-bold"
                    />
                    <span className="text-xs opacity-60">€</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-square text-error"
                      onClick={() => handleDeleteSavingsAccount(acc.id)}
                    >
                      <FiTrash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddSavingsAccount} className="flex gap-2">
              <input
                type="text"
                placeholder="New account (e.g. Tagesgeld)"
                className="input input-bordered input-xs flex-1"
                value={newSavingsForm.name}
                onChange={(e) =>
                  setNewSavingsForm((p) => ({ ...p, name: e.target.value }))
                }
              />
              <input
                type="text"
                inputMode="decimal"
                placeholder="Amount €"
                className="input input-bordered input-xs w-24"
                value={newSavingsForm.amount}
                onChange={(e) =>
                  setNewSavingsForm((p) => ({
                    ...p,
                    amount: normalizeDecimalInput(e.target.value),
                  }))
                }
              />
              <button type="submit" className="btn btn-primary btn-xs">
                Add
              </button>
            </form>
          </div>

          {/* Recurring Incomes */}
          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Recurring Monthly Incomes</h2>
              <span className="font-mono font-bold text-primary">
                {formatEur(
                  config.incomeTemplates.reduce((s, t) => s + t.amount, 0),
                )}
                /mo
              </span>
            </div>

            <div className="space-y-2">
              {config.incomeTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between rounded-xl bg-base-200/40 px-4 py-2.5"
                >
                  <span className="font-medium text-sm">{tpl.name}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-sm text-success">
                      {formatEur(tpl.amount)}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-square text-error"
                      onClick={() => handleDeleteIncomeTemplate(tpl.id)}
                    >
                      <FiTrash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddIncomeTemplate} className="flex gap-2">
              <input
                type="text"
                placeholder="Income name (e.g. Salary 1, Garage)"
                className="input input-bordered input-sm flex-1"
                value={newIncomeTpl.name}
                onChange={(e) =>
                  setNewIncomeTpl((p) => ({ ...p, name: e.target.value }))
                }
              />
              <input
                type="text"
                inputMode="decimal"
                placeholder="Amount €"
                className="input input-bordered input-sm w-28"
                value={newIncomeTpl.amount}
                onChange={(e) =>
                  setNewIncomeTpl((p) => ({
                    ...p,
                    amount: normalizeDecimalInput(e.target.value),
                  }))
                }
              />
              <button type="submit" className="btn btn-primary btn-sm">
                Add
              </button>
            </form>
          </div>

          {/* Recurring Expenses */}
          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">Recurring &amp; Periodic Expenses</h2>
                <p className="text-xs opacity-60">
                  Monthly, quarterly (ARD, Grundsteuer), semi-annual, or annual (KFZ Steuer, ADAC) templates.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm gap-1.5"
                onClick={() => openExpenseTplModal()}
              >
                <FiPlus className="h-4 w-4" />
                Add Template
              </button>
            </div>

            {config.expenseTemplates.length === 0 ? (
              <p className="text-sm opacity-50 text-center py-4">
                No recurring expense templates configured yet.
              </p>
            ) : (() => {
              const q = templateSearch.trim().toLowerCase();
              const filteredTpls = q
                ? config.expenseTemplates.filter(
                    (tpl) =>
                      tpl.name.toLowerCase().includes(q) ||
                      (BUDGET_CATEGORY_LABELS[tpl.category] || '')
                        .toLowerCase()
                        .includes(q),
                  )
                : config.expenseTemplates;

              return (
                <>
                  <label className="input input-bordered input-sm flex items-center gap-2">
                    <FiSearch className="h-4 w-4 opacity-50 shrink-0" />
                    <input
                      type="text"
                      className="grow"
                      placeholder="Search recurring expenses..."
                      value={templateSearch}
                      onChange={(e) => setTemplateSearch(e.target.value)}
                    />
                    {templateSearch && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs btn-circle"
                        onClick={() => setTemplateSearch('')}
                      >
                        ×
                      </button>
                    )}
                  </label>

                  {filteredTpls.length === 0 ? (
                    <p className="text-sm opacity-50 text-center py-4">
                      No templates match &quot;{templateSearch}&quot;.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {filteredTpls.map((tpl) => {
                  const overrideCount = tpl.monthOverrides
                    ? Object.keys(tpl.monthOverrides).length
                    : 0;
                  const durationMonths =
                    tpl.startYearMonth && tpl.endYearMonth
                      ? getMonthDiffInclusive(tpl.startYearMonth, tpl.endYearMonth)
                      : null;

                  return (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-base-200/40 px-4 py-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-sm truncate">{tpl.name}</div>
                        <div className="text-xs opacity-60 flex flex-wrap gap-1.5">
                          <span>{BUDGET_CATEGORY_LABELS[tpl.category]}</span>
                          <span>· {BUDGET_FREQUENCY_LABELS[tpl.frequency]}</span>
                          {tpl.frequency !== 'MONTHLY' && tpl.startMonth && (
                            <span>(starts {MONTH_SHORT[tpl.startMonth - 1]})</span>
                          )}
                          {tpl.paymentDay && <span>· Day {tpl.paymentDay}</span>}
                        </div>
                        {(tpl.startYearMonth ||
                          tpl.endYearMonth ||
                          (tpl.priceSteps && tpl.priceSteps.length > 0)) && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {tpl.startYearMonth && tpl.endYearMonth ? (
                              <span className="badge badge-xs badge-info badge-outline">
                                {formatMonthKeyShort(tpl.startYearMonth)} →{' '}
                                {formatMonthKeyShort(tpl.endYearMonth)}
                                {durationMonths ? ` (${durationMonths} mo)` : ''}
                              </span>
                            ) : tpl.startYearMonth ? (
                              <span className="badge badge-xs badge-ghost">
                                From {formatMonthKeyShort(tpl.startYearMonth)}
                              </span>
                            ) : null}

                            {overrideCount > 0 && (
                              <span className="badge badge-xs badge-warning badge-outline">
                                {overrideCount} custom month{overrideCount > 1 ? 's' : ''}
                              </span>
                            )}

                            {(tpl.priceSteps || []).map((step, i) => (
                              <span
                                key={`${step.fromYearMonth}-${i}`}
                                className="badge badge-xs badge-secondary badge-outline"
                              >
                                → {formatEur(step.amount)} from{' '}
                                {formatMonthKeyShort(step.fromYearMonth)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono font-bold text-sm mr-1">
                          {formatEur(tpl.amount)}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs btn-square"
                          onClick={() => openExpenseTplModal(tpl)}
                        >
                          <FiEdit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs btn-square text-error"
                          onClick={() => handleDeleteExpenseTemplate(tpl.id)}
                        >
                          <FiTrash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: YEARLY STATS ==================== */}
      {activeTab === 'yearly' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-4">
              <div className="text-xs opacity-60">{selectedYear} Total Income</div>
              <div className="text-lg sm:text-xl font-extrabold text-primary font-mono mt-1">
                {formatCompactEur(yearlyStats.totalIncome)}
              </div>
            </div>
            <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-4">
              <div className="text-xs opacity-60">{selectedYear} Total Expenses</div>
              <div className="text-lg sm:text-xl font-extrabold font-mono mt-1">
                {formatCompactEur(yearlyStats.totalExpenses)}
              </div>
            </div>
            <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-4">
              <div className="text-xs opacity-60">Annual Net Remaining</div>
              <div
                className={`text-lg sm:text-xl font-extrabold font-mono mt-1 ${
                  yearlyStats.netSavings >= 0 ? 'text-success' : 'text-error'
                }`}
              >
                {formatCompactEur(yearlyStats.netSavings)}
              </div>
            </div>
            <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-4">
              <div className="text-xs opacity-60">Avg Monthly Expense</div>
              <div className="text-lg sm:text-xl font-extrabold font-mono mt-1">
                {formatCompactEur(yearlyStats.avgExpense)}
              </div>
            </div>
          </div>

          {/* 12-Month Bar Chart */}
          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-4 sm:p-6 space-y-3">
            <h3 className="text-base font-bold">
              {selectedYear} Monthly Income vs Expenses
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={yearlyStats.chartData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => `${v}€`}
                  />
                  <Tooltip
                    formatter={(val: any) => formatEur(Number(val))}
                  />
                  <Bar dataKey="Income" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Category Breakdown */}
          <div className="rounded-2xl border border-base-content/10 bg-base-100/60 p-4 sm:p-6 space-y-3">
            <h3 className="text-base font-bold">
              Category Breakdown ({selectedYear})
            </h3>
            {yearlyStats.catList.length === 0 ? (
              <p className="text-sm opacity-50">No data yet for {selectedYear}.</p>
            ) : (
              <div className="space-y-3">
                {yearlyStats.catList.map(([cat, amount]) => {
                  const pct =
                    yearlyStats.totalExpenses > 0
                      ? (amount / yearlyStats.totalExpenses) * 100
                      : 0;
                  const color =
                    BUDGET_CATEGORY_COLORS[cat as BudgetCategory] || '#6b7280';
                  return (
                    <div key={cat} className="space-y-1">
                      <div className="flex justify-between text-xs sm:text-sm">
                        <span className="font-medium flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          {BUDGET_CATEGORY_LABELS[cat as BudgetCategory] || cat}
                        </span>
                        <span className="font-mono font-bold">
                          {formatCompactEur(amount)}{' '}
                          <span className="opacity-50 font-normal">
                            ({pct.toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-base-200 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, pct)}%`,
                            backgroundColor: color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL: ADD EXTRA / REFUND ==================== */}
      <dialog ref={extraModalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box border border-base-content/10">
          <h3 className="text-lg font-bold mb-3">
            {MONTH_NAMES[selectedMonthIdx]} — Add Extra / Refund
          </h3>

          <form onSubmit={handleAddExtra} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={`btn btn-sm ${!extraForm.isRefund ? 'btn-error' : 'btn-ghost bg-base-200'}`}
                onClick={() => setExtraForm((p) => ({ ...p, isRefund: false }))}
              >
                Expense (−)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${extraForm.isRefund ? 'btn-success' : 'btn-ghost bg-base-200'}`}
                onClick={() => setExtraForm((p) => ({ ...p, isRefund: true }))}
              >
                Refund / Credit (+)
              </button>
            </div>

            <div className="form-control">
              <label className="label py-1">
                <span className="label-text text-xs font-semibold">Description</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Vacuum, Fine, HUK Refund..."
                className="input input-bordered input-sm"
                value={extraForm.name}
                onChange={(e) =>
                  setExtraForm((p) => ({ ...p, name: e.target.value }))
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Amount (€)</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="52.91"
                  className="input input-bordered input-sm"
                  value={extraForm.amount}
                  onChange={(e) =>
                    setExtraForm((p) => ({
                      ...p,
                      amount: normalizeDecimalInput(e.target.value),
                    }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Category</span>
                </label>
                <select
                  className="select select-bordered select-sm"
                  value={extraForm.category}
                  onChange={(e) =>
                    setExtraForm((p) => ({
                      ...p,
                      category: e.target.value as BudgetCategory,
                    }))
                  }
                >
                  {(Object.keys(BUDGET_CATEGORY_LABELS) as BudgetCategory[]).map(
                    (c) => (
                      <option key={c} value={c}>
                        {BUDGET_CATEGORY_LABELS[c]}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                className="checkbox checkbox-success checkbox-sm"
                checked={extraForm.paid}
                onChange={(e) =>
                  setExtraForm((p) => ({ ...p, paid: e.target.checked }))
                }
              />
              <span className="text-sm">Mark as paid</span>
            </label>

            <div className="modal-action">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => extraModalRef.current?.close()}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                Add
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      {/* ==================== MODAL: EDIT MONTHLY ITEM ==================== */}
      <dialog ref={editItemModalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box border border-base-content/10">
          <h3 className="text-lg font-bold mb-3">Edit Item</h3>
          <form onSubmit={handleSaveEditItem} className="space-y-3">
            <div className="form-control">
              <label className="label py-1">
                <span className="label-text text-xs font-semibold">Name</span>
              </label>
              <input
                type="text"
                required
                className="input input-bordered input-sm"
                value={editItemForm.name}
                onChange={(e) =>
                  setEditItemForm((p) => ({ ...p, name: e.target.value }))
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Amount (€ — negative for refund)
                  </span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  className="input input-bordered input-sm"
                  value={editItemForm.amount}
                  onChange={(e) =>
                    setEditItemForm((p) => ({
                      ...p,
                      amount: normalizeDecimalInput(e.target.value, true),
                    }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Debit Day (1-31)
                  </span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  className="input input-bordered input-sm"
                  value={editItemForm.paymentDay}
                  onChange={(e) =>
                    setEditItemForm((p) => ({ ...p, paymentDay: e.target.value }))
                  }
                />
              </div>
            </div>

            {editingItem?.source === 'TEMPLATE' && (
              <label className="flex items-center gap-2 rounded-xl bg-base-200/50 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="checkbox checkbox-primary checkbox-sm"
                  checked={editItemForm.updateTemplateToo}
                  onChange={(e) =>
                    setEditItemForm((p) => ({
                      ...p,
                      updateTemplateToo: e.target.checked,
                    }))
                  }
                />
                <span className="text-xs">
                  <strong>Also update recurring template</strong> (leave unchecked to
                  change only {MONTH_NAMES[selectedMonthIdx]})
                </span>
              </label>
            )}

            <div className="modal-action flex justify-between items-center">
              <button
                type="button"
                className="btn btn-error btn-outline btn-sm gap-1"
                onClick={handleDeleteMonthItem}
              >
                <FiTrash2 className="h-3.5 w-3.5" />
                Remove
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => editItemModalRef.current?.close()}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm gap-1">
                  <FiCheck className="h-4 w-4" />
                  Save
                </button>
              </div>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      {/* ==================== MODAL: MONTHLY INCOMES ==================== */}
      <dialog ref={incomeModalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box border border-base-content/10 space-y-4">
          <h3 className="text-lg font-bold">
            {MONTH_NAMES[selectedMonthIdx]} {selectedYear} — Incomes
          </h3>

          <div className="space-y-2">
            {(monthRecord?.incomes || []).map((inc) => (
              <div
                key={inc.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-base-200/40 px-3 py-2"
              >
                <span className="text-sm font-medium">{inc.name}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    defaultValue={inc.amount}
                    onChange={(e) => {
                      e.target.value = normalizeDecimalInput(e.target.value);
                    }}
                    onBlur={(e) => handleUpdateMonthIncome(inc.id, e.target.value)}
                    className="input input-bordered input-xs w-28 text-right font-mono font-bold"
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs btn-square text-error"
                    onClick={() => handleDeleteMonthIncome(inc.id)}
                  >
                    <FiTrash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddMonthIncome} className="flex gap-2">
            <input
              type="text"
              placeholder="Extra income this month (e.g. Bonus)"
              className="input input-bordered input-sm flex-1"
              value={newMonthIncome.name}
              onChange={(e) =>
                setNewMonthIncome((p) => ({ ...p, name: e.target.value }))
              }
            />
            <input
              type="text"
              inputMode="decimal"
              placeholder="€"
              className="input input-bordered input-sm w-24"
              value={newMonthIncome.amount}
              onChange={(e) =>
                setNewMonthIncome((p) => ({
                  ...p,
                  amount: normalizeDecimalInput(e.target.value),
                }))
              }
            />
            <button type="submit" className="btn btn-primary btn-sm">
              Add
            </button>
          </form>

          <div className="modal-action">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => incomeModalRef.current?.close()}
            >
              Close
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      {/* ==================== MODAL: ADD/EDIT EXPENSE TEMPLATE ==================== */}
      <dialog ref={tplModalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box border border-base-content/10">
          <h3 className="text-lg font-bold mb-3">
            {editingTplId ? 'Edit Recurring Expense' : 'New Recurring / Periodic Expense'}
          </h3>
          <form onSubmit={handleSaveExpenseTemplate} className="space-y-3">
            <div className="form-control">
              <label className="label py-1">
                <span className="label-text text-xs font-semibold">Expense Name</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Hausgeld, Groceries, Allowance, ARD, KFZ Steuer"
                className="input input-bordered input-sm"
                value={expenseTplForm.name}
                onChange={(e) =>
                  setExpenseTplForm((p) => ({ ...p, name: e.target.value }))
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Amount (€)</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="248.00"
                  className="input input-bordered input-sm"
                  value={expenseTplForm.amount}
                  onChange={(e) =>
                    setExpenseTplForm((p) => ({
                      ...p,
                      amount: normalizeDecimalInput(e.target.value),
                    }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Category</span>
                </label>
                <select
                  className="select select-bordered select-sm"
                  value={expenseTplForm.category}
                  onChange={(e) =>
                    setExpenseTplForm((p) => ({
                      ...p,
                      category: e.target.value as BudgetCategory,
                    }))
                  }
                >
                  {(Object.keys(BUDGET_CATEGORY_LABELS) as BudgetCategory[]).map(
                    (c) => (
                      <option key={c} value={c}>
                        {BUDGET_CATEGORY_LABELS[c]}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Frequency</span>
                </label>
                <select
                  className="select select-bordered select-sm"
                  value={expenseTplForm.frequency}
                  onChange={(e) =>
                    setExpenseTplForm((p) => ({
                      ...p,
                      frequency: e.target.value as BudgetFrequency,
                    }))
                  }
                >
                  {(Object.keys(BUDGET_FREQUENCY_LABELS) as BudgetFrequency[]).map(
                    (f) => (
                      <option key={f} value={f}>
                        {BUDGET_FREQUENCY_LABELS[f]}
                      </option>
                    ),
                  )}
                </select>
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Debit Day (1-31)
                  </span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  placeholder="1"
                  className="input input-bordered input-sm"
                  value={expenseTplForm.paymentDay}
                  onChange={(e) =>
                    setExpenseTplForm((p) => ({ ...p, paymentDay: e.target.value }))
                  }
                />
              </div>
            </div>

            {expenseTplForm.frequency !== 'MONTHLY' && (
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">
                    Billing Cycle Month
                  </span>
                </label>
                <select
                  className="select select-bordered select-sm"
                  value={expenseTplForm.startMonth}
                  onChange={(e) =>
                    setExpenseTplForm((p) => ({ ...p, startMonth: e.target.value }))
                  }
                >
                  {MONTH_NAMES.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Start Month & Limited Duration (e.g. Süwag 9-month Abschlagsplan) */}
            <div className="rounded-xl border border-base-content/10 bg-base-200/35 p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div className="form-control">
                  <label className="label py-1">
                    <span className="label-text text-xs font-semibold">
                      Start Month (optional)
                    </span>
                  </label>
                  <input
                    type="month"
                    className="input input-bordered input-sm"
                    value={expenseTplForm.startYearMonth}
                    onChange={(e) =>
                      setExpenseTplForm((p) => ({
                        ...p,
                        startYearMonth: e.target.value,
                      }))
                    }
                  />
                </div>

                <label className="flex items-center justify-between rounded-lg bg-base-100/60 px-3 py-2 cursor-pointer">
                  <span className="text-xs font-semibold">Limited Duration</span>
                  <input
                    type="checkbox"
                    className="toggle toggle-info toggle-xs"
                    checked={expenseTplForm.isLimited}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setExpenseTplForm((p) => ({
                        ...p,
                        isLimited: checked,
                        startYearMonth:
                          checked && !p.startYearMonth
                            ? selectedMonthKey
                            : p.startYearMonth,
                      }));
                    }}
                  />
                </label>
              </div>

              {expenseTplForm.isLimited && (() => {
                const startYM = expenseTplForm.startYearMonth || selectedMonthKey;
                const count = Math.max(
                  1,
                  Math.min(60, parseInt(expenseTplForm.durationMonths, 10) || 1),
                );
                const months = getMonthRange(startYM, count);
                const endYM = months[months.length - 1] || startYM;

                return (
                  <div className="space-y-2 pt-1 border-t border-base-content/10">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold">Duration:</span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          className="input input-bordered input-xs w-16 text-center font-bold"
                          value={expenseTplForm.durationMonths}
                          onChange={(e) =>
                            setExpenseTplForm((p) => ({
                              ...p,
                              durationMonths: e.target.value,
                            }))
                          }
                        />
                        <span className="text-xs opacity-60">months</span>
                      </div>
                      <span className="badge badge-info badge-outline badge-xs">
                        Ends {formatMonthKeyShort(endYM)}
                      </span>
                    </div>

                    <div className="text-[11px] opacity-60">
                      Month-by-month schedule (edit any specific month, e.g. final month):
                    </div>
                    <div className="max-h-44 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 pr-1">
                      {months.map((mk, idx) => {
                        const overrideVal = expenseTplForm.monthOverrides[mk];
                        const displayVal =
                          overrideVal !== undefined
                            ? overrideVal
                            : expenseTplForm.amount;
                        const isCustomized =
                          overrideVal !== undefined &&
                          overrideVal.trim() !== '' &&
                          overrideVal !== expenseTplForm.amount;

                        return (
                          <div
                            key={mk}
                            className={`rounded-lg border px-2 py-1.5 flex flex-col gap-1 ${
                              isCustomized
                                ? 'border-warning/60 bg-warning/10'
                                : 'border-base-content/10 bg-base-100/60'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] opacity-70">
                              <span className="font-semibold">
                                #{idx + 1} {formatMonthKeyShort(mk)}
                              </span>
                            </div>
                            <input
                              type="text"
                              inputMode="decimal"
                              className="input input-bordered input-xs w-full text-right font-mono font-bold"
                              value={displayVal}
                              onChange={(e) => {
                                const val = normalizeDecimalInput(e.target.value);
                                setExpenseTplForm((p) => ({
                                  ...p,
                                  monthOverrides: {
                                    ...p.monthOverrides,
                                    [mk]: val,
                                  },
                                }));
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Scheduled Price Changes (e.g. Internet promo 19.99 -> 54.99 after 9 months) */}
            <div className="rounded-xl border border-base-content/10 bg-base-200/35 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold">
                    Scheduled Price Changes
                  </div>
                  <div className="text-[11px] opacity-60">
                    e.g. Internet promo 19.99 € → 54.99 € from month 10 onwards
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-secondary btn-xs gap-1"
                  onClick={() => {
                    const baseStart =
                      expenseTplForm.startYearMonth || selectedMonthKey;
                    const defaultNext = addMonthsToMonthKey(baseStart, 9);
                    setExpenseTplForm((p) => ({
                      ...p,
                      priceSteps: [
                        ...p.priceSteps,
                        { fromYearMonth: defaultNext, amount: '' },
                      ],
                    }));
                  }}
                >
                  <FiPlus className="h-3 w-3" />
                  Add Change
                </button>
              </div>

              {expenseTplForm.priceSteps.length > 0 && (
                <div className="space-y-2 pt-1">
                  {expenseTplForm.priceSteps.map((step, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="text-[11px] opacity-60 shrink-0">From</span>
                      <input
                        type="month"
                        className="input input-bordered input-xs flex-1"
                        value={step.fromYearMonth}
                        onChange={(e) => {
                          const val = e.target.value;
                          setExpenseTplForm((p) => ({
                            ...p,
                            priceSteps: p.priceSteps.map((s, i) =>
                              i === idx ? { ...s, fromYearMonth: val } : s,
                            ),
                          }));
                        }}
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="54.99"
                        className="input input-bordered input-xs w-24 text-right font-mono font-bold"
                        value={step.amount}
                        onChange={(e) => {
                          const val = normalizeDecimalInput(e.target.value);
                          setExpenseTplForm((p) => ({
                            ...p,
                            priceSteps: p.priceSteps.map((s, i) =>
                              i === idx ? { ...s, amount: val } : s,
                            ),
                          }));
                        }}
                      />
                      <span className="text-xs opacity-60">€</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs btn-square text-error"
                        onClick={() =>
                          setExpenseTplForm((p) => ({
                            ...p,
                            priceSteps: p.priceSteps.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        <FiTrash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-action">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => tplModalRef.current?.close()}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                Save
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      {/* ==================== MODAL: CONFIRM DELETE ==================== */}
      <dialog ref={confirmModalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box border border-base-content/10">
          <h3 className="text-lg font-bold text-error">
            {confirmState?.title || 'Are you sure?'}
          </h3>
          <p className="py-3 text-sm opacity-80">
            {confirmState?.message || 'This action cannot be undone.'}
          </p>
          <div className="modal-action">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={confirming}
              onClick={() => {
                confirmModalRef.current?.close();
                setConfirmState(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-error btn-sm gap-1.5"
              disabled={confirming}
              onClick={handleConfirmDelete}
            >
              {confirming && (
                <span className="loading loading-spinner loading-xs" />
              )}
              Yes, Delete
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setConfirmState(null)}>close</button>
        </form>
      </dialog>
    </div>
  );
}
