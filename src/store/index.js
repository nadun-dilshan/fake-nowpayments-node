'use strict';

/**
 * Thread-safe (single-threaded Node) in-memory store.
 * Holds invoices (deposits) and payouts keyed by their IDs.
 */

const invoices = new Map(); // orderID → invoice
const payouts  = new Map(); // batchID → payout
let   authToken = null;

// ── Invoice ────────────────────────────────────────────────────────────────

function saveInvoice(invoice) {
  invoices.set(invoice.orderId, invoice);
  return invoice;
}

function getInvoiceByOrderId(orderId) {
  return invoices.get(orderId) || null;
}

function getInvoiceById(id) {
  for (const inv of invoices.values()) {
    if (inv.id === id) return inv;
  }
  return null;
}

function updateInvoiceStatus(orderId, status) {
  const inv = invoices.get(orderId);
  if (!inv) return false;
  inv.status    = status;
  inv.updatedAt = new Date().toISOString();
  return true;
}

// ── Payout ─────────────────────────────────────────────────────────────────

function savePayout(payout) {
  payouts.set(payout.id, payout);
  return payout;
}

function getPayout(batchId) {
  return payouts.get(batchId) || null;
}

function updatePayoutStatus(batchId, status) {
  const p = payouts.get(batchId);
  if (!p) return false;
  p.status    = status;
  p.updatedAt = new Date().toISOString();
  return true;
}

// ── Auth ───────────────────────────────────────────────────────────────────

function setAuthToken(token, expiresAt) {
  authToken = { token, expiresAt };
}

function getAuthToken() {
  return authToken;
}

// ── Dump / Reset ───────────────────────────────────────────────────────────

function dump() {
  return {
    invoices: Object.fromEntries(invoices),
    payouts:  Object.fromEntries(payouts),
  };
}

function reset() {
  invoices.clear();
  payouts.clear();
  authToken = null;
}

module.exports = {
  saveInvoice, getInvoiceByOrderId, getInvoiceById, updateInvoiceStatus,
  savePayout, getPayout, updatePayoutStatus,
  setAuthToken, getAuthToken,
  dump, reset,
};
