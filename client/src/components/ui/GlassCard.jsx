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
      className={cn('glass-panel relative isolate min-w-0 rounded-[18px]', variants[variant],
        hover && 'motion-safe:transition-all motion-safe:duration-200 motion-safe:hover:-translate-y-0.5 hover:border-[#ff4a1c]/40 hover:shadow-[0_8px_30px_rgba(0,0,0,0.5)]',
        className)}
      {...props}
    >
      {sheen && <span aria-hidden="true" className="card-sheen" />}
      {children}
    </section>
  );
}
