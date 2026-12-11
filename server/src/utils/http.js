import { toRecordId } from '../db/ledger.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function requireThat(condition, status, message, details) {
  if (!condition) throw new HttpError(status, message, details);
}

export function recordId(value, label = 'ID') {
  try {
    return toRecordId(value);
  } catch {
    throw new HttpError(400, label + ' must be a UUID');
  }
}

export function payload(body) {
  requireThat(body && typeof body === 'object' && !Array.isArray(body), 400, 'A JSON object is required');
  return body;
}

export function number(value, label, { min = 0, max = Infinity, integer = false } = {}) {
  requireThat(Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)),
    400, label + ' is outside its allowed range');
  return value;
}

export function choice(value, label, allowed) {
  requireThat(allowed.includes(value), 400, label + ' is invalid');
  return value;
}

export async function found(tx, name, id, label) {
  const item = await tx.get(name, id);
  requireThat(item, 404, label + ' not found');
  return item;
}

export function errorResponse(error, _req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: error.message, ...(error.details === undefined ? {} : { details: error.details }) });
  }
  if (error.name === 'MulterError') return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'Invalid proof upload or file too large' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body exceeds the upload limit' });
  if (error.code === 'REPORT_ID_CONFLICT') return res.status(409).json({ error: error.message });
  if (error.code === '23505') return res.status(409).json({ error: 'A record already exists for this operation' });
  if (error.code === '23503' || error.code === '23514') return res.status(409).json({ error: 'The ledger rejected this operation' });
  console.error('TARMAC request failed:', error);
  return res.status(500).json({ error: 'Unexpected server error' });
}
