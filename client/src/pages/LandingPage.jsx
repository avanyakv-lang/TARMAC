import { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { ArrowRight, HardHat, Landmark, Radio, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ChromeCameraIcon } from '../components/citizen/ChromeCameraIcon.jsx';
import { api } from '../lib/citizenApi.js';
import { useCivicSocket } from '../lib/civicSocket.js';
import { ensureGovt } from '../components/govt/govtApi.js';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';

const portals = [
  { name: 'Citizen PWA', code: '01', path: '/citizen', chromeCamera: true, copy: 'Capture road damage on site and track the repair, public spending, and Day-50 audit.' },
  { name: 'GBA / BBMP Command', code: '02', path: '/govt', icon: Landmark, copy: 'Review ward clusters, coordinate utility digs, and sign off on transparently ranked tenders.', login: () => ensureGovt({ force: true }) },
  { name: 'Contractor Portal', code: '03', path: '/contractor', icon: HardHat, copy: 'Compare micro-tenders, preview your bid score, and verify repairs with before and after proof.' },
];
const steps = [
  { title: 'Camera-Lock Capture', description: 'A resident takes a live photo of the road defect. The report records its GPS position, capture time, road elevation, and defect details alongside the image.' },
  { title: '40m Elevation Clustering', description: 'Reports within 40 metres are grouped by road elevation, so nearby reports for ground roads, flyovers, and underpasses are reviewed together without mixing levels.' },
  { title: 'Agnes AI Rate-Card Brief', description: 'Agnes prepares a consistent work brief and estimate from the reported defect and applicable rate-card items, giving ward reviewers a starting point for the tender.' },
  { title: 'Human Ward Sign-Off', description: 'Ward engineers review the location, evidence, priority, and proposed scope before approving the work for tender.' },
  { title: '60/25/15 Anti-Collusion Bid', description: 'Each bid gets a comparable score: 60 points for price, 25 for contractor trust, and 15 for timeline. Officers can review the score breakdown before awarding the tender.' },
  { title: 'Real Pixel Proof Match', description: 'After the repair, the contractor submits completion evidence. The proof is checked against the original report and repair location before the work is verified.' },
  { title: '30/50/20 Warranty Escrow', description: 'The contractor receives 30% at mobilization and 50% after verified completion. The final 20% stays held for the warranty check-in.' },
];

export function LandingPage() {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(false);
  const [busy, setBusy] = useState('');
  const [activeStep, setActiveStep] = useState(null);
  const stepDialog = useRef(null);
  const closeStepButton = useRef(null);
  const stepOrigin = useRef(null);
  const stepScrollPosition = useRef(0);
  const scrollAnimation = useRef(null);
  const navigate = useNavigate();
  const notify = useToast();
  const live = useCivicSocket() !== 'offline';
  const reduceMotion = useReducedMotion();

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

  useEffect(() => () => scrollAnimation.current?.stop(), []);

  useEffect(() => {
    const dialog = stepDialog.current;
    if (!dialog || !activeStep) return;
    if (!dialog.open) dialog.showModal();
    closeStepButton.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      const origin = stepOrigin.current;
      if (origin?.isConnected) origin.focus({ preventScroll: true });
      window.requestAnimationFrame(() => window.scrollTo({ top: stepScrollPosition.current, behavior: 'instant' }));
    };
  }, [activeStep]);

  async function launch(portal) {
    navigate(portal.path);
  }

  function scrollToPortals(event) {
    event.preventDefault();
    const target = document.getElementById('portal-launchpad');
    if (!target) return;
    target.focus({ preventScroll: true });
    scrollAnimation.current?.stop();
    if (reduceMotion) {
      target.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    const margin = Number.parseFloat(window.getComputedStyle(target).scrollMarginTop) || 0;
    const targetPosition = Math.max(0, window.scrollY + target.getBoundingClientRect().top - margin);
    scrollAnimation.current = animate(window.scrollY, targetPosition, {
      duration: 1.15,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (position) => window.scrollTo(0, position),
    });
  }

  const providers = health?.provider_status;
  return <div className="space-y-8">
    <section className="grid items-center gap-6" aria-labelledby="landing-title">
      <div className="hardware-tile space-y-4 p-5">
        <h1 id="landing-title" className="font-dot text-[clamp(1.85rem,7.8vw,2.35rem)] font-bold uppercase leading-[1.06] tracking-[0.02em] text-white">
          Closed-Loop Civic <span className="text-[#ff4d2e]">Road Engineering.</span>
        </h1>
        <p className="font-mono text-xs leading-5 text-zinc-400">
          Bengaluru’s public road ledger connects on-site reports, ward engineering decisions, competitive bids, and verified contractor payouts.
        </p>
        <a
          href="#portal-launchpad"
          onClick={scrollToPortals}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#ff4d2e]/70 bg-[#ff4d2e] px-5 font-mono text-xs font-bold uppercase tracking-wider text-white shadow-[0_8px_22px_-6px_rgba(255,77,46,0.65)] transition hover:bg-[#ff5e42]"
        >
          Choose a portal <ArrowRight size={15} aria-hidden="true" />
        </a>
      </div>

      <figure className="hardware-tile overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
          <span className="flex items-center gap-2">
            <Radio size={13} className={live && !healthError ? 'text-[#ff4d2e]' : 'text-zinc-500'} aria-hidden="true" />
            Real-World Telemetry
          </span>
          <span className="font-dot text-[11px] text-white">{live && !healthError ? 'LIVE' : 'IDLE'}</span>
        </div>
        <img className="aspect-[16/10] w-full object-cover" src="/images/bengaluru-aerial.jpg" alt="Illustrated aerial view of a Bengaluru flyover and tree-lined streets" fetchPriority="high" />
        <figcaption className="border-t border-white/[0.06] p-4" aria-live="polite">
          {providers && !healthError ? <>
            <p className="font-dot text-lg font-bold uppercase tracking-wide text-white">
              {health.provider_details?.supplemental_wards_loaded ?? 0} GBA + {providers.wards_loaded} BBMP Wards
            </p>
            <ul className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10px] uppercase tracking-wide">
              {[['OSM Geocoding', providers.geocoder], ['Open-Meteo', providers.weather], ['Agnes AI', providers.agnes]].map(([label, status]) => (
                <li key={label} className={'rounded-full border px-2.5 py-1 font-semibold ' + (status === 'live' ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-amber-400/30 bg-amber-500/15 text-amber-300')}>
                  {label} · {status ?? 'offline'}
                </li>
              ))}
            </ul>
          </> : <p className="font-mono text-xs text-zinc-400">{healthError ? 'Telemetry is temporarily unavailable.' : 'Checking the live system…'}</p>}
        </figcaption>
      </figure>
    </section>

    <section id="portal-launchpad" tabIndex={-1} className="scroll-mt-36 space-y-4" aria-labelledby="portal-heading">
      <div>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
          <span className="signal-dot mr-2 align-middle" aria-hidden="true" />
          Workspace Selector
        </p>
        <h2 id="portal-heading" className="font-dot mt-1 text-2xl font-bold uppercase tracking-[0.03em] text-ink">Choose your workspace</h2>
      </div>
      <div className="grid gap-3">
        {portals.map((portal) => (
          <section key={portal.path} className="hardware-tile flex flex-col items-start gap-3 p-4">
            <div className="flex w-full items-center justify-between">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">{portal.code} MODULE</span>
              <span className="signal-dot" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-3">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white/12 bg-gradient-to-b from-[#1f2026] to-[#0b0b0e]">
                {portal.chromeCamera ? <ChromeCameraIcon size="md" /> : <portal.icon size={20} className="text-zinc-100" aria-hidden="true" />}
              </span>
              <h3 className="text-lg font-extrabold tracking-tight text-white">{portal.name}</h3>
            </div>
            <p className="font-mono text-xs leading-5 text-zinc-400">{portal.copy}</p>
            <GlowButton className="mt-1 rounded-xl border-[#ff4d2e]/60 bg-[#ff4d2e] font-mono text-xs uppercase tracking-wider text-white shadow-[0_8px_22px_-6px_rgba(255,77,46,0.45)] hover:bg-[#ff5e42]" loading={busy === portal.path} disabled={!!busy} aria-label={'Launch ' + portal.name} onClick={() => launch(portal)}>
              Launch Portal <ArrowRight size={15} aria-hidden="true" />
            </GlowButton>
          </section>
        ))}
      </div>
    </section>

    <section className="space-y-4" aria-labelledby="loop-heading">
      <div>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
          <span className="signal-dot mr-2 align-middle" aria-hidden="true" />
          Execution Pipeline
        </p>
        <h2 id="loop-heading" className="font-dot mt-1 text-2xl font-bold uppercase tracking-[0.03em] text-ink">How a repair moves</h2>
      </div>
      <ol className="grid grid-cols-2 gap-3">
        {steps.map((step, index) => (
          <li key={step.title}>
            <button type="button" aria-haspopup="dialog" aria-label={'Step ' + String(index + 1) + ': ' + step.title}
              onClick={(event) => {
                stepOrigin.current = event.currentTarget;
                stepScrollPosition.current = window.scrollY;
                setActiveStep(step);
              }}
              className="hardware-tile flex h-full w-full flex-col items-start justify-between gap-3 p-3.5 text-left">
              <span className="font-dot rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-xs font-bold text-[#ff4d2e]">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="font-mono text-[11px] font-semibold uppercase leading-4 text-zinc-200">{step.title}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
    <dialog ref={stepDialog} aria-modal="true" aria-labelledby="process-step-title"
      onCancel={(event) => { event.preventDefault(); setActiveStep(null); }}
      onClick={(event) => { if (event.target === event.currentTarget) setActiveStep(null); }}
      className="hardware-tile process-step-dialog fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md p-0 text-zinc-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-md">
      {activeStep && (
        <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#ff4d2e]">
                Process step {String(steps.indexOf(activeStep) + 1).padStart(2, '0')}
              </p>
              <h3 id="process-step-title" className="font-dot mt-2 text-xl font-bold uppercase leading-tight text-white">{activeStep.title}</h3>
            </div>
            <button ref={closeStepButton} type="button" onClick={() => setActiveStep(null)} aria-label="Close process step"
              className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-zinc-300 transition hover:bg-white/[0.12] hover:text-white">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <p className="font-mono text-xs leading-6 text-zinc-300">{activeStep.description}</p>
        </div>
      )}
    </dialog>
  </div>;
}
