import { Prisma } from "@generated/prisma/client";
import {
  AppError,
  ConflictError,
  DatabaseUnavailableError,
  NotFoundError,
  InternalError,
} from "@shared/error";

/** Prisma's codes for "not now": no connection (P1…), no free connection in
 *  the pool, a transaction that ran out of time, and a write conflict. */
const TRANSIENT_PRISMA = /^(P1\d{3}|P2024|P2028|P2034)$/;
/** Postgres' classes for the same: connection (08), rollback by deadlock or
 *  serialization (40), out of resources (53), cancelled or shutting down
 *  (57), a system error (58), and a lock that is not available. */
const TRANSIENT_SQLSTATE = /^(08|40|53|57|58)|^55P03$/;
/** How the driver adapter names them, when it knows the error. */
const TRANSIENT_DRIVER_KINDS = new Set([
  "DatabaseNotReachable",
  "ConnectionClosed",
  "SocketTimeout",
  "TooManyConnections",
  "TransactionWriteConflict",
  "TlsConnectionError",
]);
/** The socket's own codes, when nothing wrapped the error. */
const TRANSIENT_SOCKET = /^(ECONN|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN)/;

/** What the driver adapter says of an error: under `meta` when Prisma wrapped
 *  it, or as its own `cause` when it did not. */
function driverCause(error: unknown): Record<string, unknown> | null {
  const { meta, cause, name } = (error ?? {}) as {
    meta?: { driverAdapterError?: { cause?: unknown } };
    cause?: unknown;
    name?: unknown;
  };
  const found =
    meta?.driverAdapterError?.cause ??
    (name === "DriverAdapterError" ? cause : undefined);
  return typeof found === "object" && found !== null
    ? (found as Record<string, unknown>)
    : null;
}

/** The database could not do it now, and may in a moment. */
function isTransient(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string") {
    if (TRANSIENT_PRISMA.test(code) || TRANSIENT_SOCKET.test(code)) return true;
  }
  if (error instanceof Prisma.PrismaClientInitializationError) return true;
  const cause = driverCause(error);
  if (!cause) return false;
  const { kind, originalCode } = cause;
  return (
    (typeof kind === "string" && TRANSIENT_DRIVER_KINDS.has(kind)) ||
    (typeof originalCode === "string" && TRANSIENT_SQLSTATE.test(originalCode))
  );
}

export function mapPrismaError(error: unknown): AppError {
  // Pass-through for domain / application errors. Repos commonly wrap
  // their work in a single `try / catch (e) { throw mapPrismaError(e); }`,
  // which means anything thrown from inside a transactional helper
  // (e.g. `PhoneReplacementService` throwing `ValidationError`) used to
  // get re-wrapped as `InternalError("Unknown database error")` and
  // surface to the FE as a generic 500. Honouring AppError subclasses
  // here keeps the original code / status / message intact.
  if (error instanceof AppError) {
    return error;
  }

  if (isTransient(error)) {
    const code = (error as { code?: unknown }).code;
    return new DatabaseUnavailableError(
      typeof code === "string" ? { code } : undefined,
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return new ConflictError("Unique constraint violation", {
          fields: error.meta?.["target"],
        });
      case "P2025":
        return new NotFoundError("Record not found");
      case "P2003":
        return new ConflictError("Foreign key constraint violation");
      case "P2014":
        return new ConflictError("Relation violation");
      default:
        return new InternalError("Database error", { code: error.code });
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return new InternalError("Database validation error");
  }

  return new InternalError("Unknown database error");
}
