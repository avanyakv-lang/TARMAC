import { createContext, useContext, useEffect, useState } from 'react';
import { apiUrl } from '../utils/platform.js';

export const EvidenceToken = createContext(null);

export function EvidenceImage({ src, fallback, onError, ...props }) {
  const token = useContext(EvidenceToken);
  const [image, setImage] = useState(null);
  const remote = src?.startsWith(apiUrl('/media/'));
  useEffect(() => {
    if (!remote) return;
    const controller = new AbortController();
    let url;
    fetch(src, {
      headers: token ? { Authorization: 'Bearer ' + token } : {},
      redirect: 'error', signal: controller.signal,
    }).then(response => {
      if (!response.ok) throw Error();
      return response.blob();
    }).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setImage({ src, token, url });
    }).catch(() => {
      if (!controller.signal.aborted) setImage({ src, token, failed: true });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, token, remote]);

  if (!remote) return <img {...props} src={src} onError={onError} />;
  if (image?.src !== src || image.token !== token) return <span className={props.className} aria-busy="true" />;
  if (image.failed) return fallback ?? <span className="p-2 text-xs">Photo unavailable</span>;
  return <img {...props} src={image.url} onError={onError} />;
}
