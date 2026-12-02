'use server';

import { adminAuth, adminDb } from '@/utils/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  FeatureKey,
  isValidFeatureKey,
  ManagedUserAccess,
  resolveUserFeatures,
  SystemHealthItem,
  UserRole,
  WorkspaceBackupResult,
} from '@/types/features';

async function verifyOwner(idToken: string): Promise<string> {
  if (!idToken) {
    throw new Error('Unauthorized: Missing authentication token');
  }

  const decoded = await adminAuth.verifyIdToken(idToken);
  const callerDoc = await adminDb.collection('users').doc(decoded.uid).get();
  const callerRole = callerDoc.exists ? callerDoc.data()?.role : null;

  if (callerRole !== 'owner') {
    throw new Error('Forbidden: Owner privileges required');
  }

  return decoded.uid;
}

function extractNameParts(
  authUser: { uid: string; email?: string; displayName?: string },
  data?: FirebaseFirestore.DocumentData,
): { firstName: string; lastName: string; displayName: string } {
  const firstName =
    (typeof data?.firstName === 'string' && data.firstName.trim()) ||
    (typeof data?.first_name === 'string' && data.first_name.trim()) ||
    (typeof data?.name === 'string' && data.name.trim()) ||
    '';
  const lastName =
    (typeof data?.lastName === 'string' && data.lastName.trim()) ||
    (typeof data?.last_name === 'string' && data.last_name.trim()) ||
    (typeof data?.lastname === 'string' && data.lastname.trim()) ||
    (typeof data?.surname === 'string' && data.surname.trim()) ||
    '';

  let displayName = '';
  if (firstName && lastName) {
    displayName = `${firstName} ${lastName}`;
  } else if (authUser.displayName?.trim()) {
    displayName = authUser.displayName.trim();
  } else if (typeof data?.displayName === 'string' && data.displayName.trim()) {
    displayName = data.displayName.trim();
  } else if (firstName) {
    displayName = firstName;
  } else {
    displayName = authUser.email?.split('@')[0] || authUser.uid;
  }

  // Fallback split from displayName if firstName/lastName not separately stored
  let resolvedFirst = firstName;
  let resolvedLast = lastName;
  if (!resolvedFirst && !resolvedLast && authUser.displayName?.trim()) {
    const parts = authUser.displayName.trim().split(/\s+/);
    resolvedFirst = parts[0] || '';
    resolvedLast = parts.slice(1).join(' ');
  }

  return { firstName: resolvedFirst, lastName: resolvedLast, displayName };
}

function serializeFirestoreValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp || typeof val?.toDate === 'function') {
    return val.toDate().toISOString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.map(serializeFirestoreValue);
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

function extractIsoTimestamp(
  data?: FirebaseFirestore.DocumentData,
  updateTime?: Timestamp,
): string | null {
  const candidates = [
    data?.last_updated,
    data?.updated_at,
    data?.updatedAt,
    data?.timestamp,
    data?.synced_at,
  ];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'string') {
      const d = new Date(c);
      if (!isNaN(d.getTime())) return d.toISOString();
    } else if (typeof c === 'number') {
      const d = new Date(c);
      if (!isNaN(d.getTime())) return d.toISOString();
    } else if (typeof c?.toDate === 'function') {
      return c.toDate().toISOString();
    }
  }
  if (updateTime && typeof updateTime.toDate === 'function') {
    return updateTime.toDate().toISOString();
  }
  return null;
}

export async function listUsersAccessAction(idToken: string): Promise<{
  success: boolean;
  users?: ManagedUserAccess[];
  error?: string;
}> {
  try {
    await verifyOwner(idToken);

    const listResult = await adminAuth.listUsers(1000);
    const authUsers = listResult.users;

    if (authUsers.length === 0) {
      return { success: true, users: [] };
    }

    const docRefs = authUsers.map((u) => adminDb.collection('users').doc(u.uid));
    const docSnaps = await adminDb.getAll(...docRefs);

    const users: ManagedUserAccess[] = authUsers.map((authUser, idx) => {
      const data = docSnaps[idx]?.exists ? docSnaps[idx].data() : undefined;
      const role: UserRole = data?.role === 'owner' ? 'owner' : 'user';
      const isOwner = role === 'owner';
      const rawLinked = data?.linkedDataUid;
      const linkedDataUid =
        !isOwner && typeof rawLinked === 'string' && rawLinked.trim().length > 0
          ? rawLinked.trim()
          : null;

      const { firstName, lastName, displayName } = extractNameParts(authUser, data);

      return {
        uid: authUser.uid,
        email: authUser.email || '(no email)',
        displayName,
        firstName,
        lastName,
        role,
        disabled: Boolean(authUser.disabled),
        linkedDataUid,
        features: resolveUserFeatures(data?.features, isOwner),
        lastSignInTime: authUser.metadata.lastSignInTime,
        createdAt: authUser.metadata.creationTime,
      };
    });

    // Sort: owner first, then alphabetically by displayName
    users.sort((a, b) => {
      if (a.role === 'owner' && b.role !== 'owner') return -1;
      if (a.role !== 'owner' && b.role === 'owner') return 1;
      return a.displayName.localeCompare(b.displayName);
    });

    return { success: true, users };
  } catch (error: any) {
    console.error('listUsersAccessAction error:', error);
    return {
      success: false,
      error: error?.message || 'Failed to load users',
    };
  }
}

export async function createUserAccountAction(
  idToken: string,
  payload: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    linkedDataUid: string | null;
  },
): Promise<{ success: boolean; uid?: string; error?: string }> {
  try {
    await verifyOwner(idToken);

    const email = payload.email?.trim().toLowerCase();
    const password = payload.password?.trim();
    const firstName = payload.firstName?.trim() || '';
    const lastName = payload.lastName?.trim() || '';
    const displayName = `${firstName} ${lastName}`.trim() || email?.split('@')[0] || '';

    if (!email || !password || password.length < 6) {
      return {
        success: false,
        error: 'Valid email and password (min 6 characters) are required',
      };
    }

    const normalizedLink =
      typeof payload.linkedDataUid === 'string' && payload.linkedDataUid.trim().length > 0
        ? payload.linkedDataUid.trim()
        : null;

    if (normalizedLink) {
      await adminAuth.getUser(normalizedLink);
      const sourceSnap = await adminDb.collection('users').doc(normalizedLink).get();
      if (sourceSnap.exists && sourceSnap.data()?.linkedDataUid) {
        return {
          success: false,
          error: 'Cannot link to an account that is already linked to another user',
        };
      }
    }

    const created = await adminAuth.createUser({
      email,
      password,
      displayName: displayName || undefined,
    });

    const userDoc: Record<string, any> = {
      email,
      firstName,
      lastName,
      displayName,
      role: 'user',
      features: resolveUserFeatures(null, false),
      created_at: new Date().toISOString(),
    };
    if (normalizedLink) {
      userDoc.linkedDataUid = normalizedLink;
    }

    await adminDb.collection('users').doc(created.uid).set(userDoc, { merge: true });

    return { success: true, uid: created.uid };
  } catch (error: any) {
    console.error('createUserAccountAction error:', error);
    return {
      success: false,
      error: error?.message || 'Failed to create user',
    };
  }
}

export async function updateUserProfileAdminAction(
  idToken: string,
  targetUid: string,
  payload: {
    firstName: string;
    lastName: string;
    password?: string;
    disabled?: boolean;
  },
): Promise<{ success: boolean; error?: string }> {
  try {
    const ownerUid = await verifyOwner(idToken);
    if (!targetUid) {
      return { success: false, error: 'Invalid user ID' };
    }

    const isSelf = targetUid === ownerUid;
    if (isSelf && payload.disabled) {
      return { success: false, error: 'Owner account cannot be disabled' };
    }

    const firstName = payload.firstName?.trim() || '';
    const lastName = payload.lastName?.trim() || '';
    const displayName = `${firstName} ${lastName}`.trim();

    const authUpdate: Record<string, any> = {};
    if (displayName) {
      authUpdate.displayName = displayName;
    }
    if (payload.password && payload.password.trim().length > 0) {
      if (payload.password.trim().length < 6) {
        return { success: false, error: 'Password must be at least 6 characters' };
      }
      authUpdate.password = payload.password.trim();
    }
    if (typeof payload.disabled === 'boolean' && !isSelf) {
      authUpdate.disabled = payload.disabled;
    }

    if (Object.keys(authUpdate).length > 0) {
      await adminAuth.updateUser(targetUid, authUpdate);
    }

    await adminDb
      .collection('users')
      .doc(targetUid)
      .set(
        {
          firstName,
          lastName,
          ...(displayName ? { displayName } : {}),
        },
        { merge: true },
      );

    return { success: true };
  } catch (error: any) {
    console.error('updateUserProfileAdminAction error:', error);
    return {
      success: false,
      error: error?.message || 'Failed to update user profile',
    };
  }
}

export async function updateUserFeatureAction(
  idToken: string,
  targetUid: string,
  featureKey: FeatureKey,
  enabled: boolean,
): Promise<{ success: boolean; error?: string }> {
  try {
    const ownerUid = await verifyOwner(idToken);

    if (!targetUid || !isValidFeatureKey(featureKey)) {
      return { success: false, error: 'Invalid user or feature key' };
    }

    if (targetUid === ownerUid) {
      return { success: false, error: 'Owner features cannot be disabled' };
    }

    const targetRef = adminDb.collection('users').doc(targetUid);
    const targetSnap = await targetRef.get();
    if (targetSnap.exists && targetSnap.data()?.role === 'owner') {
      return { success: false, error: 'Cannot modify another owner' };
    }

    await targetRef.set(
      {
        features: {
          [featureKey]: Boolean(enabled),
        },
      },
      { merge: true },
    );

    return { success: true };
  } catch (error: any) {
    console.error('updateUserFeatureAction error:', error);
    return {
      success: false,
      error: error?.message || 'Failed to update feature',
    };
  }
}

export async function updateUserDataLinkAction(
  idToken: string,
  targetUid: string,
  linkedDataUid: string | null,
): Promise<{ success: boolean; linkedDataUid?: string | null; error?: string }> {
  try {
    const ownerUid = await verifyOwner(idToken);

    if (!targetUid) {
      return { success: false, error: 'Invalid target user' };
    }

    if (targetUid === ownerUid) {
      return { success: false, error: 'Owner always uses own data' };
    }

    const targetRef = adminDb.collection('users').doc(targetUid);
    const targetSnap = await targetRef.get();
    if (targetSnap.exists && targetSnap.data()?.role === 'owner') {
      return { success: false, error: 'Cannot modify another owner' };
    }

    const normalizedLink =
      typeof linkedDataUid === 'string' && linkedDataUid.trim().length > 0
        ? linkedDataUid.trim()
        : null;

    if (!normalizedLink || normalizedLink === targetUid) {
      await targetRef.set({ linkedDataUid: FieldValue.delete() }, { merge: true });
      return { success: true, linkedDataUid: null };
    }

    // Verify source user exists and is not itself linked to another user (prevent chains/cycles)
    await adminAuth.getUser(normalizedLink);
    const sourceSnap = await adminDb.collection('users').doc(normalizedLink).get();
    if (sourceSnap.exists && sourceSnap.data()?.linkedDataUid) {
      return {
        success: false,
        error: 'Cannot link to an account that is already linked to another user',
      };
    }

    await targetRef.set({ linkedDataUid: normalizedLink }, { merge: true });
    return { success: true, linkedDataUid: normalizedLink };
  } catch (error: any) {
    console.error('updateUserDataLinkAction error:', error);
    return {
      success: false,
      error: error?.message || 'Failed to update data sharing setting',
    };
  }
}

async function dumpSubcollections(
  docRef: FirebaseFirestore.DocumentReference,
  stats: Record<string, number>,
  depth = 0,
): Promise<Record<string, Record<string, any>>> {
  if (depth > 2) return {};
  const subcols = await docRef.listCollections();
  const result: Record<string, Record<string, any>> = {};

  for (const col of subcols) {
    const snap = await col.get();
    const colData: Record<string, any> = {};
    stats[col.id] = (stats[col.id] || 0) + snap.size;

    for (const doc of snap.docs) {
      const entry: Record<string, any> = {
        ...serializeFirestoreValue(doc.data()),
      };
      const nested = await dumpSubcollections(doc.ref, stats, depth + 1);
      if (Object.keys(nested).length > 0) {
        entry._subcollections = nested;
      }
      colData[doc.id] = entry;
    }

    result[col.id] = colData;
  }

  return result;
}

export async function exportWorkspaceBackupAction(
  idToken: string,
  targetUid?: string,
): Promise<WorkspaceBackupResult> {
  try {
    const ownerUid = await verifyOwner(idToken);
    const uidToExport = targetUid?.trim() || ownerUid;

    const userDocRef = adminDb.collection('users').doc(uidToExport);
    const userDocSnap = await userDocRef.get();

    const collectionStats: Record<string, number> = {};
    const subcollections = await dumpSubcollections(userDocRef, collectionStats, 0);

    const exportedAt = new Date().toISOString();
    const totalDocuments =
      (userDocSnap.exists ? 1 : 0) +
      Object.values(collectionStats).reduce((sum, n) => sum + n, 0);

    const backupPayload = {
      meta: {
        exportedAt,
        workspaceUid: uidToExport,
        totalDocuments,
        collections: collectionStats,
      },
      profile: userDocSnap.exists ? serializeFirestoreValue(userDocSnap.data()) : null,
      subcollections,
    };

    const dateTag = exportedAt.slice(0, 10);
    return {
      success: true,
      filename: `metrixfolio-backup-${dateTag}.json`,
      json: JSON.stringify(backupPayload, null, 2),
      stats: {
        collections: collectionStats,
        totalDocuments,
        exportedAt,
      },
    };
  } catch (error: any) {
    console.error('exportWorkspaceBackupAction error:', error);
    return {
      success: false,
      error: error?.message || 'Failed to export backup',
    };
  }
}

export async function getSystemHealthAction(idToken: string): Promise<{
  success: boolean;
  items?: SystemHealthItem[];
  error?: string;
}> {
  try {
    const ownerUid = await verifyOwner(idToken);

    const [
      ownerSnap,
      marketStatusSnap,
      macroCalendarSnap,
      droppedAnalysesSnap,
      currenciesSnap,
      assetsSnap,
    ] = await Promise.all([
      adminDb.collection('users').doc(ownerUid).get(),
      adminDb.collection('screener').doc('market_status').get(),
      adminDb.collection('screener').doc('macro_calendar').get(),
      adminDb.collection('screener').doc('dropped_analyses').get(),
      adminDb.collection('currencies').get(),
      adminDb.collection('assets').count().get(),
    ]);

    const nowMs = Date.now();
    const calcStatus = (
      iso: string | null,
      healthyHours: number,
      staleHours: number,
    ): SystemHealthItem['status'] => {
      if (!iso) return 'unknown';
      const diffHours = (nowMs - new Date(iso).getTime()) / (1000 * 60 * 60);
      if (diffHours <= healthyHours) return 'healthy';
      if (diffHours <= staleHours) return 'stale';
      return 'error';
    };

    const portfolioTs = extractIsoTimestamp(
      ownerSnap.exists ? ownerSnap.data() : undefined,
      ownerSnap.updateTime,
    );

    const marketTs = extractIsoTimestamp(
      marketStatusSnap.exists ? marketStatusSnap.data() : undefined,
      marketStatusSnap.updateTime,
    );
    const marketLight = marketStatusSnap.exists
      ? marketStatusSnap.data()?.regime?.overall_light
      : undefined;

    const macroTs = extractIsoTimestamp(
      macroCalendarSnap.exists ? macroCalendarSnap.data() : undefined,
      macroCalendarSnap.updateTime,
    );

    const analysisTs = extractIsoTimestamp(
      droppedAnalysesSnap.exists ? droppedAnalysesSnap.data() : undefined,
      droppedAnalysesSnap.updateTime,
    );
    const trackedAssetsCount = assetsSnap.data().count;

    let latestCurrencyTs: string | null = null;
    for (const doc of currenciesSnap.docs) {
      const ts = extractIsoTimestamp(doc.data(), doc.updateTime);
      if (ts && (!latestCurrencyTs || ts > latestCurrencyTs)) {
        latestCurrencyTs = ts;
      }
    }

    const items: SystemHealthItem[] = [
      {
        id: 'portfolio_sync',
        label: 'Portfolio Sync (IBKR)',
        description: 'Owner portfolio & 3-currency totals',
        lastUpdated: portfolioTs,
        status: calcStatus(portfolioTs, 2, 24),
      },
      {
        id: 'currencies',
        label: 'Exchange Rates',
        description: `${currenciesSnap.size} currency pairs cached`,
        lastUpdated: latestCurrencyTs,
        status: calcStatus(latestCurrencyTs, 6, 48),
      },
      {
        id: 'market_status',
        label: 'Market Weather / Regime',
        description: marketLight
          ? `Current regime: ${String(marketLight).toUpperCase()}`
          : 'Market status sync',
        lastUpdated: marketTs,
        status: calcStatus(marketTs, 24, 72),
      },
      {
        id: 'macro_calendar',
        label: 'Macro Calendar',
        description: 'Weekly economic events feed (Mon 08:00)',
        lastUpdated: macroTs,
        status: calcStatus(macroTs, 172, 196),
      },
      {
        id: 'analysis_bot',
        label: 'Analysis Bot',
        description: `${trackedAssetsCount} analyzed tickers (Mon–Fri 08:00)`,
        lastUpdated: analysisTs,
        status: calcStatus(analysisTs, 26, 80),
      },
    ];

    return { success: true, items };
  } catch (error: any) {
    console.error('getSystemHealthAction error:', error);
    return {
      success: false,
      error: error?.message || 'Failed to load system health',
    };
  }
}

export interface UserTelegramConfigRow {
  uid: string;
  displayName: string;
  email: string;
  role: string;
  chatId: string;
  username: string;
  enabled: boolean;
}

export async function listUserTelegramConfigsAction(idToken: string): Promise<{
  success: boolean;
  users?: UserTelegramConfigRow[];
  botUsername?: string;
  error?: string;
}> {
  try {
    await verifyOwner(idToken);

    const [usersSnap, authList, botCfgSnap] = await Promise.all([
      adminDb.collection('users').get(),
      adminAuth.listUsers(100),
      adminDb.collection('screener').doc('telegram_config').get(),
    ]);

    const authMap = new Map(authList.users.map((u) => [u.uid, u]));
    const rows: UserTelegramConfigRow[] = await Promise.all(
      usersSnap.docs.map(async (uDoc) => {
        const uData = uDoc.data() || {};
        const authUser = authMap.get(uDoc.id);
        const { displayName } = extractNameParts(
          { uid: uDoc.id, email: authUser?.email || uData.email, displayName: authUser?.displayName },
          uData,
        );
        const tgSnap = await adminDb
          .collection('users')
          .doc(uDoc.id)
          .collection('configuration')
          .doc('telegram')
          .get();
        const tg = tgSnap.exists ? tgSnap.data() || {} : {};
        return {
          uid: uDoc.id,
          displayName,
          email: authUser?.email || uData.email || '',
          role: String(uData.role || 'user'),
          chatId: String(tg.chat_id || tg.chatId || ''),
          username: String(tg.username || ''),
          enabled: tg.enabled !== false && Boolean(tg.chat_id || tg.chatId),
        };
      }),
    );

    rows.sort((a, b) => (a.role === 'owner' ? -1 : 1) - (b.role === 'owner' ? -1 : 1) || a.displayName.localeCompare(b.displayName));

    return {
      success: true,
      users: rows,
      botUsername: String(botCfgSnap.data()?.private_bot_username || 'Analyatfolio_bot'),
    };
  } catch (error: any) {
    console.error('listUserTelegramConfigsAction error:', error);
    return { success: false, error: error?.message || 'Failed to load Telegram configs' };
  }
}

export async function saveUserTelegramConfigAction(
  idToken: string,
  targetUid: string,
  payload: { chatId: string; enabled: boolean },
): Promise<{ success: boolean; error?: string }> {
  try {
    await verifyOwner(idToken);
    if (!targetUid) throw new Error('Missing targetUid');

    const cleanChatId = String(payload.chatId || '').trim();
    await adminDb
      .collection('users')
      .doc(targetUid)
      .collection('configuration')
      .doc('telegram')
      .set(
        {
          chat_id: cleanChatId,
          enabled: Boolean(payload.enabled),
          bot_username: 'Analyatfolio_bot',
          updated_at: new Date().toISOString(),
        },
        { merge: true },
      );

    return { success: true };
  } catch (error: any) {
    console.error('saveUserTelegramConfigAction error:', error);
    return { success: false, error: error?.message || 'Failed to save Telegram config' };
  }
}

export async function sendUserTelegramTestAction(
  idToken: string,
  targetUid: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    await verifyOwner(idToken);
    if (!targetUid) throw new Error('Missing targetUid');

    const [userDoc, tgDoc, botCfgDoc] = await Promise.all([
      adminDb.collection('users').doc(targetUid).get(),
      adminDb.collection('users').doc(targetUid).collection('configuration').doc('telegram').get(),
      adminDb.collection('screener').doc('telegram_config').get(),
    ]);

    const tg = tgDoc.exists ? tgDoc.data() || {} : {};
    const chatId = String(tg.chat_id || tg.chatId || '').trim();
    if (!chatId) {
      return { success: false, error: 'No Chat ID saved for this user yet.' };
    }

    const botToken =
      tg.bot_token ||
      tg.botToken ||
      process.env.TELEGRAM_PRIVATE_BOT_TOKEN ||
      botCfgDoc.data()?.private_bot_token ||
      '';

    if (!botToken) {
      return { success: false, error: 'Private Telegram bot token is not configured on server.' };
    }

    const uData = userDoc.data() || {};
    const userLabel = uData.displayName || uData.firstName || uData.email?.split('@')[0] || targetUid;

    const text =
      `🛡️ <b>Metrixfolio Private Guardian — Test</b>\n\n` +
      `👤 Kullanıcı: <b>${userLabel}</b>\n` +
      `✅ Özel 1-1 DM bağlantısı çalışıyor!\n` +
      `<i>(${new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Berlin' })})</i>`;

    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      return { success: false, error: `Telegram API (${res.status}): ${errBody}` };
    }

    return { success: true };
  } catch (error: any) {
    console.error('sendUserTelegramTestAction error:', error);
    return { success: false, error: error?.message || 'Failed to send test message' };
  }
}

