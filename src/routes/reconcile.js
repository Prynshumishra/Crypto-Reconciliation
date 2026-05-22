'use strict';

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const defaultConfig = require('../config');
const Run = require('../models/Run');
const Result = require('../models/Result');
const { reconcile } = require('../services/reconciler');
const { generateCSV } = require('../services/reporting/generator');

const router = Router();

// POST /reconcile
router.post('/reconcile', async (req, res, next) => {
  try {
    const tolerances = resolveTolerances(req.body);
    const runId = uuidv4();

    await Run.create({
      runId,
      status: 'pending',
      config: tolerances,
    });

    const run = await reconcile(runId, tolerances);

    res.status(200).json({
      runId: run.runId,
      status: run.status,
      summary: run.summary,
    });
  } catch (err) {
    next(err);
  }
});

// GET /report/:runId  — full CSV download
router.get('/report/:runId', async (req, res, next) => {
  try {
    const run = await requireRun(req.params.runId, res);
    if (!run) return;

    const results = await Result.find({ runId: run.runId })
      .populate('userTransaction')
      .populate('exchangeTransaction')
      .lean();

    const csv = generateCSV(results);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="reconciliation-${run.runId}.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

// GET /report/:runId/summary
router.get('/report/:runId/summary', async (req, res, next) => {
  try {
    const run = await requireRun(req.params.runId, res);
    if (!run) return;

    res.json({
      runId: run.runId,
      status: run.status,
      config: run.config,
      summary: run.summary,
    });
  } catch (err) {
    next(err);
  }
});

// GET /report/:runId/unmatched
router.get('/report/:runId/unmatched', async (req, res, next) => {
  try {
    const run = await requireRun(req.params.runId, res);
    if (!run) return;

    const results = await Result.find({
      runId: run.runId,
      category: { $in: ['UNMATCHED_USER', 'UNMATCHED_EXCHANGE'] },
    })
      .populate('userTransaction')
      .populate('exchangeTransaction')
      .lean();

    const formatted = results.map((r) => ({
      category: r.category,
      reason: r.reason,
      transaction: r.userTransaction || r.exchangeTransaction,
    }));

    res.json({ runId: run.runId, count: formatted.length, unmatched: formatted });
  } catch (err) {
    next(err);
  }
});

// --- Helpers ---

function resolveTolerances(body = {}) {
  return {
    timestampToleranceSec:
      Number(body.timestampToleranceSec) || defaultConfig.matching.timestampToleranceSec,
    quantityTolerancePct:
      Number(body.quantityTolerancePct) || defaultConfig.matching.quantityTolerancePct,
  };
}

async function requireRun(runId, res) {
  const run = await Run.findOne({ runId }).lean();
  if (!run) {
    res.status(404).json({ error: `Run not found: ${runId}` });
    return null;
  }
  return run;
}

module.exports = router;
