import type { z } from "zod";
import type { SyncAccountTemplatesRequestDTO } from "@pingo/shared-types";
import {
  ListAccountTemplatesQuerySchema,
  SyncAccountTemplatesDTOSchema,
} from "./template.dto";

const DEVICE = "5f0c8e43-7f6b-4c1e-9a55-0b1f3c3c2d11";

describe.each([
  ["ListAccountTemplatesQuerySchema", ListAccountTemplatesQuerySchema],
  ["SyncAccountTemplatesDTOSchema", SyncAccountTemplatesDTOSchema],
])("%s", (_name, schema) => {
  it("accepts every device, or one", () => {
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ deviceId: DEVICE })).toEqual({ deviceId: DEVICE });
  });

  it.each([{ deviceId: "device-1" }, { deviceId: "" }, { accountId: DEVICE }])(
    "refuses %j",
    (value) => {
      expect(schema.safeParse(value).success).toBe(false);
    },
  );
});

it("accepts exactly the body the shared contract declares", () => {
  expectTypeOf<
    z.input<typeof SyncAccountTemplatesDTOSchema>
  >().toEqualTypeOf<SyncAccountTemplatesRequestDTO>();
});
