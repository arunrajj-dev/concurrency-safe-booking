import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { ApiError } from "../../errors.js";
import type { NewBooking } from "../bookings/booking.repository.js";

export async function claimKey(
  tx: Prisma.TransactionClient,
  input: NewBooking,
  key: string,
) {
  const { customerId, technicianId, startTime, endTime } = input;
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        technicianId.toLowerCase(),
        startTime.toISOString(),
        endTime.toISOString(),
      ]),
    )
    .digest("hex");
  const inserted = await tx.$executeRaw`
    INSERT INTO idempotency_records (customer_id, key, fingerprint)
    VALUES (${customerId}::uuid, ${key}, ${fingerprint})
    ON CONFLICT (customer_id, key) DO NOTHING
  `;
  if (inserted) return null;

  // READ COMMITTED gives this separate statement a fresh snapshot after the unique-index wait.
  const record = await tx.idempotencyRecord.findUniqueOrThrow({
    where: { customerId_key: { customerId: customerId.toLowerCase(), key } },
  });
  if (record.fingerprint !== fingerprint) {
    throw new ApiError(
      409,
      "IDEMPOTENCY_KEY_REUSED",
      "Idempotency key was used with a different payload",
    );
  }
  if (record.response === null)
    throw new Error("Committed idempotency response is missing");
  return record.response;
}
