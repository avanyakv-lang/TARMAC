import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';
import { ChevronDown, LogOut, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { clearAccount, saveAccount, useAccount, validAccount } from '../../lib/accountApi.js';
import { api } from '../../lib/citizenApi.js';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useCivicSocket } from '../../lib/civicSocket.js';
import { cn } from '../../lib/cn.js';

const routes = [
  { to: '/', label: 'Overview', role: 'Demo user', initials: 'DU' },
  { to: '/citizen', label: 'Citizen', role: 'Citizen', initials: 'CI' },
  { to: '/govt', label: 'BBMP Govt', role: 'BBMP officer', initials: 'BB' },
  { to: '/contractor', label: 'Contractor', role: 'Contractor', initials: 'CO' },
];
const portalTypes = { citizen: 'Citizen Portal', contractor: 'Contractor Portal', govt: 'BBMP Govt Portal' };

/** @param {{demoUser?: {label: string, initials: string}}} props */
export function TopNav({ demoUser }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const transport = useCivicSocket();
  const connected = transport !== 'offline';
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const ThemeIcon = dark ? Sun : Moon;
  const route = routes.find(({ to }) => to === '/' ? pathname === '/' : pathname.startsWith(to)) ?? routes[0];
  const account = useAccount();
  const hasValidSession = account?.user?.role && validAccount(account, account.user.role);
  const loggedInUser = hasValidSession ? account.user : null;
  const accountName = loggedInUser?.name ?? '';
  const initialsForAccount = accountName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const showProfile = Boolean(demoUser || loggedInUser);
  const label = demoUser?.label ?? accountName;
  const initials = demoUser?.initials ?? initialsForAccount;
  const profileEmail = loggedInUser?.email === loggedInUser?.id + '@accounts.tarmac.invalid' ? '' : loggedInUser?.email ?? '';

  const [menuOpen, setMenuOpen] = useState(false);
  const [portalMenuOpen, setPortalMenuOpen] = useState(false);
  const [emailDraft, setEmailDraft] = useState(profileEmail);
  const [emailBusy, setEmailBusy] = useState(false);
  const [profileMessage, setProfileMessage] = useState(null);
  const menuRef = useRef(null);
  const portalMenuButton = useRef(null);
  const profileMenuButton = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
    setPortalMenuOpen(false);
  }, [pathname, loggedInUser?.id]);

  useEffect(() => {
    if (!menuOpen && !portalMenuOpen) return;
    function onPointerDown(event) {
      if (menuRef.current?.contains(event.target)) return;
      setMenuOpen(false);
      setPortalMenuOpen(false);
    }
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen, portalMenuOpen]);

  function handleLogout() {
    setMenuOpen(false);
    setPortalMenuOpen(false);
    clearAccount(account?.token);
    navigate(route.to === '/' ? '/' : route.to);
  }

  async function updateEmail(event) {
    event.preventDefault();
    setEmailBusy(true);
    setProfileMessage(null);
    try {
      const updated = await api('/auth/profile', {
        method: 'PATCH', body: { email: emailDraft }, token: account.token,
      });
      if (updated.user?.id !== loggedInUser.id || !validAccount(updated, loggedInUser.role)) {
        throw new Error('The profile update returned an invalid account.');
      }
      saveAccount(updated);
      setEmailDraft(updated.user.email);
      setProfileMessage({ error: false, text: 'Email ID updated.' });
    } catch (error) {
      setProfileMessage({ error: true, text: error.message });
    } finally {
      setEmailBusy(false);
    }
  }

  const reduceMotion = useReducedMotion();
  const { scrollY } = useScroll();
  const smoothScroll = useSpring(scrollY, { stiffness: 260, damping: 32, mass: 0.5 });
  const navScale = useTransform(smoothScroll, [0, 140], [1, 0.985]);
  const navY = useTransform(smoothScroll, [0, 140], [0, -2]);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => scrollY.on('change', (latest) => {
    setScrolled(latest > 16);
  }), [scrollY]);

  return (
    <header className="sticky top-3 z-[1100] mx-auto w-full max-w-[28rem] px-3">
      <div className="relative" ref={menuRef} onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        if (portalMenuOpen) {
          setPortalMenuOpen(false);
          portalMenuButton.current?.focus({ preventScroll: true });
        } else if (menuOpen) {
          setMenuOpen(false);
          profileMenuButton.current?.focus({ preventScroll: true });
        }
      }}>
        <motion.div
          data-scrolled={scrolled}
          style={reduceMotion ? undefined : { scale: navScale, y: navY, transformOrigin: 'center top' }}
          className="topnav-glass grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 rounded-[28px] px-3 py-2 will-change-transform"
        >
          <span aria-hidden="true" className="topnav-glass-base" />
          <span aria-hidden="true" className="topnav-glass-edges" />
          <NavLink to="/" end className="flex min-h-11 w-fit items-center gap-2.5 rounded-full" aria-label="TARMAC homepage">
            <span className="tarmac-emblem" aria-hidden="true"><i /><i /></span>
            <span className="font-dot text-[16px] font-bold uppercase tracking-[0.1em]">TARMAC<span className="text-[#ff4d2e]">.</span></span>
          </NavLink>
          <button ref={portalMenuButton} type="button" aria-expanded={portalMenuOpen} aria-controls="portal-switcher-options"
            aria-label={'Current portal: ' + route.label + '. Select a portal'}
            onClick={() => { setMenuOpen(false); setPortalMenuOpen((open) => !open); }}
            className="col-span-2 row-start-2 mx-auto flex min-h-8 items-center gap-2 rounded-full border border-[#ff4d2e]/35 bg-black/50 px-3 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-100 shadow-[0_0_14px_rgba(255,77,46,0.12)] transition hover:border-[#ff4d2e]/65 hover:bg-black/65">
            <span className="signal-dot" aria-hidden="true" />
            {route.label}
            <ChevronDown size={12} className={cn('transition-transform duration-200', portalMenuOpen && 'rotate-180')} aria-hidden="true" />
          </button>
          <div className="col-start-2 row-start-1 flex items-center justify-end gap-2">
            <span role="status" className="inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              <span aria-hidden="true" className={cn('size-2 rounded-full', connected ? 'bg-[#ff4d2e] shadow-[0_0_8px_rgba(255,77,46,0.85)]' : 'bg-amber-500')} />
              {transport === 'polling' ? 'Live sync' : connected ? 'Live' : 'Offline'}
            </span>
            <motion.button type="button" onClick={toggleTheme} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="relative grid min-h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-white/15 bg-white/[0.06] text-zinc-100 hover:border-white/30 hover:bg-white/[0.12]"
              whileTap={{ scale: 0.95 }}>
              <AnimatePresence initial={false} mode="wait">
                <motion.span key={theme} aria-hidden="true" initial={{ opacity: 0, rotate: -45 }}
                  animate={{ opacity: 1, rotate: 0 }} exit={{ opacity: 0, rotate: 45 }} transition={{ duration: 0.13 }}>
                  <ThemeIcon size={15} />
                </motion.span>
              </AnimatePresence>
            </motion.button>
            {showProfile && (
              <button
                ref={profileMenuButton}
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="dialog"
                aria-controls="account-profile-dialog"
                aria-label="Open profile menu"
                onClick={() => {
                  const opening = !menuOpen;
                  setPortalMenuOpen(false);
                  if (opening) {
                    setEmailDraft(profileEmail);
                    setProfileMessage(null);
                  }
                  setMenuOpen(opening);
                }}
                className="flex shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] p-1 transition hover:border-white/30 hover:bg-white/[0.14] sm:pr-3"
              >
                <span className="grid size-6 place-items-center rounded-full bg-white/15 font-mono text-[10px] font-bold text-white" aria-hidden="true">{initials}</span>
                <span className="sr-only font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-200 sm:not-sr-only sm:max-w-20 sm:truncate">{label}</span>
              </button>
            )}
          </div>
        </motion.div>

        <div id="portal-switcher-options" className="absolute left-1/2 top-[calc(100%+8px)] z-[1200] -translate-x-1/2">
          <AnimatePresence>
            {portalMenuOpen && (
              <motion.nav aria-label="Portal navigation"
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.15 }}
                className="hardware-tile grid w-48 gap-1 p-1.5 shadow-2xl">
                {routes.map(({ to, label: portalLabel }) => (
                  <NavLink key={to} to={to} end onClick={() => setPortalMenuOpen(false)}
                    className={({ isActive }) => cn('flex min-h-10 items-center rounded-xl px-3 font-mono text-[10px] font-bold uppercase tracking-wider transition',
                      isActive ? 'bg-[#ff4d2e] text-white' : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white')}>
                    {portalLabel}
                  </NavLink>
                ))}
              </motion.nav>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {showProfile && menuOpen && (
            <motion.div
              id="account-profile-dialog"
              role="dialog"
              aria-label="Account profile"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.15 }}
              className="hardware-tile absolute right-0 top-[calc(100%+8px)] z-[1200] w-72 max-w-[calc(100vw-1.5rem)] space-y-2.5 p-3 shadow-2xl"
            >
              <div className="border-b border-white/[0.08] pb-2">
                <p className="truncate font-mono text-xs font-bold text-white">{loggedInUser?.name ?? label}</p>
                {loggedInUser?.demo && <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">Demo account</p>}
              </div>
              {loggedInUser && (
                <dl className="grid gap-2 border-b border-white/[0.08] pb-2 font-mono text-[10px]">
                  <ProfileField label="Person name" value={loggedInUser.name} />
                  <ProfileField label="Phone number" value={loggedInUser.phone || 'Not provided'} />
                  <ProfileField label="Email ID" value={profileEmail || 'Not provided'} />
                  <ProfileField label="Portal type" value={portalTypes[loggedInUser.role] ?? loggedInUser.role} />
                </dl>
              )}
              {loggedInUser && !loggedInUser.demo && (
                <form className="grid gap-2" onSubmit={updateEmail}>
                  <label htmlFor="account-profile-email" className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Update email ID
                  </label>
                  <input
                    id="account-profile-email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                    value={emailDraft}
                    onChange={(event) => setEmailDraft(event.target.value)}
                    className="min-h-10 w-full rounded-xl border border-white/15 bg-black/30 px-2.5 font-mono text-[11px] text-white placeholder:text-zinc-500 focus:border-[#ff4d2e] focus:outline-none"
                    placeholder="name@example.com"
                  />
                  {profileMessage && <p role={profileMessage.error ? 'alert' : 'status'} className={profileMessage.error ? 'text-[10px] text-rose-300' : 'text-[10px] text-emerald-300'}>{profileMessage.text}</p>}
                  <button
                    type="submit"
                    disabled={emailBusy}
                    className="min-h-9 rounded-xl border border-white/15 bg-white/[0.06] px-3 font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-100 transition hover:bg-white/[0.12] disabled:opacity-60"
                  >
                    {emailBusy ? 'Saving…' : 'Save email'}
                  </button>
                </form>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-9 w-full items-center justify-center gap-2 rounded-xl border border-[#ff4d2e]/50 bg-[#ff4d2e]/15 px-3 font-mono text-[11px] font-bold uppercase tracking-wider text-[#ff8b73] transition hover:bg-[#ff4d2e] hover:text-white"
              >
                <LogOut size={14} aria-hidden="true" />
                Logout
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}

function ProfileField({ label, value }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
      <dt className="uppercase tracking-wider text-zinc-400">{label}</dt>
      <dd className="break-words font-semibold text-white">{value}</dd>
    </div>
  );
}
