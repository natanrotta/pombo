import type { z } from "zod";
import type {
  CreateTagRequestDTO,
  UpdateTagRequestDTO,
} from "@pingo/shared-types";
import { CreateTagDTOSchema, UpdateTagDTOSchema } from "./tag.dto";

describe("CreateTagDTOSchema", () => {
  it("trims the label", () => {
    expect(
      CreateTagDTOSchema.parse({ label: "  Lead ", color: "teal" }),
    ).toEqual({ label: "Lead", color: "teal" });
  });

  it.each<Record<string, unknown>>([
    { label: " ", color: "blue" },
    { label: "x".repeat(41), color: "blue" },
    { label: "Lead", color: "orange" },
    { label: "Lead" },
    { label: "Lead", color: "blue", accountId: "x" },
  ])("refuses %j", (body) => {
    expect(CreateTagDTOSchema.safeParse(body).success).toBe(false);
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof CreateTagDTOSchema>
    >().toEqualTypeOf<CreateTagRequestDTO>();
  });
});

describe("UpdateTagDTOSchema", () => {
  it("takes either field", () => {
    expect(UpdateTagDTOSchema.parse({ color: "red" })).toEqual({
      color: "red",
    });
  });

  it("refuses an empty change", () => {
    expect(UpdateTagDTOSchema.safeParse({}).success).toBe(false);
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof UpdateTagDTOSchema>
    >().toEqualTypeOf<UpdateTagRequestDTO>();
  });
});
