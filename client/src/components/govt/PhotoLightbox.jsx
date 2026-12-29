import { EvidenceImage } from '../EvidenceImage.jsx';
import { PhotoAudit } from './CitizenPhotoGallery.jsx';
import { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { formatCoordinates, formatDefect, formatElevation, formatPhotoTime } from './photoTelemetry.js';

const control = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-bold text-ink dark:border-white/10 dark:bg-slate-800 dark:text-slate-50';

export function PhotoLightbox({ photos, index, street, onSelect, onClose }) {
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const photo = photos[index];

  useEffect(() => {
    const modal = dialog.current;
    const origin = document.activeElement;
    modal.showModal();
    closeButton.current.focus({ preventScroll: true });
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      modal.close();
      document.body.style.overflow = scroll;
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
    };
  }, []);

  const move = (offset) => onSelect(photos[(index + offset + photos.length) % photos.length].id);
  const handleKeys = (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    if (photos.length > 1) move(event.key === 'ArrowLeft' ? -1 : 1);
  };
  return <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby="citizen-photo-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }} onKeyDown={handleKeys}
    className="frosted-chrome fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain text-ink backdrop:bg-slate-950/70 dark:bg-[#0F172A]/95 dark:text-slate-50">
    <div className="mx-auto grid h-full max-w-screen-2xl grid-rows-[auto_minmax(9rem,1fr)_auto] gap-3 px-3 py-3 sm:gap-4 sm:px-6 sm:py-5">
      <header className="flex min-w-0 items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="citizen-photo-title" className="text-lg font-bold sm:text-xl">Citizen photo</h2>
          <p aria-live="polite" className="font-mono text-xs tabular-nums text-slate-600">{index + 1} of {photos.length}</p>
        </div>
        <button ref={closeButton} className={control} type="button" onClick={onClose}><X size={16} aria-hidden="true" /> Close</button>
      </header>
      <div className="grid min-h-0 place-items-center overflow-hidden rounded-2xl bg-slate-950/5 dark:bg-black/30">
        <EvidenceImage key={photo.id} src={photo.photo_url} alt={formatDefect(photo) + ' at ' + street}
          className="h-full min-h-0 w-full object-contain" />
      </div>
      <footer className="space-y-3 rounded-3xl border border-slate-200 bg-white/85 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-slate-900/85 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 break-words text-sm font-bold">{street}</h3>
          <div className="flex gap-2">
            <button className={control + ' disabled:opacity-50'} type="button" onClick={() => move(-1)} disabled={photos.length < 2}><ArrowLeft size={15} aria-hidden="true" /> Previous</button>
            <button className={control + ' disabled:opacity-50'} type="button" onClick={() => move(1)} disabled={photos.length < 2}>Next <ArrowRight size={15} aria-hidden="true" /></button>
          </div>
        </div>
        <PhotoAudit photo={photo} />
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 break-words text-xs sm:grid-cols-3 lg:grid-cols-6">
          <div><dt className="text-slate-600">Reporter</dt><dd>{photo.reporter_name || 'Unavailable'}</dd></div>
          <div><dt className="text-slate-600">Defect</dt><dd>{formatDefect(photo)}</dd></div>
          <div><dt className="text-slate-600">Elevation</dt><dd>{formatElevation(photo)}</dd></div>
          <div><dt className="text-slate-600">Reported at</dt><dd><time dateTime={photo.created_at}>{formatPhotoTime(photo)}</time></dd></div>
          <div><dt className="text-slate-600">GPS</dt><dd className="font-mono tabular-nums">{formatCoordinates(photo)}</dd></div>
          <div><dt className="text-slate-600">SHA-256 fingerprint</dt><dd className="font-mono tabular-nums">{photo.sha256_hash || photo.watermark_hash || 'Unavailable'}</dd></div>
        </dl>
      </footer>
    </div>
  </dialog>;
}
