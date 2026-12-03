import { Prisma } from "@generated/prisma/client";

/**
 * An official number sends a reaction through its queue, which is one row per
 * `message`, so that reaction has a `message` row of this type: a carrier,
 * which only holds its status. The reaction itself is shown on its target
 * (`message_reaction`) once Meta takes it. The carrier is no message: every
 * read of `message` that shows, counts or tells one leaves it out with these
 * (the triggers of `20261205100000_official_reaction_rows` do the same).
 * An Instagram reaction needs none: its queue row (`instagram_outbox`) holds
 * the reaction itself, with no `message`.
 */
export const REACTION_CARRIER_TYPE = "reaction" as const;

/** The `where` of the messages that are not a carrier. */
export const NOT_A_CARRIER = {
  content_type: { not: REACTION_CARRIER_TYPE },
} satisfies Prisma.messageWhereInput;

/** The same in SQL, for `message` under `alias`. */
export const notACarrier = (alias: string): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(alias)}.content_type <> 'reaction'`;

/** What a `message.status` of a carrier adds: its `outboxId` names no message
 *  that can be read. */
export const carrierStatus = (
  contentType: string,
): { messageType?: typeof REACTION_CARRIER_TYPE } =>
  contentType === REACTION_CARRIER_TYPE
    ? { messageType: REACTION_CARRIER_TYPE }
    : {};
