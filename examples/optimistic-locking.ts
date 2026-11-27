import type { PoolClient } from "pg";

export async function compareAndSwap(
  client: PoolClient,
  id: number,
  version: number,
  nextValue: number,
) {
  const result = await client.query(
    "UPDATE exercise_counters SET value = $3, version = version + 1 WHERE id = $1 AND version = $2",
    [id, version, nextValue],
  );
  return result.rowCount === 1;
}
