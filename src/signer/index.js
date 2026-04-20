'use strict';

const crypto = require('crypto');

/**
 * Produces the x-nowpayments-sig header value.
 * Matches the Go VerifyNowPaymentSignature implementation:
 *   - deep-sort all object keys alphabetically
 *   - JSON.stringify the sorted object
 *   - HMAC-SHA512 with the IPN secret
 *   - hex-encode the result
 */
function sign(payload, secret) {
  if (!secret) return '';
  const canonical = JSON.stringify(sortDeep(
    typeof payload === 'string' ? JSON.parse(payload) : payload
  ));
  return crypto
    .createHmac('sha512', secret)
    .update(canonical)
    .digest('hex');
}

function sortDeep(value) {
  if (Array.isArray(value))  return value.map(sortDeep);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((acc, k) => {
      acc[k] = sortDeep(value[k]);
      return acc;
    }, {});
  }
  return value;
}

module.exports = { sign, sortDeep };
