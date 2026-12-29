import { Router } from 'express';
import { choice, recordId, requireThat } from '../utils/http.js';

const proofFields = {
  before: 'before_image_url',
  after: 'after_image_url',
  warranty: 'day50_citizen_photo',
};

function image(res, data) {
  const match = /^data:(image\/(?:jpeg|png|webp|svg\+xml));base64,([\w+/=]+)$/.exec(data ?? '');
  const svg = 'data:image/svg+xml;charset=utf-8,';
  const encodedSvg = typeof data === 'string' && data.startsWith(svg);
  requireThat(match || encodedSvg, 404, 'Image not found');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.set('Cache-Control', 'private, no-cache');
  if (encodedSvg) return res.type('image/svg+xml').send(decodeURIComponent(data.slice(svg.length)));
  return res.type(match[1]).send(Buffer.from(match[2], 'base64'));
}

export function mediaRoutes(store, storage) {
  const router = Router();
  router.get('/media/reports/:id', async (req, res) => {
    const report = await store.get('reports', recordId(req.params.id, 'Report ID'));
    image(res, await storage.read(report?.image_data_url));
  });
  router.get('/media/report-photos/:id', async (req, res) => {
    const photo = await store.get('report_photos', recordId(req.params.id, 'Photo ID'));
    image(res, photo?.photo_url);
  });
  router.get('/media/milestones/:id/:side', async (req, res) => {
    const field = proofFields[choice(req.params.side, 'Image', Object.keys(proofFields))];
    const milestone = await store.get('milestones', recordId(req.params.id, 'Milestone ID'));
    image(res, await storage.read(milestone?.[field]));
  });
  return router;
}

export function withMediaLinks(cluster) {
  return {
    ...cluster,
    reports: cluster.reports.map((report) => /^(data|sb):/.test(report.image_data_url)
      ? { ...report, image_data_url: '/api/media/reports/' + report.id }
      : report),
    milestones: cluster.milestones.map((milestone) => {
      const links = Object.entries(proofFields).filter(([, field]) => /^(data|sb):/.test(milestone[field]))
        .map(([side, field]) => [field, '/api/media/milestones/' + milestone.id + '/' + side]);
      return { ...milestone, ...Object.fromEntries(links) };
    }),
  };
}
