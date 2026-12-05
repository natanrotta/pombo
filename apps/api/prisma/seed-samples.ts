/* eslint-disable no-console -- CLI script: console output is the intended UX */
/**
 * Local seed of example messages: one of each kind the chat can show
 * (`SAMPLE_MESSAGES` in @pingo/shared-types), in a WhatsApp device of the demo
 * user called "Exemplos de mensagens", plus a group. Run it with
 * `yarn workspace @pingo/api seed:samples` after `yarn seed`.
 *
 * It only adds: a second run finds the device and changes nothing. It refuses
 * any database that is not local (see src/core/database/local-database-guard.ts).
 */
import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { SAMPLE_MESSAGES } from "@pingo/shared-types";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { recordChatActivity } from "../src/core/database/chat-activity";
import { assertLocalDatabase } from "../src/core/database/local-database-guard";

assertLocalDatabase(process.env);

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const DEMO_EMAIL = "demo@example.com";
const DEVICE_NAME = "Exemplos de mensagens";

/** A message and what it changes in its chat, as every writer stores one. */
async function addMessage(args: {
  data: Parameters<typeof prisma.message.create>[0]["data"];
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const message = await tx.message.create(args);
    await recordChatActivity(tx, {
      chatId: message.chat_id,
      direction: message.type,
      contentType: message.content_type,
      waMessageId: message.wa_message_id,
      occurredAt: message.occurred_at,
    });
  });
}

async function main(): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (!user) throw new Error(`Run "yarn seed" first: ${DEMO_EMAIL} is missing`);
  const accountId = user.account_id;

  const existing = await prisma.device.findFirst({
    where: { account_id: accountId, name: DEVICE_NAME },
  });
  if (existing) {
    console.log(`"${DEVICE_NAME}" already exists: nothing to do`);
    return;
  }

  const device = await prisma.device.create({
    data: {
      account_id: accountId,
      name: DEVICE_NAME,
      identifier: "5511900000000",
      whatsapp: { create: {} },
      signing_secret: randomBytes(32).toString("hex"),
    },
  });

  const start = Date.now() - SAMPLE_MESSAGES.length * 60_000;
  const person = await prisma.chat.create({
    data: {
      account_id: accountId,
      device_id: device.id,
      jid: "5511988880000@s.whatsapp.net",
      phone: "5511988880000",
      name: "Ana Exemplo",
      last_message_at: new Date(),
      last_inbound_at: new Date(),
    },
  });
  for (const [index, sample] of SAMPLE_MESSAGES.entries()) {
    const at = new Date(start + index * 60_000);
    await addMessage({
      data: {
        account_id: accountId,
        device_id: device.id,
        chat_id: person.id,
        type: sample.fromMe ? "OUTBOUND" : "INBOUND",
        content_type: sample.type,
        content: JSON.stringify(sample.content),
        has_media: sample.content.media !== undefined,
        // A sample has no file anywhere: the dashboard shows it as gone.
        ...(sample.content.media !== undefined && {
          media_status: "UNAVAILABLE" as const,
        }),
        media_mime_type: sample.content.media?.mimeType ?? null,
        wa_message_id: `SAMPLE-${sample.key}`,
        sender_name: sample.fromMe ? null : "Ana Exemplo",
        source: sample.fromMe ? "dashboard" : null,
        status: sample.fromMe ? "READ" : null,
        occurred_at: at,
        ...(sample.deletedScope && {
          deleted_at: at,
          deleted_scope: sample.deletedScope === "me" ? "ME" : "EVERYONE",
        }),
      },
    });
  }

  const group = await prisma.chat.create({
    data: {
      account_id: accountId,
      device_id: device.id,
      jid: "120363000000000000@g.us",
      name: "Família Exemplo",
      is_group: true,
      last_message_at: new Date(),
      last_inbound_at: new Date(),
    },
  });
  for (const [index, [sender, text]] of [
    ["Bia", "Quem leva o bolo no domingo?"],
    ["Caio", "Eu levo!"],
  ].entries()) {
    await addMessage({
      data: {
        account_id: accountId,
        device_id: device.id,
        chat_id: group.id,
        type: "INBOUND",
        content_type: "text",
        content: JSON.stringify({ text }),
        wa_message_id: randomUUID(),
        sender_name: sender,
        occurred_at: new Date(Date.now() - (2 - index) * 60_000),
      },
    });
  }

  console.log(
    `Seeded "${DEVICE_NAME}": ${SAMPLE_MESSAGES.length} messages and a group`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
