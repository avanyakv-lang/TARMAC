import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';
import { LogOut, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { clearAccount, useAccount, validAccount } from '../../lib/accountApi.js';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useCivicSocket } from '../../lib/civicSocket.js';
import { cn } from '../../lib/cn.js';

const routes = [
  { to: '/', label: 'Overview', role: 'Demo user', initials: 'DU' },
  { to: '/citizen', label: 'Citizen', role: 'Citizen', initials: 'CI' },
  { to: '/govt', label: 'BBMP Govt', role: 'BBMP officer', initials: 'BB' },
  { to: '/contractor', label: 'Contractor', role: 'Contractor', initials: 'CO' },
];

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

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname, loggedInUser?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event) {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false);
    }
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  function handleLogout() {
    setMenuOpen(false);
    clearAccount(account?.token);
    navigate(route.to === '/' ? '/' : route.to);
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
      <div className="relative" ref={menuRef}>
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
          <nav aria-label="Main navigation" className="col-span-2 row-start-2 flex min-w-0 justify-center gap-0.5 rounded-full border border-white/10 bg-black/35 p-1 ring-1 ring-inset ring-white/5 dark:bg-black/45">
            <LayoutGroup id="main-nav">
              {routes.map(({ to, label: tabLabel }) => (
                <NavLink key={to} to={to} end className={({ isActive }) => cn('relative flex min-h-9 flex-1 items-center justify-center whitespace-nowrap rounded-full px-1.5 font-mono text-[10px] font-bold uppercase tracking-wider motion-safe:transition-colors min-[370px]:px-2', isActive ? 'text-white' : 'text-zinc-400 hover:text-white')}>
                  {({ isActive }) => (
                    <>
                      {isActive && <motion.span layoutId="active-route" aria-hidden="true" className="absolute inset-0 rounded-full border border-[#ff4d2e]/70 bg-[#ff4d2e] shadow-[0_0_16px_rgba(255,77,46,0.45)]" transition={{ type: 'spring', stiffness: 420, damping: 35 }} />}
                      <span className="relative">{tabLabel}</span>
                    </>
                  )}
                </NavLink>
              ))}
            </LayoutGroup>
          </nav>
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
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="Open profile menu"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] p-1 transition hover:border-white/30 hover:bg-white/[0.14] sm:pr-3"
              >
                <span className="grid size-6 place-items-center rounded-full bg-white/15 font-mono text-[10px] font-bold text-white" aria-hidden="true">{initials}</span>
                <span className="sr-only font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-200 sm:not-sr-only sm:max-w-20 sm:truncate">{label}</span>
              </button>
            )}
          </div>
        </motion.div>

        <AnimatePresence>
          {showProfile && menuOpen && (
            <motion.div
              role="menu"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.15 }}
              className="hardware-tile absolute right-0 top-[calc(100%+8px)] z-[1200] w-52 space-y-2.5 p-3 shadow-2xl"
            >
              <div className="border-b border-white/[0.08] pb-2">
                <p className="truncate font-mono text-xs font-bold text-white">{label}</p>
                {loggedInUser && (
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
                    {loggedInUser.role}{loggedInUser.demo ? ' · Demo' : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                role="menuitem"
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
