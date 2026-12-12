import { useCallback, useEffect, useRef, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { api } from '../lib/citizenApi.js';
import { contractorProfiles, contractorRequest, ensureContractor } from '../lib/contractorApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';
import { BidLeaderboard, BidModal } from '../components/contractor/BidModal.jsx';
import { ContractorJobs } from '../components/contractor/ContractorJobs.jsx';
import { ContractorProfile } from '../components/contractor/ContractorProfile.jsx';
import { ProofStudio } from '../components/contractor/ProofStudio.jsx';
import { clusterName, rupees } from '../components/govt/govtApi.js';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';

const filters = [
  ['all', 'All Open Tenders'],
  ['starter', 'Tier-1 Starter (≤ ₹50k)'],
  ['corridor', 'Corridor Resurfacing (Tier 2+)'],
];
const events = new Set(['TENDER_APPROVED', 'BID_PLACED', 'ESCROW_RELEASED', 'ESCROW_ORDER_CREATED', 'CLUSTER_UPDATED', 'DIG_ONCE_UPDATED', 'WARRANTY_TRIGGERED', 'DEMO_RESET']);
const noBids = [];
const elevation = { ground: 'Ground', flyover: 'Flyover', underpass: 'Underpass' };

export function ContractorPortal() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [market, setMarket] = useState(null);
  const [filter, setFilter] = useState('all');
  const [switching, setSwitching] = useState('');
  const [authError, setAuthError] = useState('');
  const [marketError, setMarketError] = useState('');
  const [jobsError, setJobsError] = useState('');
  const [bidId, setBidId] = useState(null);
  const [proofJob, setProofJob] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const requests = useRef({});
  const notify = useToast();

  const signIn = useCallback(async (email) => {
    const generation = Symbol();
    requests.current.login = generation;
    setSwitching(email ?? 'initial');
    setAuthError('');
    try {
      const next = await ensureContractor(email, { force: Boolean(email) });
      if (requests.current.login === generation) {
        setSession(next);
        setBidId(null);
        setProofJob(null);
      }
    } catch (error) {
      if (requests.current.login === generation) setAuthError(error.message);
    } finally {
      if (requests.current.login === generation) setSwitching('');
    }
  }, []);

  useEffect(() => {
    const active = requests.current;
    signIn();
    return () => { active.login = null; clearTimeout(active.refresh); };
  }, [signIn]);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);
  const transport = useCivicSocket({ onConnect: refresh, onEvent: ({ type }) => {
    if (!events.has(type)) return;
    if (type === 'DEMO_RESET') {
      setBidId(null);
      setProofJob(null);
    }
    clearTimeout(requests.current.refresh);
    requests.current.refresh = setTimeout(refresh, 140);
  } });

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api('/tenders?status=open', { signal: controller.signal }),
      api('/clusters?view=summary&status=tender_open', { signal: controller.signal }),
    ]).then(([tenders, clusters]) => {
      if (controller.signal.aborted) return;
      setMarket({ tenders, clusters: Object.fromEntries(clusters.map((cluster) => [cluster.id, cluster])) });
      setMarketError('');
    }).catch((error) => { if (!controller.signal.aborted) setMarketError(error.message); });
    return () => controller.abort();
  }, [refreshKey]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    contractorRequest(session, '/contractor/jobs', { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setProfile(data);
      setJobsError('');
    }).catch((error) => { if (!controller.signal.aborted) setJobsError(error.message); });
    return () => controller.abort();
  }, [session, refreshKey]);

  const currentProfile = profile?.user.id === session?.user.id ? profile : null;
  const user = currentProfile?.user ?? session?.user;
  const visible = market?.tenders.filter((item) => filter === 'all' || (filter === 'starter' ? item.is_starter_tier && !item.is_corridor_resurfacing : item.is_corridor_resurfacing));
  const bidTender = market?.tenders.find(({ id }) => id === bidId);
  const bidding = bidTender ? market.clusters[bidTender.cluster_id]?.ranked_bids ?? noBids : noBids;

  async function submitBid(body) {
    const result = await contractorRequest(session, '/tenders/' + bidTender.id + '/bid', { body });
    const ranked = [...result.bids].sort((a, b) => b.composite_score - a.composite_score || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const rank = ranked.findIndex(({ id }) => id === result.bid.id) + 1;
    notify({ title: 'Bid recorded · Rank #' + rank, message: result.bid.composite_score + ' / 100 across ' + ranked.length + (ranked.length === 1 ? ' bid' : ' bids'), tone: 'success' });
    setMarket((data) => {
      const cluster = data.clusters[bidTender.cluster_id] ?? {};
      return { ...data, clusters: { ...data.clusters, [bidTender.cluster_id]: { ...cluster, ranked_bids: ranked } } };
    });
    refresh();
  }

  return <div className="space-y-6 sm:space-y-8">
    <header className="grid items-end gap-4 lg:grid-cols-[1fr_auto]">
      <div>
        <p className="eyebrow mb-2">Contractor workspace</p>
        <h1 className="page-title">Tenders and delivery</h1>
        <p className="mt-3 text-sm text-slate-600">Bid on Bengaluru roadworks and track your verification, escrow, and warranty milestones.</p>
      </div>
      <div className="frosted-chrome flex flex-wrap gap-1 rounded-3xl p-1.5" role="group" aria-label="Demo contractor">
        {contractorProfiles.map(({ email, name }) => <GlowButton key={email} variant={session?.user.email === email ? 'primary' : 'secondary'} disabled={!!switching}
          aria-pressed={session?.user.email === email} loading={switching === email} onClick={() => { if (session?.user.email !== email) signIn(email); }}>{name}</GlowButton>)}
      </div>
    </header>
    {authError && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-900" role="alert">{authError}</p>}
    {user && currentProfile && <ContractorProfile user={user} jobs={currentProfile.jobs} />}
    {user && !currentProfile && !jobsError && <p role="status" className="text-sm text-slate-600">Loading {user.name}’s escrow and profile…</p>}
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <section aria-labelledby="marketplace">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="marketplace" className="text-2xl font-bold tracking-tight">Open micro-tenders</h2>
          <span className={'rounded-full px-3 py-1 text-xs font-bold ' + (transport !== 'offline' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900')}>{transport === 'polling' ? 'Live sync' : transport === 'websocket' ? 'Live marketplace' : 'Reconnecting'}</span>
        </div>
        <div role="group" aria-label="Tender filter" className="mb-4 flex flex-wrap gap-2">
          {filters.map(([key, label]) => <GlowButton key={key} variant={filter === key ? 'primary' : 'secondary'} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</GlowButton>)}
        </div>
        {marketError && <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{marketError}<GlowButton variant="secondary" onClick={refresh}>Retry</GlowButton></div>}
        {!market && !marketError && <p role="status" className="text-sm text-slate-600">Loading tenders…</p>}
        {visible?.length === 0 && <GlassCard className="p-5 text-sm text-slate-600">No open tenders match this filter.</GlassCard>}
        <div className="space-y-4">
          {visible?.map((tender) => <TenderCard key={tender.id} tender={tender} cluster={market.clusters[tender.cluster_id]} user={user} enabled={!!session && !switching} onBid={setBidId} />)}
        </div>
      </section>
      {jobsError && !currentProfile ? <div role="alert" className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-900">{jobsError} <GlowButton variant="secondary" onClick={refresh}>Retry</GlowButton></div>
        : currentProfile && <ContractorJobs jobs={currentProfile.jobs.filter(({ tender }) => tender.status !== 'completed')} openProof={setProofJob} />}
    </div>
    {bidTender && user && <BidModal key={bidTender.id + user.id} tender={bidTender} user={user} bids={bidding} submit={submitBid} close={() => setBidId(null)} />}
    {proofJob && session && <ProofStudio key={proofJob.tender.id + session.user.id} job={proofJob} session={session} demoMode={currentProfile?.demo_mode} close={() => setProofJob(null)} onSaved={refresh} />}
  </div>;
}

function TenderCard({ tender, cluster, user, enabled, onBid }) {
  const bids = cluster?.ranked_bids ?? noBids;
  const existing = bids.some(({ contractor_id }) => contractor_id === user?.id);
  const locked = user && user.kyc_tier < tender.required_kyc_tier;
  const conflict = cluster?.dig_once_conflict;
  return <GlassCard className="space-y-3 p-4 sm:p-5">
    <div className="flex flex-wrap gap-2 text-xs font-semibold">
      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">{cluster?.ward_name ?? 'Ward pending'}</span>
      {cluster?.elevation_type && <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-900">{elevation[cluster.elevation_type]}</span>}
      {tender.is_corridor_resurfacing ? <span className="rounded-full bg-indigo-50 px-3 py-1 text-indigo-900">Tier 2+ corridor</span>
        : tender.is_starter_tier && <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-900">Tier-1 Starter</span>}
    </div>
    <div>
      <h3 className="text-xl font-bold leading-tight tracking-tight">{cluster ? clusterName(cluster) : tender.title}</h3>
      {cluster && <p className="mt-1 text-xs text-slate-600">{tender.title}</p>}
    </div>
    <p className="text-sm leading-6 text-slate-700">{tender.repair_scope}</p>
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs font-semibold text-slate-600">BBMP rate-card budget</dt><dd className="mt-1 font-mono font-semibold">{rupees.format(tender.budget_min)}{tender.budget_min !== tender.budget_max && ' – ' + rupees.format(tender.budget_max)}</dd></div>
      <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs font-semibold text-slate-600">Monsoon-adjusted timeline</dt><dd className="mt-1 font-semibold">{tender.base_timeline_days + tender.monsoon_delay_days} days <span className="text-xs text-slate-600">({tender.monsoon_delay_days} buffer)</span></dd></div>
    </dl>
    {conflict && <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900"><strong>Dig-Once · {conflict.agency} · {conflict.scheduled_date}</strong><br />{cluster.ai_brief?.dig_once_advisory || conflict.advice}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-900">{bids.length} {bids.length === 1 ? 'bid' : 'bids'}</span>
      {!locked && !existing && <GlowButton disabled={!enabled} onClick={() => onBid(tender.id)}>Prepare bid</GlowButton>}
      {existing && <span className="text-xs font-bold text-emerald-800">Bid submitted</span>}
    </div>
    {locked && <div className="frosted-chrome flex items-start gap-2 rounded-2xl p-3 text-xs font-semibold text-indigo-900"><LockKeyhole size={16} className="shrink-0" aria-hidden="true" /><p>Tier-2 access required. Complete 2 verified starter jobs to unlock corridor and specialist tenders.</p></div>}
    {bids.length > 0 && <details open className="rounded-xl border border-slate-100 p-2.5"><summary className="mb-2 cursor-pointer text-xs font-bold">60/25/15 leaderboard</summary><BidLeaderboard bids={bids} /></details>}
  </GlassCard>;
}
