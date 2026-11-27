# Designing a Concurrency-Safe Appointment Booking System

## Requirements and invariants

Customers book a technician for a time interval, inspect availability, retrieve bookings, cancel and reschedule. Concurrent requests across API instances must preserve committed data integrity. The request path should keep transactions short and return recognizable conflicts. The interval must have positive duration. At most one active booking can cover any instant for a technician. A successful customer-scoped idempotency key binds one canonical request to one stored creation response.

```mermaid
flowchart LR
  Client --> API1["Express instance"]
  Client --> API2["Express instance"]
  API1 --> DB[("PostgreSQL primary")]
  API2 --> DB
  DB --- Guard["Partial GiST exclusion constraint"]
```

## API and data model

The REST boundary validates IDs and offset timestamps. POST creates bookings, GET lists bookings and availability, and PATCH cancels or reschedules. The [endpoint reference](../README.md) has inputs and response semantics. Customers and technicians have one-to-many booking relations. Bookings store their owner, technician, interval and status. Idempotency records are keyed by customer and key and store a SHA-256 fingerprint and JSON response snapshot.

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Express
  participant P as PostgreSQL
  C->>A: POST booking
  A->>A: Validate and normalize input
  A->>P: Begin transaction and validate references
  A->>P: Insert reservation
  P->>P: Check interval and exclusion constraint
  A->>P: Commit
  A-->>C: 201 Created
```

## Concurrent writes

Two transactions can observe the same empty interval at READ COMMITTED. They can also see the same empty interval in separate REPEATABLE READ snapshots. Without a database constraint or another concurrency protocol, different inserts can both commit.

```mermaid
sequenceDiagram
  participant A as Transaction A
  participant D as Unconstrained table
  participant B as Transaction B
  A->>D: Look for overlap
  D-->>A: Empty
  B->>D: Look for overlap
  D-->>B: Empty
  A->>D: Insert and commit
  B->>D: Insert and commit
```

```mermaid
sequenceDiagram
  participant A as Writer A
  participant D as PostgreSQL
  participant B as Writer B
  A->>D: Insert active interval
  B->>D: Insert overlapping interval
  Note over D,B: Exclusion check awaits outcome or detects a deadlock
  A->>D: Commit
  D-->>B: Exclusion violation or transaction retry
```

| Approach                          | Trade-off                                                                                                                   |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| A. Application availability check | Useful for UI feedback. Both writers can observe the slot as free.                                                          |
| B. Unique index                   | Enforces equality for identical starts. Different starts can overlap.                                                       |
| C. Exclusion constraint           | Covers arbitrary overlapping timestamp ranges and every SQL write path. The index adds write overhead and conflict waits.   |
| D. Serializable transactions      | Can protect invariants involving several predicates. Requires suitable reads in every writer and whole-transaction retries. |
| E. Parent-row locking             | Serializes participating writers per technician, including disjoint times. All writers must follow the lock discipline.     |

C is the core strategy because the conflict rule fits a partial exclusion constraint directly. The database checks ordinary inserts and updates at READ COMMITTED. Booking row locks additionally serialize competing transitions on the same booking. Shared technician locks stabilize activation during creation. Unrelated technicians can make progress independently.

## Idempotency and transaction boundaries

```mermaid
flowchart TD
  Begin[Begin transaction] --> Claim[Claim customer and key]
  Claim -->|Inserted| Write[Create booking and save original response]
  Claim -->|Existing| Compare{Fingerprint equal?}
  Compare -->|Yes| Replay[Return saved response]
  Compare -->|No| Reject[Return 409]
  Write -->|Success| Commit[Commit and return 201]
  Write -->|Failure| Rollback[Roll back booking and key]
```

The unique key can wait for an in-flight claim to finish. A subsequent statement at READ COMMITTED sees the committed winner. The fingerprint uses canonical UTC timestamps and technician UUID. Both booking and response become visible at commit. A lost network response can be replayed safely. Keys currently have indefinite retention.

## Cancellation and rescheduling

```mermaid
flowchart TD
  Request[Cancel or reschedule] --> Lock[Lock booking row]
  Lock --> Active{Current state}
  Active -->|Active and cancel| Cancel[Set cancelled and release interval on commit]
  Active -->|Active and reschedule| Move[Update interval and check exclusion]
  Move -->|Conflict| Rollback[Rollback and retain original interval]
  Active -->|Already cancelled and cancel| Replay[Return current cancelled booking]
  Active -->|Other transition| Reject[Return 409]
```

Same-booking requests serialize on the row lock. Two distinct bookings moving to one overlapping interval contend on the exclusion constraint. A new reservation racing cancellation can succeed after cancellation commits or receive a conflict before cancellation takes effect.

## Failure handling and contention

```mermaid
flowchart TD
  Start[Run entire transaction] --> Result{Outcome}
  Result -->|Committed| Success[Return response]
  Result -->|23P01| Conflict[Return 409]
  Result -->|40001 or 40P01| Budget{Attempts left?}
  Budget -->|Yes| Delay[Wait with exponential jitter]
  Delay --> Start
  Budget -->|No| Busy[Return 503]
  Result -->|Connectivity failure| Unavailable[Return 503]
```

Retry callbacks contain database effects only. An unknown commit outcome calls for a client retry with its original key. Stable lock ordering reduces deadlocks in operations that acquire more than one lock. Keep external I/O outside transactions because it prolongs lock waits and cannot be rolled back.

## Scaling and limitations

Keep one write authority per technician. API replicas share the primary database and should budget aggregate connection counts. Read replicas can serve explicitly stale browsing data, while create and transition responses use the primary. With measured contention or storage pressure, technician-based sharding can preserve local interval checks if each technician has one write shard. Cross-shard idempotency would need a design that keeps claim and write atomic or a change in key scope. The demo omits auth, external side effects, pagination beyond a fixed limit and key expiration.
