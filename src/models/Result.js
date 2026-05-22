'use strict';

const { Schema, model, Types } = require('mongoose');

const conflictSchema = new Schema(
  {
    field: String,
    userValue: Schema.Types.Mixed,
    exchangeValue: Schema.Types.Mixed,
    detail: String,
  },
  { _id: false }
);

const resultSchema = new Schema(
  {
    runId: { type: String, required: true, index: true },
    category: {
      type: String,
      enum: ['MATCHED', 'CONFLICTING', 'UNMATCHED_USER', 'UNMATCHED_EXCHANGE'],
      required: true,
    },
    reason: { type: String, required: true },
    matchScore: { type: Number, default: null },
    userTransaction: { type: Types.ObjectId, ref: 'Transaction', default: null },
    exchangeTransaction: { type: Types.ObjectId, ref: 'Transaction', default: null },
    conflicts: { type: [conflictSchema], default: [] },
  },
  { timestamps: false, versionKey: false }
);

resultSchema.index({ runId: 1, category: 1 });

module.exports = model('Result', resultSchema);
