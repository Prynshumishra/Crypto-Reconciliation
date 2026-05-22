# Crypto Transaction Reconciliation Engine

A production-grade Node.js service that ingests user and exchange CSV exports, matches transactions across both sources, flags data quality issues, and produces a structured reconciliation report via a REST API.

---

## Tech Stack

- **Runtime:** Node.js v18+
- **Framework:** Express
- **Database:** MongoDB Atlas (Mongoose)
- **CSV parsing:** csv-parse

---

## Setup

### 1. Clone & Install

```bash
git clone <your-repo-url>
cd crypto-reconciliation
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` and set your MongoDB Atlas connection string:

```env
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/reconciliation?retryWrites=true&w=majority
PORT=3000
TIMESTAMP_TOLERANCE_SECONDS=300
QUANTITY_TOLERANCE_PCT=0.01
USER_CSV_PATH=./data/user_transactions.csv
EXCHANGE_CSV_PATH=./data/exchange_transactions.csv
```

### 3. Add Data Files

Place your CSV files in `data/`:

```
data/
  user_transactions.csv
  exchange_transactions.csv
```

Sample files are already included for testing.

### 4. Run

```bash
# Production
npm start

# Development (auto-reload)
npm run dev
```

The server starts on `http://localhost:3000`.

---

## API Reference

### `POST /reconcile`

Triggers a reconciliation run. Optionally override tolerances per-request.

**Request body (all fields optional):**
```json
{
  "timestampToleranceSec": 300,
  "quantityTolerancePct": 0.01
}
```

**Response:**
```json
{
  "runId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "completed",
  "summary": {
    "matched": 14,
    "conflicting": 1,
    "unmatchedUser": 7,
    "unmatchedExchange": 2,
    "dataQualityIssues": 4
  }
}
```

---

### `GET /report/:runId`

Downloads the full reconciliation report as a CSV file.

**Columns:**
`category`, `reason`, `match_score`, `user_id`, `user_timestamp`, `user_type`, `user_asset`, `user_quantity`, `user_price_usd`, `user_fee`, `user_note`, `exchange_id`, `exchange_timestamp`, `exchange_type`, `exchange_asset`, `exchange_quantity`, `exchange_price_usd`, `exchange_fee`, `exchange_note`, `conflict_fields`

---

### `GET /report/:runId/summary`

Returns match/mismatch counts for a run.

```json
{
  "runId": "...",
  "status": "completed",
  "config": { "timestampToleranceSec": 300, "quantityTolerancePct": 0.01 },
  "summary": { "matched": 14, "conflicting": 1, "unmatchedUser": 7, "unmatchedExchange": 2, "dataQualityIssues": 4 }
}
```

---

### `GET /report/:runId/unmatched`

Returns all unmatched rows with reasons.

```json
{
  "runId": "...",
  "count": 9,
  "unmatched": [
    {
      "category": "UNMATCHED_USER",
      "reason": "DATA_QUALITY_ISSUE: NEGATIVE_QUANTITY: -0.1",
      "transaction": { ... }
    }
  ]
}
```

---

### `GET /health`

Returns `{ "status": "ok" }` — useful for readiness checks.

---

## Configuration

Tolerances are resolved in this priority order:

| Priority | Source | Example |
|---|---|---|
| 1 (highest) | Request body on `POST /reconcile` | `{ "timestampToleranceSec": 60 }` |
| 2 | Environment variable | `TIMESTAMP_TOLERANCE_SECONDS=60` |
| 3 (default) | Hard-coded in `src/config/index.js` | 300s / 0.01% |

---

## Matching Algorithm

The engine uses **greedy scored matching**:

1. **Normalize** — canonicalise asset names (e.g. `bitcoin` → `BTC`) and detect type mirrors (`TRANSFER_OUT` on user side = `TRANSFER_IN` on exchange side).
2. **Index** — group exchange transactions by asset for O(1) bucket lookup.
3. **Score** — for each user transaction, score all unclaimed exchange candidates on:
   - `timestampScore = 1 − (Δt / toleranceSec)` clamped to [−1, 1]
   - `quantityScore  = 1 − (ΔQ% / tolerancePct)` clamped to [−1, 1]
4. **Classify** the best-scoring candidate:
   - Both scores ≥ 0 → **MATCHED**
   - Candidate exists within 5× timestamp window but values fail tolerance → **CONFLICTING**
   - No candidate found → **UNMATCHED_USER**
5. Unclaimed exchange transactions → **UNMATCHED_EXCHANGE**

---

## Data Quality Handling

Bad rows are **never silently dropped**. Each issue is flagged with a `reason`:

| Issue | Example Row | Flag |
|---|---|---|
| Malformed timestamp | USR-018 (`2024-03-03T`) | `MALFORMED_TIMESTAMP` |
| Negative quantity | USR-019 (`-0.1`) | `NEGATIVE_QUANTITY` |
| Duplicate row | USR-001 (appears twice) | `DUPLICATE` |
| Missing timestamp | USR-024 | `MISSING_TIMESTAMP` |
| Asset alias | USR-005 (`bitcoin`) | Normalised silently to `BTC` — not an error |

Flagged rows are persisted to the `transactions` collection with `dataQuality.isValid = false` and written to `UNMATCHED_USER` in the report with a `DATA_QUALITY_ISSUE` reason.

---

## Key Design Decisions

### 1. Synchronous reconciliation
The spec does not require async processing. For the dataset sizes involved (dozens to low thousands of rows), synchronous execution in the request handler is simpler, observable, and correct. The `Run.status` field supports upgrade to async/queue-based processing without a schema migration.

### 2. Conflicting vs Unmatched threshold
"Conflicting" requires a near-miss candidate — same asset + compatible type + timestamp within **5× the tolerance window**. Pairs further apart than that are classified as UNMATCHED, not CONFLICTING, because the pairing would be speculative.

### 3. Fee is not a matching criterion
Fees differ between sources (e.g. USR-010: 0.0015 vs EXC-1010: 0.002). Fee discrepancies are recorded in the `conflicts` array for CONFLICTING rows but do not affect the match/no-match decision — only timestamp and quantity drive scoring.

### 4. Duplicate detection is per-file
The validator tracks seen `transaction_id` values within each CSV separately. A USR-xxx ID colliding with an EXC-xxx ID would be a coincidence, not a duplicate.

### 5. CSV files are read from disk per run
No file-upload endpoint is specified. CSVs are read from `data/` on each `/reconcile` call. Paths are configurable via env vars so files can be swapped without code changes.
