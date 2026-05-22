'use strict';

/**
 * Scores how well two transactions match on timestamp proximity.
 * Returns a value in [-1, 1]: 1 = identical, 0 = at the tolerance boundary,
 * negative = beyond tolerance.
 */
function timestampScore(userTxn, exchangeTxn, toleranceSec) {
  if (!userTxn.timestamp || !exchangeTxn.timestamp) return -1;
  const diffSec = Math.abs(userTxn.timestamp - exchangeTxn.timestamp) / 1000;
  return Math.max(-1, Math.min(1, 1 - diffSec / toleranceSec));
}

/**
 * Scores how well two transactions match on quantity.
 * Returns a value in [-1, 1]: 1 = identical, 0 = at the tolerance boundary,
 * negative = beyond tolerance.
 */
function quantityScore(userTxn, exchangeTxn, tolerancePct) {
  if (userTxn.quantity == null || exchangeTxn.quantity == null) return -1;
  if (userTxn.quantity === 0 && exchangeTxn.quantity === 0) return 1;

  const base = Math.abs(userTxn.quantity);
  const diffPct = (Math.abs(userTxn.quantity - exchangeTxn.quantity) / base) * 100;
  return Math.max(-1, Math.min(1, 1 - diffPct / tolerancePct));
}

/**
 * Produces a human-readable conflict list for a near-miss pair.
 */
function buildConflicts(userTxn, exchangeTxn, tsScore, qtyScore) {
  const conflicts = [];

  if (tsScore < 0 && userTxn.timestamp && exchangeTxn.timestamp) {
    const diffSec = Math.abs(userTxn.timestamp - exchangeTxn.timestamp) / 1000;
    conflicts.push({
      field: 'timestamp',
      userValue: userTxn.timestamp,
      exchangeValue: exchangeTxn.timestamp,
      detail: `${diffSec.toFixed(0)}s apart`,
    });
  }

  if (qtyScore < 0 && userTxn.quantity != null && exchangeTxn.quantity != null) {
    const diffPct =
      (Math.abs(userTxn.quantity - exchangeTxn.quantity) / Math.abs(userTxn.quantity)) * 100;
    conflicts.push({
      field: 'quantity',
      userValue: userTxn.quantity,
      exchangeValue: exchangeTxn.quantity,
      detail: `${diffPct.toFixed(4)}% difference`,
    });
  }

  return conflicts;
}

module.exports = { timestampScore, quantityScore, buildConflicts };
