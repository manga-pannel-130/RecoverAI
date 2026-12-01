# RecoverAI backend

Express 5 API, Prisma/PostgreSQL persistence, optional Groq diagnosis, deterministic recovery fallback, and LangGraph recovery orchestration. All payment and recovery actions are simulations.

## Setup and operations

1. Copy `.env.example` to `.env` and set `DATABASE_URL`. Set `GROQ_API_KEY` only when AI diagnosis is desired.
2. Run `npm ci`, `npm run db:generate`, then `npm run db:migrate`.
3. Optionally run `npm run seed` to create synthetic demo customers and payments.
4. Start with `npm start` (or `npm run dev` while developing).

`npm run db:migrate` deploys the checked-in Prisma migrations. The schema stabilization migration converts existing floating-point currency columns to `DECIMAL(14,2)`, migrates JSON-string audit metadata to JSONB, adds nullable lock/scheduling/idempotency fields and indexes, and adds nonnegative/range constraints. Existing records are retained; monetary values are rounded to cents. Existing metadata was written with `JSON.stringify` and must contain valid JSON for the conversion.

Seeding is idempotent and uses `DEMO_` IDs; it never clears normal data. Explicit demo-only reset requires `npm run seed -- --reset --confirm-reset` and is refused when `NODE_ENV=production`.

The Free Render service runs migrations and the default synthetic seed at API startup, before Express listens. The seed creates 30 demo customers and 100 demo payments and skips existing IDs, so it is safe to rerun after a cold start. Do not seed real customer or payment information into the public demo.

## Environment

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port; defaults to `5000`, honors hosting-assigned ports |
| `DATABASE_URL` | PostgreSQL connection string |
| `GROQ_API_KEY` | Optional backend-only Groq key |
| `GROQ_MODEL` | Optional Groq chat model; default `llama-3.3-70b-versatile` |
| `GROQ_TIMEOUT_MS` | Groq timeout in milliseconds; default `12000` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated exact frontend origins |
| `FRONTEND_URL` | Single-origin CORS alternative |

When Groq is not configured or its request/response fails validation, diagnosis explicitly returns `source: "BASELINE"`. Groq is never required for tests.

## API contract

All responses use JSON. Paginated collections return:

```json
{
  "data": [],
  "pagination": { "page": 1, "limit": 20, "total": 0, "pages": 0 }
}
```

Errors return `{ "error": "...", "requestId": "..." }`; unexpected internal errors do not expose exception details.

| Method and path | Request/query | Result |
| --- | --- | --- |
| `GET /api/health` | — | Database connection state; `503` if unavailable |
| `GET /api/config` | — | Non-secret feature/configuration status |
| `GET /api/metrics` | — | Summary, definitions, and method/segment/failure breakdowns |
| `GET /api/payments` | `page`, `limit` (1–100), `search`, `status` (comma-separated), `paymentMethod`, `failureReason`, `sort`, `direction` | Filtered payment ledger with customer |
| `GET /api/payments/failed` | Same pagination/filter/sort options | Failed and abandoned payments |
| `GET /api/payments/:transactionId` | — | Payment, customer, recoveries, and audit events |
| `POST /api/payments/simulate` | `{ "customerId": "...", "amount": 12.50, "paymentMethod": "CARD" }` | Creates a synthetic payment and audit record |
| `POST /api/ai/diagnose/:transactionId` | — | `diagnosis`, `recoverable`, probability/confidence estimates, strategy, reason, and `source` (`AI` or `BASELINE`) |
| `POST /api/agent/recover/:transactionId` | Optional `Idempotency-Key` header | Executes the LangGraph policy-constrained simulation and persists its result |
| `POST /api/batch/recover` | `{ "limit": 1 }` (maximum 50) | Runs deterministic baseline batch simulation, reports skipped items and aggregate outcomes |
| `GET /api/customers` | `page`, `limit`, `search`, `segment`, `optedOut` | Customer list and payment/recovery counts |
| `GET /api/customers/:customerId` | — | Customer profile, recent payments, and recovery history |
| `GET /api/customers/:customerId/payments` | `page`, `limit` | Paginated customer payment history |
| `GET /api/customers/:customerId/activity` | `page`, `limit` | Paginated audit events for this customer's transactions |
| `GET /api/recoveries` | `page`, `limit`, optional validated `status` | Recovery decision history with payment/customer |
| `GET /api/activity` | `page`, `limit`, `eventType`, `agent`, `transactionId`, `from`, `to` | Chronological, filterable audit events |

Mutations have rate limits; batch recovery is separately capped at five runs per hour and 50 records per run. Payment recovery is guarded by a database lock and an idempotency key. A repeated request with the same key returns the existing recovery result. Batch mode intentionally uses the baseline, not the individual LangGraph/AI workflow.

## Metric definitions

- `overallSuccessRate`: successful plus recovered payments divided by all transactions.
- `recoveryRate`: recovered payments divided by recovered plus still-failed/abandoned payments with a failure reason.
- `revenueAtRisk`: amount of payments currently failed or abandoned; recovered revenue is separate.
- `recoveredRevenue`: sum of recorded recovered amounts.

These are simulation aggregates, not forecasts or calibrated predictions. Historical time-series data is not generated.

## Tests

```sh
npm test
npm run db:validate
```

The test suite covers baseline mapping/policy, strict AI response parsing and fallback, metric denominators/empty sets, API validation, LangGraph outcomes, and duplicate/locked recovery requests. Database integration against PostgreSQL is not run by the default suite.
