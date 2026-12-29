import { useEffect, useState } from 'react';
import { Camera, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/citizenApi.js';
import { GlowButton } from '../ui/GlowButton.jsx';
import { formatCoordinates, formatDefect, formatElevation, formatPhotoTime } from './photoTelemetry.js';

export function useClusterPhotos(clusterId, revision) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!clusterId) return;
    const controller = new AbortController();
    api('/clusters/' + clusterId + '/reports', { signal: controller.signal })
      .then((reports) => {
        if (!controller.signal.aborted) setResult({ clusterId, photos: reports.filter((report) => report.photo_url), failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult((previous) => ({
          clusterId, photos: previous?.clusterId === clusterId ? previous.photos : null, failed: true,
        }));
      });
    return () => controller.abort();
  }, [clusterId, revision, attempt]);
  const current = result?.clusterId === clusterId ? result : null;
  return { photos: current?.photos ?? null, failed: !!current?.failed, reload: () => setAttempt((value) => value + 1) };
}

export function CitizenPhotoStrip({ photos, count, onOpen, onViewAll }) {
  if (!count) return null;
  const preview = photos?.slice(0, 4) ?? [];
  const remaining = Math.max(0, count - 4);
  return <section className="mt-4 space-y-2" aria-label="Citizen photo preview">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="eyebrow flex items-center gap-1.5"><Camera size={14} aria-hidden="true" /> Citizen evidence</h3>
      <button type="button" onClick={onViewAll} className="rounded-full px-2 py-1 text-xs font-bold text-blue-800 dark:text-blue-300">
        {remaining > 0 ? '+' + remaining + ' more · ' : ''}View all
      </button>
    </div>
    <div className="grid grid-cols-4 gap-2">
      {preview.map((photo, index) => <PhotoButton key={photo.id} photo={photo} index={index} onOpen={onOpen} compact />)}
      {!photos && Array.from({ length: Math.min(count, 4) }, (_, index) => <div key={index} aria-hidden="true"
        className="aspect-[4/3] rounded-xl bg-slate-100 dark:bg-slate-800" />)}
    </div>
  </section>;
}

const severityClasses = {
  high: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300',
  medium: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300',
  low: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
};

export function CitizenPhotoGallery({ photos, failed, onRetry, onOpen }) {
  return <section className="mt-4 space-y-3" aria-label="Citizen photo gallery">
    {failed && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      Citizen photos couldn’t be refreshed. <GlowButton variant="secondary" onClick={onRetry}>Retry</GlowButton>
    </div>}
    {!photos && !failed && <div role="status" aria-label="Loading citizen photos" className="grid grid-cols-2 gap-3">
      {[0, 1].map((index) => <div key={index} className="aspect-[4/3] rounded-2xl bg-slate-100 motion-safe:animate-pulse dark:bg-slate-800" />)}
    </div>}
    {photos?.length === 0 && <p className="rounded-2xl border border-slate-200 p-4 text-sm text-slate-600 dark:border-white/10">
      No citizen photos have been submitted for this cluster.
    </p>}
    {!!photos?.length && <ul className="grid grid-cols-2 gap-2 sm:gap-3">
      {photos.map((photo, index) => <li key={photo.id} className="min-w-0 space-y-2 rounded-2xl border border-slate-200 p-2 dark:border-white/10">
        <PhotoButton photo={photo} index={index} onOpen={onOpen} />
        <div className="flex flex-wrap gap-1 text-[11px] font-semibold leading-4">
          <span className={'rounded-full px-2 py-1 ' + severityClasses[photo.severity]}>{formatDefect(photo)}</span>
          <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-200">{formatElevation(photo)}</span>
        </div>
        <div className="space-y-0.5 break-words text-xs text-slate-600">
          <p className="font-semibold text-ink">{photo.reporter_name || 'Reporter unavailable'}</p>
          <time className="block" dateTime={photo.created_at}>{formatPhotoTime(photo)}</time>
          <p className="font-mono tabular-nums">{formatCoordinates(photo)}</p>
        </div>
        <PhotoAudit photo={photo} />
        {photo.watermark_hash && <p className="flex items-start gap-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300"
          title="The photo carries a camera watermark fingerprint."><ShieldCheck size={13} className="mt-0.5 shrink-0" aria-hidden="true" /> Camera watermark</p>}
      </li>)}
    </ul>}
  </section>;
}

export function PhotoAudit({ photo }) {
  const { capture_source: source, gps_precision_flag: gps, gps_accuracy_m: accuracy, timestamp_flag: timestamp, sha256_hash: hash } = photo;
  const precision = gps === 'manual_pin' ? 'Manual Pin' : gps === 'high' ? 'High GPS' : gps === 'coarse' ? 'Coarse GPS' : null;
  const flags = [
    source === 'live_camera' ? 'Live Camera' : source === 'gallery_upload' ? 'Gallery Upload' : null,
    precision && precision + (gps !== 'manual_pin' && accuracy != null ? ' ±' + Math.round(accuracy) + ' m' : ''),
    timestamp === 'delayed_or_offline' ? 'Delayed / Offline Upload' : timestamp === 'clock_skew' ? 'Device Clock Skew' : null,
  ].filter(Boolean);
  return <><p className="break-all text-xs">Report tracking ID <code>{photo.report_id ?? photo.id}</code></p>{!!flags.length && <p className="flex flex-wrap gap-1">{flags.map((flag) =>
    <span key={flag} className="rounded-full bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">{flag}</span>)}</p>}
    {hash && <p className="break-all font-mono text-[11px] text-slate-600" title={hash}>SHA-256 {hash.slice(0, 12)}…</p>}</>;
}

function PhotoButton({ photo, index, onOpen, compact }) {
  const [failed, setFailed] = useState(false);
  const caption = formatDefect(photo);
  return <button type="button" data-photo-id={photo.id} onClick={() => onOpen(photo.id)}
    aria-label={'Open citizen photo ' + (index + 1) + ' · ' + caption}
    className={'block w-full overflow-hidden bg-slate-100 dark:bg-slate-800 ' + (compact ? 'rounded-xl' : 'rounded-2xl')}>
    {failed ? <span className="grid aspect-[4/3] place-content-center px-1 text-xs text-slate-600">Photo unavailable</span>
      : <img src={photo.photo_url} alt={caption} loading={compact ? 'eager' : 'lazy'} decoding="async" onError={() => setFailed(true)}
        className="aspect-[4/3] w-full object-cover" />}
  </button>;
}
