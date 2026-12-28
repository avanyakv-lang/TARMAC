const time = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
});
const elevationNames = { ground: 'Ground Road', flyover: 'Flyover', underpass: 'Underpass' };
const title = (value) => (value ?? '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

export const formatDefect = (photo) => [title(photo.defect_type), title(photo.severity)].filter(Boolean).join(' · ');
export const formatElevation = (photo) => elevationNames[photo.elevation] ?? 'Elevation unavailable';
export const formatPhotoTime = (photo) => time.format(new Date(photo.created_at)) + ' IST';
export const formatCoordinates = (photo) => photo.lat.toFixed(4) + ', ' + photo.lng.toFixed(4);
