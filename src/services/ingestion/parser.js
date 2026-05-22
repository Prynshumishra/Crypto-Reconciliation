'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse');
const { validateRow } = require('./validator');
const { normalizeAsset, normalizeType } = require('./normalizer');

/**
 * Parses a CSV file and returns an array of transaction objects ready for
 * persistence. Each object includes normalised fields and dataQuality metadata.
 * Bad rows are flagged but never silently dropped.
 *
 * @param {string} filePath  - absolute or relative path to the CSV
 * @param {'user'|'exchange'} source
 * @param {string} runId
 */
async function parseCSV(filePath, source, runId) {
  const absolutePath = path.resolve(filePath);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`CSV file not found: ${absolutePath}`);
  }

  const records = await readAllRecords(absolutePath);
  const seenIds = new Set();
  const transactions = [];

  for (const row of records) {
    const issues = validateRow(row, seenIds);
    const isValid = issues.length === 0;

    const tsRaw = (row.timestamp || '').trim();
    const parsedDate = tsRaw ? new Date(tsRaw) : null;
    const timestamp = parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate : null;

    const quantity = parseFloat(row.quantity);

    transactions.push({
      source,
      runId,
      originalId: (row.transaction_id || '').trim(),
      rawTimestamp: tsRaw,
      timestamp,
      type: (row.type || '').trim(),
      asset: (row.asset || '').trim(),
      quantity: isNaN(quantity) || quantity < 0 ? null : quantity,
      priceUsd: parseFloat(row.price_usd) || null,
      fee: parseFloat(row.fee) || null,
      note: (row.note || '').trim(),
      normalizedType: normalizeType(row.type),
      normalizedAsset: normalizeAsset(row.asset),
      dataQuality: { isValid, issues },
    });
  }

  return transactions;
}

function readAllRecords(filePath) {
  return new Promise((resolve, reject) => {
    const records = [];
    fs.createReadStream(filePath)
      .pipe(
        parse({
          columns: true,        // first row is header
          skip_empty_lines: true,
          trim: true,
          relax_column_count: true, // tolerate rows with fewer/more cols
        })
      )
      .on('data', (row) => records.push(row))
      .on('error', reject)
      .on('end', () => resolve(records));
  });
}

module.exports = { parseCSV };
