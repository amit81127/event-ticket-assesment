# Event Ticket Booking System: Architecture

## 1. Overview

A high-throughput modular monolith: one Express + TypeScript API, one React + TypeScript SPA, and one MongoDB replica set. The API is stateless, optimized for low latency (minimal logical DB operations, lean projections, cursor pagination, HTTP `gzip` compression, and a short-TTL in-process catalog cache), and deployed cleanly to **Render** (backend) and **Vercel** (frontend) backed by **MongoDB Atlas**.

```mermaid
flowchart LR
    Browser[Browser] -->|HTTP/2 + CDN static files| SPA[React SPA<br/>Vercel / Vite build]
    Browser -->|HTTPS JSON + gzip<br/>Bearer JWT or HttpOnly Cookie| API[Express API<br/>Node.js on Render]
    API -->|Primary writes, auth & catalog| DBPrimary[(MongoDB Atlas Primary)]
    API -.->|Optional non-cached reads| DBSecondary[(MongoDB Atlas Replicas)]
```

Local development runs the Vite dev server, Node.js Express API, and a local MongoDB Community Server configured as a single-node replica set (`mongod --replSet rs0`)—or a dedicated MongoDB Atlas dev cluster—with no Docker required. MongoDB multi-document transactions require a replica set, so a standalone uninitialized `mongod` will not work.

## 2. Technology choices

| Layer           | Choice                                                                                                                       | Performance & Architectural Reason                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Frontend        | React, TypeScript, Vite, Tailwind CSS, TanStack Query                                                                        | Route-level code splitting, query caching, hover prefetching                                                                   |
| Backend         | Node.js 26 Active LTS (Node.js 24 Maintenance LTS fallback if a dependency lacks Node 26 compatibility), TypeScript, Express | Fast event-loop I/O, active security support, stateless modular API                                                            |
| Validation      | Zod                                                                                                                          | Compiled schemas shared across routes, env config, and services                                                                |
| Database        | MongoDB with Mongoose (`.lean()` + ESR indexes)                                                                              | Atomic transactions on writes; zero-hydration `.lean()` reads                                                                  |
| Auth            | JWT (`HS256` via `Authorization: Bearer` header or `HttpOnly` cookie + CSRF), native `bcrypt` (cost `10`)                    | Works seamlessly with REST clients, cross-origin Vercel previews, and same-site cookies; `bcrypt` runs in libuv worker threads |
| Testing         | Vitest + Supertest (backend), Vitest + React Testing Library (frontend), `mongodb-memory-server` (replica set)               | Fast parallel TDD loop with real transactions                                                                                  |
| Hosting & CI/CD | Vercel (SPA); Render Web Service (`backend/` via `render.yaml`); MongoDB Atlas; GitHub Actions CI + deploy hooks             | Managed TLS, automatic zero-downtime rolling deploys on Render, CDN edge SPA on Vercel, parallel cached CI                     |

## 3. Repository layout

```text
event-ticket-assesment/
├── backend/
│   ├── src/
│   │   ├── app.ts                  # Express app (no listen call; testable)
│   │   ├── server.ts               # Connects DB, starts HTTP server, handles SIGTERM/SIGINT
│   │   ├── config/                 # Env parsing and Zod validation
│   │   ├── shared/
│   │   │   ├── errors.ts           # AppError classes and error codes
│   │   │   ├── clock.ts            # Injectable clock (now())
│   │   │   ├── db.ts               # Mongo pool config + transaction retry helper
│   │   │   ├── cache.ts            # Bounded in-process LRU cache for catalog reads
│   │   │   └── middleware/         # auth, requireRole, csrf, validate, errorHandler, rateLimit
│   │   └── modules/
│   │       ├── auth/               # register, login, logout, me, JWT cookie issue/verify
│   │       ├── users/              # User model and repository
│   │       ├── events/             # routes, service, repository, model, schemas
│   │       └── bookings/           # routes, service, repository, model, schemas
│   ├── scripts/
│   │   ├── create-admin.ts         # One-time CLI to seed initial admin user
│   │   └── sync-indexes.ts         # Production index synchronization script
│   ├── tests/
│   │   ├── unit/                   # Pure business rules (fake repos + fake clock)
│   │   └── integration/            # HTTP & repo tests against in-memory replica set
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api/                    # Typed fetch client (credentials: 'include' + CSRF header)
│   │   ├── auth/                   # Auth context (hydrated via /auth/me), route guards
│   │   ├── components/             # EventCard, BookModal, SearchFilters, etc.
│   │   ├── pages/                  # Home, EventDetail, Login, Register, MyBookings, Admin (lazy-loaded)
│   │   └── main.tsx
│   ├── tests/
│   ├── vercel.json                 # SPA rewrites + security/CSP headers
│   └── package.json
├── deploy/
│   └── ec2/
│       ├── event-ticket-api@.service # systemd template unit (blue/green ports 3001/3002)
│       ├── nginx.conf                # HTTP/2, TLS 1.3, gzip, upstream keepalive
│       └── cloudwatch-agent.json     # Log & metric shipping config
├── prompts/                          # Raw, unedited AI chat session exports (mandatory)
├── .github/
│   └── workflows/
│       └── ci-cd.yml               # Parallel cached CI, S3 artifact upload, SSM blue/green EC2 deploy
├── ARCHITECTURE.md
└── README.md
```

## 4. Backend design

### 4.1 Layers inside each module

Each module follows `Route → Service → Repository → Model`. Routes parse/validate input with Zod and map results to HTTP status codes. Services hold business rules and depend on repository interfaces—never on Mongoose directly—so business rules are unit-testable without a database. Repositories are the only layer touching Mongoose models and always return plain objects via `.lean()` + explicit field projections for reads.

```mermaid
flowchart LR
    Route[Route<br/>validate + HTTP] --> Service[Service<br/>business rules]
    Service --> Repo[Repository<br/>interface + .lean reads]
    Repo --> Model[Mongoose model]
    Model --> DB[(MongoDB)]
```

### 4.2 Shared middleware & runtime performance

- **auth:** verifies the `HS256` JWT from `Authorization: Bearer <token>` (checked first) or the `HttpOnly` auth cookie, and attaches `req.user = { id, role }` (`role` is strictly `'user'` or `'admin'`). User ID and role always come from the verified token, never from the request body.
- **requireRole(...roles):** returns `403` when `req.user.role` is not permitted. Resource-level ownership checks (e.g., booking owner) are enforced strictly in the service layer against `req.user`.
- **csrf:** applied to state-changing routes (`POST`, `PUT`, `DELETE`) **only when authenticating via cookies** (skipped when `Authorization: Bearer <token>` is present, as Bearer headers are immune to CSRF). Verifies `Origin`/`Referer` matches `CORS_ORIGIN` and validates the double-submit `X-CSRF-Token` header against the CSRF cookie.
- **validate(schema):** parses `body`, `query`, and `params` with strict Zod schemas, stripping/rejecting unknown keys to block MongoDB operator injection (e.g., `$gt`).
- **errorHandler:** maps `AppError` subclasses to `{ error: { code, message } }`. Unknown errors return `500` with internal details logged server-side only.
- **rateLimit:** applied strictly to `/api/auth/*` and `/api/events/:id/book`, and more loosely to read routes. `app.set('trust proxy', 1)` reads the real client IP from Nginx's `X-Forwarded-For`. Flood protection also runs at the Nginx layer (`limit_req_zone`) before hitting Node.js.
- **Compression & payload parsing:** JSON response compression (gzip) is offloaded to **Nginx** so Node.js worker threads stay free for application logic; `express.json({ limit: '100kb' })` is skipped on `GET`/`DELETE` routes without bodies.
- **Graceful shutdown (`server.ts`):** on `SIGTERM`/`SIGINT`, sets `isShuttingDown = true` (immediately turning `/api/health/ready` to `503`), stops accepting new connections (`server.close()`), drains in-flight HTTP requests and active MongoDB transactions (up to 10s), and closes the DB pool cleanly—enabling zero-downtime blue/green swaps.

### 4.3 Status codes

| Situation                                                                                                                                          | Status |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Missing or invalid auth cookie/token                                                                                                               | 401    |
| Valid token, wrong role, CSRF failure, or not authorized for resource                                                                              | 403    |
| Validation failure, malformed `Idempotency-Key`, invalid cursor, bad ticket count                                                                  | 400    |
| Duplicate event code, sold out, not enough seats, idempotency key payload mismatch, stale `version` conflict, delete event with confirmed bookings | 409    |
| Event already started or archived                                                                                                                  | 422    |
| Resource not found                                                                                                                                 | 404    |

### 4.4 Auth & Authorization Model

- **Single consistent role & ownership model:** Users have one of two roles: `user` or `admin`. Role checks restrict admin endpoints (`requireRole('admin')`), while booking cancellation (`POST /api/bookings/:id/cancel`) strictly enforces owner-only access (`booking.userId === req.user.id`).
- **Endpoints:**
  - `POST /api/auth/register`: hashes passwords with native C++ **`bcrypt`** (cost `10`, executed asynchronously on the `libuv` threadpool), always assigns role `user`, returns `{ token, user }`, and sets optional auth + CSRF cookies.
  - `POST /api/auth/login`: verifies credentials via native `bcrypt`, returning `"Invalid email or password"` on mismatch to prevent account enumeration, returns `{ token, user }`, and sets optional auth + CSRF cookies.
  - `POST /api/auth/logout`: clears the auth and CSRF cookies (when cookie transport is used).
  - `GET /api/auth/me`: performs a projected `.lean()` lookup by `_id` returning `{ id, email, role }`.
- **Dual-compatible JWT transport:** `HS256` JWTs (carrying `sub` and `role`, `1h` expiry) work both via `Authorization: Bearer <token>` (compatible with standard REST clients, automated tests, and cross-origin `*.vercel.app` deployments without a custom domain) **and** via `HttpOnly; Secure; SameSite=Lax` cookies + `X-CSRF-Token` when SPA and API share a parent domain.
- **Initial admin:** seeded via `npm run create-admin` over SSM Session Manager, never via public registration.

## 5. Data model & database performance design

### 5.1 Connection pool & read/write routing

- **Warm connection pool:** `minPoolSize: 5`, `maxPoolSize: 30` per Node.js process, `serverSelectionTimeoutMS: 5000`, `socketTimeoutMS: 30000`. Keeping warm TLS sockets eliminates cold-connect spikes.
- **Read/write routing on Atlas replica set:**
  - All writes, transactions, auth lookups, `GET /bookings/me`, and `GET /events/:id` (live availability) use `readPreference: 'primary'` for strong read-your-own-writes consistency.
  - Cached public catalog browsing/search (`GET /events`, `GET /events/search`) uses `readPreference: 'primaryPreferred'` so post-mutation cache invalidation + immediate refetch never caches stale data from a lagging Secondary.
- **Zero-hydration reads:** Every query path uses `.lean()` and explicit `.select(...)` projections (excluding `__v`, `passwordHash`, and unused fields), cutting serialization overhead and V8 heap allocations.
- **Index lifecycle:** `autoIndex: false` when `NODE_ENV === 'production'`. Indexes are applied explicitly by `npm run sync-indexes` during deployment before traffic shifts.

### 5.2 User

| Field          | Notes                                    |
| -------------- | ---------------------------------------- |
| `_id`          | Mongo ObjectId, used as `sub` in the JWT |
| `email`        | Lowercased and trimmed; unique index     |
| `passwordHash` | bcrypt; `select: false`                  |
| `role`         | `user` or `admin`                        |
| `createdAt`    | UTC                                      |

### 5.3 Event

| Field                    | Notes                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `_id`                    | Unique ID                                                                             |
| `code`                   | Event code; unique index; uppercased on save                                          |
| `name`, `venue`          | Strings                                                                               |
| `category`               | Enum: `concert`, `conference`, `sports`, `theatre`                                    |
| `startsAt`               | UTC `Date`                                                                            |
| `price`                  | Ticket price in integer cents                                                         |
| `totalSeats`             | Capacity                                                                              |
| `availableSeats`         | Seats open for booking                                                                |
| `isArchived`             | Boolean (default `false`); archived events are hidden from public listings            |
| `version`                | Integer (starts at `1`), incremented on every admin update for optimistic concurrency |
| `createdAt`, `updatedAt` | UTC                                                                                   |

**ESR-ordered indexes (Equality → Sort → Range):**

- `{ code: 1 }` (`unique: true`) — O(1) duplicate code check.
- `{ isArchived: 1, startsAt: 1, _id: 1 }` — primary index for upcoming public events + tie-broken cursor pagination (`startsAt, _id`).
- `{ isArchived: 1, category: 1, startsAt: 1, _id: 1 }` — category filter + chronological cursor sort.
- `{ isArchived: 1, price: 1, startsAt: 1 }` — price-range filtering on active events.
- Keyword search (`q`) on `name` and `venue` uses an escaped case-insensitive `$regex` combined with the `{ isArchived: 1, startsAt: 1, _id: 1 }` index, supporting both partial/substring matching (e.g., `"rock"` matching `"Rockfest"`) and deterministic cursor pagination.

### 5.4 Booking (Denormalized Event Snapshot with Transactional Sync)

| Field                     | Notes                                                             |
| ------------------------- | ----------------------------------------------------------------- |
| `_id`                     | Unique ID                                                         |
| `userId`, `eventId`       | References to `User` and `Event`                                  |
| `eventSnapshot`           | Embedded `{ code, name, venue, startsAt }` copied at booking time |
| `tickets`                 | Integer ≥ 1                                                       |
| `unitPrice`               | Copied from `Event.price` at booking time (integer cents)         |
| `totalPrice`              | `unitPrice × tickets`                                             |
| `status`                  | `confirmed` or `cancelled`                                        |
| `idempotencyKey`          | Optional client-supplied UUID v4                                  |
| `bookedAt`, `cancelledAt` | UTC                                                               |

**Snapshot consistency:** Embedding `{ code, name, venue, startsAt }` on `Booking` turns `GET /api/bookings/me` into a **single index scan** with zero `$lookup` joins. When an admin modifies `code`, `name`, `venue`, or `startsAt` via `PUT /api/events/:id`, `Event.findOneAndUpdate` and `Booking.updateMany({ eventId }, { $set: { eventSnapshot: ... } })` execute **inside the same MongoDB transaction** (wrapped with `TransientTransactionError` retries), guaranteeing strict consistency with zero silent drift. _(Future scale note: if a single event accumulates tens of thousands of bookings, move snapshot propagation to a transactional outbox / async worker so admin updates remain bounded.)_

**Indexes:**

- `{ userId: 1, idempotencyKey: 1 }` (`unique: true`, `partialFilterExpression: { idempotencyKey: { $type: 'string' } }`) — single-index idempotency enforcement when `Idempotency-Key` is provided, without blocking bookings that omit the header.
- `{ userId: 1, bookedAt: -1, _id: -1 }` — fast cursor-paginated "My Bookings" scan.
- `{ eventId: 1, status: 1, bookedAt: -1, _id: -1 }` — fast admin per-event booking list, confirmed-booking check, and transactional snapshot updates.

## 6. Business rules and edge cases

Enforced in the service layer and covered by unit tests:

- **Event codes:** Normalized to uppercase; duplicates rejected with `409`.
- **Creating and updating events:** `startsAt` must be in the future against `clock.now()`. `PUT /events/:id` checks `version` atomically (`findOneAndUpdate` matching `{ _id, version }`, incrementing `version` by 1) and returns `409` on conflict. If `code`, `name`, `venue`, or `startsAt` changes, `Booking.updateMany` updates `eventSnapshot` within the same MongoDB transaction.
- **Changing seats:** Seats sold is `totalSeats - availableSeats`. Adding seats increments both `totalSeats` and `availableSeats`. Reducing `totalSeats` below sold seats fails with `409`. Both `PUT /events/:id` and `POST /events/:id/add-seats` invoke the exact same atomic conditional-update repository method so seat edits cannot race with concurrent bookings.
- **Changing price:** Affects future bookings only; existing bookings retain `unitPrice` and `totalPrice`.
- **Deleting / archiving events:**
  - Confirmed bookings exist (`exists({ eventId, status: 'confirmed' })` using `{ eventId: 1, status: 1 }` index) → `409`; an `admin` user must cancel them first via `POST /api/events/:id/cancel-bookings`.
  - Only cancelled bookings exist → soft-archive (`isArchived: true`), hiding from public lists while keeping `GET /api/bookings/me` history valid.
  - Zero bookings exist → hard delete.
- **Ticket count & timing:** Integer `[1, availableSeats]`. Booking an archived or started event returns `422`.
- **Cancellation:** Strictly owner-only (`booking.userId === req.user.id`), provided `status === 'confirmed'` and `startsAt > clock.now()`. Atomically sets `status: 'cancelled'`, `cancelledAt`, and increments `Event.availableSeats` by `tickets` inside one transaction. Duplicate cancel returns `409`.

## 7. Booking flow (Optimized Transactional Hot Path)

Booking is structured to minimize logical operations and lock contention inside a single MongoDB transaction—using **two logical data operations** (`Event.findOneAndUpdate` + `Booking.create`) on the happy path rather than a separate pre-read. _(Note: actual wire exchanges also include transaction protocol operations such as `startTransaction` and `commitTransaction`, so end-to-end latency should be measured via benchmarks rather than assuming two total network round-trips.)_

```mermaid
sequenceDiagram
    actor User
    participant UI as React SPA
    participant API as Express API
    participant DB as MongoDB Primary
    User->>UI: Choose tickets and click Book
    UI->>API: POST /api/events/:id/book<br/>Bearer JWT (or Cookie + CSRF) + optional Idempotency-Key
    API->>API: Verify auth, CSRF (if cookie), body & optional UUID header
    loop Retry on TransientTransactionError / WriteConflict (max 5, jittered backoff)
        API->>DB: Start transaction
        API->>DB: 1. Event.findOneAndUpdate<br/>WHERE _id=id AND isArchived=false AND availableSeats >= tickets AND startsAt > now<br/>$inc { availableSeats: -tickets }, projection { price, code, name, venue, startsAt }
        alt Event update returned null
            API->>DB: Abort & lightweight projected read (_id, isArchived, startsAt, availableSeats)
            API-->>UI: 404 not found / 422 started or archived / 409 sold out
        else Event decremented & snapshot returned
            API->>DB: 2. Booking.create (userId, idempotencyKey, unitPrice, totalPrice, eventSnapshot)
            alt Duplicate key error (11000 on userId + idempotencyKey)
                API->>DB: Abort transaction (auto-rolls back seat decrement!)
                API->>DB: Read existing Booking by { userId, idempotencyKey }
                alt Same eventId and tickets
                    API-->>UI: 200 existing booking
                else Different eventId or tickets
                    API-->>UI: 409 idempotency key mismatch
                end
            else Insert succeeded
                API->>DB: Commit transaction
                API->>API: Invalidate catalog cache
                API-->>UI: 201 booking
            end
        end
    end
    UI-->>User: Show confirmation or error
```

Why this design is fast and safe:

1. **No redundant pre-read:** `Event.findOneAndUpdate` validates constraints, decrements seats, and projects `{ price, code, name, venue, startsAt }` in one logical write operation.
2. **Immediate write lock:** Updating `Event` first avoids snapshot read-then-upgrade `WriteConflict` aborts.
3. **Automatic rollback on duplicate retry:** If `Booking.create` hits `11000`, aborting the transaction reverts the `availableSeats` decrement atomically.
4. **Error-path-only diagnostic read:** The extra `Event` read to distinguish `404` vs `422` vs `409` only executes when the conditional update fails.
5. **Bounded retry loop:** `shared/db.ts` retries `TransientTransactionError` / `WriteConflict` up to 5 times with brief jittered backoff so concurrent buyers for remaining seats succeed without `500` errors.

## 8. Caching

In v1, a bounded **in-process LRU cache** (`shared/cache.ts`, `500` entries, `10s` TTL) sits in front of `GET /api/events` and `GET /api/events/search` (public list/search queries):

- **Hit latency:** `<1 ms` in memory instead of an Atlas network round-trip.
- **Invalidation on all seat & event mutations:** Because **booking** and **cancellation** change `availableSeats` just like admin seat edits, the cache is invalidated immediately after:
  - Admin event mutations (`create`, `update`, `archive/delete`, `add-seats`), **and**
  - Successful `POST /api/events/:id/book` and `POST /api/bookings/:id/cancel` commits.
  - The `10s` TTL remains as a safety bound.
- **Authoritative availability:** `GET /api/events/:id` and all booking/cancellation transactions bypass the catalog cache and read/write directly against **MongoDB Primary** so seat availability decisions never use stale cached data.
- **Multi-instance scaling note:** Once scaled to multiple EC2 instances (Section 13), replace the in-process LRU and rate-limit store with shared Amazon ElastiCache (Redis) (or explicitly accept the `10s` stale catalog window on list cards while keeping `GET /events/:id` and bookings live on Primary).

## 9. API surface & cursor pagination

All routes are under `/api`. Protected routes authenticate via `Authorization: Bearer <token>` or the `HttpOnly` JWT cookie (plus `X-CSRF-Token` on cookie-authenticated mutations).

| Method and path                    | Access                                   | Purpose                                                                                                                                |
| ---------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`              | Public                                   | Register a `user`, return `{ token, user }`, and set optional auth/CSRF cookies                                                        |
| `POST /auth/login`                 | Public                                   | Authenticate, return `{ token, user }`, and set optional auth/CSRF cookies                                                             |
| `POST /auth/logout`                | Authenticated (`user` \| `admin`)        | Clear auth and CSRF cookies                                                                                                            |
| `GET /auth/me`                     | Authenticated (`user` \| `admin`)        | Return current user (`id`, `email`, `role`)                                                                                            |
| `GET /events`                      | Public                                   | List upcoming active events (`cursor`, `limit`, plus optional filters)                                                                 |
| `GET /events/search`               | Public                                   | Search upcoming active events (`q`, `category`, `from`, `to`, `minPrice`, `maxPrice`, `cursor`, `limit`; mounted before `/events/:id`) |
| `GET /events/:id`                  | Public                                   | Single event details with live `availableSeats` and `version` (Primary read, uncached)                                                 |
| `POST /events`                     | Admin (`role: admin`)                    | Create event                                                                                                                           |
| `PUT /events/:id`                  | Admin (`role: admin`)                    | Update event (requires `version`; transactionally syncs `Booking.eventSnapshot` if display fields change)                              |
| `DELETE /events/:id`               | Admin (`role: admin`)                    | Hard-delete if 0 bookings; soft-archive if only cancelled bookings; `409` if confirmed bookings exist                                  |
| `POST /events/:id/add-seats`       | Admin (`role: admin`)                    | Atomically add seats `{ "seats": n }`                                                                                                  |
| `GET /events/:id/bookings`         | Admin (`role: admin`)                    | Cursor-paginated bookings for an event (optional `status` filter)                                                                      |
| `POST /events/:id/cancel-bookings` | Admin (`role: admin`)                    | Atomically cancel all confirmed bookings for an event before deletion                                                                  |
| `POST /events/:id/book`            | Authenticated (`user` \| `admin`)        | Book tickets `{ "tickets": n }`, optional `Idempotency-Key` UUID header                                                                |
| `GET /bookings/me`                 | Authenticated (`user` \| `admin`)        | Cursor-paginated user bookings (single-collection scan via `eventSnapshot`)                                                            |
| `POST /bookings/:id/cancel`        | Owner (`booking.userId === req.user.id`) | Cancel own confirmed booking before `startsAt` (`403` for any other user, including admins)                                            |
| `GET /health/live`                 | Public                                   | Liveness probe: returns `200` if the Node.js process/event loop is alive (no DB dependency)                                            |
| `GET /health/ready`                | Public                                   | Readiness probe: returns `200` if not shutting down and MongoDB Primary responds to ping, else `503`                                   |

**Keyset / Cursor Pagination Contract (`O(1)` Index Seek):**

- List endpoints accept `cursor` (opaque base64url-encoded `(sortKey, _id)`) and `limit` (default `20`, max `50`).
- Queries fetch **`limit + 1` documents** via `.lean()`. If `limit + 1` rows return, `hasMore: true` and `nextCursor` encodes the `limit`-th item; the extra row is sliced off. This eliminates `skip()` degradation at depth and avoids `countDocuments()` overhead on every page.

## 10. Frontend design

- **Code splitting & fast initial load:** `Home` loads immediately; `/events/:id`, `/bookings`, `/admin`, `/login`, and `/register` are lazy-loaded via `React.lazy` + `Suspense`. `index.html` includes `<link rel="preconnect" href="https://api.example.com">` to warm the TLS connection early.
- **Auth & API client:** Typed `fetch` wrapper attaches `Authorization: Bearer <token>` (or uses `credentials: 'include'` + `X-CSRF-Token` on same-parent-domain deployments), sends `Idempotency-Key` on booking calls, and hydrates auth state via `GET /api/auth/me`.
- **TanStack Query performance:**
  - `staleTime: 15_000` on catalog queries and `placeholderData: keepPreviousData` for instant filter/page transitions.
  - Hover/focus **prefetching** on `EventCard` triggers `GET /api/events/:id` before click.
  - Successful booking/cancel mutations update local query caches immediately and invalidate affected keys.
- **Booking & Admin UX:** Book button disabled when `availableSeats === 0`, `isArchived === true`, `startsAt <= now`, or in flight; reuses the attempt's `Idempotency-Key` UUID on retry. Admin `PUT /events/:id` sends `version` and handles `409` stale conflicts.
- **Security:** `vercel.json` enforces SPA rewrites and strict CSP (`script-src 'self'`).

## 11. Testing strategy (TDD) & Assessment Process

Red → green → refactor in discrete commits (with `Co-authored-by:` trailers on AI-assisted commits, two blank lines before the trailer, and raw unedited AI chat exports saved in `prompts/`):

1. **Unit tests (services):** Seat math, `version` conflict checks, ticket validation, past/archived rejection, strict owner-only cancellation rules, duplicate codes, and optional idempotency mismatch checks with fake repos and fake `clock.now()`.
2. **Repository & concurrency tests:** Real transactions against `mongodb-memory-server` (replica set), verifying conditional seat updates, booking rollback on duplicate key, `WriteConflict` retry recovery under parallel booking bursts, partial unique `idempotencyKey` index, and transactional `eventSnapshot` sync on event updates.
3. **HTTP integration tests (Supertest):** Bearer JWT + optional cookie/CSRF auth, role guards, Zod injection rejection, `GET /events` & `GET /events/search`, cursor pagination, CORS headers (`Authorization`, `Idempotency-Key`, `X-CSRF-Token`, `credentials`), `/health/live` & `/health/ready`, and full booking/cancel flows.
4. **Frontend tests (Vitest + React Testing Library):** Forms, disabled states, idempotency retry reuse, and booking-list cancel actions.

## 12. Deployment and production (Render Backend + Vercel Frontend + MongoDB Atlas)

### 12.1 Environments

| Environment | Purpose                         | Database                                          | Hosting                                                           |
| ----------- | ------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------- |
| Local       | Development and tests           | Local `mongod --replSet rs0` or Atlas dev cluster | `localhost` (Vite + Node)                                         |
| Staging     | Pre-release checks, smoke tests | Separate Atlas cluster, seeded test data          | Vercel preview + Render staging Web Service                       |
| Production  | Live users                      | MongoDB Atlas replica set                         | Vercel production (`frontend/`) + Render Web Service (`backend/`) |

### 12.2 Hosting architecture (Render + Vercel, No Docker)

- **Frontend (Vercel):** Static Vite build (`frontend/`, output `dist/`, `VITE_API_BASE_URL=https://<service>.onrender.com/api`). `frontend/vercel.json` enforces SPA rewrites and strict CSP headers.
- **Backend (Render Web Service):** Runs compiled `dist/server.js` via `npm ci && npm run build` and `npm run start` (`render.yaml`), with `compression()` enabled for gzip JSON responses, `trust proxy: 1` for Render's proxy, and `/api/health/ready` for zero-downtime rolling health checks.
- **Database (MongoDB Atlas):** Replica set required for ACID booking, cancellation, and snapshot-sync transactions. Run `npm run sync-indexes --workspace=backend` after schema updates when `autoIndex: false` in production.

```mermaid
flowchart LR
    User[Users] -->|HTTP/2 + TLS| CDN[Vercel<br/>React SPA]
    User -->|HTTPS + gzip| Render[Render Web Service<br/>Node.js Express API]
    Render -->|Primary writes & reads| Atlas[(MongoDB Atlas<br/>replica set)]
    Render -->|Signed image uploads| Cloudinary[Cloudinary CDN]
```

### 12.3 Configuration and secrets

Validated at startup with Zod; invalid/missing variables abort startup immediately.

| Variable         | Purpose                                                                            |
| ---------------- | ---------------------------------------------------------------------------------- |
| `NODE_ENV`       | `production` on staging/production EC2                                             |
| `PORT`           | Injected per `systemd` slot (`3001` or `3002`), bound to `127.0.0.1`               |
| `MONGODB_URI`    | Atlas SRV connection string with TLS and least-privilege DB user                   |
| `JWT_SECRET`     | ≥ 32 random bytes                                                                  |
| `JWT_EXPIRES_IN` | Token lifetime (e.g., `1h`)                                                        |
| `CORS_ORIGIN`    | Exact frontend origin (`https://app.example.com`)                                  |
| `COOKIE_DOMAIN`  | Parent cookie domain (e.g., `.example.com`) when API/SPA are on sibling subdomains |
| `LOG_LEVEL`      | `info` in production                                                               |

Secrets live in **AWS SSM Parameter Store** (`SecureString`), pulled via the EC2 IAM instance profile into `/etc/event-ticket-api/env` (`chmod 600`) at deploy time.

### 12.4 Hardening

- **HTTP, Cookies & CORS:** Helmet headers, `express.json({ limit: '100kb' })`, `app.set('trust proxy', 1)`, `CORS_ORIGIN` restricted to `https://app.example.com` with `credentials: true` and `allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key']`.
- **EC2 Network & OS Isolation:** Only ports `80` and `443` open; **SSH port `22` closed** (admin via AWS SSM Session Manager). Node.js runs as unprivileged `appuser` (`NoNewPrivileges=true`, `PrivateTmp=true`).
- **Database User:** Least-privilege `readWrite` on the single application DB; Atlas network restricted to EC2 Elastic IPs (or VPC Peering/PrivateLink).

### 12.5 Logging, monitoring, and health

- Structured JSON logs on `stdout` (`requestId`, `method`, `route`, `status`, `durationMs`; zero secrets/cookies/PII), streamed via `journald` and the AWS CloudWatch Agent to CloudWatch Logs.
- **Separated Liveness & Readiness checks:**
  - `GET /api/health/live`: checks only that the Node.js process and event loop are responsive (`200`). Never queries MongoDB, avoiding crash-loops during transient DB blips.
  - `GET /api/health/ready`: verifies `!isShuttingDown` and pings MongoDB Primary (`200` when ready, `503` while draining or if Primary is unreachable). Nginx/ALB and blue/green deploy scripts gate traffic on `/api/health/ready`.
- **Alerting boundaries:**
  - **CloudWatch Alarms** cover EC2 host metrics (CPU, memory, disk via CloudWatch Agent) and API logs/metrics (5xx spikes, elevated 409/422 booking rates, p95 latency, readiness failures).
  - **MongoDB Atlas metrics** (Atlas CPU, connections, replication lag) are **not native EC2 CloudWatch metrics**; configure those alerts either directly in **MongoDB Atlas Alerts** or export them into CloudWatch using the **MongoDB Atlas–AWS CloudWatch integration** (or a custom metric pipeline).

### 12.6 Fast CI/CD Pipeline (GitHub Actions → S3 → AWS SSM → Blue/Green EC2)

- **Parallel & cached CI:** Backend and frontend test/lint/build jobs run **in parallel** with `actions/cache` for npm stores and TypeScript incremental `tsbuildinfo`, plus path filtering so backend-only or frontend-only PRs skip unaffected builds.
- **OIDC auth:** Zero static AWS credentials in GitHub; short-lived IAM role scoped to S3 + SSM `send-command`.

```mermaid
flowchart LR
    PR[PR / Push to main] --> ParCI{Parallel Cached CI}
    ParCI --> BE[Backend: lint, tsc, unit +<br/>replica-set integration tests, build]
    ParCI --> FE[Frontend: lint, tsc, RTL tests, build]
    BE & FE -->|Merge to main| S3[Upload release tarball<br/>to S3 releases/sha.tar.gz]
    S3 --> Stage[SSM: Blue/Green deploy<br/>to Staging EC2]
    Stage --> Smoke[Readiness check + E2E smoke test]
    Smoke --> Approve{Manual Prod<br/>Approval}
    Approve -->|Approved| Prod[SSM: Blue/Green deploy<br/>same tarball to Prod EC2]
    Prod --> Verify[Verify /api/health/ready == 200]
```

**Zero-downtime deploy steps on EC2 (via SSM `send-command`):**

1. Download `s3://<deploy-bucket>/releases/<git-sha>.tar.gz` into `/opt/event-ticket-api/releases/<git-sha>`.
2. Run `npm ci --omit=dev` (using local npm cache on EC2 for fast installs).
3. Refresh `/etc/event-ticket-api/env` (`chmod 600`) from SSM Parameter Store.
4. Run `node dist/scripts/sync-indexes.js`.
5. Update `/opt/event-ticket-api/current` symlink, detect active slot (`3001` vs `3002`), start the **idle** slot (`systemctl start event-ticket-api@<idle_port>`), and poll `http://127.0.0.1:<idle_port>/api/health/ready` until `200`.
6. Update Nginx upstream include to `<idle_port>` and run `sudo systemctl reload nginx` (zero dropped requests).
7. Gracefully stop the old slot (`systemctl stop event-ticket-api@<old_port>`) and keep the last 5 releases on disk for instant rollback.

### 12.7 EC2 server & process configuration

| Component           | Configuration                                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| EC2 Instance        | Amazon Linux 2023 (or Ubuntu 24.04 LTS), Graviton ARM64 (`t4g.small` / `t4g.medium`), Elastic IP attached                                      |
| Runtime             | **Node.js 26 Active LTS** (or Node.js 24 Maintenance LTS fallback) installed directly on host                                                  |
| Process supervisor  | `systemd` template `/etc/systemd/system/event-ticket-api@.service` (blue/green ports `3001`/`3002`, `Restart=on-failure`, `TimeoutStopSec=15`) |
| Reverse proxy & TLS | Nginx (`http2`, TLS 1.3, `gzip on`, `upstream` `keepalive 32`, `limit_req_zone`)                                                               |
| Release layout      | `/opt/event-ticket-api/releases/<sha>` + `/opt/event-ticket-api/current` symlink                                                               |

**Rollback:** Flip `/opt/event-ticket-api/current` to the previous `<git-sha>` release, start the idle slot, verify `/api/health/ready`, reload Nginx, and stop the faulty slot—completing in seconds with zero downtime.

### 12.8 Backups and recovery

MongoDB Atlas automated snapshots and point-in-time recovery cover the database, verified with monthly scratch-cluster restore drills. All EC2 configs (`deploy/ec2/`) and workflows live in Git for repeatable host provisioning.

### 12.9 Release checklist

- Confirm `JWT_SECRET` (≥ 32 bytes) and `MONGODB_URI` exist in SSM Parameter Store `/event-ticket/prod/*`.
- Confirm EC2 Elastic IP is allowlisted in Atlas and port `22` is closed.
- Run `npm run create-admin` once via SSM Session Manager.
- Verify `CORS_ORIGIN`, `COOKIE_DOMAIN`, CSRF protection, `Idempotency-Key` header allowance, Let's Encrypt auto-renewal, CloudWatch + Atlas alerts, `/api/health/live` & `/api/health/ready`, Atlas backups, and staging smoke tests pass.

## 13. Scaling path

1. **First release:** Single Graviton EC2 (Nginx + blue/green `systemd` Node slots + in-process LRU cache) + MongoDB Atlas replica set (`primary` writes, `primaryPreferred` cached catalog reads).
2. **Multi-AZ High Availability:** Deploy 2+ stateless EC2 instances across at least two Availability Zones behind an AWS Application Load Balancer (moving TLS termination to ACM on the ALB and gating ALB target health on `/api/health/ready`) to eliminate the single-EC2 / single-AZ failure domain.
3. **Distributed cache & rate limiting:** Add Amazon ElastiCache (Redis) for shared rate-limit counters and `GET /events` cache across instances.
4. **Async side effects:** Offload confirmation emails/webhooks (and high-volume `eventSnapshot` fan-out via transactional outbox) to AWS SQS + worker while keeping booking transactions synchronous in MongoDB.
5. **Service extraction (only if needed):** Split `bookings` or `events` along module boundaries defined in Section 3.

## 14. Summary of decisions

The architecture balances speed, correctness, and operational simplicity: **Node.js 26 Active LTS**, a booking transaction with **two logical data operations** (`Event.findOneAndUpdate` + `Booking.create`) and `WriteConflict` retries, **transactionally synchronized `eventSnapshot`s** on bookings, **strict owner-only booking cancellation (`user` vs `admin` RBAC)**, **dual-compatible `Authorization: Bearer` + `HttpOnly` cookie JWT auth**, **ESR-ordered indexes + `.lean()` + cursor pagination**, **cache invalidation across both admin and booking/cancel mutations**, **separated liveness/readiness probes**, and **zero-downtime blue/green EC2 deploys** via GitHub Actions, S3, and AWS SSM without Docker.

## 15. 20-Phase Development Plan (Small-Module, Development & Testing Only)

To keep implementation deterministic and TDD-verified, build the application codebase in 20 small, single-module development phases (covering backend, database, frontend, and automated tests—excluding cloud deployment and ops). Each phase has a bounded scope and an explicit test gate before moving to the next phase.

| Phase  | Module / Area                                     | Scope & Deliverables                                                                                                                                                                                                                                                                                                                                                                                                        | Verification / Exit Gate                                                                                                                                                                                              |
| ------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1**  | Workspace & Tooling Skeleton                      | Update `.gitignore` for Node/TypeScript/Vite; initialize `backend/` and `frontend/` (`package.json`, strict `tsconfig.json`, ESLint, Prettier, Vitest configs, `.env.example`).                                                                                                                                                                                                                                             | `npm run lint` and `tsc --noEmit` pass on both workspaces.                                                                                                                                                            |
| **2**  | Config, Clock & Structured Logger                 | `backend/src/config/` (Zod env schema), `shared/clock.ts` (`now()`), `shared/logger.ts` (structured JSON with `requestId` + secret/cookie redaction).                                                                                                                                                                                                                                                                       | Unit tests pass for Zod env failures, injectable clock, and log redaction.                                                                                                                                            |
| **3**  | Error Taxonomy & Express App Shell                | `shared/errors.ts` (`AppError` subclasses for `400/401/403/404/409/422`), `shared/middleware/errorHandler.ts`, `app.ts` (`Helmet`, strict `CORS` with `credentials: true`, `trust proxy`, `express.json({ limit: '100kb' })`).                                                                                                                                                                                              | Unit + Supertest tests verify `AppError` JSON mapping, hidden stack traces, and CORS headers.                                                                                                                         |
| **4**  | DB Pool, Retry Helper & Health Probes             | `shared/db.ts` (`minPoolSize: 5`, `maxPoolSize: 30`, `autoIndex: false` in prod, `withTransactionRetry` up to 5 jittered retries on `TransientTransactionError`/`WriteConflict`), `server.ts` (`SIGTERM`/`SIGINT` drain), `GET /api/health/live` & `GET /api/health/ready`, local `mongod --replSet rs0` setup.                                                                                                             | Unit tests verify retry backoff on `WriteConflict`; Supertest verifies `/health/live` (`200`) and `/health/ready` (`200` up / `503` draining or DB down).                                                             |
| **5**  | Security & Validation Middleware                  | `validate(schema)` (strips/rejects unknown keys blocking `$gt` operator injection), `auth` (`Authorization: Bearer` + `HttpOnly` `HS256` JWT cookie verification), `requireRole(...roles)`, `csrf` (cookie-mode `Origin` + `X-CSRF-Token`, bypassed for Bearer), `rateLimit`.                                                                                                                                               | Middleware tests confirm `400` on operator injection, `401` on invalid/missing token, `403` on wrong role or cookie CSRF mismatch.                                                                                    |
| **6**  | Users Module (Model & Repository)                 | `modules/users/user.model.ts` (unique lowercase `email`, `passwordHash` `select: false`, `role: 'user' \| 'admin'`), `user.repository.ts` (interface + `.lean()` Mongoose implementation with explicit projections).                                                                                                                                                                                                        | Replica-set repo tests verify unique email index (`11000`) and `passwordHash` exclusion on reads.                                                                                                                     |
| **7**  | Auth Module (`register`, `login`, `logout`, `me`) | `modules/auth/` service, Zod schemas & routes (`register`, `login` with native `bcrypt` cost `10` returning `{ token, user }` + optional cookies, `logout`, `me`), `scripts/create-admin.ts`.                                                                                                                                                                                                                               | Unit tests (generic login error, default `user` role) + Supertest tests (Bearer JWT + cookies, CSRF flow, `409` duplicate email).                                                                                     |
| **8**  | Events Schema & ESR Indexes                       | `modules/events/event.model.ts` (`code` uppercased unique, `price` integer cents, `totalSeats`, `availableSeats`, `isArchived`, `version`), ESR compound indexes (`{ isArchived, startsAt, _id }`, category, price), `scripts/sync-indexes.ts`.                                                                                                                                                                             | Replica-set tests + `explain()` assertions verify ESR index plans and unique uppercase `code` enforcement.                                                                                                            |
| **9**  | In-Process LRU Cache & Public Event Reads         | `shared/cache.ts` (500-entry / `10s` LRU), cursor pagination helper (`limit + 1` → `{ items, nextCursor, hasMore }`), `modules/events/` read service & routes: `GET /api/events` & `GET /api/events/search` (`primaryPreferred` + cached, mounted before `:id`) + `GET /api/events/:id` (Primary, uncached).                                                                                                                | Integration tests pass for filters, partial `$regex` search on `/events/search`, cursor pagination, cache hit/TTL expiry, and live Primary `GET /events/:id`.                                                         |
| **10** | Admin Event Create, Update & Seat Math            | `POST /api/events`, `PUT /api/events/:id` (atomic `version` optimistic concurrency returning `409`, future `startsAt`), `POST /api/events/:id/add-seats`, unified conditional seat-update repo method (`totalSeats >= soldSeats`), catalog cache invalidation.                                                                                                                                                              | Unit tests (seat math, stale `version`, past dates) + replica-set integration tests (concurrent admin updates returning `409`).                                                                                       |
| **11** | Bookings Schema & 2-Op Booking Transaction        | `modules/bookings/` schema (`eventSnapshot`, `unitPrice`, `totalPrice`, partial unique `{ userId, idempotencyKey }`, ESR indexes) & repo; `POST /api/events/:id/book` (optional UUID `Idempotency-Key`, `Event.findOneAndUpdate` first → `Booking.create`, `11000` abort + `200`/`409` resolution, `WriteConflict` retries, diagnostic error-path read, cache invalidation).                                                | Unit + replica-set parallel burst tests confirm zero oversell, `WriteConflict` recovery, non-keyed bookings, and `200`/`409` idempotency handling.                                                                    |
| **12** | Booking Reads, Cancel & Snapshot/Delete Sync      | `GET /api/bookings/me` (single-collection cursor scan via `eventSnapshot`), `GET /api/events/:id/bookings` & `POST /api/events/:id/cancel-bookings` (admin), `POST /api/bookings/:id/cancel` (strictly `booking.userId === req.user.id`, `403` otherwise, atomic seat restore + `409` double-cancel + cache invalidation), transactional `Booking.updateMany` snapshot sync in `PUT /events/:id`, and `DELETE /events/:id`. | Unit + integration tests verify strict owner-only `/bookings/:id/cancel` (`403` for non-owners/admins), `422` past-event rejection, `409` double-cancel, atomic `eventSnapshot` sync, and delete/archive transitions. |
| **13** | Frontend Shell & Typed API Client                 | React + Vite + Tailwind + Router + TanStack Query setup; typed `fetch` client (`Authorization: Bearer` / optional `credentials: 'include'`, `Idempotency-Key`, `{ error: { code, message } }` parsing); `React.lazy` splitting; `index.html` `preconnect`; `vercel.json` CSP & SPA rules.                                                                                                                                   | RTL/unit tests pass for API client error parsing, Bearer/CSRF header injection, and `Idempotency-Key` attachment.                                                                                                     |
| **14** | Frontend Auth Context, Guards & Auth Pages        | `frontend/src/auth/` context hydrated via `GET /api/auth/me`, protected/admin route guards, `/login` and `/register` pages with client validation and error feedback.                                                                                                                                                                                                                                                       | RTL tests pass for auth bootstrap, route redirects, login, register, and logout flows.                                                                                                                                |
| **15** | Frontend Public Catalog (`Home`)                  | `Home` page with `SearchFilters` (`q`, `category`, date range, price range), `EventCard` (local timezone display, hover/focus `GET /api/events/:id` prefetching), and cursor "Load More" (`staleTime: 15_000`, `placeholderData: keepPreviousData`).                                                                                                                                                                        | RTL tests verify filter query updates, cursor pagination, local timezone formatting, and empty/error states.                                                                                                          |
| **16** | Frontend Event Detail & `BookModal`               | `EventDetail` (`/events/:id`) and `BookModal`: disabled states (`availableSeats === 0`, `isArchived`, `startsAt <= now`, in-flight), quantity capped `[1, availableSeats]`, persistent per-attempt UUID `Idempotency-Key` reused on retry, immediate TanStack Query cache invalidation/update on commit.                                                                                                                    | RTL tests verify disabled Book states, quantity bounds, retry `Idempotency-Key` reuse, and confirmation/error UI.                                                                                                     |
| **17** | Frontend "My Bookings" & Cancel UX                | `MyBookings` (`/bookings`) displaying cursor-paginated bookings from `eventSnapshot`, `confirmed`/`cancelled` badges, and cancel button (disabled if cancelled or `startsAt <= now`) with confirmation feedback and cache invalidation.                                                                                                                                                                                     | RTL tests verify empty/populated lists, disabled cancel conditions, cancel mutation updates, and error banners.                                                                                                       |
| **18** | Frontend Admin Event CRUD & Seats                 | `Admin` (`/admin`) create/edit event modal (local-to-UTC ISO conversion, `409` `version` conflict handling) and `add-seats` control with cache invalidation.                                                                                                                                                                                                                                                                | RTL tests cover event creation/editing validation, UTC conversion, seat addition, and `409` `version` conflict prompts.                                                                                               |
| **19** | Frontend Admin Bookings & Delete/Archive          | Per-event booking list drawer (`GET /api/events/:id/bookings`), admin bulk cancel action (`POST /api/events/:id/cancel-bookings`), and event delete/archive workflow (`409` guidance prompting admin to cancel confirmed bookings first).                                                                                                                                                                                   | RTL tests verify admin booking list filtering, admin bulk cancellation, `409` delete guard guidance, and soft-archive UI feedback.                                                                                    |
| **20** | Full-Stack Verification, Docs & AI Deliverables   | Run full backend unit + replica-set integration suite and frontend RTL suite (`vitest --coverage`), execute local E2E flow & concurrency burst checks, verify `tsc --noEmit`, ESLint, `npm audit`, clean `dist/` builds, and finalize `README.md` (setup, screenshots, test report, _"My AI Usage"_) + raw `prompts/` exports.                                                                                              | All backend/frontend tests pass with coverage report; zero TypeScript, lint, or `npm audit` errors; clean local `dist/` builds; all kata deliverables complete.                                                       |
