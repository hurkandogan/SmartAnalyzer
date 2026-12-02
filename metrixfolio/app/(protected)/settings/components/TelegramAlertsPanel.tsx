'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/context/AuthProvider';
import {
  listUserTelegramConfigsAction,
  saveUserTelegramConfigAction,
  sendUserTelegramTestAction,
  UserTelegramConfigRow,
} from '@/actions/admin';
import { FiSend, FiSave, FiCheckCircle, FiAlertCircle, FiRefreshCw } from 'react-icons/fi';

export default function TelegramAlertsPanel() {
  const { user } = useAuth();
  const [rows, setRows] = useState<UserTelegramConfigRow[]>([]);
  const [botUsername, setBotUsername] = useState('Analyatfolio_bot');
  const [loading, setLoading] = useState(true);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [testingUid, setTestingUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, { ok: boolean; msg: string }>>({});

  const loadConfigs = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await listUserTelegramConfigsAction(token);
      if (res.success && res.users) {
        setRows(res.users);
        if (res.botUsername) setBotUsername(res.botUsername);
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadConfigs();
  }, [loadConfigs]);

  const updateRowLocal = (uid: string, patch: Partial<UserTelegramConfigRow>) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const handleSave = async (row: UserTelegramConfigRow) => {
    if (!user) return;
    setSavingUid(row.uid);
    try {
      const token = await user.getIdToken();
      const res = await saveUserTelegramConfigAction(token, row.uid, {
        chatId: row.chatId,
        enabled: row.enabled,
      });
      setFeedback((prev) => ({
        ...prev,
        [row.uid]: res.success
          ? { ok: true, msg: 'Saved' }
          : { ok: false, msg: res.error || 'Save failed' },
      }));
    } finally {
      setSavingUid(null);
    }
  };

  const handleTest = async (row: UserTelegramConfigRow) => {
    if (!user) return;
    setTestingUid(row.uid);
    try {
      const token = await user.getIdToken();
      // Save first if chatId exists so test always uses latest input
      await saveUserTelegramConfigAction(token, row.uid, {
        chatId: row.chatId,
        enabled: row.enabled,
      });
      const res = await sendUserTelegramTestAction(token, row.uid);
      setFeedback((prev) => ({
        ...prev,
        [row.uid]: res.success
          ? { ok: true, msg: 'Test DM sent!' }
          : { ok: false, msg: res.error || 'Test failed' },
      }));
    } finally {
      setTestingUid(null);
    }
  };

  return (
    <div className="bg-base-100/50 backdrop-blur-md border-base-content/5 border rounded-box p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            🛡️ Private Telegram Guardian Alerts
          </h2>
          <p className="text-base-content/60 text-sm">
            Each user receives private 1-on-1 DM alerts (Stop Hit, +8% Take Profit, Breakeven, 21:45 EOD check) for their own open Analysis positions via{' '}
            <span className="font-mono font-semibold text-primary">@{botUsername}</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={loadConfigs}
          disabled={loading}
          className="btn btn-sm btn-ghost gap-1.5"
        >
          <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="py-6 text-center text-sm opacity-60">Loading user Telegram configs...</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table table-sm w-full">
            <thead>
              <tr className="text-xs opacity-60">
                <th>User</th>
                <th>Private DM Chat ID</th>
                <th className="text-center">Active</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const fb = feedback[row.uid];
                return (
                  <tr key={row.uid} className="hover:bg-base-200/40">
                    <td>
                      <div className="font-bold text-sm">{row.displayName}</div>
                      <div className="text-xs opacity-60 font-mono">{row.email}</div>
                    </td>
                    <td>
                      <input
                        type="text"
                        value={row.chatId}
                        onChange={(e) => updateRowLocal(row.uid, { chatId: e.target.value })}
                        placeholder="e.g. 703887796"
                        className="input input-xs input-bordered font-mono w-44"
                      />
                      {row.username && (
                        <span className="ml-2 text-[11px] opacity-60 font-mono">@{row.username}</span>
                      )}
                    </td>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        className="toggle toggle-xs toggle-success"
                        checked={row.enabled}
                        onChange={(e) => updateRowLocal(row.uid, { enabled: e.target.checked })}
                      />
                    </td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        {fb && (
                          <span
                            className={`text-xs font-semibold flex items-center gap-1 ${
                              fb.ok ? 'text-success' : 'text-error'
                            }`}
                          >
                            {fb.ok ? <FiCheckCircle className="w-3.5 h-3.5" /> : <FiAlertCircle className="w-3.5 h-3.5" />}
                            {fb.msg}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSave(row)}
                          disabled={savingUid === row.uid}
                          className="btn btn-xs btn-outline gap-1"
                        >
                          <FiSave className="w-3 h-3" />
                          {savingUid === row.uid ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTest(row)}
                          disabled={testingUid === row.uid || !row.chatId.trim()}
                          className="btn btn-xs btn-primary gap-1"
                        >
                          <FiSend className="w-3 h-3" />
                          {testingUid === row.uid ? 'Sending...' : 'Send Test'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
