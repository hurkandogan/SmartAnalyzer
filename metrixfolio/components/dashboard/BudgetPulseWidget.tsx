'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthProvider';
import {
  getBudgetConfigAction,
  getOrInitMonthBudgetAction,
  saveMonthBudgetAction,
} from '@/actions/budget';
import {
  formatMonthKey,
  MONTH_NAMES,
  MONTH_SHORT,
  MonthlyBudgetLineItem,
  MonthlyBudgetRecord,
} from '@/types/budget';
import { FiCheck, FiArrowRight, FiCalendar } from 'react-icons/fi';

function formatMoney(val: number, currency: 'EUR' | 'USD' = 'EUR') {
  const sym = currency === 'USD' ? '$' : '€';
  return `${sym}${val.toLocaleString('de-DE', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function BudgetPulseWidget() {
  const { dataUid, hasFeature } = useAuth();
  const hasBudgetAccess = hasFeature('budget');

  const [record, setRecord] = useState<MonthlyBudgetRecord | null>(null);
  const [currency, setCurrency] = useState<'EUR' | 'USD'>('EUR');
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth0 = now.getMonth();
  const todayDay = now.getDate();
  const monthKey = formatMonthKey(curYear, curMonth0);
  const monthLabel = `${MONTH_NAMES[curMonth0]} ${curYear}`;
  const monthShort = MONTH_SHORT[curMonth0];

  const loadBudget = useCallback(async () => {
    if (!dataUid || !hasBudgetAccess) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [cfg, rec] = await Promise.all([
        getBudgetConfigAction(dataUid),
        getOrInitMonthBudgetAction(dataUid, monthKey),
      ]);
      setCurrency(cfg.currency || 'EUR');
      setRecord(rec);
    } catch (err) {
      console.error('BudgetPulseWidget load error:', err);
    } finally {
      setLoading(false);
    }
  }, [dataUid, hasBudgetAccess, monthKey]);

  useEffect(() => {
    loadBudget();
  }, [loadBudget]);

  const stats = useMemo(() => {
    const items = record?.items || [];
    const totalExpenses = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const totalPaid = items
      .filter((it) => it.paid)
      .reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const totalPending = Math.max(0, totalExpenses - totalPaid);
    const paidPct = totalExpenses > 0 ? Math.min(100, Math.round((totalPaid / totalExpenses) * 100)) : 100;

    const pendingItems = items
      .filter((it) => !it.paid && (Number(it.amount) || 0) > 0)
      .sort((a, b) => {
        const da = a.paymentDay ?? 99;
        const db = b.paymentDay ?? 99;
        if (da !== db) return da - db;
        return (Number(b.amount) || 0) - (Number(a.amount) || 0);
      });

    return {
      totalCount: items.length,
      totalExpenses,
      totalPaid,
      totalPending,
      paidPct,
      pendingItems,
    };
  }, [record]);

  const handleMarkPaid = async (item: MonthlyBudgetLineItem) => {
    if (!dataUid || !record || togglingId) return;
    setTogglingId(item.id);
    const updated: MonthlyBudgetRecord = {
      ...record,
      items: record.items.map((it) => (it.id === item.id ? { ...it, paid: true } : it)),
      updatedAt: Date.now(),
    };
    setRecord(updated);
    try {
      await saveMonthBudgetAction(dataUid, updated);
    } catch (err) {
      console.error('Failed to mark budget item paid:', err);
      loadBudget();
    } finally {
      setTogglingId(null);
    }
  };

  if (!hasBudgetAccess) return null;

  return (
    <div className="card bg-base-100 shadow-xl flex flex-col">
      <div className="card-body p-4 flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-extrabold text-base flex items-center gap-2">
            <span>💳</span>
            <span>{monthLabel} Bills</span>
          </h2>
          <Link
            href="/budget"
            className="btn btn-ghost btn-xs text-xs text-primary gap-1 hover:bg-primary/10"
          >
            <span>Budget</span>
            <FiArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {loading ? (
          <div className="py-6 flex items-center justify-center">
            <span className="loading loading-spinner loading-sm text-primary" />
          </div>
        ) : (
          <>
            {/* Pending / Paid Summary Strip + Progress Bar */}
            <div className="bg-base-200/70 border border-base-content/5 rounded-xl p-3 space-y-2">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase font-bold opacity-55 tracking-wider">
                    Pending ({stats.pendingItems.length} left)
                  </div>
                  <div
                    className={`text-xl font-mono font-black leading-tight ${
                      stats.totalPending > 0 ? 'text-warning' : 'text-success'
                    }`}
                  >
                    {formatMoney(stats.totalPending, currency)}
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[10px] uppercase opacity-55">Paid / Total</div>
                  <div className="text-xs font-bold">
                    <span className="text-success">{formatMoney(stats.totalPaid, currency)}</span>
                    <span className="opacity-45"> / {formatMoney(stats.totalExpenses, currency)}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <div className="w-full h-1.5 rounded-full bg-base-300 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      stats.paidPct >= 100 ? 'bg-success' : 'bg-primary'
                    }`}
                    style={{ width: `${stats.paidPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] opacity-60 font-mono">
                  <span>{stats.paidPct}% Paid</span>
                  <span>{stats.totalCount - stats.pendingItems.length}/{stats.totalCount} items</span>
                </div>
              </div>
            </div>

            {/* Upcoming Pending Payments List */}
            {stats.pendingItems.length === 0 ? (
              <div className="rounded-xl bg-success/10 border border-success/25 px-3 py-4 text-center space-y-1">
                <div className="text-sm font-bold text-success">
                  ✅ All {MONTH_NAMES[curMonth0]} bills paid!
                </div>
                <div className="text-[11px] opacity-65">
                  No remaining pending payments for this month.
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1 custom-scrollbar">
                {stats.pendingItems.map((item) => {
                  const day = item.paymentDay;
                  const isOverdue = typeof day === 'number' && day < todayDay;
                  const isDueSoon = typeof day === 'number' && day >= todayDay && day - todayDay <= 3;

                  const datePillCls = isOverdue
                    ? 'bg-error/15 text-error border-error/30'
                    : isDueSoon
                      ? 'bg-warning/15 text-warning border-warning/35'
                      : 'bg-base-300/70 text-base-content/75 border-base-content/10';

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-base-200/50 hover:bg-base-200 border border-base-content/5 transition-colors text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold shrink-0 flex items-center gap-1 ${datePillCls}`}
                          title={
                            isOverdue
                              ? 'Payment day passed'
                              : isDueSoon
                                ? 'Due within 3 days'
                                : 'Scheduled payment day'
                          }
                        >
                          {typeof day === 'number' ? (
                            `${monthShort} ${day}`
                          ) : (
                            <FiCalendar className="w-2.5 h-2.5 opacity-60" />
                          )}
                        </span>
                        <span className="font-semibold truncate" title={item.name}>
                          {item.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold">
                          {formatMoney(Number(item.amount) || 0, currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleMarkPaid(item)}
                          disabled={togglingId === item.id}
                          title="Mark as paid"
                          className="btn btn-ghost btn-xs btn-circle h-5 w-5 min-h-0 border border-base-content/15 hover:border-success hover:bg-success/15 hover:text-success"
                        >
                          <FiCheck className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
