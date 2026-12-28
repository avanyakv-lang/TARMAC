const maxPhotoUploads = 5;

export async function uploadPresignedMedia({ presignedUrl, file }) {
  if (!presignedUrl || !file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
    throw new TypeError('A presigned URL and image file are required');
  }
  const response = await fetch(presignedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!response.ok) throw new Error('Photo upload failed with HTTP ' + response.status);
  return response;
}

export function uploadPresignedMediaBatch(uploads) {
  if (!Array.isArray(uploads) || uploads.length < 1 || uploads.length > maxPhotoUploads) {
    throw new RangeError('Upload between 1 and ' + maxPhotoUploads + ' photos at a time');
  }
  return Promise.all(uploads.map(uploadPresignedMedia));
}
