import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Plus, Radio, ShieldCheck } from 'lucide-react';
import { api } from '../lib/citizenApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { BengaluruMap } from '../components/govt/BengaluruMap.jsx';
import { CopilotInspector } from '../components/govt/CopilotInspector.jsx';
import { DigOnceModal } from '../components/govt/DigOnceModal.jsx';
import { IntakeDedupImpact, OperationsMetrics } from '../components/govt/OperationsMetrics.jsx';
import { clusterName, ensureGovt, govtRequest } from '../components/govt/govtApi.js';
import '../components/govt/govt.css';

const refreshEvents = new Set(['REPORT_CREATED', 'CLUSTER_UPDATED', 'TENDER_APPROVED', 'BID_PLACED', 'ESCROW_RELEASED', 'ESCROW_ORDER_CREATED', 'SLA_ESCALATED', 'WARRANTY_TRIGGERED', 'DIG_ONCE_UPDATED', 'DEMO_RESET']);
const wardRequests = new Map();
function loadWards(layer) {
  if (!wardRequests.has(layer)) wardRequests.set(layer, api('/geo/wards?layer=' + layer).catch((error) => { wardRequests.delete(layer); throw error; }));
  return wardRequests.get(layer);
}

export function GovtDashboard({ session: initialSession }) {
  const [session, setSession] = useState(initialSession ?? null);
  const [authError, setAuthError] = useState('');
  const [data, setData] = useState({ clusters: [], stats: null, health: null, zones: null });
  const [layers, setLayers] = useState({ ward: 'gba', clusters: true, zones: true });
  const [wards, setWards] = useState({});
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [focus, setFocus] = useState(null);
  const [editing, setEditing] = useState(false);
  const [inspectorVersion, setInspectorVersion] = useState(0);
  const [error, setError] = useState('');
  const [wardError, setWardError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [wardFilter, setWardFilter] = useState('all');
  const [metricsError, setMetricsError] = useState('');
  const requests = useRef({});
  const inspector = useRef(null);

  const authenticate = useCallback(() => {
    setAuthError('');
    if (initialSession) {
      setSession(initialSession);
      return;
    }
    ensureGovt().then(setSession).catch((failure) => setAuthError(failure.message));
  }, [initialSession]);
  useEffect(authenticate, [authenticate]);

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
  const refreshMetrics = useCallback(async () => {
    const state = requests.current;
    state.metricsController?.abort();
    const controller = new AbortController();
    state.metricsController = controller;
    if (!session?.token) return;
    try {
      const metrics = await govtRequest('/govt/metrics?ward=' + encodeURIComponent(wardFilter),
        undefined, 'GET', { signal: controller.signal });
      if (!controller.signal.aborted) {
        setData((previous) => ({ ...previous, metrics }));
        setMetricsError('');
      }
    } catch {
      if (!controller.signal.aborted) setMetricsError('Government intake metrics could not be loaded.');
    }
  }, [session?.token, wardFilter]);
  useEffect(() => { refreshMetrics(); }, [refreshMetrics]);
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
    refreshMetrics();
  } });
  useEffect(() => {
    refresh();
    const state = requests.current;
    return () => { state.controller?.abort(); state.metricsController?.abort(); clearTimeout(state.timer); };
  }, [refresh]);
  const loadBoundary = useCallback((layer) => {
    setWardError('');
    if (layer === 'off') return;
    loadWards(layer).then((value) => setWards((previous) => ({ ...previous, [layer]: value })))
      .catch(() => setWardError('Ward boundaries could not be loaded.'));
  }, []);
  useEffect(() => { loadBoundary(layers.ward); }, [layers.ward, loadBoundary]);

  const { clusters, stats, health, zones, metrics } = data;
  const queue = clusters.filter(({ status }) => status !== 'closed');
  const listedCluster = clusters.find(({ id }) => id === selected) ?? queue.find(({ priority }) => priority === 'high') ?? queue[0];
  const detailId = listedCluster?.id;
  const cluster = detail && detail.id === detailId ? detail.value : listedCluster;
  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    api('/clusters/' + detailId, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setDetail({ id: detailId, value }); })
      .catch(() => { if (!controller.signal.aborted) setDetail(null); });
    return () => controller.abort();
  }, [detailId, clusters]);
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
  return <div className="space-y-5">
    <header className="grid items-start gap-4">
      <div className="hardware-tile space-y-3 p-4">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
          <span className="signal-dot mr-2 align-middle" aria-hidden="true" />
          01 Government Command
        </p>
        <h1 className="font-dot text-[1.65rem] font-bold uppercase leading-[1.08] tracking-[0.02em] text-white">
          Bengaluru Road Ops <span className="text-[#ff4d2e]">(GBA / BBMP)</span>
        </h1>
        <div className="flex flex-wrap items-start gap-2 pt-1">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1.5 font-mono text-[11px] font-semibold text-zinc-100">
            <ShieldCheck size={14} className="text-[#ff4d2e]" aria-hidden="true" />
            {session?.user.name ?? 'Ward Engineer'}{session?.user.ward_assigned && ' · ' + session.user.ward_assigned}
          </span>
          <SystemStatus health={health} transport={transport} refresh={refresh} />
        </div>
      </div>
      {health?.demo_mode && <section className="hardware-tile p-4" aria-label="Demo Time-Warp">
        <h2 className="mb-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">Demo Time-Warp</h2>
        <div className="flex flex-wrap gap-2">
          <GlowButton variant="secondary" disabled={!session || !overdueCandidate || !!busy} loading={busy === 'breach_sla'} onClick={() => warp('breach_sla', overdueCandidate)}>Fast-Forward +49h (SLA Escalation)</GlowButton>
          <GlowButton variant="secondary" disabled={!session || !warrantyCandidate || !!busy} loading={busy === 'jump_day_50'} onClick={() => warp('jump_day_50', warrantyCandidate)}>Jump to Day 50 (Warranty Audit)</GlowButton>
        </div>
        {health.demo_reset_available && <GlowButton variant="ghost" className="mt-1.5 font-mono text-[11px] uppercase tracking-wider" disabled={!session || !!busy} loading={busy === 'reset'} onClick={resetDemo}>Reset Demo Data</GlowButton>}
        {notice && <p role="status" className="mt-2 font-mono text-xs text-zinc-200">{notice}</p>}
        {ready.length > 0 && <p className="mt-2 font-mono text-xs font-semibold text-emerald-300">Day-50 check-in open · {ready.map(clusterName).join(', ')}</p>}
      </section>}
    </header>
    {(error || authError) && <div role="alert" className="hardware-tile flex flex-wrap items-center gap-3 border-amber-400/35 p-3 font-mono text-xs text-amber-200">
      {authError ? 'Government sign-in · ' + authError : error}<GlowButton variant="secondary" onClick={authError ? authenticate : refresh}>Retry</GlowButton>
    </div>}
    <IntakeDedupImpact metrics={metrics} ward={wardFilter} onWardChange={setWardFilter} />
    {metricsError && <p role="alert" className="hardware-tile p-3 font-mono text-xs text-amber-200">{metricsError}</p>}
    <OperationsMetrics stats={stats} />
    <div className="grid items-start gap-4">
      <GlassCard className="space-y-3 overflow-hidden p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-dot text-lg font-bold uppercase tracking-[0.03em] text-white">Ward activity map</h2>
          <GlowButton variant="secondary" disabled={!session} onClick={() => setEditing(true)}><Plus size={15} aria-hidden="true" /> Add Dig-Once Utility Zone</GlowButton>
        </div>
        {wardError && <div role="alert" className="flex items-center gap-2 font-mono text-xs text-rose-300">{wardError}<GlowButton variant="secondary" onClick={() => loadBoundary(layers.ward)}>Retry</GlowButton></div>}
        {wards[layers.ward] && <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400" aria-live="polite">{wards[layers.ward].features.length} ward boundaries loaded</p>}
        <BengaluruMap {...{ layers, setLayers, zones, clusters, focus }} wards={wards[layers.ward]} onSelect={selectFromMap} />
        <h3 className="pt-1 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">Active clusters</h3>
        <ul className="max-h-64 space-y-1.5 overflow-auto">
          {queue.map((item) => <li key={item.id}><button type="button" aria-pressed={item.id === cluster?.id} onClick={() => select(item, true)} className={'flex min-h-10 w-full flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left font-mono text-xs font-semibold transition-colors ' + (item.id === cluster?.id ? 'border-[#ff4d2e]/60 bg-[#ff4d2e]/15 text-white' : 'border-white/[0.06] bg-white/[0.03] text-zinc-300 hover:border-white/20')}>
            <span>{clusterName(item)}</span><span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{item.sla_escalated ? 'SLA escalated' : item.priority} · {item.upvote_count} upvotes</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/40 px-2 py-0.5 font-mono text-[10px] tabular-nums text-zinc-200"><Camera size={11} aria-hidden="true" />{item.photo_count ?? 0} {(item.photo_count ?? 0) === 1 ? 'photo' : 'photos'}</span>
            </span>
          </button></li>)}
        </ul>
      </GlassCard>
      <div ref={inspector} className="min-w-0 scroll-mt-36">
        <CopilotInspector key={cluster?.id + ':' + inspectorVersion} cluster={cluster} photoCount={listedCluster?.photo_count ?? 0} photoRevision={clusters} refresh={refresh} enabled={!!session} paymentMode={health?.provider_status?.payments} />
      </div>
    </div>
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
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-2">{data.map(([name, value]) => <div key={name} className="contents"><dt>{name}</dt><dd className="w-fit rounded-full bg-slate-100 px-2 font-semibold">{value ?? 'Unavailable'}</dd></div>)}</dl>
  </details>;
}
