import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { GlowButton } from '../ui/GlowButton.jsx';
import { rupees } from '../govt/govtApi.js';
import { QuotationUpload } from './QuotationUpload.jsx';

const round = (number) => Number(number.toFixed(3));
const paise = (amount) => BigInt(Math.round(amount * 100));
const scores = [
  ['Price', 60, 'bg-blue-600', 'price_score'],
  ['Trust', 25, 'bg-emerald-600', 'trust_component'],
  ['Timeline', 15, 'bg-indigo-600', 'time_score'],
];

export function ScoreBar({ score }) {
  const reduceMotion = useReducedMotion();
  return <div>
    <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
      {scores.map(([label, , color, field]) => <motion.span key={label} initial={false} animate={{ width: (score[field] ?? 0) + '%' }}
        transition={{ duration: reduceMotion ? 0 : 0.24 }} className={color} />)}
    </div>
    <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold text-slate-600">
      {scores.map(([label, weight, , field]) => <li key={label}>{label} {score[field]}/{weight}</li>)}
    </ul>
  </div>;
}

export function BidLeaderboard({ bids }) {
  if (bids.length === 0) return null;
  return <ol aria-label="Bid leaderboard" className="space-y-2">
    {bids.map((bid, index) => <li key={bid.id} className="rounded-xl bg-slate-50 p-3 text-xs">
      <div className="mb-2 flex flex-wrap justify-between gap-1 font-bold">
        <span>#{index + 1} {bid.contractor_name}</span><span className="font-mono">{bid.composite_score} / 100</span>
      </div>
      <ScoreBar score={bid} />
      <p className="mt-2 text-slate-600"><span className="font-mono">{rupees.format(bid.price_inr)}</span> · {bid.timeline_days} days{bid.low_ball_warning && ' · Abandonment risk flagged'}</p>
    </li>)}
  </ol>;
}

export function BidModal({ tender, user, bids, submit, close, demoMode, compact }) {
  const dialog = useRef(null);
  const plannedDays = tender.base_timeline_days + (tender.monsoon_delay_days ?? 0);
  const [price, setPrice] = useState(String(tender.budget_max));
  const [days, setDays] = useState(String(plannedDays));
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const [notes, setNotes] = useState('');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const amount = Number(Number(price).toFixed(2));
  const duration = Number(days);
  const valid = amount > 0 && amount <= 999999999999.99 && Number.isInteger(duration) && duration >= 1 && duration <= 3650;
  const priceScore = valid ? round(60 * Math.min(amount, ...bids.map(({ price_inr }) => price_inr)) / amount) : 0;
  const trust = round(25 * user.trust_score / 100);
  const time = valid ? round(15 * Math.min(duration, ...bids.map(({ timeline_days }) => timeline_days)) / duration) : 0;
  const risk = valid && paise(amount) * 100n < paise(tender.budget_min) * 65n;
  const composite = valid ? round(priceScore + trust + time) : '—';

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  async function send(event) {
    event.preventDefault();
    if (!valid || busy || processing) return;
    setBusy(true);
    setError('');
    try {
      await submit({
        bid_price: amount, timeline_days: duration, quotation_notes: notes.trim(),
        ...(file && { quotation_filename: file.filename, quotation_mime_type: file.mime, quotation_file_data: file.data }),
      });
      close();
    }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }} aria-labelledby="bid-title"
    className={'fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-auto rounded-3xl bg-white p-5 text-ink shadow-xl backdrop:bg-slate-900/30 ' + (compact ? 'max-w-[410px]' : 'max-w-lg')}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="bid-title" className="text-xl font-bold">Prepare your bid</h2><GlowButton variant="secondary" disabled={busy} onClick={close}>Close</GlowButton></div>
    <p className="mt-1 text-sm text-slate-600">{tender.title}</p>
    <form onSubmit={send} className="mt-5 grid gap-4">
      <ScoreInput label="Bid Price (₹)" value={price} setValue={setPrice} max={Math.min(999999999999.99, tender.budget_max * 2)} min={0.01} step={0.01} limit={999999999999.99} />
      <ScoreInput label="Completion Timeline (days)" value={days} setValue={setDays} max={Math.min(3650, Math.max(14, plannedDays * 2))} min={1} step={1} limit={3650} />
      <div className="rounded-2xl bg-slate-50 p-4" aria-live="polite">
        <p className="mb-3 flex flex-wrap items-center justify-between gap-1 text-sm font-bold">Projected Composite Score <span className="font-mono text-lg">{composite} / 100</span></p>
        <ScoreBar score={{ price_score: priceScore, trust_component: trust, time_score: time }} />
        <p className="mt-2 text-xs text-slate-600">Price and timeline compare against the lowest and fastest offers, including yours.</p>
      </div>
      {risk && <p className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-900" role="status">Low-Ball Abandonment Risk Flagged — Trust Score (25%) protects against under-bidding.</p>}
      <QuotationUpload file={file} notes={notes} disabled={busy || processing} demoMode={demoMode}
        onFile={setFile} onNotes={setNotes} onProcessing={setProcessing} />
      {error && <p role="alert" className="text-sm font-semibold text-rose-800">{error}</p>}
      <GlowButton type="submit" loading={busy || processing} disabled={!valid || processing}>Submit bid</GlowButton>
    </form>
  </dialog>;
}

function ScoreInput({ label, value, setValue, max, min, step, limit }) {
  return <div>
    <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">{label}
      <input required type="number" min={min} max={limit} step={step} value={value} onChange={(event) => setValue(event.target.value)}
        className="min-w-0 max-w-36 rounded-xl border border-slate-300 px-2 py-2 font-mono text-sm" />
    </label>
    <input type="range" min={min} max={max} step={step} aria-label={label + ' slider'} value={Math.min(max, Math.max(min, Number(value)))} onChange={(event) => setValue(event.target.value)}
      className="mt-2 min-h-6 w-full accent-blue-700" />
  </div>;
}
