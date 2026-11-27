import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

export function createDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const configuredTimeout = new URL(connectionString).searchParams.get(
    "connect_timeout",
  );
  const connectionTimeoutMillis = configuredTimeout
    ? Number(configuredTimeout) * 1000
    : 3000;
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      connectionTimeoutMillis,
      max: 10,
    }),
  });
}
