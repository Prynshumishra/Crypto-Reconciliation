'use strict';

const HEADERS = [
  'category',
  'reason',
  'match_score',
  // user side
  'user_id',
  'user_timestamp',
  'user_type',
  'user_asset',
  'user_quantity',
  'user_price_usd',
  'user_fee',
  'user_note',
  // exchange side
  'exchange_id',
  'exchange_timestamp',
  'exchange_type',
  'exchange_asset',
  'exchange_quantity',
  'exchange_price_usd',
  'exchange_fee',
  'exchange_note',
  // conflict details
  'conflict_fields',
];

/**
 * Converts an array of Result documents (populated with Transaction refs)
 * into a CSV string.
 */
function generateCSV(results) {
  const rows = [HEADERS.join(',')];

  for (const r of results) {
    const u = r.userTransaction;   // populated Transaction or null
    const e = r.exchangeTransaction; // populated Transaction or null

    const conflictStr = (r.conflicts || [])
      .map((c) => {
        const base = `${c.field}:user=${c.userValue}|exchange=${c.exchangeValue}`;
        return c.detail ? `${base}|detail=${c.detail}` : base;
      })
      .join(' | ');

    const cols = [
      csv(r.category),
      csv(r.reason),
      csv(r.matchScore != null ? r.matchScore.toFixed(4) : ''),
      // user
      csv(u ? u.originalId : ''),
      csv(u ? (u.timestamp ? u.timestamp.toISOString() : u.rawTimestamp) : ''),
      csv(u ? u.type : ''),
      csv(u ? u.asset : ''),
      csv(u && u.quantity != null ? u.quantity : ''),
      csv(u && u.priceUsd != null ? u.priceUsd : ''),
      csv(u && u.fee != null ? u.fee : ''),
      csv(u ? u.note : ''),
      // exchange
      csv(e ? e.originalId : ''),
      csv(e ? (e.timestamp ? e.timestamp.toISOString() : e.rawTimestamp) : ''),
      csv(e ? e.type : ''),
      csv(e ? e.asset : ''),
      csv(e && e.quantity != null ? e.quantity : ''),
      csv(e && e.priceUsd != null ? e.priceUsd : ''),
      csv(e && e.fee != null ? e.fee : ''),
      csv(e ? e.note : ''),
      // conflicts
      csv(conflictStr),
    ];

    rows.push(cols.join(','));
  }

  return rows.join('\n');
}

/** Wraps a value in double-quotes, escaping any internal double-quotes. */
function csv(val) {
  const str = val == null ? '' : String(val);
  return `"${str.replace(/"/g, '""')}"`;
}

module.exports = { generateCSV };
