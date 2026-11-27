import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createDatabase } from "../../src/database.js";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { databaseCode } from "../../src/errors.js";
import { testDatabaseUrl } from "./database.js";

const url = testDatabaseUrl();
const db = createDatabase(url);
const other = createDatabase(url);
const api = request(createApp(db));
const api2 = request(createApp(other));
const customerId = randomUUID();
const technicianId = randomUUID();
const secondTechnician = randomUUID();
const inactive = randomUUID();

const time = (value: string) => "2030-01-01T" + value + ":00.000Z";
const slot = (start = "10:00", end = "11:00") => ({
  startTime: time(start),
  endTime: time(end),
});
const payload = (start?: string, end?: string) => ({
  ...slot(start, end),
  customerId,
  technicianId,
});
const post = (start?: string, end?: string) =>
  api.post("/api/bookings").send(payload(start, end));
const cancel = (id: string) => api.patch("/api/bookings/" + id + "/cancel");
const move = (id: string, start: string, end: string) =>
  api.patch("/api/bookings/" + id + "/reschedule").send(slot(start, end));

beforeAll(async () => {
  await db.customer.create({
    data: {
      id: customerId,
      name: "Test Customer",
      email: customerId + "@example.test",
    },
  });
  await db.technician.createMany({
    data: [
      { id: technicianId, name: "One" },
      { id: secondTechnician, name: "Two" },
      { id: inactive, name: "Inactive", isActive: false },
    ],
  });
});

beforeEach(async () => {
  await db.idempotencyRecord.deleteMany({ where: { customerId } });
  await db.booking.deleteMany({ where: { customerId } });
});

afterEach(async () => {
  const [result] = await db.$queryRaw<{ violations: number }[]>`
    SELECT COUNT(*)::int AS violations FROM bookings a JOIN bookings b
      ON a.id < b.id AND a.technician_id = b.technician_id
      AND a.start_time < b.end_time AND b.start_time < a.end_time
    WHERE a.technician_id IN (${technicianId}::uuid, ${secondTechnician}::uuid)
      AND a.status IN ('pending', 'confirmed') AND b.status IN ('pending', 'confirmed')
  `;
  expect(result?.violations).toBe(0);
});

afterAll(async () => {
  try {
    await db.idempotencyRecord.deleteMany({ where: { customerId } });
    await db.booking.deleteMany({ where: { customerId } });
    await db.customer.deleteMany({ where: { id: customerId } });
    await db.technician.deleteMany({
      where: { id: { in: [technicianId, secondTechnician, inactive] } },
    });
  } finally {
    await Promise.all([db.$disconnect(), other.$disconnect()]);
  }
});

it("accepts exactly one of twenty simultaneous requests through two independent pools", async () => {
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      (i % 2 ? api : api2).post("/api/bookings").send(payload()),
    ),
  );
  expect(results.filter((result) => result.status === 201)).toHaveLength(1);
  const conflicts = results.filter((result) => result.status === 409);
  expect(conflicts).toHaveLength(19);
  expect(
    conflicts.every((result) => result.body.error.code === "BOOKING_CONFLICT"),
  ).toBe(true);
  expect(await db.booking.count({ where: { customerId } })).toBe(1);
}, 20000);

it("enforces the same invariant across two Node processes", async () => {
  const source = `
    import { createDatabase } from './src/database.ts';
    import { createApp } from './src/app.ts';
    const db = createDatabase();
    const server = createApp(db).listen(0, '127.0.0.1', () => console.log(server.address().port));
  `;
  const children = Array.from({ length: 2 }, () =>
    spawn(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", source],
      {
        env: { ...process.env, DATABASE_URL: url },
        stdio: ["ignore", "pipe", "inherit"],
      },
    ),
  );
  try {
    const ports = await Promise.all(
      children.map(
        (child) =>
          new Promise<number>((resolve, reject) => {
            child.stdout.once("data", (chunk) =>
              resolve(Number(chunk.toString().trim())),
            );
            child.once("error", reject);
            child.once("exit", (code) =>
              reject(new Error("Child exited with code " + code)),
            );
          }),
      ),
    );
    const responses = await Promise.all(
      ports.map((port) =>
        request("http://127.0.0.1:" + port)
          .post("/api/bookings")
          .send(payload()),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect(await db.booking.count({ where: { customerId } })).toBe(1);
  } finally {
    await Promise.all(
      children.map((child) => {
        if (!child.pid || child.exitCode !== null || child.signalCode !== null)
          return;
        return new Promise<void>((resolve) => {
          child.once("exit", () => resolve());
          child.kill();
        });
      }),
    );
  }
}, 20000);

it("allows simultaneous bookings of different technicians and adjacent intervals", async () => {
  const results = await Promise.all([
    post(),
    post("11:00", "12:00"),
    api2
      .post("/api/bookings")
      .send({ ...payload(), technicianId: secondTechnician }),
  ]);
  expect(results.map((result) => result.status)).toEqual([201, 201, 201]);
});

it.each([
  ["10:30", "11:30"],
  ["10:15", "10:45"],
  ["09:30", "11:30"],
])("rejects overlap %s–%s", async (start, end) => {
  await post().expect(201);
  await post(start, end).expect(409);
});

it("exposes health, technician list, ranged lists, booking retrieval and advisory availability", async () => {
  await api.get("/health").expect(200, { status: "ok" });
  const technicians = await api.get("/api/technicians").expect(200);
  expect(technicians.body).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: technicianId })]),
  );
  const { body } = await post().expect(201);
  await api.get("/api/bookings/" + body.id).expect(200, body);
  const bookings = await api
    .get("/api/bookings")
    .query({
      customerId,
      status: "confirmed",
      ...slot("10:30", "12:00"),
      limit: 1,
    })
    .expect(200);
  expect(bookings.body).toEqual([body]);
  const technician = "/api/technicians/" + technicianId;
  await api
    .get(technician + "/bookings")
    .query(slot("11:00", "12:00"))
    .expect(200, []);
  await api
    .get(technician + "/availability")
    .query(slot())
    .expect(200, { available: false });
  await api
    .get(technician + "/availability")
    .query(slot("11:00", "12:00"))
    .expect(200, { available: true });
});

it("validates malformed requests, invalid intervals and missing or inactive resources", async () => {
  await api.post("/api/bookings").type("json").send("{").expect(400);
  await api
    .post("/api/bookings")
    .send({ ...payload(), status: "completed" })
    .expect(400);
  await post("11:00", "10:00").expect(422);
  await api.get("/api/bookings/" + randomUUID()).expect(404);
  await api
    .get("/api/technicians/" + randomUUID() + "/availability")
    .query(slot())
    .expect(404);
  await api
    .post("/api/bookings")
    .send({ ...payload(), customerId: randomUUID() })
    .expect(404);
  await api
    .post("/api/bookings")
    .send({ ...payload(), technicianId: inactive })
    .expect(409);
});

it("makes repeated cancellation stable and releases the slot", async () => {
  const { body } = await post().expect(201);
  const cancelled = await cancel(body.id).expect(200);
  expect(cancelled.body.status).toBe("cancelled");
  await cancel(body.id).expect(200, cancelled.body);
  await move(body.id, "11:00", "12:00").expect(409);
  await post().expect(201);
});

it("allows historical overlaps, reserves pending slots and rejects completed transitions", async () => {
  const { body } = await post().expect(201);
  await db.booking.update({
    where: { id: body.id },
    data: { status: "completed" },
  });
  await cancel(body.id).expect(409);
  await move(body.id, "11:00", "12:00").expect(409);
  const next = await post().expect(201);
  await db.booking.update({
    where: { id: next.body.id },
    data: { status: "pending" },
  });
  await post().expect(409);
  expect(await db.booking.count({ where: { customerId } })).toBe(2);
});

it("rejects one concurrent reschedule, retaining its original times and ownership", async () => {
  const left = await post().expect(201);
  const right = await post("11:00", "12:00").expect(201);
  const results = await Promise.all([
    move(left.body.id, "13:00", "14:00"),
    move(right.body.id, "13:30", "14:30"),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  const failed = results[0]?.status === 409 ? left.body : right.body;
  await api.get("/api/bookings/" + failed.id).expect(200, failed);
  const saved = await db.booking.findMany({
    where: { customerId, technicianId },
  });
  expect(saved).toHaveLength(2);
});

it("linearizes cancellation against rescheduling the same booking", async () => {
  const { body } = await post().expect(201);
  const [cancelled, moved] = await Promise.all([
    cancel(body.id),
    move(body.id, "11:00", "12:00"),
  ]);
  expect(cancelled.status).toBe(200);
  expect([200, 409]).toContain(moved.status);
  const saved = await db.booking.findUniqueOrThrow({ where: { id: body.id } });
  expect(saved.status).toBe("cancelled");
  expect(saved.startTime.toISOString()).toBe(
    time(moved.status === 200 ? "11:00" : "10:00"),
  );
});

it("keeps cancellation racing with a new insert consistent", async () => {
  const { body } = await post().expect(201);
  const [cancelled, created] = await Promise.all([cancel(body.id), post()]);
  expect(cancelled.status).toBe(200);
  expect([201, 409]).toContain(created.status);
  expect(
    await db.booking.count({ where: { customerId, status: "confirmed" } }),
  ).toBe(created.status === 201 ? 1 : 0);
  if (created.status === 409) await post().expect(201);
});

it("returns one immutable idempotent result for simultaneous matching requests", async () => {
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      (i % 2 ? api : api2)
        .post("/api/bookings")
        .set("Idempotency-Key", "shared")
        .send(payload()),
    ),
  );
  const original = results[0]?.body;
  for (const result of results) {
    expect(result.status).toBe(201);
    expect(result.body).toEqual(original);
  }
  expect(
    results.filter(
      (result) => result.headers["idempotency-replayed"] === "true",
    ),
  ).toHaveLength(9);
  expect(await db.booking.count({ where: { customerId } })).toBe(1);
  expect(await db.idempotencyRecord.count({ where: { customerId } })).toBe(1);
  await cancel(original.id).expect(200);
  await api
    .post("/api/bookings")
    .set("Idempotency-Key", "shared")
    .send({ ...payload(), startTime: "2030-01-01T15:30:00+05:30" })
    .expect(201, original);
  const mismatch = await api
    .post("/api/bookings")
    .set("Idempotency-Key", "shared")
    .send(payload("11:00", "12:00"))
    .expect(409);
  expect(mismatch.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
});

it("rolls back a key claim when its booking violates the exclusion constraint", async () => {
  const { body } = await post().expect(201);
  const keyed = () =>
    api
      .post("/api/bookings")
      .set("Idempotency-Key", "retryable")
      .send(payload());
  await keyed().expect(409);
  expect(await db.idempotencyRecord.count({ where: { customerId } })).toBe(0);
  expect(await db.booking.count({ where: { customerId } })).toBe(1);
  await cancel(body.id).expect(200);
  await keyed().expect(201);
});

it("returns a safe 503 when the database connection fails", async () => {
  const unavailable = createDatabase(
    "postgresql://booking:local@127.0.0.1:1/booking_test?connect_timeout=1",
  );
  try {
    await request(createApp(unavailable))
      .get("/health")
      .expect(503, {
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "Database temporarily unavailable",
        },
      });
  } finally {
    await unavailable.$disconnect();
  }
});

it("enforces positive duration and active range exclusion on direct SQL writes", async () => {
  const { body } = await post().expect(201);
  const write = (startTime: Date, endTime: Date) => db.$executeRaw`
    INSERT INTO bookings (id, customer_id, technician_id, start_time, end_time, updated_at)
    VALUES (${randomUUID()}::uuid, ${customerId}::uuid, ${technicianId}::uuid,
      ${startTime}, ${endTime}, CURRENT_TIMESTAMP)
  `;
  const start = new Date(body.startTime);
  await expect(write(start, start)).rejects.toSatisfy(
    (error) => databaseCode(error) === "23514",
  );
  await expect(write(start, new Date(body.endTime))).rejects.toSatisfy(
    (error) => databaseCode(error) === "23P01",
  );
  expect(await db.booking.count({ where: { customerId } })).toBe(1);
});
