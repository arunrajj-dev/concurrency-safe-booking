# Concurrency-Safe Booking

A TypeScript REST API that prevents a technician from receiving overlapping active appointments, even when requests arrive at different Node processes. Built with Node.js LTS, Express 5, PostgreSQL 17, Prisma, and Zod. Vitest and Supertest exercise real PostgreSQL transactions.

```mermaid
flowchart LR
  Client --> Express
  Express --> Prisma
  Prisma --> PostgreSQL
  PostgreSQL --- GiST["GiST exclusion constraint"]
```

## Booking rules

Time intervals are start-inclusive and end-exclusive. An appointment ending at 11:00 leaves 11:00 available to another appointment. Requests accept ISO 8601 timestamps with an explicit offset and at most millisecond precision. Responses use UTC, and PostgreSQL stores `timestamptz(3)`. The database checks that end exceeds start.

Only `pending` and `confirmed` reserve time. `completed` and `cancelled` can overlap any historical or active record. Creations start as confirmed. Clients cannot set arbitrary states. Cancellation repeats return the same cancelled booking. Rescheduling changes the interval of an active booking and retains its technician and customer. Customers are validated references for this demo. Public deployment requires authentication and authorization.

Four tables hold customers, technicians, bookings and customer-scoped idempotency records. Foreign keys preserve booking ownership. PostgreSQL uses `btree_gist` to check equality on technician UUID and overlap on a timestamp range in a single partial GiST exclusion constraint. A unique start-time index would only reject exact start duplicates. Availability is advisory and reserves no time.

## Run locally

Use Node 26 LTS (Node 24 LTS is also supported), npm and Docker Compose. Copy `.env.example` to `.env` before running the commands.

```sh
npm ci
docker compose up -d --wait
npm run db:migrate
npm run db:seed
npm run dev
```

The API listens on `127.0.0.1:3000`. Compose exposes PostgreSQL on `127.0.0.1:56483` by default and creates the separate `booking_test` database on first initialization. If changing `POSTGRES_PORT`, update both database URLs. For compiled output, use `npm run build` followed by `npm start`.

| Method | Path                                | Behavior                                                |
| ------ | ----------------------------------- | ------------------------------------------------------- |
| GET    | `/health`                           | Checks database connectivity                            |
| GET    | `/api/technicians`                  | Lists technicians with activation state                 |
| GET    | `/api/technicians/:id/bookings`     | Lists bookings for one technician                       |
| GET    | `/api/technicians/:id/availability` | Requires `startTime` and `endTime` query parameters     |
| POST   | `/api/bookings`                     | Creates a booking, optionally with an `Idempotency-Key` |
| GET    | `/api/bookings/:id`                 | Fetches current booking state                           |
| PATCH  | `/api/bookings/:id/cancel`          | Cancels an active booking                               |
| PATCH  | `/api/bookings/:id/reschedule`      | Updates `startTime` and `endTime`                       |
| GET    | `/api/bookings`                     | Lists bookings with optional filters                    |

List filters include `customerId`, `technicianId` (global list only), `status`, `startTime`, `endTime`, and `limit` (default 50, max 100). Date filters match overlapping intervals. Results are sorted by start time then ID.

Save this example as `booking.json` and use the seeded references.

```json
{
  "customerId": "10000000-0000-4000-8000-000000000001",
  "technicianId": "20000000-0000-4000-8000-000000000001",
  "startTime": "2030-01-01T10:00:00Z",
  "endTime": "2030-01-01T11:00:00Z"
}
```

```sh
curl -i http://127.0.0.1:3000/health
curl -i -H "Content-Type: application/json" -H "Idempotency-Key: demo-1" --data-binary @booking.json http://127.0.0.1:3000/api/bookings
```

Creation returns 201. An overlapping request without the original key returns 409.

```json
{
  "error": {
    "code": "BOOKING_CONFLICT",
    "message": "Technician already has an overlapping reservation"
  }
}
```

A matching key retry returns the original 201 response body and `Idempotency-Replayed: true`, even after a subsequent cancellation or reschedule. Reusing a key with changed data returns 409 `IDEMPOTENCY_KEY_REUSED`. Failed requests roll back the key claim. Keys are retained indefinitely. Other responses include 400 for malformed input, 404 for missing resources, 422 for intervals with end at or before start, and 503 for database unavailability or exhausted contention retries.

## Verify

Migrate the dedicated test database first. Set the following environment override only for the migration. Tests use `TEST_DATABASE_URL` from `.env`.

```sh
DATABASE_URL='postgresql://booking:booking_local@127.0.0.1:56483/booking_test' npm run db:migrate
npm run test:unit
npm run test:integration
npm run typecheck
npm run lint
npm run format:check
npm run build
```

On PowerShell, set `$env:DATABASE_URL` to the test URL before migrating and run `Remove-Item Env:DATABASE_URL` afterward. To run only the concurrent booking suite, use `npm exec vitest -- run tests/integration/booking.test.ts`. It checks that one of twenty overlapping requests succeeds, nineteen return 409, and exactly one booking persists. It also verifies the stored no-overlap invariant after each API test. The experiments use separate real database sessions and synchronization barriers.

A local PostgreSQL 17 run passed 32 tests across three suites. The 20-request test returned one 201 and nineteen 409s with one committed booking. Two independent Node processes returned one 201 and one 409 for the same slot. The database experiments reproduced 40001 and 40P01 and verified whole-transaction recovery.

## Design and interview prep

- [System design case study](docs/system-design-case-study.md)
- [Database constraints and query plans](docs/database-constraints.md)
- [Transaction isolation](docs/transaction-isolation.md)
- [Concurrency strategies](docs/concurrency-strategies.md)
- [Booking lifecycle](docs/booking-lifecycle.md)
- [Architecture](docs/architecture.md)
- [Interview questions](docs/interview-questions.md)
- [Revision cheatsheet](docs/revision-cheatsheet.md)

The service omits authentication, authorization, cancellation ownership checks, notification workflows, idempotency cleanup, and full list pagination. The tests establish observed behavior and invariants, with no throughput benchmark.
