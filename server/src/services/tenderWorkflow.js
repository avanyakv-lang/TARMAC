import { milestoneMode, simulatedRelease } from './escrowService.js';
import { exposeBid, verifiedJobProgress } from './biddingService.js';
import { minimumBackgroundConfidence } from './verificationService.js';
import { found, requireThat } from '../utils/http.js';

const MOBILIZATION = 'mobilization_30';
const COMPLETION = 'completion_50';
const WARRANTY = 'warranty_20';
const stages = [[MOBILIZATION, 30], [COMPLETION, 50], [WARRANTY, 20]];
const dayMs = 86400000;
const seedWhitefieldTenderId = '40000000-0000-4000-8000-000000000005';

export function withWorkflow(store, operation) {
  return store.transaction(async (tx) => {
    await tx.lockWorkflow();
    return operation(tx);
  });
}

export async function approveTender(tx, clusterId, repairScope, reason, officerId) {
  const cluster = await found(tx, 'clusters', clusterId, 'Cluster');
  const [existing] = await tx.list('tenders', { cluster_id: cluster.id });
  if (cluster.status === 'tender_open' && existing) return { tender: existing, cluster, duplicate: true };
  requireThat(cluster.status === 'pending_review' && !existing, 409, 'Only a pending cluster can publish a new tender');
  const brief = cluster.ai_brief;
  requireThat(brief?.tender_draft?.requires_engineer_signoff === true
    && brief.analyzed_report_count === cluster.report_count, 409, 'Generate a current engineering brief before approval');

  const tender = await tx.insert('tenders', {
    cluster_id: cluster.id, title: brief.tender_draft.title, repair_type: brief.repair_type,
    repair_scope: repairScope ?? brief.tender_draft.repair_scope, estimated_area_m2: brief.estimated_area_m2,
    budget_min: brief.suggested_budget_min, budget_max: brief.suggested_budget_max,
    rate_breakdown: { formula: brief.rate_card_formula, unit_rate_inr: brief.unit_rate_inr },
    base_timeline_days: brief.base_timeline_days, monsoon_delay_days: brief.monsoon_buffer_days,
    approval_reason: reason, approval_officer_id: officerId,
  });
  return { tender, cluster: await tx.update('clusters', cluster.id, { status: 'tender_open' }), duplicate: false };
}

export async function awardTender(tx, tenderId, bidId, escrow, reason, officerId) {
  const tender = await found(tx, 'tenders', tenderId, 'Tender');
  const bid = await found(tx, 'bids', bidId, 'Bid');
  requireThat(bid.tender_id === tender.id, 400, 'Bid does not belong to this tender');
  if (tender.winning_bid_id === bidId) {
    const milestones = await tx.list('milestones', { tender_id: tender.id });
    return { tender, bid: exposeBid(tender, bid), milestones, mode: milestoneMode(milestones.find(({ stage }) => stage === MOBILIZATION)), duplicate: true };
  }
  requireThat(tender.status === 'open' && !tender.winning_bid_id, 409, 'Tender has already been awarded or is not open');
  const cluster = await found(tx, 'clusters', tender.cluster_id, 'Cluster');
  requireThat(cluster.status === 'tender_open', 409, 'Cluster is not open for award');

  const awarded = await tx.update('tenders', tender.id, {
    status: 'awarded', winning_bid_id: bid.id, contractor_id: bid.contractor_id,
    award_reason: reason, award_officer_id: officerId,
  });
  const milestones = await createEscrow(tx, awarded.id, bid.price_inr, tx.now, escrow);
  await tx.update('clusters', cluster.id, { status: 'in_progress' });
  return { tender: awarded, bid: exposeBid(awarded, bid), milestones, mode: escrow.mode, duplicate: false };
}

export async function backfillSeedEscrow(store) {
  await withWorkflow(store, seedWhitefieldEscrow);
}

export async function seedWhitefieldEscrow(tx) {
  const tender = await tx.get('tenders', seedWhitefieldTenderId);
  if (!tender || tender.status !== 'awarded' || !tender.winning_bid_id) return;
  if ((await tx.list('milestones', { tender_id: tender.id })).length) return;
  const bid = await found(tx, 'bids', tender.winning_bid_id, 'Seed winning bid');
  await createEscrow(tx, tender.id, bid.price_inr, bid.created_at);
}

async function createEscrow(tx, tenderId, price, releasedAt, escrow) {
  const paise = Math.round(price * 100);
  const first = Math.round(paise * 30 / 100);
  const second = Math.round(paise * 50 / 100);
  const amounts = [first, second, paise - first - second];
  const initial = escrow ? await escrow.authorize({ tenderId, stage: MOBILIZATION, amount: first / 100, at: releasedAt }) : simulatedRelease(releasedAt);
  const result = [];
  for (const [index, [stage, percentage]] of stages.entries()) {
    result.push(await tx.insert('milestones', {
      tender_id: tenderId, stage, percentage, amount_inr: amounts[index] / 100,
      ...(index === 0 ? initial : {}),
    }));
  }
  return result;
}

export async function proofSite(tx, tenderId, contractorId) {
  const tender = await found(tx, 'tenders', tenderId, 'Tender');
  requireThat(tender.contractor_id === contractorId, 403, 'Only the awarded contractor can submit proof');
  requireThat(['awarded', 'proof_submitted'].includes(tender.status), 409, 'Tender is not accepting completion proof');
  return found(tx, 'clusters', tender.cluster_id, 'Cluster');
}

export async function submitProof(tx, tenderId, contractorId, { before, after, verification }) {
  const site = await proofSite(tx, tenderId, contractorId);
  const milestone = await getMilestone(tx, tenderId, COMPLETION);
  requireThat(!authorized(milestone), 409, 'Completion escrow has already been released');
  const passed = !verification.spam_filtered && !verification.fraud_alert
    && verification.bg_match_confidence > minimumBackgroundConfidence && verification.defects_remaining.length === 0;
  if (!passed) {
    // Record the diagnostic while the stage is locked. Preserve any earlier approved-for-review evidence.
    if (milestone.status === 'locked') {
      await tx.update('milestones', milestone.id, {
        bg_match_confidence: verification.bg_match_confidence / 100,
        defects_detected: verification.defects_remaining,
        proof_verification: verification,
      });
    }
    return { rejected: true, clusterId: site.id, verification };
  }

  const saved = await tx.update('milestones', milestone.id, {
    status: 'pending_approval', before_image_url: before.image_data_url, after_image_url: after.image_data_url,
    bg_match_confidence: verification.bg_match_confidence / 100,
    defects_detected: verification.defects_remaining, proof_verification: verification,
  });
  const tender = await tx.update('tenders', tenderId, { status: 'proof_submitted' });
  return { tender, milestone: saved, verification };
}

export async function approveCompletion(tx, tenderId, escrow, reason, officerId) {
  const tender = await found(tx, 'tenders', tenderId, 'Tender');
  const milestone = await getMilestone(tx, tender.id, COMPLETION);
  if (authorized(milestone)) return { tender, milestone, warranty: warrantyWindow(milestone), mode: milestoneMode(milestone), duplicate: true };
  requireThat(tender.status === 'proof_submitted' && milestone.status === 'pending_approval'
    && milestone.proof_verification && !milestone.proof_verification.spam_filtered
    && milestone.bg_match_confidence * 100 > minimumBackgroundConfidence
    && milestone.defects_detected?.length === 0,
  409, 'Verified completion proof is required before releasing escrow');

  const authorization = await escrow.authorize({ tenderId, stage: COMPLETION, amount: milestone.amount_inr, at: tx.now });
  const released = await tx.update('milestones', milestone.id, {
    ...authorization, approval_reason: reason, approval_officer_id: officerId,
  });
  const held = await tx.update('tenders', tender.id, { status: 'warranty_hold' });
  await tx.update('clusters', tender.cluster_id, { status: 'warranty_hold' });
  return { tender: held, milestone: released, warranty: warrantyWindow(released), mode: escrow.mode, duplicate: false };
}

export async function warrantyContext(tx, tenderId) {
  const tender = await found(tx, 'tenders', tenderId, 'Tender');
  const completion = await getMilestone(tx, tender.id, COMPLETION);
  const warranty = await getMilestone(tx, tender.id, WARRANTY);
  const window = warrantyWindow(completion);
  if (authorized(warranty) && warranty.day50_verified) {
    return { tender, completion, warranty, window, duplicate: true };
  }
  requireThat(tender.status === 'warranty_hold' && window, 409, 'Tender is not in warranty hold');
  requireThat(warranty.day50_ready || Date.parse(tx.now) >= Date.parse(window.day50_at), 409, 'Day-50 warranty check-in is not open yet');
  const site = await found(tx, 'clusters', tender.cluster_id, 'Cluster');
  return { tender, completion, warranty, window, site, duplicate: false };
}

export async function warrantyCheckIn(tx, tenderId, { capture, verification }, escrow, citizen) {
  const context = await warrantyContext(tx, tenderId);
  if (context.duplicate) return warrantyReceipt(context.tender, context.warranty, true);
  const { tender, warranty, completion } = context;
  requireThat(!verification.spam_filtered && capture.image_data_url !== completion.after_image_url,
    422, 'Warranty check-in requires a fresh, independent capture', verification);
  const captureFields = {
    day50_ready: true, day50_citizen_photo: capture.image_data_url,
    day50_citizen_id: citizen?.id, day50_citizen_name: citizen?.name,
    defects_detected: verification.defects_remaining, proof_verification: verification,
  };

  if (verification.defects_remaining.length) {
    const flagged = await tx.update('milestones', warranty.id, { ...captureFields, day50_verified: false });
    return { tender, milestone: flagged, verification, released: false, duplicate: false };
  }
  const contractor = await found(tx, 'users', tender.contractor_id, 'Contractor');
  const authorization = await escrow.authorize({ tenderId, stage: WARRANTY, amount: warranty.amount_inr, at: tx.now });
  const milestone = await tx.update('milestones', warranty.id, {
    ...captureFields, day50_verified: true, ...authorization,
  });
  const completed = await tx.update('tenders', tender.id, { status: 'completed' });
  await tx.update('clusters', tender.cluster_id, { status: 'closed' });
  const updatedContractor = await tx.update('users', contractor.id, verifiedJobProgress(contractor));
  return {
    ...warrantyReceipt(completed, milestone, false), verification,
    contractor: {
      id: updatedContractor.id, kyc_tier: updatedContractor.kyc_tier,
      completed_jobs_count: updatedContractor.completed_jobs_count, trust_score: updatedContractor.trust_score,
    },
  };
}

export async function markDay50(tx, tenderId) {
  const tender = await found(tx, 'tenders', tenderId, 'Tender');
  requireThat(tender.status === 'warranty_hold', 409, 'Tender is not in warranty hold');
  const completion = await getMilestone(tx, tenderId, COMPLETION);
  const warranty = await getMilestone(tx, tenderId, WARRANTY);
  const window = warrantyWindow(completion);
  requireThat(window && warranty.status === 'locked', 409, 'Warranty check-in cannot be opened yet');
  return {
    tender, warranty: window, duplicate: warranty.day50_ready,
    milestone: warranty.day50_ready ? warranty : await tx.update('milestones', warranty.id, { day50_ready: true }),
  };
}

export function warrantyWindow(completion) {
  const started = completion?.authorized_at ?? completion?.released_at;
  if (!started) return null;
  const time = Date.parse(started);
  return {
    started_at: started,
    day50_at: new Date(time + 50 * dayMs).toISOString(),
    warranty_ends_at: new Date(time + 60 * dayMs).toISOString(),
  };
}

async function getMilestone(tx, tenderId, stage) {
  const [milestone] = await tx.list('milestones', { tender_id: tenderId, stage });
  requireThat(milestone, 409, 'Tender escrow is not initialized');
  return milestone;
}

function authorized(milestone) {
  return milestone.status === 'released' || milestone.status === 'order_created';
}

export function warrantyReceipt(tender, milestone, duplicate) {
  return {
    tender, milestone, duplicate, mode: milestoneMode(milestone),
    released: milestone.status === 'released', payment_pending: milestone.status === 'order_created',
  };
}
