import type { PrismaClient } from "@prisma/client";
import { notFound } from "../bookings/booking.service.js";
import type { Interval } from "../bookings/booking.repository.js";

export async function availability(
  db: PrismaClient,
  id: string,
  { startTime, endTime }: Interval,
) {
  const [row] = await db.$queryRaw<{ available: boolean }[]>`
    SELECT t.is_active AND NOT EXISTS (
      SELECT 1 FROM bookings b WHERE b.technician_id = t.id
        AND b.status IN ('pending', 'confirmed')
        AND tstzrange(b.start_time, b.end_time, '[)') && tstzrange(${startTime}::timestamptz, ${endTime}::timestamptz, '[)')
    ) AS available
    FROM technicians t WHERE t.id = ${id}::uuid
  `;
  return row ?? notFound("Technician");
}
