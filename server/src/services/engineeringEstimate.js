import { readFileSync } from 'node:fs';
import { rates } from '../db/reference.js';
import { HttpError } from '../utils/http.js';

export const estimateConfig = JSON.parse(readFileSync(new URL('../data/engineeringEstimateConfig.json', import.meta.url), 'utf8'));
const bounds = { length_m: [0.1, 25], width_m: [0.1, 15], depth_cm: [1, 40] };
const defects = ['shallow_pothole', 'deep_pothole', 'alligator_cracking', 'edge_break', 'depression', 'unknown'];
const methods = ['cold_mix_patch', 'bituminous_concrete_patch', 'wmm_plus_bc_reinstatement'];
const round = (n, places = 2) => Number(n.toFixed(places));
const text = (s, max = 240) => typeof s === 'string' && s.trim().length > 0 && s.length <= max && !/[\x00-\x1f<>]/.test(s);
const invalid = () => new HttpError(400, 'Invalid engineering dimensions or vision response.');

/** Reject rather than silently clamp hallucinated or malformed measurements. */
export function validateDimensions(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const result = {};
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const n = value[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw invalid();
    result[key] = round(n, 3);
  }
  return result;
}

export function validateVision(value) {
  if (typeof value === 'string') {
    if (value.length > 12000) throw invalid();
    try { value = JSON.parse(value.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')); } catch { throw invalid(); }
  }
  if (!value || !defects.includes(value.defect_type) || !['low', 'medium', 'high', 'critical'].includes(value.severity)
    || !methods.includes(value.recommended_repair_method)) throw invalid();
  const d = value.dimensions;
  const measured = validateDimensions(d);
  if (!text(d.reference_cue, 120) || !text(d.sizing_notes) || !['low', 'medium', 'high'].includes(d.confidence)) throw invalid();
  const flags = value.utility_or_drainage_flags ?? [];
  if (!Array.isArray(flags) || flags.length > 6 || !flags.every((s) => text(s, 160))) throw invalid();
  // One uncalibrated photo never warrants high metric confidence.
  const confidence = /none|assum|no scale|unknown|not visible|unavailable/i.test(d.reference_cue)
    || /no scale|depth assum|no reference/i.test(d.sizing_notes) ? 'low' : d.confidence === 'high' ? 'medium' : d.confidence;
  return { defect_type: value.defect_type, severity: value.severity,
    recommended_repair_method: value.recommended_repair_method, utility_or_drainage_flags: flags.map((s) => s.trim()),
    dimensions: { ...measured, reference_cue: d.reference_cue.trim(), confidence, sizing_notes: d.sizing_notes.trim() } };
}

/** Pure quantities + bundled-rate estimate; never manufactures material/labour prices. */
export function calculateEstimate(input, rateCard = rates, config = estimateConfig) {
  const d = { ...input.dimensions, ...validateDimensions(input.dimensions) };
  const confidence = ['low', 'medium', 'high'].includes(d.confidence) ? d.confidence : 'low';
  const area = round(d.length_m * d.width_m, 6);
  const volume = area * d.depth_cm / 100;
  const deep = d.depth_cm > config.wearing_course_cm;
  const method = input.temporary_patch ? 'cold_mix_patch' : input.corridor_resurfacing ? 'full_road_resurfacing' : deep ? 'wmm_plus_bc_reinstatement'
    : input.recommended_repair_method === 'cold_mix_patch' ? 'cold_mix_patch' : 'bituminous_concrete_patch';
  const repairType = method === 'cold_mix_patch' ? 'cold_mix_patch' : method === 'full_road_resurfacing' ? 'full_road_resurfacing' : 'hot_mix_dense_bituminous';
  const baseDepth = method === 'wmm_plus_bc_reinstatement' ? d.depth_cm - config.wearing_course_cm : 0;
  const asphaltDepth = d.depth_cm - baseDepth;
  const material = (item, spec, quantity, unit, rateKey) => {
    const rate = config.material_unit_rates_inr[rateKey];
    const priced = Number.isFinite(rate) && rate > 0;
    return { item, spec, quantity: round(quantity, 4), unit, unit_rate_inr: priced ? rate : null,
      amount_inr: priced ? round(quantity * rate) : null, pricing_status: priced ? 'configured_reference_only' : 'unit_rate_missing' };
  };
  const materials = [
    material('Tack coat / bitumen emulsion', 'Application area only; dosage and grade require engineer specification.', area, 'm²', 'tack_coat_sqm'),
    ...(baseDepth > 0 ? [material('WMM / granular base', baseDepth + ' cm provisional compacted base; grading requires field approval.', area * baseDepth / 100, 'm³', 'granular_base_cum')] : []),
    material(method === 'cold_mix_patch' ? 'Cold-mix asphalt' : 'Bituminous concrete', asphaltDepth + ' cm provisional compacted layer; density and mix design not assumed.', area * asphaltDepth / 100, 'm³', method === 'cold_mix_patch' ? 'cold_mix_cum' : 'bituminous_concrete_cum'),
  ];
  const rateKeys = [repairType, ...(baseDepth > 0 ? ['sub_base_stabilization'] : [])];
  if (!rateKeys.every((k) => Number.isFinite(rateCard[k]) && rateCard[k] > 0)
    || !Number.isFinite(rateCard.mobilization_overhead_pct) || rateCard.mobilization_overhead_pct < 0) throw invalid();
  const unitRate = rateKeys.reduce((sum, k) => sum + rateCard[k], 0);
  const rateItems = rateKeys.map((key) => ({ key, quantity: area, unit: 'm²', unit_rate_inr: rateCard[key], amount_inr: round(area * rateCard[key]) }));
  const bundled = round(rateItems.reduce((sum, item) => sum + item.amount_inr, 0));
  const overhead = round(bundled * rateCard.mobilization_overhead_pct / 100);
  const total = round(bundled + overhead);
  const pct = config.uncertainty_pct[confidence];
  const range = { min: round(total * (1 - pct / 100)), max: round(total * (1 + pct / 100)) };
  const assumptions = [
    'Approximate single-patch planning estimate, not a site measurement or an entire corridor bill. Duplicate reports are not added as separate areas.',
    config.source,
    'Provisional ' + config.wearing_course_cm + ' cm wearing course threshold; no density, bag size or emulsion dosage assumed.',
    rateCard.basis,
    'Bundled m² repair rates include unspecified material and execution costs. Material and labour splits are unavailable; listed quantities are not charged twice.',
    'Depth affects quantities and provisional base selection; no depth-specific rates are available. Verify layer scope before procurement.',
    'The ' + pct + '% planning range is configurable uncertainty, not a tax or statistical confidence interval. No GST or contingency added.',
    ...(input.temporary_patch ? ['Utility conflict: temporary safety patch only. Hold permanent resurfacing until clearance.'] : []),
  ];
  return { defect_type: defects.includes(input.defect_type) ? input.defect_type : 'unknown', severity: input.severity ?? 'medium',
    dimensions: { ...d, confidence }, estimation_source: input.estimation_source,
    surface_area_sqm: area, excavation_volume_cum: round(volume, 8), materials,
    recommended_repair_method: method, assumptions,
    rate_card_version: 'bbmpRates.json / illustrative-project-schedule-v1', rate_card_source: rateCard.basis,
    estimate_config_version: config.version,
    cost_breakdown: { materials_inr: null, labor_and_machinery_inr: null, bundled_repair_inr: bundled,
      mobilization_inr: overhead, mobilization_overhead_pct: rateCard.mobilization_overhead_pct, contingency_or_gst_inr: 0, total_inr: total, uncertainty_pct: pct, estimate_range_inr: range,
      pricing_basis: 'bundled_area_rates', rate_items: rateItems },
    repair_type: repairType, estimated_area_m2: area, unit_rate_inr: unitRate,
    rate_card_formula: area + ' m² × ₹' + unitRate + '/m² + ' + rateCard.mobilization_overhead_pct + '% mobilization (line items rounded to paise)',
    suggested_budget_min: range.min, suggested_budget_max: range.max,
  };
}

export function dimensionInput(cluster, reports, vision) {
  const override = cluster.ai_brief?.officer_override;
  if (override?.dimensions) return { defect_type: cluster.ai_brief.defect_type, severity: cluster.ai_brief.severity,
    recommended_repair_method: cluster.ai_brief.recommended_repair_method, ...vision, dimensions: override.dimensions, estimation_source: 'officer_override' };
  if (vision) return { ...vision, estimation_source: 'photo_vision' };
  const area = Math.max(0, ...reports.map((r) => Number(r.estimated_area_m2)).filter((n) => Number.isFinite(n) && n > 0));
  const usable = area >= 0.01 && area <= 375;
  const dims = usable ? { length_m: area > 225 ? area / 15 : Math.sqrt(area), width_m: area > 225 ? 15 : Math.sqrt(area), depth_cm: estimateConfig.fallback_dimensions.depth_cm } : estimateConfig.fallback_dimensions;
  return { defect_type: 'unknown', severity: cluster.priority, recommended_repair_method: 'cold_mix_patch', estimation_source: usable ? 'user_entered' : 'fallback_band',
    dimensions: { ...dims, confidence: 'low', reference_cue: 'none — no calibrated image estimate',
      sizing_notes: usable ? 'Largest stored report area (may be a form default); rectangular shape and depth assumed, not measured.' : 'Configurable default band; field dimensions required.' } };
}

export function attachEstimate(brief, input, cluster) {
  const calculated = calculateEstimate({ ...input, temporary_patch: !!cluster.dig_once_conflict, corridor_resurfacing: !!cluster.corridor_escalated });
  const scope = calculated.recommended_repair_method.replaceAll('_', ' ');
  return { ...brief, ...calculated, utility_or_drainage_flags: input.utility_or_drainage_flags ?? [],
    brief_summary: 'Approximate ' + scope + ' for one reported patch. Field verification and Ward Engineer sign-off required.',
    recommended_action: cluster.dig_once_conflict ? 'Consider a temporary cold-mix safety patch. Hold permanent resurfacing until utility clearance.' : 'Recommend ' + scope + ' for Ward Engineer review, subject to field measurements and scope verification.',
    base_timeline_days: calculated.repair_type === 'cold_mix_patch' ? 3 : calculated.repair_type === 'full_road_resurfacing' ? 12 : 6,
    tender_draft: { ...brief.tender_draft, title: scope + ' · ' + (cluster.road_name || cluster.ward_name || 'reported road'),
      repair_scope: 'Approximate single patch: ' + calculated.surface_area_sqm + ' m², ' + calculated.dimensions.depth_cm + ' cm depth. ' + scope + '. Verify dimensions and rate applicability on site; requires Ward Engineer sign-off.', requires_engineer_signoff: true },
    ...(cluster.corridor_escalated ? { corridor_scope_note: 'Corridor escalation remains active. This single-photo patch estimate does not quantify full-road resurfacing; commission a corridor survey separately.' } : {}),
  };
}

export function recalculateBrief(cluster, dimensions, now = new Date().toISOString()) {
  const old = cluster.ai_brief;
  if (!old?.dimensions) throw new HttpError(409, 'Generate a structured estimate before recalculating.');
  const d = { ...validateDimensions(dimensions), confidence: 'high', reference_cue: 'officer-confirmed dimensions', sizing_notes: 'Dimensions explicitly confirmed by the Ward Engineer; rate applicability still needs verification.' };
  const updated = attachEstimate(old, { ...old, dimensions: d, estimation_source: 'officer_override' }, cluster);
  const { original_estimate, override_history, officer_override, ...original } = old;
  return { ...updated, original_estimate: original_estimate ?? original, officer_override: { dimensions: d, confirmed_at: now },
    override_history: [...(override_history ?? []), { dimensions: d, confirmed_at: now, total_inr: updated.cost_breakdown.total_inr }].slice(-20) };
}
