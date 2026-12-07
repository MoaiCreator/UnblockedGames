// Payments. Two modes:
//  - "demo":   no real money moves; purchases complete instantly (for trying the app out).
//  - "stripe": real card payments through Stripe Checkout. Turned on by setting STRIPE_SECRET_KEY
//              and STRIPE_WEBHOOK_SECRET. Coins / Plus are only granted when Stripe's signed
//              webhook says the payment went through.
import crypto from 'node:crypto';
import { CURRENCY } from './economy.js';

export function createPayments({
  stripeSecretKey = '',
  stripeWebhookSecret = '',
  stripeApiBase = 'https://api.stripe.com',
  fetchImpl = globalThis.fetch,
} = {}) {
  const mode = stripeSecretKey ? 'stripe' : 'demo';

  async function createCheckoutSession({ productId, product, userId, successUrl, cancelUrl }) {
    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', successUrl);
    form.set('cancel_url', cancelUrl);
    form.set('client_reference_id', String(userId));
    form.set('line_items[0][quantity]', '1');
    form.set('line_items[0][price_data][currency]', CURRENCY);
    form.set('line_items[0][price_data][unit_amount]', String(product.price));
    form.set('line_items[0][price_data][product_data][name]', product.name);
    form.set('metadata[user_id]', String(userId));
    form.set('metadata[product]', productId);

    let res;
    let data = null;
    try {
      res = await fetchImpl(`${stripeApiBase}/v1/checkout/sessions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      data = await res.json();
    } catch (err) {
      console.error('Stripe request failed:', err.message);
    }
    if (!res || !res.ok || !data || typeof data.url !== 'string') {
      console.error('Stripe checkout error:', data?.error?.message || res?.status);
      const err = new Error('the payment provider is not responding, please try again');
      err.status = 502;
      throw err;
    }
    return data.url;
  }

  return { mode, stripeWebhookSecret, createCheckoutSession };
}

/**
 * Checks a Stripe-Signature header (format "t=<unix>,v1=<hex>[,v1=<hex>]").
 * See https://docs.stripe.com/webhooks#verify-manually
 */
export function verifyStripeSignature(rawBody, header, secret, { toleranceSec = 300, nowMs = Date.now() } = {}) {
  if (!secret || typeof header !== 'string' || !Buffer.isBuffer(rawBody)) return false;
  let timestamp = null;
  const signatures = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === 't') timestamp = value;
    else if (key === 'v1') signatures.push(value);
  }
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > toleranceSec) return false;

  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return signatures.some((sig) => {
    if (!/^[0-9a-f]{64}$/i.test(sig)) return false;
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), expected);
  });
}

/** Builds a valid Stripe-Signature header. Used by the tests. */
export function signStripePayload(rawBody, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}
