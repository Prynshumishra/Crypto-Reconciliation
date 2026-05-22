'use strict';

const mongoose = require('mongoose');
const config = require('../config');

async function connect() {
  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });
  console.log('Connected to MongoDB Atlas');
}

async function disconnect() {
  await mongoose.disconnect();
}

module.exports = { connect, disconnect };
