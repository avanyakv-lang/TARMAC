import { isAndroidApp } from '../utils/platform.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, Camera, CircleCheck, ClipboardList, CloudOff, House, Radio, ShieldCheck, Smartphone } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { CivicLedgerFeed } from '../components/citizen/CivicLedgerFeed.jsx';
import { LiveCaptureModal } from '../components/citizen/LiveCaptureModal.jsx';
import { useCaptureDevice } from '../components/citizen/useCaptureDevice.js';
import { isAuditReady, WarrantyAuditCard, warrantyMilestone } from '../components/citizen/WarrantyAuditCard.jsx';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';
import { ComplaintModal } from '../components/citizen/ComplaintModal.jsx';
import { uploadComplaint } from '../components/citizen/complaintPhotos.js';
import { api, retryable } from '../lib/citizenApi.js';
import { requestAccount } from '../lib/accountApi.js';
import { AccountChip } from '../components/auth/AuthWindow.jsx';
import { useCivicSocket } from '../lib/civicSocket.js';
import { cn } from '../lib/cn.js';
import { translations } from '../i18n/translations.js';
import { flushReports, queueReport, readQueue, removeQueuedReport } from '../utils/offlineQueue.js';
import '../components/citizen/citizen.css';

const dockItems = [
  { hash: '#citizen-home', label: 'home', icon: House },
  { hash: '#citizen-repairs', label: 'repairs', icon: ClipboardList },
  { hash: '#citizen-warranty', label: 'warranty', icon: ShieldCheck },
];
const refreshEvents = new Set(['REPORT_CREATED', 'CLUSTER_UPDATED', 'TENDER_APPROVED', 'BID_PLACED', 'ESCROW_RELEASED', 'ESCROW_ORDER_CREATED', 'DIG_ONCE_UPDATED', 'SLA_ESCALATED', 'WARRANTY_TRIGGERED', 'DEMO_RESET']);

function readPreference(key, fallback) {
  try { return localStorage.getItem('tarmac.citizen.' + key) ?? fallback; } catch { return fallback; }
}

function remember(key, value) {
  try { localStorage.setItem('tarmac.citizen.' + key, value); } catch { /* The current render retains the preference. */ }
}

export function CitizenPortal({ session }) {
  const [language, setLanguage] = useState(() => readPreference('language', 'en') === 'kn' ? 'kn' : 'en');
  const [compact, setCompact] = useState(() => !isAndroidApp && readPreference('view', 'wide') === 'mobile');
  const [camera, setCamera] = useState(null);
  const [complaint, setComplaint] = useState(false);
  const [auditResults, setAuditResults] = useState({});
  const [myReports, setMyReports] = useState([]);
  const [deletingReportId, setDeletingReportId] = useState('');

  const [providers, setProviders] = useState(null);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const device = useCaptureDevice();
  const notify = useToast();
  const t = translations[language];
  const { clusters, loading, failed, refresh, transport } = useLedger(() => {
    setAuditResults({});
    device.release();
    setCamera(null);
    setComplaint(false);
  });
  const live = transport !== 'offline';
  const { records, enabled, reload, sync } = useOfflineReports(session, t, notify, refresh);
  const { hash } = useLocation();

  useEffect(() => {

    function online() {
      setIsOnline(true);

      refresh();
    }
    const offline = () => setIsOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [refresh]);

  useEffect(warmOfflineShell, []);
  useEffect(() => {
    let active = true;
    const refreshProviders = () => {
      if (navigator.onLine) api('/health').then((status) => { if (active) setProviders(status); }).catch(() => {});
    };
    refreshProviders();
    const timer = window.setInterval(refreshProviders, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  function selectLanguage(value) {
    remember('language', value);
    setLanguage(value);
  }

  function toggleView() {
    remember('view', compact ? 'wide' : 'mobile');
    setCompact(!compact);
  }

  const resolveAddress = useCallback(({ lat, lng }, signal) =>
    requestAccount(session, '/regions/resolve?lat=' + lat + '&lng=' + lng, { signal }), [session]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    requestAccount(session, '/reports/mine', { signal: controller.signal })
      .then((rows) => { if (!controller.signal.aborted && Array.isArray(rows)) setMyReports(rows); })
      .catch(() => {});
    return () => controller.abort();
  }, [session, clusters]);

  const handleDeleteReport = useCallback(async (report) => {
    if (!session || deletingReportId) return;
    if (!window.confirm('Delete your complaint for "' + (report.road_name || 'this road') + '"? This cannot be undone.')) return;
    setDeletingReportId(report.id);
    try {
      const result = await requestAccount(session, '/reports/' + encodeURIComponent(report.id), { method: 'DELETE' });
      setMyReports((prev) => prev.filter((item) => item.id !== report.id));
      notify({
        title: 'Complaint deleted',
        message: result.deleted_cluster ? 'The issue folder was removed.' : 'Your report was removed from this cluster.',
        tone: 'success',
      });
      refresh();
    } catch (error) {
      notify({ title: 'Could not delete complaint', message: error.message, tone: 'error' });
    } finally {
      setDeletingReportId('');
    }
  }, [session, deletingReportId, notify, refresh]);

  const myReportsByCluster = Object.fromEntries(myReports.map((item) => [item.cluster_id, item]));

  function openCamera(target = null) {
    device.open();
    setCamera({ target });
  }

  function closeCamera() {
    device.release();
    setCamera(null);
  }

  async function saveOffline(report) {
    try {
      await queueReport(report, session.user.id);
      await reload();
    } catch {
      throw messageError('queueFailed');
    }
    notify({ title: t.queued, message: t.queuedMessage, tone: 'info' });
    return { title: 'queued' };
  }

  async function submitCapture(report) {
    if (camera?.target) {
      if (!navigator.onLine) throw messageError('auditOffline');
      const result = await requestAccount(session, '/tenders/' + camera.target.tender.id + '/warranty-checkin', { body: { capture: report.capture } })
        .catch((error) => { throw messageError(retryable(error) && !navigator.onLine ? 'auditOffline' : 'auditIssue'); });
      const title = result.released ? 'auditSuccess' : result.payment_pending ? 'auditOrder' : 'auditHeld';
      setAuditResults((state) => ({ ...state, [camera.target.id]: result }));
      notify({ title: t[title], message: result.contractor ? t.auditTrust(result.contractor.trust_score) : undefined, tone: result.released || result.payment_pending ? 'success' : 'info' });
      refresh();
      return { title, verification: result.verification, trust: result.contractor?.trust_score };
    }

    if (!navigator.onLine) return saveOffline(report);
    let result;
    try {
      result = await uploadComplaint(session, report);
    } catch (error) {
      if (retryable(error)) return saveOffline(report);
      if (error.status === 401) throw messageError('sessionIssue');
      throw error;
    }
    const title = result.duplicate ? 'alreadyLogged' : result.cluster.report_count > 1 ? 'merged' : 'logged';
    notify({ title: t[title], tone: 'success' });
    refresh();
    return { title, report: result.report, cluster: result.cluster, verification: result.verification };
  }

  const audits = clusters.filter((item) => item.tender?.status === 'warranty_hold' || warrantyMilestone(item)?.day50_verified)
    .sort((a, b) => Number(isAuditReady(b)) - Number(isAuditReady(a)));
  const ready = audits.find(isAuditReady);
  const pendingCount = records.filter((item) => !item.error).length;
  const blocked = records.filter((item) => item.error);

  return (
    <div lang={language} className={cn('citizen-page citizen-portal mx-auto space-y-7 sm:space-y-9', compact && 'lg:max-w-[28rem] lg:rounded-[38px] lg:border lg:border-white lg:bg-white/45 lg:px-5 lg:pt-5 lg:shadow-xl')}>
      <section id="citizen-home" tabIndex={-1} className="space-y-5" aria-labelledby="citizen-title">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow mb-2 text-[#ff4a1c]">{t.area}</p>
            <h1 id="citizen-title" className="font-display text-[clamp(2.5rem,6vw,4.5rem)] font-normal leading-[1.04] tracking-[-0.02em] text-ink dark:text-[#f2f2f2]">{t.title}</h1>
            <p className="mt-3 max-w-xl font-mono text-xs leading-6 text-slate-600 dark:text-[#8a8a93] sm:text-sm">{t.tagline}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="frosted-chrome inline-flex rounded-full p-1" role="group" aria-label={t.language}>
              {[['en', 'EN'], ['kn', 'ಕನ್ನಡ']].map(([value, label]) => (
                <button key={value} type="button" lang={value} aria-pressed={language === value} onClick={() => selectLanguage(value)}
                  className={cn('min-h-9 rounded-full px-3.5 font-mono text-xs font-bold transition-colors', language === value ? 'bg-[#ff4a1c] text-[#0b0b0d]' : 'text-slate-700 hover:bg-slate-100 dark:text-[#8a8a93] dark:hover:text-[#f2f2f2]')}>
                  {label}
                </button>
              ))}
            </div>
            <AccountChip session={session} />
            {!isAndroidApp && <button type="button" onClick={toggleView} className="frosted-chrome hidden min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold text-ink lg:inline-flex">
              <Smartphone size={15} aria-hidden="true" />{compact ? t.wideView : t.mobileView}
            </button>}
          </div>
        </header>

        <GlassCard sheen className="citizen-report-card isolate overflow-hidden p-5 sm:p-7">
          <div className="relative space-y-3">
            <span className="grid size-11 place-items-center rounded-[12px] border border-[#ff4a1c]/35 bg-[#ff4a1c]/12 text-[#ff4a1c]"><Camera size={22} aria-hidden="true" /></span>
            <h2 className="font-display text-[clamp(1.45rem,3.1vw,2.25rem)] font-normal leading-tight tracking-[-0.02em] text-ink dark:text-[#f2f2f2]">{t.reportHeading}</h2>
            <p className="max-w-lg font-mono text-xs leading-6 text-slate-700 dark:text-[#8a8a93] sm:text-sm">{t.reportCopy}</p>
            <div className="flex flex-wrap items-center gap-2">
              <GlowButton onClick={() => setComplaint(true)}><Camera size={17} aria-hidden="true" />{t.reportHeading}</GlowButton>
              {providers?.demo_mode === true && <GlowButton variant="ghost" onClick={() => openCamera()}>{t.openCamera} · Demo</GlowButton>}
              <GlowButton variant="secondary" to="#citizen-repairs">{t.skipToLedger}<ArrowDown size={15} aria-hidden="true" /></GlowButton>
            </div>
            <div className="flex flex-wrap gap-2 pt-0.5 text-[11px] font-bold">
              <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5', live && isOnline ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900')} role="status">
                {live && isOnline ? <Radio size={13} aria-hidden="true" /> : <CloudOff size={13} aria-hidden="true" />}
                {isOnline ? live ? transport === 'polling' ? t.liveSync : t.online : t.serverUnavailable : t.offline}
              </span>
              {enabled && <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/80 px-2.5 py-1.5 text-slate-700">
                <CircleCheck size={13} className="text-blue-800" aria-hidden="true" />{t.offlineReady}
              </span>}
              {pendingCount > 0 && <button onClick={sync} type="button" className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-blue-900" disabled={!isOnline}>{t.queuedCount(pendingCount)}</button>}
            </div>
            {providers?.provider_status && <ProviderHealth health={providers} t={t} />}
          </div>
        </GlassCard>

        {enabled === false && <p role="status" className="text-sm text-slate-600">{t.syncUnavailable}</p>}
        {blocked.length > 0 && <div role="status" className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          <p>{t.queueProblem(blocked.length)}</p>
          {blocked.map((item) => <p key={item.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>{item.message || t.reportIssue}</span>
            <button type="button" className="min-h-9 font-bold underline" onClick={() => removeQueuedReport(item.id).then(reload).catch(() => notify({ title: t.queueFailed, tone: 'error' }))}>{t.discard}</button>
          </p>)}
        </div>}
        {ready && <Link to="#citizen-warranty" className="citizen-audit-ready flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-900">
          <span className="flex items-center gap-2"><ShieldCheck className="shrink-0" size={19} aria-hidden="true" />{t.auditReady} · {ready.road_name || t.unnamedRoad}</span>
          <ArrowDown size={16} className="shrink-0" aria-hidden="true" />
        </Link>}
      </section>

      <CivicLedgerFeed
        clusters={clusters}
        loading={loading}
        failed={failed}
        onRetry={refresh}
        t={t}
        compact={compact}
        myReportsByCluster={myReportsByCluster}
        onDeleteReport={handleDeleteReport}
        deletingReportId={deletingReportId}
      />

      <section id="citizen-warranty" tabIndex={-1} aria-labelledby="citizen-warranty-title" className="space-y-4">
        <div>
          <h2 id="citizen-warranty-title" className="text-[clamp(1.65rem,4vw,2.25rem)] font-bold leading-tight tracking-[-0.045em]">{t.audit}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">{t.auditCopy}</p>
        </div>
        {audits.length > 0 ? <div className={cn('grid gap-4', !compact && 'lg:grid-cols-2')}>
          {audits.map((cluster) => <WarrantyAuditCard key={cluster.id} cluster={cluster} receipt={auditResults[cluster.id]} t={t} onOpen={openCamera} />)}
        </div> : !loading && !failed && <GlassCard className="p-5 text-sm font-semibold text-slate-600">{t.auditEmpty}</GlassCard>}
      </section>

      <nav aria-label={t.dock} className="citizen-dock frosted-chrome fixed left-1/2 z-[1050] flex w-[calc(100%-2rem)] max-w-[25rem] -translate-x-1/2 gap-1 rounded-full p-1.5">
        {dockItems.map(({ hash: destination, label, icon: Icon }) => {
          const active = (hash === '#citizen-updates' ? '#citizen-warranty' : hash || dockItems[0].hash) === destination;
          return <Link key={destination} to={destination} aria-current={active ? 'location' : undefined}
            className={cn('flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-bold',
              active ? 'bg-blue-100 text-blue-900' : 'text-slate-700 hover:bg-slate-100')}>
            <Icon size={17} className="shrink-0" aria-hidden="true" />{t[label]}
          </Link>;
        })}
      </nav>

      {complaint && <ComplaintModal {...{ language, t, resolveAddress }} onClose={() => setComplaint(false)} onSubmit={submitCapture} />}
      {camera && <LiveCaptureModal demoMode={providers?.demo_mode === true} device={device} target={camera.target} t={t} onClose={closeCamera} onSubmit={submitCapture} />}
    </div>
  );
}

function messageError(key) {
  return Object.assign(new Error(key), { messageKey: key });
}

function useLedger(onReset) {
  const [clusters, setClusters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const requests = useRef({});
  const refresh = useCallback(() => {
    const state = requests.current;
    state.abort?.abort();
    if (!navigator.onLine) {
      setLoading(false);
      setFailed(true);
      return;
    }
    const controller = new AbortController();
    state.abort = controller;
    api('/clusters', { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result)) throw new Error('Invalid cluster response');
        setClusters(result);
        setFailed(false);
      }).catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
  }, []);

  function broadcast(event) {
    if (!refreshEvents.has(event.type)) return;
    if (event.type === 'DEMO_RESET') onReset();
    clearTimeout(requests.current.debounce);
    requests.current.debounce = window.setTimeout(refresh, 120);
  }

  const transport = useCivicSocket({ onConnect: refresh, onEvent: broadcast });
  useEffect(() => {
    refresh();
    const state = requests.current;
    return () => { clearTimeout(state.debounce); state.abort?.abort(); };
  }, [refresh]);

  return { clusters, loading, failed, refresh, transport };
}

function useOfflineReports(session, t, notify, refresh) {
  const [records, setRecords] = useState([]);
  const [enabled, setEnabled] = useState(null);

  const reload = useCallback(async () => {
    try {
      const saved = await readQueue(session.user);
      setRecords(saved);
      setEnabled(true);
    } catch {
      setEnabled(false);
    }
  }, [session.user]);

  const synced = useCallback(() => {
    notify({ title: t.synced, tone: 'success' });
    refresh();
  }, [notify, refresh, t]);

  const sync = useCallback(() => {
    if (!navigator.onLine) return;
    flushReports(session.user, (report) => uploadComplaint(session, report), (error) => error.status === 401 || retryable(error), synced)
      .catch(() => setEnabled(false))
      .finally(reload);
  }, [reload, session, synced]);

  useEffect(() => {
    reload();
    sync();
    window.addEventListener('online', sync);
    const timer = window.setInterval(sync, 20000);
    return () => {
      window.removeEventListener('online', sync);
      window.clearInterval(timer);
    };
  }, [reload, sync]);

  return { records, enabled, reload, sync };
}

function warmOfflineShell() {
  if (isAndroidApp || !import.meta.env.PROD || !navigator.serviceWorker) return;
  let active = true;
  navigator.serviceWorker.ready
    .then((registration) => {
      if (!active) return;
      const assets = [
        ...Array.from(document.querySelectorAll('script[src], link[rel="stylesheet"]'), (node) => node.src || node.href),
        ...performance.getEntriesByType('resource').map(({ name }) => name),
      ];
      registration.active?.postMessage({ type: 'CACHE_CITIZEN_ASSETS', assets });
    })
    .catch(() => { /* IndexedDB queueing remains available if shell caching is unavailable. */ });
  return () => { active = false; };
}

function ProviderHealth({ health, t }) {
  const { agnes, weather, geocoder, payments, wards_loaded } = health.provider_status;
  const connection = health.provider_details?.payment_connection;
  const paymentText = payments === 'simulated' ? t.simulated : connection === 'error' ? t.unavailable : connection === 'live' ? t.testConnected : t.testConfigured;
  return <details className="max-w-md text-xs text-slate-700">
    <summary className="w-fit cursor-pointer font-semibold">{t.providers}</summary>
    <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-xl bg-white/80 p-2.5">
      <dt>Agnes</dt><dd>{t[agnes]}</dd>
      <dt>{t.forecast}</dt><dd>{t[weather]}</dd>
      <dt>{t.streetLookup}</dt><dd>{t[geocoder]}</dd>
      <dt>{t.payment}</dt><dd>{paymentText}</dd>
      <dt>{t.wardLayer}</dt><dd>{wards_loaded}</dd>
    </dl>
  </details>;
}
