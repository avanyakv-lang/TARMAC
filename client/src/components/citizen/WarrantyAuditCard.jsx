import { Camera, CircleCheck, Clock3, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/cn.js';
import { GlassCard } from '../ui/GlassCard.jsx';
import { GlowButton } from '../ui/GlowButton.jsx';

export function warrantyMilestone(cluster) {
  return cluster.milestones?.find(({ stage }) => stage === 'warranty_20');
}

export function isAuditReady(cluster) {
  const milestone = warrantyMilestone(cluster);
  return Boolean(cluster.tender?.status === 'warranty_hold' && !['released', 'order_created'].includes(milestone?.status)
    && (milestone?.day50_ready || Date.parse(cluster.warranty?.day50_at) <= Date.now()));
}

export function WarrantyAuditCard({ cluster, receipt, t, onOpen }) {
  const milestone = warrantyMilestone(cluster);
  const paymentPending = receipt?.payment_pending || milestone?.day50_verified && milestone.status === 'order_created';
  const released = receipt?.released || milestone?.day50_verified && milestone.status === 'released';
  const verified = released || paymentPending;
  const ready = !verified && isAuditReady(cluster);
  const payout = paymentPending ? milestone?.razorpay_order_id ?? receipt?.milestone?.razorpay_order_id : receipt?.milestone?.razorpay_payout_id ?? milestone?.razorpay_payout_id;

  return (
    <GlassCard sheen variant={verified ? 'success' : 'default'} className={cn('p-4 sm:p-5',
      ready && 'citizen-audit-ready bg-gradient-to-br from-cyan-50 via-white to-emerald-50 dark:via-[#111827]', released && 'bg-gradient-to-br from-emerald-50 to-white dark:to-[#111827]')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-2xl', verified ? 'bg-emerald-100 text-emerald-800' : 'bg-cyan-100 text-cyan-900')}>
          {verified ? <CircleCheck size={21} aria-hidden="true" /> : <ShieldCheck size={21} aria-hidden="true" />}
        </span>
        <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', verified || ready ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900')}>
          {verified ? t.auditVerified : ready ? t.auditReady : t.status.warranty_hold}
        </span>
      </div>
      <h3 className="mt-3 text-lg font-bold leading-tight tracking-tight">{cluster.road_name || t.unnamedRoad}</h3>
      {verified ? (
        <motion.div initial={{ opacity: 0.75, y: 3 }} animate={{ opacity: 1, y: 0 }} className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900" role="status">
          <p className="font-mono font-bold">{paymentPending ? t.auditOrder : t.auditSuccess}</p>
          {receipt?.contractor && <p className="mt-1 font-mono text-sm">{t.auditTrust(receipt.contractor.trust_score)}</p>}
          {payout && <code aria-label={paymentPending ? t.testOrder : t.payout} className="mt-1.5 block break-all font-mono text-xs">{payout}</code>}
        </motion.div>
      ) : (
        <>
          <p className="mt-2 text-sm leading-6 text-slate-700">{ready ? t.auditPrompt : t.auditWaiting}</p>
          {ready ? <GlowButton className="mt-3" onClick={() => onOpen(cluster)}><Camera size={16} aria-hidden="true" />{t.auditButton}</GlowButton>
            : <Clock3 size={17} className="mt-3 text-slate-500" aria-hidden="true" />}
        </>
      )}
    </GlassCard>
  );
}
