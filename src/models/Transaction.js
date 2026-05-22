'use strict';

const { Schema, model } = require('mongoose');

const dataQualityIssueSchema = new Schema(
  { field: String, issue: String },
  { _id: false }
);

const transactionSchema = new Schema(
  {
    source: { type: String, enum: ['user', 'exchange'], required: true },
    runId: { type: String, required: true, index: true },

    originalId: { type: String, required: true },
    rawTimestamp: { type: String },
    timestamp: { type: Date, default: null },
    type: { type: String },
    asset: { type: String },
    quantity: { type: Number, default: null },
    priceUsd: { type: Number, default: null },
    fee: { type: Number, default: null },
    note: { type: String, default: '' },

    normalizedType: { type: String, default: null },
    normalizedAsset: { type: String, default: null },

    dataQuality: {
      isValid: { type: Boolean, default: true },
      issues: { type: [dataQualityIssueSchema], default: [] },
    },
  },
  { timestamps: false, versionKey: false }
);

transactionSchema.index({ runId: 1, source: 1 });

module.exports = model('Transaction', transactionSchema);
