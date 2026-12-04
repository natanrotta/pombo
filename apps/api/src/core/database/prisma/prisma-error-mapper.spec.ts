import {
  ConflictError,
  DatabaseUnavailableError,
  NotFoundError,
  InternalError,
  ValidationError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const { MockKnownError, MockValidationError, MockInitError } = vi.hoisted(
  () => {
    class MockKnownError extends Error {
      code: string;
      meta?: Record<string, unknown>;
      constructor(
        message: string,
        code: string,
        meta?: Record<string, unknown>,
      ) {
        super(message);
        this.code = code;
        this.meta = meta;
      }
    }
    class MockValidationError extends Error {}
    class MockInitError extends Error {}
    return { MockKnownError, MockValidationError, MockInitError };
  },
);

vi.mock("@generated/prisma/client", () => ({
  Prisma: {
    PrismaClientKnownRequestError: MockKnownError,
    PrismaClientValidationError: MockValidationError,
    PrismaClientInitializationError: MockInitError,
  },
}));

import { mapPrismaError } from "./prisma-error-mapper";

describe("mapPrismaError", () => {
  it("should map P2002 to ConflictError with target fields", () => {
    const result = mapPrismaError(
      new MockKnownError("uc", "P2002", { target: ["email"] }),
    );
    expect(result).toBeInstanceOf(ConflictError);
    expect(result.details).toEqual({ fields: ["email"] });
  });

  it("should map P2025 to NotFoundError", () => {
    expect(mapPrismaError(new MockKnownError("nf", "P2025"))).toBeInstanceOf(
      NotFoundError,
    );
  });

  it("should map P2003 to ConflictError", () => {
    const result = mapPrismaError(new MockKnownError("fk", "P2003"));
    expect(result).toBeInstanceOf(ConflictError);
    expect(result.message).toBe("Foreign key constraint violation");
  });

  it("should map P2014 to ConflictError", () => {
    expect(mapPrismaError(new MockKnownError("rel", "P2014")).message).toBe(
      "Relation violation",
    );
  });

  it("should map unknown Prisma code to InternalError", () => {
    const result = mapPrismaError(new MockKnownError("x", "P9999"));
    expect(result).toBeInstanceOf(InternalError);
    expect(result.details).toEqual({ code: "P9999" });
  });

  describe("the database could not do it now", () => {
    const raw = (cause: Record<string, unknown>) =>
      new MockKnownError("raw", "P2010", {
        driverAdapterError: { name: "DriverAdapterError", cause },
      });

    it.each([
      ["no connection", new MockKnownError("x", "P1001")],
      ["no free connection in the pool", new MockKnownError("x", "P2024")],
      ["a transaction out of time", new MockKnownError("x", "P2028")],
      ["a write conflict", new MockKnownError("x", "P2034")],
      ["a deadlock", raw({ kind: "postgres", originalCode: "40P01" })],
      [
        "a serialization failure",
        raw({ kind: "TransactionWriteConflict", originalCode: "40001" }),
      ],
      ["a statement timeout", raw({ kind: "postgres", originalCode: "57014" })],
      [
        "a lock not available",
        raw({ kind: "postgres", originalCode: "55P03" }),
      ],
      ["a raw query with no server", raw({ kind: "DatabaseNotReachable" })],
      ["Prisma could not start", new MockInitError("no server")],
      [
        "a socket error nobody wrapped",
        Object.assign(new Error("reset"), { code: "ECONNRESET" }),
      ],
    ])("%s is a DatabaseUnavailableError", (_name, error) => {
      const result = mapPrismaError(error);
      expect(result).toBeInstanceOf(DatabaseUnavailableError);
      expect(result.statusCode).toBe(500);
    });

    it.each([
      ["a CHECK", raw({ kind: "postgres", originalCode: "23514" })],
      [
        "a value too long",
        raw({ kind: "LengthMismatch", originalCode: "22001" }),
      ],
      [
        "a byte Postgres refuses, which the driver raises itself",
        Object.assign(new Error("invalid byte sequence"), {
          name: "DriverAdapterError",
          cause: { kind: "postgres", originalCode: "22021" },
        }),
      ],
    ])("%s is not: asking again fails the same way", (_name, error) => {
      const result = mapPrismaError(error);
      expect(result).toBeInstanceOf(InternalError);
      expect(result).not.toBeInstanceOf(DatabaseUnavailableError);
    });
  });

  it("should map PrismaClientValidationError to InternalError", () => {
    expect(mapPrismaError(new MockValidationError("bad"))).toBeInstanceOf(
      InternalError,
    );
  });

  it("should map unknown error to InternalError", () => {
    expect(mapPrismaError(new Error("oops"))).toBeInstanceOf(InternalError);
  });

  it("should handle non-Error values", () => {
    expect(mapPrismaError("string")).toBeInstanceOf(InternalError);
  });

  it("should pass through AppError subclasses unchanged (no re-wrapping)", () => {
    // Domain / application code wraps work in `try { } catch (e) { throw
    // mapPrismaError(e); }`. When the inner code throws a domain error
    // (e.g. PhoneReplacementService → ValidationError(INVALID_PHONE)),
    // re-wrapping as InternalError would hide it as a generic 500 and
    // strip the user-facing code. The mapper must let our own AppErrors
    // through unchanged.
    const original = new ValidationError(
      "Invalid phone number",
      undefined,
      ErrorCodes.INVALID_PHONE,
    );
    const mapped = mapPrismaError(original);
    expect(mapped).toBe(original);
    expect(mapped.code).toBe(ErrorCodes.INVALID_PHONE);
    expect(mapped.statusCode).toBe(422);
  });
});
