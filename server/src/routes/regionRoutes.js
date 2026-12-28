import { Router } from 'express';
import { coordinates, resolveRegionForPoint } from '../services/regionService.js';
import { number, requireThat } from '../utils/http.js';

export function regionRoutes(store, geocoder, auth) {
  const router = Router();
  router.get('/regions', async (req, res) => {
    const { q = '', limit = '100', offset = '0' } = req.query;
    requireThat(typeof q === 'string' && q.length <= 160, 400, 'Region search is invalid');
    const size = number(Number(limit), 'limit', { min: 1, max: 200, integer: true });
    const start = number(Number(offset), 'offset', { max: 500000, integer: true });
    res.json(await store.transaction((tx) => tx.listRegions(q.trim(), size, start)));
  });
  router.get('/regions/resolve', auth.roles('citizen', 'govt', 'contractor'), async (req, res) => {
    const { lat, lng } = coordinates({ lat: Number(req.query.lat || NaN), lng: Number(req.query.lng || NaN) });
    res.json(await resolveRegionForPoint(store, geocoder, lat, lng));
  });
  return router;
}
