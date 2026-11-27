# Concurrency strategies

The unsafe exercise gives both PostgreSQL sessions time to read an empty range before either inserts. JavaScript yields at I/O boundaries, PostgreSQL runs independent sessions, and an in-memory gate would cover only one process. A transaction around the availability check and insert alone still permits duplicate writes under READ COMMITTED in the unconstrained table.

A row lock protects an existing row. An empty overlap query locks no matching booking. A stable parent row can serialize relevant writers with FOR UPDATE if each writer locks it before checking availability. NOWAIT returns 55P03 on contention. SKIP LOCKED omits busy rows and fits queue claiming where skipping work is acceptable. A local lock timeout bounds waits. Locks release at transaction end.

Optimistic compare-and-swap updates against the last read version and checks the affected-row count. On conflict, re-read and recompute. This fits low contention. Pessimistic locking coordinates before updating, at the cost of blocking and possible deadlocks. Either can complement database constraints.

The deadlock exercise acquires two locks in opposite order, synchronizes after the first acquisitions, observes 40P01, then retries in stable order. The retry function classifies 40001, 40P01 and Prisma P2034, runs up to three attempts, and applies exponential backoff with full jitter. Constraint violations are business outcomes and propagate immediately.
