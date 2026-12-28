import { encodeUploadJpeg, jpegDataUrl, maxUploadImageEdge } from '../../lib/uploadJpeg.js';

export const demoCameraImage = '/images/citizen-street-camera.jpg';
export const demoAuditImage = '/images/citizen-warranty-camera.jpg';

const ist = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function captureClocks(now) {
  return { utc: now.toISOString().slice(11, 19), ist: ist.format(now) };
}

export async function watermarkCapture(source, { gps, bearing, elevation, simulated, preset, isAudit }) {
  const width = source.videoWidth || source.naturalWidth;
  const height = source.videoHeight || source.naturalHeight;
  if (!(width && height) || !crypto.subtle) throw new Error('Camera frame or secure hashing is unavailable');

  const canvas = document.createElement('canvas');
  canvas.width = Math.min(maxUploadImageEdge, Math.max(480, width));
  canvas.height = canvas.width * 3 / 4;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas unavailable');

  const cropWidth = Math.min(width, height * 4 / 3);
  const cropHeight = cropWidth * 3 / 4;
  context.drawImage(source, (width - cropWidth) / 2, (height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
  const timestamp = new Date();
  const capturedAt = timestamp.toISOString();
  const frame = await encodeUploadJpeg(canvas);
  const metadata = JSON.stringify({
    lat: gps.lat, lng: gps.lng, accuracy_m: gps.accuracy_m, gps_captured_at: gps.captured_at,
    bearing, elevation, capturedAt, simulated, preset,
  });
  const fingerprint = await crypto.subtle.digest('SHA-256', await new Blob([metadata, frame]).arrayBuffer());
  const hash = Array.from(new Uint8Array(fingerprint), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();

  const font = Math.round(canvas.width * 0.025);
  const padding = Math.round(canvas.width * 0.026);
  const band = padding * 2 + font * 3.7;
  context.fillStyle = '#0B0F19';
  context.fillRect(0, canvas.height - band, canvas.width, band);
  context.font = '600 ' + font + 'px monospace';
  context.textBaseline = 'top';
  let y = canvas.height - band + padding;
  const lines = [
    'WGS84 ' + gps.lat.toFixed(6) + ', ' + gps.lng.toFixed(6) + (Number.isFinite(gps.accuracy_m) ? ' ±' + Math.round(gps.accuracy_m) + 'm' : '') + '  |  ' + (bearing == null ? '—' : Math.round(bearing) % 360 + '°'),
    capturedAt.slice(0, 10) + ' ' + captureClocks(timestamp).utc + ' UTC  /  ' + captureClocks(timestamp).ist + ' IST',
    elevation.toUpperCase() + '  |  ' + hash + (simulated || preset ? '  |  DEMO' : ''),
  ];
  for (const [index, line] of lines.entries()) {
    context.fillStyle = index === lines.length - 1 ? '#A7F3D0' : '#FFFFFF';
    context.fillText(line, padding, y, canvas.width - 2 * padding);
    y += font * 1.26;
  }
  return {
    hash,
    capture: {
      lat: gps.lat, lng: gps.lng, accuracy_m: gps.accuracy_m,
      camera_locked: true, capture_source: simulated ? 'simulation' : 'camera',
      ...(!isAudit && { watermark_hash: hash }), simulated, demo_location: Boolean(preset),
      captured_at: capturedAt, image_data_url: await jpegDataUrl(await encodeUploadJpeg(canvas)),
    },
  };
}
