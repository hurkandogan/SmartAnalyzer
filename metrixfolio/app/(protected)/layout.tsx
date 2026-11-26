'use client';

import { useEffect } from 'react';
import { Footer } from '@/components/layout/Footer';
import { NavBar } from '@/components/layout/NavBar';
import { useAuth } from '@/context/AuthProvider';
import { useIBKRSync } from '@/hooks/useIBKRSync';
import { MarketBar } from '@/components/layout/MarketBar';
import MacroWarning from '@/components/layout/MacroWarning';
import { getFeatureByPath } from '@/types/features';
import { redirect, usePathname, useRouter } from 'next/navigation';
import { FiEye, FiX } from 'react-icons/fi';

export default function ProtectedLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { user, loading, isOwner, hasFeature, previewUser, stopPreview } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  useIBKRSync(); // triggers daily auto-sync if IBKR is configured

  const isSettingsRoute =
    pathname === '/settings' || pathname.startsWith('/settings/');
  const matchedFeature = getFeatureByPath(pathname);
  const isRouteAllowed =
    (!isSettingsRoute || isOwner) &&
    (!matchedFeature || hasFeature(matchedFeature.key));

  useEffect(() => {
    if (!loading && user && !isRouteAllowed) {
      router.replace('/');
    }
  }, [loading, user, isRouteAllowed, router]);

  if (loading) {
    return null;
  }

  if (!user) {
    redirect('/login');
    return null;
  }

  if (!isRouteAllowed) {
    return null;
  }

  const handleExitPreview = () => {
    stopPreview();
    router.push('/settings');
  };

  return (
    <>
      <div className="flex min-h-screen flex-col">
        {previewUser && (
          <div className="bg-warning text-warning-content px-4 py-2 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 sticky top-0 z-[60] shadow-md">
            <div className="flex items-center gap-2">
              <FiEye className="h-4 w-4 shrink-0" />
              <span>
                Previewing as <strong>{previewUser.displayName}</strong>{' '}
                <span className="opacity-80">({previewUser.email})</span>
                {previewUser.linkedDataUid ? ' · Shared Workspace' : ' · Own Data'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleExitPreview}
              className="btn btn-xs btn-neutral gap-1"
            >
              <FiX className="h-3.5 w-3.5" />
              Exit Preview
            </button>
          </div>
        )}
        <NavBar />
        <MarketBar />
        <MacroWarning />
        <main className="container mx-auto grow p-4">{children}</main>
        <Footer />
      </div>
    </>
  );
}
