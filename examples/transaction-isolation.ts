import type { PoolClient } from "pg";

export async function begin(
  client: PoolClient,
  isolation: "READ COMMITTED" | "REPEATABLE READ" | "SERIALIZABLE",
) {
  await client.query("BEGIN ISOLATION LEVEL " + isolation);
  await client.query("SET LOCAL statement_timeout = '4s'");
}
