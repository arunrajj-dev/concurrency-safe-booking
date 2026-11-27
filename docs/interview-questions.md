# Booking concurrency interview questions

## 1. What is a race condition?

**30-second answer**

The outcome depends on operation order.

**Two-minute explanation**

Independent sessions can make individually valid decisions whose combined writes break a cross-row invariant.

**Example**

```ts
await Promise.all([book(a), book(b)]);
```

**Booking scenario**

Dispatchers submit overlapping appointments.

**Common mistake**

Testing sequentially.

**Trade-off**

Constraints arbitrate at write time.

**Follow-up**

Which outcomes are allowed?

## 2. What is a TOCTOU race?

**30-second answer**

A check becomes stale before its result is used.

**Two-minute explanation**

An availability check observes one snapshot. A later write can happen after another client has committed a reservation.

**Example**

```sql
SELECT id FROM bookings WHERE technician_id = $1;
```

**Booking scenario**

Both clients see a free slot.

**Common mistake**

Assuming fast checks close the window.

**Trade-off**

Advisory reads improve UX while writes enforce integrity.

**Follow-up**

How can you close the gap?

## 3. Can race conditions occur in single-threaded Node.js?

**30-second answer**

Yes. Await yields and database sessions run independently.

**Two-minute explanation**

The event loop interleaves continuations across I/O. Multiple Node processes and other SQL clients also write independently.

**Example**

```ts
const results = await Promise.all([create(), create()]);
```

**Booking scenario**

Two API instances race to insert.

**Common mistake**

Trusting a process-local flag.

**Trade-off**

A database rule covers every writer and can introduce waits.

**Follow-up**

What exactly does the event loop serialize?

## 4. What are ACID properties?

**30-second answer**

Atomicity, consistency, isolation and durability.

**Two-minute explanation**

The write and key commit together, constraints enforce consistency, isolation defines visibility, and WAL and durability settings govern survival after commit.

**Example**

```sql
BEGIN; SELECT 1; COMMIT;
```

**Booking scenario**

The client loses the creation response after commit.

**Common mistake**

Equating ACID with serializable isolation.

**Trade-off**

Durability and isolation settings can affect latency.

**Follow-up**

What does synchronous_commit control?

## 5. What is a database transaction?

**30-second answer**

A group of operations that commits or rolls back as a unit.

**Two-minute explanation**

Prisma commits an interactive transaction when the callback succeeds and rolls back if it throws. PostgreSQL usually keeps acquired locks until transaction end.

**Example**

```ts
await db.$transaction(async (tx) => writeBookingAndKey(tx));
```

**Booking scenario**

A booking conflict rolls back the key claim.

**Common mistake**

Continuing after a statement aborts the transaction.

**Trade-off**

Bigger units preserve more atomicity while holding locks longer.

**Follow-up**

When would a savepoint help?

## 6. Does wrapping queries in a transaction always prevent race conditions?

**30-second answer**

Protection depends on isolation, constraints and the lock protocol.

**Two-minute explanation**

At READ COMMITTED both sessions can read an empty predicate and insert distinct rows. An exclusion constraint directly checks the cross-row interval invariant.

**Example**

```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
```

**Booking scenario**

Both clients pass the check before creating.

**Common mistake**

Treating BEGIN as a predicate lock.

**Trade-off**

Explicit constraints fit narrow business rules.

**Follow-up**

Can snapshot isolation permit write skew?

## 7. What is transaction isolation?

**30-second answer**

It defines what transactions can observe and what schedules can commit.

**Two-minute explanation**

MVCC supplies visible versions. The lifetime of snapshots and rules that allow a transaction to commit depend on the isolation level.

**Example**

```sql
SHOW transaction_isolation;
```

**Booking scenario**

A customer reads while dispatch cancels.

**Common mistake**

Expecting a consistent snapshot to lock rows.

**Trade-off**

Stable snapshots help reporting and stronger levels can increase retries.

**Follow-up**

Which level takes a statement snapshot?

## 8. What is READ COMMITTED?

**30-second answer**

Each statement gets a fresh committed snapshot.

**Two-minute explanation**

It is PostgreSQL's default. A later statement can see a new commit. Updates can wait and re-evaluate predicates against newer versions of target rows.

**Example**

```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
```

**Booking scenario**

The key claim waits and then a separate read sees the winner.

**Common mistake**

Assuming one snapshot per transaction.

**Trade-off**

Fresh reads aid key resolution but repeated reads can vary.

**Follow-up**

Why read the key in a separate statement?

## 9. What is REPEATABLE READ?

**30-second answer**

PostgreSQL uses a stable transaction snapshot.

**Two-minute explanation**

Snapshot isolation prevents non-repeatable reads and phantoms. Updating a row changed after the snapshot can raise 40001. Write skew can still occur.

**Example**

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
```

**Booking scenario**

A report sees stable appointment counts.

**Common mistake**

Assuming PostgreSQL allows phantom reads at this level.

**Trade-off**

Stable results can become stale while the transaction remains open.

**Follow-up**

Which anomaly separates this from SERIALIZABLE?

## 10. What is SERIALIZABLE?

**30-second answer**

Committed transactions behave like some serial order.

**Two-minute explanation**

PostgreSQL uses serializable snapshot isolation to track dependencies. Unsafe schedules can cause 40001 and require a fresh transaction.

**Example**

```sql
BEGIN ISOLATION LEVEL SERIALIZABLE;
```

**Booking scenario**

Two operators change different bookings under a shared capacity limit.

**Common mistake**

Assuming transactions execute one by one.

**Trade-off**

Complex invariants can be protected at the cost of retries.

**Follow-up**

What if writers omit the capacity predicate?

## 11. What is a dirty read?

**30-second answer**

Reading another transaction's uncommitted write.

**Two-minute explanation**

The write might roll back and never become committed data. PostgreSQL uses READ COMMITTED behavior even for READ UNCOMMITTED requests.

**Example**

```sql
BEGIN ISOLATION LEVEL READ UNCOMMITTED;
```

**Booking scenario**

An availability reader executes before a creator commits.

**Common mistake**

Confusing stale committed values with uncommitted changes.

**Trade-off**

MVCC lets readers continue while writes contend.

**Follow-up**

Can a constraint wait on uncommitted data?

## 12. What is a non-repeatable read?

**30-second answer**

A repeated read of an existing row observes a committed change.

**Two-minute explanation**

READ COMMITTED gets a new snapshot that can see another transaction update or delete the row. REPEATABLE READ ordinary queries continue to see the original version.

**Example**

```sql
SELECT status FROM bookings WHERE id = $1;
```

**Booking scenario**

A booking changes from confirmed to cancelled between reads.

**Common mistake**

Confusing row change with a new predicate match.

**Trade-off**

Stable reads can be stale when deciding on a write.

**Follow-up**

What happens if the reader updates the same row?

## 13. What is a phantom read?

**30-second answer**

Repeating a predicate yields a changed set of matching rows.

**Two-minute explanation**

A concurrent commit can add or remove matches. READ COMMITTED may observe the new set. PostgreSQL REPEATABLE READ uses the same snapshot for both queries.

**Example**

```sql
SELECT count(*) FROM bookings WHERE technician_id = $1;
```

**Booking scenario**

A new booking appears in a second count.

**Common mistake**

Assuming stable results block inserts.

**Trade-off**

MVCC can preserve results without blocking writers.

**Follow-up**

Does eliminating phantoms eliminate write skew?

## 14. What is a lost update?

**30-second answer**

A stale write overwrites another operation's effect.

**Two-minute explanation**

Two sessions read zero and each writes one. Both succeed but one increment is lost. Compute inside SQL, use CAS, or lock before reading.

**Example**

```sql
UPDATE counters SET value = value + 1 WHERE id = $1;
```

**Booking scenario**

Two dispatchers increment a technician counter.

**Common mistake**

Computing a literal before locking the row.

**Trade-off**

Atomic SQL is simple while CAS supports longer edits.

**Follow-up**

How would you detect a stale HTTP edit?

## 15. What is pessimistic locking?

**30-second answer**

Acquire locks before decisions that depend on shared rows.

**Two-minute explanation**

FOR UPDATE coordinates existing rows. Hold the lock through the dependent change and commit, and use consistent acquisition order.

**Example**

```sql
SELECT id FROM technicians WHERE id = $1 FOR UPDATE;
```

**Booking scenario**

Lock a technician before checking appointments.

**Common mistake**

Locking only after the availability read.

**Trade-off**

Parent locks serialize even disjoint intervals.

**Follow-up**

How can you bound lock waits?

## 16. What is optimistic locking?

**30-second answer**

Detect a stale version on update.

**Two-minute explanation**

Read values and a version, then update under a matching version predicate. Zero affected rows signal a conflict. Re-read and recompute before retrying.

**Example**

```sql
UPDATE counters SET version = version + 1 WHERE id = $1 AND version = $2;
```

**Booking scenario**

Two dispatchers edit the same booking.

**Common mistake**

Retrying stale data unchanged.

**Trade-off**

Low contention minimizes rejected edits.

**Follow-up**

How would you use an ETag?

## 17. What does SELECT FOR UPDATE do?

**30-second answer**

It locks matching rows against conflicting writers and row locks.

**Two-minute explanation**

It can wait, fail with NOWAIT, or omit contested rows with SKIP LOCKED. Empty results carry no matching row lock and cannot protect a future insert.

**Example**

```sql
SELECT id FROM bookings WHERE id = $1 FOR UPDATE NOWAIT;
```

**Booking scenario**

Cancellation and rescheduling lock one booking.

**Common mistake**

Assuming it locks future matches.

**Trade-off**

Skipping improves throughput when omission is acceptable.

**Follow-up**

Why might you lock a parent?

## 18. What are deadlocks?

**30-second answer**

Transactions are waiting in a cycle.

**Two-minute explanation**

A holds one row that B needs, and B holds a row that A needs. PostgreSQL aborts a victim to let progress resume.

**Example**

```sql
SELECT id FROM technicians WHERE id = $1 FOR UPDATE;
```

**Booking scenario**

Two transfers acquire technician locks in opposite order.

**Common mistake**

Calling every long wait a deadlock.

**Trade-off**

Ordering reduces cycles, while retries handle residual cases.

**Follow-up**

How should writers order technician IDs?

## 19. How does PostgreSQL detect deadlocks?

**30-second answer**

It checks the lock wait graph for cycles and raises 40P01 for a victim.

**Two-minute explanation**

A waiter checks after deadlock_timeout. The victim is unspecified. A shorter lock timeout may terminate a wait before detection.

**Example**

```sql
SHOW deadlock_timeout;
```

**Booking scenario**

Two test sessions synchronize after their first locks.

**Common mistake**

Asserting that a particular session always loses.

**Trade-off**

Earlier checking increases overhead during normal waits.

**Follow-up**

How does 55P03 differ?

## 20. What is a unique constraint?

**30-second answer**

It enforces uniqueness according to key equality.

**Two-minute explanation**

PostgreSQL coordinates concurrent inserts of equal keys. A partial unique index limits enforcement to rows that match its predicate. Equal starts cover exact duplicates only.

**Example**

```sql
CREATE UNIQUE INDEX exact_start ON bookings (technician_id, start_time) WHERE status IN ('pending', 'confirmed');
```

**Booking scenario**

Both bookings start at 10:00.

**Common mistake**

Using a start key to enforce arbitrary range overlap.

**Trade-off**

Equality is inexpensive but less expressive.

**Follow-up**

How are nulls handled?

## 21. What is an exclusion constraint?

**30-second answer**

It forbids row pairs for which all operator comparisons are true.

**Two-minute explanation**

This project combines same technician and overlapping timestamp ranges, for active rows only. It applies to updates and inserts.

**Example**

```sql
ALTER TABLE bookings ADD EXCLUDE USING gist (technician_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&);
```

**Booking scenario**

10:30–11:30 conflicts with 10:00–11:00.

**Common mistake**

Missing the active predicate when historical rows should overlap.

**Trade-off**

Index maintenance trades write cost for a richer invariant.

**Follow-up**

Why install btree_gist?

## 22. How do PostgreSQL range types work?

**30-second answer**

They store bounds and inclusivity and support range operators.

**Two-minute explanation**

A tstzrange uses timestamps with time zone. A half-open range excludes the upper bound so two adjacent intervals have an empty intersection.

**Example**

```sql
SELECT tstzrange($1, $2, '[)') && tstzrange($3, $4, '[)');
```

**Booking scenario**

An appointment starts precisely when another ends.

**Common mistake**

Making both endpoints inclusive.

**Trade-off**

GiST supports native overlap, while scalar comparisons can express the same rule.

**Follow-up**

Why check duration separately?

## 23. How can you prevent double booking?

**30-second answer**

Put the active interval invariant in PostgreSQL.

**Two-minute explanation**

A positive-duration check excludes invalid intervals. A partial exclusion constraint arbitrates concurrent interval writes and emits 23P01 on conflict.

**Example**

```sql
ALTER TABLE bookings ADD CHECK (end_time > start_time);
```

**Booking scenario**

Two API replicas insert competing reservations.

**Common mistake**

Protecting create while leaving reschedule unchecked.

**Trade-off**

Database checks cover all writes and require index work.

**Follow-up**

How would sharding preserve the rule?

## 24. Why is an availability check insufficient?

**30-second answer**

Availability is a point-in-time observation.

**Two-minute explanation**

Another client can create before the first write. READ COMMITTED does not lock out new matches for a plain range read.

**Example**

```sql
SELECT 1 FROM bookings WHERE start_time < $2 AND end_time > $1;
```

**Booking scenario**

Two browsers display the same free slot.

**Common mistake**

Promising a reservation on a successful GET.

**Trade-off**

Early feedback coexists with write-time enforcement.

**Follow-up**

How would temporary holds work?

## 25. What is idempotency?

**30-second answer**

Equivalent retries produce one logical operation.

**Two-minute explanation**

The POST binds a customer-scoped key to a canonical fingerprint and saves the original response. A replay can return that response after later state changes.

**Example**

```ts
await book(payload, { idempotencyKey: "attempt-42" });
```

**Booking scenario**

A phone retries after a lost response.

**Common mistake**

Hashing raw JSON with unstable ordering.

**Trade-off**

Response storage simplifies recovery and needs a retention policy.

**Follow-up**

What if the key expires?

## 26. How do idempotency keys prevent duplicate operations?

**30-second answer**

A unique scoped key arbitrates simultaneous attempts.

**Two-minute explanation**

Claim the key and save the booking and response in one transaction. A matching retry reads the result, while a changed payload yields conflict.

**Example**

```sql
INSERT INTO idempotency_records (customer_id, key, fingerprint) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING;
```

**Booking scenario**

Two attempts arrive with the same key.

**Common mistake**

Committing the claim by itself without recovery.

**Trade-off**

Hot keys can wait, while unrelated keys work independently.

**Follow-up**

What changes if the first claim rolls back?

## 27. How would you retry a failed transaction?

**30-second answer**

Restart the whole transaction for transient errors with a retry budget.

**Two-minute explanation**

Start over with a fresh snapshot and fresh reads. Add jitter to spread contention. Keep external side effects out of a replayable callback.

**Example**

```ts
await retryTransaction(() => db.$transaction(work));
```

**Booking scenario**

A database deadlock aborts a reschedule.

**Common mistake**

Retrying a statement inside an aborted transaction.

**Trade-off**

Retries improve recovery and can add tail latency.

**Follow-up**

How do you handle an unknown commit outcome?

## 28. What is the difference between SQLSTATE 40001 and 40P01?

**30-second answer**

40001 is serialization failure. 40P01 is deadlock detected.

**Two-minute explanation**

40001 can reflect a snapshot conflict or unsafe SSI dependency pattern. 40P01 comes from a lock cycle. Both can be retried from BEGIN.

**Example**

```ts
const retryable = ["40001", "40P01"].includes(code);
```

**Booking scenario**

A stale snapshot update versus reverse-order row locks.

**Common mistake**

Treating both as an interval conflict.

**Trade-off**

Ordering helps with deadlocks and bounded retry limits workload.

**Follow-up**

How does 23P01 differ?

## 29. How do you test concurrent database operations?

**30-second answer**

Use independent sessions, explicit coordination and committed-state assertions.

**Two-minute explanation**

Barriers control critical schedules in database experiments. Parallel HTTP requests exercise connection pools and response mapping. Afterward query the invariant.

**Example**

```ts
await Promise.all(requests.map((send) => send()));
```

**Booking scenario**

Twenty callers compete and one booking persists.

**Common mistake**

Sharing a single connection or relying on arbitrary sleeps.

**Trade-off**

Deterministic experiments and black-box HTTP tests cover different failure modes.

**Follow-up**

How can you prove multiple processes share the invariant?

## 30. How would you scale a booking system without sacrificing correctness?

**30-second answer**

Scale API replicas and keep one write authority per technician.

**Two-minute explanation**

Read replicas can serve advisory queries with known staleness. A technician shard must receive every writer for its technicians. Co-locate key claims and writes or rethink key scope.

**Example**

```ts
const shard = routeByTechnician(technicianId);
```

**Booking scenario**

Multiple regions accept requests for a popular technician.

**Common mistake**

Letting independent primaries accept competing slots.

**Trade-off**

Sharding isolates load but complicates atomic workflows and listing.

**Follow-up**

How would you migrate a technician between shards?
