import { z } from "zod";
import { ApiError } from "../../errors.js";

export const id = z.uuid();
const status = z.enum(["pending", "confirmed", "cancelled", "completed"]);
const timestamp = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => !/\.\d{4}/.test(value) && Number.isFinite(Date.parse(value)),
    "Use at most millisecond precision",
  )
  .transform((value) => new Date(value));
export const interval = z
  .object({ startTime: timestamp, endTime: timestamp })
  .strict();
export const bookingInput = interval
  .extend({ customerId: id, technicianId: id })
  .strict();
export const idempotencyKey = z
  .string()
  .regex(/^[A-Za-z0-9._~-]{1,128}$/)
  .optional();
export const filters = z
  .object({
    customerId: id.optional(),
    technicianId: id.optional(),
    status: status.optional(),
    startTime: timestamp.optional(),
    endTime: timestamp.optional(),
    limit: z
      .string()
      .regex(/^[1-9]\d{0,2}$/)
      .transform(Number)
      .pipe(z.number().max(100))
      .optional(),
  })
  .strict();

export function validateInterval<
  T extends { startTime?: Date; endTime?: Date },
>(value: T): T {
  if (value.startTime && value.endTime && value.startTime >= value.endTime) {
    throw new ApiError(
      422,
      "INVALID_INTERVAL",
      "endTime must be later than startTime",
    );
  }
  return value;
}
