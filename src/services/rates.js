'use strict';
const config = require('../../config');

// Default USD → crypto rates (approximate)
const DEFAULT_RATES = {
  usdttrc20: 1.0,
  usdterc20: 1.0,
  usdc:      1.0,
  usdtbsc:   1.0,
  usdtsol:   1.0,
  dai:       1.0,
  btc:       0.0000154,
  eth:       0.000330,
  bnbbsc:    0.001550,
  ltc:       0.010500,
  xrp:       1.520000,
  doge:      6.800000,
  sol:       0.005800,
};

function getRate(toCurrency) {
  const rates = config.fakeRates || DEFAULT_RATES;
  return rates[toCurrency.toLowerCase()] || 1.0;
}

function estimate(amount, fromCurrency, toCurrency) {
  // Always treat fromCurrency as USD
  const rate      = getRate(toCurrency);
  const estimated = parseFloat((amount * rate).toFixed(8));
  return {
    currency_from:    fromCurrency.toLowerCase(),
    currency_to:      toCurrency.toLowerCase(),
    amount_from:      amount,
    estimated_amount: estimated,
  };
}

function getSupportedCurrencies() {
  return Object.keys(config.fakeRates || DEFAULT_RATES);
}

module.exports = { estimate, getSupportedCurrencies };
