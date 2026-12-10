import { motion } from 'framer-motion';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/cn.js';

const variants = {
  primary: 'border-cyan-300/40 bg-cyan-300 text-canvas shadow-[0_0_24px_rgba(6,182,212,0.17)] hover:bg-cyan-200',
  secondary: 'border-white/10 bg-white/[0.06] text-slate-100 hover:border-white/20 hover:bg-white/10',
  ghost: 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white',
  danger: 'border-hazard-crimson/30 bg-hazard-crimson/15 text-red-200 hover:bg-hazard-crimson/25',
};

/**
 * @param {import('framer-motion').HTMLMotionProps<'button'> & {
 *   variant?: keyof typeof variants, loading?: boolean
 * }} props
 */
export function GlowButton({ variant = 'primary', loading = false, disabled = false, type = 'button', className, children, ...props }) {
  const unavailable = disabled || loading;
  return (
    <motion.button
      {...props}
      type={type}
      disabled={unavailable}
      aria-busy={loading || undefined}
      whileTap={unavailable ? undefined : { scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 450, damping: 28 }}
      className={cn('inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60', variants[variant], className)}
    >
      {loading && <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />}
      {children}
    </motion.button>
  );
}
