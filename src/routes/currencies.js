'use strict';
const { Router } = require('express');
const rates = require('../services/rates');

const router = Router();

// GET /v1/full-currencies
router.get('/full-currencies', (req, res) => {
  res.json({ currencies: rates.getSupportedCurrencies() });
});

// GET /v1/estimate?amount=100&currency_from=usd&currency_to=usdttrc20
router.get('/estimate', (req, res) => {
  const { amount, currency_from, currency_to } = req.query;

  if (!amount || !currency_from || !currency_to) {
    return res.status(400).json({ message: 'amount, currency_from, currency_to are required' });
  }

  const result = rates.estimate(
    parseFloat(amount),
    currency_from,
    currency_to,
  );

  console.log(`[fake-np] Estimate ${amount} ${currency_from} → ${currency_to} = ${result.estimated_amount}`);

  res.json(result);
});

module.exports = router;
