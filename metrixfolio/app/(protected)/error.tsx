'use client';

import { useEffect } from 'react';

function isVersionSkewError(error: Error & { digest?: string }): boolean {
  const msg = error?.message || '';
  return (
    msg.includes('Failed to find Server Action') ||
    msg.includes('ChunkLoadError') ||
    msg.includes('Loading chunk') ||
    msg.includes('Server Action')
  );
}

export default function ProtectedError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isSkew = isVersionSkewError(error);

  useEffect(() => {
    console.error('Protected route error:', error);
    // If the browser tab is running an older JS bundle after a deploy,
    // reload once automatically so Server Actions match the latest build.
    if (isSkew && typeof window !== 'undefined') {
      const key = 'mf_auto_reload_ts';
      const last = Number(window.sessionStorage.getItem(key) || '0');
      if (Date.now() - last > 15000) {
        window.sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    }
  }, [error, isSkew]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <div className="card bg-base-100 border border-base-content/10 shadow-xl max-w-md w-full p-6 text-center space-y-4">
        <h2 className="text-lg font-bold">
          {isSkew ? 'App Updated' : 'Something went wrong'}
        </h2>
        <p className="text-sm opacity-75">
          {isSkew
            ? 'A newer version of MetrixFolio was deployed. Reload the page to continue.'
            : error?.message || 'An unexpected error occurred while loading this page.'}
        </p>
        <div className="flex justify-center gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => window.location.reload()}
          >
            Reload Page
          </button>
          {!isSkew && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => reset()}
            >
              Try Again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
