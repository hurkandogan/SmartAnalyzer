'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthProvider';
import {
  createUserAccountAction,
  listUsersAccessAction,
  updateUserDataLinkAction,
  updateUserFeatureAction,
  updateUserProfileAdminAction,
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
  FiUserPlus,
  FiEdit2,
  FiEye,
  FiCheck,
  FiAlertCircle,
  FiClock,
  FiSlash,
} from 'react-icons/fi';

function formatLastActive(lastSignInTime?: string): string {
  if (!lastSignInTime) return 'Never signed in';
  const date = new Date(lastSignInTime);
  if (isNaN(date.getTime())) return 'Unknown';

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const timeStr = date.toLocaleString('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (diffMin < 5) return `Online / just now`;
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  return timeStr;
}

export default function UserAccessManager() {
  const { user, isOwner, startPreview } = useAuth();
  const router = useRouter();

  const [users, setUsers] = useState<ManagedUserAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Add User Modal
  const addModalRef = useRef<HTMLDialogElement>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    linkedDataUid: 'own',
  });

  // Edit User Modal
  const editModalRef = useRef<HTMLDialogElement>(null);
  const [editingUser, setEditingUser] = useState<ManagedUserAccess | null>(null);
  const [updatingProfile, setUpdatingProfile] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    password: '',
    disabled: false,
  });

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((current) => (current === msg ? null : current));
    }, 3000);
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

  const openAddModal = () => {
    setCreateError(null);
    setCreateForm({
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      linkedDataUid: 'own',
    });
    addModalRef.current?.showModal();
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreating(true);
    setCreateError(null);

    try {
      const idToken = await user.getIdToken();
      const res = await createUserAccountAction(idToken, {
        firstName: createForm.firstName,
        lastName: createForm.lastName,
        email: createForm.email,
        password: createForm.password,
        linkedDataUid:
          createForm.linkedDataUid === 'own' ? null : createForm.linkedDataUid,
      });

      if (!res.success) {
        setCreateError(res.error || 'Failed to create user');
        return;
      }

      addModalRef.current?.close();
      showStatus(`Created user ${createForm.firstName || createForm.email}`);
      await fetchUsers(true);
    } catch (err: any) {
      setCreateError(err?.message || 'Unexpected error');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u: ManagedUserAccess) => {
    setEditingUser(u);
    setEditError(null);
    setEditForm({
      firstName: u.firstName,
      lastName: u.lastName,
      password: '',
      disabled: u.disabled,
    });
    editModalRef.current?.showModal();
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editingUser) return;
    setUpdatingProfile(true);
    setEditError(null);

    try {
      const idToken = await user.getIdToken();
      const res = await updateUserProfileAdminAction(idToken, editingUser.uid, {
        firstName: editForm.firstName,
        lastName: editForm.lastName,
        password: editForm.password || undefined,
        disabled: editingUser.role === 'owner' ? false : editForm.disabled,
      });

      if (!res.success) {
        setEditError(res.error || 'Failed to update user');
        return;
      }

      editModalRef.current?.close();
      showStatus(`Updated ${editForm.firstName || editingUser.displayName}`);
      await fetchUsers(true);
    } catch (err: any) {
      setEditError(err?.message || 'Unexpected error');
    } finally {
      setUpdatingProfile(false);
    }
  };

  const handlePreviewAsUser = (target: ManagedUserAccess) => {
    if (target.role === 'owner') return;
    startPreview(target);
    router.push('/');
  };

  if (!isOwner) return null;

  const primarySources = users.filter((u) => !u.linkedDataUid);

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

        <div className="flex flex-wrap items-center gap-2">
          {statusMessage && (
            <span className="badge badge-success badge-sm gap-1 py-2.5 px-3">
              <FiCheck className="h-3.5 w-3.5" />
              {statusMessage}
            </span>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm gap-1.5"
            onClick={openAddModal}
          >
            <FiUserPlus className="h-4 w-4" />
            Add User
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1.5"
            onClick={() => fetchUsers(true)}
            disabled={loading || refreshing}
          >
            <FiRefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
            />
            Refresh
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
                  <th className="min-w-[220px]">User</th>
                  <th className="min-w-[190px]">Data Source</th>
                  {FEATURE_DEFINITIONS.map((feat) => (
                    <th key={feat.key} className="text-center">
                      <span title={feat.description}>{feat.label}</span>
                    </th>
                  ))}
                  <th className="text-right">Actions</th>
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
                      className={`hover:bg-base-200/30 transition-colors ${
                        u.disabled ? 'opacity-55' : ''
                      }`}
                    >
                      <td>
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5 font-semibold">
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
                            {u.disabled && (
                              <span className="badge badge-error badge-xs gap-0.5">
                                <FiSlash className="h-2.5 w-2.5" />
                                Disabled
                              </span>
                            )}
                          </div>
                          <span className="text-xs opacity-60">{u.email}</span>
                          <span className="text-[11px] opacity-45 flex items-center gap-1">
                            <FiClock className="h-3 w-3" />
                            {formatLastActive(u.lastSignInTime)}
                          </span>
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

                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {!isRowOwner && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs btn-square tooltip tooltip-left"
                              data-tip={`View as ${u.displayName}`}
                              onClick={() => handlePreviewAsUser(u)}
                            >
                              <FiEye className="h-3.5 w-3.5 text-info" />
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square tooltip tooltip-left"
                            data-tip="Edit user"
                            onClick={() => openEditModal(u)}
                          >
                            <FiEdit2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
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
                  className={`rounded-xl border border-base-content/10 bg-base-200/30 p-4 flex flex-col gap-3 ${
                    u.disabled ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                        <span>{u.displayName}</span>
                        {isRowOwner ? (
                          <span className="badge badge-primary badge-xs gap-1">
                            <FiShield className="h-2.5 w-2.5" />
                            Owner
                          </span>
                        ) : (
                          <span className="badge badge-ghost badge-xs">User</span>
                        )}
                        {u.disabled && (
                          <span className="badge badge-error badge-xs gap-0.5">
                            <FiSlash className="h-2.5 w-2.5" />
                            Disabled
                          </span>
                        )}
                      </div>
                      <p className="text-xs opacity-60">{u.email}</p>
                      <p className="text-[11px] opacity-45 flex items-center gap-1 mt-0.5">
                        <FiClock className="h-3 w-3" />
                        {formatLastActive(u.lastSignInTime)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      {!isRowOwner && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs gap-1 text-info"
                          onClick={() => handlePreviewAsUser(u)}
                        >
                          <FiEye className="h-3.5 w-3.5" />
                          View
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs btn-square"
                        onClick={() => openEditModal(u)}
                      >
                        <FiEdit2 className="h-3.5 w-3.5" />
                      </button>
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

      {/* Add User Modal */}
      <dialog ref={addModalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box border border-base-content/10">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <FiUserPlus className="text-primary" />
            Add New User
          </h3>

          <form onSubmit={handleCreateUser} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">First Name</span>
                </label>
                <input
                  type="text"
                  className="input input-bordered input-sm"
                  placeholder="Melisa"
                  required
                  value={createForm.firstName}
                  onChange={(e) =>
                    setCreateForm((p) => ({ ...p, firstName: e.target.value }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Last Name</span>
                </label>
                <input
                  type="text"
                  className="input input-bordered input-sm"
                  placeholder="Doğan"
                  value={createForm.lastName}
                  onChange={(e) =>
                    setCreateForm((p) => ({ ...p, lastName: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="form-control">
              <label className="label py-1">
                <span className="label-text text-xs font-semibold">Email</span>
              </label>
              <input
                type="email"
                className="input input-bordered input-sm"
                placeholder="user@example.com"
                required
                value={createForm.email}
                onChange={(e) =>
                  setCreateForm((p) => ({ ...p, email: e.target.value }))
                }
              />
            </div>

            <div className="form-control">
              <label className="label py-1">
                <span className="label-text text-xs font-semibold">
                  Initial Password (min 6 chars)
                </span>
              </label>
              <input
                type="password"
                className="input input-bordered input-sm"
                placeholder="••••••"
                minLength={6}
                required
                value={createForm.password}
                onChange={(e) =>
                  setCreateForm((p) => ({ ...p, password: e.target.value }))
                }
              />
            </div>

            <div className="form-control">
              <label className="label py-1">
                <span className="label-text text-xs font-semibold">Data Source</span>
              </label>
              <select
                className="select select-bordered select-sm"
                value={createForm.linkedDataUid}
                onChange={(e) =>
                  setCreateForm((p) => ({ ...p, linkedDataUid: e.target.value }))
                }
              >
                <option value="own">Own Data (Isolated)</option>
                {primarySources.length > 0 && (
                  <optgroup label="Shared Data">
                    {primarySources.map((src) => (
                      <option key={src.uid} value={src.uid}>
                        {src.displayName} (Shared)
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            {createError && (
              <div role="alert" className="alert alert-error text-xs py-2">
                <span>{createError}</span>
              </div>
            )}

            <div className="modal-action mt-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => addModalRef.current?.close()}
                disabled={creating}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={creating}
              >
                {creating && <span className="loading loading-spinner loading-xs" />}
                Create User
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      {/* Edit User Modal */}
      <dialog ref={editModalRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box border border-base-content/10">
          <h3 className="text-lg font-bold mb-1 flex items-center gap-2">
            <FiEdit2 className="text-primary" />
            Edit User
          </h3>
          {editingUser && (
            <p className="text-xs opacity-60 mb-4">{editingUser.email}</p>
          )}

          <form onSubmit={handleSaveEditUser} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">First Name</span>
                </label>
                <input
                  type="text"
                  className="input input-bordered input-sm"
                  value={editForm.firstName}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, firstName: e.target.value }))
                  }
                />
              </div>

              <div className="form-control">
                <label className="label py-1">
                  <span className="label-text text-xs font-semibold">Last Name</span>
                </label>
                <input
                  type="text"
                  className="input input-bordered input-sm"
                  value={editForm.lastName}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, lastName: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="form-control">
              <label className="label py-1">
                <span className="label-text text-xs font-semibold">
                  New Password (leave blank to keep current)
                </span>
              </label>
              <input
                type="password"
                className="input input-bordered input-sm"
                placeholder="Min 6 characters"
                minLength={6}
                value={editForm.password}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, password: e.target.value }))
                }
              />
            </div>

            {editingUser && editingUser.role !== 'owner' && (
              <label className="flex items-center justify-between rounded-xl border border-base-content/10 bg-base-200/40 px-3.5 py-2.5 cursor-pointer mt-1">
                <div>
                  <div className="text-sm font-semibold">Disable Account</div>
                  <div className="text-xs opacity-60">
                    Temporarily block this user from logging in without deleting their data.
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="toggle toggle-error toggle-sm"
                  checked={editForm.disabled}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, disabled: e.target.checked }))
                  }
                />
              </label>
            )}

            {editError && (
              <div role="alert" className="alert alert-error text-xs py-2">
                <span>{editError}</span>
              </div>
            )}

            <div className="modal-action mt-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => editModalRef.current?.close()}
                disabled={updatingProfile}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={updatingProfile}
              >
                {updatingProfile && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                Save Changes
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>
    </div>
  );
}
