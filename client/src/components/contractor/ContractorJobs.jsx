import { motion, useReducedMotion } from 'framer-motion';
import { GlassCard } from '../ui/GlassCard.jsx';
import { GlowButton } from '../ui/GlowButton.jsx';
import { StatusBadge } from '../ui/StatusBadge.jsx';
import { clusterName, rupees } from '../govt/govtApi.js';
import { ProofComparison } from './ProofStudio.jsx';

const stages = [
  ['mobilization_30', '30% Mobilization'],
  ['completion_50', '50% Completion'],
  ['warranty_20', '20% 60-Day Warranty'],
];
const stageStatus = { released: 'Released', order_created: 'Test order · Awaiting payment', locked: 'Held', pending_approval: 'Pending engineer approval' };

export function ContractorJobs({ jobs, openProof }) {
  const noMotion = useReducedMotion();
  return <section aria-labelledby="contractor-jobs">
    <h2 id="contractor-jobs" className="mb-4 text-2xl font-bold tracking-tight">Active jobs &amp; escrow</h2>
    {jobs.length === 0 && <GlassCard className="p-5 text-sm text-slate-600">Awarded work and warranty milestones will appear here.</GlassCard>}
    <div className="space-y-4">
      {jobs.map((job) => {
        const { tender, milestones } = job;
        const completion = milestones.find(({ stage }) => stage === 'completion_50');
        const verification = completion?.proof_verification ?? (completion?.bg_match_confidence != null ? {
          bg_match_confidence: Math.round(completion.bg_match_confidence * 1000) / 10, defects_remaining: completion.defects_detected,
        } : null);
        return <GlassCard key={tender.id} className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-bold">{clusterName(job)}</h3>
            <StatusBadge status={job.status} />
          </div>
          <p className="text-xs text-slate-600">{tender.title}</p>
          <ol className="space-y-2" aria-label="Escrow milestones">
            {stages.map(([stage, label]) => {
              const milestone = milestones.find((item) => item.stage === stage);
              const identifier = milestone?.razorpay_order_id || milestone?.razorpay_payout_id;
              return <motion.li layout={!noMotion} key={stage} className={'rounded-xl border p-2.5 text-xs ' + (milestone?.status === 'released' ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50')}>
                <div className="flex flex-wrap justify-between gap-1 font-bold"><span className="font-mono">{label}</span><span className="font-mono">{milestone ? rupees.format(milestone.amount_inr) : '—'}</span></div>
                <p className="mt-1 text-slate-700">{stageStatus[milestone?.status] ?? 'Awaiting escrow'}{milestone?.status === 'released' && milestone?.razorpay_payout_id && ' · Simulated payout'}</p>
                {identifier && <code className="mt-1 block break-all text-[11px]">{identifier}</code>}
              </motion.li>;
            })}
          </ol>
          {tender.status === 'awarded' && <GlowButton onClick={() => openProof(job)}>Open proof studio</GlowButton>}
          {(verification || (completion?.before_image_url && completion?.after_image_url)) && <ProofComparison before={completion.before_image_url} after={completion.after_image_url} verification={verification} />}
        </GlassCard>;
      })}
    </div>
  </section>;
}
