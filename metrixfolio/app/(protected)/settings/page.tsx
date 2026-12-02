'use client';

import { useAuth } from '@/context/AuthProvider';
import UserAccessManager from './components/UserAccessManager';
import TelegramAlertsPanel from './components/TelegramAlertsPanel';
import SystemToolsPanel from './components/SystemToolsPanel';

export default function SettingsPage() {
  const { isOwner } = useAuth();

  if (!isOwner) {
    return null;
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-4">
      <div className="prose">
        <h1>Settings</h1>
      </div>

      <div className="bg-base-100/50 backdrop-blur-md border-base-content/5 border rounded-box p-6">
        <div className="mb-4">
          <h2 className="text-xl font-bold">User Access &amp; Data Sharing</h2>
          <p className="text-base-content/60 text-sm">
            Create and manage users, control which features each user can see, preview their view, or link them to a shared workspace.
          </p>
        </div>
        <UserAccessManager />
      </div>

      <TelegramAlertsPanel />

      <SystemToolsPanel />
    </div>
  );
}
