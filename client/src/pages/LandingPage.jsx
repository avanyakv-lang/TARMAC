import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Camera, Download, HardHat, Landmark, Radio } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/citizenApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';
import { ensureGovt } from '../components/govt/govtApi.js';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';
import { isAppMode } from '../utils/platform.js';
import { cn } from '../lib/cn.js';

const allPortals = [
  { code: '01 · CITIZEN', name: 'Citizen PWA', path: '/citizen', icon: Camera, copy: 'Capture road damage on site and track the repair, public spending, and Day-50 audit.' },
  { code: '02 · COMMAND', name: 'GBA / BBMP Command', path: '/govt', icon: Landmark, copy: 'Review ward clusters, coordinate utility digs, and sign off on transparently ranked tenders.', login: () => ensureGovt({ allowDemo: true }) },
  { code: '03 · DELIVERY', name: 'Contractor Portal', path: '/contractor', icon: HardHat, copy: 'Compare micro-tenders, preview your bid score, and verify repairs with before and after proof.' },
];
const portals = isAppMode ? allPortals.filter((p) => p.path !== '/govt') : allPortals;
const steps = ['Camera-Lock Capture', '40m Elevation Clustering', 'Agnes AI Rate-Card Brief', 'Human Ward Sign-Off', '60/25/15 Anti-Collusion Bid', 'Real Pixel Proof Match', '30/50/20 Warranty Escrow'];

export function LandingPage() {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(false);
  const [busy, setBusy] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);
  const navigate = useNavigate();
  const notify = useToast();
  const live = useCivicSocket() !== 'offline';
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    function onBeforeInstall(event) {
      event.preventDefault();
      setInstallPrompt(event);
    }
    function onInstalled() {
      setInstallPrompt(null);
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function installPwa() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice?.outcome === 'accepted') setInstallPrompt(null);
  }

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
    if (!portal.login || health?.demo_mode !== true) { navigate(portal.path); return; }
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
  const fadeProps = reduceMotion ? {} : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.35, ease: 'easeOut' } };

  return (
    <motion.div {...fadeProps} className="space-y-12 sm:space-y-16">
      <section className="grid items-center gap-7 md:grid-cols-[1fr_1.05fr] lg:gap-12" aria-labelledby="landing-title">
        <div className="min-w-0">
          <p className="eyebrow mb-3 text-[#ff4a1c]">00 · BENGALURU CIVIC LEDGER</p>
          <h1 id="landing-title" className="font-display text-[clamp(2.45rem,5.2vw,4.75rem)] font-normal leading-[1.04] tracking-[-0.02em] text-ink dark:text-[#f2f2f2]">
            Closed-Loop Civic <span className="text-[#ff4a1c]">Road Engineering.</span>
          </h1>
          <p className="mt-5 max-w-md font-mono text-xs leading-7 text-slate-600 dark:text-[#8a8a93] sm:text-sm">
            Bengaluru’s public road ledger connects on-site reports, ward engineering decisions, competitive bids, and verified contractor payouts.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <GlowButton to="#portal-launchpad" onClick={(e) => { e.preventDefault(); document.getElementById('portal-launchpad')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' }); }}>
              Choose a portal <ArrowRight size={16} aria-hidden="true" />
            </GlowButton>
            {installPrompt && (
              <GlowButton variant="secondary" onClick={installPwa}>
                <Download size={16} aria-hidden="true" />
                Install App
              </GlowButton>
            )}
          </div>
        </div>

        <figure className="relative pb-2">
          <div className="overflow-hidden rounded-[20px] border border-slate-200 dark:border-[#26262b]">
            <img
              className="aspect-[4/3] w-full object-cover sm:aspect-[5/4]"
              src="/images/bengaluru-aerial.jpg"
              alt="Illustrated aerial view of a Bengaluru flyover and tree-lined streets"
              fetchPriority="high"
            />
          </div>
          <figcaption className="frosted-chrome relative mx-3 -mt-9 rounded-[18px] p-4 sm:mx-6" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink dark:text-[#f2f2f2]">
                <Radio size={14} className={live && !healthError ? 'text-[#ff4a1c]' : 'text-slate-600 dark:text-[#8a8a93]'} aria-hidden="true" />
                Real-World Telemetry
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ff4a1c]/35 bg-[#ff4a1c]/12 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff4a1c]">
                <span className="size-1.5 rounded-full bg-[#ff4a1c]" aria-hidden="true" />
                LIVE
              </span>
            </div>
            {providers && !healthError ? (
              <>
                <p className="mt-2 font-mono text-sm font-bold text-ink dark:text-[#f2f2f2]">
                  {health.provider_details?.supplemental_wards_loaded ?? 0} GBA + {providers.wards_loaded} BBMP Wards
                </p>
                <ul className="mt-2.5 flex flex-wrap gap-1.5">
                  {[['OSM Geocoding', providers.geocoder], ['Open-Meteo Weather', providers.weather], ['Agnes AI', providers.agnes]].map(([label, status]) => (
                    <li
                      key={label}
                      className={
                        'rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] ' +
                        (status === 'live'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300')
                      }
                    >
                      {label} · {status === 'unchecked' ? 'Pending' : status === 'disabled' ? 'Disabled' : status ?? 'Unavailable'}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-2 font-mono text-xs text-slate-600 dark:text-[#8a8a93]">
                {healthError ? 'Telemetry is temporarily unavailable.' : 'Checking the live system…'}
              </p>
            )}
          </figcaption>
        </figure>
      </section>

      <section id="portal-launchpad" className="scroll-mt-36" aria-labelledby="portal-heading">
        <p className="eyebrow mb-2">01 · WORKSPACES</p>
        <h2 id="portal-heading" className="mb-5 font-display text-2xl font-normal tracking-tight text-ink dark:text-[#f2f2f2] sm:text-3xl">
          Choose your workspace
        </h2>
        <div className={cn('grid gap-4', isAppMode ? 'md:grid-cols-2' : 'md:grid-cols-3')}>
          {portals.map((portal) => (
            <GlassCard key={portal.path} hover className="flex flex-col items-start p-5 sm:p-6">
              <div className="mb-4 flex w-full items-center justify-between gap-2">
                <span className="grid size-10 place-items-center rounded-[12px] border border-[#ff4a1c]/30 bg-[#ff4a1c]/12 text-[#ff4a1c]">
                  <portal.icon size={19} aria-hidden="true" />
                </span>
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-600 dark:text-[#8a8a93]">
                  {portal.code}
                </span>
              </div>
              <h3 className="font-display text-xl font-normal tracking-tight text-ink dark:text-[#f2f2f2]">{portal.name}</h3>
              <p className="mb-6 mt-2 font-mono text-xs leading-6 text-slate-600 dark:text-[#8a8a93]">{portal.copy}</p>
              <GlowButton className="mt-auto" loading={busy === portal.path} disabled={!!busy} aria-label={'Launch ' + portal.name} onClick={() => launch(portal)}>
                Launch Portal <ArrowRight size={16} aria-hidden="true" />
              </GlowButton>
            </GlassCard>
          ))}
        </div>
      </section>

      <section aria-labelledby="loop-heading">
        <p className="eyebrow mb-2">02 · VERIFICATION PIPELINE</p>
        <h2 id="loop-heading" className="mb-5 font-display text-2xl font-normal tracking-tight text-ink dark:text-[#f2f2f2] sm:text-3xl">
          How a repair moves through TARMAC
        </h2>
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {steps.map((step, index) => (
            <li key={step}>
              <GlassCard hover className="flex h-full flex-col items-start gap-3 p-4">
                <span className="rounded-full border border-[#ff4a1c]/35 bg-[#ff4a1c]/12 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#ff4a1c]">
                  0{index + 1}
                </span>
                <span className="font-mono text-xs font-semibold leading-5 text-ink dark:text-[#f2f2f2]">{step}</span>
              </GlassCard>
            </li>
          ))}
        </ol>
      </section>
    </motion.div>
  );
}
