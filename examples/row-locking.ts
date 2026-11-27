import type { PoolClient } from "pg";

export function lockTechnician(
  client: PoolClient,
  id: number,
  mode: "" | "NOWAIT" | "SKIP LOCKED" = "",
) {
  return client.query(
    "SELECT id FROM exercise_technicians WHERE id = $1 FOR UPDATE " + mode,
    [id],
  );
}
