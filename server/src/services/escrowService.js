import { createHash, randomUUID } from 'node:crypto';
import '../config/env.js';
import { HttpError } from '../utils/http.js';

const ordersUrl = 'https://api.razorpay.com/v1/orders';

export function createEscrowService({
  keyId = process.env.RAZORPAY_KEY_ID?.trim(),
  keySecret = process.env.RAZORPAY_KEY_SECRET?.trim(),
  fetchImpl = globalThis.fetch,
} = {}) {
  const configured = Boolean(keyId || keySecret);
  if (configured && (!keyId?.startsWith('rzp_test_') || !keySecret)) {
    throw new Error('Razorpay requires both Test Mode credentials and a key ID beginning with rzp_test_');
  }

  const mode = configured ? 'razorpay_test_live' : 'simulated';
  let outcome = configured ? 'configured' : 'simulated';
  const authorization = configured ? 'Basic ' + Buffer.from(keyId + ':' + keySecret).toString('base64') : null;

  async function call(url, body) {
    const response = await fetchImpl(url, {
      headers: { Authorization: authorization, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(5500),
    });
    if (!response.ok) throw new Error('Razorpay test order request failed');
    return response.json();
  }

  return {
    mode,
    providerStatus: () => configured ? 'razorpay_live' : 'simulated',
    outcome: () => outcome,
    async authorize({ tenderId, stage, amount, at }) {
      if (!configured) return simulatedRelease(at);
      const paise = Math.round(amount * 100);
      if (paise < 100) throw new HttpError(422, 'Razorpay test orders require a milestone amount of at least ₹1');
      const receipt = 'tarmac_' + createHash('sha256').update(tenderId + ':' + stage).digest('hex').slice(0, 32);
      const lookup = new URL(ordersUrl);
      lookup.searchParams.set('receipt', receipt);
      lookup.searchParams.set('count', '10');
      try {
        // Recover an already-created order if a previous ledger commit or response failed.
        const { items } = await call(lookup);
        if (!Array.isArray(items)) throw new Error('Razorpay orders response was invalid');
        const matches = items.filter((item) => item.receipt === receipt);
        if (matches.length > 1) throw new Error('Duplicate Razorpay receipts require reconciliation');
        const order = matches[0] ?? await call(ordersUrl, {
          amount: paise, currency: 'INR', receipt, notes: { tarmac_tender_id: tenderId, tarmac_stage: stage },
        });
        if (!/^order_[A-Za-z0-9]+$/.test(order.id) || order.receipt !== receipt || order.amount !== paise || order.currency !== 'INR') {
          throw new Error('Razorpay test order did not match the approved milestone');
        }
        outcome = 'live';
        return {
          status: 'order_created', authorized_at: at, payment_mode: mode,
          razorpay_order_id: order.id, razorpay_payout_id: null, released_at: null,
        };
      } catch {
        outcome = 'error';
        throw new HttpError(503, 'Razorpay Test Mode could not create or reconcile the order. Retry the approval to reconcile the same receipt.');
      }
    },
  };
}

export function simulatedRelease(at) {
  return {
    status: 'released', released_at: at, authorized_at: at, payment_mode: 'simulated',
    razorpay_order_id: null, razorpay_payout_id: 'pout_rzp_test_' + randomUUID().replaceAll('-', ''),
  };
}

export function milestoneMode(milestone) {
  return milestone?.payment_mode ?? (milestone?.razorpay_payout_id ? 'simulated' : null);
}
