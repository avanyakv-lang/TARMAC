import { useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { jpegDataUrl } from '../../lib/uploadJpeg.js';

const maxBytes = 2_500_000;
const formats = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  txt: 'text/plain', csv: 'text/csv',
};
const samples = {
  premium: ['High-Spec VG-30 BOQ.txt', 'Item; Specification; Quantity\n'
    + 'Base course; 50 mm DBM with VG-30 bitumen; 120 m²\nWearing course; 30 mm BC with VG-30 bitumen; 120 m²\n'
    + 'Sub-base; 150 mm WMM where needed; measured on site\nPrime coat to exposed granular base; 0.7 kg/m²\n'
    + 'Tack coat between asphalt lifts; 0.25 kg/m²\nGraded aggregate and vibratory roller compaction; 10-ton roller\nDensity test per lift; 60-day warranty\n'],
  economy: ['Economy Cold-Mix BOQ.txt', 'Item; Specification; Quantity\n'
    + 'Patching; 20 mm cold mix; 120 m²\nHand tamping; one pass\nSweep loose material; included\n'],
};

async function toJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    const factor = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * factor));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * factor));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Could not compress the image')), 'image/jpeg', 0.8,
    ));
  } finally { URL.revokeObjectURL(url); }
}

export function QuotationUpload({ file, notes, disabled, demoMode, onFile, onNotes, onProcessing }) {
  const input = useRef(null);
  const [error, setError] = useState('');
  async function choose(selected) {
    if (!selected || disabled) return;
    setError('');
    onProcessing(true);
    try {
      const mime = formats[selected.name.split('.').at(-1).toLowerCase()];
      if (!mime) throw new Error('Choose a PDF, JPG, PNG, WebP, TXT, or CSV file.');
      const image = mime.startsWith('image/');
      if (!selected.size || (!image && selected.size > maxBytes) || selected.size > 20_000_000) {
        throw new Error('Choose a nonempty quote up to 2.5 MB, or a photo up to 20 MB for compression.');
      }
      const blob = image ? await toJpeg(selected) : selected.slice(0, selected.size, mime);
      if (blob.size > maxBytes) throw new Error('The compressed quotation exceeds 2.5 MB.');
      const safeName = selected.name.replace(/[\\/\u0000-\u001f\u007f]/g, '_');
      onFile({
        filename: image ? safeName.replace(/\.[^.]+$/, '').slice(0, 155) + '.jpg' : safeName.slice(0, 160),
        mime: blob.type, data: await jpegDataUrl(blob), size: blob.size,
      });
    } catch (failure) { setError(failure.message || 'Could not read the quotation.'); }
    finally {
      if (input.current) input.current.value = '';
      onProcessing(false);
    }
  }
  function loadSample(key) {
    const [name, text] = samples[key];
    return choose(new File([text], name, { type: 'text/plain' }));
  }
  return <fieldset disabled={disabled} className="min-w-0 space-y-3">
    <legend className="mb-2 text-sm font-bold">Upload Quotation (BOQ / Estimate)</legend>
    <div onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); choose(event.dataTransfer.files[0]); }}>
      <input ref={input} type="file" aria-label="Quotation file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv"
        onChange={(event) => choose(event.target.files[0])} className="sr-only" tabIndex={-1} />
      <button type="button" onClick={() => input.current.click()} className="frosted-chrome flex min-h-14 w-full items-center gap-3 rounded-2xl border-dashed p-3 text-left disabled:opacity-50">
        <FileUp size={18} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0"><span className="block text-sm font-bold">Choose or drop a quotation</span>
          <span className="block text-xs text-slate-600">PDF, JPG, PNG, WebP, TXT, CSV · 2.5 MB after compression</span></span>
      </button>
    </div>
    {file && <div className="flex min-w-0 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 dark:bg-slate-800">
      <span className="min-w-0 flex-1 break-all text-xs font-bold">{file.filename}</span>
      <span className="shrink-0 font-mono text-[11px]">{Math.max(1, Math.ceil(file.size / 1000))} KB</span>
      <button type="button" onClick={() => onFile(null)} aria-label="Remove quotation" className="grid size-9 shrink-0 place-items-center rounded-full"><X size={16} /></button>
    </div>}
    {error && <p role="alert" className="text-xs font-semibold text-rose-800 dark:text-rose-300">{error}</p>}
    {demoMode && <details className="text-xs">
      <summary className="cursor-pointer font-bold text-blue-800 dark:text-blue-300">Load sample quotation</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => loadSample('premium')} className="rounded-full bg-blue-50 px-3 py-2 text-blue-900 dark:bg-slate-800 dark:text-blue-200">High-Spec VG-30 BOQ</button>
        <button type="button" onClick={() => loadSample('economy')} className="rounded-full bg-amber-50 px-3 py-2 text-amber-900 dark:bg-slate-800 dark:text-amber-200">Economy Cold-Mix BOQ</button>
      </div>
    </details>}
    <label className="grid gap-1 text-sm font-bold">Key Materials &amp; Spec Summary
      <textarea value={notes} onChange={(event) => onNotes(event.target.value)} maxLength={2000} rows={3} className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm font-normal dark:border-white/10 dark:bg-slate-900"
        placeholder="Optional · e.g., 50 mm DBM and 30 mm BC with VG-30 bitumen" />
    </label>
  </fieldset>;
}
