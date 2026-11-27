import type { PoolClient } from "pg";

// Exercise table only. The API never calls this code.
export async function unsafeReserve(
  client: PoolClient,
  start: number,
  end: number,
  afterRead: () => Promise<void>,
) {
  await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    const result = await client.query(
      "SELECT 1 FROM exercise_slots WHERE start_at < $2 AND end_at > $1",
      [start, end],
    );
    if (result.rowCount) throw new Error("Slot already reserved");
    await afterRead();
    await client.query("INSERT INTO exercise_slots VALUES ($1, $2)", [
      start,
      end,
    ]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
