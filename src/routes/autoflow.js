'use strict';

/**
 * AUTO-FLOW ENGINE
 * ─────────────────
 * After a deposit invoice or payout is created, this module automatically
 * walks it through the full NowPayments status lifecycle and fires a real
 * IPN webhook to your payment service at each step.
 *
 * Deposit flow:  waiting → confirming → confirmed → sending → finished
 * Payout flow:   creating → waiting → confirming → sending → finished
 *                (or → failed/rejected on error paths)
 *
 * All timings are configurable via environment variables.
 */

const { fireWebhook, buildDepositPayload, buildPayoutPayload } = require('../middleware/webhook');

// Default delays (ms) between status transitions
const DEFAULT_DEPOSIT_DELAYS = {
  waiting_to_confirming:  3_000,
  confirming_to_confirmed: 4_000,
  confirmed_to_sending:   2_000,
  sending_to_finished:    3_000,
};

const DEFAULT_PAYOUT_DELAYS = {
  creating_to_waiting:    3_000,
  waiting_to_confirming:  4_000,
  confirming_to_sending:  3_000,
  sending_to_finished:    4_000,
};

function loadDelays(prefix, defaults) {
  const result = {};
  for (const [key, def] of Object.entries(defaults)) {
    const envKey = `${prefix}_${key.toUpperCase()}`;
    result[key] = parseInt(process.env[envKey] || def, 10);
  }
  return result;
}

class AutoFlowEngine {
  constructor(store, cfg, logger) {
    this.store  = store;
    this.cfg    = cfg;
    this.logger = logger;

    this.depositDelays = loadDelays('DEPOSIT_DELAY', DEFAULT_DEPOSIT_DELAYS);
    this.payoutDelays  = loadDelays('PAYOUT_DELAY',  DEFAULT_PAYOUT_DELAYS);

    this.logger.info(`[autoflow] deposit delays: ${JSON.stringify(this.depositDelays)}`);
    this.logger.info(`[autoflow] payout  delays: ${JSON.stringify(this.payoutDelays)}`);
  }

  // ── Deposit auto-progress ─────────────────────────────────────────────────

  /**
   * Kicks off automatic deposit lifecycle.
   * outcome: 'finished' | 'failed' | 'expired' | 'partially_paid'
   */
  startDepositFlow(orderID, outcome = 'finished') {
    const inv = this.store.getInvoiceByOrderID(orderID);
    if (!inv) {
      this.logger.warn(`[autoflow] deposit not found: ${orderID}`);
      return;
    }

    this.logger.info(`[autoflow] starting deposit flow orderID=${orderID} → outcome=${outcome}`);

    const steps = this._buildDepositSteps(outcome);
    this.store.scheduleDepositProgress(orderID, steps, async (status, extra) => {
      const updated = this.store.updateInvoiceStatus(orderID, status, extra);
      if (!updated) return;

      this.logger.info(`[autoflow] deposit ${orderID} → ${status}`);

      const targetURL = updated.ipnCallbackURL || this.cfg.targetWebhookURL;
      await this._fireDepositWebhook(targetURL, updated, status, extra);
    });
  }

  _buildDepositSteps(outcome) {
    const d = this.depositDelays;
    const happy = [
      { status: 'confirming',  delayMs: d.waiting_to_confirming },
      { status: 'confirmed',   delayMs: d.confirming_to_confirmed },
      { status: 'sending',     delayMs: d.confirmed_to_sending },
      { status: 'finished',    delayMs: d.sending_to_finished,
        extra: { actuallyPaid: null, payinHash: `0xfake${Date.now()}` } },
    ];

    const paths = {
      finished:      happy,
      failed:        [{ status: 'confirming', delayMs: d.waiting_to_confirming },
                      { status: 'failed',     delayMs: d.confirming_to_confirmed }],
      expired:       [{ status: 'expired',    delayMs: d.waiting_to_confirming }],
      partially_paid:[{ status: 'confirming', delayMs: d.waiting_to_confirming },
                      { status: 'partially_paid', delayMs: d.confirming_to_confirmed,
                        extra: { actuallyPaid: null } }],
    };

    return paths[outcome] || happy;
  }

  async _fireDepositWebhook(url, invoice, status, extra = {}) {
    const payload = buildDepositPayload(invoice, status, {
      actuallyPaid: extra.actuallyPaid === null ? invoice.priceAmount / 2 : extra.actuallyPaid,
      payinHash:    extra.payinHash,
    });

    try {
      const result = await fireWebhook(url, payload, this.cfg.ipnSecret, { logger: this.logger });
      this.logger.info(`[autoflow] deposit webhook delivered status=${result.status} orderID=${invoice.orderID} npStatus=${status}`);
    } catch (err) {
      this.logger.error(`[autoflow] deposit webhook failed: ${err.message}`);
    }
  }

  // ── Payout auto-progress ──────────────────────────────────────────────────

  /**
   * Kicks off automatic payout lifecycle.
   * outcome: 'finished' | 'failed' | 'rejected' | 'rejected_not_checked'
   */
  startPayoutFlow(batchID, outcome = 'finished') {
    const payout = this.store.getPayout(batchID);
    if (!payout) {
      this.logger.warn(`[autoflow] payout not found: ${batchID}`);
      return;
    }

    this.logger.info(`[autoflow] starting payout flow batchID=${batchID} → outcome=${outcome}`);

    const steps = this._buildPayoutSteps(outcome);
    this.store.schedulePayoutProgress(batchID, steps, async (status, extra) => {
      const hash = status === 'finished' ? `0xpayout${Date.now()}` : null;
      const fee  = status === 'finished' ? parseFloat((payout.amount * 0.005).toFixed(8)) : 0;

      const updated = this.store.updatePayoutStatus(batchID, status, { hash, fee, ...extra });
      if (!updated) return;

      this.logger.info(`[autoflow] payout ${batchID} → ${status}`);

      const targetURL = updated.ipnCallbackURL || this.cfg.targetPayoutWebhookURL;
      await this._firePayoutWebhook(targetURL, updated, status, { hash, fee });
    });
  }

  _buildPayoutSteps(outcome) {
    const d = this.payoutDelays;
    const happy = [
      { status: 'waiting',    delayMs: d.creating_to_waiting },
      { status: 'confirming', delayMs: d.waiting_to_confirming },
      { status: 'sending',    delayMs: d.confirming_to_sending },
      { status: 'finished',   delayMs: d.sending_to_finished },
    ];

    const paths = {
      finished:            happy,
      failed:              [{ status: 'waiting',    delayMs: d.creating_to_waiting },
                            { status: 'failed',     delayMs: d.waiting_to_confirming }],
      rejected:            [{ status: 'waiting',    delayMs: d.creating_to_waiting },
                            { status: 'rejected',   delayMs: d.waiting_to_confirming }],
      rejected_not_checked:[{ status: 'rejected_not_checked', delayMs: d.creating_to_waiting }],
    };

    return paths[outcome] || happy;
  }

  async _firePayoutWebhook(url, payout, status, extra = {}) {
    const payload = buildPayoutPayload(payout, status, extra);

    try {
      const result = await fireWebhook(url, payload, this.cfg.ipnSecret, { logger: this.logger });
      this.logger.info(`[autoflow] payout webhook delivered status=${result.status} batchID=${payout.id} npStatus=${status}`);
    } catch (err) {
      this.logger.error(`[autoflow] payout webhook failed: ${err.message}`);
    }
  }

  // ── Cancel ────────────────────────────────────────────────────────────────

  cancelDepositFlow(orderID) {
    this.store.cancelProgress(orderID);
    this.logger.info(`[autoflow] cancelled deposit flow ${orderID}`);
  }

  cancelPayoutFlow(batchID) {
    this.store.cancelProgress(batchID);
    this.logger.info(`[autoflow] cancelled payout flow ${batchID}`);
  }
}

module.exports = AutoFlowEngine;
