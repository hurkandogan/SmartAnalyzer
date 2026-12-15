'use client';
import { auth } from '@/utils/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  FeatureKey,
  ManagedUserAccess,
  resolveUserFeatures,
  UserAccessContext,
  UserRole,
} from '@/types/features';

interface AuthContextType {
  user: User | null;
  dataUid: string | null;
  role: UserRole;
  isOwner: boolean;
  isRealOwner: boolean;
  isLinkedAccount: boolean;
  features: Record<FeatureKey, boolean>;
  hasFeature: (key: FeatureKey) => boolean;
  previewUser: ManagedUserAccess | null;
  startPreview: (target: ManagedUserAccess) => void;
  stopPreview: () => void;
  loading: boolean;
  refreshAccess: () => Promise<void>;
}

const DEFAULT_FEATURES = resolveUserFeatures(null, false);
const ACCESS_CACHE_PREFIX = 'mf_access_ctx_v1:';

function readCachedAccess(uid: string): UserAccessContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${ACCESS_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserAccessContext;
    if (parsed && parsed.features && (parsed.role === 'owner' || parsed.role === 'user')) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedAccess(uid: string, access: UserAccessContext) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${ACCESS_CACHE_PREFIX}${uid}`,
      JSON.stringify(access),
    );
  } catch {
    // ignore storage errors
  }
}

async function fetchAccessContextFromApi(
  firebaseUser: User,
  forceRefresh: boolean,
): Promise<UserAccessContext | null> {
  const idToken = await firebaseUser.getIdToken(forceRefresh);
  const res = await fetch('/api/auth/access', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Access API HTTP ${res.status}`);
  }
  return (await res.json()) as UserAccessContext;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole>('user');
  const [linkedDataUid, setLinkedDataUid] = useState<string | null>(null);
  const [features, setFeatures] = useState<Record<FeatureKey, boolean>>(DEFAULT_FEATURES);
  const [previewUser, setPreviewUser] = useState<ManagedUserAccess | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [accessError, setAccessError] = useState<string | null>(null);

  const applyAccess = useCallback((access: UserAccessContext) => {
    setRole(access.role);
    setLinkedDataUid(access.linkedDataUid);
    setFeatures(access.features);
    if (access.role !== 'owner') {
      setPreviewUser(null);
    }
    setAccessError(null);
  }, []);

  const loadAccessContext = useCallback(
    async (firebaseUser: User | null) => {
      if (!firebaseUser) {
        setRole('user');
        setLinkedDataUid(null);
        setFeatures(DEFAULT_FEATURES);
        setPreviewUser(null);
        setAccessError(null);
        return;
      }

      try {
        let access: UserAccessContext | null = null;
        try {
          access = await fetchAccessContextFromApi(firebaseUser, false);
        } catch {
          // Retry once with a force-refreshed Firebase ID token (handles stale mobile tabs)
          access = await fetchAccessContextFromApi(firebaseUser, true);
        }

        if (access) {
          writeCachedAccess(firebaseUser.uid, access);
          applyAccess(access);
          return;
        }
      } catch (error) {
        console.error('Failed to load user access context:', error);
      }

      // Fallback to last verified session cache so a transient glitch never kicks the user out
      const cached = readCachedAccess(firebaseUser.uid);
      if (cached) {
        applyAccess(cached);
        return;
      }

      setAccessError('Could not verify your account permissions. Please retry.');
    },
    [applyAccess],
  );

  useEffect(() => {
    let isMounted = true;

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!isMounted) return;
      setLoading(true);
      setUser(firebaseUser);
      await loadAccessContext(firebaseUser);
      if (isMounted) {
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [loadAccessContext]);

  const refreshAccess = useCallback(async () => {
    await loadAccessContext(user);
  }, [loadAccessContext, user]);

  const isRealOwner = role === 'owner';

  const startPreview = useCallback(
    (target: ManagedUserAccess) => {
      if (!isRealOwner || target.role === 'owner') return;
      setPreviewUser(target);
    },
    [isRealOwner],
  );

  const stopPreview = useCallback(() => {
    setPreviewUser(null);
  }, []);

  const activePreview = isRealOwner ? previewUser : null;
  const isOwner = activePreview ? false : isRealOwner;
  const effectiveFeatures = activePreview ? activePreview.features : features;
  const dataUid = user
    ? activePreview
      ? activePreview.linkedDataUid || activePreview.uid
      : linkedDataUid || user.uid
    : null;
  const isLinkedAccount = Boolean(
    user &&
      (activePreview
        ? activePreview.linkedDataUid && activePreview.linkedDataUid !== activePreview.uid
        : linkedDataUid && linkedDataUid !== user.uid),
  );

  const hasFeature = useCallback(
    (key: FeatureKey) => {
      if (isOwner) return true;
      return Boolean(effectiveFeatures[key]);
    },
    [isOwner, effectiveFeatures],
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <span className="loading loading-spinner loading-lg text-primary"></span>
      </div>
    );
  }

  if (user && accessError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="card bg-base-100 border border-base-content/10 shadow-xl max-w-sm w-full p-6 text-center space-y-4">
          <h2 className="text-lg font-bold">Connection Issue</h2>
          <p className="text-sm opacity-75">{accessError}</p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={async () => {
                setLoading(true);
                await loadAccessContext(user);
                setLoading(false);
              }}
            >
              Retry
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => window.location.reload()}
            >
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        dataUid,
        role: activePreview ? activePreview.role : role,
        isOwner,
        isRealOwner,
        isLinkedAccount,
        features: effectiveFeatures,
        hasFeature,
        previewUser: activePreview,
        startPreview,
        stopPreview,
        loading,
        refreshAccess,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
