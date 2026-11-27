import "dotenv/config";
import { createDatabase } from "../src/database.js";

const db = createDatabase();
try {
  for (const [suffix, name] of [
    ["001", "Demo Customer"],
    ["002", "Second Customer"],
  ] as const) {
    const id = "10000000-0000-4000-8000-000000000" + suffix;
    await db.customer.upsert({
      where: { id },
      update: {},
      create: { id, name, email: suffix + "@example.test" },
    });
  }
  for (const [suffix, name] of [
    ["001", "Demo Technician"],
    ["002", "Second Technician"],
  ] as const) {
    const id = "20000000-0000-4000-8000-000000000" + suffix;
    await db.technician.upsert({
      where: { id },
      update: {},
      create: { id, name },
    });
  }
} finally {
  await db.$disconnect();
}
