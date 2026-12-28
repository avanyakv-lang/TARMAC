import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Crosshair, Focus, HeartPulse, RotateCcw, ShieldCheck, Video, X } from 'lucide-react';
import { GlowButton } from '../ui/GlowButton.jsx';
import { cn } from '../../lib/cn.js';
import { api } from '../../lib/citizenApi.js';
import { priorityLevels } from '../../i18n/translations.js';
import { captureClocks, demoAuditImage, demoCameraImage, watermarkCapture } from './watermarkCapture.js';

const presets = {
  Koramangala: { lat: 12.93542, lng: 77.62556 },
  Indiranagar: { lat: 12.97867, lng: 77.64074 },
  'HSR Layout': { lat: 12.91063, lng: 77.64576 },
  Whitefield: { lat: 12.98275, lng: 77.72872 },
};

const demoMode = import.meta.env.VITE_DEMO_MODE === 'true';

export function LiveCaptureModal({ device, target, t, onClose, onSubmit }) {
  const dialog = useRef(null);
  const video = useRef(null);
  const demoFrame = useRef(null);
  const frame = useRef(null);
  const mounted = useRef(false);
  const [simulated, setSimulated] = useState(false);
  const [preset, setPreset] = useState('');
  const [viewReady, setViewReady] = useState(false);
  const [demoReady, setDemoReady] = useState(false);
  const [elevation, setElevation] = useState(target?.elevation_type ?? 'ground');
  const [defect, setDefect] = useState('pothole');
  const [severity, setSeverity] = useState('medium');
  const [area, setArea] = useState('1');
  const [photo, setPhoto] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [nearby, setNearby] = useState({ items: [], loading: false, failed: false });
  const [selectedClusterId, setSelectedClusterId] = useState(null);
  const [forceNewCluster, setForceNewCluster] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState(null);
  const isAudit = Boolean(target);

  const gps = preset
    ? preset === 'repair' ? { lat: target.center_lat, lng: target.center_lng } : presets[preset]
    : device.gps;
  const gpsWeak = !preset && device.gps?.accuracy_m > 60;
  const locked = simulated ? demoReady : viewReady && Boolean(device.stream);
  const alert = issue ? t[issue] : null;

  useEffect(() => {
    const node = dialog.current;
    const previous = document.activeElement;
    const style = document.documentElement.style;
    const overflow = style.overflow;
    mounted.current = true;
    node.showModal();
    style.overflow = 'hidden';
    return () => {
      mounted.current = false;
      node.close();
      style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (isAudit || !gps || !Number.isFinite(gps.accuracy_m) || gps.accuracy_m > 60) {
      setNearby({ items: [], loading: false, failed: false });
      return undefined;
    }
    if (!navigator.onLine) {
      setNearby({ items: [], loading: false, failed: true });
      return undefined;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({
      lat: String(gps.lat), lng: String(gps.lng), elevation_type: elevation,
    });
    setNearby({ items: [], loading: true, failed: false });
    api('/clusters/nearby?' + query, { signal: controller.signal })
      .then((items) => {
        if (!Array.isArray(items)) throw new Error('Invalid nearby ticket response');
        if (!controller.signal.aborted) setNearby({ items, loading: false, failed: false });
      }).catch(() => {
        if (!controller.signal.aborted) setNearby({ items: [], loading: false, failed: true });
      });
    return () => controller.abort();
  }, [isAudit, gps?.lat, gps?.lng, gps?.accuracy_m, gps?.captured_at, elevation]);

  useEffect(() => {
    if (!video.current) return;
    video.current.srcObject = simulated ? null : device.stream;
    if (!simulated && device.stream) {
      video.current.play()?.catch(() => {
        if (mounted.current) setIssue('cameraPlayback');
      });
    }
  }, [simulated, device.stream, photo]);

  async function takePhoto() {
    if (!locked || busy) return;
    setBusy(true);
    setIssue(null);
    try {
      const gpsAge = Date.now() - Date.parse(gps?.captured_at);
      const freshGps = gps && gpsAge >= 0 && gpsAge <= 15000
        && Number.isFinite(gps.accuracy_m) && gps.accuracy_m <= 60;
      const captureGps = preset ? gps : freshGps ? gps : await device.refreshGps();
      if (!preset && (!Number.isFinite(captureGps.accuracy_m) || captureGps.accuracy_m > 60)) {
        throw Object.assign(new Error('GPS accuracy exceeds the capture limit'), { code: 'GPS_ACCURACY' });
      }
      const bearing = device.bearing;
      const shot = await watermarkCapture(simulated ? demoFrame.current : video.current, {
        gps: captureGps, bearing, elevation, simulated, preset, isAudit,
      });
      if (mounted.current) {
        frame.current = {
          id: crypto.randomUUID(), elevation_type: elevation, defect_type: defect, severity,
          estimated_area_m2: Number(area), ...(bearing == null ? {} : { bearing }),
          target_cluster_id: selectedClusterId ?? undefined, force_new_cluster: forceNewCluster,
          capture: shot.capture,
        };
        setPhoto(shot);
      }
    } catch (error) {
      if (mounted.current) {
        setIssue(error.code === 'GPS_ACCURACY' ? 'gpsWeak'
          : error.code === 1 ? 'gpsPermission'
            : error.code === 2 || error.code === 3 ? 'gpsUnavailable' : 'captureIssue');
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setIssue(null);
    try {
      frame.current = {
        ...frame.current,
        target_cluster_id: selectedClusterId ?? undefined,
        force_new_cluster: forceNewCluster,
      };
      const result = await onSubmit(frame.current);
      if (mounted.current) setReceipt(result);
    } catch (error) {
      if (mounted.current) setIssue(error.messageKey ?? (isAudit ? 'auditIssue' : 'reportIssue'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function retryPlayback() {
    if (!video.current) return;
    try {
      await video.current.play();
      setViewReady(true);
      setIssue(null);
    } catch {
      setIssue('cameraPlayback');
    }
  }

  function toggleSimulation() {
    setIssue(null);
    setViewReady(false);
    setDemoReady(false);
    setSimulated(!simulated);
    if (!simulated) device.suspendCamera();
  }

  const cameraStatus = !simulated && (device.camera === 'unavailable' || device.camera === 'insecure')
    ? t[device.cameraError || (device.camera === 'insecure' ? 'cameraSecure' : 'cameraUnavailable')]
    : !simulated && device.camera === 'pending' ? t.cameraPending : null;

  return (
    <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); onClose(); }} aria-labelledby="camera-title"
      className="citizen-dialog fixed inset-0 m-auto max-h-[calc(100dvh-1.25rem)] w-[calc(100%-1.25rem)] max-w-2xl overflow-y-auto rounded-3xl border border-white bg-white p-0 text-ink shadow-2xl backdrop:bg-slate-900/30 backdrop:backdrop-blur-sm">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-100 bg-white/95 px-4 py-3 backdrop-blur-xl sm:px-6">
        <h2 id="camera-title" className="flex items-center gap-2 text-lg font-bold tracking-tight"><Camera size={19} className="shrink-0 text-blue-700" aria-hidden="true" />{isAudit ? t.auditCamera : t.captureHeading}</h2>
        <button type="button" onClick={onClose} aria-label={t.close} className="grid size-11 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"><X size={20} aria-hidden="true" /></button>
      </div>

      <div className="space-y-4 p-4 sm:p-6">
        <div className="relative isolate aspect-[4/3] overflow-hidden rounded-2xl bg-slate-200">
          {photo ? (
            <img src={photo.capture.image_data_url} alt={t.preview} className="absolute inset-0 size-full object-cover" />
          ) : (
            <>
              {simulated
                ? <img ref={demoFrame} src={isAudit ? demoAuditImage : demoCameraImage} onLoad={() => setDemoReady(true)} alt="" className="absolute inset-0 size-full object-cover" />
                : <video ref={video} autoPlay playsInline muted onPlaying={() => { setViewReady(true); setIssue(null); }} className="absolute inset-0 size-full object-cover" />}
              {!locked && <div className="absolute inset-0 grid place-items-center bg-slate-100 text-slate-500"><Focus size={44} strokeWidth={1.3} aria-hidden="true" /></div>}
              <Viewfinder active={locked} badge={t[simulated ? 'demoLocked' : locked ? 'cameraLocked' : 'cameraIdle']} />
            </>
          )}
          {receipt?.verification && <DetectionOverlay verification={receipt.verification} t={t} />}
        </div>

        {photo ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-600">
            <span className="min-w-0 break-all">{t.hash} <b className="font-mono text-ink">{photo.hash}</b></span>
            {receipt?.verification && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">
              {t.detectorEngines[receipt.verification.verification_source] ?? t.detectorLive}
            </span>}
          </div>
        ) : (
          <>
            {demoMode && <button type="button" aria-pressed={simulated} onClick={toggleSimulation}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-xs font-semibold text-slate-600 underline decoration-slate-400 underline-offset-4 hover:text-blue-800">
              <Video size={14} aria-hidden="true" />{simulated ? t.cameraRealLink : t.cameraTestLink}
            </button>}
            {cameraStatus && <p role="status" className="text-xs leading-5 text-slate-600">{cameraStatus}</p>}
            {!simulated && (device.camera === 'idle' || device.camera === 'unavailable') && <GlowButton variant="secondary" onClick={device.startCamera}>{t.openCamera}</GlowButton>}
            {issue === 'cameraPlayback' && <GlowButton variant="secondary" onClick={retryPlayback}>{t.retryCamera}</GlowButton>}
            <Telemetry gps={gps} gpsWeak={gpsWeak} device={device} preset={preset} t={t} />
            {simulated && <label className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
              {t.presets}
              <select value={preset} onChange={(event) => setPreset(event.target.value)} className="min-h-10 max-w-full rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-ink">
                <option value="">{t.deviceGps}</option>
                {isAudit && <option value="repair">{t.repairGps}</option>}
                {Object.keys(presets).map((name) => <option key={name} value={name}>{t.wards[name]}</option>)}
              </select>
            </label>}

            {!isAudit && <div className="space-y-3">
              <ChoiceChips title={t.elevation} options={t.elevations} value={elevation} setValue={setElevation} />
              <ChoiceChips title={t.defect} options={t.defects} value={defect} setValue={setDefect} />
              <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
                <ChoiceChips title={t.reportSeverity} options={Object.fromEntries(priorityLevels.map((value) => [value, t.status[value]]))} value={severity} setValue={setSeverity} />
                <label className="grid gap-1.5 text-xs font-semibold text-slate-700">
                  {t.size}
                  <input type="number" inputMode="decimal" min="0.01" max="1000000" step="0.01" value={area} onChange={(event) => setArea(event.target.value)}
                    className="min-h-10 w-24 rounded-full border border-slate-200 bg-white px-3 font-mono text-sm text-ink" />
                </label>
              </div>
            </div>}
          </>
        )}

        {!isAudit && gps && Number.isFinite(gps.accuracy_m) && gps.accuracy_m <= 60 && <NearbyRadar nearby={nearby} selectedClusterId={selectedClusterId}
          forceNewCluster={forceNewCluster} t={t}
          onConfirm={(id) => { setSelectedClusterId(id); setForceNewCluster(false); }}
          onDifferent={() => { setSelectedClusterId(null); setForceNewCluster(true); }} />}
        {alert && <p role="alert" className="rounded-2xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{alert}</p>}
        {receipt && <Receipt receipt={receipt} t={t} />}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          {receipt ? <GlowButton onClick={onClose}><Check size={17} aria-hidden="true" />{t.done}</GlowButton> : photo ? (
            <>
              <GlowButton variant="secondary" disabled={busy} onClick={() => { frame.current = null; setPhoto(null); setIssue(null); setViewReady(false); setDemoReady(false); }}>
                <RotateCcw size={15} aria-hidden="true" />{t.retake}
              </GlowButton>
              <GlowButton loading={busy} onClick={submit}>{busy ? t.processing : t[isAudit ? 'submitAudit' : 'submit']}</GlowButton>
            </>
          ) : (
            <GlowButton loading={busy} disabled={!locked || !Number.isFinite(Number(area)) || Number(area) < 0.01 || Number(area) > 1000000}
              onClick={takePhoto}><Camera size={18} aria-hidden="true" />{t.shutter}</GlowButton>
          )}
        </div>
      </div>
    </dialog>
  );
}

function NearbyRadar({ nearby, selectedClusterId, forceNewCluster, t, onConfirm, onDifferent }) {
  return <section aria-labelledby="nearby-heading" className="space-y-2 rounded-2xl border border-blue-100 bg-blue-50/70 p-3">
    <h3 id="nearby-heading" className="text-sm font-bold text-slate-900">{t.nearbyHeading}</h3>
    {nearby.loading && <p role="status" className="text-xs text-slate-600">{t.nearbyLoading}</p>}
    {nearby.failed && <p role="alert" className="text-xs font-semibold text-rose-800">{t.nearbyUnavailable}</p>}
    {!nearby.loading && !nearby.failed && nearby.items.length === 0 && <p className="text-xs text-slate-600">{t.noNearbyIssues}</p>}
    {nearby.items.map((item) => <article key={item.id} className="space-y-2 rounded-xl border border-white bg-white/90 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <strong>{item.road_name || item.neighborhood || item.ward_name || t.unmapped}</strong>
        <span className="font-mono">{item.distance_m} m · {item.priority}</span>
      </div>
      <p className="text-[11px] text-slate-600">
        {item.unique_citizen_count} {t.uniqueCitizens} · {item.report_count} {t.evidencePhotos} · {item.submission_count} {t.totalSubmissions}
      </p>
      <button type="button" aria-pressed={selectedClusterId === item.id} onClick={() => onConfirm(item.id)}
        className={cn('min-h-10 w-full rounded-xl px-3 py-2 text-left text-xs font-bold transition-colors',
          selectedClusterId === item.id ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-900 hover:bg-blue-200')}>
        {t.confirmIssue}
      </button>
    </article>)}
    {selectedClusterId && <p role="status" className="text-xs font-semibold text-blue-900">{t.selectedIssue}</p>}
    {forceNewCluster && <p role="status" className="text-xs font-semibold text-blue-900">{t.reportDifferentIssue}</p>}
    <button type="button" aria-pressed={forceNewCluster} onClick={onDifferent}
      className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100">
      {t.reportDifferentIssue}
    </button>
  </section>;
}

function Viewfinder({ active, badge }) {
  return <div className="pointer-events-none absolute inset-0">
    {['left-4 top-4 border-l-2 border-t-2 rounded-tl-xl', 'right-4 top-4 border-r-2 border-t-2 rounded-tr-xl',
      'left-4 bottom-4 border-l-2 border-b-2 rounded-bl-xl', 'right-4 bottom-4 border-r-2 border-b-2 rounded-br-xl'].map((box) => (
      <span key={box} className={cn('absolute size-7 border-white drop-shadow-[0_1px_4px_rgba(15,23,42,0.45)]', box)} aria-hidden="true" />
    ))}
    <span className={cn('absolute left-8 top-7 inline-flex max-w-[calc(100%-4rem)] items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 backdrop-blur-xl',
      active ? 'bg-emerald-50/95 text-emerald-800 ring-emerald-100' : 'bg-white/95 text-slate-700 ring-white')}>
      <ShieldCheck size={13} className="shrink-0" aria-hidden="true" />{badge}
    </span>
  </div>;
}

function Telemetry({ gps, gpsWeak, device, preset, t }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const times = captureClocks(now);
  return <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-slate-50/90 p-3 text-xs">
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 font-semibold text-slate-600"><Crosshair size={12} aria-hidden="true" />{preset ? t.demoGps : t.gps}</p>
      <p className="mt-1 font-mono text-[11px] font-semibold text-ink">{gps ? gps.lat.toFixed(6) + ', ' + gps.lng.toFixed(6) : device.gpsError ? t.gpsBlocked : t.gpsPending}</p>
      {Number.isFinite(gps?.accuracy_m) && <p className="mt-1 text-[10px] text-slate-600">±{Math.round(gps.accuracy_m)} m</p>}
    </div>
    <div><p className="font-semibold text-slate-600">{t.bearing}</p><p className="mt-1 font-mono font-semibold">{device.bearing == null ? '—' : Math.round(device.bearing) % 360 + '°'}</p></div>
    <span className="font-mono text-[10px] font-semibold text-slate-700">{times.utc} {t.utc} · {times.ist} {t.ist}</span>
    <span className={cn('inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-bold', device.gyro ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-slate-700')}>
      <HeartPulse size={12} aria-hidden="true" />{device.gyro ? t.gyro : t.gyroUnavailable}
    </span>
    {gpsWeak && <p className="col-span-2 font-semibold text-amber-900">{t.gpsWeak}</p>}
  </div>;
}

function ChoiceChips({ title, options, value, setValue }) {
  return <fieldset>
    <legend className="mb-1.5 text-xs font-semibold text-slate-700">{title}</legend>
    <div className="flex flex-wrap gap-1.5">
      {Object.entries(options).map(([key, label]) => <button key={key} type="button" aria-pressed={key === value} onClick={() => setValue(key)}
        className={cn('min-h-10 rounded-full border px-3 text-xs font-bold transition-colors', key === value
          ? 'border-blue-200 bg-blue-100 text-blue-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
        {label}
      </button>)}
    </div>
  </fieldset>;
}

function DetectionOverlay({ verification, t }) {
  return <div className="pointer-events-none absolute inset-0" aria-label={t.detector}>
    {verification.yolo_detections?.map(({ bbox: [x1, y1, x2, y2], label, confidence }, index) => (
      <div key={index} className="absolute rounded-md border-2 border-emerald-300 shadow-[0_0_0_1px_rgba(6,78,59,0.45)]"
        style={{ left: x1 * 100 + '%', top: y1 * 100 + '%', width: (x2 - x1) * 100 + '%', height: (y2 - y1) * 100 + '%' }}>
        <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-emerald-950 px-1.5 py-0.5 text-[10px] font-bold text-white">
          {t.defects[label]} <span className="font-mono">{Math.round(confidence * 100)}%</span>
        </span>
      </div>
    ))}
  </div>;
}

function Receipt({ receipt, t }) {
  const issue = receipt.issue;
  const warning = receipt.title === 'auditHeld' || issue?.kind === 'photo_duplicate';
  return <div role="status" className={cn('rounded-2xl p-3.5 text-sm font-semibold', warning ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800')}>
    <p>{t[receipt.title]}</p>
    {receipt.trust != null && <p className="mt-1 text-xs">{t.auditTrust(receipt.trust)}</p>}
    {issue && <div className="mt-2 space-y-1 text-xs">
      <p className="font-bold">{t[issue.kind === 'created' ? 'createOutcome' : issue.kind === 'merged' ? 'mergeOutcome' : issue.kind === 'photo_duplicate' ? 'duplicateOutcome' : 'alreadyLogged']}</p>
      {issue.ticket && <p>{t.ticketLabel}{issue.ticket} · {t.wardLabel}: {issue.ward || t.unmapped}</p>}
      {issue.kind === 'merged' && <>
        <p>{t.distanceLabel}: {issue.distance} m · {issue.escalated ? t.escalatedPriority : t.priority}: {issue.priority}</p>
        <p>{issue.citizens} {t.uniqueCitizens} · {issue.submissions} {t.totalSubmissions} · {issue.evidence} {t.evidencePhotos}</p>
      </>}
      {issue.kind === 'created' && <p>{t.wardLabel}: {issue.ward || t.unmapped}</p>}
      {issue.kind === 'photo_duplicate' && <p>{issue.reason}</p>}
    </div>}
  </div>;
}
