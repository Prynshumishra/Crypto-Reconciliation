'use strict';

const { typesAreCompatible } = require('../ingestion/normalizer');
const { timestampScore, quantityScore, buildConflicts } = require('./scorers');

// A near-miss is a candidate that shares asset+type but fails tolerance.
// We search within 5× the timestamp tolerance to find near-misses.
const NEAR_MISS_MULTIPLIER = 5;

/**
 * Runs the greedy scored matching algorithm across two arrays of persisted
 * Transaction documents. Returns four categorised arrays of Result payloads
 * (not yet persisted — the caller writes them).
 *
 * @param {Array} userTxns      - Transaction docs with source='user'
 * @param {Array} exchangeTxns  - Transaction docs with source='exchange'
 * @param {object} config       - { timestampToleranceSec, quantityTolerancePct }
 * @returns {{ matched, conflicting, unmatchedUser, unmatchedExchange }}
 */
function match(userTxns, exchangeTxns, config) {
  const { timestampToleranceSec, quantityTolerancePct } = config;
  const nearMissToleranceSec = timestampToleranceSec * NEAR_MISS_MULTIPLIER;

  // Index exchange transactions by normalizedAsset for O(1) bucket lookup
  const exchangeByAsset = buildAssetIndex(exchangeTxns);
  const claimedExchangeIds = new Set();

  const matched = [];
  const conflicting = [];
  const unmatchedUser = [];

  // Sort user transactions by timestamp to make greedy assignment deterministic
  const sortedUserTxns = [...userTxns].sort(byTimestamp);

  for (const u of sortedUserTxns) {
    // Invalid rows go directly to unmatched — they cannot be reliably matched
    if (!u.dataQuality.isValid) {
      const reasons = u.dataQuality.issues.map((i) => i.issue).join('; ');
      unmatchedUser.push(makeResult('UNMATCHED_USER', `DATA_QUALITY_ISSUE: ${reasons}`, u, null));
      continue;
    }

    const bucket = exchangeByAsset.get(u.normalizedAsset) || [];

    // --- Find candidates: same asset, compatible type, not claimed ---
    const candidates = bucket.filter(
      (e) => !claimedExchangeIds.has(e._id.toString()) && typesAreCompatible(u.normalizedType, e.normalizedType)
    );

    if (candidates.length === 0) {
      unmatchedUser.push(makeResult('UNMATCHED_USER', 'NO_EXCHANGE_CANDIDATE', u, null));
      continue;
    }

    // --- Score every candidate and pick the best ---
    const scored = candidates.map((e) => {
      const ts = timestampScore(u, e, timestampToleranceSec);
      const qty = quantityScore(u, e, quantityTolerancePct);
      return { e, ts, qty, total: ts + qty };
    });

    scored.sort((a, b) => b.total - a.total);
    const best = scored[0];

    if (best.ts >= 0 && best.qty >= 0) {
      // Both within tolerance → MATCHED
      claimedExchangeIds.add(best.e._id.toString());
      matched.push(makeResult('MATCHED', 'WITHIN_TOLERANCE', u, best.e, best.total));
      continue;
    }

    // Check if the best candidate is at least a near-miss (within 5× window)
    const isNearMiss =
      u.timestamp &&
      best.e.timestamp &&
      Math.abs(u.timestamp - best.e.timestamp) / 1000 <= nearMissToleranceSec;

    if (isNearMiss) {
      const conflicts = buildConflicts(u, best.e, best.ts, best.qty);
      const reason = conflicts.map((c) => `${c.field.toUpperCase()}_OUT_OF_TOLERANCE (${c.detail})`).join('; ');
      claimedExchangeIds.add(best.e._id.toString());
      conflicting.push(makeResult('CONFLICTING', reason, u, best.e, best.total, conflicts));
    } else {
      unmatchedUser.push(makeResult('UNMATCHED_USER', 'NO_CLOSE_MATCH', u, null));
    }
  }

  // Any exchange transaction not claimed is unmatched
  const unmatchedExchange = exchangeTxns
    .filter((e) => !claimedExchangeIds.has(e._id.toString()))
    .map((e) => makeResult('UNMATCHED_EXCHANGE', 'NOT_FOUND_IN_USER_FILE', null, e));

  return { matched, conflicting, unmatchedUser, unmatchedExchange };
}

// --- Helpers ---

function buildAssetIndex(txns) {
  const map = new Map();
  for (const t of txns) {
    const key = t.normalizedAsset;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(t);
  }
  return map;
}

function byTimestamp(a, b) {
  const ta = a.timestamp ? a.timestamp.getTime() : 0;
  const tb = b.timestamp ? b.timestamp.getTime() : 0;
  return ta - tb;
}

function makeResult(category, reason, userTxn, exchangeTxn, matchScore = null, conflicts = []) {
  return {
    category,
    reason,
    matchScore,
    userTransaction: userTxn ? userTxn._id : null,
    exchangeTransaction: exchangeTxn ? exchangeTxn._id : null,
    conflicts,
    // Carry full docs for CSV generation (not persisted on Result)
    _userDoc: userTxn,
    _exchangeDoc: exchangeTxn,
  };
}

module.exports = { match };
