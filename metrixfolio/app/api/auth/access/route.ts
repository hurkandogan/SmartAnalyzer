import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/utils/firebase-admin';
import { resolveUserFeatures, UserRole } from '@/types/features';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();

  if (!idToken) {
    return NextResponse.json({ error: 'Missing token' }, { status: 401 });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const uid = decoded.uid;
    const docSnap = await adminDb.collection('users').doc(uid).get();
    const data = docSnap.exists ? docSnap.data() : undefined;

    const role: UserRole = data?.role === 'owner' ? 'owner' : 'user';
    const isOwner = role === 'owner';
    const rawLinked = data?.linkedDataUid;
    const linkedDataUid =
      !isOwner && typeof rawLinked === 'string' && rawLinked.trim().length > 0
        ? rawLinked.trim()
        : null;

    return NextResponse.json(
      {
        role,
        linkedDataUid,
        features: resolveUserFeatures(data?.features, isOwner),
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      },
    );
  } catch (error: any) {
    const code = error?.code || '';
    const isAuthError =
      typeof code === 'string' && code.startsWith('auth/');
    console.error('GET /api/auth/access error:', code || error?.message || error);
    return NextResponse.json(
      { error: isAuthError ? 'Invalid or expired token' : 'Access lookup failed' },
      { status: isAuthError ? 401 : 500 },
    );
  }
}
