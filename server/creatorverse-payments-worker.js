// CREATORVERSE — automatic C-POWER / Premium delivery (Cloudflare Worker, free plan)
//
// Stripe sends this worker a message each time someone pays. The worker makes the
// player's signed code (the same kind as "⚡ Make C-POWER code") and keeps it.
// The game asks the worker for the player's codes and redeems them by itself.
//
// Set up in Cloudflare (see README in this folder):
//   KV namespace binding:  CODES
//   Secrets:               STRIPE_WEBHOOK_SECRET  (whsec_… from Stripe)
//                          OWNER_JWK              (from the game: Profile → 🔑 Auto-delivery key)
// Stripe webhook URL:      https://<your-worker>.workers.dev/stripe
//   events: checkout.session.completed, invoice.paid

// Price paid (in cents, EUR) → what the player gets. Change these if you change prices.
const PACKS = { 99: 500, 199: 1200, 499: 3000, 999: 7000, 1999: 16000 };
const PREMIUM_CENTS = 300; // €3 per month

const enc = new TextEncoder();
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors } });
const validPid = (p) => typeof p === 'string' && /^u[a-z0-9]{6,40}$/.test(p);

async function sign(env, payload, prefix) {
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.OWNER_JWK), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const body = enc.encode(JSON.stringify(payload));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, body));
  return prefix + b64u(body) + '.' + b64u(sig);
}
const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
const cpCode = (env, pid, cp) => sign(env, { k: 'cp', p: pid, cp, n: nonce(), t: Date.now() }, 'CP-');
const pmCode = (env, pid, months) => sign(env, { k: 'pm', p: pid, m: months, n: nonce(), t: Date.now() }, 'PM-');

async function addCode(env, pid, code, note) {
  const key = 'p:' + pid;
  const list = JSON.parse((await env.CODES.get(key)) || '[]');
  list.push({ code, note, t: Date.now() });
  await env.CODES.put(key, JSON.stringify(list.slice(-50)));
}

// Stripe-Signature: t=…,v1=…  (HMAC-SHA256 of "t.body" with the webhook secret)
async function verifyStripe(req, raw, secret) {
  const h = req.headers.get('Stripe-Signature') || '';
  const parts = Object.fromEntries(h.split(',').map((x) => x.split('=')));
  const t = parts.t, v1 = h.split(',').filter((x) => x.startsWith('v1=')).map((x) => x.slice(3));
  if (!t || !v1.length || Math.abs(Date.now() / 1000 - +t) > 600) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(t + '.' + raw)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  return v1.includes(hex);
}

async function onStripe(req, env) {
  const raw = await req.text();
  if (!(await verifyStripe(req, raw, env.STRIPE_WEBHOOK_SECRET))) return new Response('bad signature', { status: 400 });
  const ev = JSON.parse(raw);
  if (await env.CODES.get('e:' + ev.id)) return new Response('already done');
  const o = ev.data?.object || {};
  if (ev.type === 'checkout.session.completed' && o.payment_status !== 'unpaid') {
    const pid = o.client_reference_id;
    if (!validPid(pid)) return new Response('no player id');
    if (o.mode === 'subscription') {
      if (o.subscription) await env.CODES.put('s:' + o.subscription, pid);
      await addCode(env, pid, await pmCode(env, pid, 1), 'Premium 1 month');
    } else {
      // Price before tax, so "collect tax" and buying 2+ packs still work.
      const paid = o.amount_subtotal ?? o.amount_total;
      let cp = PACKS[paid];
      if (!cp) { // e.g. 2 × €9.99
        const unit = Object.keys(PACKS).map(Number).sort((x, y) => y - x).find((c) => paid % c === 0);
        if (unit) cp = PACKS[unit] * (paid / unit);
      }
      if (!cp || (o.currency || 'eur') !== 'eur') return new Response('unknown amount');
      await addCode(env, pid, await cpCode(env, pid, cp), cp + ' C-POWER');
    }
  } else if (ev.type === 'invoice.paid' && o.billing_reason === 'subscription_cycle') {
    const pid = await env.CODES.get('s:' + o.subscription);
    if (validPid(pid) && (o.subtotal ?? o.amount_paid) >= PREMIUM_CENTS) await addCode(env, pid, await pmCode(env, pid, 1), 'Premium renewal');
  }
  await env.CODES.put('e:' + ev.id, '1', { expirationTtl: 60 * 60 * 24 * 30 });
  return new Response('ok');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method === 'POST' && url.pathname === '/stripe') return onStripe(req, env);
    if (req.method === 'GET' && url.pathname === '/codes') {
      // Codes only work for the Player ID they were made for, so listing them is safe.
      const pid = url.searchParams.get('pid');
      if (!validPid(pid)) return json({ codes: [] });
      const list = JSON.parse((await env.CODES.get('p:' + pid)) || '[]');
      return json({ codes: list.map((x) => ({ code: x.code, note: x.note })) });
    }
    return new Response('CREATORVERSE payments', { headers: cors });
  },
};
