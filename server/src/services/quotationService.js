import { exposeBid } from './biddingService.js';
import { rates } from '../db/reference.js';

const materials = [
  ['VG-30 bitumen', /\bVG[\s-]?30\b/i, 19, 'Binder'],
  ['Polymer-modified bitumen', /\bPMB\b|polymer.modified bitumen/i, 19, 'Binder'],
  ['Dense bituminous macadam', /\bDBM\b|dense bituminous macadam/i, 17, 'Base layer'],
  ['Bituminous concrete', /\bBC\b|bituminous concrete/i, 16, 'Wearing course'],
  ['Wet mix macadam', /\bWMM\b|wet mix macadam/i, 13, 'Sub-base'],
  ['Mastic asphalt', /\bmastic asphalt\b/i, 12, 'Specialized wearing course'],
  ['Prime coat', /\bprime coat\b/i, 7, 'Primer'],
  ['Tack coat', /\btack coat\b/i, 9, 'Bond coat'],
  ['Cold mix', /\bcold[\s-]?mix\b/i, 16, 'Temporary patch'],
  ['Aggregate grading', /graded aggregate|aggregate grad|grading of aggregate/i, 6, 'Aggregate'],
  ['Compaction', /\bcompaction\b|\bvibratory roller\b/i, 9, 'Execution'],
  ['Layer thickness', /\b\d{2,3}\s*mm\b/i, 8, 'Thickness'],
  ['Quality tests', /\bdensity test|\bcore test|\bMarshall\b/i, 7, 'Testing'],
  ['Warranty', /\bwarranty\b|defects liability/i, 5, 'Warranty'],
];
const clip = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';

export function quotationEvidence(bid) {
  const text = bid.quotation_extracted_text ?? '';
  if (text.length <= 6000) return text;
  return text.slice(0, 4700) + '\n[…]\n' + text.slice(-1280);
}

function priceFairness(tender, bid) {
  const { price_inr: price } = bid;
  if (exposeBid(tender, bid).low_ball_warning) return [15, 'Suspiciously Low / Corner-Cutting Risk', 'Offer is more than 35% below the tender floor.'];
  if (price > tender.budget_max) {
    const over = price * 4 > tender.budget_max * 5;
    return [over ? 30 : 68, 'Overpriced', over ? 'Offer is more than 25% above the tender ceiling.' : 'Offer is above the tender ceiling.'];
  }
  if (price < tender.budget_min) return [90, 'Competitive', 'Offer is below the tender floor. Confirm quantities and scope.'];
  return [100, 'Fair & Grounded', null];
}

export function analyzeBidQuotation(tender, bid, modelEvidence) {
  const text = quotationEvidence(bid);
  const modelItems = Array.isArray(modelEvidence?.extracted_materials) ? modelEvidence.extracted_materials.slice(0, 14)
    .map((item) => ({ item: clip(item?.item, 100), spec: clip(item?.spec, 180), qty_or_rate: clip(item?.qty_or_rate, 100) }))
    .filter((item) => item.item && item.spec) : [];
  const evidence = [text, ...modelItems.map(({ item, spec, qty_or_rate }) => [item, spec, qty_or_rate].join(' '))];
  const positiveContext = (pattern, line) => pattern.test(line)
    && !/\b(?:without|exclude[ds]?|omitted|no|not specified|not included)\b/i.test(line);
  const detected = materials.flatMap(([item, pattern, weight, spec]) => {
    const line = evidence.flatMap((part) => part.split(/\r?\n|[;|]/)).find((entry) => positiveContext(pattern, entry));
    return line ? [{ item, weight, spec, qty_or_rate: clip(line, 180) }] : [];
  });
  const names = new Set(detected.map(({ item }) => item));
  const has = (key) => names.has(key);
  const hot = ['hot_mix_dense_bituminous', 'full_road_resurfacing'].includes(tender.repair_type);
  const corridor = tender.repair_type === 'full_road_resurfacing';
  const cold = tender.repair_type === 'cold_mix_patch';
  const coldSubstitute = hot && has('Cold mix') && !has('Dense bituminous macadam') && !has('Bituminous concrete');
  const lowGrade = has('VG-30 bitumen') || has('Polymer-modified bitumen') || cold || !hot ? 0 : 12;
  let materialScore = detected.reduce((total, { item, weight }) => total + (hot && item === 'Cold mix' ? 0 : weight), 0);
  if (has('VG-30 bitumen') && has('Polymer-modified bitumen')) materialScore -= 19;
  if (cold && has('Cold mix')) materialScore += 38;
  if (tender.repair_type === 'sub_base_stabilization' && has('Wet mix macadam')) materialScore += 34;
  materialScore = Math.max(0, Math.min(coldSubstitute ? 25 : 100, materialScore - lowGrade));

  const [priceScore, priceVerdict, pricingFlag] = priceFairness(tender, bid);
  const flags = [
    !bid.quotation_filename && 'No quotation file uploaded.',
    bid.quotation_filename && !text && !modelItems.length && 'No readable specification was available. Review the original document.',
    coldSubstitute && 'Cold-mix only is a temporary treatment for this hot-mix scope.',
    lowGrade > 0 && 'Hot-mix binder grade (such as VG-30 or PMB) is undocumented.',
    hot && !has('Tack coat') && 'Tack coat is undocumented.',
    corridor && !has('Prime coat') && 'Prime coat is undocumented. Confirm whether the exposed base requires it.',
    corridor && (!has('Dense bituminous macadam') || !has('Bituminous concrete')) && 'DBM base or BC wearing course is undocumented.',
    !has('Compaction') && 'Compaction method is undocumented.',
    pricingFlag,
  ].filter(Boolean);
  const strengths = [
    detected.length && detected.slice(0, 3).map(({ item }) => item).join(', ') + ' specified in the quotation.',
    has('Quality tests') && 'Includes quality testing.',
    has('Compaction') && 'Describes compaction.',
    priceScore === 100 && 'Bid is within the published tender budget band.',
  ].filter(Boolean).slice(0, 3);

  return {
    bid_id: bid.id, contractor_name: bid.contractor_name,
    material_score: materialScore, price_score: priceScore, price_verdict: priceVerdict,
    extracted_materials: modelItems.length ? modelItems : detected.map(({ weight, ...item }) => item),
    strengths, red_flags: flags, provider_status: modelItems.length ? 'live' : 'fallback',
  };
}

export function compareQuotations(tender, bids, bidAnalyses, model) {
  const pair = bids.map((bid, index) => ({ bid, analysis: bidAnalyses[index] }));
  const byMaterials = [...pair].sort((a, b) => b.analysis.material_score - a.analysis.material_score || a.bid.price_inr - b.bid.price_inr)[0];
  const byPrice = [...pair].sort((a, b) => a.bid.price_inr - b.bid.price_inr)[0];
  const score = ({ bid, analysis }) => 0.55 * analysis.material_score + 0.35 * analysis.price_score + 0.10 * bid.contractor_trust_score;
  const preferred = pair.filter(({ analysis }) => analysis.price_score > 15);
  const best = [...(preferred.length ? preferred : pair)].sort((a, b) => score(b) - score(a) || a.bid.price_inr - b.bid.price_inr)[0];
  const grounded = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  const budget = grounded.format(tender.budget_min) + '–' + grounded.format(tender.budget_max);
  const referenceRate = rates[tender.repair_type];
  const liveCount = bidAnalyses.filter(({ provider_status }) => provider_status === 'live').length;
  return {
    bid_analyses: bidAnalyses,
    provider_status: liveCount ? 'live' : 'fallback',
    ...(liveCount && { model }),
    recommendation: {
      recommended_bid_id: best.bid.id, recommended_contractor_name: best.bid.contractor_name,
      best_for_materials_bid_id: byMaterials.analysis.material_score > 0 ? byMaterials.bid.id : null,
      best_for_price_bid_id: byPrice.bid.id,
      overall_rationale: best.bid.contractor_name + ' leads the 55% materials, 35% price fairness, and 10% trust comparison with a material score of '
        + best.analysis.material_score + '/100 and a ' + grounded.format(best.bid.price_inr) + ' offer against the BBMP tender band of ' + budget + '. '
        + (best.analysis.red_flags[0] ?? 'Verify the quantities and paving specification before award.')
        + (best.bid.id !== byPrice.bid.id ? ' The lowest offer is ' + grounded.format(byPrice.bid.price_inr) + ' and scores ' + byPrice.analysis.material_score + '/100 for materials.' : ''),
      comparison_highlights: [
        ...(Number.isFinite(referenceRate) ? ['BBMP schedule reference: ' + grounded.format(referenceRate) + ' per m² for the stated repair type.'] : []),
        ...bidAnalyses.map(({ contractor_name, material_score, price_verdict }) => contractor_name + ' · ' + material_score + '/100 materials · ' + price_verdict),
      ],
    },
  };
}
