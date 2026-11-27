import express from "express";
import type { PrismaClient } from "@prisma/client";
import { ApiError, errorHandler } from "./errors.js";
import {
  bookingInput,
  filters,
  id,
  idempotencyKey,
  interval,
  validateInterval,
} from "./modules/bookings/booking.schema.js";
import {
  changeBooking,
  createBooking,
  notFound,
} from "./modules/bookings/booking.service.js";
import { availability } from "./modules/technicians/technician.repository.js";
import type { z } from "zod";

export function createApp(db: PrismaClient) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb" }));

  function list(query: z.infer<typeof filters>) {
    const {
      startTime,
      endTime,
      limit = 50,
      ...where
    } = validateInterval(query);
    return db.booking.findMany({
      where: {
        ...where,
        startTime: endTime && { lt: endTime },
        endTime: startTime && { gt: startTime },
      },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
      take: limit,
    });
  }

  app.get("/health", async (_req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  });
  app.get("/api/technicians", async (_req, res) =>
    res.json(await db.technician.findMany({ orderBy: { id: "asc" } })),
  );
  app.get("/api/technicians/:id/bookings", async (req, res) => {
    const technicianId = id.parse(req.params.id);
    const query = filters.omit({ technicianId: true }).parse(req.query);
    if (!(await db.technician.findUnique({ where: { id: technicianId } })))
      notFound("Technician");
    res.json(await list({ ...query, technicianId }));
  });
  app.get("/api/technicians/:id/availability", async (req, res) => {
    res.json(
      await availability(
        db,
        id.parse(req.params.id),
        validateInterval(interval.parse(req.query)),
      ),
    );
  });
  app.post("/api/bookings", async (req, res) => {
    const result = await createBooking(
      db,
      validateInterval(bookingInput.parse(req.body)),
      idempotencyKey.parse(req.get("Idempotency-Key")),
    );
    if (result.replayed) res.set("Idempotency-Replayed", "true");
    res.status(201).json(result.response);
  });
  app.get("/api/bookings", async (req, res) =>
    res.json(await list(filters.parse(req.query))),
  );
  app.get("/api/bookings/:id", async (req, res) => {
    const booking = await db.booking.findUnique({
      where: { id: id.parse(req.params.id) },
    });
    res.json(booking ?? notFound("Booking"));
  });
  app.patch("/api/bookings/:id/cancel", async (req, res) => {
    res.json(await changeBooking(db, id.parse(req.params.id)));
  });
  app.patch("/api/bookings/:id/reschedule", async (req, res) => {
    res.json(
      await changeBooking(
        db,
        id.parse(req.params.id),
        validateInterval(interval.parse(req.body)),
      ),
    );
  });
  app.use((_req, _res, next) =>
    next(new ApiError(404, "NOT_FOUND", "Route not found")),
  );
  app.use(errorHandler);
  return app;
}
