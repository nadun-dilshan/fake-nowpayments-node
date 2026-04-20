'use strict';

const { v4: uuidv4 } = require('uuid');

/**
 * Deposit status lifecycle (NowPayments order):
 *   waiting → confirming → confirmed → sending → finished
 *                                              ↘ partially_paid
 *                        ↘ failed / expired / refunded / cancelled
 *
 * Payout status lifecycle:
 *   creating → waiting → confirming → sending → finished
 *                                             ↘ failed / rejected / rejected_not_checked
 */

const DEPOSIT_STATUSES = [
  'waiting',
  'confirming',
  'confirmed',
  'sending',
  'partially_paid',
  'finished',
  'failed',
  'expired',
  'refunded',
  'cancelled',
];

const PAYOUT_STATUSES = [
  'creating',
  'waiting',
  'confirming',
  'sending',
  'finished',
  'failed',
  'rejected',
  'rejected_not_checked',
];

// Fake USD → crypto rates
const RATES = {
  usdttrc20: 1.0,
  usdterc20: 1.0,
  usdc:      1.0,
  usdtbsc:   1.0,
  usdtsol:   1.0,
  dai:       1.0,
  btc:       0.0000154,
  eth:       0.000330,
  bnbbsc:    0.00155,
  ltc:       0.0107,
  xrp:       1.562,
  doge:      6.25,
};

const SUPPORTED_CURRENCIES = Object.keys(RATES);

class Store {
  constructor() {
    this.invoices = new Map();  // orderID → invoice
    this.payouts  = new Map();  // batchID → payout
    this.token    = null;
    this.tokenExp = null;

    // Auto-progress timers: orderID/batchID → timeoutHandle
    this._timers = new Map();
  }

  // ── Token ──────────────────────────────────────────────────────────────────

  setToken(token, ttlSeconds = 600) {
    this.token    = token;
    this.tokenExp = Date.now() + ttlSeconds * 1000;
  }

  getToken() {
    return { token: this.token, exp: this.tokenExp };
  }

  // ── Invoice (deposit) ──────────────────────────────────────────────────────

  createInvoice({ orderID, priceAmount, priceCurrency, orderDescription, ipnCallbackURL, successURL, cancelURL, partiallyPaidURL }) {
    const id = uuidv4();
    const invoice = {
      id,
      invoiceURL:        `https://nowpayments.io/payment/?iid=${id}`,
      orderID,
      status:            'waiting',
      priceAmount,
      priceCurrency:     priceCurrency || 'usd',
      payAmount:         priceAmount,
      actuallyPaid:      0,
      payCurrency:       'usdttrc20',
      payinHash:         null,
      orderDescription,
      ipnCallbackURL,
      successURL,
      cancelURL,
      partiallyPaidURL,
      createdAt:         new Date().toISOString(),
      updatedAt:         new Date().toISOString(),
    };
    this.invoices.set(orderID, invoice);
    return invoice;
  }

  getInvoiceByOrderID(orderID)   { return this.invoices.get(orderID) || null; }
  getInvoiceByID(id)             { return [...this.invoices.values()].find(i => i.id === id) || null; }
  listInvoices()                 { return [...this.invoices.values()]; }

  updateInvoiceStatus(orderID, status, extra = {}) {
    const inv = this.invoices.get(orderID);
    if (!inv) return null;
    inv.status    = status;
    inv.updatedAt = new Date().toISOString();
    Object.assign(inv, extra);
    return inv;
  }

  // ── Payout ─────────────────────────────────────────────────────────────────

  createPayout({ address, currency, amount, ipnCallbackURL, uniqueExternalID, extraID }) {
    const batchID = `batch-${uuidv4()}`;
    const wdID    = `wd-${uuidv4()}`;
    const payout  = {
      id:               batchID,
      withdrawalID:     wdID,
      uniqueExternalID: uniqueExternalID || null,
      status:           'creating',
      address,
      currency:         (currency || '').toLowerCase(),
      amount:           amount || 0,
      hash:             null,
      fee:              null,
      verified:         false,
      ipnCallbackURL,
      extraID:          extraID || null,
      createdAt:        new Date().toISOString(),
      updatedAt:        new Date().toISOString(),
    };
    this.payouts.set(batchID, payout);
    return payout;
  }

  getPayout(batchID)   { return this.payouts.get(batchID) || null; }
  listPayouts()        { return [...this.payouts.values()]; }

  updatePayoutStatus(batchID, status, extra = {}) {
    const p = this.payouts.get(batchID);
    if (!p) return null;
    p.status    = status;
    p.updatedAt = new Date().toISOString();
    Object.assign(p, extra);
    return p;
  }

  // ── Auto-progress helpers ──────────────────────────────────────────────────

  scheduleDepositProgress(orderID, steps, onStep) {
    this._clearTimer(orderID);
    this._runSteps(orderID, steps, onStep);
  }

  schedulePayoutProgress(batchID, steps, onStep) {
    this._clearTimer(batchID);
    this._runSteps(batchID, steps, onStep);
  }

  _runSteps(key, steps, onStep) {
    if (!steps.length) return;
    const [{ status, delayMs, extra = {} }, ...rest] = steps;
    const handle = setTimeout(() => {
      this._timers.delete(key);
      onStep(status, extra);
      if (rest.length) this._runSteps(key, rest, onStep);
    }, delayMs);
    this._timers.set(key, handle);
  }

  _clearTimer(key) {
    const h = this._timers.get(key);
    if (h) { clearTimeout(h); this._timers.delete(key); }
  }

  cancelProgress(key) { this._clearTimer(key); }

  // ── Misc ───────────────────────────────────────────────────────────────────

  estimateCrypto(usdAmount, toCurrency) {
    const rate = RATES[toCurrency.toLowerCase()] ?? 1.0;
    return parseFloat((usdAmount * rate).toFixed(8));
  }

  reset() {
    for (const h of this._timers.values()) clearTimeout(h);
    this._timers.clear();
    this.invoices.clear();
    this.payouts.clear();
    this.token    = null;
    this.tokenExp = null;
  }

  dump() {
    return {
      invoices: Object.fromEntries(this.invoices),
      payouts:  Object.fromEntries(this.payouts),
      timers:   [...this._timers.keys()],
    };
  }
}

module.exports = {
  Store,
  DEPOSIT_STATUSES,
  PAYOUT_STATUSES,
  SUPPORTED_CURRENCIES,
  RATES,
};
