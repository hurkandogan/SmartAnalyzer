'use server';

import { adminDb } from '@/utils/firebase-admin';
import { Debt, DEFAULT_GERMAN_BANKS } from '@/types/debt';

const getCollectionRef = (userId: string) =>
  adminDb.collection('users').doc(userId).collection('debts');

function sanitizeDebtPayload(
  data: Partial<Omit<Debt, 'id' | 'created_at'>>,
): Record<string, any> {
  const clean: Record<string, any> = {};

  if (data.name !== undefined) clean.name = String(data.name).trim();
  if (data.amount !== undefined) clean.amount = Number(data.amount) || 0;
  if (data.currency !== undefined) clean.currency = data.currency;
  if (data.bank !== undefined) clean.bank = String(data.bank).trim();
  if (data.type !== undefined) clean.type = data.type;
  if (data.original_amount !== undefined) {
    clean.original_amount = Number(data.original_amount) || 0;
  }
  if (data.interest_rate !== undefined) {
    clean.interest_rate = Number(data.interest_rate) || 0;
  }
  if (data.monthly_payment !== undefined) {
    clean.monthly_payment = Number(data.monthly_payment) || 0;
  }
  if (data.payment_day !== undefined) {
    const day = Math.round(Number(data.payment_day));
    clean.payment_day = day >= 1 && day <= 31 ? day : null;
  }
  if (data.start_date !== undefined) clean.start_date = data.start_date || '';
  if (data.end_date !== undefined) clean.end_date = data.end_date || '';
  if (data.zinsbindung_end !== undefined) {
    clean.zinsbindung_end = data.zinsbindung_end || '';
  }
  if (data.schlussrate !== undefined) {
    clean.schlussrate = Number(data.schlussrate) || 0;
  }
  if (data.sondertilgung_pct !== undefined) {
    clean.sondertilgung_pct = Number(data.sondertilgung_pct) || 0;
  }
  if (data.interest_included !== undefined) {
    clean.interest_included = Boolean(data.interest_included);
  }
  if (data.include_in_budget !== undefined) {
    clean.include_in_budget = Boolean(data.include_in_budget);
  }
  if (data.budget_label !== undefined) {
    clean.budget_label = String(data.budget_label).trim();
  }
  if (data.status !== undefined) {
    clean.status = data.status === 'PAID_OFF' ? 'PAID_OFF' : 'ACTIVE';
  }
  if (data.paid_off_date !== undefined) {
    clean.paid_off_date = data.paid_off_date || '';
  }
  if (data.notes !== undefined) clean.notes = String(data.notes).trim();

  return clean;
}

export async function addDebtAction(
  userId: string,
  data: Omit<Debt, 'id' | 'created_at'>,
) {
  if (!userId) return { success: false, message: 'User not authenticated' };

  try {
    const docRef = getCollectionRef(userId).doc();
    const sanitized = sanitizeDebtPayload(data);

    const newDebt: Debt = {
      ...sanitized,
      id: docRef.id,
      name: sanitized.name || 'Unnamed Debt',
      amount: sanitized.amount ?? 0,
      currency: sanitized.currency || 'EUR',
      created_at: Date.now(),
    };

    await docRef.set(newDebt);

    return { success: true, message: 'Debt added', id: docRef.id };
  } catch (error: any) {
    console.error('Add Debt Error:', error);
    return { success: false, message: error.message };
  }
}

export async function getDebtsAction(userId: string): Promise<Debt[]> {
  if (!userId) return [];

  try {
    const snapshot = await getCollectionRef(userId)
      .orderBy('created_at', 'desc')
      .get();

    return snapshot.docs.map((doc) => doc.data() as Debt);
  } catch (error) {
    console.error('Get Debts Error:', error);
    return [];
  }
}

export async function updateDebtAction(
  userId: string,
  debtId: string,
  data: Partial<Omit<Debt, 'id' | 'created_at'>>,
) {
  if (!userId) return { success: false, message: 'User not authenticated' };

  try {
    const dataToUpdate = sanitizeDebtPayload(data);
    await getCollectionRef(userId).doc(debtId).update(dataToUpdate);
    return { success: true, message: 'Debt updated' };
  } catch (error: any) {
    console.error('Update Debt Error:', error);
    return { success: false, message: error.message };
  }
}

export async function deleteDebtAction(userId: string, debtId: string) {
  if (!userId) return { success: false, message: 'User not authenticated' };

  try {
    await getCollectionRef(userId).doc(debtId).delete();
    return { success: true, message: 'Debt deleted' };
  } catch (error: any) {
    console.error('Delete Debt Error:', error);
    return { success: false, message: error.message };
  }
}

export async function getDebtBanksAction(userId: string): Promise<string[]> {
  if (!userId) return DEFAULT_GERMAN_BANKS;
  try {
    const docSnap = await adminDb
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc('debt_banks')
      .get();

    if (docSnap.exists) {
      const banks = docSnap.data()?.banks;
      if (Array.isArray(banks) && banks.length > 0) {
        return banks.filter((b): b is string => typeof b === 'string' && b.trim().length > 0);
      }
    }
    return DEFAULT_GERMAN_BANKS;
  } catch (error) {
    console.error('Get Debt Banks Error:', error);
    return DEFAULT_GERMAN_BANKS;
  }
}

export async function saveDebtBanksAction(
  userId: string,
  banks: string[],
): Promise<{ success: boolean; message?: string }> {
  if (!userId) return { success: false, message: 'User not authenticated' };
  try {
    const cleaned = Array.from(
      new Set(banks.map((b) => b.trim()).filter((b) => b.length > 0)),
    );
    await adminDb
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc('debt_banks')
      .set({ banks: cleaned, updated_at: Date.now() }, { merge: true });
    return { success: true };
  } catch (error: any) {
    console.error('Save Debt Banks Error:', error);
    return { success: false, message: error.message };
  }
}
