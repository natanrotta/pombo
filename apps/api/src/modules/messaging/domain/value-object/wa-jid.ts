const USER_SERVER = "s.whatsapp.net";
const GROUP_SERVER = "g.us";

/** Digits of a phone number, without any mask. */
export const toDigits = (phone: string): string => phone.replace(/\D/g, "");

/** The JID of a phone. Only for when WhatsApp cannot be asked for the canonical
 *  one; the connector resolves it when it sends. */
export const buildUserJid = (digits: string): string =>
  `${digits}@${USER_SERVER}`;

/** The phone (digits) inside a user JID; null for a LID or a group, whose ids
 *  are not phones. */
export const phoneOfJid = (jid: string): string | null =>
  jid.endsWith(`@${USER_SERVER}`) ? (jid.split("@")[0] ?? null) : null;

export const isGroupJid = (jid: string): boolean =>
  jid.endsWith(`@${GROUP_SERVER}`);
