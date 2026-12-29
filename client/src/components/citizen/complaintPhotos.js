import { requestAccount } from '../../lib/accountApi.js';
import { uploadMedia } from '../../lib/uploadMedia.js';

export async function preparePhoto(source, captureSource) {
  const bitmap = source instanceof Blob ? await createImageBitmap(source) : source;
  try {
    const width = bitmap.videoWidth || bitmap.width;
    const height = bitmap.videoHeight || bitmap.height;
    if (!width || !height) throw new Error('The photo could not be read.');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext('2d', { alpha: false }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob = await jpeg(canvas, 0.8);
    // Keep a set of five local fallback photos within the Express JSON limit.
    if (blob.size > 1150000) blob = await jpeg(canvas, 0.65);
    if (blob.size > 1150000) throw new Error('This photo is too large. Choose a smaller image.');
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return {
      blob, bytes: blob.size, mime_type: blob.type, capture_source: captureSource,
      // Gallery files do not reliably expose the camera's capture time.
      captured_at: captureSource === 'live_camera' ? new Date().toISOString() : null,
      sha256_hash: [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
    };
  } finally {
    if (bitmap !== source) bitmap.close();
  }
}

function jpeg(canvas, quality) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error('Could not compress this photo.'));
  }, 'image/jpeg', quality));
}


export async function uploadComplaint(session, report) {
  if (!report.photos?.some(({ blob }) => blob instanceof Blob)) {
    return requestAccount(session, '/reports', { body: report });
  }
  const { photos, ...body } = report;
  const uploaded = [];
  for (const { blob, ...photo } of photos) {
    const upload = await uploadMedia(session, blob, 'complaints', photo.sha256_hash);
    const { inline, ...metadata } = upload;
    uploaded.push({ ...photo, ...metadata, ...(inline && { photo_url: inline }) });
  }
  return requestAccount(session, '/reports', { body: { ...body, photos: uploaded }, timeout: 25000 });
}
