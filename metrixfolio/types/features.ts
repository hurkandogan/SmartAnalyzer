export type UserRole = 'owner' | 'user';

export type FeatureKey =
  | 'positions'
  | 'transactions'
  | 'options'
  | 'analysis'
  | 'debts'
  | 'family';

export interface FeatureDefinition {
  key: FeatureKey;
  label: string;
  href: string;
  description: string;
  defaultEnabled: boolean;
}

export const FEATURE_DEFINITIONS: FeatureDefinition[] = [
  {
    key: 'positions',
    label: 'Positions',
    href: '/positions',
    description: 'Portfolio holdings, manual assets & closed positions',
    defaultEnabled: true,
  },
  {
    key: 'transactions',
    label: 'Transactions',
    href: '/transactions',
    description: 'Deposit, withdrawal & transaction history',
    defaultEnabled: true,
  },
  {
    key: 'options',
    label: 'Options',
    href: '/options',
    description: 'Options contracts & strategy tracker',
    defaultEnabled: true,
  },
  {
    key: 'analysis',
    label: 'Analysis',
    href: '/analysis',
    description: 'Market analysis, setups & position sizing',
    defaultEnabled: true,
  },
  {
    key: 'debts',
    label: 'Debts',
    href: '/debts',
    description: 'Debt & liability tracking',
    defaultEnabled: false,
  },
  {
    key: 'family',
    label: 'Family',
    href: '/family',
    description: 'Family member portfolios & deposits',
    defaultEnabled: false,
  },
];

export const FEATURE_KEYS = new Set<string>(FEATURE_DEFINITIONS.map((f) => f.key));

export function isValidFeatureKey(key: string): key is FeatureKey {
  return FEATURE_KEYS.has(key);
}

export function resolveUserFeatures(
  storedFeatures?: Partial<Record<FeatureKey, boolean>> | null,
  isOwner = false,
): Record<FeatureKey, boolean> {
  const resolved = {} as Record<FeatureKey, boolean>;
  for (const def of FEATURE_DEFINITIONS) {
    if (isOwner) {
      resolved[def.key] = true;
    } else if (storedFeatures && typeof storedFeatures[def.key] === 'boolean') {
      resolved[def.key] = storedFeatures[def.key] as boolean;
    } else {
      resolved[def.key] = def.defaultEnabled;
    }
  }
  return resolved;
}

export function getFeatureByPath(pathname: string): FeatureDefinition | undefined {
  return FEATURE_DEFINITIONS.find(
    (def) => pathname === def.href || pathname.startsWith(`${def.href}/`),
  );
}

export interface UserAccessContext {
  role: UserRole;
  linkedDataUid: string | null;
  features: Record<FeatureKey, boolean>;
}

export interface ManagedUserAccess {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  linkedDataUid: string | null;
  features: Record<FeatureKey, boolean>;
  lastSignInTime?: string;
  createdAt?: string;
}
