# PostgreSQL transaction isolation

BEGIN starts a transaction, COMMIT makes its writes visible and durable subject to the database durability configuration, and ROLLBACK discards the unit of work. After a failed statement, PostgreSQL aborts the transaction until rollback or rollback to a savepoint. Prisma interactive transactions commit on successful callback completion and roll back on throw.

READ COMMITTED takes a snapshot per statement. A second query may see an updated row or an inserted row matching its predicate. PostgreSQL treats READ UNCOMMITTED as READ COMMITTED, so neither sees dirty reads. REPEATABLE READ takes a transaction snapshot from the first relevant statement and prevents both non-repeatable and phantom reads in PostgreSQL. It can reject a concurrent update with 40001 and still permits serialization anomalies such as write skew.

SERIALIZABLE uses serializable snapshot isolation to detect dependency patterns incompatible with a serial order. 40001 requires a fresh transaction and fresh reads. The exercises also demonstrate concurrent writes to a row that changed after a serializable snapshot. Fresh statement snapshots at READ COMMITTED are useful for the idempotency claim, while the exclusion constraint directly enforces booking consistency.
