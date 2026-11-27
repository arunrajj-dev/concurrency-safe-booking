import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import type { ErrorRequestHandler } from "express";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function databaseCode(error: unknown): string | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const adapterError = error.meta?.driverAdapterError;
    if (adapterError instanceof Error && "cause" in adapterError) {
      const cause = adapterError.cause;
      if (
        cause &&
        typeof cause === "object" &&
        "kind" in cause &&
        cause.kind === "DatabaseNotReachable"
      )
        return "P1001";
      if (
        cause &&
        typeof cause === "object" &&
        "originalCode" in cause &&
        typeof cause.originalCode === "string"
      )
        return cause.originalCode;
    }
    return error.code === "P2010" && typeof error.meta?.code === "string"
      ? error.meta.code
      : error.code;
  }
  if (error instanceof Prisma.PrismaClientInitializationError)
    return error.errorCode ?? "P1001";
  if (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string"
  )
    return error.code;
}

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  _next,
) => {
  if (res.headersSent) return _next(error);
  let failure: ApiError;
  const code = databaseCode(error);
  if (error instanceof ApiError) failure = error;
  else if (error instanceof ZodError)
    failure = new ApiError(400, "INVALID_REQUEST", "Request validation failed");
  else if (
    error instanceof SyntaxError &&
    "type" in error &&
    error.type === "entity.parse.failed"
  ) {
    failure = new ApiError(400, "INVALID_JSON", "Malformed JSON");
  } else if (
    error instanceof Error &&
    "type" in error &&
    error.type === "entity.too.large"
  ) {
    failure = new ApiError(
      413,
      "PAYLOAD_TOO_LARGE",
      "Request body exceeds the limit",
    );
  } else if (code === "23P01")
    failure = new ApiError(
      409,
      "BOOKING_CONFLICT",
      "Technician already has an overlapping reservation",
    );
  else if (code === "P2003" || code === "23503")
    failure = new ApiError(
      404,
      "NOT_FOUND",
      "A referenced resource does not exist",
    );
  else if (
    code &&
    (/^08/.test(code) ||
      [
        "P1000",
        "P1001",
        "P1002",
        "P1008",
        "P1017",
        "P2024",
        "57P01",
        "ECONNREFUSED",
      ].includes(code))
  ) {
    failure = new ApiError(
      503,
      "DATABASE_UNAVAILABLE",
      "Database temporarily unavailable",
    );
  } else {
    console.error("Unexpected request failure", {
      name: error instanceof Error ? error.name : "unknown",
      code,
    });
    failure = new ApiError(500, "INTERNAL_ERROR", "Unexpected server error");
  }
  res
    .status(failure.status)
    .json({ error: { code: failure.code, message: failure.message } });
};
