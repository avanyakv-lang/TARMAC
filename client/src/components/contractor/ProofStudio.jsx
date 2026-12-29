import { EvidenceImage } from '../EvidenceImage.jsx';
import { useEffect, useRef, useState } from 'react';
import { Camera, ChevronsLeftRight, MapPin } from 'lucide-react';
import { contractorRequest } from '../../lib/contractorApi.js';
import { captureUploadFrame, jpegDataUrl, resizeUploadPhoto } from '../../lib/uploadJpeg.js';
import { useCaptureDevice } from '../citizen/useCaptureDevice.js';
import { GlowButton } from '../ui/GlowButton.jsx';

const stages = ['before', 'after'];

export function ProofComparison({ before, after, verification }) {
  const [position, setPosition] = useState(50);
  const activePointer = useRef(null);

  function move(event) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setPosition(Math.min(100, Math.max(0, Math.round(100 * (event.clientX - left) / width))));
  }
  const score = verification?.bg_match_confidence;
  const fraud = verification?.fraud_alert || score < 55;
  const matched = score > 75 && !fraud && !verification?.spam_filtered && !verification?.defects_remaining?.length;
  return <div className="space-y-2">
    {before && after && <>
      <div className="relative aspect-[16/10] w-full cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-2xl bg-slate-900"
        onPointerDown={(event) => {
          if (event.button !== 0 || activePointer.current !== null) return;
          activePointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          move(event);
        }}
        onPointerMove={(event) => {
          if (activePointer.current === event.pointerId) move(event);
        }}
        onPointerUp={(event) => {
          if (activePointer.current !== event.pointerId) return;
          move(event);
          activePointer.current = null;
        }}
        onPointerCancel={(event) => {
          if (activePointer.current === event.pointerId) activePointer.current = null;
        }}>
        <EvidenceImage draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-contain" src={after} alt="After repair" />
        <EvidenceImage draggable={false} className="pointer-events-none absolute inset-0 h-full w-full bg-slate-900 object-contain" src={before} alt="Before repair" style={{ clipPath: 'inset(0 ' + (100 - position) + '% 0 0)' }} />
        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-white/95 px-2 py-1 text-xs font-bold">Before</span>
        <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-white/95 px-2 py-1 text-xs font-bold">After</span>
        <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-white proof-seam" style={{ left: position + '%' }}>
          <span className="absolute top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-ink shadow proof-handle"><ChevronsLeftRight size={17} aria-hidden="true" /></span>
        </span>
      </div>
      <input type="range" min={0} max={100} value={position} onChange={(event) => setPosition(Number(event.target.value))}
        aria-label="Before and after comparison" aria-valuetext={position + '% before'} className="w-full accent-blue-700" />
    </>}
    {Number.isFinite(score) && <div className="flex flex-wrap items-center gap-2" aria-live="polite">
      <span className={'rounded-full px-3 py-1 text-xs font-bold ' + (fraud ? 'bg-rose-100 text-rose-900' : matched ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900')}>
        Background Match Confidence · <span className="font-mono">{score}%</span> · {fraud ? 'Fraud flag' : matched ? 'Verified' : 'Proof did not pass'}
      </span>
      {verification.defects_remaining && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{verification.defects_remaining.length} remaining defects{verification.defects_remaining.length > 0 && ' · ' + verification.defects_remaining.join(', ').replaceAll('_', ' ')}</span>}
      {verification.verification_source && <span className="font-mono text-[11px] text-slate-600">{verification.verification_source}</span>}
      {fraud && typeof verification.fraud_alert === 'string' && <p className="w-full text-xs font-semibold text-rose-800">{verification.fraud_alert}</p>}
    </div>}
  </div>;
}

export function ProofStudio({ session, job, demoMode, close, onSaved }) {
  const dialog = useRef(null);
  const video = useRef(null);
  const device = useCaptureDevice();
  const [mode, setMode] = useState('camera');
  const [pair, setPair] = useState({});
  const [uploadGps, setUploadGps] = useState(null);
  const [gpsPending, setGpsPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [verification, setVerification] = useState(null);
  const [saved, setSaved] = useState(false);
  const before = usePreview(pair.before);
  const after = usePreview(pair.after);
  const gps = mode === 'camera' ? device.gps : uploadGps;

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (video.current) video.current.srcObject = device.stream;
  }, [device.stream, mode]);

  function selectMode(next) {
    if (next === mode) return;
    device.release();
    setPair({});
    setVerification(null);
    setError('');
    setMode(next);
  }

  function uploadLocation() {
    setError('');
    setGpsPending(true);
    if (!navigator.geolocation) {
      setGpsPending(false);
      setError('Device location is unavailable.');
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setGpsPending(false);
      if (coords.accuracy > 60) { setError('Location accuracy must be within 60 m. Try again near the work site.'); return; }
      setUploadGps({ lat: coords.latitude, lng: coords.longitude, accuracy_m: coords.accuracy });
    }, () => {
      setGpsPending(false);
      setError('Device location is unavailable.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 });
  }

  async function photograph(stage) {
    const frame = video.current;
    if (!frame?.videoWidth || !device.gps || device.gps.accuracy_m > 60) {
      setError('Wait for the live camera and a GPS fix within 60 m accuracy.');
      return;
    }
    const capture = { ...device.gps, captured_at: new Date().toISOString(), camera_locked: true };
    setBusy(true);
    setError('');
    setVerification(null);
    try {
      const image = await captureUploadFrame(frame, frame.videoWidth, frame.videoHeight);
      const imageDataUrl = await jpegDataUrl(image);
      setPair((current) => ({ ...current, [stage]: { ...capture, image_data_url: imageDataUrl } }));
    } catch {
      setError('Could not prepare the camera photo. Try capturing it again.');
    } finally { setBusy(false); }
  }

  function chooseFile(stage, file) {
    if (!file) {
      setPair((current) => ({ ...current, [stage]: undefined }));
      setVerification(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPair((current) => ({ ...current, [stage]: undefined }));
      setVerification(null);
      setError('Use a JPEG, PNG, or WebP file.');
      return;
    }
    setPair((current) => ({ ...current, [stage]: { file, captured_at: new Date().toISOString() } }));
    setError('');
    setVerification(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (!pair.before || !pair.after || (mode === 'upload' && !uploadGps) || busy) return;
    if (pair.before.captured_at >= pair.after.captured_at) {
      setError('Set the before photo first, then capture or select the after photo again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let body = pair;
      if (mode === 'upload') {
        const images = await Promise.all(stages.map((stage) => resizeUploadPhoto(pair[stage].file)));
        body = new FormData();
        stages.forEach((stage, index) => {
          body.append(stage, JSON.stringify({ ...uploadGps, captured_at: pair[stage].captured_at, capture_source: 'upload' }));
          body.append(stage + '_image', images[index], stage + '.jpg');
        });
      }
      const result = await contractorRequest(session, '/tenders/' + job.tender.id + '/submit-proof', { body, timeout: 25000 });
      setVerification(result.verification);
      setSaved(true);
      device.suspendCamera();
      onSaved();
    } catch (failure) {
      setVerification(failure.details?.bg_match_confidence != null ? failure.details : null);
      setError(failure.message);
    } finally { setBusy(false); }
  }

  return <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }} aria-labelledby="proof-title"
    className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-auto rounded-3xl bg-white p-5 text-ink shadow-xl backdrop:bg-slate-900/30">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="proof-title" className="text-xl font-bold">Before / after proof studio</h2><GlowButton variant="secondary" disabled={busy} onClick={close}>Close</GlowButton></div>
    <p className="mt-1 text-sm text-slate-600">{job.road_name || job.tender.title}</p>
    <form onSubmit={submit} className="mt-4 space-y-4">
      {!saved && <>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Proof method">
          <GlowButton variant={mode === 'camera' ? 'primary' : 'secondary'} disabled={busy} aria-pressed={mode === 'camera'} onClick={() => selectMode('camera')}>Live camera</GlowButton>
          <GlowButton variant={mode === 'upload' ? 'primary' : 'secondary'} disabled={busy} aria-pressed={mode === 'upload'} onClick={() => selectMode('upload')}>Upload photos</GlowButton>
        </div>
        {mode === 'camera' ? <>
          <p className="text-sm text-slate-600">Capture each photo on site. Both GPS fixes must be within 60 m of the job.</p>
          {device.stream ? <video ref={video} autoPlay playsInline muted className="aspect-video w-full rounded-xl bg-slate-900 object-cover" />
            : <GlowButton variant="secondary" disabled={busy} loading={device.camera === 'pending'} onClick={() => device.open()}><Camera size={16} aria-hidden="true" /> Open Live Camera</GlowButton>}
          {['unavailable', 'insecure'].includes(device.camera) && <p className="text-sm text-rose-800">Camera unavailable. You can use multipart photo upload.</p>}
          {device.gpsError && <p className="text-sm text-rose-800">GPS unavailable. Check your browser’s location permission.</p>}
          {device.stream && <div className="flex flex-wrap gap-2">
            {stages.map((stage) => <GlowButton key={stage} variant="secondary" disabled={busy || !device.gps || device.gps.accuracy_m > 60} onClick={() => photograph(stage)}>Capture {stage}</GlowButton>)}
          </div>}
        </> : <>
          <p className="text-sm text-slate-600">Choose the before photo first. Multipart uploads use the selected site location and photo selection times.</p>
          <div className="flex flex-wrap gap-2">
            <GlowButton variant="secondary" disabled={busy} loading={gpsPending} onClick={uploadLocation}><MapPin size={16} aria-hidden="true" /> Use device location</GlowButton>
            {demoMode && <GlowButton variant="ghost" disabled={busy || gpsPending} onClick={() => { setError(''); setUploadGps({ lat: job.center_lat, lng: job.center_lng, demo_location: true }); }}>Use job location for demo</GlowButton>}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {stages.map((stage) => <label key={stage} className="min-w-0 rounded-xl bg-slate-50 p-3 text-sm font-bold capitalize">{stage} photo
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => chooseFile(stage, event.target.files[0])}
                className="mt-2 block w-full text-xs font-normal file:mr-2 file:rounded-full file:border-0 file:bg-blue-100 file:px-3 file:py-1.5 file:font-bold file:text-blue-900" />
            </label>)}
          </div>
        </>}
        {gps && <p className="font-mono text-xs text-slate-600">{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}{gps.demo_location ? ' · Demo job coordinates' : ' · GPS fix'}</p>}
      </>}
      {before && !after && <p className="text-sm font-semibold text-blue-800">Before photo ready. Add the after photo to compare.</p>}
      {after && !before && <p className="text-sm font-semibold text-blue-800">After photo ready. Select the before photo, then select the after photo again.</p>}
      <ProofComparison before={before} after={after} verification={verification} />
      {error && <p role="alert" className="text-sm font-semibold text-rose-800">{error}</p>}
      {saved ? <p role="status" className="rounded-2xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900">Proof verified · Pending Ward Engineer approval</p> :
        <GlowButton type="submit" loading={busy} disabled={!pair.before || !pair.after || (mode === 'upload' && !uploadGps)}>Verify and submit proof</GlowButton>}
    </form>
  </dialog>;
}

function usePreview(capture) {
  const file = capture?.file;
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return capture?.image_data_url ?? preview;
}
