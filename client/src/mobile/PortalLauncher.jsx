import { EvidenceImage, EvidenceToken } from '../components/EvidenceImage.jsx';
import { useEffect, useState } from 'react';
import { ArrowUpRight, Camera, ChevronRight, HardHat, MapPin, Monitor, Route } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/citizenApi.js';
import { useAccount, validAccount } from '../lib/accountApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';

const portals = [
  { role: 'citizen', name: 'Citizen', icon: Camera, copy: 'Report damage and track repairs' },
  { role: 'contractor', name: 'Contractor', icon: HardHat, copy: 'Bid on tenders and submit proof' },
];
const states = {
  pending_review: 'In review', tender_open: 'Open tender', in_progress: 'In repair',
  warranty_hold: 'Warranty', closed: 'Repaired',
};

export function PortalLauncher() {
  const account = useAccount();
  const [streets, setStreets] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useCivicSocket({ onConnect: () => setRetry((n) => n + 1) });
  useEffect(() => {
    const controller = new AbortController();
    api('/clusters?view=summary', { signal: controller.signal }).then((clusters) => {
      if (!Array.isArray(clusters)) throw new Error('Invalid cluster summary');
      if (controller.signal.aborted) return;
      setStreets(clusters.filter(({ status }) => status !== 'closed')
        .sort((a, b) => b.report_count - a.report_count || b.created_at.localeCompare(a.created_at)));
      setFailed(false);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);

  return <div className="phone-home">
    <div className="phone-heading">
      <h1>Road works</h1>
      <span><MapPin aria-hidden="true" size={15} /> Bengaluru</span>
    </div>
    <section className="phone-aerial" aria-label="City road activity">
      <img alt="Bengaluru flyover from above" src="/images/bengaluru-aerial.jpg" fetchPriority="high" />
      {streets ? <dl>
        <div><dt>Active sites</dt><dd>{streets.length}</dd></div>
        <div><dt>Reports</dt><dd>{streets.reduce((sum, site) => sum + site.report_count, 0)}</dd></div>
        <div><dt>Open tenders</dt><dd>{streets.filter(({ tender }) => tender?.status === 'open').length}</dd></div>
      </dl> : <p role="status">{failed ? 'Road data unavailable' : 'Loading road activity…'}</p>}
    </section>
    {failed && <button type="button" className="phone-retry" onClick={() => { setFailed(false); setRetry(retry + 1); }}>Retry road data</button>}
    <section className="phone-portals" aria-labelledby="portal-heading">
      <h2 id="portal-heading">Choose your portal</h2>
      {portals.map(({ role, name, icon: Icon, copy }) => <Link key={role} to={'/' + role} className={'phone-portal ' + role}>
        <span className="portal-icon"><Icon size={24} aria-hidden="true" /></span>
        <span><strong>{name}</strong><small>{validAccount(account, role) ? 'Continue as ' + account.user.name : copy}</small></span>
        <span className="portal-chevron"><ChevronRight size={19} aria-hidden="true" /></span>
      </Link>)}
    </section>
    {!!streets?.length && <section className="phone-streets" aria-labelledby="street-heading">
      <h2 id="street-heading">Most reported roads</h2>
      <div className="glass-panel overflow-hidden rounded-3xl">
        {streets.slice(0, 3).map((site) => <Link key={site.id} to="/citizen#citizen-repairs">
          {site.thumbnail_url ? <EvidenceToken.Provider value={account?.token}><EvidenceImage src={site.thumbnail_url} alt="" fallback={<Route size={21} aria-hidden="true" />} /></EvidenceToken.Provider> : <Route size={21} aria-hidden="true" />}
          <span><strong>{site.road_name || site.ward_name || 'Road report'}</strong>
            <small>{site.report_count} {site.report_count === 1 ? 'report' : 'reports'} · {states[site.status] ?? 'Active'}</small>
          </span>
          <ArrowUpRight aria-hidden="true" size={17} />
        </Link>)}
      </div>
    </section>}
    <p className="desktop-note"><Monitor size={15} aria-hidden="true" /> Government Command is available on desktop web.</p>
  </div>;
}
