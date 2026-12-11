import { Router } from 'express';
import { parseZone, reconcileDigOnce, zoneFeature } from '../services/digOnceService.js';
import { withWorkflow } from '../services/tenderWorkflow.js';
import { recordId, requireThat } from '../utils/http.js';

export function digOnceRoutes({ store, auth, broadcast }) {
  const router = Router();
  const govt = auth.roles('govt');

  router.get('/geo/dig-once', async (_req, res) => {
    res.type('application/geo+json').send({
      type: 'FeatureCollection',
      features: (await store.list('dig_once_zones')).map(zoneFeature),
    });
  });

  router.post('/geo/dig-once', govt, async (req, res) => {
    const values = parseZone(req.body);
    const result = await withWorkflow(store, async (tx) => {
      const zone = await tx.insert('dig_once_zones', values);
      return { zone, clusters: await reconcileDigOnce(tx, zone, false) };
    });
    announce(broadcast, 'created', result);
    res.status(201).type('application/geo+json').send(zoneFeature(result.zone));
  });

  router.delete('/geo/dig-once/:id', govt, async (req, res) => {
    const id = recordId(req.params.id, 'Utility zone ID');
    const result = await withWorkflow(store, async (tx) => {
      const zone = await tx.deleteDigOnce(id);
      requireThat(zone, 404, 'Utility zone not found');
      return { zone, clusters: await reconcileDigOnce(tx, zone, true) };
    });
    announce(broadcast, 'deleted', result);
    res.sendStatus(204);
  });
  return router;
}

function announce(broadcast, action, { zone, clusters }) {
  broadcast('DIG_ONCE_UPDATED', { action, zone_id: zone.id });
  for (const cluster of clusters) {
    broadcast('CLUSTER_UPDATED', { cluster_id: cluster.id, dig_once_conflict: cluster.dig_once_conflict });
  }
}
