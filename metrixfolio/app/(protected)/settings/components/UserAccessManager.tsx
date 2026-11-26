'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthProvider';
import {
  listUsersAccessAction,
  updateUserDataLinkAction,
  updateUserFeatureAction,
} from '@/actions/admin';
import {
  FEATURE_DEFINITIONS,
  FeatureKey,
  ManagedUserAccess,
} from '@/types/features';
import {
  FiRefreshCw,
  FiShield,
  FiLink,
  FiUser,
  FiCheck,
  FiAlertCircle,
} from 'react-icons/fi';

export default function UserAccessManager() {
  const { user, isOwner } = useAuth();
  const [users, setUsers] = useState<ManagedUserAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((current) => (current === msg ? null : current));
    }, 2500);
  };

  const fetchUsers = useCallback(
    async (isManualRefresh = false) => {
      if (!user || !isOwner) return;
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const idToken = await user.getIdToken();
        const res = await listUsersAccessAction(idToken);
        if (res.success && res.users) {
          setUsers(res.users);
        } else {
          setError(res.error || 'Failed to load users');
        }
      } catch (err: any) {
        setError(err?.message || 'Unexpected error while loading users');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, isOwner],
  );

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleToggleFeature = async (
    targetUser: ManagedUserAccess,
    featureKey: FeatureKey,
    nextValue: boolean,
  ) => {
    if (!user || targetUser.role === 'owner') return;

    const opKey = `${targetUser.uid}:${featureKey}`;
    setSavingKey(opKey);
    setError(null);

    // Optimistic update
    setUsers((prev) =>
      prev.map((u) =>
        u.uid === targetUser.uid
          ? { ...u, features: { ...u.features, [featureKey]: nextValue } }
          : u,
      ),
    );

    try {
      const idToken = await user.getIdToken();
      const res = await updateUserFeatureAction(
        idToken,
        targetUser.uid,
        featureKey,
        nextValue,
      );

      if (!res.success) {
        throw new Error(res.error || 'Failed to update feature');
      }
      showStatus(`Updated ${featureKey} for ${targetUser.displayName}`);
    } catch (err: any) {
      // Rollback
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === targetUser.uid
            ? { ...u, features: { ...u.features, [featureKey]: !nextValue } }
            : u,
        ),
      );
      setError(err?.message || 'Failed to update feature');
    } finally {
      setSavingKey(null);
    }
  };

  const handleDataScopeChange = async (
    targetUser: ManagedUserAccess,
    nextLinkedUid: string | null,
  ) => {
    if (!user || targetUser.role === 'owner') return;

    const opKey = `${targetUser.uid}:dataLink`;
    const previousLinkedUid = targetUser.linkedDataUid;
    const sourceUser = nextLinkedUid
      ? users.find((u) => u.uid === nextLinkedUid)
      : null;

    setSavingKey(opKey);
    setError(null);

    // Optimistic update
    setUsers((prev) =>
      prev.map((u) =>
        u.uid === targetUser.uid
          ? { ...u, linkedDataUid: nextLinkedUid }
          : u,
      ),
    );

    try {
      const idToken = await user.getIdToken();
      const res = await updateUserDataLinkAction(
        idToken,
        targetUser.uid,
        nextLinkedUid,
      );

      if (!res.success) {
        throw new Error(res.error || 'Failed to update data sharing');
      }
      showStatus(
        sourceUser
          ? `${targetUser.displayName} now shares ${sourceUser.displayName}'s data`
          : `${targetUser.displayName} now uses Own Data`,
      );
    } catch (err: any) {
      // Rollback
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === targetUser.uid
            ? { ...u, linkedDataUid: previousLinkedUid }
            : u,
        ),
      );
      setError(err?.message || 'Failed to update data sharing');
    } finally {
      setSavingKey(null);
    }
  };

  if (!isOwner) return null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-base-content/60">
          <span className="badge badge-sm badge-ghost gap-1">
            Dashboard: Always visible
          </span>
          <span className="badge badge-sm badge-ghost gap-1">
            Settings: Owner only
          </span>
        </div>

        <div className="flex items-center gap-2">
          {statusMessage && (
            <span className="badge badge-success badge-sm gap-1 py-2.5 px-3">
              <FiCheck className="h-3.5 w-3.5" />
              {statusMessage}
            </span>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1.5"
            onClick={() => fetchUsers(true)}
            disabled={loading || refreshing}
          >
            <FiRefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
            />
            Refresh Users
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <FiAlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-10 gap-3">
          <span className="loading loading-spinner loading-md text-primary" />
          <span className="text-sm opacity-60">Loading users...</span>
        </div>
      ) : users.length === 0 ? (
        <div className="text-center py-8 text-sm opacity-60">
          No users found.
        </div>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="hidden lg:block overflow-x-auto rounded-xl border border-base-content/10">
            <table className="table table-sm w-full">
              <thead>
                <tr className="bg-base-200/60 text-xs uppercase tracking-wider">
                  <th className="min-w-[200px]">User</th>
                  <th className="min-w-[180px]">Data Source</th>
                  {FEATURE_DEFINITIONS.map((feat) => (
                    <th key={feat.key} className="text-center">
                      <span title={feat.description}>{feat.label}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isRowOwner = u.role === 'owner';
                  const isLinked = Boolean(!isRowOwner && u.linkedDataUid);
                  const linkableSources = users.filter(
                    (candidate) => candidate.uid !== u.uid && !candidate.linkedDataUid,
                  );

                  return (
                    <tr
                      key={u.uid}
                      className="hover:bg-base-200/30 transition-colors"
                    >
                      <td>
                        <div className="flex flex-col">
                          <div className="flex items-center gap-2 font-semibold">
                            <span>{u.displayName}</span>
                            {isRowOwner ? (
                              <span className="badge badge-primary badge-xs gap-1">
                                <FiShield className="h-2.5 w-2.5" />
                                Owner
                              </span>
                            ) : (
                              <span className="badge badge-ghost badge-xs">
                                User
                              </span>
                            )}
                          </div>
                          <span className="text-xs opacity-60">{u.email}</span>
                        </div>
                      </td>

                      <td>
                        {isRowOwner ? (
                          <span className="badge badge-outline badge-sm gap-1 opacity-70">
                            <FiUser className="h-3 w-3" />
                            Own Data (Master)
                          </span>
                        ) : (
                          <select
                            className={`select select-bordered select-xs w-full max-w-[200px] ${
                              isLinked ? 'select-secondary font-medium' : ''
                            }`}
                            value={u.linkedDataUid || 'own'}
                            disabled={savingKey === `${u.uid}:dataLink`}
                            onChange={(e) =>
                              handleDataScopeChange(
                                u,
                                e.target.value === 'own' ? null : e.target.value,
                              )
                            }
                          >
                            <option value="own">Own Data (Isolated)</option>
                            {linkableSources.length > 0 && (
                              <optgroup label="Shared Data">
                                {linkableSources.map((source) => (
                                  <option key={source.uid} value={source.uid}>
                                    {source.displayName} (Shared)
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        )}
                      </td>

                      {FEATURE_DEFINITIONS.map((feat) => {
                        const checked = isRowOwner ? true : Boolean(u.features[feat.key]);
                        const isBusy = savingKey === `${u.uid}:${feat.key}`;

                        return (
                          <td key={feat.key} className="text-center">
                            <input
                              type="checkbox"
                              className={`toggle toggle-sm ${
                                isRowOwner ? 'toggle-primary opacity-50' : 'toggle-primary'
                              }`}
                              checked={checked}
                              disabled={isRowOwner || isBusy}
                              onChange={(e) =>
                                handleToggleFeature(u, feat.key, e.target.checked)
                              }
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="flex flex-col gap-4 lg:hidden">
            {users.map((u) => {
              const isRowOwner = u.role === 'owner';
              const isLinked = Boolean(!isRowOwner && u.linkedDataUid);
              const linkableSources = users.filter(
                (candidate) => candidate.uid !== u.uid && !candidate.linkedDataUid,
              );

              return (
                <div
                  key={u.uid}
                  className="rounded-xl border border-base-content/10 bg-base-200/30 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 font-semibold">
                        <span>{u.displayName}</span>
                        {isRowOwner ? (
                          <span className="badge badge-primary badge-xs gap-1">
                            <FiShield className="h-2.5 w-2.5" />
                            Owner
                          </span>
                        ) : (
                          <span className="badge badge-ghost badge-xs">User</span>
                        )}
                      </div>
                      <p className="text-xs opacity-60">{u.email}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-base-content/5">
                    <span className="text-xs font-medium opacity-70 flex items-center gap-1.5">
                      <FiLink className="h-3.5 w-3.5" />
                      Data Source
                    </span>
                    {isRowOwner ? (
                      <span className="badge badge-outline badge-sm opacity-70">
                        Own Data (Master)
                      </span>
                    ) : (
                      <select
                        className={`select select-bordered select-xs max-w-[200px] ${
                          isLinked ? 'select-secondary font-medium' : ''
                        }`}
                        value={u.linkedDataUid || 'own'}
                        disabled={savingKey === `${u.uid}:dataLink`}
                        onChange={(e) =>
                          handleDataScopeChange(
                            u,
                            e.target.value === 'own' ? null : e.target.value,
                          )
                        }
                      >
                        <option value="own">Own Data (Isolated)</option>
                        {linkableSources.length > 0 && (
                          <optgroup label="Shared Data">
                            {linkableSources.map((source) => (
                              <option key={source.uid} value={source.uid}>
                                {source.displayName} (Shared)
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-base-content/5">
                    {FEATURE_DEFINITIONS.map((feat) => {
                      const checked = isRowOwner ? true : Boolean(u.features[feat.key]);
                      const isBusy = savingKey === `${u.uid}:${feat.key}`;

                      return (
                        <label
                          key={feat.key}
                          className="flex items-center justify-between rounded-lg bg-base-100/50 px-3 py-2 text-xs cursor-pointer"
                        >
                          <span className="font-medium">{feat.label}</span>
                          <input
                            type="checkbox"
                            className="toggle toggle-primary toggle-xs"
                            checked={checked}
                            disabled={isRowOwner || isBusy}
                            onChange={(e) =>
                              handleToggleFeature(u, feat.key, e.target.checked)
                            }
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
