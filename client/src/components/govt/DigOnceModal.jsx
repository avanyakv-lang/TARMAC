import { useEffect, useRef, useState } from 'react';
import { GlowButton } from '../ui/GlowButton.jsx';
import { govtRequest } from './govtApi.js';

export function DigOnceModal({ zones, onClose, reload }) {
  const dialog = useRef(null);
  const [shape, setShape] = useState('circle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  async function change(operation) {
    setBusy(true);
    setError('');
    try { await operation(); await reload(); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    change(() => {
      const values = Object.fromEntries(fields);
      const geometry = shape === 'circle' ? circle(Number(values.lat), Number(values.lng), Number(values.radius)) : JSON.parse(values.polygon);
      const { agency, work_type, scheduled_date, advice } = values;
      return govtRequest('/geo/dig-once', { agency, work_type, scheduled_date, advice, geometry });
    });
  }
  return <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); onClose(); }} aria-labelledby="utility-title"
    className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-auto rounded-3xl bg-white p-5 text-ink shadow-xl backdrop:bg-slate-900/30">
    <div className="flex items-center justify-between gap-2"><h2 id="utility-title" className="text-lg font-bold">Dig-Once utility zones</h2><GlowButton variant="secondary" onClick={onClose}>Close</GlowButton></div>
    <form onSubmit={submit} className="mt-4 grid gap-3">
      <Field name="agency" label="Agency" placeholder="BWSSB, BESCOM or Metro" maxLength={120} />
      <Field name="work_type" label="Work type" maxLength={200} />
      <Field name="scheduled_date" label="Scheduled date" type="date" />
      <Field name="advice" label="Coordination advice" maxLength={800} />
      <label className="grid gap-1 text-sm font-semibold">Geometry<select value={shape} onChange={(event) => setShape(event.target.value)} className={input}><option value="circle">Coordinates and radius</option><option value="polygon">GeoJSON polygon</option></select></label>
      {shape === 'circle' ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Field name="lat" label="Latitude" type="number" min="-89" max="89" step="any" />
        <Field name="lng" label="Longitude" type="number" min="-180" max="180" step="any" />
        <Field name="radius" label="Radius (m)" type="number" min="5" max="2000" defaultValue="40" />
      </div> : <label className="grid gap-1 text-sm font-semibold">GeoJSON geometry<textarea name="polygon" required rows={4} placeholder='{"type":"Polygon","coordinates":[...]}' className={input} /></label>}
      <GlowButton type="submit" loading={busy}>Save utility zone</GlowButton>
    </form>
    {error && <p role="alert" className="mt-3 text-sm font-semibold text-rose-800">{error}</p>}
    <ul className="mt-4 grid gap-2">
      {zones?.features.map(({ id, properties }) => <li key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm">
        <span><strong>{properties.agency}</strong> · {properties.work_type} · {properties.scheduled_date}</span>
        <GlowButton variant="secondary" disabled={busy} onClick={() => change(() => govtRequest('/geo/dig-once/' + id, undefined, 'DELETE'))}>Delete {properties.agency}</GlowButton>
      </li>)}
    </ul>
  </dialog>;
}
const input = 'min-h-10 min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';
function Field({ label, ...props }) {
  return <label className="grid gap-1 text-sm font-semibold">{label}<input required className={input + (props.type === "number" ? " font-mono" : "")} {...props} /></label>;
}
function circle(lat, lng, radius) {
  const ring = Array.from({ length: 32 }, (_, i) => {
    const angle = 2 * Math.PI * i / 32;
    return [lng + radius * Math.cos(angle) / (111320 * Math.cos(lat * Math.PI / 180)), lat + radius * Math.sin(angle) / 111320];
  });
  return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
}
