import { found, number, requireThat } from '../utils/http.js';

export const isCorridorTender = (tender) => tender.repair_type === 'full_road_resurfacing';
const standardRepairs = new Set(['cold_mix_patch', 'hot_mix_dense_bituminous']);

export function requiredTenderTier(tender) {
  if (isCorridorTender(tender)) return 2;
  return tender.is_starter_tier || standardRepairs.has(tender.repair_type) ? 1 : 2;
}
const riskNote = 'Abandonment Risk Flagged';

export function exposeBid(tender, bid) {
  const paise = (amount) => BigInt(Math.round(amount * 100));
  const lowBall = paise(bid.price_inr) * 100n < paise(tender.budget_min) * 65n;
  const { quotation_file_data, quotation_object, quotation_extracted_text, quotation_analysis_json, ...publicBid } = bid;
  return { ...publicBid, quotation_attached: Boolean(bid.quotation_filename), low_ball_warning: lowBall, risk_note: lowBall ? riskNote : null };
}

export async function placeBid(tx, tenderId, userId, values, quotation = {}) {
  const tender = await found(tx, 'tenders', tenderId, 'Tender');
  requireThat(tender.status === 'open', 409, 'This tender is no longer accepting bids');
  const contractor = await found(tx, 'users', userId, 'Contractor');
  requireThat(contractor.role === 'contractor' && contractor.kyc_tier >= 1, 403, 'Verified contractor KYC is required');
  const eligible = contractor.kyc_tier >= requiredTenderTier(tender);
  requireThat(eligible, 403, 'Tier 2 KYC is required for corridor resurfacing and non-starter specialist work');
  const price = Number(number(values.price_inr, 'price_inr', { min: 0.01, max: 999999999999.99 }).toFixed(2));
  const days = number(values.timeline_days, 'timeline_days', { min: 1, max: 3650, integer: true });

  const existing = await tx.list('bids', { tender_id: tender.id });
  const prior = existing.find((bid) => bid.contractor_id === contractor.id);
  const { quotation_comparison_json, ...publicTender } = tender;
  if (prior) {
    const quoteFields = ['quotation_filename', 'quotation_mime_type', 'quotation_file_data', 'quotation_extracted_text'];
    const sameQuotation = quoteFields.every((key) => (prior[key] ?? null) === (quotation[key] ?? null))
      && (prior.quotation_object?.sha256_hash ?? null) === (quotation.quotation_object?.sha256_hash ?? null);
    requireThat(prior.price_inr === price && prior.timeline_days === days && sameQuotation, 409, 'This contractor already has a different bid for this tender');
    return { tender: publicTender, bid: exposeBid(tender, prior), bids: existing.map((bid) => exposeBid(tender, bid)), duplicate: true };
  }

  const bid = await tx.insert('bids', {
    tender_id: tender.id, contractor_id: contractor.id, contractor_name: contractor.name,
    contractor_tier: contractor.kyc_tier, contractor_trust_score: contractor.trust_score,
    price_inr: price, timeline_days: days, ...quotation,
  });
  const ranked = rankBids(tender, [...existing, bid]);
  const saved = [];
  for (const { id, ...scores } of ranked) {
    saved.push(exposeBid(tender, await tx.update('bids', id, scores)));
  }
  if (quotation_comparison_json) await tx.update('tenders', tender.id, { quotation_comparison_json: null });
  return { tender: publicTender, bid: saved.find((item) => item.id === bid.id), bids: saved, duplicate: false };
}

function rankBids(tender, bids) {
  const cheapest = Math.min(...bids.map(({ price_inr }) => price_inr));
  const fastest = Math.min(...bids.map(({ timeline_days }) => timeline_days));
  const scores = bids.map((bid) => {
    const price = rounded(60 * cheapest / bid.price_inr);
    const trust = rounded(25 * bid.contractor_trust_score / 100);
    const time = rounded(15 * fastest / bid.timeline_days);
    return {
      bid, price_score: price, trust_component: trust, time_score: time,
      composite_score: rounded(price + trust + time),
    };
  }).sort((a, b) => b.composite_score - a.composite_score
    || a.bid.created_at.localeCompare(b.bid.created_at) || a.bid.id.localeCompare(b.bid.id));

  return scores.map(({ bid, ...score }, index) => {
    const note = exposeBid(tender, bid).risk_note;
    return {
      id: bid.id,
      ...score,
      ai_ranking_explanation: 'Rank ' + (index + 1) + ' of ' + bids.length
        + ' with ' + score.composite_score + '/100: price ' + score.price_score + '/60, trust '
        + score.trust_component + '/25, timeline ' + score.time_score + '/15.'
        + (note ? ' ' + note + '.' : ''),
    };
  });
}

function rounded(value) {
  return Number(value.toFixed(3));
}

export function verifiedJobProgress(contractor) {
  const count = contractor.completed_jobs_count + 1;
  const promoted = contractor.kyc_tier === 1 && count >= 2;
  return {
    completed_jobs_count: count,
    kyc_tier: promoted ? 2 : contractor.kyc_tier,
    trust_score: Math.min(100, contractor.trust_score + 3 + (promoted ? 5 : 0)),
  };
}
