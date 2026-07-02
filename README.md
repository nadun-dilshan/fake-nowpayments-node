# fake-nowpayments (Node.js)

A local fake NowPayments API server for integration testing your Go payment service.

**Key feature: AUTO-FLOW** — when enabled (default), deposits automatically fire a confirming webhook and a final webhook, and payouts automatically fire their final webhook after verification. No manual triggering needed.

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
  │ POST /api/v1/nowpayment/webhook ◀────────────
  │                           │
  │                      [8s] │ fires webhook: status=finished ← AddBalance here
```

Same automatic flow for payouts after `POST /v1/payout` + `POST /v1/payout/:id/verify`.
The payout webhook delay is configurable; the final webhook carries the configured payout status.

---

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | Server port |
| `DEPOSIT_WEBHOOK_URL` | `http://localhost:8099/api/v1/nowpayment/webhook` | Deposit IPN target |
| `PAYOUT_WEBHOOK_URL` | `http://localhost:8099/api/v1/nowpayment/payout-webhook` | Payout IPN target |
| `IPN_SECRET` | `` | HMAC-SHA512 secret (blank = no signing) |
| `DEPOSIT_CONFIRM_DELAY_MS` | `3000` | Delay before the deposit `confirming` webhook |
| `DEPOSIT_FINAL_DELAY_MS` | `8000` | Delay before the final deposit webhook |
| `DEPOSIT_FINAL_STATUS` | `finished` | `finished \| failed \| expired \| refunded \| partially_paid` |
| `PAYOUT_WEBHOOK_DELAY_MS` | `5000` | Delay before the payout webhook after verify |
| `PAYOUT_FINAL_STATUS` | `finished` | `finished \| failed \| rejected \| rejected_not_checked` |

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
| `GET`  | `/health` | Liveness check → `{ status: "ok" }` |

---

## Control panel endpoints

Use these to inspect state, fire webhooks manually, or change runtime behavior.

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

### Runtime config

```bash
# Update the current runtime behaviour
POST /control/config
{
  "depositFinalStatus": "failed",
  "payoutFinalStatus": "rejected",
  "depositConfirmDelayMs": 500,
  "depositFinalDelayMs": 1000,
  "payoutWebhookDelayMs": 1500
}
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

### Default flow

Just call your payment service normally — everything happens automatically:

```bash
# 1. Create deposit → fake server auto-progresses and calls your webhook
curl -X POST http://localhost:8099/api/v1/nowpayment/deposit \
  -H "X-User-ID: user-123" -H "Content-Type: application/json" \
  -d '{"packageId":"PKG_UUID","isPromotion":false}'

# Watch the fake server logs — it will fire confirming, then the configured final status
# Your payment service gets each webhook and the final "finished" triggers AddBalance
```

### Test failure path

```bash
# Set the final deposit status to failed before running a test
DEPOSIT_FINAL_STATUS=failed npm start

# Or override runtime behaviour while the server is running:
curl -X POST http://localhost:4000/control/config \
  -H "Content-Type: application/json" \
  -d '{"depositFinalStatus":"failed"}'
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
DEPOSIT_CONFIRM_DELAY_MS=500 \
DEPOSIT_FINAL_DELAY_MS=500 \
PAYOUT_WEBHOOK_DELAY_MS=500 \
npm start
```

### Manual control only

```bash
# Start the server normally, then trigger webhooks manually after your test sets up state:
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
| LTC | 0.0105 |
| XRP | 1.52 |
| DOGE | 6.8 |
| SOL | 0.0058 |
