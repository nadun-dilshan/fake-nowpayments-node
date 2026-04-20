'use strict';

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { SUPPORTED_CURRENCIES } = require('../store/store');

module.exports = function nowpaymentsRoutes(store, cfg, logger) {
  const r = Router();

  // ── Auth ───────────────────────────────────────────────────────────────────

  r.post('/auth', (req, res) => {
    const token = `fake-jwt-${uuidv4()}`;
    store.setToken(token, 600);
    logger.info(`[auth] token issued`);
    res.json({ token, expires_in: 600 });
  });

  // ── Invoice (deposit) ──────────────────────────────────────────────────────

  r.post('/invoice', (req, res) => {
    const {
      price_amount,
      price_currency,
      order_id,
      order_description,
      ipn_callback_url,
      success_url,
      cancel_url,
      partially_paid_url,
    } = req.body;

    if (!order_id)      return res.status(400).json({ message: 'order_id required' });
    if (!price_amount)  return res.status(400).json({ message: 'price_amount required' });

    const inv = store.createInvoice({
      orderID:          order_id,
      priceAmount:      price_amount,
      priceCurrency:    price_currency || 'usd',
      orderDescription: order_description || '',
      ipnCallbackURL:   ipn_callback_url,
      successURL:       success_url,
      cancelURL:        cancel_url,
      partiallyPaidURL: partially_paid_url,
    });

    logger.info(`[invoice] created orderID=${order_id} amount=${price_amount} id=${inv.id}`);

    res.json({
      id:          inv.id,
      invoice_url: inv.invoiceURL,
      order_id:    inv.orderID,
      status:      inv.status,
      price_amount: inv.priceAmount,
      price_currency: inv.priceCurrency,
      created_at:  inv.createdAt,
    });
  });

  r.get('/invoice/:id', (req, res) => {
    const inv = store.getInvoiceByID(req.params.id);
    if (!inv) return res.status(404).json({ message: 'invoice not found' });
    res.json(inv);
  });

  // ── Currencies ─────────────────────────────────────────────────────────────

  r.get('/full-currencies', (req, res) => {
    res.json({ currencies: SUPPORTED_CURRENCIES });
  });

  r.get('/estimate', (req, res) => {
    const { amount, currency_from, currency_to } = req.query;
    if (!amount || !currency_to) {
      return res.status(400).json({ message: 'amount and currency_to required' });
    }
    const estimated = store.estimateCrypto(parseFloat(amount), currency_to);
    logger.info(`[estimate] ${amount} ${currency_from} → ${currency_to} = ${estimated}`);
    res.json({
      currency_from:    currency_from || 'usd',
      currency_to:      currency_to.toLowerCase(),
      amount_from:      parseFloat(amount),
      estimated_amount: estimated,
    });
  });

  // ── Payout ─────────────────────────────────────────────────────────────────

  r.post('/payout', (req, res) => {
    const { ipn_callback_url, withdrawals = [] } = req.body;

    if (!withdrawals.length) {
      return res.status(400).json({ message: 'withdrawals array required' });
    }

    const w = withdrawals[0];
    const payout = store.createPayout({
      address:          w.address,
      currency:         w.currency,
      amount:           w.amount,
      ipnCallbackURL:   ipn_callback_url || cfg.targetPayoutWebhookURL,
      uniqueExternalID: w.unique_external_id,
      extraID:          w.extra_id,
    });

    logger.info(`[payout] created batchID=${payout.id} wdID=${payout.withdrawalID} address=${w.address} amount=${w.amount} ${w.currency}`);

    // Respond immediately with just the batch ID (matches real NowPayments)
    res.json({ id: payout.id });
  });

  r.post('/payout/:id/verify', (req, res) => {
    const { id } = req.params;
    const { verification_code } = req.body;

    const payout = store.getPayout(id);
    if (!payout) return res.status(404).json({ message: 'payout not found' });

    store.updatePayoutStatus(id, 'waiting', { verified: true });
    logger.info(`[payout] verified batchID=${id} code=${verification_code} → status=waiting`);

    res.json({ result: 'VERIFIED' });
  });

  r.get('/payout/:id', (req, res) => {
    const payout = store.getPayout(req.params.id);
    if (!payout) return res.status(404).json({ message: 'payout not found' });
    res.json(payout);
  });

  return r;
};
