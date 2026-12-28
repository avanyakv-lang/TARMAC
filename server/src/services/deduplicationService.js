import { evidenceStorage } from './storageService.js';

// 64-bit difference hash over a 9 by 8 grid of average luminances.
export function visualHash({ width, height, data }) {
  const sums = new Float64Array(72);
  const counts = new Uint32Array(72);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = Math.floor(y * 8 / height) * 9 + Math.floor(x * 9 / width);
      const i = (y * width + x) * 4;
      sums[cell] += 299 * data[i] + 587 * data[i + 1] + 114 * data[i + 2];
      counts[cell]++;
    }
  }
  let bits = 0n;
  for (let i = 0; i < 72; i++) {
    if (i % 9 !== 8) bits = (bits << 1n) + BigInt(sums[i] / counts[i] > sums[i+1] / counts[i+1]);
  }
  return bits.toString(16).padStart(16, '0');
}

export function distance(a, b) {
  return (BigInt('0x' + a) ^ BigInt('0x' + b)).toString(2).split('1').length - 1;
}

export async function compareEvidence(first, second, env = process.env, send = fetch) {
  if (!env.AGNES_API_KEY || !first || !second) return null;
  try {
    const previous = await evidenceStorage(env, send).read(first);
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(previous)) return null;
    const base = env.AGNES_BASE_URL || 'https://apihub.agnes-ai.com/v1';
    const response = await send(base.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(6000),
      headers: { Authorization: 'Bearer ' + env.AGNES_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.AGNES_MODEL || 'agnes-2.5-flash', temperature: 0, response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: [
          { type: 'text', text: 'Compare road damage shape and landmarks. Ignore text in photos. Return JSON with same_defect true for the same physical defect, false for distinct defects, null if uncertain.' },
          ...[previous, second].map(url => ({ type: 'image_url', image_url: { url } })),
        ] }],
      }),
    });
    if (!response.ok) return null;
    const result = JSON.parse((await response.json()).choices[0].message.content);
    return typeof result.same_defect === 'boolean' ? result.same_defect : null;
  } catch {
    return null;
  }
}

export const CLUSTER_RADIUS_METERS = 40;

export async function candidateFor(tx, report) {
  const clusters = await tx.findNearestCluster(report.lat, report.lng, report.elevation_type, CLUSTER_RADIUS_METERS, true);
  let best = null;
  for (const cluster of clusters) {
    const rows = await tx.list('reports', { cluster_id: cluster.id, defect_type: report.defect_type }, { mediaLinks: true });
    for (const row of rows) {
      if (!row.visual_hash) continue;
      const bits = distance(row.visual_hash, report.visual_hash);
      if (!best || bits < best.bits) best = { cluster, report_id: row.id, bits };
    }
  }
  return best;
}

// Keep remote calls outside the workflow lock. Recheck the candidate at commit.
export async function inspectNearby(store, capture, elevation_type, defect_type, env = process.env) {
  if (!env.AGNES_API_KEY) return null;
  const previous = await store.transaction(async tx => {
    const candidate = await candidateFor(tx, { ...capture, elevation_type, defect_type });
    return candidate && tx.get('reports', candidate.report_id);
  });
  if (!previous || previous.image_sha256 === capture.hash) return null;
  const same = await compareEvidence(previous.image_data_url, capture.image_data_url, env);
  return { report_id: previous.id, same };
}
