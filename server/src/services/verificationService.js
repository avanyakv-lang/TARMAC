import { createHash } from 'node:crypto';
import { haversineMeters } from '../utils/geo.js';
import { choice, HttpError, number, payload, requireThat } from '../utils/http.js';

const captureLabels = ['pothole', 'alligator_cracking', 'edge_break', 'waterlogging'];
const maxImageBytes = 3 * 1024 * 1024;
const liveAge = 15 * 60 * 1000;
const offlineReportAge = 7 * 24 * 60 * 60 * 1000;
const futureTolerance = 2 * 60 * 1000;
const maxProofDistanceMeters = 60;
export const minimumBackgroundConfidence = 80;

export function createVerificationService({
  demoMode,
  visionUrl = process.env.VISION_API_URL,
  visionKey = process.env.VISION_API_KEY,
  fetchImpl = globalThis.fetch,
  clock = () => new Date(),
} = {}) {
  async function inspect(mode, captures, extra = {}) {
    if (!visionUrl) {
      requireThat(demoMode, 503, 'Vision verification provider is not configured');
      const labels = mode === 'citizen' ? [extra.defect_type] : [];
      return {
        yolo_detections: labels.map((label) => ({ bbox: [0.26, 0.35, 0.73, 0.77], label, confidence: 0.91 })),
        spam_filtered: false,
        bg_match_confidence: mode === 'proof' ? 93 : null,
        defects_remaining: labels,
        fraud_alert: null,
        verification_source: 'demo',
      };
    }

    try {
      const response = await fetchImpl(visionUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(visionKey ? { Authorization: 'Bearer ' + visionKey } : {}),
        },
        body: JSON.stringify({ mode, captures, ...extra }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('Vision provider request failed');
      return inferenceResult(await response.json(), mode);
    } catch {
      throw new HttpError(503, 'Vision verification is temporarily unavailable');
    }
  }

  return {
    async verifyCitizen(input, defectType, { offlineQueued = false } = {}) {
      choice(defectType, 'defect_type', captureLabels);
      const capture = validateCapture(input, clock(), 'report', { maxAge: offlineQueued ? offlineReportAge : liveAge, allowDemo: demoMode });
      const verification = await inspect('citizen', [capture], { defect_type: defectType });
      return { capture, verification };
    },

    async verifyProof(beforeInput, afterInput, site, { simulateFraud = false } = {}) {
      const now = clock();
      const before = validateCapture(beforeInput, now, 'before', { site, allowDemo: demoMode });
      const after = validateCapture(afterInput, now, 'after', { site, allowDemo: demoMode });
      requireThat(Date.parse(after.captured_at) > Date.parse(before.captured_at), 422, 'After proof must be captured after before proof');
      requireThat(typeof simulateFraud === 'boolean', 400, 'simulateFraud must be boolean');
      requireThat(!simulateFraud || demoMode, 403, 'Fraud simulation is available in demo mode only');

      const reused = before.hash === after.hash;
      if (simulateFraud || reused) {
        return {
          before, after,
          verification: {
            yolo_detections: [], spam_filtered: reused,
            bg_match_confidence: reused ? 0 : 31,
            defects_remaining: [],
            fraud_alert: reused ? 'Before and after images are identical' : 'Landmark mismatch flagged in the demo',
            verification_source: simulateFraud ? 'demo' : 'capture_validation',
          },
        };
      }
      return { before, after, verification: await inspect('proof', [before, after]) };
    },

    async verifyWarranty(input, site) {
      const capture = validateCapture(input, clock(), 'warranty', { maxAge: liveAge, site, allowDemo: demoMode });
      return { capture, verification: await inspect('warranty', [capture]) };
    },
  };
}

function validateCapture(input, now, label, { maxAge = Infinity, site, allowDemo } = {}) {
  const value = payload(input);
  requireThat(allowDemo || (value.simulated !== true && value.demo_location !== true), 403, 'Simulated captures and locations require demo mode');
  requireThat(value.camera_locked === true || value.capture_source === 'camera', 400, label + ' requires a camera capture');
  const lat = number(value.lat, label + '.lat', { min: -90, max: 90 });
  const lng = number(value.lng, label + '.lng', { min: -180, max: 180 });
  if (value.accuracy_m !== undefined) number(value.accuracy_m, label + '.accuracy_m', { max: maxProofDistanceMeters });
  requireThat(typeof value.captured_at === 'string' && value.captured_at.includes('T'), 400, label + '.captured_at must be an ISO timestamp');
  const timestamp = Date.parse(value.captured_at);
  const age = now.getTime() - timestamp;
  requireThat(Number.isFinite(timestamp) && age >= -futureTolerance && age <= maxAge, 422, label + ' capture timestamp is outside its allowed window');
  if (site) {
    requireThat(haversineMeters(lat, lng, site.center_lat, site.center_lng) <= maxProofDistanceMeters,
      422, label + ' capture must be within 60 metres of the work site');
  }
  const image = value.image_data_url;
  const data = rasterImage(image, label);
  return {
    lat, lng, captured_at: new Date(timestamp).toISOString(), image_data_url: image,
    hash: createHash('sha256').update(data).digest('hex'),
  };
}

function rasterImage(image, label) {
  requireThat(typeof image === 'string' && image.length <= Math.ceil(maxImageBytes * 4 / 3) + 64,
    400, label + ' requires a JPEG, PNG, or WebP image of up to 3 MiB');
  const header = /^data:image\/(jpeg|png|webp);base64,/.exec(image);
  requireThat(header, 400, label + ' requires a base64 JPEG, PNG, or WebP data URL');
  const encoded = image.slice(header[0].length);
  const data = Buffer.from(encoded, 'base64');
  requireThat(data.length <= maxImageBytes && data.toString('base64') === encoded, 400, label + ' contains invalid base64');
  const [width, height] = imageDimensions(data, header[1]) ?? [];
  requireThat(width >= 32 && height >= 32 && width <= 12000 && height <= 12000 && width * height <= 40000000,
    422, label + ' is not a supported camera image');
  return data;
}

function imageDimensions(data, type) {
  if (type === 'png' && data.length >= 57 && data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    && data.readUInt32BE(8) === 13 && data.toString('ascii', 12, 16) === 'IHDR') {
    let sawData = false;
    for (let offset = 8; offset + 12 <= data.length;) {
      const length = data.readUInt32BE(offset);
      const end = offset + length + 12;
      if (end > data.length) return null;
      const chunk = data.toString('ascii', offset + 4, offset + 8);
      if (chunk === 'IDAT' && length > 0) sawData = true;
      if (chunk === 'IEND') return sawData && length === 0 && end === data.length
        ? [data.readUInt32BE(16), data.readUInt32BE(20)] : null;
      offset = end;
    }
  }
  if (type === 'jpeg' && data.length > 20 && data.readUInt16BE(0) === 0xffd8
    && data.readUInt16BE(data.length - 2) === 0xffd9) {
    const frameMarkers = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf];
    let dimensions;
    for (let offset = 2; offset + 4 < data.length;) {
      if (data[offset++] !== 0xff) return null;
      while (data[offset] === 0xff) offset += 1;
      if (offset + 3 >= data.length) return null;
      const marker = data[offset++];
      const length = data.readUInt16BE(offset);
      if (length < 2 || offset + length > data.length) return null;
      if (marker === 0xda) return dimensions;
      if (frameMarkers.includes(marker) && length >= 8) dimensions = [data.readUInt16BE(offset + 5), data.readUInt16BE(offset + 3)];
      offset += length;
    }
  }
  if (type === 'webp' && data.length >= 30 && data.toString('ascii', 0, 4) === 'RIFF'
    && data.readUInt32LE(4) + 8 === data.length && data.toString('ascii', 8, 12) === 'WEBP'
    && data.readUInt32LE(16) + 20 <= data.length) {
    const chunk = data.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && (data[20] & 2) === 0) return [1 + data.readUIntLE(24, 3), 1 + data.readUIntLE(27, 3)];
    if (chunk === 'VP8 ' && data.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
      return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
    }
    if (chunk === 'VP8L' && data[20] === 0x2f) {
      const packed = data.readUInt32LE(21);
      return [1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff)];
    }
  }
  return null;
}

function inferenceResult(result, mode) {
  const validDetection = ({ bbox, label, confidence }) => captureLabels.includes(label)
    && Array.isArray(bbox) && bbox.length === 4 && bbox.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
    && bbox[2] > bbox[0] && bbox[3] > bbox[1] && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1;
  if (!result || !Array.isArray(result.yolo_detections) || result.yolo_detections.length > 100
    || !result.yolo_detections.every(validDetection) || typeof result.spam_filtered !== 'boolean'
    || !Array.isArray(result.defects_remaining) || !result.defects_remaining.every((label) => captureLabels.includes(label))) {
    throw new Error('Invalid vision response');
  }
  const confidence = mode === 'proof' ? result.bg_match_confidence : null;
  if (mode === 'proof' && (!Number.isFinite(confidence) || confidence < 0 || confidence > 100)) throw new Error('Invalid background match');
  const defects = new Set(result.defects_remaining);
  for (const detection of result.yolo_detections) defects.add(detection.label);

  return {
    yolo_detections: result.yolo_detections.map(({ bbox, label, confidence }) => ({ bbox, label, confidence })),
    spam_filtered: result.spam_filtered,
    bg_match_confidence: confidence,
    defects_remaining: [...defects],
    fraud_alert: mode === 'proof' && confidence < minimumBackgroundConfidence ? 'Surrounding landmarks do not match closely enough' : null,
    verification_source: 'yolo',
  };
}
