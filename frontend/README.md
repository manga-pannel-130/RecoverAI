# RecoverAI frontend

Responsive React 19/Vite operations console connected to the RecoverAI backend. The dashboard, payment ledger, investigation flow, recovery lab, customer pages, analytics, audit log, simulator, and settings all consume API data; no sample metrics are bundled into the interface.

## Local development

Create `.env` from `.env.example` and set:

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

Install dependencies and run:

```sh
npm ci
npm run dev
```

The application opens at `http://localhost:5173`. The backend must be running for data-backed routes; when unavailable, the UI shows an explicit disconnected state.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Payment, revenue, method, failure, and recovery overview |
| `/payments` | Searchable, filterable, sortable payment ledger |
| `/payments/:transactionId` | Diagnosis, eligibility, workflow execution, recovery and audit history |
| `/recovery` | Individual LangGraph and bounded baseline batch operations |
| `/customers` | Customer directory and payment/recovery statistics |
| `/customers/:customerId` | Customer profile, payment/recovery history, and associated audit activity |
| `/analytics` | Aggregate financial/recovery charts (no invented time series) |
| `/activity` | Filterable audit trail |
| `/simulator` | Synthetic payment creation |
| `/settings` | Monochrome appearance, backend connection, and simulation information |

The frontend reads only `VITE_API_BASE_URL`; credentials and server configuration remain backend-only. All actions are marked or described as simulated. The production static host must route unknown application paths back to `index.html` (SPA fallback).

Netlify deployment settings are defined in the repository-root `netlify.toml`. Configure `VITE_API_BASE_URL` in Netlify to the deployed backend URL ending in `/api`; do not put database credentials or AI keys in frontend environment variables.

## Checks

```sh
npm run lint
npm run build
```
