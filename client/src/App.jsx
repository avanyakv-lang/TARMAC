import { lazy, Suspense, useEffect } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Route, Routes, useLocation } from 'react-router-dom';
import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { GlowButton } from './components/ui/GlowButton.jsx';
import { TopNav } from './components/ui/TopNav.jsx';
import { AccountGate } from './components/auth/AuthWindow.jsx';
import { LandingPage } from './pages/LandingPage.jsx';

const ContractorPortal = lazy(() => import('./pages/ContractorPortal.jsx').then(({ ContractorPortal }) => ({ default: ContractorPortal })));

const CitizenPortal = lazy(() => import('./pages/CitizenPortal.jsx').then(({ CitizenPortal }) => ({ default: CitizenPortal })));

const GovtDashboard = lazy(() => import('./pages/GovtDashboard.jsx').then(({ GovtDashboard }) => ({ default: GovtDashboard })));

const IssueDetailPage = lazy(() => import('./pages/IssueDetailPage.jsx').then(({ IssueDetailPage }) => ({ default: IssueDetailPage })));

export function App() {
  const { pathname, hash } = useLocation();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    let active = true;
    let listener;
    NativeApp.addListener('backButton', ({ canGoBack }) => {
      const dialog = document.querySelector('dialog[open]');
      if (dialog) {
        dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
      } else if (canGoBack) {
        window.history.back();
      } else {
        NativeApp.exitApp().catch((error) => console.error('Android could not exit the app:', error));
      }
    }).then((handle) => {
      if (active) listener = handle;
      else handle.remove().catch((error) => console.error('Android back-button listener could not be removed:', error));
    }).catch((error) => console.error('Android back-button listener could not be registered:', error));
    return () => {
      active = false;
      listener?.remove().catch((error) => console.error('Android back-button listener could not be removed:', error));
    };
  }, []);

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash === '#citizen-updates' ? 'citizen-warranty' : hash.slice(1));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [hash, pathname, reduceMotion]);

  return (
    <div className="editorial-canvas pt-3 sm:pt-4">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[1300] focus:rounded-full focus:bg-white focus:p-3">Skip to content</a>
      <TopNav />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[28rem] px-3 pb-12 pt-5">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/citizen" element={<Suspense fallback={<p role="status" className="hardware-tile p-6 font-mono text-xs uppercase tracking-widest text-zinc-400">Loading Citizen workspace…</p>}><AccountGate role="citizen">{(session) => <CitizenPortal key={session.user.id} session={session} />}</AccountGate></Suspense>} />
          <Route path="/citizen/issue/:id" element={<Suspense fallback={<p role="status" className="hardware-tile p-6 font-mono text-xs uppercase tracking-widest text-zinc-400">Opening issue file…</p>}><AccountGate role="citizen">{() => <IssueDetailPage />}</AccountGate></Suspense>} />
          <Route path="/govt" element={<Suspense fallback={<p role="status" className="hardware-tile p-6 font-mono text-xs uppercase tracking-widest text-zinc-400">Loading Government workspace…</p>}><AccountGate role="govt">{(session) => <GovtDashboard key={session.user.id} session={session} />}</AccountGate></Suspense>} />
          <Route path="/contractor" element={<Suspense fallback={<p role="status" className="hardware-tile p-6 font-mono text-xs uppercase tracking-widest text-zinc-400">Loading Contractor workspace…</p>}><AccountGate role="contractor">{(session) => <ContractorPortal key={session.user.id} session={session} />}</AccountGate></Suspense>} />
          <Route path="*" element={<><h1 className="page-title">Page not found</h1><GlowButton to="/" className="mt-5">Back to overview</GlowButton></>} />
        </Routes>
      </main>
    </div>
  );
}
