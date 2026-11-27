import { setTimeout } from "node:timers/promises";
import { ApiError, databaseCode } from "../errors.js";

export async function retryTransaction<T>(
  work: () => Promise<T>,
  delay: (milliseconds: number) => Promise<unknown> = setTimeout,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!["40001", "40P01", "P2034"].includes(databaseCode(error) ?? ""))
        throw error;
      if (attempt === 2)
        throw new ApiError(
          503,
          "TRANSACTION_RETRY_EXHAUSTED",
          "Transaction contention, please retry",
        );
      await delay(Math.floor(Math.random() * 25 * 2 ** attempt));
    }
  }
}
