import { describe, expect, it } from "vitest";
import i18n from "@/shared/i18n";
import { DEVICE_CAPABILITIES } from "@/modules/devices";
import {
  INITIAL_SANDBOX_FORM,
  buildSendArgs,
  sandboxValidators,
  type SandboxForm,
} from "./sandboxForm";
import {
  firstReadyContent,
  READY_MESSAGES,
  readyContent,
  readyMessagesOf,
} from "./readyMessages";

const LANGUAGES = ["pt-BR", "en", "es"];
/** `express.json` of the dashboard routes. */
const REQUEST_LIMIT = 10 * 1024;

const TYPES = DEVICE_CAPABILITIES.WHATSAPP.sendTypes;

const cases = TYPES.flatMap((type) =>
  READY_MESSAGES[type].map((id) => [type, id] as const),
);

describe("readyMessages", () => {
  it.each(cases)(
    "%s / %s can be sent as it is, in every language",
    (messageType, id) => {
      for (const language of LANGUAGES) {
        const t = i18n.getFixedT(language, "sandbox") as (
          key: string,
        ) => string;
        const form: SandboxForm = {
          ...INITIAL_SANDBOX_FORM,
          deviceId: "d",
          phone: "11999990000",
          groupJid: "1@g.us",
          messageType,
          ...readyContent(messageType, id, t),
        };

        for (const field of ["text", "mediaUrl"] as const) {
          expect(sandboxValidators[field]!(form[field], form)).toBeNull();
        }
        // A missing translation would be sent as its key.
        expect(`${form.text}${form.caption}${form.fileName}`).not.toContain(
          "ready.",
        );
        expect(t(`ready.names.${id}`)).not.toContain("ready.");

        const input = buildSendArgs(form, 1, 1)?.input;
        expect(new Blob([JSON.stringify(input)]).size).toBeLessThan(
          REQUEST_LIMIT,
        );
      }
    },
  );

  it("has none for a file that is uploaded, nor for a template", () => {
    expect(readyMessagesOf("image", true)).toEqual([]);
    expect(readyMessagesOf("text", true)).not.toEqual([]);
    expect(firstReadyContent("template", (key) => key).text).toBe("");
    expect(firstReadyContent("image", (key) => key, true).mediaUrl).toBe("");
  });
});
