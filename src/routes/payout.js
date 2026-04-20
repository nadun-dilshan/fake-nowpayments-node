'use strict';
const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const store      = require('../store');
const dispatcher = require('../services/webhookDispatcher');

const router = Router();

// POST /v1/payout — called by AdminCreatePayout
router.post('/', (req, res) => {
  const { ipn_callback_url, withdrawals = [] } = req.body;

  if (!withdrawals.length) {
    return res.status(400).json({ message: 'withdrawals array is required' });
  }

  const first         = withdrawals[0];
  const batchId       = `batch-${uuidv4()}`;
  const withdrawalId  = `wd-${uuidv4()}`;

  const payout = {
    id:               batchId,
    withdrawalId,
    uniqueExternalId: first.unique_external_id || '',
    status:           'creating',
    address:          first.address  || '',
    currency:         first.currency || 'usdttrc20',
    amount:           first.amount   || 0,
    hash:             '',
    fee:              0,
    verified:         false,
    ipnCallbackUrl:   ipn_callback_url || '',
    createdAt:        new Date().toISOString(),
    updatedAt:        new Date().toISOString(),
  };

  store.savePayout(payout);

  console.log(`[fake-np] CreatePayout → batchID=${batchId} wdID=${withdrawalId} address=${first.address} amount=${first.amount} ${first.currency}`);

  // NowPayments responds with just the batch ID
  res.json({ id: batchId });
});

// POST /v1/payout/:id/verify — called by AdminVerifyPayout
router.post('/:id/verify', (req, res) => {
  const { id } = req.params;
  const { verification_code } = req.body;

  const payout = store.getPayout(id);
  if (!payout) {
    return res.status(404).json({ message: 'payout not found' });
  }

  payout.verified   = true;
  payout.status     = 'waiting';
  payout.updatedAt  = new Date().toISOString();
  store.savePayout(payout);

  console.log(`[fake-np] VerifyPayout → batchID=${id} code=${verification_code} → verified, scheduling webhook...`);

  // Now that it's verified, schedule the final status webhook
  dispatcher.schedulePayoutWebhooks(payout);

  res.json({ result: 'VERIFIED' });
});

// GET /v1/payout/:id
router.get('/:id', (req, res) => {
  const payout = store.getPayout(req.params.id);
  if (!payout) return res.status(404).json({ message: 'payout not found' });
  res.json(payout);
});

module.exports = router;
