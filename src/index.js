'use strict';
const express = require('express');
const config  = require('../config');

const logger         = require('./middleware/logger');
const authRoute      = require('./routes/auth');
const invoiceRoute   = require('./routes/invoice');
const currencyRoutes = require('./routes/currencies');
const payoutRoute    = require('./routes/payout');
const controlRoute   = require('./routes/control');

const app = express();
app.use(express.json());
app.use(logger);

// NowPayments API paths
app.use('/v1/auth',    authRoute);
app.use('/v1/invoice', invoiceRoute);
app.use('/v1',         currencyRoutes);  // /v1/full-currencies, /v1/estimate
app.use('/v1/payout',  payoutRoute);

// Control panel
app.use('/control', controlRoute);

// Health
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'fake-nowpayments' }));

// 404
app.use((req, res) => {
  console.warn(`[fake-np] 404 → ${req.method} ${req.path}`);
  res.status(404).json({ message: `Route not found: ${req.method} ${req.path}` });
});

// Error handler
app.use((err, req, res, _next) => {
  console.error('[fake-np] Unhandled error:', err);
  res.status(500).json({ message: err.message });
});

const server = app.listen(config.port, () => {
  console.log('\n\x1b[36m🔧  Fake NowPayments server\x1b[0m');
  console.log(`    Listening on       : http://localhost:${config.port}`);
  console.log(`    Deposit webhooks → : ${config.webhooks.depositUrl}`);
  console.log(`    Payout  webhooks → : ${config.webhooks.payoutUrl}`);
  console.log(`    IPN secret set     : ${config.ipnSecret ? 'yes' : 'no (signature skipped)'}`);
  console.log('');
  console.log('    \x1b[33mBehaviour:\x1b[0m');
  console.log(`      Deposit: waiting → confirming (${config.behaviour.depositConfirmDelayMs}ms) → "${config.behaviour.depositFinalStatus}" (${config.behaviour.depositFinalDelayMs}ms)`);
  console.log(`      Payout:  creating → verified → "${config.behaviour.payoutFinalStatus}" (${config.behaviour.payoutWebhookDelayMs}ms after verify)`);
  console.log('');
  console.log('    \x1b[33mControl panel:\x1b[0m');
  console.log(`      GET    /control/state           view all invoices + payouts`);
  console.log(`      DELETE /control/state           reset all state`);
  console.log(`      POST   /control/deposit-webhook fire deposit IPN now`);
  console.log(`      POST   /control/payout-webhook  fire payout IPN now`);
  console.log(`      GET    /control/config          current behaviour settings`);
  console.log(`      POST   /control/config          change behaviour at runtime`);
  console.log('');
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT',  () => server.close(() => process.exit(0)));
