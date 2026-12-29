import { useEffect, useRef, useState } from 'react';
import { Camera, Crosshair, ImagePlus, MapPin, X } from 'lucide-react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { GlowButton } from '../ui/GlowButton.jsx';
import { api } from '../../lib/citizenApi.js';
import { preparePhoto } from './complaintPhotos.js';

const words = {
  en: { heading: 'Report road damage', gps: 'Use current GPS', pin: 'Drop a pin', region: 'Find a region', regions: 'Choose a region',
    location: 'Location', photo: 'Take photo', attach: 'Attach photos', shot: 'Capture photo', remove: 'Remove photo',
    note: 'Street, landmark, or description', submit: 'Submit report', cancel: 'Close', done: 'Done',
    badGps: 'GPS is unavailable. Choose a region or drop a pin.', photoLimit: 'Attach up to five photos.',
    failed: 'Could not prepare the photo.', needLocation: 'Select a location on the map or use GPS.', loading: 'Finding your location…',
    mapHelp: 'Zoom in and tap the damaged spot. You can also enter its coordinates.',
    outside: 'Outside imported regions. You can still submit this report.', pending: 'Address lookup pending.',
    defect: 'Road defect', elevation: 'Elevation', latitude: 'Latitude', longitude: 'Longitude', apply: 'Set coordinates' },
  kn: { heading: 'ರಸ್ತೆ ಹಾನಿ ವರದಿ ಮಾಡಿ', gps: 'ಪ್ರಸ್ತುತ GPS ಬಳಸಿ', pin: 'ನಕ್ಷೆಯಲ್ಲಿ ಗುರುತಿಸಿ', region: 'ಪ್ರದೇಶ ಹುಡುಕಿ', regions: 'ಪ್ರದೇಶ ಆಯ್ಕೆಮಾಡಿ',
    location: 'ಸ್ಥಳ', photo: 'ಫೋಟೋ ತೆಗೆಯಿರಿ', attach: 'ಫೋಟೋಗಳನ್ನು ಸೇರಿಸಿ', shot: 'ಫೋಟೋ ಸೆರೆಹಿಡಿಯಿರಿ', remove: 'ಫೋಟೋ ತೆಗೆದುಹಾಕಿ',
    note: 'ರಸ್ತೆ, ಹೆಗ್ಗುರುತು ಅಥವಾ ವಿವರಣೆ', submit: 'ವರದಿ ಸಲ್ಲಿಸಿ', cancel: 'ಮುಚ್ಚಿ', done: 'ಮುಗಿದಿದೆ',
    badGps: 'GPS ಲಭ್ಯವಿಲ್ಲ. ಪ್ರದೇಶ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ನಕ್ಷೆಯಲ್ಲಿ ಗುರುತಿಸಿ.', photoLimit: 'ಐದರವರೆಗೆ ಫೋಟೋಗಳನ್ನು ಸೇರಿಸಿ.',
    failed: 'ಫೋಟೋ ಸಿದ್ಧಪಡಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.', needLocation: 'ನಕ್ಷೆಯಲ್ಲಿ ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ GPS ಬಳಸಿ.', loading: 'ಸ್ಥಳ ಹುಡುಕಲಾಗುತ್ತಿದೆ…',
    mapHelp: 'ನಕ್ಷೆಯನ್ನು ಹಿಗ್ಗಿಸಿ ಹಾನಿಯಾದ ಸ್ಥಳವನ್ನು ಗುರುತಿಸಿ. ನಿರ್ದೇಶಾಂಕಗಳನ್ನೂ ನಮೂದಿಸಬಹುದು.',
    outside: 'ಈ ಪ್ರದೇಶದ ಗಡಿಗಳು ಲಭ್ಯವಿಲ್ಲ. ಆದರೂ ವರದಿ ಸಲ್ಲಿಸಬಹುದು.', pending: 'ವಿಳಾಸದ ಪರಿಶೀಲನೆ ಬಾಕಿಯಿದೆ.',
    defect: 'ರಸ್ತೆ ಹಾನಿಯ ವಿಧ', elevation: 'ರಸ್ತೆಯ ಮಟ್ಟ', latitude: 'ಅಕ್ಷಾಂಶ', longitude: 'ರೇಖಾಂಶ', apply: 'ನಿರ್ದೇಶಾಂಕ ಆಯ್ಕೆಮಾಡಿ' },
};
const inputStyle = 'w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const defects = ['pothole', 'alligator_cracking', 'edge_break', 'waterlogging'];
const elevationTypes = ['ground', 'flyover', 'underpass'];

export function ComplaintModal({ language, t, onClose, onSubmit, resolveAddress }) {
  const copy = words[language];
  const dialog = useRef(null);
  const video = useRef(null);
  const device = useRef(null);
  const active = useRef(false);
  const draftId = useRef(crypto.randomUUID());
  const [location, setLocation] = useState(null);
  const [address, setAddress] = useState(null);
  const [manual, setManual] = useState(false);
  const [center, setCenter] = useState(null);
  const [coordinates, setCoordinates] = useState({ lat: '', lng: '' });
  const [query, setQuery] = useState('');
  const [regions, setRegions] = useState([]);
  const [regionError, setRegionError] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [stream, setStream] = useState(null);
  const [description, setDescription] = useState('');
  const [defect, setDefect] = useState('pothole');
  const [elevation, setElevation] = useState('ground');
  const [gpsBusy, setGpsBusy] = useState(false);
  const [busy, setBusy] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const modal = dialog.current;
    active.current = true;
    modal.showModal();
    return () => {
      active.current = false;
      modal.close();
      device.current?.getTracks().forEach((track) => track.stop());
      device.current = null;
    };
  }, []);
  useEffect(() => { if (stream && video.current) video.current.srcObject = stream; }, [stream]);
  useEffect(() => {
    if (!manual || !navigator.onLine) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api('/regions?limit=100&q=' + encodeURIComponent(query), { signal: controller.signal })
        .then((result) => { setRegions(result); setRegionError(false); })
        .catch(() => { if (!controller.signal.aborted) setRegionError(true); });
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [manual, query]);
  useEffect(() => {
    if (!location || !navigator.onLine) return;
    const controller = new AbortController();
    resolveAddress(location, controller.signal).then((result) => {
      if (!controller.signal.aborted) setAddress(result);
    }).catch(() => {});
    return () => controller.abort();
  }, [location, resolveAddress]);

  function pick(lat, lng, source = 'manual_pin', accuracy) {
    setLocation({ lat, lng, location_source: source, gps_accuracy_m: accuracy });
    setCoordinates({ lat: lat.toFixed(6), lng: lng.toFixed(6) });
    setAddress(null);
    setError('');
  }

  function gps() {
    if (!navigator.geolocation) return setError(copy.badGps);
    setGpsBusy(true);
    setError('');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!active.current) return;
      setGpsBusy(false);
      pick(coords.latitude, coords.longitude, 'gps', coords.accuracy);
      setCenter([coords.latitude, coords.longitude]);
    }, () => { if (active.current) { setGpsBusy(false); setError(copy.badGps); } }, { enableHighAccuracy: true, timeout: 12000 });
  }

  function stopCamera() {
    device.current?.getTracks().forEach((track) => track.stop());
    device.current = null;
    setStream(null);
  }

  async function startCamera() {
    setBusy('camera');
    setError('');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!active.current) { media.getTracks().forEach((track) => track.stop()); return; }
      device.current = media;
      setStream(media);
    } catch { if (active.current) setError(copy.failed); }
    finally { if (active.current) setBusy(''); }
  }

  async function addPhotos(items, source) {
    if (!items.length) return;
    if (items.length + photos.length > 5) return setError(copy.photoLimit);
    setBusy('photo');
    setError('');
    try {
      const next = [];
      for (const item of items) {
        if (item instanceof Blob && !['image/jpeg', 'image/png', 'image/webp'].includes(item.type)) {
          throw new Error('Choose JPEG, PNG, or WebP photos.');
        }
        const prepared = await preparePhoto(item, source);
        if (![...photos, ...next].some((photo) => photo.sha256_hash === prepared.sha256_hash)) next.push(prepared);
      }
      if (active.current) {
        setPhotos([...photos, ...next]);
        if (source === 'live_camera') stopCamera();
      }
    } catch (failure) { if (active.current) setError(failure.message || copy.failed); }
    finally { if (active.current) setBusy(''); }
  }

  async function submit(event) {
    event.preventDefault();
    if (!location) return setError(copy.needLocation);
    if (!photos.length) return setError(copy.photoLimit);
    setBusy('submit');
    setError('');
    try {
      const result = await onSubmit({ ...location, id: draftId.current, description, photos, defect_type: defect, elevation_type: elevation });
      if (active.current) { setReceipt(result); stopCamera(); }
    } catch (failure) { if (active.current) setError(t[failure.messageKey] || failure.message); }
    finally { if (active.current) setBusy(''); }
  }

  function setPin() {
    const { lat, lng } = coordinates;
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (!lat.trim() || !lng.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)
      || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (!latitude && !longitude)) return setError(copy.needLocation);
    pick(latitude, longitude);
    setCenter([latitude, longitude]);
  }

  function pickRegion(id) {
    const region = regions.find((item) => String(item.id) === id);
    if (region?.centroid) {
      pick(...region.centroid);
      setCenter(region.centroid);
    }
  }

  return <dialog ref={dialog} aria-labelledby="complaint-title"
    onCancel={(event) => { event.preventDefault(); if (busy !== 'submit') onClose(); }}
    className="glass-panel fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-3xl p-4 text-ink backdrop:bg-slate-950/65 sm:p-6">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 id="complaint-title" className="text-xl font-bold">{copy.heading}</h2>
      <button type="button" aria-label={copy.cancel} onClick={onClose} disabled={busy === 'submit'} className="frosted-chrome grid size-11 shrink-0 place-items-center rounded-full"><X size={19} /></button>
    </div>
    {receipt ? <div className="space-y-4">
      <p className="rounded-2xl bg-emerald-100 p-4 font-semibold text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200" role="status">{t[receipt.title]}</p>
      <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-4">
        <Photo photo={photos[0]} label={copy.photo} />
        <div className="space-y-1">
          <p className="font-bold">{receipt.report?.road_name || address?.road_name || description || (language === 'kn' ? 'ರಸ್ತೆ ಹೆಸರು ಲಭ್ಯವಿಲ್ಲ' : 'Street name unavailable')}</p>
          <p>{receipt.report?.region_name || receipt.report?.ward_name || address?.region_name || (language === 'kn' ? 'ವಾರ್ಡ್ ಗುರುತಿಸಲಾಗಿಲ್ಲ' : 'Ward unassigned')}</p>
        </div>
      </div>
      <div><p className="eyebrow">{language === 'kn' ? 'ವರದಿ ಸಂಖ್ಯೆ' : 'Report tracking ID'}</p>
        <code className="select-all break-all text-sm">{receipt.report?.id || draftId.current}</code></div>
      <p className="text-sm">{receipt.title === 'queued' ? t.queuedMessage : receipt.cluster?.status === 'pending_review'
        ? (language === 'kn' ? 'ಮುಂದೆ ವಾರ್ಡ್ ಎಂಜಿನಿಯರ್ ಈ ಸ್ಥಳದ ವರದಿಗಳನ್ನು ಪರಿಶೀಲಿಸುತ್ತಾರೆ.' : 'Next, the ward engineer reviews the reports for this location.')
        : (language === 'kn' ? 'ದುರಸ್ತಿ ಪ್ರಗತಿಯನ್ನು ಸಾರ್ವಜನಿಕ ಲೆಡ್ಜರ್‌ನಲ್ಲಿ ನೋಡಿ.' : 'Follow this repair in the public ledger for its next update.')}</p>
      {receipt.cluster?.id && <a className="block text-sm font-semibold underline" href={'/govt?cluster=' + encodeURIComponent(receipt.cluster.id)}>
        {language === 'kn' ? 'ಅಧಿಕಾರಿ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ನಲ್ಲಿ ಸ್ಥಳವನ್ನು ತೆರೆಯಿರಿ' : 'Open location in officer dashboard'}</a>}
      <GlowButton onClick={onClose}>{copy.done}</GlowButton>
    </div> : <form className="space-y-5" onSubmit={submit}>
      <fieldset disabled={!!busy} className="min-w-0 space-y-3">
        <legend className="eyebrow mb-2">{copy.location}</legend>
        <div className="flex flex-wrap gap-2">
          <GlowButton variant="secondary" onClick={gps} disabled={gpsBusy} loading={gpsBusy}><Crosshair size={16} />{copy.gps}</GlowButton>
          <GlowButton variant="secondary" aria-expanded={manual} onClick={() => setManual(!manual)}><MapPin size={16} />{copy.pin}</GlowButton>
        </div>
        {gpsBusy && <p role="status" className="text-sm">{copy.loading}</p>}
        {location && <p className="text-sm text-slate-600">
          <span className="font-mono tabular-nums">{location.lat.toFixed(5)}, {location.lng.toFixed(5)}{location.gps_accuracy_m != null && ' ±' + Math.round(location.gps_accuracy_m) + ' m'}</span>
          {address?.region_name && ' · ' + address.region_name}{address?.road_name && ' · ' + address.road_name}
          {address?.region_status === 'unmapped_region' && <span className="block">{copy.outside}</span>}
          {address?.address_status === 'pending' && <span className="block">{copy.pending}</span>}
        </p>}
        {manual && <div className="space-y-2">
          <label className="block text-xs font-semibold">{copy.region}<input value={query} maxLength={160} className={inputStyle} onChange={(event) => setQuery(event.target.value)} /></label>
          {!!regions.length && <select className={inputStyle} aria-label={copy.regions} value="" onChange={(event) => pickRegion(event.target.value)}>
            <option value="">{copy.regions}</option>
            {regions.map((region) => <option key={region.id} value={region.id}>{region.name}{region.zone_or_corp ? ' · ' + region.zone_or_corp : ''}</option>)}
          </select>}
          {regionError && <p className="text-xs text-slate-600">Region search is unavailable. You can still use the map or coordinates.</p>}
          <p className="text-xs text-slate-600">{copy.mapHelp}</p>
          <div className="isolate overflow-hidden rounded-2xl">
            <MapContainer center={center ?? [0, 0]} zoom={center ? 17 : 2} className="h-60 w-full" worldCopyJump>
              <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> &copy; CARTO'
                url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png" />
              <PinMap point={location} center={center} onPick={pick} />
            </MapContainer>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {['lat', 'lng'].map((key) => <label key={key} className="min-w-0 text-xs font-semibold">{copy[key === 'lat' ? 'latitude' : 'longitude']}
              <input className={inputStyle + ' font-mono tabular-nums'} inputMode="decimal" value={coordinates[key]}
                onChange={(event) => setCoordinates({ ...coordinates, [key]: event.target.value })} />
            </label>)}
          </div>
          <GlowButton variant="secondary" onClick={setPin}>{copy.apply}</GlowButton>
        </div>}
        <p className="text-xs text-slate-500"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></p>
      </fieldset>

      <fieldset disabled={!!busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-xs font-semibold">{copy.defect}
          <select value={defect} onChange={(event) => setDefect(event.target.value)} className={inputStyle}>
            {defects.map((type) => <option key={type} value={type}>{t.defects[type]}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold">{copy.elevation}
          <select value={elevation} onChange={(event) => setElevation(event.target.value)} className={inputStyle}>
            {elevationTypes.map((type) => <option key={type} value={type}>{t.elevations[type]}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold sm:col-span-2">{copy.note}
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} rows={2} className={inputStyle} />
        </label>
      </fieldset>

      <fieldset disabled={!!busy} className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <GlowButton variant="secondary" onClick={startCamera} disabled={gpsBusy || !!stream || photos.length >= 5} loading={busy === 'camera'}><Camera size={16} />{copy.photo}</GlowButton>
          <label className="frosted-chrome inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-semibold focus-within:ring-2 focus-within:ring-blue-500">
            <ImagePlus size={16} />{copy.attach}
            <input className="sr-only" type="file" aria-label={copy.attach} accept="image/jpeg,image/png,image/webp" multiple disabled={photos.length >= 5}
              onChange={(event) => { addPhotos(Array.from(event.target.files), 'gallery_upload'); event.target.value = ''; }} />
          </label>
          <span className="font-mono text-xs tabular-nums">{photos.length}/5</span>
        </div>
        {stream && <div className="space-y-2">
          <video ref={video} autoPlay muted playsInline className="max-h-64 w-full rounded-2xl bg-black object-contain" />
          <div className="flex flex-wrap gap-2">
            <GlowButton onClick={() => addPhotos([video.current], 'live_camera')}>{copy.shot}</GlowButton>
            <GlowButton variant="ghost" onClick={stopCamera}>{copy.cancel}</GlowButton>
          </div>
        </div>}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {photos.map((photo, index) => <Photo key={photo.sha256_hash} photo={photo} label={copy.remove + ' ' + (index + 1)}
            remove={() => setPhotos(photos.filter((item) => item !== photo))} />)}
        </div>
      </fieldset>
      {error && <p role="alert" className="rounded-xl bg-rose-100 p-3 text-sm text-rose-900 dark:bg-rose-500/15 dark:text-rose-200">{error}</p>}
      <GlowButton type="submit" loading={busy === 'submit'} disabled={!!busy}>{copy.submit}</GlowButton>
    </form>}
  </dialog>;
}

function PinMap({ center, point, onPick }) {
  const map = useMap();
  useEffect(() => { if (center) map.setView(center, 17); }, [center, map]);
  useMapEvents({ click: ({ latlng }) => onPick(latlng.lat, latlng.wrap().lng) });
  return point ? <Marker position={[point.lat, point.lng]} /> : null;
}

function Photo({ photo, label, remove }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo.blob]);
  return <div className="relative min-w-0">
    {url && <img src={url} alt={remove ? '' : label} className="aspect-square w-full rounded-xl object-cover" />}
    {remove && <button type="button" aria-label={label} onClick={remove} className="absolute right-0 top-0 grid size-10 place-items-center rounded-full bg-slate-950/75 text-white"><X size={17} /></button>}
  </div>;
}
