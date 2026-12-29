import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Header from './components/Header';
import ManagementTerminal from './components/ManagementTerminal';
import UniversePage from './pages/UniversePage';
import SymbolAnalysisPage from './pages/SymbolAnalysisPage';
import SymbolDataPage from './pages/SymbolDataPage';
import AnalysisPerformancePage from './pages/AnalysisPerformancePage';
import PaperBotPage from './pages/PaperBotPage';

function AppShell() {
  const location = useLocation();
  const [connection, setConnection] = useState({ connected: false });
  const [refreshing, setRefreshing] = useState(false);

  const fetchStatus = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api', { cache: 'no-store' });
      const data = await res.json();
      setConnection({ connected: Boolean(data.connected) });
    } catch {
      setConnection({ connected: false });
    } finally {
      setRefreshing(false);
    }
  }, []);

  // 1. Initial fetch & smart interval (poll every 8s if disconnected, 20s if connected)
  useEffect(() => {
    fetchStatus();
    const intervalMs = connection.connected ? 20000 : 8000;
    const interval = setInterval(fetchStatus, intervalMs);
    return () => clearInterval(interval);
  }, [fetchStatus, connection.connected]);

  // 2. Auto re-check whenever the user navigates to any page!
  useEffect(() => {
    fetchStatus();
  }, [location.pathname, fetchStatus]);

  // 3. Auto re-check whenever the browser tab / window gains focus
  useEffect(() => {
    const handleFocus = () => fetchStatus();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [fetchStatus]);

  return (
    <div className="min-h-screen bg-[#060608] text-white selection:bg-indigo-500/30 overflow-x-hidden relative font-sans">
      {/* Dynamic Background */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-indigo-900/20 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-purple-900/20 blur-[120px]" />
      </div>

      <Header
        connected={connection.connected}
        refreshing={refreshing}
        onRefresh={fetchStatus}
      />

      <main className="relative z-10 pt-28 pb-20 px-4 sm:px-6 lg:px-8 max-w-[1600px] w-full mx-auto flex flex-col items-center">
        <Routes>
          <Route path="/" element={
            <>
              <div className="w-full text-center md:text-left space-y-2 mb-8 border-b border-white/10 pb-6">
                <h2 className="text-3xl md:text-5xl font-bold tracking-tighter bg-clip-text text-transparent bg-gradient-to-br from-white to-white/60">
                  Management Terminal
                </h2>
                <p className="text-white/40 text-sm md:text-base font-medium tracking-wide">
                  Manage background syncs, watchlists, and view real-time system logs.
                </p>
              </div>
              <ManagementTerminal />
            </>
          } />
          <Route path="/universe" element={<UniversePage />} />
          <Route path="/performance" element={<AnalysisPerformancePage />} />
          <Route path="/paper-bot" element={<PaperBotPage />} />
          <Route path="/analysis/:symbol" element={<SymbolAnalysisPage />} />
          <Route path="/data/:symbol" element={<SymbolDataPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}

export default App;
