import { useEffect, useState } from 'react';
import { ArrowRight, Camera, HardHat, Landmark, Radio } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api, ensureCitizen } from '../lib/citizenApi.js';
import { ensureContractor } from '../lib/contractorApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';
import { ensureGovt } from '../components/govt/govtApi.js';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';

const portals = [
  { name: 'Citizen PWA', path: '/citizen', icon: Camera, tint: 'bg-blue-50 text-blue-700', copy: 'Capture road damage on site and track the repair, public spending, and Day-50 audit.', login: () => ensureCitizen({ force: true }) },
  { name: 'GBA / BBMP Command', path: '/govt', icon: Landmark, tint: 'bg-indigo-50 text-indigo-700', copy: 'Review ward clusters, coordinate utility digs, and sign off on transparently ranked tenders.', login: () => ensureGovt({ force: true }) },
  { name: 'Contractor Portal', path: '/contractor', icon: HardHat, tint: 'bg-emerald-50 text-emerald-700', copy: 'Compare micro-tenders, preview your bid score, and verify repairs with before and after proof.', login: () => ensureContractor(undefined, { force: true }) },
];
const steps = ['Camera-Lock Capture', '40m Elevation Clustering', 'Agnes AI Rate-Card Brief', 'Human Ward Sign-Off', '60/25/15 Anti-Collusion Bid', 'Real Pixel Proof Match', '30/50/20 Warranty Escrow'];

export function LandingPage() {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(false);
  const [busy, setBusy] = useState('');
  const navigate = useNavigate();
  const notify = useToast();
  const live = useCivicSocket();

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const status = await api('/health', { signal: controller.signal });
        if (!controller.signal.aborted) { setHealth(status); setHealthError(false); }
      } catch {
        if (!controller.signal.aborted) setHealthError(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [live]);

  async function launch(portal) {
    setBusy(portal.path);
    try {
      const { user } = await portal.login();
      notify({ title: portal.name + ' opened', message: 'Signed in as ' + user.name, tone: 'success' });
      navigate(portal.path);
    } catch (error) {
      notify({ title: 'Demo sign-in unavailable', message: error.message, tone: 'error' });
    } finally { setBusy(''); }
  }

  const providers = health?.provider_status;
  return <div className="space-y-10 sm:space-y-14">
    <section className="grid items-center gap-7 md:grid-cols-[1fr_1.05fr] lg:gap-12" aria-labelledby="landing-title">
      <div className="min-w-0">
        <p className="eyebrow inline-flex rounded-full bg-blue-50 px-3 py-2 text-blue-800">CODERED'26 • AI FOR SCIENCE &amp; PHYSICAL AI</p>
        <h1 id="landing-title" className="mt-5 text-[clamp(2.55rem,5.4vw,5.1rem)] font-extrabold leading-[1.02] tracking-[-0.065em] text-ink">Closed-Loop Civic <span className="text-civic">Road Engineering.</span></h1>
        <p className="mt-5 max-w-md text-sm leading-7 text-slate-600 sm:text-base">Bengaluru’s public road ledger connects on-site reports, ward engineering decisions, competitive bids, and verified contractor payouts.</p>
        <a href="#portal-launchpad" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm font-bold text-white">Choose a portal <ArrowRight size={16} aria-hidden="true" /></a>
      </div>
      <figure className="relative pb-2">
        <img className="aspect-[4/3] w-full rounded-3xl border border-white object-cover shadow-[0_16px_38px_rgba(15,23,42,0.09)] sm:aspect-[5/4]" src="/images/bengaluru-aerial.jpg" alt="Illustrated aerial view of a Bengaluru flyover and tree-lined streets" fetchPriority="high" />
        <figcaption className="frosted-chrome relative mx-3 -mt-8 rounded-3xl p-4 sm:mx-6" aria-live="polite">
          <p className="flex items-center gap-2 text-xs font-bold text-ink"><Radio size={16} className={live && !healthError ? 'text-emerald-700' : 'text-slate-600'} aria-hidden="true"/>Real-World Telemetry</p>
          {providers && !healthError ? <>
            <p className="mt-2 text-sm font-bold">{health.provider_details?.supplemental_wards_loaded ?? 0} GBA + {providers.wards_loaded} BBMP Wards</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {[['OSM Geocoding', providers.geocoder], ['Open-Meteo Weather', providers.weather], ['Agnes AI', providers.agnes]].map(([label, status]) => <li key={label} className={'rounded-full px-2.5 py-1 text-[11px] font-semibold ' + (status === 'live' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')}>{label} · {status ?? 'unavailable'}</li>)}
            </ul>
          </> : <p className="mt-2 text-sm text-slate-600">{healthError ? 'Telemetry is temporarily unavailable.' : 'Checking the live system…'}</p>}
        </figcaption>
      </figure>
    </section>
    <section id="portal-launchpad" className="scroll-mt-36" aria-labelledby="portal-heading">
      <h2 id="portal-heading" className="mb-4 text-2xl font-bold tracking-tight sm:text-3xl">Choose your workspace</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {portals.map((portal) => <GlassCard key={portal.path} hover className="flex flex-col items-start p-5 sm:p-6">
          <span className={'mb-4 grid size-11 place-items-center rounded-2xl ' + portal.tint}><portal.icon size={21} aria-hidden="true" /></span>
          <h3 className="text-xl font-bold tracking-tight">{portal.name}</h3>
          <p className="mb-5 mt-2 text-sm leading-6 text-slate-600">{portal.copy}</p>
          <GlowButton className="mt-auto" loading={busy === portal.path} disabled={!!busy} aria-label={'Launch ' + portal.name} onClick={() => launch(portal)}>Launch Portal <ArrowRight size={16} aria-hidden="true" /></GlowButton>
        </GlassCard>)}
      </div>
    </section>
    <section aria-labelledby="loop-heading">
      <h2 id="loop-heading" className="mb-4 text-2xl font-bold tracking-tight sm:text-3xl">How a repair moves through TARMAC</h2>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {steps.map((step, index) => <li key={step}><GlassCard className="flex h-full flex-col items-start gap-2 p-4">
          <span className="rounded-full bg-blue-50 px-2 py-1 font-mono text-xs font-semibold text-blue-800">{index + 1}</span>
          <span className="text-sm font-bold leading-5">{step}</span>
        </GlassCard></li>)}
      </ol>
    </section>
  </div>;
}
