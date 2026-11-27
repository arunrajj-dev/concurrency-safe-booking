import type { PoolClient } from "pg";
import { begin } from "./transaction-isolation.js";
import { lockTechnician } from "./row-locking.js";

export async function lockPair(
  client: PoolClient,
  first: number,
  second: number,
  afterFirst: () => Promise<void>,
) {
  await begin(client, "READ COMMITTED");
  try {
    await lockTechnician(client, first);
    await afterFirst();
    await lockTechnician(client, second);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
