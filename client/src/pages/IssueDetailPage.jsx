import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Camera, Check, CircleAlert, ExternalLink, FileText, MapPin, ShieldCheck, Wallet } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { DigitalFolderIcon } from '../components/citizen/DigitalFolderIcon.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { translations } from '../i18n/translations.js';
import { api } from '../lib/citizenApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';
import { cn } from '../lib/cn.js';

const milestoneNames = ['mobilization_30', 'completion_50', 'warranty_20'];
const refreshEvents = new Set(['REPORT_CREATED', 'CLUSTER_UPDATED', 'TENDER_APPROVED', 'BID_PLACED', 'ESCROW_RELEASED', 'ESCROW_ORDER_CREATED', 'DIG_ONCE_UPDATED', 'SLA_ESCALATED', 'WARRANTY_TRIGGERED', 'DEMO_RESET']);
const priorityAccents = {
  high: '#ff4d2e',
  medium: '#f59e0b',
  low: '#10b981',
};

function readLanguage() {
  try { return localStorage.getItem('tarmac.citizen.language') === 'kn' ? 'kn' : 'en'; } catch { return 'en'; }
}

function fileCode(id) {
  const raw = String(id ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return (raw.slice(-4) || '0001').padStart(4, '0');
}

function formatDate(value, locale) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function IssueDetailPage() {
  const { id } = useParams();
  const decodedId = decodeURIComponent(id ?? '');
  const language = readLanguage();
  const t = translations[language];
  const [cluster, setCluster] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const abortRef = useRef(null);

  const load = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    api('/clusters', { signal: controller.signal })
      .then((list) => {
        if (controller.signal.aborted) return;
        const found = Array.isArray(list) ? list.find((item) => String(item.id) === decodedId) : null;
        setCluster(found ?? null);
        setError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
  }, [decodedId]);

  useCivicSocket({
    onConnect: load,
    onEvent: (event) => {
      if (refreshEvents.has(event.type)) load();
    },
  });

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const code = fileCode(decodedId);

  if (loading && !cluster) {
    return (
      <div className="space-y-4">
        <BackBar />
        <div role="status" className="hardware-tile px-5 py-10 text-center font-mono text-xs uppercase tracking-[0.16em] text-zinc-400">
          Loading file F-{code}…
        </div>
      </div>
    );
  }

  if (error && !cluster) {
    return (
      <div className="space-y-4">
        <BackBar />
        <div role="alert" className="hardware-tile space-y-3 p-5 text-center">
          <p className="font-mono text-xs uppercase tracking-wider text-zinc-300">{t.feedError}</p>
          <GlowButton variant="secondary" onClick={load}>{t.retry}</GlowButton>
        </div>
      </div>
    );
  }

  if (!cluster) {
    return (
      <div className="space-y-4">
        <BackBar />
        <div className="hardware-tile space-y-3 p-6 text-center">
          <DigitalFolderIcon size="lg" accent="#ff4d2e" showDot />
          <h1 className="font-dot text-xl font-bold uppercase tracking-wide text-white">File not found</h1>
          <p className="font-mono text-xs text-zinc-400">Record F-{code} does not exist or has been archived.</p>
          <GlowButton to="/citizen#citizen-repairs" variant="secondary">Return to Archive</GlowButton>
        </div>
      </div>
    );
  }

  const { reports = [], tender, milestones = [] } = cluster;
  const ward = t.wards[cluster.ward_name] ?? cluster.ward_name ?? t.unknownWard;
  const accent = cluster.corridor_escalated || cluster.report_count >= 5 ? priorityAccents.high : (priorityAccents[cluster.priority] ?? priorityAccents.medium);
  const photo = cluster.thumbnail_url ?? reports.slice().reverse().find(({ image_data_url }) => image_data_url)?.image_data_url;
  const phase = milestones.some(({ stage, status }) => stage === 'warranty_20' && status === 'released') ? 4
    : ['in_progress', 'warranty_hold', 'closed'].includes(cluster.status) ? 3
      : tender ? 2 : cluster.ai_brief?.summary ? 1 : 0;
  const currency = new Intl.NumberFormat(t.locale, { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  const escalated = cluster.corridor_escalated || cluster.report_count >= 5;
  const rawLat = cluster.lat ?? cluster.latitude ?? cluster.center_lat ?? reports.find((r) => r.lat != null)?.lat;
  const rawLng = cluster.lng ?? cluster.longitude ?? cluster.lon ?? cluster.center_lng ?? reports.find((r) => r.lng != null)?.lng;
  const hasCoords = rawLat != null && rawLng != null && Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLng));
  const latText = hasCoords ? Number(rawLat).toFixed(6) : '—';
  const lngText = hasCoords ? Number(rawLng).toFixed(6) : '—';

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-4 pb-10"
    >
      <BackBar code={code} />

      {/* Digital Dossier Header */}
      <section className="hardware-tile p-4">
        <div className="flex items-start justify-between gap-3 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ backgroundColor: accent, boxShadow: `0 0 10px ${accent}` }} aria-hidden="true" />
            FILE-{code}.LOG
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[9px] text-zinc-300">
            {t.status[cluster.priority] ?? cluster.priority}
          </span>
        </div>

        <div className="mt-4 flex items-center gap-4">
          <DigitalFolderIcon size="lg" accent={accent} showDot className="shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <h1 className="break-words text-lg font-extrabold leading-tight tracking-tight text-white">
              {cluster.road_name || t.unnamedRoad}
            </h1>
            <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              <MapPin size={12} className="shrink-0 text-[#ff4d2e]" aria-hidden="true" />
              <span className="truncate">{ward}</span>
            </p>
            {escalated && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#ff4d2e]/40 bg-[#ff4d2e]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#ff7b61]">
                <CircleAlert size={11} aria-hidden="true" />
                {t.corridor}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Photo Evidence */}
      <section className="hardware-tile overflow-hidden" aria-label="Evidence photo">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
          <span className="flex items-center gap-1.5"><Camera size={12} aria-hidden="true" /> Evidence Capture</span>
          <span className="text-zinc-500">{photo ? 'VERIFIED' : 'PENDING'}</span>
        </div>
        <div className="relative grid aspect-[16/10] place-items-center bg-[#09090b]">
          {photo ? (
            <img
              src={photo}
              alt={t.roadPhoto}
              className={cn(
                'size-full',
                (photo.startsWith('data:image/svg') || photo === cluster.thumbnail_url) ? 'object-cover object-center' : 'object-contain',
              )}
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-zinc-500">
              <Camera size={28} aria-hidden="true" />
              <span className="font-mono text-[10px] uppercase tracking-widest">No photo attached</span>
            </div>
          )}
        </div>
      </section>

      {/* 2x2 Dot-Matrix Telemetry Grid */}
      <section className="grid grid-cols-2 gap-3" aria-label="Issue telemetry">
        <StatTile label="01 Reports" value={String(cluster.report_count ?? 1).padStart(2, '0')} sub={t.reportCount(cluster.report_count)} accent={accent} />
        <StatTile label="02 Priority" value={(cluster.priority ?? 'med').toUpperCase()} sub={t.status[cluster.priority]} accent={accent} />
        <StatTile label="03 Elevation" value={(cluster.elevation_type ?? 'ground').slice(0, 6).toUpperCase()} sub={t.elevations[cluster.elevation_type] ?? cluster.elevation_type} />
        <StatTile label="04 Status" value={`P${phase + 1}/5`} sub={t.steps[phase]} accent={phase === 4 ? '#10b981' : '#ff4d2e'} />
      </section>

      {/* GPS Latitude & Longitude Coordinates */}
      <section className="hardware-tile space-y-3 p-4" aria-label="GPS coordinates">
        <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
          <span className="flex items-center gap-1.5">
            <MapPin size={12} className="text-[#ff4d2e]" aria-hidden="true" />
            GPS Coordinates
          </span>
          {hasCoords && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${latText}&mlon=${lngText}#map=18/${latText}/${lngText}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#ff7b61] hover:text-white"
            >
              Open Map <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2.5">
            <span className="block font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">Latitude</span>
            <span className="font-dot mt-1 block text-base font-bold tracking-tight text-white">{latText}</span>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2.5">
            <span className="block font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">Longitude</span>
            <span className="font-dot mt-1 block text-base font-bold tracking-tight text-white">{lngText}</span>
          </div>
        </div>
      </section>

      {/* 5-Step Lifecycle Progress */}
      <section className="hardware-tile p-4" aria-label={t.progress}>
        <div className="mb-3 flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
          <span>05 Repair Lifecycle</span>
          <span className="font-dot text-xs text-white">{Math.round(((phase + 1) / 5) * 100)}%</span>
        </div>
        <ol className="grid grid-cols-5 gap-1 text-center">
          {t.steps.map((step, i) => (
            <li key={step} aria-current={i === phase ? 'step' : undefined} className="relative min-w-0">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute -left-1/2 right-1/2 top-3 h-[2px]',
                    i <= phase ? 'bg-[#ff4d2e]' : 'bg-white/10',
                  )}
                />
              )}
              <span
                className={cn(
                  'relative mx-auto grid size-6 place-items-center rounded-full border font-mono text-[10px] font-bold',
                  i < phase
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                    : i === phase
                      ? 'border-[#ff4d2e] bg-[#ff4d2e] text-white shadow-[0_0_12px_rgba(255,77,46,0.7)]'
                      : 'border-white/15 bg-[#111114] text-zinc-500',
                )}
              >
                {i < phase ? <Check size={12} aria-hidden="true" /> : i + 1}
              </span>
              <span className={cn('mt-1.5 block break-words font-mono text-[9px] uppercase leading-tight', i === phase ? 'text-white' : 'text-zinc-500')}>
                {step}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {/* AI Engineering Brief */}
      {cluster.ai_brief?.summary && (
        <section className="hardware-tile space-y-2 p-4">
          <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
            <ShieldCheck size={13} className="text-[#ff4d2e]" aria-hidden="true" />
            06 Engineering Brief
          </p>
          <p className="text-sm leading-6 text-zinc-200">{cluster.ai_brief.summary}</p>
        </section>
      )}

      {/* Ward Ownership & Contacts */}
      {(cluster.mla_name || cluster.ward_engineer || (cluster.neighborhood && cluster.neighborhood !== ward)) && (
        <section className="hardware-tile space-y-2.5 p-4">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">07 Ward Contacts</p>
          <dl className="divide-y divide-white/[0.06] font-mono text-xs">
            {cluster.neighborhood && cluster.neighborhood !== ward && (
              <div className="flex justify-between gap-3 py-2">
                <dt className="uppercase text-zinc-500">Area</dt>
                <dd className="text-right font-semibold text-zinc-100">{cluster.neighborhood}</dd>
              </div>
            )}
            {cluster.mla_name && (
              <div className="flex justify-between gap-3 py-2">
                <dt className="uppercase text-zinc-500">{t.mla}</dt>
                <dd className="text-right font-semibold text-zinc-100">{cluster.mla_name}</dd>
              </div>
            )}
            {cluster.ward_engineer && (
              <div className="flex justify-between gap-3 py-2">
                <dt className="uppercase text-zinc-500">{t.engineer}</dt>
                <dd className="text-right font-semibold text-zinc-100">{cluster.ward_engineer}</dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {/* Escrow & Money Tracker */}
      <section className="hardware-tile space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
            <Wallet size={13} className="text-[#ff4d2e]" aria-hidden="true" />
            08 {t.money}
          </h2>
          {tender && (
            <p className="font-mono text-[11px] font-bold text-white" aria-label={t.budget}>
              {currency.format(tender.budget_min)}{tender.budget_min !== tender.budget_max ? ' – ' + currency.format(tender.budget_max) : ''}
            </p>
          )}
        </div>
        {tender ? (
          <>
            <div aria-hidden="true" className="grid grid-cols-[3fr_5fr_2fr] gap-1.5">
              {milestoneNames.map((stage) => {
                const state = milestones.find((item) => item.stage === stage)?.status;
                return (
                  <span
                    key={stage}
                    className={cn(
                      'h-2 rounded-full transition-colors',
                      state === 'released' ? 'bg-emerald-400' : ['pending_approval', 'order_created'].includes(state) ? 'bg-[#ff4d2e]' : 'bg-white/10',
                    )}
                  />
                );
              })}
            </div>
            <ul className="divide-y divide-white/[0.06] font-mono text-[11px]">
              {milestoneNames.map((stage, index) => {
                const milestone = milestones.find((item) => item.stage === stage);
                return (
                  <li key={stage} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-zinc-300">{t.releases[index]}</span>
                    {milestone?.razorpay_order_id ? (
                      <code className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-zinc-100">{milestone.razorpay_order_id}</code>
                    ) : milestone?.status === 'released' && milestone.razorpay_payout_id ? (
                      <code className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">{milestone.razorpay_payout_id}</code>
                    ) : (
                      <span className="uppercase text-zinc-500">{t.status[milestone?.status ?? 'locked']}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="font-mono text-[11px] leading-5 text-zinc-500">{t.noTender}</p>
        )}
      </section>

      {/* Individual Citizen Reports Log */}
      <section className="hardware-tile space-y-3 p-4">
        <div className="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
          <span className="flex items-center gap-1.5"><FileText size={13} aria-hidden="true" /> 09 Citizen Reports Log</span>
          <span className="font-dot text-xs text-white">{String(reports.length).padStart(2, '0')}</span>
        </div>
        {reports.length > 0 ? (
          <ul className="space-y-2.5">
            {reports.map((report, i) => (
              <li key={report.id ?? i} className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 font-mono text-[11px]">
                <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                  <span className="font-bold text-zinc-200">RPT-{String(i + 1).padStart(2, '0')}</span>
                  <span>{formatDate(report.created_at ?? report.timestamp, t.locale)}</span>
                </div>
                {(report.description || report.note || report.issue_type) && (
                  <p className="mt-1.5 font-sans text-xs leading-5 text-zinc-200">
                    {report.description || report.note || report.issue_type}
                  </p>
                )}
                {(report.lat != null && report.lng != null) && (
                  <p className="mt-1 text-[10px] text-zinc-500">
                    GPS {Number(report.lat).toFixed(5)}, {Number(report.lng).toFixed(5)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="font-mono text-[11px] text-zinc-500">No individual report records attached yet.</p>
        )}
      </section>
    </motion.div>
  );
}

function BackBar({ code }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Link
        to="/citizen#citizen-repairs"
        className="hardware-tile inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-100 hover:border-white/30"
      >
        <ArrowLeft size={14} aria-hidden="true" />
        Back to files
      </Link>
      {code && (
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-600">
          REF #{code}
        </span>
      )}
    </div>
  );
}

function StatTile({ label, value, sub, accent }) {
  return (
    <div className="hardware-tile flex flex-col justify-between gap-2 p-3.5">
      <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-400">{label}</span>
      <span className="font-dot text-2xl font-bold leading-none tracking-tight" style={{ color: accent ?? '#f4f4f5' }}>
        {value}
      </span>
      <span className="truncate font-mono text-[10px] uppercase text-zinc-500">{sub}</span>
    </div>
  );
}
