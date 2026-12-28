import { CircleCheck, Clock3, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/cn.js';
import { ChromeCameraIcon } from './ChromeCameraIcon.jsx';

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
    <div className={cn('hardware-tile p-4',
      ready && 'citizen-audit-ready border-emerald-400/40', released && 'border-emerald-400/35')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl border',
          verified ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-white/[0.05] text-[#ff4d2e]')}>
          {verified ? <CircleCheck size={19} aria-hidden="true" /> : <ShieldCheck size={19} aria-hidden="true" />}
        </span>
        <span className={cn('rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider',
          verified || ready ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-amber-400/30 bg-amber-500/15 text-amber-300')}>
          {verified ? t.auditVerified : ready ? t.auditReady : t.status.warranty_hold}
        </span>
      </div>
      <h3 className="mt-3 text-base font-bold leading-tight tracking-tight text-white">{cluster.road_name || t.unnamedRoad}</h3>
      {verified ? (
        <motion.div initial={{ opacity: 0.75, y: 3 }} animate={{ opacity: 1, y: 0 }} className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-emerald-200" role="status">
          <p className="font-mono text-xs font-bold">{paymentPending ? t.auditOrder : t.auditSuccess}</p>
          {receipt?.contractor && <p className="mt-1 font-mono text-xs">{t.auditTrust(receipt.contractor.trust_score)}</p>}
          {payout && <code aria-label={paymentPending ? t.testOrder : t.payout} className="mt-1.5 block break-all font-mono text-[11px]">{payout}</code>}
        </motion.div>
      ) : (
        <>
          <p className="mt-2 font-mono text-xs leading-5 text-zinc-400">{ready ? t.auditPrompt : t.auditWaiting}</p>
          {ready ? (
            <button
              type="button"
              onClick={() => onOpen(cluster)}
              className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-[#ff4d2e]/70 bg-[#ff4d2e] px-4 font-mono text-[11px] font-bold uppercase tracking-wider text-white"
            >
              <ChromeCameraIcon size="sm" />{t.auditButton}
            </button>
          ) : (
            <Clock3 size={16} className="mt-3 text-zinc-500" aria-hidden="true" />
          )}
        </>
      )}
    </div>
  );
}
