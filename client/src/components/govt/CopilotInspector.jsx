import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { GlassCard } from '../ui/GlassCard.jsx';
import { GlowButton } from '../ui/GlowButton.jsx';
import { StatusBadge } from '../ui/StatusBadge.jsx';
import { clusterName, govtRequest, rupees } from './govtApi.js';
import { CitizenPhotoGallery, CitizenPhotoStrip, useClusterPhotos } from './CitizenPhotoGallery.jsx';
import { PhotoLightbox } from './PhotoLightbox.jsx';
import { QuotationAnalysisPanel, QuotationPreview } from './QuotationAnalysisPanel.jsx';

const tabs = ['Agnes AI Brief', 'Bids (60/25/15)', 'Escrow & Proof'];
const stages = [['mobilization_30', '30% Mobilization'], ['completion_50', '50% Completion'], ['warranty_20', '20% 60-Day Warranty']];

export function CopilotInspector({ cluster, photoCount, photoRevision, refresh, paymentMode, enabled }) {
  const [tab, setTab] = useState(0);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [photoId, setPhotoId] = useState(null);
  const [quotation, setQuotation] = useState(null);
  const [decision, setDecision] = useState(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const { photos, failed, reload } = useClusterPhotos(cluster?.id, photoRevision);
  const photoIndex = photos?.findIndex((photo) => photo.id === photoId) ?? -1;
  const shownCount = photos?.length ?? photoCount;
  if (!cluster) return <GlassCard className="p-5"><h2 className="text-xl font-bold">Cluster inspector</h2><p className="mt-2 text-sm text-slate-600">Select a cluster on the map or in the review queue.</p></GlassCard>;
  const { id, tender, ai_brief: brief } = cluster;
  const analyze = '/clusters/' + id + '/analyze';
  const payments = paymentMode === 'razorpay_live';
  const scope = tender?.repair_scope ?? draft ?? brief?.tender_draft?.repair_scope ?? '';
  const conflict = cluster.dig_once_conflict;
  const run = async (label, path, body) => {
    setError('');
    setBusy(label);
    try {
      await govtRequest(path, body, 'POST', label === 'analyze' ? { timeout: 38000 } : undefined);
      if (label === 'analyze' || label === 'publish') setDraft(null);
      await refresh();
      return true;
    } catch (failure) { setError(failure.message); }
    finally { setBusy(''); }
    return false;
  };
  const requestDecision = (label, path, body) => {
    setReason('');
    setReasonError('');
    setDecision({ label, path, body });
  };
  const confirmDecision = async () => {
    if (!decision || reason.trim().length < 5) {
      setReasonError('Enter an approval reason of at least 5 characters.');
      return;
    }
    if (await run(decision.label, decision.path, { ...decision.body, reason: reason.trim() })) {
      setDecision(null);
      setReason('');
    }
  };
  const tenderAction = (action) => '/tenders/' + tender.id + '/' + action;
  const completion = cluster.milestones?.find(({ stage }) => stage === 'completion_50');
  return <GlassCard id="govt-inspector" className="min-w-0 overflow-hidden p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="eyebrow">{cluster.ward_name || 'Bengaluru'}</p><h2 className="mt-1 text-xl font-bold tracking-tight">{clusterName(cluster)}</h2></div>
      <StatusBadge status={cluster.status} />
    </div>
    <CitizenPhotoStrip photos={photos} count={shownCount} onOpen={setPhotoId} onViewAll={() => setTab(3)} />
    <div role="group" aria-label="Inspector views" className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1">
      {[...tabs, 'Citizen Photos (' + shownCount + ')', 'Audit Dossier'].map((name, index) => <button type="button" key={index} aria-pressed={index === tab} onClick={() => setTab(index)} className={'min-h-10 rounded-xl px-1.5 text-xs font-bold ' + (index === tab ? 'bg-white text-ink shadow-sm' : 'text-slate-600')}>{name}</button>)}
    </div>
    {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
    {tab === 0 && <div className="mt-4 space-y-3">
      {cluster.sla_escalated && <Notice tone="rose" pulse>48h SLA Breached — Auto-Escalated to Zonal Commissioner</Notice>}
      {conflict && <Notice tone="amber"><strong>{conflict.agency} · {conflict.scheduled_date}</strong><p>{brief?.dig_once_advisory || conflict.advice}</p></Notice>}
      {cluster.report_count >= 5 && <Notice tone="rose">5+ Reports — Auto-Upgraded to Full Road Resurfacing{conflict ? ' · Utility clearance required' : ''}</Notice>}
      <div className="space-y-3 rounded-3xl border border-indigo-200/70 bg-gradient-to-br from-indigo-50 via-white to-cyan-50 p-4 dark:border-indigo-400/20 dark:from-indigo-950/75 dark:via-[#111827]/95 dark:to-cyan-950/60">
        <span className="inline-flex flex-wrap items-center gap-2 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-900">
          {brief?.ai_source === 'agnes-deterministic-fallback' ? 'Agnes AI • Rate-card fallback' : brief?.ai_source ? 'Agnes AI • ' + brief.ai_source : 'Agnes AI • Engineering Copilot'}
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-950">AI Advisory — Officer Approval Required</span>
        </span>
        <div><GlowButton variant="secondary" loading={busy === 'analyze'} disabled={!enabled || !!busy || cluster.status === 'closed'} onClick={() => run('analyze', analyze)}>{brief?.summary ? 'Refresh Brief' : 'Analyze'}</GlowButton></div>
        {busy === 'analyze' && <div aria-label="Analyzing cluster" role="status" className="motion-safe:animate-pulse space-y-2"><div className="h-3 rounded-full bg-indigo-100" /><div className="h-3 w-2/3 rounded-full bg-indigo-100" /></div>}
        {brief?.summary && <>
          <p className="text-sm leading-6 text-slate-700">{brief.summary}</p>
          {brief.weather_advisory && <Notice tone="blue">Monsoon buffer · {brief.monsoon_buffer_days} days<p>{brief.weather_advisory}</p></Notice>}
          <table className="w-full text-left text-xs"><caption className="mb-2 text-left text-sm font-bold">BBMP rate-card estimate</caption><tbody className="divide-y divide-slate-200">
            <tr><th className="py-2">Estimated area</th><td className="font-mono">{brief.estimated_area_m2} m²</td></tr>
            <tr><th className="py-2">Unit rate</th><td className="font-mono">{rupees.format(brief.unit_rate_inr)} / m²</td></tr>
            <tr><th className="py-2">Mobilization overhead</th><td className="font-mono">{brief.rate_card_formula?.match(/(\d+)\/100/)?.[1] ?? '8'}%</td></tr>
            <tr><th className="py-2">Suggested budget band</th><td className="font-mono">{rupees.format(brief.suggested_budget_min)} – {rupees.format(brief.suggested_budget_max)}</td></tr>
          </tbody></table>
          <p className="font-mono text-xs leading-5 text-slate-700">{brief.rate_card_formula}</p>
          {brief.inspection_checklist?.length > 0 && <div><h3 className="text-sm font-bold">Inspection checklist</h3><ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-700">{brief.inspection_checklist.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
          {brief.tender_draft && <label className="grid gap-2 text-sm font-bold">Tender draft<textarea className="rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal" rows={4} maxLength={4000} value={scope} onChange={(event) => setDraft(event.target.value)} readOnly={!!tender} /></label>}
          {!tender && <GlowButton loading={busy === 'publish'} disabled={!enabled || !!busy || !scope.trim() || cluster.status !== 'pending_review'} onClick={() => requestDecision('publish', '/clusters/' + id + '/approve-tender', { repair_scope: scope.trim() })}>Human Sign-Off: Approve &amp; Publish Micro-Tender</GlowButton>}
        </>}
      </div>
    </div>}
    {tab === 1 && <div className="mt-4 space-y-3">
      {tender && <QuotationAnalysisPanel key={tender.id + ':' + cluster.ranked_bids?.map(({ id }) => id).sort().join(',')}
        tender={tender} bids={cluster.ranked_bids ?? []} enabled={enabled} awarding={!!busy}
        onAward={(bidId) => requestDecision('award', tenderAction('award'), { bid_id: bidId })} />}
      {!cluster.ranked_bids?.length && <p className="text-sm text-slate-600">No bids submitted for this cluster.</p>}
      {cluster.ranked_bids?.map((bid, index) => <article key={bid.id} className="space-y-2 rounded-2xl border border-slate-200 p-3">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="text-sm font-bold">{index + 1}. {bid.contractor_name}</h3><span className="font-mono text-xs font-semibold">{rupees.format(bid.price_inr)}</span></div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-full bg-indigo-50 px-2 py-1">KYC Tier {bid.contractor_tier}</span><span className="rounded-full bg-blue-50 px-2 py-1">{bid.composite_score} / 100</span></div>
        <div aria-label="Price, trust and timeline score" className="flex h-2 overflow-hidden rounded-full bg-slate-100">
          {[['price_score', 'bg-blue-600'], ['trust_component', 'bg-emerald-500'], ['time_score', 'bg-indigo-500']].map(([field, color]) => <span key={field} className={color} style={{ width: (bid[field] ?? 0) + '%' }} />)}
        </div>
        <p className="text-xs text-slate-600">Price {bid.price_score}/60 · Trust {bid.trust_component}/25 · Timeline {bid.time_score}/15</p>
        {bid.quotation_attached && <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">Quotation attached</span>
          <GlowButton variant="secondary" disabled={!enabled} onClick={() => setQuotation(bid)}>View / Download Quote</GlowButton>
        </div>}
        {bid.low_ball_warning && <Notice tone="amber">Low-Ball Abandonment Warning · AI Advisory — Officer Approval Required</Notice>}
        <p className="text-xs leading-5 text-slate-600">{bid.ai_ranking_explanation}</p>
        {tender?.status === 'open' && <GlowButton loading={busy === bid.id} disabled={!enabled || !!busy} onClick={() => requestDecision('award', tenderAction('award'), { bid_id: bid.id })}>{payments ? 'Award Tender & Create 30% Test Order' : 'Award Tender & Release 30% Mobilization'}</GlowButton>}
        {tender?.winning_bid_id === bid.id && <p className="text-xs font-bold text-emerald-800">Awarded bid</p>}
      </article>)}
    </div>}
    {tab === 2 && <div className="mt-4 space-y-4">
      <ol className="space-y-2">{stages.map(([stage, name]) => {
        const item = cluster.milestones?.find((entry) => entry.stage === stage);
        return <motion.li key={stage} layout className={'rounded-2xl border p-3 text-sm ' + (item?.status === 'released' ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50')}>
          <div className="flex flex-wrap justify-between gap-2"><strong className="font-mono">{name}</strong><span className="font-mono">{item ? rupees.format(item.amount_inr) : '—'}</span></div>
          <p className="mt-1 text-xs text-slate-700">{item?.status === 'order_created' ? 'Razorpay Test Mode · Awaiting payment' : item?.status === 'released' ? 'Simulated payout released' : item?.status === 'pending_approval' ? 'Pending approval' : 'Held'}</p>
          {(item?.razorpay_order_id || item?.razorpay_payout_id) && <code className="block break-all pt-1 text-[11px]">{item.razorpay_order_id || item.razorpay_payout_id}</code>}
        </motion.li>;
      })}</ol>
      {completion?.bg_match_confidence != null && <div className="space-y-3">
        {completion.before_image_url && completion.after_image_url && <div className="grid grid-cols-2 gap-2">{[['Before', completion.before_image_url], ['After', completion.after_image_url]].map(([label, src]) => <figure key={label}><img src={src} alt={label + ' repair photograph'} className="aspect-[4/3] w-full rounded-xl bg-slate-100 object-cover" loading="lazy" /><figcaption className="mt-1 text-xs font-bold">{label}</figcaption></figure>)}</div>}
        <Notice tone={completion.bg_match_confidence < .55 ? 'rose' : completion.status === 'locked' ? 'amber' : 'green'}>Real Pixel Background Match Confidence · <span className="font-mono">{Math.round(completion.bg_match_confidence * 1000) / 10}%</span>{completion.bg_match_confidence < .55 ? ' · Fraud flag' : completion.status === 'locked' ? ' · Proof rejected' : ' · Verified'}</Notice>
        <p className="text-xs text-slate-600">Detected defects: {Array.isArray(completion.defects_detected) ? completion.defects_detected.length : '—'}</p>
        {tender?.status === 'proof_submitted' && <GlowButton disabled={!enabled || !!busy || completion.bg_match_confidence <= .75 || completion.defects_detected?.length !== 0} loading={busy === 'proof'} onClick={() => requestDecision('proof', tenderAction('approve-completion'), {})}>{payments ? 'Approve Proof & Create 50% Test Order' : 'Approve Proof & Release 50% Completion'}</GlowButton>}
      </div>}
    </div>}
    {quotation && <QuotationPreview bid={quotation} onClose={() => setQuotation(null)} />}
    {tab === 3 && <CitizenPhotoGallery photos={photos} failed={failed} onRetry={reload} onOpen={setPhotoId} />}
    {tab === 4 && <AuditDossier cluster={cluster} photos={photos ?? []} />}
    {photoIndex >= 0 && <PhotoLightbox photos={photos} index={photoIndex} street={clusterName(cluster)}
      onSelect={setPhotoId} onClose={() => setPhotoId(null)} />}
    <DecisionDialog decision={decision} reason={reason} reasonError={reasonError} busy={!!busy}
      onReasonChange={(value) => { setReason(value); setReasonError(''); }}
      onClose={() => { setDecision(null); setReasonError(''); }}
      onSubmit={confirmDecision} />
  </GlassCard>;
}
const tones = { rose: 'bg-rose-50 text-rose-900', amber: 'bg-amber-50 text-amber-900', blue: 'bg-blue-50 text-blue-900', green: 'bg-emerald-50 text-emerald-900' };
function Notice({ children, tone, pulse }) {
  return <div className={'rounded-xl px-3 py-2 text-xs font-semibold leading-5 ' + tones[tone] + (pulse ? ' motion-safe:animate-pulse' : '')}>{children}</div>;
}

function DecisionDialog({ decision, reason, reasonError, busy, onReasonChange, onClose, onSubmit }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    if (decision && !node.open) node.showModal();
    else if (!decision && node.open) node.close();
    return () => { if (node.open) node.close(); };
  }, [decision]);
  if (!decision) return <dialog ref={dialog} />;
  const title = decision.label === 'publish' ? 'Approve and publish tender'
    : decision.label === 'award' ? 'Award tender' : 'Approve escrow milestone';
  return <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); onClose(); }}
    className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-3xl border border-white/15 bg-[#151518] p-5 text-white shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm">
    <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} className="space-y-4">
      <div><h3 className="text-lg font-bold">{title}</h3>
        <p className="mt-1 text-xs text-zinc-300">A reason is required and will be saved to the audit ledger.</p></div>
      <label className="grid gap-2 text-xs font-semibold text-zinc-200">
        Officer reason / comment
        <textarea autoFocus rows={4} maxLength={1000} required minLength={5} value={reason}
          onChange={(event) => onReasonChange(event.target.value)}
          className="rounded-2xl border border-white/15 bg-black/30 p-3 text-sm text-white outline-none focus:border-[#ff4d2e]" />
      </label>
      {reasonError && <p role="alert" className="text-xs font-semibold text-rose-300">{reasonError}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="min-h-10 rounded-xl border border-white/15 px-4 text-xs font-bold text-zinc-200">Cancel</button>
        <button type="submit" disabled={busy || reason.trim().length < 5}
          className="min-h-10 rounded-xl bg-[#ff4d2e] px-4 text-xs font-bold text-white disabled:opacity-50">
          {busy ? 'Saving…' : 'Confirm approval'}
        </button>
      </div>
    </form>
  </dialog>;
}

function AuditDossier({ cluster, photos }) {
  const tender = cluster.tender;
  const brief = cluster.ai_brief;
  const conflict = cluster.dig_once_conflict;
  const milestones = cluster.milestones ?? [];
  const evidence = photos.length ? photos : cluster.reports ?? [];
  const exportCsv = () => {
    const escrow = milestones.map((item) => [
      item.stage, item.status, item.amount_inr, item.approval_reason,
    ].join(' / ')).join('; ');
    const rows = evidence.length ? evidence : [null];
    const csv = [
      ['Ticket ID', 'Ward', 'Report ID', 'Captured At', 'Capture Source', 'GPS Accuracy (m)', 'GPS Precision Flag',
        'Image SHA-256', 'Watermark SHA-256', 'AI Notes', 'Dig-Once Overlap', 'Escrow Milestones',
        'Tender Approval Reason', 'Tender Approval Officer', 'Award Reason', 'Award Officer', 'Officer Sign-Off'],
      ...rows.map((item) => [
        cluster.id, cluster.ward_name || 'Unmapped / External', item?.id, item?.captured_at,
        item?.capture_source, item?.accuracy_m, gpsPrecision(item?.accuracy_m),
        item?.image_hash, item?.watermark_hash, brief?.summary,
        conflict ? conflict.agency + ' · ' + conflict.scheduled_date + ' · ' + (brief?.dig_once_advisory || conflict.advice) : 'None',
        escrow, tender?.approval_reason, tender?.approval_officer_id, tender?.award_reason, tender?.award_officer_id,
        'Officer name/signature to be completed on print',
      ]),
    ].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tarmac-audit-' + cluster.id + '.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return <section className="audit-dossier mt-4 space-y-4 rounded-2xl bg-white p-4 text-slate-900">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">CAG / RTI Audit Dossier</p>
        <h3 className="mt-1 text-lg font-bold">{clusterName(cluster)}</h3>
        <p className="font-mono text-xs">{cluster.id} · {cluster.ward_name || 'Unmapped / External'}</p></div>
      <div className="flex gap-2 audit-dossier-actions">
        <button type="button" onClick={exportCsv} className="min-h-10 rounded-xl border border-slate-300 px-3 text-xs font-bold">CSV Export</button>
        <button type="button" onClick={() => window.print()} className="min-h-10 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white">Print / Save PDF</button>
      </div>
    </header>
    <section><h4 className="text-sm font-bold">Citizen evidence &amp; capture integrity</h4>
      {evidence.length ? <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {evidence.map((item) => <article key={item.id} className="break-inside-avoid rounded-xl border border-slate-200 p-3">
          {item.photo_url && <img src={item.photo_url} alt="Citizen road-condition evidence" className="mb-2 aspect-[4/3] w-full rounded-lg object-cover" />}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
            <dt>Capture source</dt><dd>{item.capture_source || 'Legacy / unavailable'}</dd>
            <dt>GPS accuracy</dt><dd>{item.accuracy_m == null ? 'Unavailable' : item.accuracy_m + ' m · ' + gpsPrecision(item.accuracy_m)}</dd>
            <dt>Captured at</dt><dd>{item.captured_at || item.created_at || 'Unavailable'}</dd>
            <dt>Image SHA-256</dt><dd className="break-all font-mono">{item.image_hash || 'Unavailable'}</dd>
            <dt>Watermark SHA-256</dt><dd className="break-all font-mono">{item.watermark_hash || 'Unavailable'}</dd>
          </dl>
        </article>)}
      </div> : <p className="mt-1 text-xs text-slate-600">No citizen photos are available for this ticket.</p>}
    </section>
    <section className="grid gap-3 sm:grid-cols-2">
      <article><h4 className="text-sm font-bold">Agnes AI notes · Advisory — Officer Approval Required</h4><p className="mt-1 text-xs leading-5">{brief?.summary || 'No AI brief recorded.'}</p>
        {brief?.inspection_checklist?.length > 0 && <ul className="mt-2 list-disc pl-4 text-xs">{brief.inspection_checklist.map((item, index) => <li key={index}>{item}</li>)}</ul>}</article>
      <article><h4 className="text-sm font-bold">Dig-Once overlap</h4>
        {conflict ? <p className="mt-1 text-xs leading-5">{conflict.agency} · {conflict.scheduled_date}<br />{brief?.dig_once_advisory || conflict.advice}</p>
          : <p className="mt-1 text-xs">No recorded utility overlap.</p>}</article>
    </section>
    <section><h4 className="text-sm font-bold">Escrow milestones &amp; officer decisions</h4>
      <ul className="mt-2 space-y-2 text-xs">
        {milestones.map((item) => <li key={item.id || item.stage} className="break-inside-avoid rounded-lg border border-slate-200 p-2">
          <strong>{item.stage}</strong> · {item.status} · ₹{item.amount_inr}
          {item.approval_reason && <p className="mt-1">Approval reason: {item.approval_reason}</p>}
          {item.approval_officer_id && <p>Officer ID: {item.approval_officer_id}</p>}
        </li>)}
      </ul>
      <p className="mt-2 text-xs">Tender approval: {tender?.approval_reason || 'Not recorded'} · Officer ID: {tender?.approval_officer_id || 'Not recorded'}</p>
      <p className="mt-1 text-xs">Award: {tender?.award_reason || 'Not recorded'} · Officer ID: {tender?.award_officer_id || 'Not recorded'}</p>
    </section>
    <footer className="grid gap-4 border-t border-slate-300 pt-4 text-xs sm:grid-cols-3">
      <p>Officer name: ____________________</p><p>Date: ____________________</p><p>Signature: ____________________</p>
    </footer>
  </section>;
}

function gpsPrecision(accuracy) {
  if (accuracy == null || accuracy === '' || !Number.isFinite(Number(accuracy))) return 'Unavailable';
  if (accuracy <= 10) return 'High precision';
  if (accuracy <= 30) return 'Moderate precision';
  if (accuracy <= 60) return 'Within capture limit';
  return 'Exceeds capture limit';
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[\t\r ]*[=+\-@]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}
