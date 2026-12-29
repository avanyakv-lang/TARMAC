import { useState } from 'react';
import { apiUrl } from '../../utils/platform.js';
import { GlowButton } from '../ui/GlowButton.jsx';
import { ensureGovt } from './govtApi.js';

export function ExportControls({ clusterId }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function download(path, filename) {
    setBusy(filename);
    setError('');
    try {
      const { token } = await ensureGovt();
      const response = await fetch(apiUrl('/export/' + path), {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw Error('Download failed (' + response.status + ')');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(''); }
  }
  return <section aria-label="Downloads" className="mb-3 flex flex-wrap gap-2">
    <GlowButton disabled={!clusterId || !!busy} loading={busy.startsWith('audit-')}
      onClick={() => download('audit/' + clusterId, 'audit-' + clusterId + '.json')}>Audit dossier</GlowButton>
    {['csv','json'].map(format => <GlowButton key={format} variant="secondary" disabled={!!busy}
      loading={busy === 'reports.' + format} onClick={() => download('reports?format=' + format, 'reports.' + format)}>
      All reports ? {format.toUpperCase()}
    </GlowButton>)}
    {error && <p role="alert" className="w-full text-sm text-rose-800">{error}</p>}
  </section>;
}
