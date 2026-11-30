import { parseJson } from "./parse-json";

describe("parseJson", () => {
  it("reads JSON, with the characters that jsonb refuses", () => {
    expect(parseJson('{"text":"a\\u0000b"}')).toEqual({ text: "a\u0000b" });
  });

  it.each(["", "v1.qGXyuJT6", "{", "pb:AAAA"])(
    "returns null for %j, which is not JSON",
    (value) => {
      expect(parseJson(value)).toBeNull();
    },
  );
});
