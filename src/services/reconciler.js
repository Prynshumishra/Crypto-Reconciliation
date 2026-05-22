'use strict';

const config = require('../config');
const { parseCSV } = require('./ingestion/parser');
const { match } = require('./matching/engine');
const Transaction = require('../models/Transaction');
const Run = require('../models/Run');
const Result = require('../models/Result');

/**
 * Executes a full reconciliation run end-to-end.
 *
 * @param {string} runId
 * @param {{ timestampToleranceSec: number, quantityTolerancePct: number }} tolerances
 * @returns {Promise<object>} updated Run document
 */
async function reconcile(runId, tolerances) {
  const run = await Run.findOneAndUpdate(
    { runId },
    { status: 'running' },
    { new: true }
  );

  try {
    // --- 1. Ingest ---
    const [userRows, exchangeRows] = await Promise.all([
      parseCSV(config.csv.userPath, 'user', runId),
      parseCSV(config.csv.exchangePath, 'exchange', runId),
    ]);

    // Persist all raw transactions (ordered:false so bad docs don't block good ones)
    const userDocs = await Transaction.insertMany(userRows, { ordered: false }).catch(
      handlePartialInsert
    );
    const exchangeDocs = await Transaction.insertMany(exchangeRows, { ordered: false }).catch(
      handlePartialInsert
    );

    const dqIssues =
      [...userDocs, ...exchangeDocs].filter((t) => !t.dataQuality.isValid).length;

    // --- 2. Match ---
    const { matched, conflicting, unmatchedUser, unmatchedExchange } = match(
      userDocs,
      exchangeDocs,
      tolerances
    );

    // --- 3. Persist results ---
    const resultDocs = [
      ...matched.map((r) => ({ ...r, runId })),
      ...conflicting.map((r) => ({ ...r, runId })),
      ...unmatchedUser.map((r) => ({ ...r, runId })),
      ...unmatchedExchange.map((r) => ({ ...r, runId })),
    ].map(stripInternalFields);

    await Result.insertMany(resultDocs, { ordered: false });

    // --- 4. Update run summary ---
    const summary = {
      matched: matched.length,
      conflicting: conflicting.length,
      unmatchedUser: unmatchedUser.length,
      unmatchedExchange: unmatchedExchange.length,
      dataQualityIssues: dqIssues,
    };

    return Run.findOneAndUpdate({ runId }, { status: 'completed', summary }, { new: true });
  } catch (err) {
    await Run.findOneAndUpdate(
      { runId },
      { status: 'failed', errorMessage: err.message },
      { new: true }
    );
    throw err;
  }
}

function stripInternalFields(r) {
  const { _userDoc, _exchangeDoc, ...rest } = r;
  return rest;
}

// Mongoose insertMany with ordered:false rejects with a BulkWriteError that
// still contains the successfully inserted docs on err.insertedDocs.
function handlePartialInsert(err) {
  if (err.insertedDocs && err.insertedDocs.length > 0) {
    return err.insertedDocs;
  }
  throw err;
}

module.exports = { reconcile };
