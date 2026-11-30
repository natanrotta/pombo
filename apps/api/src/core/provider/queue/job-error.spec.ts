import { NotFoundError } from "@shared/error";
import {
  describeError,
  formatJobError,
  parseJobError,
  toReportableError,
} from "./job-error";

describe("job errors", () => {
  it("keeps the message of our own errors", () => {
    expect(describeError(new NotFoundError("Device not found"))).toEqual({
      kind: "NOT_FOUND",
      message: "Device not found",
    });
  });

  it("never keeps the message of another error: it can quote its input", () => {
    const error = new SyntaxError('Unexpected token in "meu segredo"');
    const described = describeError(error);
    expect(described.kind).toBe("SyntaxError");
    expect(described.message).toMatch(/^at /);
    expect(JSON.stringify(described)).not.toContain("segredo");
  });

  it("is reported with its class and its stack, but not its text", () => {
    const reported = toReportableError(new TypeError("meu\nsegredo"));
    expect(reported.name).toBe("TypeError");
    expect(reported.stack).toMatch(/\n\s+at .*job-error\.spec/);
    expect(`${reported.message}${reported.stack}`).not.toContain("segredo");
    expect(reported.cause).toBeUndefined();

    const ours = new NotFoundError("Device not found");
    expect(toReportableError(ours)).toBe(ours);
    expect(toReportableError("boom").message).toBe("unknown: ");
  });

  it("uses the code of a library error as its kind", () => {
    const error = Object.assign(new Error("x"), { code: "P2002" });
    expect(describeError(error).kind).toBe("P2002");
  });

  it("survives something that is not an error", () => {
    expect(describeError("boom")).toEqual({ kind: "unknown", message: "" });
  });

  it("goes to the text of a job and back", () => {
    const error = { kind: "P2002", message: "at run (file.ts:1:2)" };
    expect(parseJobError(formatJobError(error))).toEqual(error);
  });

  it("a text of BullMQ is a stalled job", () => {
    const text = "job stalled more than allowable limit";
    expect(parseJobError(text)).toEqual({ kind: "stalled", message: text });
    expect(parseJobError(undefined).kind).toBe("stalled");
  });
});
