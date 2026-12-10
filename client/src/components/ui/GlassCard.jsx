import { cn } from '../../lib/cn.js';

const variants = {
  default: '',
  ai: 'ai-glow-border',
  danger: 'border-hazard-crimson/30',
  success: 'border-signal-emerald/30',
};

/**
 * @param {import('react').ComponentPropsWithoutRef<'section'> & {
 *   variant?: 'default' | 'ai' | 'danger' | 'success',
 *   hover?: boolean,
 *   sheen?: boolean
 * }} props
 */
export function GlassCard({ variant = 'default', hover = false, sheen = false, className, children, ...props }) {
  return (
    <section
      className={cn('glass-panel relative isolate rounded-2xl', variants[variant],
        hover && 'motion-safe:transition hover:border-white/20 motion-safe:hover:-translate-y-0.5 hover:shadow-xl',
        className)}
      {...props}
    >
      {sheen && <span aria-hidden="true" className="card-sheen" />}
      {children}
    </section>
  );
}
