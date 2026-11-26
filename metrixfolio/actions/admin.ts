'use server';

import { adminAuth, adminDb } from '@/utils/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import {
  FeatureKey,
  isValidFeatureKey,
  ManagedUserAccess,
  resolveUserFeatures,
  UserRole,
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

function resolveDisplayName(
  authUser: { uid: string; email?: string; displayName?: string },
  data?: FirebaseFirestore.DocumentData,
): string {
  const first =
    (typeof data?.firstName === 'string' && data.firstName.trim()) ||
    (typeof data?.first_name === 'string' && data.first_name.trim()) ||
    (typeof data?.name === 'string' && data.name.trim()) ||
    '';
  const last =
    (typeof data?.lastName === 'string' && data.lastName.trim()) ||
    (typeof data?.last_name === 'string' && data.last_name.trim()) ||
    (typeof data?.lastname === 'string' && data.lastname.trim()) ||
    (typeof data?.surname === 'string' && data.surname.trim()) ||
    '';

  if (first && last) {
    return `${first} ${last}`;
  }
  if (authUser.displayName?.trim()) {
    return authUser.displayName.trim();
  }
  if (typeof data?.displayName === 'string' && data.displayName.trim()) {
    return data.displayName.trim();
  }
  if (first) {
    return first;
  }
  return authUser.email?.split('@')[0] || authUser.uid;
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

      return {
        uid: authUser.uid,
        email: authUser.email || '(no email)',
        displayName: resolveDisplayName(authUser, data),
        role,
        linkedDataUid,
        features: resolveUserFeatures(data?.features, isOwner),
        lastSignInTime: authUser.metadata.lastSignInTime,
        createdAt: authUser.metadata.creationTime,
      };
    });

    // Sort: owner first, then alphabetically by displayName/email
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
