import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, Check, ChevronRight, FileText, MapPin, ShieldCheck, Trash2, Users, Wallet } from 'lucide-react';
import { Circle, MapContainer, Marker, TileLayer } from 'react-leaflet';
import { divIcon } from 'leaflet';
import { api } from '../lib/citizenApi.js';
import { requestAccount, useAccount, validAccount } from '../lib/accountApi.js';
import { cn } from '../lib/cn.js';
import { useTheme } from '../context/ThemeContext.jsx';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';
import { ISSUE_STEPS, getIssuePhase } from '../components/ui/IssueFolder.jsx';

const milestoneMeta = [
  ['mobilization_30', '30% Mobilization'],
  ['completion_50', '50% Completion'],
  ['warranty_20', '20% 60-Day Hold'],
];

const priorityTones = {
  high: 'border-[#ff4a1c]/40 bg-[#ff4a1c]/12 text-[#ff734d]',
  medium: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  low: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
};

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const osmTiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const osmAttrib = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function makePinIcon() {
  return divIcon({
    className: 'govt-cluster-pin',
    html: '<span class="govt-pin-dot govt-pin-pulse" style="--pin:#ff4a1c"></span>',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export function IssueDetail() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const notify = useToast();
  const account = useAccount();
  const citizenSession = validAccount(account, 'citizen') ? account : null;
  const { theme } = useTheme();
  const dark = theme === 'dark';

  const backTo = location.state?.from || '/citizen';
  const backLabel = location.state?.fromLabel || (backTo === '/govt' ? 'BBMP Govt' : 'Citizen');

  const [cluster, setCluster] = useState(location.state?.cluster ?? null);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(!location.state?.cluster);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState('');

  useEffect(() => {
    if (!id) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setNotFound(false);
    setError('');

    Promise.all([
      api('/clusters/' + encodeURIComponent(id), { signal: controller.signal }),
      api('/clusters/' + encodeURIComponent(id) + '/reports', { signal: controller.signal }).catch(() => []),
    ])
      .then(([clusterData, reportData]) => {
        if (controller.signal.aborted) return;
        setCluster(clusterData);
        setReports(Array.isArray(reportData) ? reportData : []);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err.status === 404) {
          setNotFound(true);
          setCluster(null);
        } else {
          setError(err.message || 'Could not load issue details.');
        }
        setLoading(false);
      });

    return () => controller.abort();
  }, [id]);

  const pinIcon = useMemo(() => makePinIcon(), []);

  async function handleDeleteReport(report) {
    const targetId = report.report_id ?? report.id;
    if (!citizenSession || deletingId) return;
    if (!window.confirm('Delete this complaint? This cannot be undone.')) return;
    setDeletingId(targetId);
    try {
      const result = await requestAccount(citizenSession, '/reports/' + encodeURIComponent(targetId), { method: 'DELETE' });
      notify({ title: 'Complaint deleted', message: result.deleted_cluster ? 'The empty issue folder was removed.' : 'Your report was removed from this issue.', tone: 'success' });
      if (result.deleted_cluster) {
        navigate(backTo, { replace: true });
        return;
      }
      setReports((prev) => prev.filter((item) => (item.report_id ?? item.id) !== targetId));
      if (result.cluster) {
        setCluster((prev) => ({ ...prev, ...result.cluster }));
      } else {
        setCluster((prev) => prev ? { ...prev, report_count: Math.max(0, (prev.report_count ?? 1) - 1) } : prev);
      }
    } catch (err) {
      notify({ title: 'Could not delete complaint', message: err.message, tone: 'error' });
    } finally {
      setDeletingId('');
    }
  }

  if (loading && !cluster) {
    return (
      <div className="space-y-6">
        <div className="h-6 w-48 rounded-full bg-slate-200 motion-safe:animate-pulse dark:bg-[#1c1c21]" />
        <GlassCard className="p-8">
          <p role="status" className="font-mono text-sm text-slate-600 dark:text-[#8a8a93]">
            Loading issue dossier…
          </p>
        </GlassCard>
      </div>
    );
  }

  if (notFound || (!loading && !cluster)) {
    return (
      <div className="space-y-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-slate-600 dark:text-[#8a8a93]">
          <Link to={backTo} className="hover:text-[#ff4a1c] transition-colors">{backLabel}</Link>
          <ChevronRight size={14} aria-hidden="true" />
          <span className="text-ink dark:text-[#f2f2f2]">Issue not found</span>
        </nav>
        <GlassCard className="space-y-4 p-8 text-center">
          <p className="eyebrow text-[#ff4a1c]">404 · Dossier Missing</p>
          <h1 className="page-title">Issue not found</h1>
          <p className="mx-auto max-w-md font-mono text-sm text-slate-600 dark:text-[#8a8a93]">
            {error || `No road complaint cluster matches ID "${id}". It may have been reset or removed.`}
          </p>
          <div className="pt-2">
            <GlowButton to={backTo}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back to all issues
            </GlowButton>
          </div>
        </GlassCard>
      </div>
    );
  }

  const phase = getIssuePhase(cluster);
  const roadName = cluster.road_name || 'Reported road segment';
  const ward = cluster.ward_name || cluster.region_name || 'Ward unassigned';
  const priority = cluster.priority || 'medium';
  const milestones = cluster.milestones ?? [];
  const tender = cluster.tender;
  const brief = cluster.ai_brief;
  const bids = cluster.ranked_bids ?? [];
  const winningBid = bids.find((b) => b.id === tender?.winning_bid_id) ?? bids[0];
  const photo =
    cluster.thumbnail_url ??
    reports.slice().reverse().find((r) => r.photo_url || r.image_data_url)?.photo_url ??
    reports.slice().reverse().find((r) => r.image_data_url)?.image_data_url ??
    '/images/bengaluru-aerial.jpg';

  const hasCoords = Number.isFinite(Number(cluster.center_lat)) && Number.isFinite(Number(cluster.center_lng));
  const coords = hasCoords ? [Number(cluster.center_lat), Number(cluster.center_lng)] : [12.97, 77.60];

  const escrowReleasedCount = milestones.filter((m) => m.status === 'released').length;
  const escrowLabel =
    escrowReleasedCount === 3 ? '100% Released · Closed'
      : escrowReleasedCount > 0 ? `${escrowReleasedCount} of 3 tranches released`
        : tender ? 'Escrow active · Awaiting milestone'
          : 'Awaiting tender publication';

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-slate-600 dark:text-[#8a8a93]">
        <Link to={backTo} className="inline-flex items-center gap-1.5 hover:text-[#ff4a1c] transition-colors">
          <ArrowLeft size={14} aria-hidden="true" />
          {backLabel}
        </Link>
        <ChevronRight size={14} aria-hidden="true" />
        <span>Issues</span>
        <ChevronRight size={14} aria-hidden="true" />
        <span className="text-ink dark:text-[#f2f2f2]">#{String(cluster.id).slice(0, 8)}</span>
      </nav>

      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-700 dark:border-[#26262b] dark:bg-[#141417] dark:text-[#8a8a93]">
              ID #{String(cluster.id).slice(0, 8)}
            </span>
            <span className={cn('rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.14em]', priorityTones[priority] ?? priorityTones.medium)}>
              {priority} Priority
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-800 dark:border-[#26262b] dark:bg-[#141417] dark:text-[#f2f2f2]">
              <Users size={12} className="text-[#ff4a1c]" aria-hidden="true" />
              {cluster.report_count ?? cluster.upvote_count ?? 1} reported
            </span>
          </div>
          <h1 className="page-title">{roadName}</h1>
          <p className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-[0.14em] text-slate-600 dark:text-[#8a8a93]">
            <MapPin size={14} className="text-[#ff4a1c]" aria-hidden="true" />
            {ward}{cluster.neighborhood && cluster.neighborhood !== ward ? ` · ${cluster.neighborhood}` : ''}
          </p>
        </div>
      </header>

      {/* Status Stepper */}
      <GlassCard className="p-4 sm:p-5">
        <p className="eyebrow mb-3">01 · Lifecycle Status</p>
        <ol aria-label="Issue repair progress" className="grid grid-cols-5 gap-1.5 text-center">
          {ISSUE_STEPS.map((step, i) => {
            const done = i < phase;
            const current = i === phase;
            return (
              <li key={step} aria-current={current ? 'step' : undefined} className="relative min-w-0">
                {i > 0 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute -left-1/2 right-1/2 top-3.5 h-0.5',
                      i <= phase ? 'bg-[#ff4a1c]' : 'bg-slate-200 dark:bg-[#26262b]'
                    )}
                  />
                )}
                <span
                  className={cn(
                    'relative mx-auto grid size-7 place-items-center rounded-full border font-mono text-xs font-bold transition-colors',
                    done
                      ? 'border-[#ff4a1c] bg-[#ff4a1c]/20 text-[#ff4a1c]'
                      : current
                        ? 'border-[#ff4a1c] bg-[#ff4a1c] text-[#0b0b0d] shadow-[0_0_14px_rgba(255,74,28,0.45)]'
                        : 'border-slate-200 bg-white text-slate-500 dark:border-[#26262b] dark:bg-[#0b0b0d] dark:text-[#8a8a93]'
                  )}
                >
                  {done ? <Check size={13} aria-hidden="true" /> : i + 1}
                </span>
                <span
                  className={cn(
                    'mt-2 block break-words font-mono text-[10px] font-semibold uppercase tracking-[0.08em] sm:text-[11px]',
                    current ? 'text-[#ff4a1c]' : done ? 'text-ink dark:text-[#f2f2f2]' : 'text-slate-500 dark:text-[#8a8a93]'
                  )}
                >
                  {step}
                </span>
              </li>
            );
          })}
        </ol>
      </GlassCard>

      {/* Main 2-Column Detail Grid */}
      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Left Column: Photo, Map Pin, AI Brief */}
        <div className="space-y-5">
          <GlassCard className="overflow-hidden">
            <div className="relative aspect-[16/9] bg-slate-900">
              <img
                src={photo}
                alt={`Location view for ${roadName}`}
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
              <span className="frosted-chrome absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-ink dark:text-[#f2f2f2]">
                <Camera size={13} className="text-[#ff4a1c]" aria-hidden="true" />
                Site Evidence
              </span>
            </div>
          </GlassCard>

          <GlassCard className="overflow-hidden p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="eyebrow">02 · Ward Map Pin</p>
              <span className="font-mono text-[11px] text-slate-600 dark:text-[#8a8a93]">
                {coords[0].toFixed(4)}, {coords[1].toFixed(4)}
              </span>
            </div>
            <div className="h-56 overflow-hidden rounded-[14px] border border-slate-200 dark:border-[#26262b]">
              <MapContainer
                center={coords}
                zoom={15}
                scrollWheelZoom={false}
                className={cn('civic-map civic-map--osm h-full w-full', dark && 'dark')}
              >
                <TileLayer url={osmTiles} attribution={osmAttrib} />
                <Circle center={coords} radius={40} pathOptions={{ color: '#ff4a1c', fillColor: '#ff4a1c', fillOpacity: 0.16, weight: 1.5 }} />
                <Marker position={coords} icon={pinIcon} />
              </MapContainer>
            </div>
          </GlassCard>

          <GlassCard className="space-y-3 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow flex items-center gap-1.5">
                <FileText size={14} className="text-[#ff4a1c]" aria-hidden="true" />
                03 · Agnes AI Engineering Brief
              </p>
              {brief?.ai_source && (
                <span className="rounded-full border border-[#26262b] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-600 dark:text-[#8a8a93]">
                  {brief.ai_source}
                </span>
              )}
            </div>
            {brief?.summary ? (
              <div className="space-y-3">
                <p className="font-mono text-xs leading-6 text-slate-700 dark:text-[#d4d4dc] sm:text-sm">
                  {brief.summary}
                </p>
                {brief.estimated_area_m2 != null && (
                  <div className="grid grid-cols-2 gap-2 rounded-[14px] border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-[#26262b] dark:bg-[#0b0b0d]">
                    <div>
                      <span className="block text-[10px] uppercase tracking-[0.12em] text-[#8a8a93]">Est. Area</span>
                      <span className="font-bold text-ink dark:text-[#f2f2f2]">{brief.estimated_area_m2} m²</span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase tracking-[0.12em] text-[#8a8a93]">Rate Card</span>
                      <span className="font-bold text-ink dark:text-[#f2f2f2]">{rupees.format(brief.unit_rate_inr ?? 0)}/m²</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="font-mono text-xs leading-6 text-slate-600 dark:text-[#8a8a93]">
                AI engineering brief has not been generated for this cluster yet. Ward officers can trigger analysis from the BBMP Govt workspace.
              </p>
            )}
          </GlassCard>
        </div>

        {/* Right Column: Public Money Tracker, Bid Split (60/25/15), Escrow Status */}
        <div className="space-y-5">
          <GlassCard className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="eyebrow flex items-center gap-1.5">
                <Wallet size={14} className="text-[#ff4a1c]" aria-hidden="true" />
                04 · Public Money Tracker
              </p>
              {tender && (
                <span className="font-mono text-xs font-bold text-ink dark:text-[#f2f2f2]">
                  {rupees.format(tender.budget_min)}
                  {tender.budget_min !== tender.budget_max ? ` – ${rupees.format(tender.budget_max)}` : ''}
                </span>
              )}
            </div>

            {tender ? (
              <>
                <div aria-hidden="true" className="grid grid-cols-[3fr_5fr_2fr] gap-1.5">
                  {milestoneMeta.map(([stage]) => {
                    const m = milestones.find((item) => item.stage === stage);
                    return (
                      <span
                        key={stage}
                        className={cn(
                          'h-2 rounded-full transition-colors',
                          m?.status === 'released'
                            ? 'bg-emerald-500'
                            : ['pending_approval', 'order_created'].includes(m?.status)
                              ? 'bg-[#ff4a1c]'
                              : 'bg-slate-200 dark:bg-[#26262b]'
                        )}
                      />
                    );
                  })}
                </div>
                <ul className="divide-y divide-slate-200 dark:divide-[#26262b]">
                  {milestoneMeta.map(([stage, label]) => {
                    const m = milestones.find((item) => item.stage === stage);
                    return (
                      <li key={stage} className="flex flex-wrap items-center justify-between gap-2 py-2.5 font-mono text-xs">
                        <div>
                          <span className="font-semibold text-ink dark:text-[#f2f2f2]">{label}</span>
                          <span className="block text-[11px] uppercase tracking-[0.1em] text-slate-600 dark:text-[#8a8a93]">
                            {m?.status === 'released' ? 'Released'
                              : m?.status === 'order_created' ? 'Test Order Created'
                                : m?.status === 'pending_approval' ? 'Pending Approval'
                                  : 'Held'}
                          </span>
                        </div>
                        <span className="font-bold text-ink dark:text-[#f2f2f2]">
                          {m?.amount_inr != null ? rupees.format(m.amount_inr) : '—'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="font-mono text-xs leading-6 text-slate-600 dark:text-[#8a8a93]">
                Public budget and escrow tranches will appear once a micro-tender is published.
              </p>
            )}
          </GlassCard>

          <GlassCard className="space-y-4 p-4 sm:p-5">
            <p className="eyebrow">05 · Anti-Collusion Bid Split (60 / 25 / 15)</p>
            <div className="space-y-2">
              <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-[#26262b]">
                <span className="bg-[#ff4a1c]" style={{ width: '60%' }} title="Price 60%" />
                <span className="bg-emerald-500" style={{ width: '25%' }} title="Trust 25%" />
                <span className="bg-slate-400 dark:bg-[#8a8a93]" style={{ width: '15%' }} title="Timeline 15%" />
              </div>
              <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-slate-600 dark:text-[#8a8a93]">
                <span>Price · 60%</span>
                <span>Trust · 25%</span>
                <span>Timeline · 15%</span>
              </div>
            </div>

            {winningBid ? (
              <div className="rounded-[14px] border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-[#26262b] dark:bg-[#0b0b0d]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-ink dark:text-[#f2f2f2]">{winningBid.contractor_name}</span>
                  <span className="text-[#ff4a1c] font-bold">{winningBid.composite_score} / 100</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-[#8a8a93]">
                  Bid {rupees.format(winningBid.price_inr)} · Price {winningBid.price_score}/60 · Trust {winningBid.trust_component}/25 · Time {winningBid.time_score}/15
                </p>
              </div>
            ) : (
              <p className="font-mono text-xs text-slate-600 dark:text-[#8a8a93]">
                {bids.length ? `${bids.length} bids recorded.` : 'No contractor bids submitted yet.'}
              </p>
            )}
          </GlassCard>

          <GlassCard className="space-y-2 p-4 sm:p-5">
            <p className="eyebrow flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[#ff4a1c]" aria-hidden="true" />
              06 · Escrow Status
            </p>
            <p className="font-mono text-sm font-bold text-ink dark:text-[#f2f2f2]">{escrowLabel}</p>
            {tender?.repair_scope && (
              <p className="font-mono text-xs leading-5 text-slate-600 dark:text-[#8a8a93]">{tender.repair_scope}</p>
            )}
          </GlassCard>
        </div>
      </div>

      {/* Bottom: Timeline of citizen reports & verified repairs */}
      <GlassCard className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="eyebrow">07 · Citizen Reports &amp; Verified Repairs Timeline</p>
          <span className="font-mono text-[11px] text-slate-600 dark:text-[#8a8a93]">
            {reports.length} {reports.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {reports.length > 0 ? (
          <ol className="space-y-3 border-l border-slate-200 pl-4 dark:border-[#26262b]">
            {reports.map((report) => {
              const targetId = report.report_id ?? report.id;
              const canDelete = citizenSession && report.user_id === citizenSession.user.id && cluster.status === 'pending_review';
              return (
                <li key={report.id} className="relative space-y-1 font-mono text-xs">
                  <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border border-[#0b0b0d] bg-[#ff4a1c]" aria-hidden="true" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-ink dark:text-[#f2f2f2]">
                      {report.reporter_name || 'Citizen Report'} · {report.defect_type || 'Road damage'}
                    </span>
                    <div className="flex items-center gap-2">
                      <time className="text-[11px] text-slate-600 dark:text-[#8a8a93]" dateTime={report.created_at}>
                        {report.created_at ? new Date(report.created_at).toLocaleString('en-IN') : 'Recorded'}
                      </time>
                      {canDelete && (
                        <GlowButton
                          variant="danger"
                          className="min-h-8 px-2.5 py-1 text-[11px]"
                          loading={deletingId === targetId}
                          disabled={!!deletingId}
                          onClick={() => handleDeleteReport(report)}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                          Delete
                        </GlowButton>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-[#8a8a93]">
                    Severity: {report.severity || cluster.priority} · Elevation: {report.elevation_type || cluster.elevation_type || 'ground'}
                    {report.watermark_hash ? ' · Watermark verified' : ''}
                  </p>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="font-mono text-xs text-slate-600 dark:text-[#8a8a93]">
            Cluster logged with {cluster.report_count ?? 1} citizen report(s). Detailed report entries will appear as they sync.
          </p>
        )}

        <div className="pt-2">
          <GlowButton to={backTo} variant="secondary">
            <ArrowLeft size={16} aria-hidden="true" />
            Back to all issues
          </GlowButton>
        </div>
      </GlassCard>
    </div>
  );
}
