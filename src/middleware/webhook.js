'use strict';

const axios  = require('axios');
const { sign } = require('../signer');

/**
 * Fires an IPN webhook to the target URL, signs it, and retries on failure.
 */
async function fireWebhook(url, payload, secret, { retries = 3, retryDelayMs = 1000, logger = console } = {}) {
  const body = JSON.stringify(payload);
  const sig  = sign(body, secret);

  const headers = {
    'Content-Type': 'application/json',
    ...(sig ? { 'x-nowpayments-sig': sig } : {}),
  };

  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await axios.post(url, payload, {
        headers,
        timeout: 10_000,
        validateStatus: () => true, // don't throw on 4xx/5xx
      });
      logger.info(`[webhook] → ${url} | status=${res.status} | attempt=${attempt}`);
      return { status: res.status, data: res.data };
    } catch (err) {
      lastErr = err;
      logger.warn(`[webhook] attempt ${attempt}/${retries} failed: ${err.message}`);
      if (attempt < retries) await sleep(retryDelayMs * attempt);
    }
  }
  throw lastErr;
}

/**
 * Build a deposit IPN payload matching what NowPayments actually sends.
 */
function buildDepositPayload(invoice, status, extra = {}) {
  return {
    payment_id:     invoice.id,
    invoice_id:     invoice.id,
    payment_status: status,
    pay_address:    'TFakeAddress1234567890abcdefghijklm',
    price_amount:   invoice.priceAmount,
    price_currency: invoice.priceCurrency,
    pay_amount:     extra.payAmount    ?? invoice.payAmount,
    actually_paid:  extra.actuallyPaid ?? (status === 'finished' ? invoice.priceAmount : 0),
    payin_hash:     extra.payinHash    ?? (status === 'finished' ? `0xfake${Date.now()}` : null),
    pay_currency:   invoice.payCurrency || 'usdttrc20',
    order_id:       invoice.orderID,
    order_description: invoice.orderDescription || '',
    purchase_id:    invoice.id,
    outcome_amount: status === 'finished' ? invoice.priceAmount : 0,
    outcome_currency: invoice.priceCurrency,
    created_at:     invoice.createdAt,
    updated_at:     new Date().toISOString(),
  };
}

/**
 * Build a payout IPN payload matching what NowPayments actually sends.
 */
function buildPayoutPayload(payout, status, extra = {}) {
  return {
    id:                  payout.withdrawalID,
    batch_withdrawal_id: payout.id,
    status,
    currency:            payout.currency,
    amount:              payout.amount,
    address:             payout.address,
    extra_id:            payout.extraID || null,
    hash:                extra.hash ?? (status === 'finished' ? `0xfakepayout${Date.now()}` : null),
    fee:                 extra.fee  ?? (status === 'finished' ? parseFloat((payout.amount * 0.005).toFixed(8)) : 0),
    error:               extra.error || null,
    created_at:          payout.createdAt,
    updated_at:          new Date().toISOString(),
  };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { fireWebhook, buildDepositPayload, buildPayoutPayload };
