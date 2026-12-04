const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("./index", () => ({ errorReporter: { notify } }));

import { FacadeErrorReporter } from "./facade-error-reporter";

describe("FacadeErrorReporter", () => {
  const sut = new FacadeErrorReporter();
  const eventOf = (call: number) => {
    const event = { severity: "", addMetadata: vi.fn() };
    (notify.mock.calls[call]![1] as (e: typeof event) => void)(event);
    return event;
  };

  beforeEach(() => {
    notify.mockReset().mockResolvedValue(undefined);
  });

  it("reports a fault as an error, with its context", () => {
    const error = new TypeError("boom");
    sut.report(error, { kind: "message", deviceId: "dev-1" });
    expect(notify.mock.calls[0]![0]).toBe(error);
    const event = eventOf(0);
    expect(event.severity).toBe("error");
    expect(event.addMetadata).toHaveBeenCalledWith("error", {
      kind: "message",
      deviceId: "dev-1",
    });
  });

  it("reports an expected refusal as a warning", () => {
    sut.report(new Error("refused"), {}, true);
    expect(eventOf(0).severity).toBe("warning");
  });

  it("something thrown that is no error is still reported, without its value", () => {
    sut.report("a secret text", {});
    const reported = notify.mock.calls[0]![0] as Error;
    expect(reported).toBeInstanceOf(Error);
    expect(reported.message).not.toContain("secret");
  });
});
