import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, CircleCheck, ClipboardList, CloudOff, House, Radio, ShieldCheck, Smartphone } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { ChromeCameraIcon } from '../components/citizen/ChromeCameraIcon.jsx';
import { CivicLedgerFeed } from '../components/citizen/CivicLedgerFeed.jsx';
import { LiveCaptureModal } from '../components/citizen/LiveCaptureModal.jsx';
import { useCaptureDevice } from '../components/citizen/useCaptureDevice.js';
import { isAuditReady, WarrantyAuditCard, warrantyMilestone } from '../components/citizen/WarrantyAuditCard.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';
import { api, retryable } from '../lib/citizenApi.js';
import { requestAccount } from '../lib/accountApi.js';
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
  const [compact, setCompact] = useState(() => readPreference('view', 'mobile') === 'mobile');
  const [camera, setCamera] = useState(null);
  const [auditResults, setAuditResults] = useState({});

  const [providers, setProviders] = useState(null);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const device = useCaptureDevice();
  const notify = useToast();
  const t = translations[language];
  const { clusters, loading, failed, refresh, transport } = useLedger(() => {
    setAuditResults({});
    device.release();
    setCamera(null);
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
    if (camera.target) {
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
      result = await requestAccount(session, '/reports', { body: report });
    } catch (error) {
      if (retryable(error)) return saveOffline(report);
      throw messageError(error.status === 422 ? 'locationIssue' : error.status === 401 ? 'sessionIssue' : 'reportIssue');
    }
    const title = result.photo_duplicate ? 'duplicateOutcome'
      : result.duplicate ? 'alreadyLogged' : result.merged ? 'merged' : 'logged';
    notify({ title: t[title], tone: result.photo_duplicate ? 'info' : 'success' });
    refresh();
    return {
      title,
      verification: result.verification,
      issue: {
        kind: result.photo_duplicate ? 'photo_duplicate'
          : result.duplicate ? 'duplicate' : result.merged ? 'merged' : 'created',
        ticket: result.cluster.id,
        ward: result.cluster.ward_name,
        distance: result.distance_m ?? 0,
        priority: result.cluster.priority,
        escalated: result.cluster.corridor_escalated,
        evidence: result.cluster.report_count,
        submissions: result.cluster.submission_count ?? result.cluster.report_count,
        citizens: result.cluster.unique_citizen_count ?? 0,
        reason: result.photo_duplicate?.reason,
      },
    };
  }

  const audits = clusters.filter((item) => item.tender?.status === 'warranty_hold' || warrantyMilestone(item)?.day50_verified)
    .sort((a, b) => Number(isAuditReady(b)) - Number(isAuditReady(a)));
  const ready = audits.find(isAuditReady);
  const pendingCount = records.filter((item) => !item.error).length;
  const blocked = records.filter((item) => item.error);

  return (
    <div lang={language} className={cn('citizen-page citizen-portal mx-auto space-y-6', compact && 'lg:max-w-[28rem]')}>
      <section id="citizen-home" tabIndex={-1} className="space-y-4" aria-labelledby="citizen-report-title">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-full border border-white/10 bg-[#141417] p-1" role="group" aria-label={t.language}>
            {[['en', 'EN'], ['kn', 'ಕನ್ನಡ']].map(([value, label]) => (
              <button key={value} type="button" lang={value} aria-pressed={language === value} onClick={() => selectLanguage(value)}
                className={cn('min-h-8 rounded-full px-3 font-mono text-[11px] font-bold uppercase tracking-wider transition-colors',
                  language === value ? 'bg-[#ff4d2e] text-white shadow-[0_0_12px_rgba(255,77,46,0.45)]' : 'text-zinc-400 hover:text-white')}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={toggleView} className="hardware-tile hidden min-h-9 items-center gap-1.5 rounded-full px-3 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-200 lg:inline-flex">
              <Smartphone size={13} aria-hidden="true" />{compact ? t.wideView : t.mobileView}
            </button>
          </div>
        </header>

        <section className="hardware-tile isolate p-5">
          <div className="relative space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-14 shrink-0 place-items-center rounded-2xl border border-white/12 bg-gradient-to-b from-[#1f2026] to-[#0b0b0e] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]">
                  <ChromeCameraIcon size="lg" />
                </span>
                <div>
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
                    <span className="signal-dot mr-2 align-middle" aria-hidden="true" />
                    00 Live Capture
                  </p>
                  <p className="font-dot mt-0.5 text-sm font-bold uppercase tracking-wider text-zinc-200">Lens Ready</p>
                </div>
              </div>
              <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider',
                live && isOnline ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-amber-400/30 bg-amber-500/15 text-amber-300')} role="status">
                {live && isOnline ? <Radio size={11} aria-hidden="true" /> : <CloudOff size={11} aria-hidden="true" />}
                {isOnline ? live ? transport === 'polling' ? t.liveSync : t.online : t.serverUnavailable : t.offline}
              </span>
            </div>

            <div className="space-y-2">
              <h2 id="citizen-report-title" className="text-[1.45rem] font-extrabold leading-tight tracking-[-0.035em] text-white">
                {t.reportHeading}
              </h2>
              <p className="font-mono text-xs leading-5 text-zinc-400">{t.reportCopy}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => openCamera()}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#ff4d2e]/70 bg-[#ff4d2e] px-4 font-mono text-xs font-bold uppercase tracking-wider text-white shadow-[0_8px_24px_-6px_rgba(255,77,46,0.65)] transition hover:bg-[#ff5e42] active:scale-[0.98]"
              >
                <ChromeCameraIcon size="sm" />
                {t.openCamera}
              </button>
              <Link
                to="#citizen-repairs"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200 transition hover:border-white/30 hover:text-white"
              >
                {t.skipToLedger}
                <ArrowDown size={14} aria-hidden="true" />
              </Link>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-white/[0.06] pt-3 font-mono text-[10px] font-semibold uppercase tracking-wider">
              {enabled && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-zinc-300">
                  <CircleCheck size={12} className="text-[#ff4d2e]" aria-hidden="true" />{t.offlineReady}
                </span>
              )}
              {pendingCount > 0 && (
                <button onClick={sync} type="button" className="rounded-full border border-[#ff4d2e]/40 bg-[#ff4d2e]/15 px-2.5 py-1 text-[#ff8b73]" disabled={!isOnline}>
                  {t.queuedCount(pendingCount)}
                </button>
              )}
            </div>
            {providers?.provider_status && <ProviderHealth health={providers} t={t} />}
          </div>
        </section>

        {enabled === false && <p role="status" className="font-mono text-xs text-zinc-400">{t.syncUnavailable}</p>}
        {blocked.length > 0 && <div role="status" className="hardware-tile space-y-2 border-amber-400/35 px-4 py-3 font-mono text-xs text-amber-200">
          <p>{t.queueProblem(blocked.length)}</p>
          {blocked.map((item) => <p key={item.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>{item.expired ? t.expired : t.reportIssue}</span>
            <button type="button" className="min-h-9 font-bold underline" onClick={() => removeQueuedReport(item.id).then(reload).catch(() => notify({ title: t.queueFailed, tone: 'error' }))}>{t.discard}</button>
          </p>)}
        </div>}
        {ready && <Link to="#citizen-warranty" className="citizen-audit-ready hardware-tile flex min-h-14 items-center justify-between gap-3 border-emerald-400/40 px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
          <span className="flex items-center gap-2"><ShieldCheck className="shrink-0" size={18} aria-hidden="true" />{t.auditReady} · {ready.road_name || t.unnamedRoad}</span>
          <ArrowDown size={15} className="shrink-0" aria-hidden="true" />
        </Link>}
      </section>

      <CivicLedgerFeed clusters={clusters} loading={loading} failed={failed} onRetry={refresh} t={t} compact={compact} />

      <section id="citizen-warranty" tabIndex={-1} aria-labelledby="citizen-warranty-title" className="space-y-4">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
            <span className="signal-dot mr-2 align-middle" aria-hidden="true" />
            Verification Module
          </p>
          <h2 id="citizen-warranty-title" className="font-dot mt-1 text-2xl font-bold uppercase leading-none tracking-[0.04em] text-ink">{t.audit}</h2>
          <p className="mt-2 font-mono text-[11px] leading-5 text-slate-600">{t.auditCopy}</p>
        </div>
        {audits.length > 0 ? <div className="grid gap-3">
          {audits.map((cluster) => <WarrantyAuditCard key={cluster.id} cluster={cluster} receipt={auditResults[cluster.id]} t={t} onOpen={openCamera} />)}
        </div> : !loading && !failed && <div className="hardware-tile p-5 font-mono text-xs uppercase tracking-wider text-zinc-400">{t.auditEmpty}</div>}
      </section>

      <nav aria-label={t.dock} className="citizen-dock fixed left-1/2 z-[1050] flex w-[calc(100%-2rem)] max-w-[25rem] -translate-x-1/2 gap-1 rounded-full border border-white/15 bg-[#121216]/85 p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.75)] backdrop-blur-xl">
        {dockItems.map(({ hash: destination, label, icon: Icon }) => {
          const active = (hash === '#citizen-updates' ? '#citizen-warranty' : hash || dockItems[0].hash) === destination;
          return <Link key={destination} to={destination} aria-current={active ? 'location' : undefined}
            className={cn('flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-2 font-mono text-[11px] font-bold uppercase tracking-wide transition-colors',
              active ? 'bg-[#ff4d2e] text-white shadow-[0_0_16px_rgba(255,77,46,0.45)]' : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white')}>
            <Icon size={15} className="shrink-0" aria-hidden="true" />{t[label]}
          </Link>;
        })}
      </nav>

      {camera && <LiveCaptureModal device={device} target={camera.target} t={t} onClose={closeCamera} onSubmit={submitCapture} />}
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

  const synced = useCallback((result) => {
    const title = result?.photo_duplicate ? 'duplicateOutcome'
      : result?.duplicate ? 'alreadyLogged' : result?.merged ? 'merged' : 'synced';
    notify({
      title: t[title],
      message: result?.photo_duplicate?.reason,
      tone: result?.photo_duplicate ? 'info' : 'success',
    });
    refresh();
  }, [notify, refresh, t]);

  const sync = useCallback(() => {
    if (!navigator.onLine) return;
    flushReports(session.user, (report) => requestAccount(session, '/reports', { body: report }), (error) => error.status === 401 || retryable(error), synced)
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
  if (!import.meta.env.PROD || !navigator.serviceWorker) return;
  let active = true;
  navigator.serviceWorker.register('/citizen-sw.js', { scope: '/citizen' })
    .then(() => navigator.serviceWorker.ready)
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
  return <details className="max-w-md font-mono text-[11px] text-zinc-400">
    <summary className="w-fit cursor-pointer font-semibold uppercase tracking-wider text-zinc-300">{t.providers}</summary>
    <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-xl border border-white/10 bg-[#0b0b0e] p-3 text-zinc-300">
      <dt>Agnes</dt><dd>{t[agnes]}</dd>
      <dt>{t.forecast}</dt><dd>{t[weather]}</dd>
      <dt>{t.streetLookup}</dt><dd>{t[geocoder]}</dd>
      <dt>{t.payment}</dt><dd>{paymentText}</dd>
      <dt>{t.wardLayer}</dt><dd>{wards_loaded}</dd>
    </dl>
  </details>;
}
