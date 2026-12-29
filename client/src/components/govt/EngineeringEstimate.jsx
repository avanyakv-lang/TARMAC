import { useState } from 'react';
import { GlowButton } from '../ui/GlowButton.jsx';
import { rupees } from './govtApi.js';

const sources = { officer_override: 'Officer Override', photo_vision: 'Vision Estimate', user_entered: 'User Entered', fallback_band: 'Default Band' };
const box = 'rounded-2xl border border-slate-200 bg-white/75 p-3 dark:border-white/10 dark:bg-slate-900/70';
const amount = (n) => n == null ? 'Not priced' : rupees.format(n);

export function EngineeringEstimate({ brief, editable, busy, onRecalculate }) {
  const [dimensions, setDimensions] = useState(() => Object.fromEntries(['length_m', 'width_m', 'depth_cm'].map((k) => [k, String(brief.dimensions[k])])));
  const [confirmed, setConfirmed] = useState(false);
  const d = brief.dimensions;
  const cost = brief.cost_breakdown;
  return <div className="space-y-3 text-slate-800 dark:text-slate-100">
    <section className={box} aria-label="Dimensions">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Dimensions</h3><span className="rounded-full bg-indigo-100 px-2 py-1 text-xs font-semibold text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-200">{sources[brief.estimation_source] || 'Estimate'}</span></div>
      <p className="mt-2 font-mono text-lg font-semibold tabular-nums">{d.length_m} m × {d.width_m} m × {d.depth_cm} cm</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400"><span>Length × width × depth</span><span className="rounded-full bg-amber-50 px-2 py-1 font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">{d.confidence} confidence</span></div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs"><p>Surface area<br /><strong className="font-mono tabular-nums">{brief.surface_area_sqm} m²</strong></p><p>Excavation volume<br /><strong className="font-mono tabular-nums">{brief.excavation_volume_cum} m³</strong></p></div>
      <p className="mt-2 text-xs leading-5">Visual cue: {d.reference_cue}. {d.sizing_notes}</p>
      <p className="mt-2 rounded-xl bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">{brief.estimation_source === 'officer_override' ? 'Officer-confirmed dimensions; rates still require procurement verification.' : 'Approximate single-patch estimate. A photo cannot establish centimetre-level accuracy; verify dimensions on site.'}</p>
      {brief.corridor_scope_note && <p className="mt-2 text-xs font-semibold">{brief.corridor_scope_note}</p>}
    </section>
    <section className={box} aria-label="Materials required">
      <h3 className="font-bold">Materials required</h3>
      <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr>{['Material', 'Qty', 'Unit', 'Rate', 'Cost'].map((s) => <th key={s} className="p-1.5">{s}</th>)}</tr></thead><tbody>{brief.materials.map((m) => <tr key={m.item} className="border-t border-slate-200 dark:border-white/10"><th className="min-w-28 p-1.5 font-medium"><span>{m.item}</span><details className="mt-1 font-normal text-slate-600 dark:text-slate-400"><summary className="cursor-pointer">Specification</summary>{m.spec}</details></th><td className="p-1.5 font-mono tabular-nums">{m.quantity}</td><td className="p-1.5">{m.unit}</td><td className="p-1.5 font-mono tabular-nums">{amount(m.unit_rate_inr)}</td><td className="p-1.5 font-mono tabular-nums">{amount(m.amount_inr)}</td></tr>)}</tbody></table></div>
      <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-400">Material unit rates are absent from the current rate card. Quantities are provisional; costs below use bundled repair rates, not an invented material-price split.</p>
    </section>
    <section className={box} aria-label="Cost estimate">
      <h3 className="font-bold">Cost estimate</h3>
      <p className="mt-1 break-words font-mono text-2xl font-bold tabular-nums">{amount(cost.total_inr)}</p>
      <p className="mt-1 font-mono text-xs tabular-nums">{amount(cost.estimate_range_inr.min)} – {amount(cost.estimate_range_inr.max)} (±{cost.uncertainty_pct}%)</p>
      <dl className="mt-3 space-y-2 text-xs">
        {cost.rate_items.map((r) => <div key={r.key} className="flex flex-wrap justify-between gap-2"><dt>{r.key.replaceAll('_', ' ')} · <span className="font-mono">{r.quantity} m² × {amount(r.unit_rate_inr)}</span></dt><dd className="font-mono tabular-nums">{amount(r.amount_inr)}</dd></div>)}
        <div className="flex justify-between gap-2"><dt>Mobilization ({cost.mobilization_overhead_pct}%)</dt><dd className="font-mono tabular-nums">{amount(cost.mobilization_inr)}</dd></div>
        <div><dt>Materials / labour &amp; machinery split</dt><dd className="text-slate-600 dark:text-slate-400">Not separately available — included in bundled rates</dd></div>
        <div className="flex justify-between gap-2"><dt>GST / contingency added</dt><dd className="font-mono">{amount(cost.contingency_or_gst_inr)}</dd></div>
      </dl>
      <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-400">{brief.rate_card_source}</p>
      {editable && <form className="mt-4 space-y-3 border-t border-slate-200 pt-3 dark:border-white/10" onSubmit={(e) => { e.preventDefault(); if (confirmed) onRecalculate({ dimensions: Object.fromEntries(Object.entries(dimensions).map(([k, v]) => [k, Number(v)])), confirmed: true }); }}>
        <h4 className="text-sm font-semibold">Officer-confirmed dimensions</h4>
        <div className="grid grid-cols-3 gap-2">{[['length_m', 'Length (m)', .1, 25], ['width_m', 'Width (m)', .1, 15], ['depth_cm', 'Depth (cm)', 1, 40]].map(([key, label, min, max]) => <label className="min-w-0 text-xs" key={key}>{label}<input type="number" required min={min} max={max} step="0.001" value={dimensions[key]} onChange={(e) => { setDimensions({ ...dimensions, [key]: e.target.value }); setConfirmed(false); }} className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2 py-2 font-mono tabular-nums dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" /></label>)}</div>
        <label className="flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />I confirm these dimensions for the engineering estimate.</label>
        <GlowButton type="submit" disabled={busy || !confirmed} loading={busy}>Recalculate</GlowButton>
        <p className="text-xs text-slate-600 dark:text-slate-400">Server calculation only; Agnes is not called. The original estimate is retained.</p>
      </form>}
      {brief.original_estimate?.dimensions && <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">Original estimate / override audit</summary><p className="mt-2 font-mono">{brief.original_estimate.dimensions.length_m} m × {brief.original_estimate.dimensions.width_m} m × {brief.original_estimate.dimensions.depth_cm} cm · {amount(brief.original_estimate.cost_breakdown?.total_inr)}</p><p>{sources[brief.original_estimate.estimation_source]}</p>{brief.override_history?.map((h, i) => <p key={i} className="mt-1 font-mono">{h.confirmed_at} · {h.dimensions.length_m} × {h.dimensions.width_m} × {h.dimensions.depth_cm} · {amount(h.total_inr)}</p>)}</details>}
    </section>
  </div>;
}
