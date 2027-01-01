# CREATORVERSE — automatic C-POWER delivery

When a player pays with Stripe, they get their C-POWER or Premium **by themselves** within about a minute.
You still get Stripe's email about every payment, but you don't have to make codes by hand.

How it works: Stripe → this Cloudflare Worker (makes the signed code) → the game picks it up and redeems it.

## 1. Cloudflare Worker (free)
1. Make a free account at **dash.cloudflare.com**.
2. **Workers & Pages → Create → Create Worker**. Name it `creatorverse-pay` → **Deploy**.
3. **Edit code**: delete everything, paste all of `creatorverse-payments-worker.js`, then **Deploy**.
4. **Storage & Databases → KV → Create namespace** called `CREATORVERSE_CODES`.
5. Back in the worker: **Settings → Bindings → Add → KV namespace**. Variable name `CODES`, namespace `CREATORVERSE_CODES`.
6. **Settings → Variables and Secrets → Add** (type **Secret**):
   - `OWNER_JWK` — in CREATORVERSE: Profile → **🔑 Auto-delivery key** → Copy key.
   - `STRIPE_WEBHOOK_SECRET` — from step 2.4 below.
7. Copy your worker address, e.g. `https://creatorverse-pay.<you>.workers.dev`.

## 2. Stripe
1. Make the payment links: 500 / 1,200 / 3,000 / 7,000 / 16,000 C-POWER at €0.99 / €1.99 / €4.99 / €9.99 / €19.99,
   and Premium at €3 recurring monthly. (The prices must match `PACKS` in the worker.)
2. **Developers → Webhooks → Add endpoint**:
   - URL: `https://creatorverse-pay.<you>.workers.dev/stripe`
   - Events: `checkout.session.completed` and `invoice.paid`
3. Save, then click **Reveal** under *Signing secret* (`whsec_…`).
4. Put it in the worker as the secret `STRIPE_WEBHOOK_SECRET`.

## 3. Send Claude
- the 6 payment links
- the worker address

They go into the game (`PACKS`, `PREMIUM.link` and `AUTO_URL` in `js/payments.js`).

**Keep secret:** the auto-delivery key, the `whsec_…` secret and your Stripe keys. Never post them or paste them in a chat.
