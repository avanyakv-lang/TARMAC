import { OfficialBaseline } from '../components/govt/OfficialBaseline.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Plus, Radio, ShieldCheck } from 'lucide-react';
import { api } from '../lib/citizenApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { IssueFolder } from '../components/ui/IssueFolder.jsx';
import { BengaluruMap } from '../components/govt/BengaluruMap.jsx';
import { CopilotInspector } from '../components/govt/CopilotInspector.jsx';
import { DigOnceModal } from '../components/govt/DigOnceModal.jsx';
import { OperationsMetrics } from '../components/govt/OperationsMetrics.jsx';
import { clusterName, ensureGovt, govtRequest, signInGovernment, signOutGovernment } from '../components/govt/govtApi.js';
import '../components/govt/govt.css';

const refreshEvents = new Set(['REPORT_CREATED', 'CLUSTER_UPDATED', 'TENDER_APPROVED', 'BID_PLACED', 'ESCROW_RELEASED', 'ESCROW_ORDER_CREATED', 'SLA_ESCALATED', 'WARRANTY_TRIGGERED', 'DIG_ONCE_UPDATED', 'DEMO_RESET']);
const wardRequests = new Map();
function loadWards(layer) {
  if (!wardRequests.has(layer)) wardRequests.set(layer, api('/geo/wards?layer=' + layer).catch((error) => { wardRequests.delete(layer); throw error; }));
  return wardRequests.get(layer);
}

function decision(item) {
  if (item.status === 'pending_review' && item.sla_escalated) return [0, 'Review overdue complaint'];
  if (item.tender?.status === 'proof_submitted') return [1, 'Verify completion proof'];
  if (item.status === 'pending_review') return [2, item.ai_brief?.tender_draft ? 'Review tender draft' : 'Assess reported damage'];
  if (item.status === 'tender_open' && item.ranked_bids?.length) return [3, 'Evaluate bids'];
  if (item.status === 'tender_open') return [4, 'Awaiting contractor bids'];
  if (item.status === 'warranty_hold') return [4, 'Monitor warranty check-in'];
  return [4, 'Awaiting contractor proof'];
}
const priorityRank = { high: 0, medium: 1, low: 2 };

export function GovtDashboard() {
  const [view, setView] = useState('live');
  const [session, setSession] = useState(null);
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [region, setRegion] = useState('');
  const [regions, setRegions] = useState([]);
  const [regionError, setRegionError] = useState(false);
  const [data, setData] = useState({ clusters: [], stats: null, health: null, zones: null });
  const [layers, setLayers] = useState({ ward: 'gba', clusters: true, zones: true });
  const [wards, setWards] = useState({});
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get('cluster'));
  const [detail, setDetail] = useState(null);
  const [focus, setFocus] = useState(null);
  const [editing, setEditing] = useState(false);
  const [inspectorVersion, setInspectorVersion] = useState(0);
  const [error, setError] = useState('');
  const [wardError, setWardError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const requests = useRef({});
  const inspector = useRef(null);

  const authenticate = useCallback((allowDemo = false) => {
    setAuthError('');
    setAuthBusy(true);
    ensureGovt({ allowDemo }).then((value) => { if (value) setSession(value); })
      .catch((failure) => setAuthError(failure.message))
      .finally(() => setAuthBusy(false));
  }, []);
  useEffect(() => { if (!session) authenticate(false); }, [session, authenticate]);

  async function login(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setAuthBusy(true);
    setAuthError('');
    try { setSession(await signInGovernment(form.get('name'), form.get('password'))); }
    catch (failure) { setAuthError(failure.message); }
    finally { setAuthBusy(false); }
  }

  const refresh = useCallback(async () => {
    const state = requests.current;
    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;
    const paths = { clusters: '/clusters?view=summary', stats: '/dashboard/stats', health: '/health', zones: '/geo/dig-once' };
    const results = await Promise.allSettled(Object.values(paths).map((path) => api(path, { signal: controller.signal })));
    if (controller.signal.aborted) return;
    setData((previous) => ({
      ...previous,
      ...Object.fromEntries(Object.keys(paths).flatMap((key, index) => results[index].status === 'fulfilled' ? [[key, results[index].value]] : [])),
    }));
    setError(results.some(({ status }) => status === 'rejected') ? 'Some live data could not be refreshed.' : '');
  }, []);
  const transport = useCivicSocket({ onConnect: refresh, onEvent: ({ type }) => {
    if (!refreshEvents.has(type)) return;
    if (type === 'DEMO_RESET') {
      setSelected(null);
      setDetail(null);
      setFocus(null);
      setEditing(false);
      setInspectorVersion((version) => version + 1);
    }
    clearTimeout(requests.current.timer);
    requests.current.timer = setTimeout(refresh, 160);
  } });
  useEffect(() => {
    refresh();
    const state = requests.current;
    return () => { state.controller?.abort(); clearTimeout(state.timer); };
  }, [refresh]);
  const loadBoundary = useCallback((layer) => {
    setWardError('');
    if (layer === 'off') return;
    loadWards(layer).then((value) => setWards((previous) => ({ ...previous, [layer]: value })))
      .catch(() => setWardError('Ward boundaries could not be loaded.'));
  }, []);
  useEffect(() => { loadBoundary(layers.ward); }, [layers.ward, loadBoundary]);

  useEffect(() => {
    const controller = new AbortController();
    async function fetchRegions() {
      const result = [];
      for (let offset = 0; ; offset += 200) {
        const page = await api('/regions?limit=200&offset=' + offset, { signal: controller.signal });
        result.push(...page);
        if (page.length < 200) break;
      }
      if (!controller.signal.aborted) setRegions(result);
    }
    fetchRegions().catch(() => { if (!controller.signal.aborted) setRegionError(true); });
    return () => controller.abort();
  }, []);

  const { clusters: allClusters, stats, health, zones } = data;
  const regionOptions = [...new Map([
    ...allClusters.filter((item) => item.region_id).map((item) => [item.region_id, item.region_name]),
    ...regions.map((item) => [item.id, item.name]),
  ]).entries()].sort((a, b) => (a[1] ?? '').localeCompare(b[1] ?? ''));
  const clusters = allClusters.filter((item) => !region || (region === 'unmapped' ? item.region_id == null : String(item.region_id) === region));
  const queue = clusters.filter(({ status }) => status !== 'closed').sort((a, b) => decision(a)[0] - decision(b)[0]
    || priorityRank[a.priority] - priorityRank[b.priority] || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const listedCluster = clusters.find(({ id }) => id === selected) ?? queue[0];
  const detailId = listedCluster?.id;
  const cluster = detail && detail.id === detailId ? detail.value : listedCluster;
  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    api('/clusters/' + detailId, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setDetail({ id: detailId, value }); })
      .catch(() => { if (!controller.signal.aborted) setDetail(null); });
    return () => controller.abort();
  }, [detailId, allClusters]);
  const overdueCandidate = queue.find(({ status, priority, sla_escalated }) => status === 'pending_review' && priority === 'high' && !sla_escalated);
  const warrantyCandidate = queue.find(({ tender, milestones }) => tender?.status === 'warranty_hold' && milestones?.some((stage) => stage.stage === 'warranty_20' && stage.status === 'locked' && !stage.day50_ready))
    ?? queue.find(({ tender }) => tender?.status === 'warranty_hold');
  const ready = queue.filter(({ milestones }) => milestones?.some((stage) => stage.stage === 'warranty_20' && stage.status === 'locked' && stage.day50_ready));

  const select = useCallback((item, reveal = false) => {
    setSelected(item.id);
    setFocus({ lat: item.center_lat, lng: item.center_lng });
    if (reveal && window.innerWidth < 1024) inspector.current?.scrollIntoView({ block: 'start' });
  }, []);
  const selectFromMap = useCallback((item) => select(item, true), [select]);
  async function warp(action, item) {
    setBusy(action);
    setNotice('');
    try {
      const result = await govtRequest('/demo/time-warp', action === 'breach_sla' ? { action, clusterId: item.id } : { action, tenderId: item.tender.id });
      setNotice(action === 'breach_sla' ? 'SLA breach escalated to ' + result.escalated_to + ' · ' + clusterName(item) : 'Day-50 Citizen Check-In is open · ' + clusterName(item));
      select(item);
      await refresh();
    } catch (failure) { setNotice(failure.message); }
    finally { setBusy(''); }
  }
  async function resetDemo() {
    if (!window.confirm('Reset the demo ledger to five fresh Bengaluru clusters? Demo reports, bids, and edits will be cleared.')) return;
    setBusy('reset');
    setNotice('');
    try {
      const result = await govtRequest('/demo/reset');
      setSelected(null);
      setDetail(null);
      setFocus(null);
      setInspectorVersion((version) => version + 1);
      setNotice('Demo reset · ' + result.cluster_count + ' fresh clusters restored');
      await refresh();
    } catch (failure) { setNotice(failure.message); }
    finally { setBusy(''); }
  }
  if (!session) {
    return (
      <div className="mx-auto max-w-md space-y-5 py-6">
        <header className="space-y-2 text-center">
          <p className="eyebrow text-[#ff4a1c]">00 · RESTRICTED ACCESS</p>
          <h1 className="page-title">BBMP Officer Login</h1>
          <p className="font-mono text-xs leading-6 text-slate-600 dark:text-[#8a8a93]">
            Sign in with your government officer credentials to open Bengaluru Road Operations.
          </p>
        </header>
        <GlassCard className="p-5 sm:p-6">
          <form className="space-y-4" onSubmit={login}>
            <label className="grid gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-slate-700 dark:text-[#d4d4dc]">
              Government account
              <input
                required
                name="name"
                autoComplete="username"
                placeholder="Officer ID or name"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm normal-case tracking-normal text-ink dark:border-[#26262b] dark:bg-[#0b0b0d] dark:text-[#f2f2f2]"
              />
            </label>
            <label className="grid gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-slate-700 dark:text-[#d4d4dc]">
              Password
              <input
                required
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm normal-case tracking-normal text-ink dark:border-[#26262b] dark:bg-[#0b0b0d] dark:text-[#f2f2f2]"
              />
            </label>
            {authError && (
              <p role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-2.5 font-mono text-xs text-rose-700 dark:text-rose-300">
                {authError}
              </p>
            )}
            <GlowButton type="submit" className="w-full" loading={authBusy}>
              <ShieldCheck size={16} aria-hidden="true" />
              Sign in as Govt Officer
            </GlowButton>
          </form>
          {health?.demo_mode === true && (
            <div className="mt-4 border-t border-slate-200 pt-4 dark:border-[#26262b]">
              <GlowButton
                variant="secondary"
                className="w-full"
                disabled={authBusy}
                onClick={() => authenticate(true)}
              >
                Continue as Demo Officer
              </GlowButton>
            </div>
          )}
        </GlassCard>
      </div>
    );
  }

  return <div className="space-y-5 sm:space-y-6">
    <header className="grid items-start gap-4 xl:grid-cols-[1fr_auto]">
      <div>
        <p className="eyebrow mb-2 text-[#ff4a1c]">00 · GOVERNMENT COMMAND DASHBOARD</p>
        <h1 className="page-title">Bengaluru Road Operations <span className="text-[#ff4a1c]">(GBA / BBMP)</span></h1>
        <div className="mt-4 flex flex-wrap items-start gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#ff4a1c]/30 bg-[#ff4a1c]/12 px-3 py-2 font-mono text-xs font-bold text-[#ff4a1c]"><ShieldCheck size={15} aria-hidden="true" />{session?.user.name ?? 'Ward Engineer'}{session?.user.ward_assigned && ' · ' + session.user.ward_assigned}</span>
          <SystemStatus health={health} transport={transport} refresh={refresh} />
          <GlowButton variant="secondary" onClick={() => { signOutGovernment(); setSession(null); }}>Sign out</GlowButton>
        </div>
      </div>
      {health?.demo_mode && <section className="frosted-chrome rounded-3xl p-3 xl:max-w-[30rem]" aria-label="Demo Time-Warp">
        <h2 className="mb-2 px-1 text-xs font-bold text-slate-700">Demo Time-Warp</h2>
        <div className="flex flex-wrap gap-2">
          <GlowButton variant="secondary" disabled={!session || !overdueCandidate || !!busy} loading={busy === 'breach_sla'} onClick={() => warp('breach_sla', overdueCandidate)}>Fast-Forward +49h (SLA Escalation)</GlowButton>
          <GlowButton variant="secondary" disabled={!session || !warrantyCandidate || !!busy} loading={busy === 'jump_day_50'} onClick={() => warp('jump_day_50', warrantyCandidate)}>Jump to Day 50 (Warranty Audit)</GlowButton>
        </div>
        {health.demo_reset_available && <GlowButton variant="ghost" className="mt-1 text-xs" disabled={!session || !!busy} loading={busy === 'reset'} onClick={resetDemo}>Reset Demo Data</GlowButton>}
        {notice && <p role="status" className="mt-2 text-xs font-semibold text-slate-700">{notice}</p>}
        {ready.length > 0 && <p className="mt-2 text-xs font-semibold text-emerald-800">Day-50 check-in open · {ready.map(clusterName).join(', ')}</p>}
      </section>}
    </header>
    {!session && health?.demo_mode === false && <GlassCard className="p-4 sm:p-5">
      <form className="flex flex-wrap items-end gap-3" onSubmit={login}>
        <label className="grid gap-1 text-sm font-semibold">Government account
          <input required name="name" autoComplete="username" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-ink dark:border-white/10 dark:bg-slate-900" />
        </label>
        <label className="grid gap-1 text-sm font-semibold">Password
          <input required name="password" type="password" autoComplete="current-password" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-ink dark:border-white/10 dark:bg-slate-900" />
        </label>
        <GlowButton type="submit" loading={authBusy}>Sign in</GlowButton>
        {authError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{authError}</p>}
      </form>
    </GlassCard>}
    {(error || (authError && health?.demo_mode)) && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
      {authError ? 'Government sign-in · ' + authError : error}<GlowButton variant="secondary" onClick={authError ? authenticate : refresh}>Retry</GlowButton>
    </div>}
    <nav className="flex flex-wrap gap-2" aria-label="Government dashboard views">
      <GlowButton variant={view === 'live' ? 'primary' : 'secondary'} aria-pressed={view === 'live'} onClick={() => setView('live')}>Live operations</GlowButton>
      <GlowButton variant={view === 'archive' ? 'primary' : 'secondary'} aria-pressed={view === 'archive'} onClick={() => { setView('archive'); setEditing(false); }}>Official Sahaaya Baseline</GlowButton>
    </nav>
    {view === 'archive' ? <OfficialBaseline key={session?.user.id ?? 'signed-out'} session={session} /> : <>
    <OperationsMetrics stats={stats} />
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.48fr)_minmax(0,1fr)]">
      <GlassCard className="space-y-3 overflow-hidden p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold tracking-tight">Ward activity map</h2>
          <GlowButton variant="secondary" disabled={!session} onClick={() => setEditing(true)}><Plus size={15} aria-hidden="true" /> Add Dig-Once Utility Zone</GlowButton>
        </div>
        <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">Region / Ward
          <select value={region} onChange={(event) => { setRegion(event.target.value); setSelected(null); setFocus(null); }}
            className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100">
            <option value="">All regions</option><option value="unmapped">Unmapped / External</option>
            {regionOptions.map(([id, name]) => <option key={id} value={String(id)}>{name}</option>)}
          </select>
        </label>
        {regionError && <p role="status" className="text-xs text-slate-600">Some region options could not be loaded.</p>}
        {wardError && <div role="alert" className="flex items-center gap-2 text-sm text-rose-800">{wardError}<GlowButton variant="secondary" onClick={() => loadBoundary(layers.ward)}>Retry</GlowButton></div>}
        {wards[layers.ward] && <p className="text-xs font-semibold text-slate-600" aria-live="polite">{wards[layers.ward].features.length} ward boundaries loaded</p>}
        <BengaluruMap {...{ layers, setLayers, zones, clusters, focus }} wards={wards[layers.ward]} onSelect={selectFromMap} />
        <h3 className="pt-1 text-sm font-bold">Officer decision queue</h3>
        {!queue.length && <p className="text-sm text-slate-600">No active cases in this view.</p>}
        <ul className="max-h-64 space-y-1 overflow-auto">
          {queue.map((item) => <li key={item.id}><button type="button" aria-pressed={item.id === cluster?.id} onClick={() => select(item, true)} className={'flex min-h-10 w-full flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold ' + (item.id === cluster?.id ? 'bg-blue-100 text-blue-900' : 'bg-slate-50 text-slate-700')}>
            <span>{clusterName(item)}<small className="block text-left">{decision(item)[1]}</small></span><span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{item.sla_escalated ? 'SLA escalated' : item.priority} · {item.upvote_count} upvotes</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 font-mono tabular-nums dark:bg-slate-800 dark:text-slate-200"><Camera size={12} aria-hidden="true" />{item.photo_count ?? 0} {(item.photo_count ?? 0) === 1 ? 'photo' : 'photos'}</span>
            </span>
          </button></li>)}
        </ul>
      </GlassCard>
      <div ref={inspector} className="min-w-0 scroll-mt-36 lg:scroll-mt-24">
        <CopilotInspector key={cluster?.id + ':' + inspectorVersion} cluster={cluster} photoCount={listedCluster?.photo_count ?? 0} photoRevision={allClusters} refresh={refresh} enabled={!!session} paymentMode={health?.provider_status?.payments} />
      </div>
    </div>

    <section aria-labelledby="govt-folders-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="eyebrow mb-1 text-[#ff4a1c]">05 · ISSUE FOLDERS</p>
          <h2 id="govt-folders-heading" className="font-display text-2xl font-normal tracking-tight text-ink dark:text-[#f2f2f2]">
            Active Ward Complaint Folders
          </h2>
        </div>
        <span className="font-mono text-xs text-slate-600 dark:text-[#8a8a93]">
          {clusters.length} {clusters.length === 1 ? 'folder' : 'folders'}
        </span>
      </div>
      {clusters.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {clusters.map((item) => (
            <IssueFolder
              key={item.id}
              cluster={item}
              from="/govt"
              fromLabel="BBMP Govt"
            />
          ))}
        </div>
      ) : (
        <GlassCard className="p-5 font-mono text-sm text-slate-600 dark:text-[#8a8a93]">
          No complaint folders in this region filter.
        </GlassCard>
      )}
    </section>
    </>}
    {editing && <DigOnceModal zones={zones} onClose={() => setEditing(false)} reload={refresh} />}
  </div>;
}

function SystemStatus({ health, transport, refresh }) {
  const live = transport !== 'offline';
  const providers = health?.provider_status;
  const details = health?.provider_details;
  const data = providers ? [
    ['Agnes AI', providers.agnes], ['Open-Meteo Weather', providers.weather], ['OSM Geocoder', providers.geocoder],
    ['Razorpay Mode', providers.payments === 'simulated' ? 'Simulated' : details?.payment_connection === 'live' ? 'Test Mode · Connected' : details?.payment_connection === 'error' ? 'Test Mode · Unavailable' : 'Test Mode · Configured'],
    ['Storage', details?.storage_mode], ['Wards loaded', providers.wards_loaded + ' BBMP · ' + (details?.supplemental_wards_loaded ?? 0) + ' GBA'],
  ] : [];
  return <details className="frosted-chrome rounded-2xl px-3 py-2 text-xs text-slate-700" onToggle={(event) => { if (event.currentTarget.open) refresh(); }}>
    <summary className="flex cursor-pointer items-center gap-2 font-bold text-ink"><Radio size={15} className={live && health ? 'text-emerald-700' : 'text-amber-700'} aria-hidden="true" />Live System Status · {live && health ? transport === 'polling' ? 'Live sync' : 'Connected' : 'Connecting'}</summary>
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-2">{data.map(([name, value]) => <div key={name} className="contents"><dt>{name}</dt><dd className="w-fit rounded-full bg-slate-100 px-2 font-semibold">{value === 'unchecked' ? 'Not checked yet' : value === 'disabled' ? 'Disabled' : value ?? 'Unavailable'}</dd></div>)}</dl>
  </details>;
}
