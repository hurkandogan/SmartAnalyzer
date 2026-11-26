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
  resolveUserFeatures,
  UserRole,
} from '@/types/features';

interface AuthContextType {
  user: User | null;
  dataUid: string | null;
  role: UserRole;
  isOwner: boolean;
  isLinkedAccount: boolean;
  features: Record<FeatureKey, boolean>;
  hasFeature: (key: FeatureKey) => boolean;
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
  const [loading, setLoading] = useState<boolean>(true);

  const loadAccessContext = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setRole('user');
      setLinkedDataUid(null);
      setFeatures(DEFAULT_FEATURES);
      return;
    }

    try {
      const idToken = await firebaseUser.getIdToken();
      const access = await getUserAccessContextAction(idToken);
      if (access) {
        setRole(access.role);
        setLinkedDataUid(access.linkedDataUid);
        setFeatures(access.features);
      } else {
        setRole('user');
        setLinkedDataUid(null);
        setFeatures(DEFAULT_FEATURES);
      }
    } catch (error) {
      console.error('Failed to load user access context:', error);
      setRole('user');
      setLinkedDataUid(null);
      setFeatures(DEFAULT_FEATURES);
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

  const isOwner = role === 'owner';
  const dataUid = user ? linkedDataUid || user.uid : null;
  const isLinkedAccount = Boolean(user && linkedDataUid && linkedDataUid !== user.uid);

  const hasFeature = useCallback(
    (key: FeatureKey) => {
      if (isOwner) return true;
      return Boolean(features[key]);
    },
    [isOwner, features],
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
        role,
        isOwner,
        isLinkedAccount,
        features,
        hasFeature,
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
