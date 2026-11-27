import { expect, it, vi } from "vitest";
import { retryTransaction } from "../src/concurrency/transactionRetry.js";
import {
  interval,
  validateInterval,
} from "../src/modules/bookings/booking.schema.js";

it.each(["40001", "40P01", "P2034"])(
  "retries %s and caps attempts",
  async (code) => {
    const work = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error(), { code }));
    const delay = vi.fn().mockResolvedValue(undefined);
    await expect(retryTransaction(work, delay)).rejects.toMatchObject({
      status: 503,
    });
    expect(work).toHaveBeenCalledTimes(3);
    expect(delay).toHaveBeenCalledTimes(2);
  },
);

it("does not retry exclusion violations", async () => {
  const work = vi
    .fn()
    .mockRejectedValue(Object.assign(new Error(), { code: "23P01" }));
  await expect(retryTransaction(work)).rejects.toMatchObject({ code: "23P01" });
  expect(work).toHaveBeenCalledTimes(1);
});

it("normalizes offset timestamps and rejects ambiguous or sub-millisecond input", () => {
  const value = {
    startTime: "2030-01-01T10:00:00+05:30",
    endTime: "2030-01-01T11:00:00+05:30",
  };
  expect(interval.parse(value).startTime.toISOString()).toBe(
    "2030-01-01T04:30:00.000Z",
  );
  expect(
    interval.safeParse({ ...value, startTime: "2030-01-01T10:00:00" }).success,
  ).toBe(false);
  expect(
    interval.safeParse({ ...value, startTime: "2030-01-01T10:00:00.0001Z" })
      .success,
  ).toBe(false);
  expect(() =>
    validateInterval(interval.parse({ ...value, endTime: value.startTime })),
  ).toThrow();
});
