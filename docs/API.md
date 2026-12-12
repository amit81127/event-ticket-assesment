# Event Ticket Booking System — API Documentation

Base URL: `<BACKEND_URL>/api` (for local development: `http://localhost:3000/api`).

## Authentication & Security

- **Bearer Token (default for cross-origin SPA):** Pass `Authorization: Bearer <jwt>` on protected endpoints.
- **HttpOnly Cookie Mode (optional same-parent-domain):** `POST /auth/login` and `POST /auth/register` also set `HttpOnly` JWT and CSRF cookies when configured. Cookie-authenticated state-changing requests (`POST`, `PUT`, `DELETE`) require matching `Origin` and `X-CSRF-Token` headers.
- **Idempotency:** `POST /events/:id/book` accepts an optional `Idempotency-Key` UUID header to prevent duplicate bookings on network retries.
- **Response Format:**
  - Success responses return JSON payloads directly.
  - Errors return a consistent envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error description",
    "details": {}
  }
}
```

## Cursor Pagination Contract

List endpoints (`GET /events`, `GET /events/search`, `GET /bookings/me`, `GET /events/:id/bookings`) use `O(1)` keyset cursor pagination:

- Query params: `cursor` (opaque base64url string from previous `nextCursor`), `limit` (default `20`, max `50`).
- Response shape:

```json
{
  "items": [],
  "nextCursor": "eyJ...",
  "hasMore": true
}
```

---

## Health Probes

### `GET /api/health/live`

- **Access:** Public
- **Purpose:** Liveness probe (no database dependency).
- **Response (`200`):** `{ "status": "ok" }`

### `GET /api/health/ready`

- **Access:** Public
- **Purpose:** Readiness probe (verifies process is not draining and MongoDB Primary responds to ping).
- **Responses:** `200` `{ "status": "ready" }` or `503` `{ "status": "not_ready" }`

---

## Auth (`/api/auth`)

### `POST /api/auth/register`

- **Access:** Public
- **Body:** `{ "email": "user@example.com", "password": "Password123!" }`
- **Response (`201`):** `{ "token": "<jwt>", "user": { "id": "...", "email": "...", "role": "user" } }`
- **Errors:** `400` validation error, `409` email already registered.

### `POST /api/auth/login`

- **Access:** Public
- **Body:** `{ "email": "user@example.com", "password": "Password123!" }`
- **Response (`200`):** `{ "token": "<jwt>", "user": { "id": "...", "email": "...", "role": "user" | "admin" } }`
- **Errors:** `400` validation error, `401` invalid credentials.

### `POST /api/auth/logout`

- **Access:** Authenticated (`user` | `admin`)
- **Response (`200`):** Clears auth/CSRF cookies and returns `{ "success": true }`.

### `GET /api/auth/me`

- **Access:** Authenticated (`user` | `admin`)
- **Response (`200`):** `{ "id": "...", "email": "...", "role": "user" | "admin" }`

---

## Events (`/api/events`)

### `GET /api/events`

- **Access:** Public (in-process 10s LRU cached)
- **Query Params:** `cursor`, `limit`, `category` (`concert` | `conference` | `sports` | `theatre`), `from` (ISO date), `to` (ISO date), `minPrice` (cents), `maxPrice` (cents), `sort` (`startsAt` | `price_asc` | `price_desc`).
- **Response (`200`):** `{ "items": [PublicEvent], "nextCursor": string | null, "hasMore": boolean }`

### `GET /api/events/search`

- **Access:** Public (in-process 10s LRU cached; mounted before `/events/:id`)
- **Query Params:** `q` (partial case-insensitive text search on `name`, `venue`, and `code`) + same filter/sort/cursor params as `GET /api/events`.
- **Response (`200`):** `{ "items": [PublicEvent], "nextCursor": string | null, "hasMore": boolean }`

### `GET /api/events/:id`

- **Access:** Public (uncached Primary read for live `availableSeats` and `version`)
- **Response (`200`):** `PublicEvent` (`id`, `code`, `name`, `venue`, `category`, `startsAt`, `price`, `totalSeats`, `availableSeats`, `version`, `isArchived`).
- **Errors:** `404` event not found.

### `POST /api/events/upload-signature`

- **Access:** Admin (`role: admin`)
- **Purpose:** Generates signed direct-upload parameters (`cloudName`, `apiKey`, `timestamp`, `signature`, `folder`) for Cloudinary image uploads.
- **Response (`200`):** `{ "cloudName": "...", "apiKey": "...", "timestamp": 1700000000, "signature": "...", "folder": "event-tickets/events" }`
- **Errors:** `401`/`403` auth/role error, `503` (`CLOUDINARY_NOT_CONFIGURED`) if Cloudinary env vars are not set.

### `POST /api/events`

- **Access:** Admin (`role: admin`)
- **Body:** `{ "code": "ROCK-2027", "name": "...", "venue": "...", "category": "concert", "startsAt": "2027-05-01T19:00:00.000Z", "price": 5000, "totalSeats": 100, "imageUrl"?: "https://res.cloudinary.com/..." }`
  - `price` is integer cents (`>= 0`).
  - `startsAt` must be in the future.
- **Response (`201`):** Created `PublicEvent`
- **Errors:** `400` validation error, `401`/`403` auth/role error, `409` duplicate event code.

### `PUT /api/events/:id`

- **Access:** Admin (`role: admin`)
- **Body:** Updated event fields + required `version` integer for optimistic concurrency control.
  - Transactionally updates `Booking.eventSnapshot` when display fields (`code`, `name`, `venue`, `startsAt`) change.
  - Rejects `totalSeats` below `soldSeats`.
- **Response (`200`):** Updated `PublicEvent`
- **Errors:** `400`/`422` validation or seat constraint error, `404` not found, `409` stale `version` conflict.

### `POST /api/events/:id/add-seats`

- **Access:** Admin (`role: admin`)
- **Body:** `{ "seats": 25 }` (positive integer)
- **Response (`200`):** Updated `PublicEvent`

### `DELETE /api/events/:id`

- **Access:** Admin (`role: admin`)
- **Behavior:**
  - Hard-deletes the event if it has `0` bookings (`{ "action": "deleted" }`).
  - Soft-archives (`isArchived: true`) if it has only cancelled bookings (`{ "action": "archived" }`).
  - Returns `409` (`EVENT_HAS_CONFIRMED_BOOKINGS`) if confirmed bookings still exist.

### `GET /api/events/:id/bookings`

- **Access:** Admin (`role: admin`)
- **Query Params:** `cursor`, `limit`, `status` (`confirmed` | `cancelled`)
- **Response (`200`):** `{ "items": [BookingRecord], "nextCursor": string | null, "hasMore": boolean }`

### `POST /api/events/:id/cancel-bookings`

- **Access:** Admin (`role: admin`)
- **Purpose:** Atomically cancels all confirmed bookings for an event and restores seats before deletion/archiving.
- **Response (`200`):** `{ "cancelledCount": number, "restoredSeats": number }`

---

## Bookings (`/api/bookings` & `/api/events/:id/book`)

### `POST /api/events/:id/book`

- **Access:** Authenticated (`user` | `admin`)
- **Headers:** Optional `Idempotency-Key: <uuid>`
- **Body:** `{ "tickets": 2 }`
- **Behavior:** Runs a 2-op MongoDB transaction (`Event.findOneAndUpdate` with `availableSeats >= tickets` followed by `Booking.create` with an `eventSnapshot`), with `WriteConflict` retries.
- **Response (`201` / `200` on idempotent replay):** `BookingRecord`
- **Errors:** `404` event not found, `409` insufficient seats / idempotency conflict, `422` archived or past event.

### `GET /api/bookings/audit`

- **Access:** Admin (`role: admin`)
- **Query Params:** `cursor`, `limit`, `status` (`confirmed` | `cancelled`)
- **Response (`200`):** `{ "items": [AdminBookingAuditRecord], "nextCursor": string | null, "hasMore": boolean }` — includes all booking fields (`id`, `userId`, `eventSnapshot`, `tickets`, `unitPrice`, `totalPrice`, `status`, `idempotencyKey`, `bookedAt`, `cancelledAt`) enriched with `userEmail` and `userRole`.

### `GET /api/bookings/audit`

- **Access:** Admin (`role: admin`)
- **Query Params:** `cursor`, `limit`, `status` (`confirmed` | `cancelled`)
- **Response (`200`):** `{ "items": [AdminBookingAuditRecord], "nextCursor": string | null, "hasMore": boolean }` — includes all booking fields (`id`, `userId`, `eventSnapshot`, `tickets`, `unitPrice`, `totalPrice`, `status`, `idempotencyKey`, `bookedAt`, `cancelledAt`) enriched with `userEmail` and `userRole`.

### `GET /api/bookings/me`

- **Access:** Authenticated (`user` | `admin`)
- **Query Params:** `cursor`, `limit`, `status` (`confirmed` | `cancelled`)
- **Response (`200`):** `{ "items": [BookingRecord], "nextCursor": string | null, "hasMore": boolean }`

### `POST /api/bookings/:id/cancel`

- **Access:** Booking owner only (`booking.userId === req.user.id`; `403` for any other user including admins)
- **Behavior:** Cancels a confirmed booking before `startsAt` and atomically restores `tickets` to `Event.availableSeats`.
- **Response (`200`):** Updated `BookingRecord`
- **Errors:** `403` not owner, `404` not found, `409` already cancelled, `422` event already started.
