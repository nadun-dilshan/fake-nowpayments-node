'use strict';
require('dotenv').config();

module.exports = {
  port: parseInt(process.env.PORT || '4000', 10),

  webhooks: {
    depositUrl: process.env.DEPOSIT_WEBHOOK_URL || 'http://localhost:8099/api/nowpayment/webhook',
    payoutUrl:  process.env.PAYOUT_WEBHOOK_URL  || 'http://localhost:8099/api/nowpayment/payout-webhook',
  },

  ipnSecret: process.env.IPN_SECRET || '',

  behaviour: {
    depositConfirmDelayMs: parseInt(process.env.DEPOSIT_CONFIRM_DELAY_MS || '3000', 10),
    depositFinalDelayMs:   parseInt(process.env.DEPOSIT_FINAL_DELAY_MS   || '8000', 10),
    depositFinalStatus:    process.env.DEPOSIT_FINAL_STATUS || 'finished',
    payoutWebhookDelayMs:  parseInt(process.env.PAYOUT_WEBHOOK_DELAY_MS  || '5000', 10),
    payoutFinalStatus:     process.env.PAYOUT_FINAL_STATUS  || 'finished',
  },

  fakeRates: (() => {
    try {
      return process.env.FAKE_RATES ? JSON.parse(process.env.FAKE_RATES) : null;
    } catch {
      return null;
    }
  })(),
};
