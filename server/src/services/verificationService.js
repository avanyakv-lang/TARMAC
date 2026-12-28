import { visionJson } from './agnesVision.js';
import { visualHash } from './deduplicationService.js';
import '../config/env.js';
import { haversineMeters } from '../utils/geo.js';
import { choice, HttpError, number, payload, requireThat } from '../utils/http.js';
import { compareScenes, decodeCapture, detectSurfaceAnomalies } from './imageAnalysis.js';

const captureLabels = ['pothole', 'alligator_cracking', 'edge_break', 'waterlogging'];
const liveAge = 15 * 60 * 1000;
const offlineReportAge = 7 * 24 * 60 * 60 * 1000;
const futureTolerance = 2 * 60 * 1000;
const maxProofDistanceMeters = 60;
export const minimumBackgroundConfidence = 75;
const fraudThreshold = 55;

export function createVerificationService({
  demoMode,
  visionUrl = process.env.VISION_API_URL,
  visionKey = process.env.VISION_API_KEY,
  agnesKey = process.env.AGNES_API_KEY?.trim(),
  agnesBase = process.env.AGNES_BASE_URL || 'https://apihub.agnes-ai.com/v1',
  agnesModel = process.env.AGNES_MODEL || 'agnes-2.5-flash',
  requireAgnes = false,
  agnesTimeout = 8000,
  fetchImpl = globalThis.fetch,
  clock = () => new Date(),
} = {}) {
  async function inspect(mode, captures, defectType) {
    const target = captures.at(-1);
    if (visionUrl) {
      try {
        const body = new FormData();
        body.append('mode', mode);
        if (defectType) body.append('defect_type', defectType);
        captures.forEach((capture, index) => {
          const name = mode === 'proof' ? index === 0 ? 'before_image' : 'after_image' : 'image';
          body.append(name, new Blob([capture.image.data], { type: capture.image.mime }), name + '.' + capture.image.mime.split('/')[1]);
        });
        const response = await fetchImpl(visionUrl, {
          method: 'POST', body,
          headers: visionKey ? { Authorization: 'Bearer ' + visionKey } : {},
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new Error('Vision provider request failed');
        return inferenceResult(await response.json(), 'yolov8-live', target.image.bitmap);
      } catch {
        throw new HttpError(503, 'YOLO vision verification is temporarily unavailable');
      }
    }

    if (agnesKey) {
      try {
        const result = await visionJson({
          base: agnesBase, key: agnesKey, model: agnesModel, send: fetchImpl, timeout: agnesTimeout,
          messages: [
            { role: 'system', content: 'Inspect the actual image for road defects. Return JSON with yolo_detections (normalized xyxy bbox, label, confidence 0–1), spam_filtered (boolean), and defects_remaining (an array of labels). Allowed labels: pothole, alligator_cracking, edge_break, waterlogging. Empty arrays are valid for intact pavement. Flag non-road or unusable images. Never fabricate detections.' },
            { role: 'user', content: [
              { type: 'text', text: 'Reply with a single valid JSON object only. No explanation or markdown. Use exactly these keys: "yolo_detections", "spam_filtered", "defects_remaining". Each detection needs numeric bbox coordinates, label and confidence.' },
              { type: 'text', text: (mode === 'proof' ? 'Inspect the after photo only.' : 'Inspect this road capture.') + (defectType ? ' The reported defect is ' + defectType + '.' : '') },
              { type: 'image_url', image_url: { url: target.image_data_url } },
            ] },
          ],
        });
        return inferenceResult(result, 'agnes-vision', target.image.bitmap);
      } catch (error) {
        if (requireAgnes) {
          const reason = /^Agnes HTTP \d{3}$/.test(error.message) ? error.message : error.name;
          throw new HttpError(503, 'Live Agnes verification failed', { reason });
        }
        // The local detector remains available and identifies its lower-fidelity engine.
      }
    }
    if (requireAgnes) throw new HttpError(503, 'Live Agnes verification requires a key');
    return { ...detectSurfaceAnomalies(target.image.bitmap, defectType), verification_source: 'local-cv-heuristic' };
  }

  return {
    async verifyCitizen(input, defectType, { offlineQueued = false } = {}) {
      choice(defectType, 'defect_type', captureLabels);
      const watermark = input?.watermark_hash;
      requireThat(watermark === undefined || typeof watermark === 'string' && /^(?:[a-f0-9]{12}|[a-f0-9]{64})$/i.test(watermark),
        400, 'report.watermark_hash must be a SHA-256 fingerprint');
      const capture = await validateCapture(input, clock(), 'report', { maxAge: offlineQueued ? offlineReportAge : liveAge, allowDemo: demoMode });
      capture.visual_hash = visualHash(capture.image.bitmap);
      capture.watermark_hash = watermark?.toUpperCase();
      const verification = await inspect('citizen', [capture], defectType);
      return { capture: publicCapture(capture), verification: { ...verification, bg_match_confidence: null, fraud_alert: null } };
    },

    async verifyProof(beforeInput, afterInput, site) {
      const now = clock();
      const before = await validateCapture(beforeInput, now, 'before', { site, allowDemo: demoMode });
      const after = await validateCapture(afterInput, now, 'after', { site, allowDemo: demoMode });
      requireThat(Date.parse(after.captured_at) > Date.parse(before.captured_at), 422, 'After proof must be captured after before proof');
      const score = compareScenes(before.image.bitmap, after.image.bitmap);
      const reused = before.hash === after.hash;
      const alert = reused ? 'Before and after images are identical'
        : score < fraudThreshold ? 'Surrounding landmarks do not match' : null;
      const vision = await inspect('proof', [before, after]);
      return {
        before: publicCapture(before), after: publicCapture(after),
        verification: {
          ...vision, spam_filtered: reused || vision.spam_filtered, bg_match_confidence: score,
          scene_review: alert ? 'flagged' : score > minimumBackgroundConfidence ? 'matched' : 'manual_review',
          fraud_alert: alert,
        },
      };
    },

    async verifyWarranty(input, site) {
      const capture = await validateCapture(input, clock(), 'warranty', { maxAge: liveAge, site, allowDemo: demoMode });
      const verification = await inspect('warranty', [capture]);
      return { capture: publicCapture(capture), verification: { ...verification, bg_match_confidence: null, fraud_alert: null } };
    },
  };
}

function publicCapture({ image: _image, ...capture }) {
  return capture;
}

async function validateCapture(input, now, label, { maxAge = Infinity, site, allowDemo } = {}) {
  const value = payload(input);
  requireThat(allowDemo || (value.simulated !== true && value.demo_location !== true), 403, 'Simulated captures and locations require demo mode');
  const multipartProof = site && Buffer.isBuffer(value.upload?.buffer) && value.capture_source === 'upload';
  requireThat(multipartProof || value.camera_locked === true || value.capture_source === 'camera',
    400, label + ' requires a camera capture or supported multipart proof');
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
  const image = await decodeCapture(value, label);
  return {
    lat, lng, captured_at: new Date(timestamp).toISOString(), image_data_url: image.image_data_url,
    hash: image.hash, image, simulated: value.simulated === true || value.demo_location === true,
  };
}

function inferenceResult(result, source, bitmap) {
  const raw = result?.yolo_detections ?? result?.detections ?? result?.predictions;
  if (!Array.isArray(raw) || raw.length > 100) throw new Error('Invalid vision response');
  const detections = raw.map((item) => {
    const label = String(item.label ?? item.name ?? item.class ?? '').toLowerCase().replaceAll(' ', '_');
    const confidence = item.confidence;
    const pixelBox = item.box && [item.box.x1, item.box.y1, item.box.x2, item.box.y2];
    let bbox = item.bbox ?? pixelBox;
    if (Array.isArray(bbox) && bbox.some((value) => value > 1)) {
      bbox = bbox.map((value, index) => value / (index % 2 === 0 ? bitmap.width : bitmap.height));
    }
    if (!captureLabels.includes(label) || !Array.isArray(bbox) || bbox.length !== 4
      || !bbox.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
      || bbox[2] <= bbox[0] || bbox[3] <= bbox[1] || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
      throw new Error('Invalid defect detection');
    }
    return { bbox, label, confidence };
  });
  const remaining = result.defects_remaining ?? [];
  if (!Array.isArray(remaining) || !remaining.every((label) => captureLabels.includes(label))
    || (result.spam_filtered !== undefined && typeof result.spam_filtered !== 'boolean')) throw new Error('Invalid vision response');
  return {
    yolo_detections: detections, defects_remaining: [...new Set([...remaining, ...detections.map(({ label }) => label)])],
    spam_filtered: result.spam_filtered ?? false, verification_source: source,
  };
}
