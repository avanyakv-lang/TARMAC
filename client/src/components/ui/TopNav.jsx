import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useAccount, validAccount } from '../../lib/accountApi.js';
import { NavLink, useLocation } from 'react-router-dom';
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
  const transport = useCivicSocket();
  const connected = transport !== 'offline';
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const ThemeIcon = dark ? Sun : Moon;
  const route = routes.find(({ to }) => to === pathname.replace(/\/$/, '') || to === pathname) ?? routes[0];
  const account = useAccount();
  const role = route.to.slice(1);
  const accountName = ['citizen', 'contractor'].includes(role) && validAccount(account, role) ? account.user.name : '';
  const initialsForAccount = accountName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const { label, initials } = demoUser ?? { label: accountName || route.role, initials: initialsForAccount || route.initials };

  return (
    <header className="sticky top-3 z-[1100] mx-auto w-full max-w-7xl px-3 sm:top-4 sm:px-7">
      <div className="frosted-chrome grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 rounded-[28px] px-3 py-2 sm:px-4 lg:grid-cols-[1fr_auto_1fr] lg:rounded-full">
        <NavLink to="/" end className="flex min-h-11 w-fit items-center gap-2.5 rounded-full" aria-label="TARMAC homepage">
          <span className="tarmac-emblem" aria-hidden="true"><i /><i /></span>
          <span className="text-[15px] font-extrabold tracking-[0.12em]">TARMAC<span className="text-civic">.</span></span>
        </NavLink>
        <nav aria-label="Main navigation" className="col-span-2 row-start-2 flex min-w-0 justify-center gap-0.5 rounded-full bg-slate-100/90 p-1 lg:col-span-1 lg:col-start-2 lg:row-start-1">
          <LayoutGroup id="main-nav">
            {routes.map(({ to, label: tabLabel }) => (
              <NavLink key={to} to={to} end className={({ isActive }) => cn('relative flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-full px-1.5 text-[11px] font-bold motion-safe:transition-colors min-[370px]:px-2 min-[370px]:text-xs md:px-4 lg:flex-initial', isActive ? 'text-ink' : 'text-slate-600 hover:text-ink')}>
                {({ isActive }) => (
                  <>
                    {isActive && <motion.span layoutId="active-route" aria-hidden="true" className="absolute inset-0 rounded-full border border-slate-900/[0.05] bg-white shadow-sm dark:border-white/10" transition={{ type: 'spring', stiffness: 420, damping: 35 }} />}
                    <span className="relative">{tabLabel}</span>
                  </>
                )}
              </NavLink>
            ))}
          </LayoutGroup>
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 sm:gap-3 lg:col-start-3">
          <span role="status" className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600">
            <span aria-hidden="true" className={cn('size-2 rounded-full ring-[3px]', connected ? 'bg-emerald-500 ring-emerald-100' : 'bg-amber-500 ring-amber-100')} />
            {transport === 'polling' ? 'Live sync' : connected ? 'Live' : 'Offline'}
          </span>
          <motion.button type="button" onClick={toggleTheme} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="frosted-chrome relative grid min-h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full text-ink hover:bg-white dark:hover:bg-slate-100"
            whileTap={{ scale: 0.95 }}>
            <AnimatePresence initial={false} mode="wait">
              <motion.span key={theme} aria-hidden="true" initial={{ opacity: 0, rotate: -45 }}
                animate={{ opacity: 1, rotate: 0 }} exit={{ opacity: 0, rotate: 45 }} transition={{ duration: 0.13 }}>
                <ThemeIcon size={17} />
              </motion.span>
            </AnimatePresence>
          </motion.button>
          <span className="flex shrink-0 items-center gap-2 rounded-full border border-slate-200/80 bg-white/75 p-1 sm:pr-3">
            <span className="grid size-7 place-items-center rounded-full bg-indigo-100 font-mono text-[10px] font-semibold text-indigo-800" aria-hidden="true">{initials}</span>
            <span className="sr-only text-xs font-bold text-slate-700 sm:not-sr-only sm:max-w-28 sm:truncate">{label}</span>
          </span>
        </div>
      </div>
    </header>
  );
}
