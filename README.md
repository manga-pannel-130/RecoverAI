# RecoverAI

RecoverAI is an AI-assisted payment failure diagnosis and **recovery simulation** platform. It combines Groq-powered recommendations (when configured), a deterministic recovery baseline, LangGraph orchestration, PostgreSQL persistence, and auditable recovery analytics.

> **Simulation only:** this project does not connect to a payment gateway. It cannot charge a payment method, send customer notifications, or run real scheduled retries.

## Requirements

- Node.js 20.19+ or 22.12+ (Vite 8 requirement)
- PostgreSQL 14+
- Optional Groq API key for AI diagnosis; the baseline works without one

## Local setup

1. Create a PostgreSQL database and configure `backend/.env` from `backend/.env.example`. Replace the placeholder `DATABASE_URL`; add `GROQ_API_KEY` only if you want AI diagnosis. Never put secrets in frontend variables.
2. Install and initialize the backend:

   ```sh
   cd backend
   npm ci
   npm run db:generate
   npm run db:migrate
   npm run seed
   ```

   Seeding is repeatable and inserts synthetic records only. The optional `--customers` and `--payments` flags accept counts from 1 to 1000. A reset is disabled in production and requires both `--reset --confirm-reset`; it removes only records with the `DEMO_` identifiers.

3. Configure `frontend/.env` from `frontend/.env.example`. Set `VITE_API_BASE_URL` to the backend API URL (local default: `http://localhost:5000/api`).
4. Start the API and frontend in separate terminals:

   ```sh
   cd backend && npm start
   ```

   ```sh
   cd frontend && npm ci && npm run dev
   ```

   Open `http://localhost:5173`.

## Verification

```sh
cd backend
npm test
npm run db:validate
```

```sh
cd frontend
npm run lint
npm run build
```

Tests use Node's built-in test runner and mock Groq/Prisma-dependent services where possible. Applying migrations and exercising database routes requires a disposable PostgreSQL database.

## Deployment

- **Frontend:** Netlify builds the `frontend` directory using the checked-in `netlify.toml`. Set `VITE_API_BASE_URL` in Netlify to the Render API URL ending in `/api`. The included `_redirects` file provides the SPA fallback.
- **Backend and database:** the root `render.yaml` defines a **Free** Render Node web service and **Free** Render PostgreSQL database. Import the repository as a Render Blueprint; the API takes its database connection string from the database resource. Set `CORS_ALLOWED_ORIGINS` to the exact Netlify site origin (for example, `https://your-site.netlify.app`) when prompted.
- **Synthetic demo data:** at API startup, Render runs Prisma migrations and the idempotent seed before starting Express. The seed creates 30 synthetic customers and 100 synthetic payments using `DEMO_` IDs; existing IDs are skipped. It is not real customer data. Reset is disabled in production.
- **Free-tier limits:** Render's Free API can spin down when idle. Its Free PostgreSQL database expires after 30 days and has no backups; upgrade or migrate the database before expiry if you need to keep its data.
- **Optional AI:** set `GROQ_API_KEY` on the Render backend only. Without it, diagnosis uses the built-in deterministic baseline.

Deploy sequence: push this project to a Git provider, import `render.yaml` into Render, select a region/plan for its web service and database, then deploy the frontend to Netlify and set `VITE_API_BASE_URL` to the actual Render service URL plus `/api`. After choosing the Netlify site name, enter its exact origin for Render's `CORS_ALLOWED_ORIGINS` and redeploy the API if that value changes. Review provider pricing before provisioning; this repository configures deployment but does not create hosting resources.
- No paid services are required to run the project locally. Do not expose a production database or real customer/payment data through this unauthenticated portfolio demo.

The public demo API applies request validation, CORS origin checks, security headers, and rate limits. CORS is not authentication; do not use this sample as a payment-processing backend.

## API

The API's paths and request shapes are documented in [backend/README.md](backend/README.md). Frontend configuration and routes are documented in [frontend/README.md](frontend/README.md).
