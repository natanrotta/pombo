import {
  AppError,
  BadRequestError,
  ConflictError,
  InternalError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from "./app-error";
import { ErrorCodes } from "./error-codes";
import { DatabaseUnavailableError, isTransientError } from "./transient-error";

class ApiError extends AppError {
  constructor(readonly canRetry: boolean) {
    super("refused", 422, ErrorCodes.META_REQUEST_FAILED);
  }
}

describe("isTransientError", () => {
  it.each([
    ["the database is unavailable", new DatabaseUnavailableError()],
    ["a service did not answer", new ServiceUnavailableError()],
    ["a service asks to slow down", new TooManyRequestsError()],
    ["an error that says it may pass", new ApiError(true)],
  ])("%s: trying again may pass", (_name, error) => {
    expect(isTransientError(error)).toBe(true);
  });

  it.each([
    ["a bad request", new BadRequestError()],
    ["something that is not there", new NotFoundError()],
    ["a conflict", new ConflictError()],
    ["data the database refuses", new InternalError("Database error")],
    ["an error that says it will not pass", new ApiError(false)],
    ["a fault of ours", new TypeError("x is not a function")],
    ["something that is no error", "oops"],
  ])("%s: trying again fails the same way", (_name, error) => {
    expect(isTransientError(error)).toBe(false);
  });

  it("an unavailable database is still an internal error on the wire", () => {
    const error = new DatabaseUnavailableError({ code: "P1001" });
    expect(error).toBeInstanceOf(InternalError);
    expect(error.statusCode).toBe(500);
    expect(error.details).toEqual({ code: "P1001" });
  });
});
