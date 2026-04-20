'use strict';
const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const store      = require('../store');
const dispatcher = require('../services/webhookDispatcher');

const router = Router();

// POST /v1/invoice — called by your payment service CreateDeposit
router.post('/', (req, res) => {
  const {
    price_amount,
    price_currency = 'usd',
    order_id,
    order_description,
    ipn_callback_url,
    success_url,
    cancel_url,
    partially_paid_url,
  } = req.body;

  if (!order_id) {
    return res.status(400).json({ message: 'order_id is required' });
  }

  const id = uuidv4();
  const invoice = {
    id,
    invoiceUrl:         `https://nowpayments.io/payment/?iid=${id}`,
    orderId:            order_id,
    orderDescription:   order_description || '',
    status:             'waiting',
    priceAmount:        price_amount,
    priceCurrency:      price_currency,
    payCurrency:        'usdttrc20',
    payAddress:         'TFakeAddressForTesting1234567890',
    ipnCallbackUrl:     ipn_callback_url || '',
    successUrl:         success_url      || '',
    cancelUrl:          cancel_url       || '',
    partiallyPaidUrl:   partially_paid_url || '',
    createdAt:          new Date().toISOString(),
    updatedAt:          new Date().toISOString(),
  };

  store.saveInvoice(invoice);

  console.log(`[fake-np] CreateInvoice → orderID=${order_id} invoiceID=${id} amount=${price_amount} ${price_currency}`);

  // Automatically schedule deposit webhooks (confirming → finished)
  dispatcher.scheduleDepositWebhooks(invoice);

  // NowPayments response shape
  res.json({
    id,
    invoice_url:  invoice.invoiceUrl,
    order_id:     invoice.orderId,
    status:       invoice.status,
    price_amount: invoice.priceAmount,
    created_at:   invoice.createdAt,
  });
});

// GET /v1/invoice/:id
router.get('/:id', (req, res) => {
  const inv = store.getInvoiceById(req.params.id);
  if (!inv) return res.status(404).json({ message: 'invoice not found' });
  res.json(inv);
});

module.exports = router;
