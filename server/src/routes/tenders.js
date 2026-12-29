import { Router } from 'express';
import { found, recordId, requireThat } from '../utils/http.js';
import { withWorkflow } from '../services/tenderWorkflow.js';

export function quotationRoutes({ store, auth, agnes, storage }) {
  const router = Router();
  const govt = auth.roles('govt');
  router.get('/bids/:bidId/quotation', auth.roles('govt', 'contractor'), async (req, res) => {
    const id = recordId(req.params.bidId, 'Bid ID');
    const bid = await found(store, 'bids', id, 'Bid');
    requireThat(req.user.role === 'govt' || req.user.id === bid.contractor_id, 403, 'Quotation access is restricted');
    requireThat(bid.quotation_file_data || bid.quotation_object, 404, 'No quotation file attached');
    res.set('Cache-Control', 'private, no-store').json({
      quotation_filename: bid.quotation_filename,
      quotation_mime_type: bid.quotation_mime_type,
      quotation_file_data: await quotationData(bid, storage),
    });
  });

  router.get('/tenders/:id/analyze-quotations', govt, async (req, res) => {
    const tender = await found(store, 'tenders', recordId(req.params.id, 'Tender ID'), 'Tender');
    res.set('Cache-Control', 'no-store').json({ comparison: tender.quotation_comparison_json });
  });

  router.post('/tenders/:id/analyze-quotations', govt, async (req, res) => {
    const id = recordId(req.params.id, 'Tender ID');
    const snapshot = await store.transaction(async (tx) => ({
      tender: await found(tx, 'tenders', id, 'Tender'),
      bids: await tx.list('bids', { tender_id: id }),
    }));
    requireThat(snapshot.bids.length, 409, 'This tender has no bids to compare');
    const bids = await Promise.all(snapshot.bids.map(async (bid) => bid.quotation_object && bid.quotation_mime_type?.startsWith('image/')
      ? { ...bid, quotation_file_data: await quotationData(bid, storage) } : bid));
    const comparison = await agnes.analyzeQuotations({ ...snapshot, bids });
    await withWorkflow(store, async (tx) => {
      const tender = await found(tx, 'tenders', id, 'Tender');
      const current = await tx.list('bids', { tender_id: id }, { mediaLinks: true });
      const expected = new Set(snapshot.bids.map(({ id: bidId }) => bidId));
      requireThat(current.length === expected.size && current.every(({ id: bidId }) => expected.has(bidId))
        && tender.created_at === snapshot.tender.created_at, 409, 'Bids changed during analysis. Run the comparison again.');
      for (const analysis of comparison.bid_analyses) {
        await tx.update('bids', analysis.bid_id, { quotation_analysis_json: analysis });
      }
      await tx.update('tenders', id, { quotation_comparison_json: comparison });
    });
    res.set('Cache-Control', 'no-store').json(comparison);
  });
  return router;
}

async function quotationData(bid, storage) {
  if (!bid.quotation_object) return bid.quotation_file_data;
  const bytes = await storage.readQuotation(bid.quotation_object);
  return 'data:' + bid.quotation_mime_type + ';base64,' + bytes.toString('base64');
}
