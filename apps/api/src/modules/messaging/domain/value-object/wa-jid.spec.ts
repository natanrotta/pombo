import { buildUserJid, isGroupJid, phoneOfJid, toDigits } from "./wa-jid";

describe("wa-jid", () => {
  it("strips any phone mask", () => {
    expect(toDigits("+55 (11) 99999-9999")).toBe("5511999999999");
  });

  it("builds a user JID and reads the phone back", () => {
    const jid = buildUserJid("5511999999999");
    expect(jid).toBe("5511999999999@s.whatsapp.net");
    expect(phoneOfJid(jid)).toBe("5511999999999");
  });

  it("never mistakes a LID or a group id for a phone", () => {
    expect(phoneOfJid("99887766554433@lid")).toBeNull();
    expect(phoneOfJid("5511999999999-123@g.us")).toBeNull();
  });

  it("recognizes groups only", () => {
    expect(isGroupJid("1@g.us")).toBe(true);
    expect(isGroupJid("1@lid")).toBe(false);
    expect(isGroupJid("g.us@lid")).toBe(false);
  });
});
