import { createHmac } from "node:crypto";

/**
 * HMAC-SHA256 over `${timestamp}.${rawBody}` → the `sha256=<hex>` value for the
 * X-Signature header. Two security properties:
 *  - Signs the X-Timestamp as part of the payload (anti-replay): the consumer
 *    rejects anything outside a window, and the timestamp can't be tampered
 *    without breaking the signature.
 *  - Signs the EXACT raw body bytes sent, never a reserialized JSON whose key
 *    order would change and break verification.
 * `secret` is the per-device webhookSecret.
 */
export const signWebhook = (
  rawBody: string,
  timestamp: number,
  secret: string,
): string => {
  const mac = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return `sha256=${mac}`;
};

/**
 * The Standard Webhooks headers (https://www.standardwebhooks.com), for a
 * receiver that checks them with a secret of its own: the key is what follows
 * `whsec_`, decoded from base64, and the id and the time are signed too.
 */
export const standardWebhookHeaders = (
  id: string,
  rawBody: string,
  timestamp: number,
  receiverSecret: string,
): Record<string, string> => {
  const key = Buffer.from(receiverSecret.replace(/^whsec_/, ""), "base64");
  const mac = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64");
  return {
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": `v1,${mac}`,
  };
};
