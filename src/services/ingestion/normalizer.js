'use strict';

// Maps lowercase aliases → canonical ticker
const ASSET_ALIASES = {
  bitcoin: 'BTC',
  btc: 'BTC',
  ethereum: 'ETH',
  eth: 'ETH',
  solana: 'SOL',
  sol: 'SOL',
  polygon: 'MATIC',
  matic: 'MATIC',
  'tether': 'USDT',
  usdt: 'USDT',
  chainlink: 'LINK',
  link: 'LINK',
};

// Types that are mirror-images of each other across the user/exchange boundary
const TYPE_MIRRORS = {
  TRANSFER_OUT: 'TRANSFER_IN',
  TRANSFER_IN: 'TRANSFER_OUT',
};

const VALID_TYPES = new Set(['BUY', 'SELL', 'TRANSFER_IN', 'TRANSFER_OUT']);

function normalizeAsset(raw) {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  return ASSET_ALIASES[key] || raw.trim().toUpperCase();
}

function normalizeType(raw) {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  return VALID_TYPES.has(upper) ? upper : null;
}

/**
 * Returns true when a user-side type and exchange-side type represent the
 * same real-world event (e.g. TRANSFER_OUT from user == TRANSFER_IN at exchange).
 */
function typesAreCompatible(userType, exchangeType) {
  if (userType === exchangeType) return true;
  return TYPE_MIRRORS[userType] === exchangeType;
}

module.exports = { normalizeAsset, normalizeType, typesAreCompatible };
