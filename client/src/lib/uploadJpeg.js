export const maxUploadImageEdge = 1280;
const maxJpegBytes = 1350000;
const jpegQuality = 0.78;

// Two JPEGs expanded to base64 still leave room for proof metadata within 4.5 MB.
export async function encodeUploadJpeg(canvas) {
  let source = canvas;
  for (;;) {
    const blob = await new Promise((resolve, reject) => {
      source.toBlob((result) => result ? resolve(result) : reject(new Error('Could not encode the photo')), 'image/jpeg', jpegQuality);
    });
    if (blob.size <= maxJpegBytes) return blob;
    const smaller = document.createElement('canvas');
    smaller.width = Math.max(1, Math.floor(source.width * 0.8));
    smaller.height = Math.max(1, Math.floor(source.height * 0.8));
    if (smaller.width === source.width && smaller.height === source.height) throw new Error('Photo exceeds the upload limit');
    smaller.getContext('2d', { alpha: false }).drawImage(source, 0, 0, smaller.width, smaller.height);
    source = smaller;
  }
}

export function jpegDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function captureUploadFrame(image, width, height) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, maxUploadImageEdge / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0, canvas.width, canvas.height);
  return encodeUploadJpeg(canvas);
}

export async function resizeUploadPhoto(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    return await captureUploadFrame(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
