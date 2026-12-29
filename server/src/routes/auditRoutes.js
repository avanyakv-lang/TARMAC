import { Router } from 'express';
import { choice, found, recordId } from '../utils/http.js';

const columns = ['id','cluster_id','created_at','defect_type','severity','lat','lng','elevation_type',
  'estimated_area_m2','road_name','ward_name','image_data_url','image_sha256','visual_hash','decision'];

export function csv(rows) {
  function cell(value) {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^(?:\s*[=+\-@]|[\t\r\n])/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"','""') + '"';
  }
  return [columns.join(','), ...rows.map(row => columns.map(key => cell(row[key])).join(','))].join('\r\n') + '\r\n';
}

async function dossier(tx, id) {
  const cluster = await found(tx, 'clusters', id, 'Cluster');
  const reports = await tx.list('reports', { cluster_id: id }, { mediaLinks: true });
  const tenders = await tx.list('tenders', { cluster_id: id });
  const timeline = reports.map(r => ({ at: r.created_at, action: 'reported', report_id: r.id, actor_id: r.user_id }));
  for (const tender of tenders) {
    const filter = { tender_id: tender.id };
    const bids = await tx.list('bids', filter, { mediaLinks: true });
    tender.bids = bids.map(({ id, contractor_id, contractor_name, price_inr, timeline_days, created_at }) =>
      ({ id, contractor_id, contractor_name, price_inr, timeline_days, created_at }));
    tender.milestones = await tx.list('milestones', filter, { mediaLinks: true });
    timeline.push({ at: tender.created_at, action: 'tender_created', tender_id: tender.id });
    for (const event of tender.approval_history ?? []) timeline.push({ ...event, tender_id: tender.id });
    for (const bid of bids) timeline.push({ at: bid.created_at, action: 'bid', bid_id: bid.id, actor_id: bid.contractor_id });
    for (const stage of tender.milestones) {
      for (const key of ['authorized_at','released_at']) {
        if (stage[key]) timeline.push({ at: stage[key], action: key.slice(0,-3), milestone_id: stage.id, stage: stage.stage });
      }
    }
  }
  timeline.sort((a,b) => a.at.localeCompare(b.at));
  return { cluster, reports, tenders, timeline };
}

export function auditRoutes(store, auth) {
  const router = Router();
  const govt = auth.roles('govt');
  router.get(['/audit/:id','/export/audit/:id'], govt, async (req,res) => {
    const id = recordId(req.params.id);
    choice(req.query.format ?? 'json', 'format', ['json']);
    const data = await store.transaction(tx => dossier(tx, id));
    res.set('Cache-Control','private, no-store');
    if (req.path.startsWith('/export/')) res.attachment('audit-' + id + '.json');
    res.json(data);
  });
  router.get('/export/reports', govt, async (req,res) => {
    const format = choice(req.query.format ?? 'json', 'format', ['json','csv']);
    const rows = await store.transaction(tx => tx.list('reports', {}, { mediaLinks: true }));
    const records = rows.map(row => Object.fromEntries(columns.map(key =>
      [key, key === 'decision' ? row.evidence_check?.decision ?? null : row[key]])));
    res.set('Cache-Control','private, no-store').attachment('reports.' + format);
    if (format === 'csv') return res.type('text/csv').send(csv(records));
    res.json(records);
  });
  return router;
}
