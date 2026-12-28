import { useEffect, useRef, useState } from 'react';
import { FileText, Sparkles } from 'lucide-react';
import { GlowButton } from '../ui/GlowButton.jsx';
import { govtRequest } from './govtApi.js';

export function QuotationAnalysisPanel({ tender, bids, enabled, awarding, onAward }) {
  const [comparison, setComparison] = useState(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const path = '/tenders/' + tender.id + '/analyze-quotations';
  const revision = useRef(0);
  useEffect(() => {
    if (!enabled || !bids.length) return;
    const version = ++revision.current;
    govtRequest(path, undefined, 'GET')
      .then(({ comparison: saved }) => { if (revision.current === version) setComparison(saved); })
      .catch((failure) => { if (revision.current === version) setError(failure.message); });
    return () => { revision.current += 1; };
  }, [enabled, path, bids.length]);

  async function analyze() {
    const version = ++revision.current;
    setError('');
    setRunning(true);
    try {
      const result = await govtRequest(path, {}, 'POST', { timeout: 38000 });
      if (version === revision.current) setComparison(result);
    } catch (failure) {
      if (version === revision.current) setError(failure.message);
    } finally {
      if (version === revision.current) setRunning(false);
    }
  }

  if (!bids.length) return null;
  const recommendation = comparison?.recommendation;
  const contractor = (id) => bids.find((bid) => bid.id === id)?.contractor_name;
  const live = comparison?.provider_status === 'live';
  return <section aria-label="Quotation comparison" className="space-y-3 rounded-3xl border border-indigo-200/70 bg-gradient-to-br from-indigo-50 via-white to-cyan-50 p-4 dark:border-indigo-400/20 dark:from-indigo-950/75 dark:via-[#111827]/95 dark:to-cyan-950/60">
    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-200">
      <Sparkles size={13} aria-hidden="true" /> {live ? 'Agnes AI • ' + comparison.model : comparison ? 'Agnes AI • Rate-card fallback' : 'Agnes AI'}
    </span>
    <span className="ml-2 inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-950">
      AI Advisory — Officer Approval Required
    </span>
    <GlowButton variant="secondary" loading={running} disabled={!enabled || awarding} onClick={analyze}>Analyze &amp; Compare Quotations (Agnes AI)</GlowButton>
    {error && <p role="alert" className="text-xs font-semibold text-rose-800 dark:text-rose-300">{error}</p>}
    {recommendation && <>
      <div className="glass-panel space-y-2 rounded-2xl p-3">
        <p className="eyebrow">Recommended Best Bid</p>
        <h3 className="break-words text-base font-bold">{recommendation.recommended_contractor_name}</h3>
        <p className="text-xs font-semibold text-slate-600">Best Overall (Materials + Price)</p>
        <p className="text-sm leading-relaxed text-slate-700">{recommendation.overall_rationale}</p>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <span className="rounded-xl bg-emerald-50 px-2 py-1 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200">Best Materials · {contractor(recommendation.best_for_materials_bid_id) ?? 'Insufficient evidence'}</span>
          <span className="rounded-xl bg-blue-50 px-2 py-1 text-blue-900 dark:bg-blue-500/15 dark:text-blue-200">Best Price · {contractor(recommendation.best_for_price_bid_id)}</span>
        </div>
        {tender.status === 'open' && <GlowButton disabled={!enabled || running || awarding} onClick={() => onAward(recommendation.recommended_bid_id)}>Award Recommended Bid</GlowButton>}
      </div>
      {!!recommendation.comparison_highlights?.length && <ul className="space-y-1 px-1 text-xs text-slate-600">
        {recommendation.comparison_highlights.map((highlight, index) => <li key={index}>{highlight}</li>)}
      </ul>}
      {comparison.bid_analyses.map((analysis) => <article key={analysis.bid_id} className="glass-panel space-y-2 rounded-2xl p-3 text-xs">
        <h4 className="break-words text-sm font-bold">{analysis.contractor_name}</h4>
        <p className="font-semibold">Material Score <span className="font-mono">{analysis.material_score}/100</span> · Price Fairness <span className="font-mono">{analysis.price_score}/100</span></p>
        <p className="text-slate-700">{analysis.price_verdict} · {analysis.provider_status === 'live' ? 'Agnes extraction' : 'Rule-based review'}</p>
        {!!analysis.extracted_materials.length && <ul className="flex flex-wrap gap-1">
          {analysis.extracted_materials.map(({ item, spec, qty_or_rate }, index) => <li key={index} className="max-w-full break-words rounded-xl bg-slate-100 px-2 py-1 dark:bg-slate-800">
            <strong>{item}</strong> · {spec}{qty_or_rate && ' · ' + qty_or_rate}
          </li>)}
        </ul>}
        {!!analysis.strengths.length && <ul className="list-disc space-y-1 pl-4 text-slate-700">{analysis.strengths.map((strength) => <li key={strength}>{strength}</li>)}</ul>}
        {!!analysis.red_flags.length && <div className="rounded-xl bg-amber-50 p-2 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
          <strong>Red flags</strong> <span className="text-[10px] font-bold">AI Advisory — Officer Approval Required</span>
          <ul className="list-disc space-y-1 pl-4">{analysis.red_flags.map((flag) => <li key={flag}>{flag}</li>)}</ul>
        </div>}
      </article>)}
    </>}
  </section>;
}

export function QuotationPreview({ bid, onClose }) {
  const dialog = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = dialog.current;
    const opener = document.activeElement;
    node.showModal();
    let active = true;
    let url;
    async function load() {
      try {
        const quote = await govtRequest('/bids/' + bid.id + '/quotation', undefined, 'GET');
        const bytes = Uint8Array.from(atob(quote.quotation_file_data.split(',')[1]), (character) => character.charCodeAt(0));
        const blob = new Blob([bytes], { type: quote.quotation_mime_type });
        if (!active) return;
        url = URL.createObjectURL(blob);
        setData({ url, mime: quote.quotation_mime_type, text: quote.quotation_mime_type.startsWith('text/') ? new TextDecoder().decode(bytes) : '' });
      } catch (failure) { if (active) setError(failure.message); }
    }
    load();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
      node.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [bid.id]);
  return <dialog ref={dialog} aria-labelledby="quote-preview-title" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-3xl overflow-auto rounded-3xl bg-white p-4 text-ink shadow-xl backdrop:bg-slate-900/60 dark:bg-slate-900 sm:p-6">
    <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 id="quote-preview-title" className="min-w-0 break-all text-lg font-bold">{bid.quotation_filename}</h2>
      <GlowButton variant="secondary" onClick={onClose}>Close quote</GlowButton>
    </header>
    {error && <p role="alert" className="text-rose-800 dark:text-rose-300">{error}</p>}
    {!data && !error && <p role="status" className="text-sm text-slate-600">Loading quotation…</p>}
    {data && <>
      {data.mime === 'application/pdf' && <object data={data.url} type="application/pdf" aria-label="PDF quotation" className="h-[60dvh] w-full rounded-xl">
        <p className="text-sm">Download the PDF to view it in your PDF reader.</p>
      </object>}
      {data.mime.startsWith('image/') && <img src={data.url} alt="Scanned contractor quotation" className="max-h-[63dvh] w-full rounded-xl object-contain" />}
      {data.mime.startsWith('text/') && <pre className="max-h-[60dvh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-100 p-3 text-xs dark:bg-slate-800">{data.text}</pre>}
      <a href={data.url} download={bid.quotation_filename} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-bold text-white dark:bg-white dark:text-slate-900">
        <FileText size={15} aria-hidden="true" /> Download quotation
      </a>
    </>}
  </dialog>;
}
