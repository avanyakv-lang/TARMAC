import { Router } from 'express';
import { createHash } from 'node:crypto';
import { removeReport, submitReport } from '../services/clusterService.js';
import { coordinates, resolveRegionForPoint } from '../services/regionService.js';
import { choice, number, payload, recordId, requireThat } from '../utils/http.js';

const defectTypes = ['pothole', 'alligator_cracking', 'edge_break', 'waterlogging'];
const sources = ['live_camera', 'gallery_upload'];

export function reportRoutes({ store, auth, storage, geocoder, broadcast, demoMode, clock }) {
  const router = Router();
  const citizen = auth.roles('citizen');
  router.post('/media/presign', auth.roles('citizen', 'contractor', 'govt'), async (req, res) => {
    const input = payload(req.body);
    const purpose = choice(input.purpose ?? 'complaints', 'Upload purpose', ['complaints', 'quotations']);
    requireThat(purpose !== 'quotations' || req.user.role === 'contractor', 403, 'Only contractors can upload quotations');
    res.json(await storage.presign(req.user.id, input, purpose));
  });

  router.post('/reports', citizen, async (req, res, next) => {
    const body = payload(req.body);
    // The demo route remains available for the original live-camera walkthrough.
    if (demoMode && body.capture && !body.photos) return next();

    const { lat, lng } = coordinates(body.capture && !body.photos ? body.capture : body);
    const id = body.id === undefined ? undefined : recordId(body.id, 'Report ID');
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    requireThat(description.length <= 1000 && !description.includes('\0'), 400, 'Description must be at most 1,000 characters');
    const defect = choice(body.defect_type, 'Select a road defect type', defectTypes);
    const elevation = choice(body.elevation_type ?? 'ground', 'Road elevation', ['ground', 'flyover', 'underpass']);
    const severity = choice(body.severity ?? 'medium', 'Severity', ['low', 'medium', 'high']);
    const area = number(body.estimated_area_m2 ?? 1, 'Estimated area (m²)', { min: 0.01, max: 1000000 });
    const locationSource = choice(body.location_source ?? (body.capture && !body.photos ? 'gps' : undefined), 'Location source', ['gps', 'manual_pin']);
    const accuracy = locationSource === 'gps' && Number.isFinite(body.gps_accuracy_m) && body.gps_accuracy_m >= 0
      ? Math.min(body.gps_accuracy_m, 1e9) : null;
    const bearing = Number.isFinite(body.bearing) && body.bearing >= 0 && body.bearing < 360 ? body.bearing : null;
    let items = body.photos;
    if (!items && storage.mode === 'inline' && body.capture) {
      // Old locally queued camera-only reports can still sync after an upgrade.
      requireThat(!body.capture.simulated && !body.capture.demo_location, 400, 'Choose a real photo and location');
      const data = body.capture.image_data_url;
      const mime = /^data:(image\/(?:jpeg|png|webp));base64,/.exec(data || '')?.[1];
      requireThat(mime, 400, 'Photo type must be JPEG, PNG, or WebP');
      const image = Buffer.from(data.split(',')[1], 'base64');
      items = [{ photo_url: data, bytes: image.length, mime_type: mime,
        sha256_hash: createHash('sha256').update(image).digest('hex'), capture_source: 'live_camera', captured_at: body.capture.captured_at }];
    }
    requireThat(Array.isArray(items) && items.length > 0 && items.length <= 5, 400, 'Attach between one and five photos');
    const serverTime = clock();
    const photoInputs = items.map((value) => {
      const photo = payload(value);
      return { ...photo, capture_source: choice(photo.capture_source, 'Photo capture source', sources), captured_at: captureDate(photo.captured_at) };
    });
    requireThat(new Set(photoInputs.map((photo) => photo.sha256_hash)).size === photoInputs.length, 400, 'Attach each photo only once');
    const signature = createHash('sha256').update(JSON.stringify([
      lat, lng, description, defect, elevation, severity, area, locationSource, accuracy, bearing,
      photoInputs.map(({ sha256_hash, capture_source, captured_at }) => [sha256_hash, capture_source, captured_at]),
    ])).digest('hex');
    if (id) {
      const existing = await store.get('reports', id);
      if (existing) {
        requireThat(existing.user_id === req.user.id && existing.watermark_hash === signature, 409, 'Report ID is already in use');
        return res.json({ report: reportResponse(existing), cluster: await store.get('clusters', existing.cluster_id), duplicate: true });
      }
    }

    const photos = await Promise.all(photoInputs.map(async (photo) => ({
      ...await storage.verify(req.user.id, photo),
      capture_source: photo.capture_source, captured_at: photo.captured_at,
    })));
    const location = await resolveRegionForPoint(store, geocoder, lat, lng);
    const capturedAt = photos.find((photo) => photo.captured_at)?.captured_at ?? null;
    const timestampFlags = photos.map((photo) => timestampFlag(photo.captured_at, serverTime, body.offline_queued === true));
    const result = await submitReport(store, {
      id, lat, lng, user_id: req.user.id, user_name: req.user.name, severity, bearing, description,
      defect_type: defect, elevation_type: elevation, estimated_area_m2: area,
      photo_url: photos[0].photo_url, image_data_url: photos[0].photo_url, photos,
      region_id: location.region_id, region_name: location.region_name, region_status: location.region_status,
      road_name: location.road_name ?? (description.slice(0, 140) || location.region_name),
      neighborhood: location.neighborhood, locality: location.locality, city: location.city, state: location.state,
      geocode_source: location.geocode_source, formatted_address: location.formatted_address, address_status: location.address_status,
      gps_accuracy_m: accuracy, gps_precision_flag: locationSource === 'manual_pin' ? 'manual_pin' : accuracy != null && accuracy <= 60 ? 'high' : 'coarse',
      capture_source: photos.every((photo) => photo.capture_source === photos[0].capture_source) ? photos[0].capture_source : 'mixed',
      captured_at: capturedAt, server_received_at: serverTime.toISOString(), watermark_hash: signature,
      timestamp_flag: timestampFlags.includes('clock_skew') ? 'clock_skew' : timestampFlags.includes('delayed_or_offline') ? 'delayed_or_offline' : timestampFlags.includes('verified') ? 'verified' : null,
    });
    if (!result.duplicate) {
      broadcast('REPORT_CREATED', { report_id: result.report.id, cluster_id: result.cluster.id, region_id: result.report.region_id });
      broadcast('CLUSTER_UPDATED', { cluster_id: result.cluster.id, report_count: result.cluster.report_count });
    }
    res.status(result.duplicate ? 200 : 201).json({ ...result, report: reportResponse(result.report) });
  });

  router.get('/reports/mine', citizen, async (req, res) => {
    const mine = await store.transaction(async (tx) => {
      const rows = await tx.list('reports', { user_id: req.user.id });
      const clusters = new Map();
      for (const row of rows) {
        if (row.cluster_id && !clusters.has(row.cluster_id)) {
          clusters.set(row.cluster_id, await tx.get('clusters', row.cluster_id));
        }
      }
      return rows
        .slice()
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
        .map((row) => {
          const cluster = clusters.get(row.cluster_id);
          return {
            id: row.id,
            cluster_id: row.cluster_id,
            defect_type: row.defect_type,
            severity: row.severity,
            road_name: cluster?.road_name || row.road_name || 'Reported road segment',
            ward_name: cluster?.ward_name || cluster?.region_name || row.region_name || 'Ward unassigned',
            cluster_status: cluster?.status ?? 'pending_review',
            created_at: row.created_at,
          };
        });
    });
    res.json(mine);
  });

  router.delete('/reports/:id', citizen, async (req, res) => {
    const id = recordId(req.params.id, 'Report ID');
    const result = await removeReport(store, id, req.user.id);
    broadcast('CLUSTER_UPDATED', { cluster_id: result.cluster_id, deleted: result.deleted_cluster });
    res.json(result);
  });

  return router;
}

function reportResponse(report) {
  const { image_data_url: image, photo_url: photo, ...data } = report;
  const url = (photo ?? image)?.startsWith('data:') ? '/api/media/reports/' + report.id : photo ?? image;
  return { ...data, photo_url: url, image_data_url: url };
}

function captureDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

function timestampFlag(value, now, offline) {
  const age = value ? now.getTime() - Date.parse(value) : null;
  if (age < -120000) return 'clock_skew';
  if (offline || age > 900000) return 'delayed_or_offline';
  return value ? 'verified' : null;
}
