'use strict';

/**
 * Validates a single raw row and returns a list of data quality issues.
 * Never throws — always returns an array (empty = valid).
 */
function validateRow(row, seenIds) {
  const issues = [];

  // Duplicate detection
  if (seenIds.has(row.transaction_id)) {
    issues.push({ field: 'transaction_id', issue: 'DUPLICATE: id already seen in this file' });
  } else {
    seenIds.add(row.transaction_id);
  }

  // Timestamp
  const tsRaw = (row.timestamp || '').trim();
  if (!tsRaw) {
    issues.push({ field: 'timestamp', issue: 'MISSING_TIMESTAMP' });
  } else {
    const parsed = new Date(tsRaw);
    if (isNaN(parsed.getTime())) {
      issues.push({ field: 'timestamp', issue: `MALFORMED_TIMESTAMP: "${tsRaw}"` });
    }
  }

  // Quantity
  const qty = parseFloat(row.quantity);
  if (row.quantity === '' || row.quantity === undefined || row.quantity === null) {
    issues.push({ field: 'quantity', issue: 'MISSING_QUANTITY' });
  } else if (isNaN(qty)) {
    issues.push({ field: 'quantity', issue: `NON_NUMERIC_QUANTITY: "${row.quantity}"` });
  } else if (qty < 0) {
    issues.push({ field: 'quantity', issue: `NEGATIVE_QUANTITY: ${qty}` });
  }

  // Type
  if (!row.type || !row.type.trim()) {
    issues.push({ field: 'type', issue: 'MISSING_TYPE' });
  }

  // Asset
  if (!row.asset || !row.asset.trim()) {
    issues.push({ field: 'asset', issue: 'MISSING_ASSET' });
  }

  return issues;
}

module.exports = { validateRow };
