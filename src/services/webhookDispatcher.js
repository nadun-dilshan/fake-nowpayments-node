'use strict';
const axios  = require('axios');
const config = require('../../config');
const signer = require('./signer');
const store  = require('../store');

const log = (msg) => console.log(`[fake-np] ${msg}`);

/**
 * Fire a signed IPN POST to the target URL.
 */
async function fireWebhook(url, payload) {
  const body = JSON.stringify(payload);
  const sig  = signer.sign(body, config.ipnSecret);

  const headers = { 'Content-Type': 'application/json' };
  if (sig) headers['x-nowpayments-sig'] = sig;

  try {
    const res = await axios.post(url, payload, { headers, timeout: 10_000 });
    log(`webhook → ${url} | status=${payload.payment_status || payload.status} | HTTP ${res.status}`);
    return res.status;
  } catch (err) {
    const status = err.response?.status || 'ERR';
    log(`webhook FAILED → ${url} | HTTP ${status} | ${err.message}`);
    return status;
  }
}

// ── Deposit progression ────────────────────────────────────────────────────

/**
 * After an invoice is created, automatically walk through the NowPayments
 * deposit status lifecycle and fire IPNs at each stage.
 *
 * Real NowPayments flow:
 *   waiting → confirming → confirmed → sending → finished
 *                                             ↘ failed / expired / refunded
 */
function scheduleDepositWebhooks(invoice) {
  const { orderId, id: invoiceId, priceAmount } = invoice;
  const { depositConfirmDelayMs, depositFinalDelayMs, depositFinalStatus } = config.behaviour;
  const url = config.webhooks.depositUrl;

  // Build the base IPN body that NowPayments sends
  const basePayload = () => ({
    payment_id:     `pay-${Date.now()}`,
    invoice_id:     invoiceId,
    order_id:       orderId,
    price_amount:   priceAmount,
    price_currency: 'usd',
    pay_currency:   'usdttrc20',
    pay_address:    'TFakeAddressForTesting1234567890',
    created_at:     invoice.createdAt,
    updated_at:     new Date().toISOString(),
  });

  // Stage 1: confirming
  setTimeout(async () => {
    store.updateInvoiceStatus(orderId, 'confirming');
    await fireWebhook(url, {
      ...basePayload(),
      payment_status: 'confirming',
      pay_amount:     priceAmount,
      actually_paid:  0,
      payin_hash:     null,
    });
  }, depositConfirmDelayMs);

  // Stage 2: final status
  setTimeout(async () => {
    const isFailed  = ['failed', 'expired', 'refunded'].includes(depositFinalStatus);
    const actualPaid = isFailed ? 0 : priceAmount;
    const txHash     = isFailed ? null : `0xfakedeposit${Date.now()}`;

    store.updateInvoiceStatus(orderId, depositFinalStatus);

    await fireWebhook(url, {
      ...basePayload(),
      payment_status: depositFinalStatus,
      pay_amount:     priceAmount,
      actually_paid:  actualPaid,
      payin_hash:     txHash,
    });

    // If partially_paid, also send a finishing webhook 3s later
    if (depositFinalStatus === 'partially_paid') {
      setTimeout(async () => {
        store.updateInvoiceStatus(orderId, 'finished');
        await fireWebhook(url, {
          ...basePayload(),
          payment_status: 'finished',
          pay_amount:     priceAmount,
          actually_paid:  priceAmount,
          payin_hash:     `0xfakedeposit${Date.now()}`,
        });
      }, 3000);
    }
  }, depositFinalDelayMs);

  log(`deposit webhooks scheduled for orderID=${orderId} (confirm in ${depositConfirmDelayMs}ms, final="${depositFinalStatus}" in ${depositFinalDelayMs}ms)`);
}

// ── Payout progression ─────────────────────────────────────────────────────

/**
 * After a payout is created, automatically fire the payout IPN.
 *
 * Real NowPayments flow:
 *   creating → waiting (after verify) → sending → finished
 *                                              ↘ failed / rejected
 */
function schedulePayoutWebhooks(payout) {
  const { id: batchId, withdrawalId, currency, amount } = payout;
  const { payoutWebhookDelayMs, payoutFinalStatus } = config.behaviour;
  const url = config.webhooks.payoutUrl;

  setTimeout(async () => {
    const isFailed = ['failed', 'rejected', 'rejected_not_checked'].includes(payoutFinalStatus);
    const hash     = isFailed ? '' : `0xfakepayout${Date.now()}`;
    const fee      = isFailed ? 0 : 0.5;

    store.updatePayoutStatus(batchId, payoutFinalStatus);

    await fireWebhook(url, {
      id:                  withdrawalId,
      batch_withdrawal_id: batchId,
      status:              payoutFinalStatus,
      hash,
      fee,
      currency,
      amount,
      updated_at:          new Date().toISOString(),
    });
  }, payoutWebhookDelayMs);

  log(`payout webhook scheduled for batchID=${batchId} (final="${payoutFinalStatus}" in ${payoutWebhookDelayMs}ms)`);
}

// ── Manual override ────────────────────────────────────────────────────────

/**
 * Fire a deposit webhook immediately with exact payload control.
 * Used by the /control endpoints.
 */
async function fireDepositWebhookNow(orderId, status, extra = {}) {
  const inv = store.getInvoiceByOrderId(orderId);
  store.updateInvoiceStatus(orderId, status);

  const payload = {
    payment_id:     `pay-${Date.now()}`,
    invoice_id:     inv?.id || null,
    order_id:       orderId,
    payment_status: status,
    price_amount:   inv?.priceAmount || 0,
    price_currency: 'usd',
    pay_currency:   'usdttrc20',
    pay_amount:     extra.pay_amount     ?? (inv?.priceAmount || 0),
    actually_paid:  extra.actually_paid  ?? (inv?.priceAmount || 0),
    payin_hash:     extra.payin_hash     ?? `0xmanual${Date.now()}`,
    created_at:     inv?.createdAt || new Date().toISOString(),
    updated_at:     new Date().toISOString(),
    ...extra,
  };

  const httpStatus = await fireWebhook(config.webhooks.depositUrl, payload);
  return { fired: true, orderId, status, httpStatus, payload };
}

/**
 * Fire a payout webhook immediately.
 */
async function firePayoutWebhookNow(batchId, status, extra = {}) {
  const p = store.getPayout(batchId);
  store.updatePayoutStatus(batchId, status);

  const isFailed = ['failed', 'rejected', 'rejected_not_checked'].includes(status);

  const payload = {
    id:                  p?.withdrawalId || `wd-${Date.now()}`,
    batch_withdrawal_id: batchId,
    status,
    hash:       extra.hash     ?? (isFailed ? '' : `0xmanual${Date.now()}`),
    fee:        extra.fee      ?? (isFailed ? 0 : 0.5),
    currency:   p?.currency    || 'usdttrc20',
    amount:     p?.amount      || 0,
    updated_at: new Date().toISOString(),
    ...extra,
  };

  const httpStatus = await fireWebhook(config.webhooks.payoutUrl, payload);
  return { fired: true, batchId, status, httpStatus, payload };
}

module.exports = {
  scheduleDepositWebhooks,
  schedulePayoutWebhooks,
  fireDepositWebhookNow,
  firePayoutWebhookNow,
};
