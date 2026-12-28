import { useEffect, useState } from 'react';
import { ChevronLeft, Moon, Sun } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext.jsx';
import { useCivicSocket } from '../lib/civicSocket.js';

export function AndroidNav() {
  const { pathname } = useLocation();
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const ThemeIcon = dark ? Sun : Moon;
  const connected = useCivicSocket() !== 'offline';
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  const role = pathname === '/citizen' ? 'Citizen' : pathname === '/contractor' ? 'Contractor' : '';
  return <header className="sticky top-2 z-[1100] mx-auto w-full max-w-3xl px-3">
    <div className="frosted-chrome flex min-h-[60px] items-center justify-between gap-2 rounded-full py-1.5 pl-3 pr-2">
      <Link to="/" replace className="flex min-h-11 min-w-0 items-center gap-2 font-extrabold" aria-label="TARMAC homepage">
        {role ? <><ChevronLeft size={21} aria-hidden="true" />{role}</> : <>
          <span className="tarmac-emblem" aria-hidden="true"><i /><i /></span>
          <span className="text-[15px] tracking-[.12em]">TARMAC<span className="text-civic">.</span></span>
        </>}
      </Link>
      <div className="flex items-center gap-3">
        <span role="status" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <i className={'size-2 rounded-full ' + (online && connected ? 'bg-emerald-500' : 'bg-amber-500')} />
          {online ? connected ? 'Live sync' : 'Connecting' : 'Offline'}
        </span>
        <button type="button" className="frosted-chrome grid size-11 place-items-center rounded-full"
          onClick={toggleTheme} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
          <ThemeIcon size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>;
}
