# Event Ticket Booking System

Full-stack event ticketing application built with React, TypeScript, Vite, Tailwind CSS, GSAP, TanStack Query, Node.js, Express 5, MongoDB (Mongoose Replica Set Transactions), Cloudinary, and Zod.

- **Frontend Deployment:** Vercel (`frontend/`)
- **Backend Deployment:** Render (`backend/` via `render.yaml`)
- **Database:** MongoDB Atlas (Replica Set required for multi-document ACID booking & snapshot transactions)

---

## Architecture & Repository Layout

```text
event-ticket-assesment/
├── backend/                # Express 5 + Mongoose + Zod API service
│   ├── scripts/            # create-admin.ts, sync-indexes.ts
│   ├── src/
│   │   ├── config/         # Zod-validated environment configuration
│   │   ├── modules/        # auth, users, events (Cloudinary signing), bookings
│   │   ├── shared/         # db pool/retries, LRU cache, clock, logger, errors, middleware
│   │   ├── app.ts          # Express app shell, CORS, Helmet, gzip compression, health probes
│   │   └── server.ts       # Bootstrap & graceful SIGTERM/SIGINT drain
│   ├── tests/              # Unit & mongodb-memory-server replica-set integration tests
│   └── .env.example
├── frontend/               # React 19 + Vite + Tailwind + GSAP + TanStack Query SPA
│   ├── public/             # favicon.png, robots.txt
│   ├── src/
│   │   ├── api/            # Typed Axios client + Cloudinary direct upload
│   │   ├── auth/           # AuthProvider, context, Protected/Admin route guards
│   │   ├── components/     # Floating Layout, SearchFilters, EventCard, AdminLayout, Toast, etc.
│   │   └── pages/          # Home, Events, EventDetail, MyBookings, BookingDetail, Admin, AdminAudit, AdminBookings
│   ├── tests/              # Vitest + React Testing Library suites
│   ├── vercel.json         # SPA rewrites & Content-Security-Policy headers
│   └── .env.example
├── docs/
│   └── API.md              # Full REST API & pagination contract
├── loadtests/
│   └── k6/                 # Grafana k6 load tests (4 events, 1000 users, 1000 bookings)
├── prompts/                # Raw unedited AI session prompt logs
├── .github/workflows/      # CI/CD pipeline (lint, typecheck, test, build, Render & Vercel deploy)
├── render.yaml             # Render Web Service blueprint for backend/
└── ARCHITECTURE.md         # System design & 20-phase implementation plan
```

---

## Prerequisites

- **Node.js** `>= 20` (LTS recommended) and **npm** `>= 10`
- **MongoDB Replica Set** (`rs0` locally, or MongoDB Atlas in production) — required for `session.withTransaction()` in booking creation, cancellation, and event snapshot updates.

---

## Environment Variables

Copy the example files before running locally (`.env` files are gitignored and never committed):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### Backend (`backend/.env`)

| Variable                | Required | Default                 | Description                                                   |
| ----------------------- | -------- | ----------------------- | ------------------------------------------------------------- |
| `NODE_ENV`              | Yes      | `development`           | `development` \| `test` \| `production`                       |
| `PORT`                  | No       | `3000`                  | HTTP listen port (Render injects `PORT` automatically)        |
| `MONGODB_URI`           | Yes      | —                       | MongoDB replica-set connection string (`?replicaSet=rs0`)     |
| `JWT_SECRET`            | Yes      | —                       | HS256 signing secret (at least 32 random bytes in production) |
| `JWT_EXPIRES_IN`        | No       | `1h`                    | JWT expiration duration                                       |
| `CORS_ORIGIN`           | Yes      | `http://localhost:5173` | Comma-separated allowed frontend origin(s)                    |
| `COOKIE_DOMAIN`         | No       | `""`                    | Optional domain for `HttpOnly` cookie mode                    |
| `LOG_LEVEL`             | No       | `debug`                 | `debug` \| `info` \| `warn` \| `error`                        |
| `CLOUDINARY_CLOUD_NAME` | No       | `""`                    | Cloudinary cloud name for event image uploads                 |
| `CLOUDINARY_API_KEY`    | No       | `""`                    | Cloudinary API key for signed uploads                         |
| `CLOUDINARY_API_SECRET` | No       | `""`                    | Cloudinary API secret for server-side upload signing          |

### Frontend (`frontend/.env`)

| Variable            | Required | Default                     | Description                           |
| ------------------- | -------- | --------------------------- | ------------------------------------- |
| `VITE_API_BASE_URL` | Yes      | `http://localhost:3000/api` | Backend API base URL ending in `/api` |

---

## Local Development

Install workspace dependencies from the repository root:

```bash
npm install
```

Start the backend and frontend dev servers in separate terminals:

```bash
npm run dev:backend
npm run dev:frontend
```

- Frontend runs at `http://localhost:5173`
- Backend API runs at `http://localhost:3000/api`

---

## Testing, Linting & Builds

Run checks across both `backend` and `frontend` workspaces from the repository root:

```bash
# Lint & Typecheck
npm run lint
npm run typecheck

# Unit & Integration Tests (Backend uses mongodb-memory-server replica set)
npm test

# Production Builds
npm run build

# Formatting Check
npm run format:check

# Grafana k6 Load Test (4 events, 1000 users, 1000 bookings)
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=YourAdminPassword123! npm run loadtest
```

See [loadtests/k6/README.md](./loadtests/k6/README.md) for Grafana Cloud / Prometheus remote-write streaming and configurable load parameters.

---

## API Documentation

See [docs/API.md](./docs/API.md) for full request/response contracts, cursor pagination details, idempotency behavior, and error codes.

---

## Deployment

### 1. Backend on Render (Web Service)

1. Create a new **Web Service** in Render connected to this repository (or use [render.yaml](./render.yaml)).
2. Configure the service settings:
   - **Root Directory:** _(leave blank / repo root so npm workspaces & `package-lock.json` resolve cleanly)_
   - **Runtime:** `Node`
   - **Build Command:** `npm ci && npm run build --workspace=backend`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health/ready`
3. Add environment variables in the Render dashboard:
   - `NODE_ENV=production`
   - `MONGODB_URI=<your-mongodb-atlas-srv-uri>`
   - `JWT_SECRET=<strong-32+-char-random-secret>`
   - `JWT_EXPIRES_IN=1h`
   - `CORS_ORIGIN=https://<your-vercel-app>.vercel.app`
   - `LOG_LEVEL=info`
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (optional, for event image uploads)

### 2. Frontend on Vercel

1. Import this repository into Vercel.
2. Configure the project settings:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add the environment variable in Vercel (optional — defaults to `https://event-ticket-assesment.onrender.com/api` in production builds):
   - `VITE_API_BASE_URL=https://event-ticket-assesment.onrender.com/api`
4. `frontend/vercel.json` automatically configures SPA rewrites (`/(.*) -> /index.html`) and security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`).

### 3. Production Scripts (`backend/scripts/`)

- **Sync MongoDB Indexes** (recommended before first production traffic since `autoIndex: false` when `NODE_ENV=production`):

  ```bash
  npm run sync-indexes --workspace=backend
  ```

- **Create or Promote Admin User:**

  ```bash
  ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=StrongPassword123! npm run create-admin --workspace=backend
  ```

### 4. Automated CI/CD (GitHub Actions)

`.github/workflows/ci.yml` runs formatting, lint, typecheck, tests, and builds on `dev`/`main`, and automatically triggers production deploys on `push` to `main` when the following repository secrets are configured:

- `RENDER_DEPLOY_HOOK_URL` (Render Web Service Deploy Hook)
- `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` (Vercel CLI production deploy)

---

## My AI Usage & Deliverables

- **Workflow:** Built incrementally across the 20 phases defined in [ARCHITECTURE.md](./ARCHITECTURE.md), following red/green verification, strict TypeScript, ESLint, and Prettier checks at every phase.
- **Prompt Logs:** Unedited session prompt history is saved in [prompts/antigravity-session-01.md](./prompts/antigravity-session-01.md).
- **AI Assistance:** Used Antigravity to scaffold modules, write Mongoose repository/transaction logic, build React + TanStack Query UI flows, author Vitest/Supertest/RTL test suites, and diagnose ESM/CJS Mongoose import and lint issues. All generated code was verified with automated tests and typechecks.

---

## Known Limitations

- **Dependency Advisories (`npm audit --omit=dev`):** Reports transitive/major-version advisories (`mongodb` via `mongoose@8.x`, `tar` via `bcrypt@5.x`, `zod@3.x`). Fixing these requires major breaking upgrades (`mongoose@9`, `bcrypt@6`, `zod@4`), which were intentionally deferred to avoid breaking changes.
- **In-Process LRU Cache:** Catalog read caching (`shared/cache.ts`) is per-instance; horizontal scaling across multiple backend instances would require replacing it with a shared cache such as Redis.
