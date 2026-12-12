import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js';
import { requireThat } from '../utils/http.js';

export const maxImageBytes = 3 * 1024 * 1024;
const W = 128;
const H = 96;
let webpReady;

export async function decodeCapture(input, label) {
  const dataUrl = input.image_data_url;
  const upload = input.upload;
  let type;
  let data;
  if (upload) {
    type = upload.mimetype?.split('/')[1];
    data = upload.buffer;
  } else {
    requireThat(typeof dataUrl === 'string' && dataUrl.length <= Math.ceil(maxImageBytes * 4 / 3) + 64,
      400, label + ' requires a JPEG, PNG, or WebP image of up to 3 MiB');
    const header = /^data:image\/(jpeg|png|webp);base64,/.exec(dataUrl);
    requireThat(header, 400, label + ' requires a base64 JPEG, PNG, or WebP data URL');
    type = header[1];
    const encoded = dataUrl.slice(header[0].length);
    data = Buffer.from(encoded, 'base64');
    requireThat(data.toString('base64') === encoded, 400, label + ' contains invalid base64');
  }
  requireThat(Buffer.isBuffer(data) && data.length <= maxImageBytes && ['jpeg', 'png', 'webp'].includes(type),
    400, label + ' requires a supported image of up to 3 MiB');
  const [width, height] = imageDimensions(data, type) ?? [];
  requireThat(width >= 32 && height >= 32 && width * height <= 20000000, 422, label + ' is not a supported camera image');

  let bitmap;
  try {
    if (type === 'jpeg') bitmap = jpeg.decode(data, { useTArray: true, maxResolutionInMP: 20, maxMemoryUsageInMB: 220 });
    else if (type === 'png') bitmap = PNG.sync.read(data, { checkCRC: true });
    else {
      webpReady ??= readFile(new URL('./codec/dec/webp_dec.wasm', import.meta.resolve('@jsquash/webp/decode.js')))
        .then((bytes) => WebAssembly.compile(bytes)).then((module) => initWebp(module));
      await webpReady;
      bitmap = await decodeWebp(Uint8Array.from(data).buffer);
    }
  } catch {
    requireThat(false, 422, label + ' image could not be decoded');
  }
  requireThat(bitmap.width === width && bitmap.height === height && bitmap.data.length === width * height * 4,
    422, label + ' decoded dimensions are invalid');

  return {
    bitmap, data, mime: 'image/' + type,
    image_data_url: upload ? 'data:image/' + type + ';base64,' + data.toString('base64') : dataUrl,
    hash: createHash('sha256').update(data).digest('hex'),
  };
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

function cameraSceneHeight({ width, height, data }) {
  // Match the 4:3 citizen capture layout. The watermark has an uninterrupted ink
  // margin on both sides even where the GPS text changes or crosses a scanline.
  if (width < 480 || width > 1280 || Math.abs(width * 3 / 4 - height) > 1) return height;
  const band = Math.round(width * 0.026) * 2 + Math.round(width * 0.025) * 3.7;
  const top = Math.floor(height - band);
  const ink = (x, y) => {
    const n = (y * width + x) * 4;
    return data[n] <= 18 && data[n + 1] >= 7 && data[n + 1] <= 24 && data[n + 2] >= 17 && data[n + 2] <= 34;
  };
  const margin = [0.008, 0.016, 0.984, 0.992].map((fraction) => Math.floor(width * fraction));
  const rows = [0.12, 0.34, 0.56, 0.78, 0.95].map((fraction) => top + Math.floor(band * fraction));
  if (!rows.every((y) => margin.every((x) => ink(x, y)))) return height;

  // Look for the ink band across the width away from the three lines of text.
  const probe = height - 3;
  for (let x = 0; x < width; x += Math.floor(width / 16)) {
    if (!ink(x, probe)) return height;
  }
  return top;
}

function sample(bitmap) {
  const { width, height, data } = bitmap;
  const usableHeight = cameraSceneHeight(bitmap);

  // Normalize without distorting the camera's aspect ratio.
  const cropWidth = Math.min(width, usableHeight * W / H);
  const cropHeight = Math.min(usableHeight, width * H / W);
  const left = (width - cropWidth) / 2;
  const top = (usableHeight - cropHeight) / 2;
  const color = new Uint8Array(W * H * 3);
  const luma = new Float32Array(W * H);
  let transparent = 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const pixel = y * W + x;
      const rgb = [0, 0, 0];
      let alpha = 0;
      for (const dy of [0.25, 0.75]) for (const dx of [0.25, 0.75]) {
        const offset = (Math.floor(top + (y + dy) / H * cropHeight) * width
          + Math.floor(left + (x + dx) / W * cropWidth)) * 4;
        for (let c = 0; c < 3; c += 1) rgb[c] += data[offset + c];
        alpha += data[offset + 3];
      }
      if (alpha < 960) transparent += 1;
      for (let c = 0; c < 3; c += 1) color[pixel * 3 + c] = rgb[c] / 4;
      luma[pixel] = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 1020;
    }
  }
  return { color, luma, transparent };
}

function perimeter(x, y) {
  const margin = (1 - Math.sqrt(0.5)) / 2;
  return x < W * margin || x >= W * (1 - margin) || y < H * margin || y >= H * (1 - margin);
}

function clamp(value) {
  return Math.max(0, Math.min(1, value));
}

/** Compares aligned luminance structure, color histograms, and directed edges outside the central half by area. */
export function compareScenes(before, after) {
  const a = sample(before);
  const b = sample(after);
  if (a.transparent > W * H * 0.1 || b.transparent > W * H * 0.1) return 0;
  let best = 0;
  for (const dy of [-4, -2, 0, 2, 4]) {
    for (const dx of [-4, -2, 0, 2, 4]) {
      const { structure, edge, color } = compareOffset(a, b, dx, dy);
      const score = (0.49 * structure + 0.36 * edge + 0.15 * color) * (0.55 + 0.45 * Math.sqrt(edge));
      best = Math.max(best, score);
    }
  }
  return Number((100 * best).toFixed(1));
}

function compareOffset(a, b, dx, dy) {
  const blocks = Array.from({ length: 16 * 12 }, () => [0, 0, 0, 0, 0, 0]);
  const colorsA = new Uint32Array(4 * 64);
  const colorsB = new Uint32Array(4 * 64);
  let count = 0;
  let edgeDot = 0;
  let edgeA = 0;
  let edgeB = 0;
  for (let y = 5; y < H - 5; y += 1) {
    for (let x = 5; x < W - 5; x += 1) {
      if (!perimeter(x, y) || !perimeter(x + dx, y + dy)) continue;
      const i = y * W + x;
      const j = i + dy * W + dx;
      const la = a.luma[i];
      const lb = b.luma[j];
      const block = blocks[Math.floor(y / 8) * 16 + Math.floor(x / 8)];
      block[0] += 1;
      block[1] += la;
      block[2] += lb;
      block[3] += la * la;
      block[4] += lb * lb;
      block[5] += la * lb;
      const ax = a.luma[i + 1] - a.luma[i - 1];
      const ay = a.luma[i + W] - a.luma[i - W];
      const bx = b.luma[j + 1] - b.luma[j - 1];
      const by = b.luma[j + W] - b.luma[j - W];
      edgeDot += ax * bx + ay * by;
      edgeA += ax * ax + ay * ay;
      edgeB += bx * bx + by * by;
      const quadrant = (y >= H / 2 ? 2 : 0) + (x >= W / 2 ? 1 : 0);
      colorsA[quadrant * 64 + colorBin(a.color, i * 3)] += 1;
      colorsB[quadrant * 64 + colorBin(b.color, j * 3)] += 1;
      count += 1;
    }
  }
  const structure = blocks.reduce((sum, [n, sa, sb, aa, bb, ab]) => {
    if (!n) return sum;
    const ma = sa / n;
    const mb = sb / n;
    const luminance = (2 * ma * mb + 0.0001) / (ma * ma + mb * mb + 0.0001);
    const covariance = (2 * (ab / n - ma * mb) + 0.0009)
      / (Math.max(0, aa / n - ma * ma) + Math.max(0, bb / n - mb * mb) + 0.0009);
    return sum + n * clamp(luminance * covariance);
  }, 0) / count;
  const color = colorsA.reduce((sum, value, index) => sum + Math.min(value, colorsB[index]), 0) / count;
  const edge = edgeA / count < 0.00008 || edgeB / count < 0.00008 ? 0 : clamp(edgeDot / Math.sqrt(edgeA * edgeB));
  return { structure, edge, color };
}

function colorBin(rgb, offset) {
  return ((rgb[offset] >> 6) << 4) | ((rgb[offset + 1] >> 6) << 2) | (rgb[offset + 2] >> 6);
}

export function detectSurfaceAnomalies(bitmap, labelHint) {
  const { luma, transparent } = sample(bitmap);
  const mean = luma.reduce((sum, value) => sum + value, 0) / luma.length;
  const variance = luma.reduce((sum, value) => sum + (value - mean) ** 2, 0) / luma.length;
  const spam = transparent > W * H * 0.1 || variance < 0.0009;
  if (spam) return { yolo_detections: [], defects_remaining: [], spam_filtered: true };

  const columns = 16;
  const rows = 12;
  const candidates = new Map();
  for (let y = 4; y < 11; y += 1) {
    for (let x = 1; x < columns - 1; x += 1) {
      const inside = meanTile(luma, x, y);
      const surroundings = [meanTile(luma, x - 1, y), meanTile(luma, x + 1, y),
        meanTile(luma, x, y - 1), meanTile(luma, x, y + 1)].sort((a, b) => a - b);
      const contrast = (surroundings[2] + surroundings[3]) / 2 - inside;
      if (contrast > 0.09 && inside < mean + 0.05) candidates.set(y * columns + x, contrast);
    }
  }
  const detections = [];
  while (candidates.size) {
    const [start, contrast] = candidates.entries().next().value;
    const queue = [start];
    candidates.delete(start);
    let strength = contrast;
    const positions = [];
    for (let q = 0; q < queue.length; q += 1) {
      const id = queue[q];
      const x = id % columns;
      const y = Math.floor(id / columns);
      positions.push([x, y]);
      for (const neighbor of [id - 1, id + 1, id - columns, id + columns]) {
        if (!candidates.has(neighbor)) continue;
        strength += candidates.get(neighbor);
        candidates.delete(neighbor);
        queue.push(neighbor);
      }
    }
    if (positions.length < 3 || positions.length > 38 || strength / positions.length < 0.105) continue;
    const xs = positions.map(([x]) => x);
    const ys = positions.map(([, y]) => y);
    const left = Math.min(...xs);
    const right = Math.max(...xs) + 1;
    const top = Math.min(...ys);
    const bottom = Math.max(...ys) + 1;
    if (positions.length / ((right - left) * (bottom - top)) < 0.36) continue;
    detections.push({
      bbox: [left / columns, top / rows, right / columns, bottom / rows],
      label: labelHint ?? 'pothole',
      confidence: Number(Math.min(0.85, 0.35 + strength / positions.length * 1.45).toFixed(2)),
    });
  }
  const best = detections.sort((a, b) => b.confidence - a.confidence).slice(0, 5);
  return { yolo_detections: best, defects_remaining: [...new Set(best.map(({ label }) => label))], spam_filtered: false };
}

function meanTile(luma, x, y) {
  let total = 0;
  for (let row = y * 8; row < (y + 1) * 8; row += 1) {
    for (let col = x * 8; col < (x + 1) * 8; col += 1) total += luma[row * W + col];
  }
  return total / 64;
}
