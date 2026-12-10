import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';

const ToastContext = createContext(null);
const tones = {
  info: [Info, 'text-cyan-300'],
  success: [CircleCheck, 'text-emerald-300'],
  error: [CircleAlert, 'text-red-300'],
};

/** @typedef {{title: string, message?: string, tone?: keyof typeof tones, duration?: number}} Toast */
const stackLimit = 4;

/** @param {{children: import('react').ReactNode}} props */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  /** @type {(toast: Toast) => void} */
  const notify = useCallback((toast) => {
    const item = { ...toast, id: nextId.current++ };
    setToasts((current) => [...current, item].slice(-stackLimit));
  }, []);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="pointer-events-none fixed inset-x-3 top-3 z-[1200] flex flex-col items-end gap-2 sm:left-auto sm:right-6 sm:top-6 sm:w-96" aria-label="Notifications">
        <AnimatePresence initial={false}>
          {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />)}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, dismiss }) {
  const [paused, setPaused] = useState(false);
  const [Icon, color] = tones[toast.tone] ?? tones.info;

  useEffect(() => {
    if (paused || toast.duration === 0) return undefined;
    const timer = window.setTimeout(() => dismiss(toast.id), toast.duration ?? 4500);
    return () => window.clearTimeout(timer);
  }, [dismiss, paused, toast.duration, toast.id]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
      }}
      className="glass-panel pointer-events-auto flex w-full items-start gap-3 rounded-xl p-4 shadow-xl"
    >
      <Icon size={18} aria-hidden="true" className={color} />
      <div className="min-w-0 flex-1" role={toast.tone === 'error' ? 'alert' : 'status'}>
        <p className="break-words text-sm font-bold">{toast.title}</p>
        {toast.message && <p className="mt-1 break-words text-xs leading-relaxed text-slate-300">{toast.message}</p>}
      </div>
      <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(toast.id)} className="rounded p-1 text-slate-400 hover:text-white">
        <X size={16} />
      </button>
    </motion.div>
  );
}

export function useToast() {
  const notify = useContext(ToastContext);
  if (!notify) throw new Error('useToast must be used within ToastProvider');
  return notify;
}
