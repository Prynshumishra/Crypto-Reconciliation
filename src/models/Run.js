'use strict';

const { Schema, model } = require('mongoose');

const runSchema = new Schema(
  {
    runId: { type: String, required: true, unique: true },
    createdAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['pending', 'running', 'completed', 'failed'],
      default: 'pending',
    },
    config: {
      timestampToleranceSec: { type: Number, required: true },
      quantityTolerancePct: { type: Number, required: true },
    },
    summary: {
      matched: { type: Number, default: 0 },
      conflicting: { type: Number, default: 0 },
      unmatchedUser: { type: Number, default: 0 },
      unmatchedExchange: { type: Number, default: 0 },
      dataQualityIssues: { type: Number, default: 0 },
    },
    errorMessage: { type: String, default: null },
  },
  { versionKey: false }
);

module.exports = model('Run', runSchema);
