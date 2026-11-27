import "dotenv/config";
import { createDatabase } from "./database.js";
import { z } from "zod";
import { createApp } from "./app.js";

const env = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  })
  .safeParse(process.env);
if (!env.success)
  throw new Error("Configure a PostgreSQL DATABASE_URL and a valid PORT");
const db = createDatabase(env.data.DATABASE_URL);
const server = createApp(db).listen(env.data.PORT, "127.0.0.1", () => {
  console.log("Booking API listening on port", env.data.PORT);
});
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => server.close(() => void db.$disconnect()));
}
