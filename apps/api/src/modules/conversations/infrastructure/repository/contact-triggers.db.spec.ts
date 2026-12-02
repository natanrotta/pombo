import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";

/** The contact of a chat is kept by triggers (`chat_link_contact`,
 *  `contact_cleanup`), so every writer of `chat` gets it right. */
describe.skipIf(noTestDatabase)("contact triggers (Postgres)", () => {
  let device: SeededDevice;

  beforeEach(async () => {
    device = await seedDevice();
  });
  afterEach(() => device.remove());

  const contactsOf = () =>
    prisma.contact.findMany({ where: { device_id: device.deviceId } });

  /** As the connector saves a chat on every message. */
  const upsert = (jid: string, name: string | null, isGroup = false) =>
    prisma.$executeRaw`
      INSERT INTO chat (account_id, device_id, jid, name, is_group)
      VALUES (${device.accountId}, ${device.deviceId}, ${jid}, ${name}, ${isGroup})
      ON CONFLICT (device_id, jid) DO UPDATE SET
        name = COALESCE(EXCLUDED.name, chat.name)`;

  const chatOf = (jid: string) =>
    prisma.chat.findFirstOrThrow({
      where: { device_id: device.deviceId, jid },
      include: { contact: true },
    });

  it("a new private chat is born with its contact", async () => {
    await upsert("5511@s.whatsapp.net", "Ana");
    const chat = await chatOf("5511@s.whatsapp.net");
    expect(chat.contact).toMatchObject({
      account_id: device.accountId,
      device_id: device.deviceId,
      type: "WHATSAPP",
      jid: "5511@s.whatsapp.net",
      name: "Ana",
    });
  });

  it("saving the same chat again creates no other contact", async () => {
    for (let i = 0; i < 3; i++) await upsert("5511@s.whatsapp.net", null);
    expect(await contactsOf()).toHaveLength(1);
  });

  it("what the chat learns about the person goes to the contact", async () => {
    await upsert("9@lid", null);
    await upsert("9@lid", "Bia");
    await prisma.chat.updateMany({
      where: { device_id: device.deviceId, jid: "9@lid" },
      data: { phone: "5511999990000" },
    });
    expect((await chatOf("9@lid")).contact).toMatchObject({
      name: "Bia",
      phone: "5511999990000",
    });
  });

  it("a group has no contact", async () => {
    await upsert("1@g.us", "Família", true);
    expect((await chatOf("1@g.us")).contact_id).toBeNull();
    expect(await contactsOf()).toHaveLength(0);
  });

  it("a chat that goes away takes its contact along", async () => {
    await upsert("7@lid", "Caio");
    await prisma.chat.deleteMany({ where: { device_id: device.deviceId } });
    expect(await contactsOf()).toHaveLength(0);
  });

  it("each person of the device has a contact of their own", async () => {
    await Promise.all(
      [randomUUID(), randomUUID()].map((id) => upsert(`${id}@lid`, null)),
    );
    const contacts = await contactsOf();
    expect(new Set(contacts.map(({ id }) => id)).size).toBe(2);
  });
});
