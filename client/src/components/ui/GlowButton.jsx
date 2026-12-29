import { motion } from 'framer-motion';
import { LoaderCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn.js';

const styles = {
  primary: 'border-[#ff4a1c] bg-[#ff4a1c] text-[#0b0b0d] shadow-[0_0_16px_rgba(255,74,28,0.22)] hover:bg-[#ff5e36] hover:shadow-[0_0_26px_rgba(255,74,28,0.45)]',
  secondary: 'border-slate-200 bg-white/80 text-ink shadow-sm hover:border-slate-300 hover:bg-white dark:border-[#26262b] dark:bg-[#141417] dark:text-[#f2f2f2] dark:hover:border-[#ff4a1c]/50 dark:hover:bg-[#1c1c21]',
  ghost: 'border-transparent text-blue-800 hover:bg-blue-50 dark:text-[#ff4a1c] dark:hover:bg-[#ff4a1c]/10',
  danger: 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300',
};

const MotionLink = motion.create(Link);

/**
 * @param {import('framer-motion').HTMLMotionProps<'button'> & {
 *   variant?: keyof typeof styles, loading?: boolean,
 *   to?: import('react-router-dom').To
 * }} props
 */
export function GlowButton({ variant = 'primary', loading = false, disabled = false, type = 'button', className, children, to, ...props }) {
  const unavailable = disabled || loading;
  const common = {
    whileHover: unavailable ? undefined : { scale: 1.02 },
    whileTap: unavailable ? undefined : { scale: 0.98 },
    transition: { type: 'spring', stiffness: 420, damping: 28 },
    className: cn('inline-flex min-h-11 w-fit max-w-full items-center justify-center gap-2 rounded-full border px-4 py-2 text-center text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60', styles[variant], className),
  };

  if (to && !unavailable) {
    return <MotionLink {...props} {...common} to={to}>{children}</MotionLink>;
  }

  return (
    <motion.button {...props} {...common} type={type} disabled={unavailable} aria-busy={loading || undefined}>
      {loading && <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />}
      {children}
    </motion.button>
  );
}
