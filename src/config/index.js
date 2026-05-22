'use strict';

require('dotenv').config();

const config = {
  port: parseInt(process.env.PORT, 10) || 3000,

  mongoUri: process.env.MONGODB_URI,

  matching: {
    timestampToleranceSec: parseFloat(process.env.TIMESTAMP_TOLERANCE_SECONDS) || 300,
    quantityTolerancePct: parseFloat(process.env.QUANTITY_TOLERANCE_PCT) || 0.01,
  },

  csv: {
    userPath: process.env.USER_CSV_PATH || './data/user_transactions.csv',
    exchangePath: process.env.EXCHANGE_CSV_PATH || './data/exchange_transactions.csv',
  },
};

if (!config.mongoUri) {
  throw new Error('MONGODB_URI environment variable is required');
}

module.exports = config;
