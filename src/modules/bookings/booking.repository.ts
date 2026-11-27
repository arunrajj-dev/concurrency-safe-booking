import type { Booking, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

export type Interval = { startTime: Date; endTime: Date };
export type NewBooking = Interval & {
  technicianId: string;
  customerId: string;
};

export async function insertBooking(
  tx: Prisma.TransactionClient,
  input: NewBooking,
  key?: string,
) {
  // Prisma's raw query preserves SQLSTATE for the exclusion constraint.
  const [row] = await tx.$queryRaw<Booking[]>`
    INSERT INTO bookings (id, customer_id, technician_id, start_time, end_time, idempotency_key, updated_at)
    VALUES (${randomUUID()}::uuid, ${input.customerId}::uuid, ${input.technicianId}::uuid,
      ${input.startTime}, ${input.endTime}, ${key ?? null}, CURRENT_TIMESTAMP)
    RETURNING id, customer_id AS "customerId", technician_id AS "technicianId",
      start_time AS "startTime", end_time AS "endTime", status::text AS status,
      idempotency_key AS "idempotencyKey", created_at AS "createdAt", updated_at AS "updatedAt"
  `;
  if (!row) throw new Error("Booking insert returned no row");
  return row;
}

export async function rescheduleBooking(
  tx: Prisma.TransactionClient,
  id: string,
  interval: Interval,
) {
  await tx.$executeRaw`
    UPDATE bookings SET start_time = ${interval.startTime}, end_time = ${interval.endTime},
      updated_at = CURRENT_TIMESTAMP WHERE id = ${id}::uuid
  `;
  return tx.booking.findUniqueOrThrow({ where: { id } });
}
