import { inspectNearby } from '../services/deduplicationService.js';
import { minimumBackgroundConfidence } from '../services/verificationService.js';
import { Router } from 'express';
import { seedStore } from '../db/seed.js';
import multer from 'multer';
import { maxImageBytes } from '../services/imageAnalysis.js';
import { milestoneMode } from '../services/escrowService.js';
import { placeBid } from '../services/biddingService.js';
import { parseQuotation } from '../utils/quotationParser.js';
import { submitReport } from '../services/clusterService.js';
import { slaEvent, timeWarp } from '../services/slaService.js';
import {
  approveCompletion, approveTender, awardTender, proofSite, submitProof,
  warrantyCheckIn, warrantyContext, warrantyReceipt, withWorkflow,
} from '../services/tenderWorkflow.js';
import { choice, found, number, payload, recordId, requireThat } from '../utils/http.js';

export function workflowRoutes({ storage, evidenceEnv = process.env, store, auth, agnes, vision, escrow, geocoder, broadcast, demoMode, demoResetEnabled }) {
  const router = Router();
  const mutate = (operation) => withWorkflow(store, operation);
  const govt = auth.roles('govt');
  const citizen = auth.roles('citizen');
  const contractor = auth.roles('contractor');
  const approval = (actor, action, operation) => mutate(async tx => {
    const result = await operation(tx);
    if (!result.duplicate) {
      const history = result.tender.approval_history ?? [];
      await tx.update('tenders', result.tender.id, {
        approval_history: [...history, { at: tx.now, actor_id: actor.id, action }],
      });
    }
    return result;
  });

  router.post('/reports', citizen, async (req, res) => {
    const body = payload(req.body);
    const id = body.id === undefined ? undefined : recordId(body.id, 'Report ID');
    const estimatedArea = number(body.estimated_area_m2, 'estimated_area_m2', { min: 0.01, max: 1000000 });
    const severity = choice(body.severity, 'severity', ['low', 'medium', 'high']);
    const elevation = choice(body.elevation_type ?? 'ground', 'elevation_type', ['ground', 'flyover', 'underpass']);
    const bearing = body.bearing === undefined ? undefined : number(body.bearing, 'bearing', { max: 359.99999999999994 });
    requireThat(body.road_name === undefined || typeof body.road_name === 'string'
      && body.road_name.trim().length > 0 && body.road_name.length <= 140 && !/[\x00-\x1f]/.test(body.road_name), 400, 'road_name is invalid');

    requireThat(body.offline_queued === undefined || typeof body.offline_queued === 'boolean', 400, 'offline_queued must be boolean');
    const { capture, verification } = await vision.verifyCitizen(body.capture ?? body, body.defect_type, { offlineQueued: body.offline_queued });
    requireThat(!verification.spam_filtered && verification.defects_remaining.includes(body.defect_type),
      422, 'Image failed road-defect verification', verification);
    const location = capture.simulated ? { geocode_source: 'fallback' } : await geocoder.reverse(capture.lat, capture.lng);
    const comparison = await inspectNearby(store, capture, elevation, body.defect_type, evidenceEnv);
    const result = await submitReport(store, {
      image_sha256: capture.hash, visual_hash: capture.visual_hash, comparison, verification,
      id, user_id: req.user.id, user_name: req.user.name, lat: capture.lat, lng: capture.lng, bearing,
      elevation_type: elevation, image_data_url: await storage.save(capture.image_data_url), watermark_hash: capture.watermark_hash,
      defect_type: body.defect_type, severity, estimated_area_m2: estimatedArea,
      road_name: location.road_name ?? (demoMode ? body.road_name?.trim() : undefined),
      neighborhood: location.neighborhood, geocode_source: location.geocode_source,
    });
    if (!result.duplicate) {
      broadcast('REPORT_CREATED', { report_id: result.report.id, cluster_id: result.cluster.id, ward_name: result.report.ward_name });
      broadcast('CLUSTER_UPDATED', {
        cluster_id: result.cluster.id, status: result.cluster.status, report_count: result.cluster.report_count,
        priority: result.cluster.priority, corridor_escalated: result.cluster.corridor_escalated,
      });
    }
    res.status(result.duplicate ? 200 : 201).json({ ...result, verification });
  });

  router.post('/clusters/:id/analyze', govt, async (req, res) => {
    const id = recordId(req.params.id, 'Cluster ID');
    const snapshot = await store.transaction(async (tx) => {
      const cluster = await found(tx, 'clusters', id, 'Cluster');
      requireThat(cluster.status !== 'closed', 409, 'Closed clusters cannot be analyzed');
      const reports = await tx.list('reports', { cluster_id: id });
      requireThat(reports.length > 0, 409, 'The cluster has no reports to analyze');
      return { cluster, reports };
    });
    const brief = await agnes.generateEngineeringBrief(snapshot);
    await mutate(async (tx) => {
      const latest = await found(tx, 'clusters', id, 'Cluster');
      requireThat(latest.status === snapshot.cluster.status && latest.priority === snapshot.cluster.priority
        && latest.report_count === snapshot.cluster.report_count
        && latest.dig_once_conflict?.zone_id === snapshot.cluster.dig_once_conflict?.zone_id, 409, 'Cluster changed during analysis. Request a new brief');
      await tx.update('clusters', id, { ai_brief: { ...brief, analyzed_report_count: latest.report_count } });
    });
    res.json(brief);
  });

  router.post('/clusters/:id/approve-tender', govt, async (req, res) => {
    const id = recordId(req.params.id, 'Cluster ID');
    const scope = req.body?.repair_scope;
    requireThat(scope === undefined || (typeof scope === 'string' && scope.trim().length > 0
      && scope.length <= 4000 && !scope.includes('\u0000')), 400, 'Repair scope must contain 1–4000 characters');
    const result = await approval(req.user, 'approveTender', (tx) => approveTender(tx, id, scope?.trim()));
    if (!result.duplicate) broadcast('TENDER_APPROVED', { tender_id: result.tender.id, cluster_id: id, status: result.tender.status });
    res.status(result.duplicate ? 200 : 201).json(result);
  });

  router.post(['/tenders/:id/bid', '/tenders/:id/bids'], contractor, async (req, res) => {
    const id = recordId(req.params.id, 'Tender ID');
    const body = payload(req.body);
    requireThat(body.bid_price === undefined || body.price_inr === undefined || body.bid_price === body.price_inr,
      400, 'bid_price and price_inr must agree');
    const upload = body.quotation_upload === undefined ? null : payload(body.quotation_upload);
    requireThat(!(upload && body.quotation_file_data !== undefined), 400, 'Submit one quotation attachment');
    requireThat(body.quotation_file_data === undefined || ['inline', 'unavailable'].includes(storage.mode),
      400, 'Upload the quotation directly to media storage before submitting the bid');
    const stored = upload ? await storage.verifyQuotation(req.user.id, upload) : null;
    const quotation = await parseQuotation(body, stored);
    const result = await mutate((tx) => placeBid(tx, id, req.user.id, {
      price_inr: body.bid_price ?? body.price_inr, timeline_days: body.timeline_days,
    }, quotation));
    if (!result.duplicate) {
      broadcast('BID_PLACED', { tender_id: id, bid_id: result.bid.id, total_bids: result.bids.length, low_ball_warning: result.bid.low_ball_warning });
    }
    res.status(result.duplicate ? 200 : 201).json(result);
  });

  router.post('/tenders/:id/award', govt, async (req, res) => {
    const id = recordId(req.params.id, 'Tender ID');
    const body = payload(req.body);
    const result = await approval(req.user, 'awardTender', (tx) => awardTender(tx, id, recordId(body.bid_id, 'Bid ID'), escrow));
    if (!result.duplicate) emitEscrow(broadcast, id, result.milestones.find(({ stage }) => stage === 'mobilization_30'));
    res.json(result);
  });

  router.post('/tenders/:id/submit-proof', contractor, multipartProof, async (req, res) => {
    const id = recordId(req.params.id, 'Tender ID');
    const body = payload(req.body);
    const site = await store.transaction((tx) => proofSite(tx, id, req.user.id));
    const evidence = await vision.verifyProof(proofCapture(req, body, 'before'), proofCapture(req, body, 'after'), site);
    if (!evidence.verification.spam_filtered && !evidence.verification.fraud_alert &&
        evidence.verification.bg_match_confidence > minimumBackgroundConfidence && !evidence.verification.defects_remaining.length) {
      for (const shot of [evidence.before, evidence.after]) shot.image_data_url = await storage.save(shot.image_data_url);
    }
    const result = await mutate((tx) => submitProof(tx, id, req.user.id, evidence));
    broadcast('CLUSTER_UPDATED', { cluster_id: result.clusterId ?? result.tender.cluster_id, tender_id: id });
    requireThat(!result.rejected, 422, 'Completion proof did not pass verification', result.verification);
    res.json(result);
  });

  router.post('/tenders/:id/approve-completion', govt, async (req, res) => {
    const id = recordId(req.params.id, 'Tender ID');
    const result = await approval(req.user, 'approveCompletion', (tx) => approveCompletion(tx, id, escrow));
    if (!result.duplicate) emitEscrow(broadcast, id, result.milestone);
    res.json(result);
  });

  router.post('/tenders/:id/warranty-checkin', citizen, async (req, res) => {
    const id = recordId(req.params.id, 'Tender ID');
    const context = await store.transaction((tx) => warrantyContext(tx, id));
    if (context.duplicate) return res.json(warrantyReceipt(context.tender, context.warranty, true));

    const body = payload(req.body);
    const evidence = await vision.verifyWarranty(body.capture ?? body, context.site);
    requireThat(evidence.capture.image_data_url !== await storage.read(context.completion.after_image_url),
      422, 'Warranty check-in requires a fresh capture');
    evidence.capture.image_data_url = await storage.save(evidence.capture.image_data_url);
    const result = await mutate((tx) => warrantyCheckIn(tx, id, evidence, escrow, req.user));
    if (!result.duplicate) {
      if (result.released || result.payment_pending) emitEscrow(broadcast, id, result.milestone);
      else broadcast('WARRANTY_TRIGGERED', { tender_id: id, reason: 'defects_remaining' });
    }
    return res.json(result);
  });

  if (demoResetEnabled) {
    router.post('/demo/reset', govt, async (_req, res) => {
      const result = await seedStore(store, { reset: true });
      broadcast('DEMO_RESET', { cluster_count: result.cluster_count });
      res.set('Cache-Control', 'no-store').json(result);
    });
  }

  router.post('/demo/time-warp', govt, async (req, res) => {
    requireThat(demoMode, 404, 'Route not found');
    const body = payload(req.body);
    const action = choice(body.action, 'action', ['breach_sla', 'jump_day_50']);
    const clusterId = body.clusterId == null ? undefined : recordId(body.clusterId, 'Cluster ID');
    const tenderId = body.tenderId == null ? undefined : recordId(body.tenderId, 'Tender ID');
    const result = await mutate((tx) => timeWarp(tx, { action, clusterId, tenderId }));
    if (!result.duplicate) {
      if (action === 'breach_sla') broadcast('SLA_ESCALATED', slaEvent(result.cluster, result.simulated_now));
      else broadcast('WARRANTY_TRIGGERED', { tender_id: result.tender.id, reason: 'day50_ready' });
    }
    res.json(result);
  });
  return router;
}

function emitEscrow(broadcast, tenderId, milestone) {
  broadcast(milestone.status === 'order_created' ? 'ESCROW_ORDER_CREATED' : 'ESCROW_RELEASED', {
    tender_id: tenderId, milestone_id: milestone.id, stage: milestone.stage,
    percentage: milestone.percentage, amount_inr: milestone.amount_inr,
    razorpay_payout_id: milestone.razorpay_payout_id, razorpay_order_id: milestone.razorpay_order_id,
    mode: milestoneMode(milestone),
  });
}

const uploads = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxImageBytes, files: 2, fields: 4, fieldSize: 16000 } })
  .fields([{ name: 'before_image', maxCount: 1 }, { name: 'after_image', maxCount: 1 }]);

function multipartProof(req, res, next) {
  if (req.is('multipart/form-data')) uploads(req, res, next);
  else next();
}

function proofCapture(req, body, key) {
  let value = body[key];
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { requireThat(false, 400, key + ' capture metadata must be valid JSON'); }
  }
  return {
    ...payload(value), image_data_url: value.image_data_url ?? body[key + '_image_url'],
    upload: req.files?.[key + '_image']?.[0],
  };
}
