import { Router } from 'express';
import { digOnceRoutes } from './digOnceRoutes.js';
import { mediaRoutes, withMediaLinks } from './mediaRoutes.js';
import { isCorridorTender, exposeBid, requiredTenderTier } from '../services/biddingService.js';
import { warrantyWindow } from '../services/tenderWorkflow.js';
import { additionalWardLayer, wardLayer } from '../db/reference.js';
import { haversineMeters } from '../utils/geo.js';
import { choice, found, number, recordId, requireThat } from '../utils/http.js';

const dayMs = 86400000;
const wardDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function readRoutes({ store, auth, broadcast, demoMode, serverless }) {
  const router = Router();

  router.use(digOnceRoutes({ store, auth, broadcast }));
  router.use(mediaRoutes(store));
  router.get('/geo/wards', (req, res) => {
    const layer = choice(req.query.layer ?? 'bbmp', 'layer', ['bbmp', 'gba']);
    res.type('application/geo+json').send(layer === 'gba' ? additionalWardLayer : wardLayer);
  });
  router.get('/geo/ward', async (req, res) => {
    const { lat, lng } = req.query;
    requireThat(typeof lat === 'string' && lat.trim() && typeof lng === 'string' && lng.trim(), 400, 'lat and lng are required');
    const latitude = number(Number(lat), 'lat', { min: -90, max: 90 });
    const longitude = number(Number(lng), 'lng', { min: -180, max: 180 });
    res.json({ ward: await store.lookupWard(latitude, longitude) });
  });

  router.get('/clusters/nearby', async (req, res) => {
    const { lat, lng } = req.query;
    requireThat(typeof lat === 'string' && lat.trim() && typeof lng === 'string' && lng.trim(), 400, 'lat and lng are required');
    const latitude = number(Number(lat), 'lat', { min: -90, max: 90 });
    const longitude = number(Number(lng), 'lng', { min: -180, max: 180 });
    const elevation = choice(req.query.elevation_type ?? 'ground', 'elevation_type', ['ground', 'flyover', 'underpass']);
    const nearby = await store.transaction(async (tx) => {
      const rows = await tx.findNearbyClusters(latitude, longitude, elevation, 40, 5);
      const evidence = new Map((await tx.clusterEvidenceCounts(rows.map(({ id }) => id)))
        .map((entry) => [entry.cluster_id, entry]));
      return rows.map((cluster) => ({
        id: cluster.id,
        ward_name: cluster.ward_name,
        road_name: cluster.road_name,
        neighborhood: cluster.neighborhood,
        center_lat: cluster.center_lat,
        center_lng: cluster.center_lng,
        elevation_type: cluster.elevation_type,
        priority: cluster.priority,
        status: cluster.status,
        report_count: cluster.report_count,
        submission_count: cluster.submission_count ?? cluster.report_count,
        unique_citizen_count: evidence.get(cluster.id)?.unique_citizen_count ?? 0,
        distance_m: Math.round(haversineMeters(latitude, longitude, cluster.center_lat, cluster.center_lng)),
      }));
    });
    res.set('Cache-Control', 'no-store').json(nearby);
  });

  router.get('/govt/metrics', auth.roles('govt'), async (req, res) => {
    const ward = req.query.ward ?? 'all';
    requireThat(typeof ward === 'string' && ward.length > 0 && ward.length <= 200, 400, 'ward is invalid');
    const metrics = await store.transaction(async (tx) => {
      const clusters = await tx.list('clusters');
      const wards = [...new Set(clusters.map(({ ward_name }) => ward_name).filter(Boolean))].sort();
      const filtered = ward === 'all' ? clusters
        : ward === 'unmapped' ? clusters.filter(({ ward_name }) => !ward_name)
          : clusters.filter(({ ward_name }) => ward_name === ward);
      const rawReports = filtered.reduce((total, cluster) =>
        total + (cluster.submission_count ?? cluster.report_count), 0);
      const uniqueClusters = filtered.length;
      const prevented = Math.max(0, rawReports - uniqueClusters);
      return {
        raw_reports: rawReports,
        unique_clusters: uniqueClusters,
        redundant_tickets_prevented_percent: rawReports ? Number((prevented * 100 / rawReports).toFixed(1)) : 0,
        exact_photo_duplicates_blocked: filtered.reduce((total, cluster) =>
          total + (cluster.exact_photo_duplicate_count ?? 0), 0),
        wards,
        selected_ward: ward,
      };
    });
    res.set('Cache-Control', 'no-store').json(metrics);
  });

  router.get('/dashboard/stats', async (_req, res) => {
    res.json(await store.transaction(dashboard));
  });

  router.get('/clusters', async (req, res) => {
    const { status, ward } = req.query;
    const filters = {};
    if (status !== undefined) filters.status = choice(status, 'status', ['pending_review', 'tender_open', 'in_progress', 'warranty_hold', 'closed']);
    if (ward !== undefined) {
      requireThat(typeof ward === 'string' && ward.length > 0 && ward.length <= 200, 400, 'ward is invalid');
      filters.ward_name = ward;
    }
    const summary = req.query.view === 'summary';
    const clusters = await store.transaction(async (tx) => {
      const rows = await tx.list('clusters', filters);
      const photos = new Map((await tx.clusterPhotoSummaries()).map(({ cluster_id, ...counts }) => [cluster_id, counts]));
      const evidence = new Map((await tx.clusterEvidenceCounts(rows.map(({ id }) => id))).map((entry) => [entry.cluster_id, entry]));
      const reports = summary ? new Map() : grouped(await tx.list('reports', {}, { mediaLinks: true }), 'cluster_id');
      const tenders = grouped(await tx.list('tenders'), 'cluster_id');
      const bids = grouped(await tx.list('bids', {}, { mediaLinks: true }), 'tender_id');
      const milestones = grouped(await tx.list('milestones', {}, { mediaLinks: true }), 'tender_id');
      return rows.map((cluster) => {
        const [tender] = tenders.get(cluster.id) ?? [];
        const stages = milestones.get(tender?.id) ?? [];
        const counts = photos.get(cluster.id) ?? { photo_count: 0, thumbnail_url: null };
        return clusterRecord({ ...cluster, ...counts, ...evidence.get(cluster.id) }, reports.get(cluster.id) ?? [], tender, bids.get(tender?.id) ?? [],
          summary ? stages.map(({ before_image_url, after_image_url, day50_citizen_photo, ...stage }) => stage) : stages);
      });
    });
    res.json(clusters);
  });

  router.get('/clusters/:id/reports', async (req, res) => {
    const id = recordId(req.params.id, 'Cluster ID');
    const reports = await store.transaction(async (tx) => {
      await found(tx, 'clusters', id, 'Cluster');
      const rows = await tx.list('reports', { cluster_id: id }, { mediaLinks: true });
      const names = new Map();
      for (const { user_id, user_name } of rows) {
        if (!user_name && user_id && !names.has(user_id)) names.set(user_id, tx.get('users', user_id));
      }
      return Promise.all(rows.reverse().map(async (report) => ({
        id: report.id,
        cluster_id: id,
        photo_url: report.image_data_url || null,
        defect_type: report.defect_type,
        severity: report.severity,
        elevation: report.elevation_type,
        lat: report.lat,
        lng: report.lng,
        created_at: report.created_at,
        watermark_hash: report.watermark_hash,
        image_hash: report.image_hash,
        capture_source: report.capture_source,
        accuracy_m: report.accuracy_m,
        captured_at: report.captured_at,
        verification_json: report.verification_json,
        estimated_area_sqm: report.estimated_area_m2,
        reporter_name: report.user_name || (await names.get(report.user_id))?.name || null,
      })));
    });
    res.json(reports);
  });

  router.get('/clusters/:id', async (req, res) => {
    const id = recordId(req.params.id, 'Cluster ID');
    const detail = await store.transaction(async (tx) => {
      const cluster = await found(tx, 'clusters', id, 'Cluster');
      const reports = await tx.list('reports', { cluster_id: id }, { mediaLinks: true });
      const [tender] = await tx.list('tenders', { cluster_id: id });
      const bids = tender ? await tx.list('bids', { tender_id: tender.id }, { mediaLinks: true }) : [];
      const milestones = tender ? await tx.list('milestones', { tender_id: tender.id }) : [];
      const [evidence] = await tx.clusterEvidenceCounts([cluster.id]);
      return clusterRecord({ ...cluster, ...evidence }, reports, tender, bids, milestones);
    });
    res.json(serverless ? withMediaLinks(detail) : detail);
  });

  router.get('/contractor/jobs', auth.roles('contractor'), async (req, res) => {
    const jobs = await store.transaction(async (tx) => {
      const tenders = await tx.list('tenders', { contractor_id: req.user.id });
      return Promise.all(tenders.map(async (tender) => {
        const cluster = await found(tx, 'clusters', tender.cluster_id, 'Cluster');
        const milestones = await tx.list('milestones', { tender_id: tender.id });
        return clusterRecord(cluster, [], tender, [], milestones.map(({ day50_citizen_photo, ...milestone }) => {
          if (tender.status !== 'completed') return milestone;
          const { before_image_url, after_image_url, ...ledger } = milestone;
          return ledger;
        }));
      }));
    });
    res.set('Cache-Control', 'no-store').json({ user: req.user, jobs: serverless ? jobs.map(withMediaLinks) : jobs, demo_mode: demoMode });
  });

  router.get('/tenders', async (req, res) => {
    const { type, starter, corridor, status } = req.query;
    const filters = {};
    if (status !== undefined) filters.status = choice(status, 'status', ['open', 'awarded', 'proof_submitted', 'warranty_hold', 'completed']);
    const mode = type === undefined ? undefined : choice(type, 'type', ['starter', 'corridor', 'standard']);
    const starterFilter = starter === undefined ? undefined : choice(starter, 'starter', ['true', 'false']) === 'true';
    const corridorFilter = corridor === undefined ? undefined : choice(corridor, 'corridor', ['true', 'false']) === 'true';
    const tenders = (await store.list('tenders', filters)).map(tenderRecord)
      .filter((tender) => starterFilter === undefined || tender.is_starter_tier === starterFilter)
      .filter((tender) => corridorFilter === undefined || tender.is_corridor_resurfacing === corridorFilter)
      .filter((tender) => !mode || (mode === 'starter' && tender.is_starter_tier)
        || (mode === 'corridor' && tender.is_corridor_resurfacing)
        || (mode === 'standard' && !tender.is_corridor_resurfacing && !tender.is_starter_tier));
    res.json(tenders);
  });
  return router;
}

function clusterRecord(cluster, reports, tender, bids, milestones) {
  const ranked = tender ? bids.map((bid) => exposeBid(tender, bid)).sort((a, b) => b.composite_score - a.composite_score
    || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)) : [];
  const completion = milestones.find(({ stage }) => stage === 'completion_50');
  const brief = cluster.ai_brief ? { ...cluster.ai_brief } : null;
  if (brief) delete brief.analyzed_report_count;
  const escrowStages = ['mobilization_30', 'completion_50', 'warranty_20'];
  return {
    ...cluster,
    unique_citizen_count: cluster.unique_citizen_count ?? 0,
    evidence_count: cluster.evidence_count ?? cluster.report_count,
    ai_brief: brief, reports, tender: tender ? tenderRecord(tender) : null,
    ranked_bids: ranked, milestones: [...milestones].sort((a, b) => escrowStages.indexOf(a.stage) - escrowStages.indexOf(b.stage)),
    warranty: warrantyWindow(completion),
    sla_escalated_to: cluster.sla_escalated ? 'Zonal Commissioner' : null,
  };
}

function tenderRecord(tender) {
  const { quotation_comparison_json, ...publicTender } = tender;
  return { ...publicTender, is_corridor_resurfacing: isCorridorTender(tender), required_kyc_tier: requiredTenderTier(tender) };
}

function grouped(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  }
  return groups;
}

async function dashboard(tx) {
  const reports = await tx.list('reports');
  const clusters = await tx.list('clusters');
  const tenders = await tx.list('tenders');
  const milestones = await tx.list('milestones');
  const completions = milestones
    .filter(({ stage, status, authorized_at, released_at }) =>
      stage === 'completion_50' && (status === 'order_created' && authorized_at || status === 'released' && released_at))
    .map((milestone) => ({ ...milestone, completed_at: milestone.authorized_at ?? milestone.released_at }));
  const byCluster = new Map(clusters.map((cluster) => [cluster.id, cluster]));
  const byTender = new Map(tenders.map((tender) => [tender.id, tender]));
  const wardBreakdown = new Map();

  function wardEntry(name) {
    const wardName = name ?? 'Unassigned';
    if (!wardBreakdown.has(wardName)) {
      wardBreakdown.set(wardName, { ward_name: wardName, reports: 0, active_clusters: 0, verified_repairs: 0 });
    }
    return wardBreakdown.get(wardName);
  }
  for (const report of reports) wardEntry(report.ward_name).reports += 1;
  for (const cluster of clusters) if (cluster.status !== 'closed') wardEntry(cluster.ward_name).active_clusters += 1;
  for (const completion of completions) {
    const cluster = byCluster.get(byTender.get(completion.tender_id)?.cluster_id);
    wardEntry(cluster?.ward_name).verified_repairs += 1;
  }

  const since = Date.parse(tx.now);
  const reportDates = countDates(reports, 'created_at');
  const completionDates = countDates(completions, 'completed_at');
  const clusterDates = countDates(clusters, 'created_at');
  const trend = Array.from({ length: 30 }, (_, index) => {
    const date = wardDate.format(new Date(since - (29 - index) * dayMs));
    const known = datesThrough(clusterDates, date);
    const completed = datesThrough(completionDates, date);
    return {
      date, reports: reportDates.get(date) ?? 0, repairs_completed: completionDates.get(date) ?? 0,
      road_health_score: known === 0 ? 0 : Math.min(100, Math.round(100 * completed / known)),
    };
  });
  return {
    kpis: {
      total_reports: reports.length,
      active_clusters: clusters.filter(({ status }) => status !== 'closed').length,
      open_tenders: tenders.filter(({ status }) => status === 'open').length,
      active_tenders: tenders.filter(({ status }) => ['open', 'awarded', 'proof_submitted', 'warranty_hold'].includes(status)).length,
      escrow_released_inr: milestones.filter(({ status }) => status === 'released')
        .reduce((paise, { amount_inr }) => paise + Math.round(amount_inr * 100), 0) / 100,
      repairs_in_progress: clusters.filter(({ status }) => status === 'in_progress').length,
      verified_repairs: completions.length,
      sla_escalations: clusters.filter(({ sla_escalated }) => sla_escalated).length,
    },
    road_health_trend: trend,
    ward_breakdown: [...wardBreakdown.values()].sort((a, b) => a.ward_name.localeCompare(b.ward_name)),
  };
}

function countDates(rows, field) {
  const counts = new Map();
  for (const row of rows) {
    const key = wardDate.format(new Date(row[field]));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function datesThrough(counts, date) {
  let total = 0;
  for (const [day, count] of counts) if (day <= date) total += count;
  return total;
}
