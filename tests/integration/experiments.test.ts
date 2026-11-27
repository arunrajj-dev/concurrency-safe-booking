import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { Pool, type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { unsafeReserve } from "../../examples/unsafe-read-then-insert.js";
import { begin } from "../../examples/transaction-isolation.js";
import { lockTechnician } from "../../examples/row-locking.js";
import { compareAndSwap } from "../../examples/optimistic-locking.js";
import { lockPair } from "../../examples/deadlock-demo.js";
import { retryTransaction } from "../../src/concurrency/transactionRetry.js";
import { barrier, testDatabaseUrl } from "./database.js";

const pool = new Pool({
  connectionString: testDatabaseUrl(),
  connectionTimeoutMillis: 3000,
});
const schema = "exercise_" + randomUUID().replaceAll("-", "");
let a: PoolClient;
let b: PoolClient;

beforeAll(async () => {
  await pool.query("CREATE SCHEMA " + schema);
  a = await pool.connect();
  b = await pool.connect();
  for (const client of [a, b]) {
    await client.query("SET search_path TO " + schema);
    await client.query("SET statement_timeout = '4s'");
  }
  await a.query(`
    CREATE TABLE exercise_slots (start_at int NOT NULL, end_at int NOT NULL);
    CREATE TABLE exercise_technicians (id int PRIMARY KEY);
    INSERT INTO exercise_technicians VALUES (1), (2);
    CREATE TABLE exercise_counters (id int PRIMARY KEY, value int NOT NULL, version int NOT NULL DEFAULT 0);
  `);
});

beforeEach(async () => {
  await a.query("TRUNCATE exercise_slots, exercise_counters");
  await a.query(
    "INSERT INTO exercise_counters (id, value) VALUES (1, 0), (2, 0)",
  );
});

afterEach(async () => {
  await Promise.all([a?.query("ROLLBACK"), b?.query("ROLLBACK")]);
});

afterAll(async () => {
  a?.release();
  b?.release();
  try {
    await pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
  } finally {
    await pool.end();
  }
});

it("deterministically admits duplicate intervals in an unconstrained read-then-write transaction", async () => {
  const rendezvous = barrier(2);
  const unsafeApp = (client: PoolClient) => {
    const app = express();
    app.post("/exercise/reservations", async (_req, res) => {
      await unsafeReserve(client, 10, 11, rendezvous);
      res.sendStatus(201);
    });
    return request(app);
  };
  await Promise.all(
    [a, b].map((client) =>
      unsafeApp(client).post("/exercise/reservations").expect(201),
    ),
  );
  expect((await a.query("SELECT * FROM exercise_slots")).rowCount).toBe(2);
});

it("rejects exact start duplicates with a unique index but allows different-start overlaps", async () => {
  await a.query("BEGIN");
  await a.query("CREATE UNIQUE INDEX exact_start ON exercise_slots (start_at)");
  await a.query("INSERT INTO exercise_slots VALUES (10, 20), (15, 25)");
  await expect(
    a.query("INSERT INTO exercise_slots VALUES (10, 20)"),
  ).rejects.toMatchObject({ code: "23505" });
  await expect(a.query("SELECT 1")).rejects.toMatchObject({ code: "25P02" });
  await a.query("ROLLBACK");
  expect((await b.query("SELECT * FROM exercise_slots")).rowCount).toBe(0);
});

it.each([
  ["READ COMMITTED", 1, 3],
  ["REPEATABLE READ", 0, 2],
] as const)(
  "%s controls repeated point and predicate reads",
  async (level, expectedValue, expectedCount) => {
    await begin(a, level);
    expect(
      (await a.query("SELECT value FROM exercise_counters WHERE id = 1"))
        .rows[0].value,
    ).toBe(0);
    expect(
      (await a.query("SELECT * FROM exercise_counters WHERE id > 0")).rowCount,
    ).toBe(2);
    await b.query("BEGIN");
    await b.query("UPDATE exercise_counters SET value = 1 WHERE id = 1");
    await b.query("INSERT INTO exercise_counters VALUES (3, 0, 0)");
    // Both isolation levels exclude uncommitted writes.
    expect(
      (await a.query("SELECT value FROM exercise_counters WHERE id = 1"))
        .rows[0].value,
    ).toBe(0);
    await b.query("COMMIT");
    expect(
      (await a.query("SELECT value FROM exercise_counters WHERE id = 1"))
        .rows[0].value,
    ).toBe(expectedValue);
    expect(
      (await a.query("SELECT * FROM exercise_counters WHERE id > 0")).rowCount,
    ).toBe(expectedCount);
    await a.query("COMMIT");
  },
);

it("shows a lost update and rejects a stale compare-and-swap", async () => {
  const left = (
    await a.query("SELECT value FROM exercise_counters WHERE id = 1")
  ).rows[0].value;
  const right = (
    await b.query("SELECT value FROM exercise_counters WHERE id = 1")
  ).rows[0].value;
  await a.query("UPDATE exercise_counters SET value = $1 WHERE id = 1", [
    left + 1,
  ]);
  await b.query("UPDATE exercise_counters SET value = $1 WHERE id = 1", [
    right + 1,
  ]);
  expect(
    (await a.query("SELECT value FROM exercise_counters WHERE id = 1")).rows[0]
      .value,
  ).toBe(1);
  expect(await compareAndSwap(a, 1, 0, 2)).toBe(true);
  expect(await compareAndSwap(b, 1, 0, 2)).toBe(false);
  const fresh = (
    await b.query("SELECT value, version FROM exercise_counters WHERE id = 1")
  ).rows[0];
  expect(await compareAndSwap(b, 1, fresh.version, fresh.value + 1)).toBe(true);
});

it("demonstrates stable parent locks, NOWAIT, SKIP LOCKED, lock timeout and release", async () => {
  await a.query("BEGIN");
  await lockTechnician(a, 1);
  await expect(lockTechnician(b, 1, "NOWAIT")).rejects.toMatchObject({
    code: "55P03",
  });
  expect((await lockTechnician(b, 1, "SKIP LOCKED")).rowCount).toBe(0);
  await b.query("BEGIN");
  await b.query("SET LOCAL lock_timeout = '100ms'");
  await expect(lockTechnician(b, 1)).rejects.toMatchObject({ code: "55P03" });
  await b.query("ROLLBACK");
  await a.query("COMMIT");
  expect((await lockTechnician(b, 1, "NOWAIT")).rowCount).toBe(1);
});

it("detects a real deadlock and retries the victim with consistent lock order", async () => {
  const rendezvous = barrier(2);
  const failures: unknown[] = [];
  const run = (client: PoolClient, first: number, second: number) => {
    let attempts = 0;
    return retryTransaction(async () => {
      try {
        if (++attempts === 1) await lockPair(client, first, second, rendezvous);
        else await lockPair(client, 1, 2, async () => {});
      } catch (error) {
        failures.push(error);
        throw error;
      }
    });
  };
  await Promise.all([run(a, 1, 2), run(b, 2, 1)]);
  expect(failures).toHaveLength(1);
  expect(failures[0]).toMatchObject({ code: "40P01" });
});

it("restarts an entire serializable transaction after a real 40001", async () => {
  let attempts = 0;
  const failures: unknown[] = [];
  await retryTransaction(async () => {
    await begin(a, "SERIALIZABLE");
    try {
      const old = (
        await a.query("SELECT value FROM exercise_counters WHERE id = 1")
      ).rows[0].value;
      if (++attempts === 1)
        await b.query(
          "UPDATE exercise_counters SET value = value + 1 WHERE id = 1",
        );
      await a.query("UPDATE exercise_counters SET value = $1 WHERE id = 1", [
        old + 1,
      ]);
      await a.query("COMMIT");
    } catch (error) {
      failures.push(error);
      await a.query("ROLLBACK");
      throw error;
    }
  });
  expect(attempts).toBe(2);
  expect(failures[0]).toMatchObject({ code: "40001" });
  expect(
    (await b.query("SELECT value FROM exercise_counters WHERE id = 1")).rows[0]
      .value,
  ).toBe(2);
});

it.each(["REPEATABLE READ", "SERIALIZABLE"] as const)(
  "%s handles write skew when sessions update different rows",
  async (level) => {
    await Promise.all([begin(a, level), begin(b, level)]);
    const count =
      "SELECT count(*)::int AS n FROM exercise_counters WHERE value = 0";
    const snapshots = await Promise.all([a.query(count), b.query(count)]);
    expect(snapshots.map((result) => result.rows[0].n)).toEqual([2, 2]);
    const writeAndCommit = async (client: PoolClient, id: number) => {
      await client.query(
        "UPDATE exercise_counters SET value = 1 WHERE id = $1",
        [id],
      );
      await client.query("COMMIT");
    };
    const results = await Promise.allSettled([
      writeAndCommit(a, 1),
      writeAndCommit(b, 2),
    ]);
    const failures = results.filter((result) => result.status === "rejected");
    const serializable = level === "SERIALIZABLE";
    expect(failures).toHaveLength(serializable ? 1 : 0);
    if (serializable)
      expect(failures[0]?.reason).toMatchObject({ code: "40001" });
    await a.query("ROLLBACK");
    await b.query("ROLLBACK");
    expect((await a.query(count)).rows[0].n).toBe(serializable ? 1 : 0);
  },
);
