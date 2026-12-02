import { expect, it } from "vitest";
import { makeChat } from "@/test/factories";
import { chatTitle } from "./chatTitle";

const t = (key: string) => key;

it("prefers the name, then the username of Instagram, then the number", () => {
  expect(chatTitle(makeChat({ name: "Ana", username: "ana" }), t)).toBe("Ana");
  expect(
    chatTitle(
      makeChat({ name: null, username: "ana.s", phone: null, jid: null }),
      t,
    ),
  ).toBe("@ana.s");
  expect(
    chatTitle(
      makeChat({ name: null, username: null, phone: null, jid: null }),
      t,
    ),
  ).toBe("unknownContact");
});
