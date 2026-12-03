import type { z } from "zod";
import {
  DEVICE_WEBHOOK_HOOKS,
  type TestWebhookRequestDTO,
} from "@pingo/shared-types";
import { TestWebhookDTOSchema } from "./webhook-test.dto";

describe("TestWebhookDTOSchema", () => {
  it.each(DEVICE_WEBHOOK_HOOKS)("accepts %s", (hook) => {
    expect(TestWebhookDTOSchema.parse({ hook })).toEqual({ hook });
  });

  it.each([
    {},
    { hook: "onAlert" },
    { hook: null },
    { hook: "onReceive", url: "https://x" },
  ])("refuses %j", (body) => {
    expect(TestWebhookDTOSchema.safeParse(body).success).toBe(false);
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof TestWebhookDTOSchema>
    >().toEqualTypeOf<TestWebhookRequestDTO>();
  });
});
