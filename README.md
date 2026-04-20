# fake-nowpayments (Node.js)

A local fake NowPayments API server for integration testing your Go payment service.

**Key feature: AUTO-FLOW** — when enabled (default), every deposit and payout automatically walks through the full NowPayments status lifecycle and fires real IPN webhooks to your payment service. No manual triggering needed.

---

## Quick start

```bash
npm install
cp .env.example .env        # tweak if needed
npm start                   # or: npm run dev (auto-restart)
```

Point your payment-service at it:

```env
# payment-service .env
NOWPAYMENT_BASE_URL=http://localhost:4000/v1
NOWPAYMENT_API_KEY=fake-key
NOWPAYMENT_EMAIL=test@test.com
NOWPAYMENT_PASSWORD=password
NOW_PAY_IPN_SECRET=          # leave blank — matches IPN_SECRET= in fake server
WEBHOOK_BASE_URL=http://localhost:8099
```

---

## How auto-flow works

```
Your payment-service          fake-nowpayments
        │                           │
        │ POST /v1/invoice ─────────▶ creates invoice
        │ ◀──── { id, invoice_url } ─│
        │                           │
        │                      [3s] │ fires webhook: status=confirming
        │ POST /api/nowpayment/webhook ◀───────────────
        │                           │
        │                      [4s] │ fires webhook: status=confirmed
        │ POST /api/nowpayment/webhook ◀───────────────
        │                           │
        │                      [2s] │ fires webhook: status=sending
        │                      [3s] │ fires webhook: status=finished ← AddBalance here
```

Same automatic flow for payouts after `POST /v1/payout` + `POST /v1/payout/:id/verify`.

---

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | Server port |
| `TARGET_WEBHOOK_URL` | `http://localhost:8099/api/nowpayment/webhook` | Deposit IPN target |
| `TARGET_PAYOUT_WEBHOOK_URL` | `http://localhost:8099/api/nowpayment/payout-webhook` | Payout IPN target |
| `IPN_SECRET` | `` | HMAC-SHA512 secret (blank = no signing) |
| `AUTO_FLOW` | `true` | Auto-progress status & fire webhooks |
| `DEFAULT_DEPOSIT_OUTCOME` | `finished` | `finished \| failed \| expired \| partially_paid` |
| `DEFAULT_PAYOUT_OUTCOME` | `finished` | `finished \| failed \| rejected \| rejected_not_checked` |
| `DEPOSIT_DELAY_WAITING_TO_CONFIRMING` | `3000` | ms between transitions |
| `DEPOSIT_DELAY_CONFIRMING_TO_CONFIRMED` | `4000` | |
| `DEPOSIT_DELAY_CONFIRMED_TO_SENDING` | `2000` | |
| `DEPOSIT_DELAY_SENDING_TO_FINISHED` | `3000` | |
| `PAYOUT_DELAY_CREATING_TO_WAITING` | `3000` | |
| `PAYOUT_DELAY_WAITING_TO_CONFIRMING` | `4000` | |
| `PAYOUT_DELAY_CONFIRMING_TO_SENDING` | `3000` | |
| `PAYOUT_DELAY_SENDING_TO_FINISHED` | `4000` | |

---

## NowPayments API endpoints

These are identical to the real NowPayments API — your payment service calls them unchanged.

| Method | Path | Description |
|---|---|---|
| `POST` | `/v1/auth` | Returns fake JWT token |
| `POST` | `/v1/invoice` | Creates invoice + starts auto-flow |
| `GET`  | `/v1/invoice/:id` | Get invoice by ID |
| `GET`  | `/v1/full-currencies` | Supported currencies |
| `GET`  | `/v1/estimate?amount=&currency_from=&currency_to=` | USD → crypto rate |
| `POST` | `/v1/payout` | Creates payout + starts auto-flow |
| `POST` | `/v1/payout/:id/verify` | Verify payout (accepts any code) |
| `GET`  | `/v1/payout/:id` | Get payout state |

---

## Control panel endpoints

Use these to override auto-flow or trigger specific scenarios.

### State

```bash
# View everything in memory
GET /control/state

# Reset all state (invoices, payouts, timers)
DELETE /control/state

# View config
GET /control/config
```

### Manual webhook triggers

```bash
# Fire a deposit webhook manually
POST /control/deposit-webhook
{
  "order_id": "ORDER_ID",
  "payment_status": "finished",   # any NowPayments status
  "pay_amount": "100",
  "actually_paid": "100",
  "payin_hash": "0xdeadbeef"
}

# Fire a payout webhook manually
POST /control/payout-webhook
{
  "batch_withdrawal_id": "BATCH_ID",
  "status": "finished",           # any NowPayments payout status
  "hash": "0xpayouthash",
  "fee": 0.5
}
```

### Auto-flow control

```bash
# Start/restart auto-flow for a specific deposit
POST /control/deposits/:orderID/auto-flow
{ "outcome": "failed" }           # finished | failed | expired | partially_paid

# Start/restart auto-flow for a specific payout
POST /control/payouts/:batchID/auto-flow
{ "outcome": "rejected" }         # finished | failed | rejected | rejected_not_checked

# Cancel pending auto-flow (freeze at current status)
POST /control/deposits/:orderID/cancel-flow
POST /control/payouts/:batchID/cancel-flow
```

### Direct status override (no webhook)

```bash
POST /control/deposits/:orderID/set-status
{ "status": "failed" }

POST /control/payouts/:batchID/set-status
{ "status": "rejected" }
```

---

## Test scenarios

### Default (auto-flow=finished)

Just call your payment service normally — everything happens automatically:

```bash
# 1. Create deposit → fake server auto-progresses and calls your webhook
curl -X POST http://localhost:8099/api/v1/nowpayment/deposit \
  -H "X-User-ID: user-123" -H "Content-Type: application/json" \
  -d '{"packageId":"PKG_UUID","isPromotion":false}'

# Watch the fake server logs — it will fire confirming → confirmed → sending → finished
# Your payment service gets each webhook and the final "finished" triggers AddBalance
```

### Test failure path

```bash
# Set the default outcome to failed before running a test
DEFAULT_DEPOSIT_OUTCOME=failed npm start

# Or override for a specific deposit mid-flow:
curl -X POST http://localhost:4000/control/deposits/ORDER_ID/auto-flow \
  -H "Content-Type: application/json" \
  -d '{"outcome":"failed"}'
```

### Test idempotency (duplicate webhooks)

```bash
# Fire the same webhook twice — your service should ignore the second
curl -X POST http://localhost:4000/control/deposit-webhook \
  -H "Content-Type: application/json" \
  -d '{"order_id":"ORDER_ID","payment_status":"finished","pay_amount":"100","actually_paid":"100","payin_hash":"0xdeadbeef"}'

# Fire again immediately — same payload = same EventKey = DB dedup kicks in
curl -X POST http://localhost:4000/control/deposit-webhook \
  -H "Content-Type: application/json" \
  -d '{"order_id":"ORDER_ID","payment_status":"finished","pay_amount":"100","actually_paid":"100","payin_hash":"0xdeadbeef"}'
```

### Test with real HMAC signature

```bash
# Both services must use the same secret
IPN_SECRET=my-test-secret npm start

# payment-service .env:
NOW_PAY_IPN_SECRET=my-test-secret
```

### Speed up timers for fast CI

```bash
DEPOSIT_DELAY_WAITING_TO_CONFIRMING=500 \
DEPOSIT_DELAY_CONFIRMING_TO_CONFIRMED=500 \
DEPOSIT_DELAY_CONFIRMED_TO_SENDING=500 \
DEPOSIT_DELAY_SENDING_TO_FINISHED=500 \
PAYOUT_DELAY_CREATING_TO_WAITING=500 \
PAYOUT_DELAY_WAITING_TO_CONFIRMING=500 \
PAYOUT_DELAY_CONFIRMING_TO_SENDING=500 \
PAYOUT_DELAY_SENDING_TO_FINISHED=500 \
npm start
```

### Disable auto-flow (manual control only)

```bash
AUTO_FLOW=false npm start

# Then trigger manually after your test sets up state:
curl -X POST http://localhost:4000/control/deposit-webhook \
  -H "Content-Type: application/json" \
  -d '{"order_id":"ORDER_ID","payment_status":"finished"}'
```

---

## Fake exchange rates

| Currency | Rate (per USD) |
|---|---|
| USDTTRC20 / USDTERC20 / USDC / USDTBSC / USDTSOL / DAI | 1.0 |
| BTC | 0.0000154 |
| ETH | 0.000330 |
| BNBBSC | 0.00155 |
| LTC | 0.0107 |
| XRP | 1.562 |
| DOGE | 6.25 |
