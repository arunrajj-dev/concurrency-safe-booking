import { Prisma, type PrismaClient } from "@prisma/client";
import { ApiError } from "../../errors.js";
import { retryTransaction } from "../../concurrency/transactionRetry.js";
import { claimKey } from "../idempotency/idempotency.service.js";
import {
  insertBooking,
  rescheduleBooking,
  type Interval,
  type NewBooking,
} from "./booking.repository.js";

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 5000,
  timeout: 10000,
};

export function notFound(resource: string): never {
  throw new ApiError(404, "NOT_FOUND", resource + " not found");
}

export function createBooking(
  db: PrismaClient,
  input: NewBooking,
  key?: string,
) {
  return retryTransaction(() =>
    db.$transaction(async (tx) => {
      if (
        !(await tx.customer.findUnique({
          where: { id: input.customerId },
          select: { id: true },
        }))
      ) {
        notFound("Customer");
      }
      if (key) {
        const response = await claimKey(tx, input, key);
        if (response !== null) return { response, replayed: true };
      }

      // Share lock permits concurrent creates and keeps technician activation stable until commit.
      const [technician] = await tx.$queryRaw<{ isActive: boolean }[]>`
      SELECT is_active AS "isActive" FROM technicians WHERE id = ${input.technicianId}::uuid FOR SHARE
    `;
      if (!technician) notFound("Technician");
      if (!technician.isActive)
        throw new ApiError(
          409,
          "TECHNICIAN_INACTIVE",
          "Technician is inactive",
        );
      const booking = await insertBooking(tx, input, key);
      const response = {
        ...booking,
        startTime: booking.startTime.toISOString(),
        endTime: booking.endTime.toISOString(),
        createdAt: booking.createdAt.toISOString(),
        updatedAt: booking.updatedAt.toISOString(),
      };
      if (key) {
        await tx.idempotencyRecord.update({
          where: {
            customerId_key: { customerId: input.customerId.toLowerCase(), key },
          },
          data: { response },
        });
      }
      return { response, replayed: false };
    }, transactionOptions),
  );
}

export function changeBooking(
  db: PrismaClient,
  id: string,
  reschedule?: Interval,
) {
  return retryTransaction(() =>
    db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ status: string }[]>`
      SELECT status::text AS status FROM bookings WHERE id = ${id}::uuid FOR UPDATE
    `;
      if (!row) notFound("Booking");
      if (!reschedule && row.status === "cancelled")
        return tx.booking.findUniqueOrThrow({ where: { id } });
      if (row.status !== "pending" && row.status !== "confirmed") {
        throw new ApiError(
          409,
          "INVALID_TRANSITION",
          "Booking is no longer active",
        );
      }
      return reschedule
        ? rescheduleBooking(tx, id, reschedule)
        : tx.booking.update({ where: { id }, data: { status: "cancelled" } });
    }, transactionOptions),
  );
}
