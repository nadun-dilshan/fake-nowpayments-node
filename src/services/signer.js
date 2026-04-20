'use strict';
const crypto = require('crypto');

/**
 * Produces the x-nowpayments-sig header value.
 * Matches the VerifyNowPaymentSignature function in your Go payment service:
 *   - Parse JSON
 *   - Recursively sort object keys
 *   - Re-serialize to canonical JSON
 *   - HMAC-SHA512 with the IPN secret
 */
function sign(payload, secret) {
  if (!secret) return '';

  const raw    = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const parsed = JSON.parse(raw);
  const canonical = JSON.stringify(normalize(parsed));

  return crypto
    .createHmac('sha512', secret)
    .update(canonical)
    .digest('hex');
}

function normalize(value) {
  if (Array.isArray(value)) {
    return value.map(normalize);
  }
  if (value !== null && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = normalize(value[key]);
        return acc;
      }, {});
  }
  return value;
}

module.exports = { sign };
