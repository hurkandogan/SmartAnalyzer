'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthProvider';
import {
  exportWorkspaceBackupAction,
  getSystemHealthAction,
} from '@/actions/admin';
import { SystemHealthItem } from '@/types/features';
import {
  FiActivity,
  FiDownload,
  FiRefreshCw,
  FiCheckCircle,
  FiAlertTriangle,
  FiXCircle,
  FiHelpCircle,
  FiDatabase,
} from 'react-icons/fi';

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (isNaN(date.getTime())) return 'Unknown';

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const timeStr = date.toLocaleString('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (diffMin < 1) return `Just now (${timeStr})`;
  if (diffMin < 60) return `${diffMin}m ago (${timeStr})`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago (${timeStr})`;
  const diffDays = Math.floor(diffHrs / 24);
  return `${diffDays}d ago (${timeStr})`;
}

export default function SystemToolsPanel() {
  const { user, isOwner } = useAuth();
  const [healthItems, setHealthItems] = useState<SystemHealthItem[]>([]);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [backupInfo, setBackupInfo] = useState<{
    filename: string;
    totalDocuments: number;
    collections: Record<string, number>;
  } | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    if (!user || !isOwner) return;
    setHealthLoading(true);
    setHealthError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await getSystemHealthAction(idToken);
      if (res.success && res.items) {
        setHealthItems(res.items);
      } else {
        setHealthError(res.error || 'Failed to check system health');
      }
    } catch (err: any) {
      setHealthError(err?.message || 'Unexpected error');
    } finally {
      setHealthLoading(false);
    }
  }, [user, isOwner]);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  const handleExportBackup = async () => {
    if (!user || !isOwner || exporting) return;
    setExporting(true);
    setBackupError(null);

    try {
      const idToken = await user.getIdToken();
      const res = await exportWorkspaceBackupAction(idToken);
      if (!res.success || !res.json || !res.filename) {
        throw new Error(res.error || 'Backup export failed');
      }

      // Trigger browser file download
      const blob = new Blob([res.json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      if (res.stats) {
        setBackupInfo({
          filename: res.filename,
          totalDocuments: res.stats.totalDocuments,
          collections: res.stats.collections,
        });
      }
    } catch (err: any) {
      setBackupError(err?.message || 'Failed to export backup');
    } finally {
      setExporting(false);
    }
  };

  if (!isOwner) return null;

  const renderStatusIcon = (status: SystemHealthItem['status']) => {
    switch (status) {
      case 'healthy':
        return <FiCheckCircle className="h-4 w-4 text-success shrink-0" />;
      case 'stale':
        return <FiAlertTriangle className="h-4 w-4 text-warning shrink-0" />;
      case 'error':
        return <FiXCircle className="h-4 w-4 text-error shrink-0" />;
      default:
        return <FiHelpCircle className="h-4 w-4 opacity-50 shrink-0" />;
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Backend Sync & Health Monitor */}
      <div className="lg:col-span-2 bg-base-100/50 backdrop-blur-md border-base-content/5 border rounded-box p-6 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2">
              <FiActivity className="text-primary" />
              Backend Sync &amp; System Health
            </h2>
            <p className="text-base-content/60 text-sm">
              Live status of SmartAnalyser background jobs and Firestore feeds.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1.5"
            onClick={loadHealth}
            disabled={healthLoading}
          >
            <FiRefreshCw
              className={`h-4 w-4 ${healthLoading ? 'animate-spin' : ''}`}
            />
            Refresh
          </button>
        </div>

        {healthError && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{healthError}</span>
          </div>
        )}

        {healthLoading && healthItems.length === 0 ? (
          <div className="flex items-center justify-center py-8 gap-2">
            <span className="loading loading-spinner loading-sm text-primary" />
            <span className="text-sm opacity-60">Checking services...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {healthItems.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-base-content/10 bg-base-200/30 p-3.5 flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm flex items-center gap-2">
                    {renderStatusIcon(item.status)}
                    {item.label}
                  </span>
                  <span
                    className={`badge badge-xs ${
                      item.status === 'healthy'
                        ? 'badge-success'
                        : item.status === 'stale'
                          ? 'badge-warning'
                          : item.status === 'error'
                            ? 'badge-error'
                            : 'badge-ghost'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="text-xs opacity-60">{item.description}</p>
                <p className="text-xs font-mono opacity-75 pt-1">
                  {formatRelativeTime(item.lastUpdated)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Full Workspace JSON Backup */}
      <div className="bg-base-100/50 backdrop-blur-md border-base-content/5 border rounded-box p-6 flex flex-col justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <FiDatabase className="text-secondary" />
            Data Backup
          </h2>
          <p className="text-base-content/60 text-sm">
            Download a complete JSON snapshot of your workspace — including positions, transactions, options, debts, family records, and history.
          </p>
        </div>

        {backupError && (
          <div role="alert" className="alert alert-error text-xs">
            <span>{backupError}</span>
          </div>
        )}

        {backupInfo && (
          <div className="rounded-xl bg-success/10 border border-success/20 p-3 text-xs flex flex-col gap-1.5">
            <div className="font-semibold text-success flex items-center gap-1.5">
              <FiCheckCircle className="h-3.5 w-3.5" />
              Downloaded {backupInfo.filename}
            </div>
            <div className="opacity-75">
              Total documents: <strong>{backupInfo.totalDocuments}</strong>
            </div>
            <div className="flex flex-wrap gap-1 pt-1">
              {Object.entries(backupInfo.collections).map(([col, count]) => (
                <span key={col} className="badge badge-xs badge-ghost">
                  {col}: {count}
                </span>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          className="btn btn-secondary btn-sm w-full gap-2"
          onClick={handleExportBackup}
          disabled={exporting}
        >
          {exporting ? (
            <>
              <span className="loading loading-spinner loading-xs" />
              Exporting Snapshot...
            </>
          ) : (
            <>
              <FiDownload className="h-4 w-4" />
              Export Full JSON Backup
            </>
          )}
        </button>
      </div>
    </div>
  );
}
