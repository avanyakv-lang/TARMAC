import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Camera, ChevronDown, Compass, Download, HardHat, Landmark, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useAccount, validAccount } from '../../lib/accountApi.js';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useCivicSocket } from '../../lib/civicSocket.js';
import { cn } from '../../lib/cn.js';
import { isAppMode } from '../../utils/platform.js';

const allRoutes = [
  { to: '/', label: 'Overview', role: 'Demo user', initials: 'DU', icon: Compass },
  { to: '/citizen', label: 'Citizen', role: 'Citizen', initials: 'CI', icon: Camera },
  { to: '/govt', label: 'BBMP Govt', role: 'BBMP officer', initials: 'BB', icon: Landmark },
  { to: '/contractor', label: 'Contractor', role: 'Contractor', initials: 'CO', icon: HardHat },
];
const routes = isAppMode ? allRoutes.filter((r) => r.to !== '/govt') : allRoutes;

/** @param {{demoUser?: {label: string, initials: string}}} props */
export function TopNav({ demoUser }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const transport = useCivicSocket();
  const connected = transport !== 'offline';
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const ThemeIcon = dark ? Sun : Moon;
  const [menuOpen, setMenuOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const menuRef = useRef(null);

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

  const normalizedPath = pathname.replace(/\/$/, '') || '/';
  const route = routes.find(({ to }) => to === normalizedPath) ?? routes[0];
  const RouteIcon = route.icon;

  const account = useAccount();
  const role = route.to.slice(1);
  const accountName = ['citizen', 'contractor'].includes(role) && validAccount(account, role) ? account.user.name : '';
  const initialsForAccount = accountName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const { label, initials } = demoUser ?? { label: accountName || route.role, initials: initialsForAccount || route.initials };

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function onPointerDown(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-3 z-[1100] mx-auto w-full max-w-7xl px-3 sm:top-4 sm:px-7">
      <div className="frosted-chrome flex items-center justify-between gap-2 rounded-full px-3 py-2 sm:px-4">
        {/* Left: Brand */}
        <NavLink to="/" end className="flex min-h-10 w-fit shrink-0 items-center gap-2.5 rounded-full" aria-label="TARMAC homepage">
          <span className="tarmac-emblem" aria-hidden="true"><i /><i /></span>
          <span className="hidden font-mono text-sm font-bold tracking-[0.16em] text-ink dark:text-[#f2f2f2] min-[380px]:inline">
            TARMAC<span className="text-[#ff4a1c]">.</span>
          </span>
        </NavLink>

        {/* Center: View Dropdown */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Switch workspace view, current: ${route.label}`}
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex min-h-10 items-center gap-2 rounded-full border border-slate-200/80 bg-white/80 px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-ink transition-colors hover:border-[#ff4a1c]/50 dark:border-[#26262b] dark:bg-[#0b0b0d] dark:text-[#f2f2f2]"
          >
            <RouteIcon size={14} className="text-[#ff4a1c]" aria-hidden="true" />
            <span className="hidden sm:inline">{route.label}</span>
            <ChevronDown size={14} className={cn('text-[#8a8a93] transition-transform duration-150', menuOpen && 'rotate-180')} aria-hidden="true" />
          </button>

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                role="menu"
                aria-label="Workspace views"
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="absolute left-1/2 top-full z-50 mt-2 w-52 -translate-x-1/2 rounded-[18px] border border-slate-200 bg-white p-1.5 shadow-xl dark:border-[#26262b] dark:bg-[#141417]"
              >
                {routes.map((item) => {
                  const Icon = item.icon;
                  const active = item.to === normalizedPath;
                  return (
                    <button
                      key={item.to}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        navigate(item.to);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left font-mono text-xs font-semibold uppercase tracking-[0.1em] transition-colors',
                        active
                          ? 'bg-[#ff4a1c]/15 text-[#ff4a1c]'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-[#f2f2f2] dark:hover:bg-[#1c1c21]'
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Icon size={14} aria-hidden="true" />
                        {item.label}
                      </span>
                      {active && <span className="size-1.5 rounded-full bg-[#ff4a1c]" aria-hidden="true" />}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right: Install PWA (when available), LIVE SYNC indicator, Theme toggle, User chip */}
        <div className="flex items-center justify-end gap-1.5 sm:gap-2.5">
          {installPrompt && (
            <button
              type="button"
              onClick={installPwa}
              aria-label="Install TARMAC PWA"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#ff4a1c]/50 bg-[#ff4a1c]/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#ff4a1c] transition-colors hover:bg-[#ff4a1c] hover:text-[#0b0b0d]"
            >
              <Download size={13} aria-hidden="true" />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}
          <span
            role="status"
            aria-label={connected ? 'Live sync active' : 'Offline'}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/70 px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-700 dark:border-[#26262b] dark:bg-[#0b0b0d] dark:text-[#f2f2f2]"
          >
            <span
              aria-hidden="true"
              className={cn(
                'size-2 rounded-full',
                connected ? 'bg-[#ff4a1c] shadow-[0_0_8px_#ff4a1c]' : 'bg-amber-500'
              )}
            />
            <span className="hidden md:inline">{connected ? 'LIVE SYNC' : 'OFFLINE'}</span>
          </span>

          <motion.button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="grid min-h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border border-slate-200/80 bg-white/80 text-ink transition-colors hover:border-[#ff4a1c]/50 dark:border-[#26262b] dark:bg-[#0b0b0d] dark:text-[#f2f2f2]"
            whileTap={{ scale: 0.95 }}
          >
            <AnimatePresence initial={false} mode="wait">
              <motion.span
                key={theme}
                aria-hidden="true"
                initial={{ opacity: 0, rotate: -45 }}
                animate={{ opacity: 1, rotate: 0 }}
                exit={{ opacity: 0, rotate: 45 }}
                transition={{ duration: 0.13 }}
              >
                <ThemeIcon size={16} />
              </motion.span>
            </AnimatePresence>
          </motion.button>

          <span className="flex shrink-0 items-center gap-2 rounded-full border border-slate-200/80 bg-white/75 p-1 dark:border-[#26262b] dark:bg-[#0b0b0d] sm:pr-3">
            <span
              className="grid size-7 place-items-center rounded-full bg-[#ff4a1c]/15 font-mono text-[10px] font-bold text-[#ff4a1c]"
              aria-hidden="true"
            >
              {initials}
            </span>
            <span className="sr-only font-mono text-xs font-semibold text-slate-700 dark:text-[#f2f2f2] md:not-sr-only md:max-w-28 md:truncate">
              {label}
            </span>
          </span>
        </div>
      </div>
    </header>
  );
}
