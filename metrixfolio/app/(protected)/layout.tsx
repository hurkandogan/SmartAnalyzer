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

export default function ProtectedLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { user, loading, isOwner, hasFeature } = useAuth();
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

  return (
    <>
      <div className="flex min-h-screen flex-col">
        <NavBar />
        <MarketBar />
        <MacroWarning />
        <main className="container mx-auto grow p-4">{children}</main>
        <Footer />
      </div>
    </>
  );
}
