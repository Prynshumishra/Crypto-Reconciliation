'use strict';

const express = require('express');
const { connect } = require('./db/connection');
const reconcileRouter = require('./routes/reconcile');
const errorHandler = require('./middleware/errorHandler');
const config = require('./config');

const app = express();

app.use(express.json());

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/', reconcileRouter);
app.use(errorHandler);

async function start() {
  await connect();
  app.listen(config.port, () => {
    console.log(`Reconciliation engine listening on port ${config.port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});

module.exports = app;
