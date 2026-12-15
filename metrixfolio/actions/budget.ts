'use server';

import { adminDb } from '@/utils/firebase-admin';
import {
  BudgetConfig,
  doesTemplateApplyToYearMonth,
  formatMonthKey,
  MonthlyBudgetLineItem,
  MonthlyBudgetRecord,
  MonthlyIncomeItem,
  MonthlySummaryItem,
  resolveTemplateAmountForMonth,
} from '@/types/budget';
import { Debt } from '@/types/debt';

const getConfigRef = (userId: string) =>
  adminDb.collection('users').doc(userId).collection('budget_config').doc('main');

const getMonthsCol = (userId: string) =>
  adminDb.collection('users').doc(userId).collection('budget_months');

const DEFAULT_CONFIG: BudgetConfig = {
  currency: 'EUR',
  incomeTemplates: [],
  expenseTemplates: [],
  savingsAccounts: [
    { id: 'tagesgeld-h', name: 'Tagesgeld H', amount: 0 },
    { id: 'tagesgeld-m', name: 'Tagesgeld M', amount: 0 },
  ],
};

async function getBudgetLinkedDebts(userId: string): Promise<Debt[]> {
  const snap = await adminDb
    .collection('users')
    .doc(userId)
    .collection('debts')
    .get();

  return snap.docs
    .map((d) => d.data() as Debt)
    .filter(
      (d) =>
        d.status !== 'PAID_OFF' &&
        Boolean(d.include_in_budget) &&
        (d.monthly_payment || 0) > 0,
    );
}

export async function getBudgetPublicDebtsAction(userId: string): Promise<
  { id: string; name: string; amount: number; currency: 'EUR' | 'USD' }[]
> {
  if (!userId) return [];
  try {
    const snap = await adminDb
      .collection('users')
      .doc(userId)
      .collection('debts')
      .get();

    return snap.docs
      .map((d) => d.data() as Debt)
      .filter((d) => d.status !== 'PAID_OFF' && Boolean(d.include_in_budget))
      .map((d) => ({
        id: d.id,
        name: d.budget_label || d.name,
        amount: Number(d.amount) || 0,
        currency: d.currency || 'EUR',
      }))
      .sort((a, b) => b.amount - a.amount);
  } catch (error) {
    console.error('getBudgetPublicDebtsAction error:', error);
    return [];
  }
}

export async function getBudgetConfigAction(userId: string): Promise<BudgetConfig> {
  if (!userId) return DEFAULT_CONFIG;
  try {
    const snap = await getConfigRef(userId).get();
    if (!snap.exists) return DEFAULT_CONFIG;
    const data = snap.data() as Partial<BudgetConfig>;
    return {
      currency: data.currency || 'EUR',
      incomeTemplates: Array.isArray(data.incomeTemplates)
        ? data.incomeTemplates
        : [],
      expenseTemplates: Array.isArray(data.expenseTemplates)
        ? data.expenseTemplates
        : [],
      savingsAccounts: Array.isArray(data.savingsAccounts)
        ? data.savingsAccounts
        : DEFAULT_CONFIG.savingsAccounts,
      updatedAt: data.updatedAt,
    };
  } catch (error) {
    console.error('getBudgetConfigAction error:', error);
    return DEFAULT_CONFIG;
  }
}

function stripUndefined<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function saveBudgetConfigAction(
  userId: string,
  config: BudgetConfig,
): Promise<{ success: boolean; error?: string }> {
  if (!userId) return { success: false, error: 'Not authenticated' };
  try {
    await getConfigRef(userId).set(
      stripUndefined({
        ...config,
        updatedAt: Date.now(),
      }),
      { merge: true },
    );
    return { success: true };
  } catch (error: any) {
    console.error('saveBudgetConfigAction error:', error);
    return { success: false, error: error.message };
  }
}

function buildItemsFromSources(
  monthKey: string,
  config: BudgetConfig,
  linkedDebts: Debt[],
): { incomes: MonthlyIncomeItem[]; items: MonthlyBudgetLineItem[] } {
  const incomes: MonthlyIncomeItem[] = config.incomeTemplates
    .filter((t) => t.active)
    .map((t) => ({
      id: `inc_${t.id}`,
      name: t.name,
      amount: Number(t.amount) || 0,
      source: 'TEMPLATE',
      sourceId: t.id,
    }));

  const debtItems: MonthlyBudgetLineItem[] = linkedDebts.map((d) => ({
    id: `debt_${d.id}`,
    name: d.budget_label || d.name,
    amount: Number(d.monthly_payment) || 0,
    paid: false,
    category: 'DEBT',
    ...(d.payment_day ? { paymentDay: d.payment_day } : {}),
    source: 'DEBT',
    sourceId: d.id,
  }));

  const templateItems: MonthlyBudgetLineItem[] = config.expenseTemplates
    .filter((tpl) => doesTemplateApplyToYearMonth(tpl, monthKey))
    .map((tpl) => ({
      id: `tpl_${tpl.id}`,
      name: tpl.name,
      amount: resolveTemplateAmountForMonth(tpl, monthKey),
      paid: false,
      category: tpl.category || 'OTHER',
      ...(tpl.paymentDay ? { paymentDay: tpl.paymentDay } : {}),
      source: 'TEMPLATE',
      sourceId: tpl.id,
    }));

  return {
    incomes,
    items: [...debtItems, ...templateItems],
  };
}

function mergeMonthRecordWithFreshSources(
  monthKey: string,
  existing: MonthlyBudgetRecord,
  freshIncomes: MonthlyIncomeItem[],
  freshItems: MonthlyBudgetLineItem[],
  syncExistingValues: boolean,
): { record: MonthlyBudgetRecord; changed: boolean } {
  const existingItems = Array.isArray(existing.items) ? existing.items : [];
  const existingIncomes = Array.isArray(existing.incomes) ? existing.incomes : [];

  let changed = false;

  // 1. Sync incomes (preserve EXTRA; prune/update/add TEMPLATE)
  const freshIncomeById = new Map<string, MonthlyIncomeItem>();
  for (const inc of freshIncomes) {
    if (inc.sourceId) freshIncomeById.set(inc.sourceId, inc);
  }

  const seenIncomeSourceIds = new Set<string>();
  const mergedIncomes: MonthlyIncomeItem[] = [];
  for (const inc of existingIncomes) {
    if (inc.source === 'TEMPLATE' && inc.sourceId) {
      const fresh = freshIncomeById.get(inc.sourceId);
      if (!fresh) {
        changed = true;
        continue;
      }
      seenIncomeSourceIds.add(inc.sourceId);
      if (
        syncExistingValues &&
        (inc.amount !== fresh.amount || inc.name !== fresh.name)
      ) {
        mergedIncomes.push({ ...inc, name: fresh.name, amount: fresh.amount });
        changed = true;
      } else {
        mergedIncomes.push(inc);
      }
    } else {
      mergedIncomes.push(inc);
    }
  }
  for (const inc of freshIncomes) {
    if (inc.sourceId && !seenIncomeSourceIds.has(inc.sourceId)) {
      mergedIncomes.push(inc);
      changed = true;
    }
  }

  // 2. Sync items (preserve EXTRA, CARRYOVER, and all paid items;
  //    prune/update/add unpaid TEMPLATE and DEBT items)
  const freshItemByKey = new Map<string, MonthlyBudgetLineItem>();
  for (const item of freshItems) {
    if (item.sourceId) {
      freshItemByKey.set(`${item.source}:${item.sourceId}`, item);
    }
  }

  const seenItemKeys = new Set<string>();
  const mergedItems: MonthlyBudgetLineItem[] = [];
  for (const item of existingItems) {
    if ((item.source === 'TEMPLATE' || item.source === 'DEBT') && item.sourceId) {
      const key = `${item.source}:${item.sourceId}`;
      const fresh = freshItemByKey.get(key);

      // Never alter or delete already-paid items
      if (item.paid) {
        seenItemKeys.add(key);
        mergedItems.push(item);
        continue;
      }

      // Unpaid item whose template/debt was deleted or no longer applies to this month
      if (!fresh) {
        changed = true;
        continue;
      }

      seenItemKeys.add(key);

      if (syncExistingValues && !item.isOverridden) {
        const nextDay = fresh.paymentDay;
        const prevDay = item.paymentDay;
        const needsUpdate =
          item.amount !== fresh.amount ||
          item.name !== fresh.name ||
          item.category !== fresh.category ||
          prevDay !== nextDay;

        if (needsUpdate) {
          const updatedItem: MonthlyBudgetLineItem = {
            ...item,
            name: fresh.name,
            amount: fresh.amount,
            category: fresh.category,
          };
          if (nextDay !== undefined) {
            updatedItem.paymentDay = nextDay;
          } else {
            delete updatedItem.paymentDay;
          }
          mergedItems.push(updatedItem);
          changed = true;
        } else {
          mergedItems.push(item);
        }
      } else {
        mergedItems.push(item);
      }
    } else {
      mergedItems.push(item);
    }
  }

  // 3. Add newly applicable linked debts & recurring expense templates
  for (const freshItem of freshItems) {
    if (freshItem.sourceId && !seenItemKeys.has(`${freshItem.source}:${freshItem.sourceId}`)) {
      mergedItems.push(freshItem);
      changed = true;
    }
  }

  const record: MonthlyBudgetRecord = stripUndefined({
    monthKey,
    incomes: mergedIncomes,
    items: mergedItems,
    updatedAt: changed ? Date.now() : existing.updatedAt || Date.now(),
  });

  return { record, changed };
}

export async function getOrInitMonthBudgetAction(
  userId: string,
  monthKey: string,
): Promise<MonthlyBudgetRecord> {
  const [monthSnap, config, linkedDebts] = await Promise.all([
    getMonthsCol(userId).doc(monthKey).get(),
    getBudgetConfigAction(userId),
    getBudgetLinkedDebts(userId),
  ]);

  const { incomes: freshIncomes, items: freshItems } = buildItemsFromSources(
    monthKey,
    config,
    linkedDebts,
  );

  if (!monthSnap.exists) {
    const fresh: MonthlyBudgetRecord = stripUndefined({
      monthKey,
      incomes: freshIncomes,
      items: freshItems,
      updatedAt: Date.now(),
    });
    if (freshIncomes.length > 0 || freshItems.length > 0) {
      await getMonthsCol(userId).doc(monthKey).set(fresh);
    }
    return fresh;
  }

  const existing = monthSnap.data() as MonthlyBudgetRecord;
  const now = new Date();
  const currentMonthKey = formatMonthKey(now.getFullYear(), now.getMonth());
  const isCurrentOrFuture = monthKey >= currentMonthKey;

  const { record, changed } = mergeMonthRecordWithFreshSources(
    monthKey,
    existing,
    freshIncomes,
    freshItems,
    isCurrentOrFuture,
  );

  if (changed) {
    await getMonthsCol(userId).doc(monthKey).set(record);
  }

  return record;
}

export async function syncFutureMonthsWithTemplatesAction(
  userId: string,
  fromMonthKey: string,
  selectedMonthKey: string,
): Promise<{ selectedRecord: MonthlyBudgetRecord; updatedMonths: number }> {
  const [config, linkedDebts, monthsSnap] = await Promise.all([
    getBudgetConfigAction(userId),
    getBudgetLinkedDebts(userId),
    getMonthsCol(userId).where('monthKey', '>=', fromMonthKey).get(),
  ]);

  const batch = adminDb.batch();
  let updatedMonths = 0;
  let selectedRecord: MonthlyBudgetRecord | null = null;

  for (const doc of monthsSnap.docs) {
    const existing = doc.data() as MonthlyBudgetRecord;
    const mKey = existing.monthKey || doc.id;
    const { incomes: freshIncomes, items: freshItems } = buildItemsFromSources(
      mKey,
      config,
      linkedDebts,
    );
    const { record, changed } = mergeMonthRecordWithFreshSources(
      mKey,
      existing,
      freshIncomes,
      freshItems,
      true,
    );
    if (changed) {
      batch.set(doc.ref, record);
      updatedMonths++;
    }
    if (mKey === selectedMonthKey) {
      selectedRecord = record;
    }
  }

  if (updatedMonths > 0) {
    await batch.commit();
  }

  if (!selectedRecord) {
    selectedRecord = await syncMonthWithTemplatesAction(userId, selectedMonthKey);
  }

  return { selectedRecord, updatedMonths };
}

export async function cleanupRemovedTemplateFromMonthsAction(
  userId: string,
  kind: 'EXPENSE' | 'INCOME',
  templateId: string,
  fromMonthKey: string,
): Promise<{ success: boolean; updatedCount: number }> {
  if (!userId || !templateId) return { success: false, updatedCount: 0 };
  try {
    const snap = await getMonthsCol(userId)
      .where('monthKey', '>=', fromMonthKey)
      .get();

    if (snap.empty) return { success: true, updatedCount: 0 };

    const batch = adminDb.batch();
    let updatedCount = 0;

    for (const doc of snap.docs) {
      const rec = doc.data() as MonthlyBudgetRecord;
      if (kind === 'EXPENSE') {
        const before = rec.items || [];
        const after = before.filter(
          (i) => !(i.source === 'TEMPLATE' && i.sourceId === templateId && !i.paid),
        );
        if (after.length !== before.length) {
          batch.set(
            doc.ref,
            stripUndefined({ ...rec, items: after, updatedAt: Date.now() }),
          );
          updatedCount++;
        }
      } else {
        const before = rec.incomes || [];
        const after = before.filter(
          (i) => !(i.source === 'TEMPLATE' && i.sourceId === templateId),
        );
        if (after.length !== before.length) {
          batch.set(
            doc.ref,
            stripUndefined({ ...rec, incomes: after, updatedAt: Date.now() }),
          );
          updatedCount++;
        }
      }
    }

    if (updatedCount > 0) {
      await batch.commit();
    }
    return { success: true, updatedCount };
  } catch (error) {
    console.error('cleanupRemovedTemplateFromMonthsAction error:', error);
    return { success: false, updatedCount: 0 };
  }
}

export async function saveMonthBudgetAction(
  userId: string,
  record: MonthlyBudgetRecord,
): Promise<{ success: boolean; error?: string }> {
  if (!userId || !record?.monthKey) {
    return { success: false, error: 'Invalid budget record' };
  }
  try {
    await getMonthsCol(userId)
      .doc(record.monthKey)
      .set(
        stripUndefined({
          ...record,
          updatedAt: Date.now(),
        }),
      );
    return { success: true };
  } catch (error: any) {
    console.error('saveMonthBudgetAction error:', error);
    return { success: false, error: error.message };
  }
}

export async function syncMonthWithTemplatesAction(
  userId: string,
  monthKey: string,
): Promise<MonthlyBudgetRecord> {
  const [monthSnap, config, linkedDebts] = await Promise.all([
    getMonthsCol(userId).doc(monthKey).get(),
    getBudgetConfigAction(userId),
    getBudgetLinkedDebts(userId),
  ]);

  const { incomes: freshIncomes, items: freshItems } = buildItemsFromSources(
    monthKey,
    config,
    linkedDebts,
  );

  if (!monthSnap.exists) {
    const created: MonthlyBudgetRecord = stripUndefined({
      monthKey,
      incomes: freshIncomes,
      items: freshItems,
      updatedAt: Date.now(),
    });
    await getMonthsCol(userId).doc(monthKey).set(created);
    return created;
  }

  const existing = monthSnap.data() as MonthlyBudgetRecord;
  const existingItemBySource = new Map<string, MonthlyBudgetLineItem>();
  for (const item of existing.items || []) {
    if (item.sourceId) {
      existingItemBySource.set(`${item.source}:${item.sourceId}`, item);
    }
  }

  // Merge fresh templates/debts while keeping paid status and manual overrides
  const mergedTemplateAndDebt = freshItems.map((fresh) => {
    const prev = fresh.sourceId
      ? existingItemBySource.get(`${fresh.source}:${fresh.sourceId}`)
      : undefined;
    if (!prev) return fresh;
    return stripUndefined({
      ...fresh,
      paid: Boolean(prev.paid),
      amount: prev.isOverridden ? prev.amount : fresh.amount,
      ...(prev.isOverridden ? { isOverridden: true } : {}),
    });
  });

  // Preserve extra & carryover items
  const extras = (existing.items || []).filter(
    (i) => i.source === 'EXTRA' || i.source === 'CARRYOVER',
  );

  // Merge incomes: keep extra incomes, refresh template incomes
  const extraIncomes = (existing.incomes || []).filter((i) => i.source === 'EXTRA');

  const updated: MonthlyBudgetRecord = stripUndefined({
    monthKey,
    incomes: [...freshIncomes, ...extraIncomes],
    items: [...mergedTemplateAndDebt, ...extras],
    updatedAt: Date.now(),
  });

  await getMonthsCol(userId).doc(monthKey).set(updated);
  return updated;
}

export async function getBudgetYearSummaryAction(
  userId: string,
  year: number,
): Promise<{
  months: MonthlySummaryItem[];
  categoryTotals: Record<string, number>;
  availableYears: number[];
}> {
  const currentYear = new Date().getFullYear();
  const defaultYears = [currentYear, currentYear + 1];
  if (!userId) return { months: [], categoryTotals: {}, availableYears: defaultYears };

  const startKey = `${year}-01`;
  const endKey = `${year}-12`;

  const [snap, allIdsSnap] = await Promise.all([
    getMonthsCol(userId)
      .where('monthKey', '>=', startKey)
      .where('monthKey', '<=', endKey)
      .get(),
    getMonthsCol(userId).select().get(),
  ]);

  let minYear = Math.min(currentYear, year);
  for (const doc of allIdsSnap.docs) {
    const parsedYear = Number(doc.id.split('-')[0]);
    if (parsedYear >= 2000 && parsedYear <= 2100 && parsedYear < minYear) {
      minYear = parsedYear;
    }
  }
  const maxYear = Math.max(currentYear + 1, year);
  const availableYears: number[] = [];
  for (let y = minYear; y <= maxYear; y++) {
    availableYears.push(y);
  }

  const recordMap = new Map<string, MonthlyBudgetRecord>();
  snap.docs.forEach((doc) => {
    const data = doc.data() as MonthlyBudgetRecord;
    recordMap.set(data.monthKey, data);
  });

  const categoryTotals: Record<string, number> = {};
  const months: MonthlySummaryItem[] = [];

  for (let m = 0; m < 12; m++) {
    const key = `${year}-${String(m + 1).padStart(2, '0')}`;
    const rec = recordMap.get(key);
    if (!rec) {
      months.push({
        monthKey: key,
        monthIndex: m,
        totalIncome: 0,
        totalExpenses: 0,
        totalPaid: 0,
        remaining: 0,
        initialized: false,
      });
      continue;
    }

    const totalIncome = (rec.incomes || []).reduce(
      (sum, i) => sum + (Number(i.amount) || 0),
      0,
    );
    let totalExpenses = 0;
    let totalPaid = 0;

    for (const item of rec.items || []) {
      const amt = Number(item.amount) || 0;
      totalExpenses += amt;
      if (item.paid) totalPaid += amt;
      const cat = item.category || 'OTHER';
      categoryTotals[cat] = (categoryTotals[cat] || 0) + amt;
    }

    months.push({
      monthKey: key,
      monthIndex: m,
      totalIncome,
      totalExpenses,
      totalPaid,
      remaining: totalIncome - totalExpenses,
      initialized: true,
    });
  }

  return { months, categoryTotals, availableYears };
}
