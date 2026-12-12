import { markDay50, withWorkflow } from './tenderWorkflow.js';
import { found, requireThat } from '../utils/http.js';

const recipient = 'Zonal Commissioner';

export async function timeWarp(tx, { action, clusterId, tenderId }) {
  if (action === 'jump_day_50') {
    let id = tenderId;
    if (!id && clusterId) {
      id = (await tx.list('tenders', { cluster_id: clusterId, status: 'warranty_hold' }))[0]?.id;
    } else if (!id) {
      id = (await tx.list('tenders', { status: 'warranty_hold' }))[0]?.id;
    }
    requireThat(id, 404, 'No warranty-hold tender was found');
    if (clusterId) {
      const tender = await found(tx, 'tenders', id, 'Tender');
      requireThat(tender.cluster_id === clusterId, 400, 'Tender does not belong to this cluster');
    }
    return { action, ...(await markDay50(tx, id)) };
  }

  const selected = clusterId ? await found(tx, 'clusters', clusterId, 'Cluster')
    : (await tx.list('clusters', { status: 'pending_review', sla_escalated: false }))[0];
  requireThat(selected && selected.status === 'pending_review', 409, 'Only a pending cluster can breach its review SLA');
  if (selected.sla_escalated) return { action, cluster: selected, escalated_to: recipient, duplicate: true };
  const simulatedNow = new Date(Math.max(Date.parse(tx.now) + 49 * 3600000, Date.parse(selected.sla_deadline) + 1000)).toISOString();
  return { action, cluster: await escalateSla(tx, selected), escalated_to: recipient, simulated_now: simulatedNow, duplicate: false };
}

export function startSlaMonitor(store, broadcast, intervalMs) {
  let running;
  const timer = setInterval(() => {
    if (running) return;
    running = sweepOverdueSla(store, broadcast).catch((error) => console.error('Review SLA sweep failed:', error))
      .finally(() => { running = undefined; });
  }, intervalMs);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await running;
  };
}

export async function sweepOverdueSla(store, broadcast) {
  const clusters = await withWorkflow(store, async (tx) => {
    const pending = await tx.list('clusters', { status: 'pending_review', sla_escalated: false });
    const overdue = pending.filter(({ sla_deadline }) => Date.parse(sla_deadline) <= Date.parse(tx.now));
    return Promise.all(overdue.map((cluster) => escalateSla(tx, cluster)));
  });
  for (const cluster of clusters) broadcast('SLA_ESCALATED', slaEvent(cluster));
}

export function slaEvent(cluster, simulatedNow) {
  return {
    cluster_id: cluster.id, sla_deadline: cluster.sla_deadline, escalated_to: recipient,
    ...(simulatedNow ? { simulated_now: simulatedNow } : {}),
  };
}

function escalateSla(tx, cluster) {
  return tx.update('clusters', cluster.id, { sla_escalated: true, priority: 'high' });
}
