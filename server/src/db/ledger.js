import { randomUUID } from 'node:crypto';

const text = { kind: 'text' };
const uuid = { kind: 'uuid' };
const date = { kind: 'date' };
const bool = { kind: 'boolean' };
const json = { kind: 'json' };
const decimal = (min = 0, max = 999999999999.99, scale = 2) => ({ kind: 'number', min, max, scale });
const integer = (min = 0, max = 2147483647) => ({ kind: 'integer', min, max });
const oneOf = (...allowed) => ({ ...text, allowed });
const optional = (field) => ({ ...field, nullable: true });
const withDefault = (field, defaultValue) => ({ ...field, defaultValue });
const ref = (table) => ({ ...uuid, references: table });

const id = withDefault(uuid, () => randomUUID());
const created_at = withDefault(date, (now) => now);
const created = { id, created_at };
const latitude = { kind: 'number', min: -90, max: 90 };
const longitude = { kind: 'number', min: -180, max: 180 };

const severity = oneOf('high', 'medium', 'low');
const elevation = withDefault(oneOf('ground', 'flyover', 'underpass'), 'ground');
const zero = withDefault(integer(), 0);
const flag = withDefault(bool, false);
const kycTier = integer(1, 3);
const trust = decimal(0, 100);
const tags = {
  ward_no: optional(integer(1)), ward_name: optional(text), ward_system: optional(text),
  mla_name: optional(text), ward_engineer: optional(text),
};
const region = {
  region_id: optional(integer(1)), region_name: optional(text), region_status: optional(text),
};
const street = { road_name: optional(text), neighborhood: optional(text), geocode_source: optional(text) };

export const ledger = {
  users: {
    ...created,
    name: text,
    email: text,
    phone: optional(text),
    address: optional(text),
    password_hash: optional(text),
    role: oneOf('citizen', 'govt', 'contractor'),
    ward_assigned: optional(text),
    kyc_tier: optional(kycTier),
    completed_jobs_count: zero,
    trust_score: withDefault(trust, 70),
  },
  reports: {
    ...created,
    user_id: ref('users'),
    user_name: optional(text),
    watermark_hash: optional(text),
    image_sha256: optional(text),
    visual_hash: optional(text),
    evidence_check: optional(json),
    comparison: optional(json),
    ...region,
    description: optional(text), locality: optional(text), city: optional(text), state: optional(text),
    formatted_address: optional(text), address_status: optional(text),
    gps_accuracy_m: optional(decimal()), gps_precision_flag: optional(text), timestamp_flag: optional(text),
    capture_source: optional(text), captured_at: optional(date), server_received_at: optional(date), photo_url: optional(text),
    lat: latitude,
    lng: longitude,
    bearing: optional({ kind: 'number', min: 0, exclusiveMax: 360 }),
    elevation_type: elevation,
    image_data_url: optional(text),
    defect_type: oneOf('pothole', 'alligator_cracking', 'edge_break', 'waterlogging'),
    severity,
    estimated_area_m2: decimal(),
    ...street,
    ...tags,
    cluster_id: optional(ref('clusters')),
  },
  clusters: {
    ...created,
    ...region,
    defect_type: optional(text),
    center_lat: latitude,
    center_lng: longitude,
    elevation_type: elevation,
    ...street,
    ...tags,
    report_count: zero,
    upvote_count: zero,
    priority: withDefault(severity, 'low'),
    corridor_escalated: flag,
    status: withDefault(oneOf('pending_review', 'tender_open', 'in_progress', 'warranty_hold', 'closed'), 'pending_review'),
    sla_deadline: withDefault(date, (now) => new Date(Date.parse(now) + 48 * 3600000).toISOString()),
    sla_escalated: flag,
    dig_once_conflict: optional(json),
    ai_brief: optional(json),
  },
  report_photos: {
    ...created,
    report_id: ref('reports'), object_key: optional(text), photo_url: text,
    sha256_hash: text, mime_type: text, bytes: integer(1, 5242880),
    capture_source: oneOf('live_camera', 'gallery_upload'), captured_at: optional(date),
  },
  tenders: {
    ...created,
    cluster_id: ref('clusters'),
    title: text,
    repair_type: text,
    approval_history: optional(json),
    repair_scope: text,
    estimated_area_m2: decimal(),
    budget_min: decimal(),
    budget_max: decimal(),
    rate_breakdown: optional(json),
    base_timeline_days: integer(1),
    monsoon_delay_days: zero,
    status: withDefault(oneOf('open', 'awarded', 'proof_submitted', 'warranty_hold', 'completed'), 'open'),
    winning_bid_id: optional(ref('bids')),
    quotation_comparison_json: optional(json),
    contractor_id: optional(ref('users')),
  },
  bids: {
    ...created,
    tender_id: ref('tenders'),
    contractor_id: ref('users'),
    contractor_name: text,
    contractor_tier: kycTier,
    contractor_trust_score: trust,
    price_inr: decimal(0.01),
    timeline_days: integer(1),
    price_score: optional(decimal(0, 60, 3)),
    trust_component: optional(decimal(0, 25, 3)),
    time_score: optional(decimal(0, 15, 3)),
    composite_score: optional(decimal(0, 100, 3)),
    ai_ranking_explanation: optional(text),
    quotation_filename: optional(text),
    quotation_mime_type: optional(text),
    quotation_file_data: optional(text),
    quotation_object: optional(json),
    quotation_extracted_text: optional(text),
    quotation_analysis_json: optional(json),
  },
  dig_once_zones: {
    ...created,
    agency: text,
    work_type: text,
    scheduled_date: text,
    advice: text,
    geometry: json,
  },
  milestones: {
    id,
    tender_id: ref('tenders'),
    stage: oneOf('mobilization_30', 'completion_50', 'warranty_20'),
    percentage: integer(0, 100),
    amount_inr: decimal(),
    status: withDefault(oneOf('locked', 'pending_approval', 'released', 'order_created'), 'locked'),
    razorpay_payout_id: optional(text),
    razorpay_order_id: optional(text),
    payment_mode: optional(oneOf('razorpay_test_live', 'simulated')),
    authorized_at: optional(date),
    before_image_url: optional(text),
    after_image_url: optional(text),
    bg_match_confidence: optional(decimal(0, 1, 4)),
    defects_detected: optional(json),
    proof_verification: optional(json),
    day50_ready: flag,
    day50_citizen_photo: optional(text),
    day50_citizen_id: optional(ref('users')),
    day50_citizen_name: optional(text),
    day50_verified: flag,
    released_at: optional(date),
  },
};

export function fieldsFor(table) {
  if (!Object.hasOwn(ledger, table)) throw new TypeError('Unknown ledger table: ' + table);
  return ledger[table];
}

export function newRow(table, values, now) {
  const fields = fieldsFor(table);
  checkKeys(table, fields, values);
  const row = Object.fromEntries(Object.entries(fields).map(([name, field]) => {
    const fallback = field.defaultValue;
    const value = Object.hasOwn(values, name) ? values[name] : typeof fallback === 'function' ? fallback(now) : fallback;
    return [name, normalize(field, value, table + '.' + name)];
  }));
  validateRecord(table, row);
  return row;
}

export function changesFor(table, values) {
  const fields = fieldsFor(table);
  checkKeys(table, fields, values);
  if (Object.hasOwn(values, 'id')) throw new TypeError('Record IDs are immutable');
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, normalize(fields[name], value, table + '.' + name)]));
}

export function criteriaFor(table, values) {
  const fields = fieldsFor(table);
  const allowed = table === 'tenders' ? { ...fields, is_starter_tier: bool } : fields;
  checkKeys(table, allowed, values);
  return Object.fromEntries(Object.entries(values).map(([name, value]) => {
    if (allowed[name].kind === 'json') throw new TypeError('Ledger filters require scalar fields');
    return [name, normalize(allowed[name], value, table + '.' + name)];
  }));
}

export function toRecordId(value) {
  return normalize(uuid, value, 'id');
}

export function validateRecord(table, values) {
  if (table === 'tenders' && values.budget_min > values.budget_max) {
    throw new RangeError('Tender minimum budget exceeds maximum budget');
  }
  if (table === 'milestones' && values.percentage !== Number(values.stage.split('_').at(-1))) {
    throw new RangeError('Milestone percentage must match its stage');
  }
}

export function presentRow(table, row) {
  if (!row) return null;
  const fields = fieldsFor(table);
  const record = Object.fromEntries(Object.entries(fields).map(([name, field]) => {
    const value = row[name] ?? null;
    if (value != null && field.kind === 'number') return [name, Number(value)];
    if (value instanceof Date) return [name, value.toISOString()];
    return [name, value];
  }));
  if (table === 'reports') record.geom = point(record.lng, record.lat);
  if (table === 'clusters') record.geom = point(record.center_lng, record.center_lat);
  if (table === 'tenders') record.is_starter_tier = record.budget_max <= 50000;
  return record;
}

function point(lng, lat) {
  return { type: 'Point', coordinates: [lng, lat] };
}

function checkKeys(table, fields, values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new TypeError('Expected a ledger record');
  for (const name of Object.keys(values)) {
    if (!Object.hasOwn(fields, name)) throw new TypeError('Unknown field: ' + table + '.' + name);
  }
}

function normalize(field, value, label) {
  if (value == null) {
    if (field.nullable) return null;
    throw new TypeError(label + ' is required');
  }

  switch (field.kind) {
    case 'text':
      if (typeof value !== 'string' || value.includes('\0') || (field.allowed && !field.allowed.includes(value))) break;
      return value;
    case 'uuid':
      if (typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) return value.toLowerCase();
      break;
    case 'date':
      if ((typeof value === 'string' || value instanceof Date) && Number.isFinite(new Date(value).getTime())) return new Date(value).toISOString();
      break;
    case 'boolean':
      if (typeof value === 'boolean') return value;
      break;
    case 'json':
      return JSON.parse(JSON.stringify(value));
    case 'integer':
    case 'number': {
      if (!Number.isFinite(value) || (field.kind === 'integer' && !Number.isInteger(value))) break;
      const rounded = field.scale === undefined ? value : Number(value.toFixed(field.scale));
      if (rounded < (field.min ?? -Infinity) || rounded > (field.max ?? Infinity)
        || rounded >= (field.exclusiveMax ?? Infinity)) break;
      return rounded;
    }
  }
  throw new TypeError('Invalid value for ' + label);
}
