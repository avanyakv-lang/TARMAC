import { useEffect, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { NavLink } from 'react-router-dom';
import { cn } from '../../lib/cn.js';

const routes = [
  { to: '/', label: 'Overview' },
  { to: '/citizen', label: 'Citizen' },
  { to: '/govt', label: 'Government' },
  { to: '/contractor', label: 'Contractor' },
];

/** @param {{demoUser?: {label: string, initials: string}}} props */
export function TopNav({ demoUser = { label: 'Demo user', initials: 'DU' } }) {
  const connected = useLiveConnection();

  return (
    <header className="sticky top-0 z-[1100] border-b border-white/[0.08] bg-[#090D16]/90 backdrop-blur-xl">
      <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto] items-center gap-x-3 px-4 sm:px-7 lg:grid-cols-[1fr_auto_1fr]">
        <NavLink to="/" end className="flex w-fit items-center gap-2.5 py-3.5" aria-label="TARMAC homepage">
          <span className="tarmac-emblem" aria-hidden="true"><i /><i /></span>
          <span className="text-sm font-extrabold tracking-[0.18em]">TARMAC<span className="text-cyan-300">.</span></span>
        </NavLink>
        <nav aria-label="Main navigation" className="col-span-2 row-start-2 flex min-w-0 gap-1 overflow-x-auto lg:col-span-1 lg:col-start-2 lg:row-start-1">
          <LayoutGroup id="main-nav">
            {routes.map(({ to, label }) => (
              <NavLink key={to} to={to} end className={({ isActive }) => cn('relative flex min-h-11 flex-1 items-center justify-center whitespace-nowrap px-2.5 text-xs font-bold transition-colors sm:px-4 sm:text-sm lg:min-h-[4rem]', isActive ? 'text-cyan-200' : 'text-slate-400 hover:text-white')}>
                {({ isActive }) => (
                  <>
                    {label}
                    {isActive && <motion.span layoutId="active-route" className="absolute inset-x-2.5 bottom-0 h-0.5 bg-cyan-300 shadow-[0_0_14px_#06B6D4]" />}
                  </>
                )}
              </NavLink>
            ))}
          </LayoutGroup>
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-2.5 lg:col-start-3">
          <span role="status" className="inline-flex items-center gap-2 whitespace-nowrap font-mono text-[10px] uppercase tracking-wide text-slate-300">
            <span aria-hidden="true" className={cn('size-1.5 rounded-full', connected ? 'bg-signal-emerald shadow-[0_0_9px_#10B981]' : 'bg-traffic-amber')} />
            {connected ? 'Live' : 'Offline'}
          </span>
          <span className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] p-1 sm:pr-2.5">
            <span className="grid size-6 place-items-center rounded-full bg-agnes-indigo/20 font-mono text-[10px] font-semibold text-indigo-200" aria-hidden="true">{demoUser.initials}</span>
            <span className="sr-only text-xs font-semibold text-slate-300 min-[440px]:not-sr-only">{demoUser.label}</span>
          </span>
        </div>
      </div>
    </header>
  );
}

function useLiveConnection() {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let socket;
    let retry;
    let disposed = false;
    let delay = 1000;
    const url = new URL('/ws', window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

    function connect() {
      socket = new WebSocket(url);
      socket.onopen = () => {
        delay = 1000;
        setConnected(true);
      };
      socket.onclose = () => {
        if (disposed) return;
        setConnected(false);
        retry = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15000);
      };
    }

    connect();
    return () => {
      disposed = true;
      window.clearTimeout(retry);
      socket.onopen = null;
      socket.onclose = null;
      // Let a pending handshake settle before closing to avoid interrupting it.
      if (socket.readyState === WebSocket.CONNECTING) {
        socket.onopen = () => socket.close();
      } else {
        socket.close();
      }
    };
  }, []);

  return connected;
}
