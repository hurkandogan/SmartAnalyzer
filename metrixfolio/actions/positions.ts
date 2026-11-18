'use server';

import { adminDb } from '@/utils/firebase-admin';
import { CollectionType } from '@/types/settings';
import { Asset, ClosedAsset } from '@/types/positions';
import { getExchangeRatesAction } from '@/actions/currency';
import { CurrencyConverter } from '@/utils/currency-math';

interface MarketData {
  symbol: string;
  price: number;
  currency: string;
  last_updated: number;
}

export async function getPortfolioSummaryAction(userId: string) {
  if (!userId) return null;
  try {
    const doc = await adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection('configuration')
      .doc('portfolio_summary')
      .get();
    return doc.exists ? doc.data() : null;
  } catch (error) {
    console.error('Error fetching portfolio summary:', error);
    return null;
  }
}

export async function getAssetsAction(userId: string): Promise<Asset[]> {
  if (!userId) return [];

  try {
    const assetsSnapshot = await adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection('assets')
      .get();

    const assets: Asset[] = assetsSnapshot.docs.map((doc) => {
      const data = doc.data();
      const symbol = data.symbol || '';
      const amount = parseFloat(data.amount) || 0;
      const multiplier = parseFloat(data.multiplier) || 1;
      const type = data.type || (data.secType === 'OPT' ? 'OPTION' : 'STOCK');

      // Use backend pre-calculated 3-currency metrics & prices directly
      const avgCost =
        data.prices?.avg_cost?.USD ??
        (parseFloat(data.avg_cost ?? data.avgCost) || 0);

      const currentPrice =
        data.prices?.current?.USD ??
        (parseFloat(data.current_price) || 0);

      const marketValue =
        data.metrics?.market_value?.USD ??
        (data.value !== undefined && data.value !== null && !isNaN(parseFloat(data.value))
          ? parseFloat(data.value)
          : data.market_value !== undefined && data.market_value !== null && !isNaN(parseFloat(data.market_value))
            ? parseFloat(data.market_value)
            : amount * currentPrice * multiplier);

      const unrealizedPnl =
        data.metrics?.unrealized_pnl?.USD ??
        (data.unrealized_pnl !== undefined && data.unrealized_pnl !== null && !isNaN(parseFloat(data.unrealized_pnl))
          ? parseFloat(data.unrealized_pnl)
          : (currentPrice - avgCost) * amount * multiplier);

      const resolvedBucket: 'core' | 'satellite' =
        data.bucket === 'core' || data.bucket === 'satellite'
          ? data.bucket
          : data.category_id === 'defensive'
            ? 'core'
            : 'satellite';

      return {
        id: doc.id,
        symbol,
        name: data.name || symbol,
        amount,
        avg_cost: avgCost,
        current_price: currentPrice,
        market_value: marketValue,
        unrealized_pnl: unrealizedPnl,
        currency: 'USD',
        source: data.source || 'MANUAL',
        category_id: data.category_id || 'uncategorized',
        multiplier,
        prices: data.prices || undefined,
        metrics: data.metrics || undefined,
        original_currency: data.original_currency || data.currency || 'USD',
        original_avg_cost: parseFloat(data.original_avg_cost ?? avgCost) || avgCost,
        original_current_price: currentPrice,
        strike: data.strike || '',
        right: data.right || '',
        expiry: data.expiry || '',
        type,
        sector: data.sector || null,
        industry: data.industry || null,
        bucket: resolvedBucket,
        cash_breakdown: data.cash_breakdown || null,
      };
    });

    return assets;
  } catch (error) {
    console.error('Error fetching assets:', error);
    return [];
  }
}

async function persistSymbolMapping(
  userId: string,
  symbol: string | undefined,
  categoryId: string | undefined,
  bucket: 'core' | 'satellite' | undefined,
  assetType?: string,
) {
  if (!userId || !symbol) return;
  if (assetType === 'OPTION' || assetType === 'CASH') return;
  const cleanSym = symbol.trim().toUpperCase();
  if (!cleanSym) return;

  const resolvedCat =
    categoryId && categoryId !== 'uncategorized'
      ? categoryId
      : bucket === 'core'
        ? 'defensive'
        : 'growth';
  const resolvedBucket: 'core' | 'satellite' =
    bucket === 'core' || bucket === 'satellite'
      ? bucket
      : resolvedCat === 'defensive'
        ? 'core'
        : 'satellite';

  try {
    await adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection('settings')
      .doc('preferences')
      .set(
        {
          symbol_mappings: {
            [cleanSym]: {
              category_id: resolvedCat,
              bucket: resolvedBucket,
            },
          },
        },
        { merge: true },
      );
  } catch (err) {
    console.error('Failed to persist symbol mapping:', err);
  }
}

export async function updateAssetCategoryAction(
  userId: string,
  assetId: string,
  categoryId: string,
  bucket?: 'core' | 'satellite',
) {
  if (!userId || !assetId || !categoryId) {
    return { success: false, message: 'Missing parameters.' };
  }

  try {
    const assetRef = adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection(CollectionType.ASSETS)
      .doc(assetId);

    const snap = await assetRef.get();
    const existing = snap.exists ? snap.data() : null;
    const resolvedBucket: 'core' | 'satellite' =
      bucket || (categoryId === 'defensive' ? 'core' : 'satellite');

    await assetRef.update({
      category_id: categoryId,
      bucket: resolvedBucket,
    });

    await persistSymbolMapping(
      userId,
      existing?.symbol,
      categoryId,
      resolvedBucket,
      existing?.type,
    );

    return { success: true, message: 'Category and bucket mapping saved permanently.' };
  } catch (error: any) {
    console.error('Update Category Error:', error);
    return { success: false, message: error.message };
  }
}

export async function updateAssetBucketAction(
  userId: string,
  assetId: string,
  symbol: string,
  bucket: 'core' | 'satellite',
) {
  if (!userId || !assetId || !bucket) {
    return { success: false, message: 'Missing parameters.' };
  }

  try {
    const assetRef = adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection(CollectionType.ASSETS)
      .doc(assetId);

    const snap = await assetRef.get();
    const existing = snap.exists ? snap.data() : null;
    const currentCat = existing?.category_id;
    const nextCat =
      bucket === 'core'
        ? 'defensive'
        : currentCat === 'defensive' || !currentCat || currentCat === 'uncategorized'
          ? 'growth'
          : currentCat;

    await assetRef.update({
      bucket,
      category_id: nextCat,
      updated_at: Math.floor(Date.now() / 1000),
    });

    await persistSymbolMapping(userId, symbol || existing?.symbol, nextCat, bucket, existing?.type);

    return { success: true, message: `Moved ${symbol} to ${bucket === 'core' ? 'Core Anchor' : 'Active Satellite'} bucket.` };
  } catch (error: any) {
    console.error('Update Asset Bucket Error:', error);
    return { success: false, message: error.message };
  }
}

export interface UpdateAssetData {
  symbol?: string;
  name?: string;
  amount?: number;
  avg_cost?: number;
  currency?: string;
  category_id?: string;
  bucket?: 'core' | 'satellite';
}

export async function updateAssetAction(
  userId: string,
  assetId: string,
  data: UpdateAssetData,
) {
  if (!userId || !assetId) {
    return { success: false, message: 'Missing parameters.' };
  }

  try {
    const assetRef = adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection(CollectionType.ASSETS)
      .doc(assetId);

    const existingSnap = await assetRef.get();
    const existingData = existingSnap.exists ? existingSnap.data() : null;
    const isIbkr = existingData?.source === 'IBKR' || assetId.startsWith('IBKR_');

    const updateData: any = {};

    const finalCategoryId = data.category_id ?? existingData?.category_id;
    const resolvedBucket: 'core' | 'satellite' =
      data.bucket === 'core' || data.bucket === 'satellite'
        ? data.bucket
        : finalCategoryId === 'defensive'
          ? 'core'
          : 'satellite';

    if (isIbkr) {
      // For IBKR-synced positions, broker is the source of truth for price/qty/cost.
      // Only allow updating category_id, bucket, and custom name.
      if (data.category_id !== undefined) updateData.category_id = data.category_id;
      if (data.name !== undefined) updateData.name = data.name;
      updateData.bucket = resolvedBucket;
    } else {
      if (data.symbol !== undefined) updateData.symbol = data.symbol.toUpperCase();
      if (data.name !== undefined) updateData.name = data.name;

      const mult = parseFloat(existingData?.multiplier || '1') || 1;
      const finalAmount =
        data.amount !== undefined && !isNaN(data.amount)
          ? data.amount
          : parseFloat(existingData?.amount || '0') || 0;
      const finalAvgCost =
        data.avg_cost !== undefined && !isNaN(data.avg_cost)
          ? data.avg_cost
          : parseFloat(existingData?.avg_cost || '0') || 0;

      if (data.amount !== undefined && !isNaN(data.amount)) {
        updateData.amount = data.amount.toString();
      }

      if (data.avg_cost !== undefined && !isNaN(data.avg_cost)) {
        updateData.avg_cost = data.avg_cost.toString();
        // Only initialize current_price if the manual asset has no price yet
        if (existingData?.current_price === undefined || existingData?.current_price === null) {
          updateData.current_price = data.avg_cost.toString();
        }
      }

      updateData.cost_basis_money = (finalAmount * finalAvgCost * mult).toString();

      if (data.currency !== undefined) updateData.currency = data.currency;
      if (data.category_id !== undefined) updateData.category_id = data.category_id;
      updateData.bucket = resolvedBucket;
    }

    updateData.updated_at = Math.floor(Date.now() / 1000);

    await assetRef.update(updateData);

    // Save symbol -> category & bucket mapping permanently so sold & rebought stocks remember their bucket!
    const symToSave = data.symbol || existingData?.symbol;
    if (finalCategoryId && finalCategoryId !== 'uncategorized') {
      await persistSymbolMapping(
        userId,
        symToSave,
        finalCategoryId,
        resolvedBucket,
        existingData?.type,
      );
    }

    return { success: true, message: 'Asset updated and symbol mapping saved permanently.' };
  } catch (error: any) {
    console.error('Update Asset Error:', error);
    return { success: false, message: error.message };
  }
}

export async function deleteAssetAction(userId: string, assetId: string) {
  if (!userId || !assetId) {
    return { success: false, message: 'Missing parameters.' };
  }

  try {
    await adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection(CollectionType.ASSETS)
      .doc(assetId)
      .delete();

    return { success: true, message: 'Asset deleted successfully.' };
  } catch (error: any) {
    console.error('Delete Asset Error:', error);
    return { success: false, message: error.message };
  }
}

export async function purgeZeroQuantityAssetsAction(
  userId: string,
  assetIds: string[],
) {
  if (!userId || assetIds.length === 0) return { success: true, deleted: 0 };

  try {
    const batch = adminDb.batch();
    assetIds.forEach((id) => {
      const ref = adminDb
        .collection(CollectionType.USERS)
        .doc(userId)
        .collection(CollectionType.ASSETS)
        .doc(id);
      batch.delete(ref);
    });
    await batch.commit();
    return { success: true, deleted: assetIds.length };
  } catch (error: any) {
    console.error('Purge Zero Qty Error:', error);
    return { success: false, deleted: 0 };
  }
}

export async function closeAssetAction(
  userId: string,
  assetId: string,
  closePrice: number,
) {
  if (!userId || !assetId) {
    return { success: false, message: 'Missing parameters.' };
  }

  try {
    const userRef = adminDb.collection(CollectionType.USERS).doc(userId);
    const assetRef = userRef.collection(CollectionType.ASSETS).doc(assetId);
    
    const assetDoc = await assetRef.get();
    if (!assetDoc.exists) {
      return { success: false, message: 'Asset not found.' };
    }

    const data = assetDoc.data()!;
    const amount = parseFloat(data.amount) || 0;
    const avgCost = parseFloat(data.avg_cost) || 0;
    const multiplier = parseFloat(data.multiplier) || 1;
    
    const realizedPnl = (closePrice - avgCost) * amount * multiplier;

    const closedPositionRef = userRef.collection('closed_positions').doc(assetId);
    
    await closedPositionRef.set({
      ...data,
      close_price: closePrice.toString(),
      close_date: Math.floor(Date.now() / 1000),
      realized_pnl: realizedPnl.toString(),
      updated_at: Math.floor(Date.now() / 1000),
    });

    await assetRef.delete();

    return { success: true, message: 'Position closed and recorded.' };
  } catch (error: any) {
    console.error('Close Asset Error:', error);
    return { success: false, message: error.message };
  }
}

export async function getClosedAssetsAction(userId: string): Promise<ClosedAsset[]> {
  if (!userId) return [];

  try {
    const [closedSnapshot, rates] = await Promise.all([
      adminDb
        .collection(CollectionType.USERS)
        .doc(userId)
        .collection('closed_positions')
        .orderBy('close_date', 'desc')
        .get(),
      getExchangeRatesAction(),
    ]);

    return closedSnapshot.docs.map((doc) => {
      const data = doc.data();
      const currency = data.currency || 'USD';
      return {
        id: doc.id,
        symbol: data.symbol,
        name: data.name || '',
        amount: parseFloat(data.amount) || 0,
        avg_cost: parseFloat(data.avg_cost) || 0,
        current_price: parseFloat(data.current_price) || 0,
        close_price: parseFloat(data.close_price) || 0,
        realized_pnl: parseFloat(data.realized_pnl) || 0,
        unrealized_pnl: 0, // Not applicable for closed positions but required by type
        close_date: data.close_date,
        currency: 'USD',
        source: data.source || 'MANUAL',
        category_id: data.category_id || 'uncategorized',
        multiplier: parseFloat(data.multiplier) || 1,
      };
    });
  } catch (error) {
    console.error('Error fetching closed assets:', error);
    return [];
  }
}

export async function deleteClosedAssetAction(userId: string, assetId: string) {
  if (!userId || !assetId) {
    return { success: false, message: 'Missing parameters.' };
  }

  try {
    await adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection('closed_positions')
      .doc(assetId)
      .delete();

    return { success: true, message: 'Historical trade deleted successfully.' };
  } catch (error: any) {
    console.error('Delete Closed Asset Error:', error);
    return { success: false, message: error.message };
  }
}

export async function updateClosedAssetAction(
  userId: string,
  assetId: string,
  data: {
    amount?: number;
    avg_cost?: number;
    close_price?: number;
    currency?: string;
  },
) {
  if (!userId || !assetId) {
    return { success: false, message: 'Missing parameters.' };
  }

  try {
    const assetRef = adminDb
      .collection(CollectionType.USERS)
      .doc(userId)
      .collection('closed_positions')
      .doc(assetId);

    const doc = await assetRef.get();
    if (!doc.exists) return { success: false, message: 'Trade not found.' };

    const existingData = doc.data()!;
    const updateData: any = {};

    if (data.amount !== undefined) updateData.amount = data.amount.toString();
    if (data.avg_cost !== undefined) updateData.avg_cost = data.avg_cost.toString();
    if (data.close_price !== undefined) updateData.close_price = data.close_price.toString();
    if (data.currency !== undefined) updateData.currency = data.currency;

    // Recalculate realized PnL
    const finalAmount = data.amount ?? parseFloat(existingData.amount);
    const finalAvgCost = data.avg_cost ?? parseFloat(existingData.avg_cost);
    const finalClosePrice = data.close_price ?? parseFloat(existingData.close_price);
    const multiplier = parseFloat(existingData.multiplier) || 1;

    const realizedPnl = (finalClosePrice - finalAvgCost) * finalAmount * multiplier;
    updateData.realized_pnl = realizedPnl.toString();
    updateData.updated_at = Math.floor(Date.now() / 1000);

    await assetRef.update(updateData);

    return { success: true, message: 'Historical trade updated successfully.' };
  } catch (error: any) {
    console.error('Update Closed Asset Error:', error);
    return { success: false, message: error.message };
  }
}

