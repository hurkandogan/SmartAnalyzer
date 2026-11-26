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
import { getUserAccessContextAction } from '@/actions/user';
import {
  FeatureKey,
  ManagedUserAccess,
  resolveUserFeatures,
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

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole>('user');
  const [linkedDataUid, setLinkedDataUid] = useState<string | null>(null);
  const [features, setFeatures] = useState<Record<FeatureKey, boolean>>(DEFAULT_FEATURES);
  const [previewUser, setPreviewUser] = useState<ManagedUserAccess | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const loadAccessContext = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setRole('user');
      setLinkedDataUid(null);
      setFeatures(DEFAULT_FEATURES);
      setPreviewUser(null);
      return;
    }

    try {
      const idToken = await firebaseUser.getIdToken();
      const access = await getUserAccessContextAction(idToken);
      if (access) {
        setRole(access.role);
        setLinkedDataUid(access.linkedDataUid);
        setFeatures(access.features);
        if (access.role !== 'owner') {
          setPreviewUser(null);
        }
      } else {
        setRole('user');
        setLinkedDataUid(null);
        setFeatures(DEFAULT_FEATURES);
        setPreviewUser(null);
      }
    } catch (error) {
      console.error('Failed to load user access context:', error);
      setRole('user');
      setLinkedDataUid(null);
      setFeatures(DEFAULT_FEATURES);
      setPreviewUser(null);
    }
  }, []);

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
