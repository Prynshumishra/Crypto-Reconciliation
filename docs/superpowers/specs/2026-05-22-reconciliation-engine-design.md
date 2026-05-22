# Transaction Reconciliation Engine — Design Spec

**Date:** 2026-05-22  
**Status:** Approved  
**Stack:** Node.js v22, Express, MongoDB Atlas (Mongoose), csv-parse

---

## 1. Project Structure

```
crypto-reconciliation/
├── src/
│   ├── config/index.js              # Env + defaults (tolerances, DB URI, CSV paths)
│   ├── db/connection.js             # Mongoose connect to MongoDB Atlas
│   ├── models/
│   │   ├── Transaction.js           # Raw parsed rows from both sources
│   │   ├── Run.js                   # One document per POST /reconcile invocation
│   │   └── Result.js                # One document per reconciliation pair/row
│   ├── services/
│   │   ├── ingestion/
│   │   │   ├── parser.js            # csv-parse stream → raw row objects
│   │   │   ├── validator.js         # Flag bad rows (negative qty, bad ts, dups)
│   │   │   └── normalizer.js        # Canonical asset names, type mirroring
│   │   ├── matching/
│   │   │   ├── engine.js            # Greedy scored matching orchestrator
│   │   │   └── scorers.js           # timestampScore(), quantityScore()
│   │   └── reporting/
│   │       └── generator.js         # Produce CSV bytes from Result documents
│   ├── routes/
│   │   └── reconcile.js             # 4 API endpoints
│   ├── middleware/
│   │   └── errorHandler.js          # Centralised Express error handler
│   └── app.js                       # Express app bootstrap
├── data/
│   ├── user_transactions.csv
│   └── exchange_transactions.csv
├── .env.example
├── package.json
└── README.md
```

---

## 2. Database Schemas

### 2.1 `transactions`

One document per raw CSV row (both sources share this collection).

| Field | Type | Notes |
|---|---|---|
| `source` | `'user' \| 'exchange'` | Which file the row came from |
| `runId` | String | Links to the Run that ingested it |
| `originalId` | String | `USR-xxx` or `EXC-xxx` |
| `rawTimestamp` | String | Exactly as parsed from CSV |
| `timestamp` | Date \| null | null if unparseable |
| `type` | String | Original type value |
| `asset` | String | Original asset value |
| `quantity` | Number \| null | null if invalid |
| `priceUsd` | Number | |
| `fee` | Number | |
| `note` | String | |
| `normalizedType` | String | `BUY \| SELL \| TRANSFER_IN \| TRANSFER_OUT` |
| `normalizedAsset` | String | Canonical ticker: `BTC`, `ETH`, `SOL`… |
| `dataQuality.isValid` | Boolean | false if any issue found |
| `dataQuality.issues` | Array | `[{ field, issue }]` |

### 2.2 `runs`

One document per `/reconcile` call.

| Field | Type | Notes |
|---|---|---|
| `runId` | String (uuid v4) | Primary identifier |
| `createdAt` | Date | |
| `status` | `'pending'\|'running'\|'completed'\|'failed'` | |
| `config.timestampToleranceSec` | Number | |
| `config.quantityTolerancePct` | Number | |
| `summary.matched` | Number | |
| `summary.conflicting` | Number | |
| `summary.unmatchedUser` | Number | |
| `summary.unmatchedExchange` | Number | |
| `summary.dataQualityIssues` | Number | |
| `errorMessage` | String \| null | |

### 2.3 `results`

One document per output row in the reconciliation report.

| Field | Type | Notes |
|---|---|---|
| `runId` | String | |
| `category` | `'MATCHED'\|'CONFLICTING'\|'UNMATCHED_USER'\|'UNMATCHED_EXCHANGE'` | |
| `reason` | String | Human-readable explanation |
| `matchScore` | Number \| null | Total score (max 2.0); null for unmatched |
| `userTransaction` | ObjectId | Ref → transactions; null for UNMATCHED_EXCHANGE |
| `exchangeTransaction` | ObjectId | Ref → transactions; null for UNMATCHED_USER |
| `conflicts` | Array | `[{ field, userValue, exchangeValue }]` for CONFLICTING |

---

## 3. Matching Algorithm (Greedy Scored)

### 3.1 Normalization (pre-matching pass)

- **Asset aliases** (case-insensitive map applied at ingest):
  - `bitcoin` → `BTC`
  - `ethereum` → `ETH`
  - `solana` → `SOL`
  - `polygon` / `matic` → `MATIC`
  - Additional aliases configurable in `normalizer.js`
- **Type mirroring:** `TRANSFER_OUT` (user perspective) and `TRANSFER_IN` (exchange perspective) represent the same event from opposite sides — treated as compatible during matching.
- **Invalid rows** (`dataQuality.isValid = false`) are written directly to UNMATCHED with reason `DATA_QUALITY_ISSUE` and bypass the matching loop entirely.

### 3.2 Greedy Loop

```
for each user transaction U (sorted by timestamp asc):
  candidates = exchange transactions where:
    - normalizedAsset === U.normalizedAsset
    - types are compatible (exact match OR mirrored pair)
    - not yet claimed by a previous match

  if candidates is empty:
    → UNMATCHED_USER (reason: NO_EXCHANGE_CANDIDATE)

  score each candidate C:
    Δt   = |U.timestamp - C.timestamp| in seconds
    ΔQ%  = |U.quantity - C.quantity| / U.quantity * 100
    tsScore  = 1 − (Δt   / timestampToleranceSec)   clamped [-1, 1]
    qtyScore = 1 − (ΔQ%  / quantityTolerancePct)    clamped [-1, 1]
    total    = tsScore + qtyScore                    (max 2.0)

  best = candidate with highest total score

  if tsScore >= 0 AND qtyScore >= 0:
    → MATCHED, claim best
  elif candidate exists (near-miss):
    → CONFLICTING, record which field(s) breached tolerance, claim best
  else:
    → UNMATCHED_USER (reason: NO_CLOSE_MATCH)

remaining unclaimed exchange transactions → UNMATCHED_EXCHANGE
```

### 3.3 Known Data Issues & Handling

| Issue | Row(s) | Resolution |
|---|---|---|
| Malformed timestamp | USR-018 (`2024-03-03T`) | `dataQuality.issues`, skips matching |
| Negative quantity | USR-019 (`-0.1`) | `dataQuality.issues`, skips matching |
| Duplicate row | USR-001 (appears twice) | Second occurrence flagged `DUPLICATE`, skips matching |
| Missing timestamp | USR-024 | `dataQuality.issues`, skips matching |
| Asset alias `bitcoin` | USR-005 | Normalised to `BTC` before matching |
| Qty discrepancy 0.3 vs 0.3001 | USR-012 / EXC-1012 | Within 0.01% default tolerance → MATCHED |
| Fee discrepancy | USR-010 / EXC-1010 | Fee is not a matching criterion; noted in conflicts if CONFLICTING |
| Exchange-only rows | EXC-1024, EXC-1025 | UNMATCHED_EXCHANGE |
| TRANSFER_OUT ↔ TRANSFER_IN | USR-004 / EXC-1004 | Mirrored type match |
| USR-009 / EXC-1009 | TRANSFER_OUT ↔ TRANSFER_IN | Same mirrored handling |

---

## 4. API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/reconcile` | Trigger a reconciliation run |
| `GET` | `/report/:runId` | Full report as CSV download |
| `GET` | `/report/:runId/summary` | `{ matched, conflicting, unmatchedUser, unmatchedExchange }` |
| `GET` | `/report/:runId/unmatched` | JSON array of unmatched rows with reasons |

### POST /reconcile

**Request body (all optional):**
```json
{
  "timestampToleranceSec": 300,
  "quantityTolerancePct": 0.01
}
```

**Response:**
```json
{
  "runId": "uuid-v4",
  "status": "completed",
  "summary": { "matched": 14, "conflicting": 2, "unmatchedUser": 5, "unmatchedExchange": 2 }
}
```

Reconciliation runs synchronously (suitable for the dataset sizes involved). If async is needed later, the `status` field and Run model already support it.

---

## 5. Configuration

Priority order (highest first):

1. **Request body** on `POST /reconcile` — per-run override
2. **Environment variables:**
   - `MONGODB_URI` — Atlas connection string (required)
   - `TIMESTAMP_TOLERANCE_SECONDS` — default `300`
   - `QUANTITY_TOLERANCE_PCT` — default `0.01`
   - `USER_CSV_PATH` — default `./data/user_transactions.csv`
   - `EXCHANGE_CSV_PATH` — default `./data/exchange_transactions.csv`
   - `PORT` — default `3000`
3. **Hard-coded defaults** in `src/config/index.js`

---

## 6. Report CSV Format

The full report CSV (`GET /report/:runId`) has these columns:

```
category, reason, matchScore,
user_id, user_timestamp, user_type, user_asset, user_quantity, user_price_usd, user_fee, user_note,
exchange_id, exchange_timestamp, exchange_type, exchange_asset, exchange_quantity, exchange_price_usd, exchange_fee, exchange_note,
conflict_fields
```

Empty cells where one side is absent (UNMATCHED_USER has no exchange_* columns, etc.).

---

## 7. Key Decisions on Unclear Requirements

1. **Synchronous reconciliation:** The assignment doesn't specify async. Given the file sizes (dozens of rows), synchronous is simpler and correct. The Run model's `status` field is designed to support async upgrade later without schema migration.

2. **Conflicting vs Unmatched threshold:** "Conflicting" requires a candidate to exist but fail tolerance. The near-miss window is defined as: same asset + compatible type + timestamp within `5× tolerance`. Anything beyond that is UNMATCHED, not CONFLICTING.

3. **Fee is not a matching field:** Fees differ between USR-010 and EXC-1010 (0.0015 vs 0.002). Fee discrepancies are recorded in `conflicts` for CONFLICTING rows but do not affect the match/no-match decision — only timestamp and quantity drive scoring.

4. **Duplicate handling:** Exact row duplicates (same `originalId`, same values) — only the first occurrence is matched; subsequent ones are flagged as `DUPLICATE` in data quality and written to UNMATCHED_USER.

5. **CSV data files are read-from-disk per run:** No file upload endpoint is specified in the assignment, so CSVs are read from `data/` on each call. Paths are env-configurable.
