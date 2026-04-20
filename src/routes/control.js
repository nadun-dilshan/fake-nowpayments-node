'use strict';
const { Router } = require('express');
const store      = require('../store');
const dispatcher = require('../services/webhookDispatcher');
const config     = require('../../config');

const router = Router();

// GET /control/state — dump all in-memory invoices + payouts
router.get('/state', (req, res) => {
  res.json(store.dump());
});

// DELETE /control/state — wipe all state between test cases
router.delete('/state', (req, res) => {
  store.reset();
  console.log('[fake-np] State reset');
  res.json({ reset: true });
});

// POST /control/deposit-webhook — fire deposit IPN immediately
// Body: { order_id, payment_status, pay_amount, actually_paid, payin_hash }
router.post('/deposit-webhook', async (req, res) => {
  const { order_id, payment_status = 'finished', ...extra } = req.body;
  if (!order_id) return res.status(400).json({ message: 'order_id is required' });
  const result = await dispatcher.fireDepositWebhookNow(order_id, payment_status, extra);
  res.json(result);
});

// POST /control/payout-webhook — fire payout IPN immediately
// Body: { batch_withdrawal_id, status, hash, fee }
router.post('/payout-webhook', async (req, res) => {
  const { batch_withdrawal_id, status = 'finished', ...extra } = req.body;
  if (!batch_withdrawal_id) return res.status(400).json({ message: 'batch_withdrawal_id is required' });
  const result = await dispatcher.firePayoutWebhookNow(batch_withdrawal_id, status, extra);
  res.json(result);
});

// POST /control/deposits/:orderID/set-status — update status without firing webhook
router.post('/deposits/:orderID/set-status', (req, res) => {
  const { orderID } = req.params;
  const { status }  = req.body;
  if (!store.updateInvoiceStatus(orderID, status)) {
    return res.status(404).json({ message: 'order not found' });
  }
  res.json({ order_id: orderID, status });
});

// POST /control/payouts/:batchID/set-status
router.post('/payouts/:batchID/set-status', (req, res) => {
  const { batchID } = req.params;
  const { status }  = req.body;
  if (!store.updatePayoutStatus(batchID, status)) {
    return res.status(404).json({ message: 'payout not found' });
  }
  res.json({ batch_id: batchID, status });
});

// POST /control/config — change behaviour at runtime
// Body: { depositFinalStatus, payoutFinalStatus, depositConfirmDelayMs, depositFinalDelayMs, payoutWebhookDelayMs }
router.post('/config', (req, res) => {
  const allowed = [
    'depositFinalStatus', 'payoutFinalStatus',
    'depositConfirmDelayMs', 'depositFinalDelayMs', 'payoutWebhookDelayMs',
  ];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      config.behaviour[key] = req.body[key];
      updates[key] = req.body[key];
    }
  }
  console.log('[fake-np] Config updated:', updates);
  res.json({ updated: updates, current: config.behaviour });
});

// GET /control/config — see current behaviour settings
router.get('/config', (req, res) => {
  res.json(config.behaviour);
});

module.exports = router;
