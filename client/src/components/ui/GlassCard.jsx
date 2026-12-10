import { cn } from '../../lib/cn.js';

const variants = {
  default: '',
  ai: 'ai-glow-border',
  danger: '!border-rose-200',
  success: '!border-emerald-200',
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
      className={cn('glass-panel relative isolate min-w-0 rounded-3xl', variants[variant],
        hover && 'motion-safe:transition motion-safe:hover:-translate-y-0.5 hover:shadow-xl',
        className)}
      {...props}
    >
      {sheen && <span aria-hidden="true" className="card-sheen" />}
      {children}
    </section>
  );
}
